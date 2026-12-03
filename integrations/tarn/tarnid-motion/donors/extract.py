"""Extract phase-aligned foreleg profiles from the Han et al. 120 Hz canine captures."""
import argparse
from hashlib import md5
import io
import json
from pathlib import Path
from zipfile import ZipFile

import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.signal import find_peaks
from scipy.spatial.transform import Rotation


def read_motion(archive, name):
    with ZipFile(archive) as zipped:
        hierarchy, samples = zipped.read('raw_bvh_data/' + name + '.bvh').decode().split('MOTION')
    names, parents, stack = [], [], []
    for line in hierarchy.splitlines():
        line = line.strip()
        if line.startswith(('ROOT ', 'JOINT ')):
            pending = len(names)
            names.append(line.split()[1])
            parents.append(stack[-1] if stack else -1)
        elif line == 'End Site':
            pending = -1
        elif line == '{':
            stack.append(pending)
        elif line == '}':
            stack.pop()
        elif line.startswith('CHANNELS'):
            assert line == 'CHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation'
    data = np.loadtxt(io.StringIO(samples.strip()), skiprows=2).reshape(-1, len(names), 6)
    rotations = Rotation.from_euler('ZXY', data[:, :, 3:].reshape(-1, 3), degrees=True).as_matrix()
    rotations = rotations.reshape(len(data), len(names), 3, 3)
    # These BVHs store the complete local offset in each translation track.
    pos = data[:, :, :3].copy()
    for joint, parent in enumerate(parents):
        if parent >= 0:
            pos[:, joint] = pos[:, parent] + np.einsum('nij,nj->ni', rotations[:, parent], pos[:, joint])
            rotations[:, joint] = rotations[:, parent] @ rotations[:, joint]
    return dict(zip(names, pos.transpose(1, 0, 2)))


def angle(a, b, c):
    u, v = a-b, c-b
    cosine = (u*v).sum(axis=1) / (np.linalg.norm(u, axis=1)*np.linalg.norm(v, axis=1))
    return np.rad2deg(np.arccos(np.clip(cosine, -1, 1)))


def tracks(pos):
    shoulder, elbow, wrist, pad = (pos[s] for s in ('b_LeftArm','b_LeftForeArm','b_LeftHand','b__LeftFinger'))
    forward = pos['b_Spine3'] - pos['b_Hips']
    forward[:, 1] = 0
    forward /= np.linalg.norm(forward, axis=1)[:,None]
    distal = pad - wrist
    return dict(pad=pad, shoulder=shoulder, forward=forward,
                elbow_deg=angle(shoulder, elbow, wrist), wrist_deg=angle(elbow, wrist, pad),
                distal_deg=np.rad2deg(np.arctan2((distal*forward).sum(1), -distal[:,1])))


def contact_windows(pad):
    speed = np.linalg.norm(np.gradient(gaussian_filter1d(pad, 2., axis=0), axis=0), axis=1)*120
    planted = (pad[:, 1] < np.quantile(pad[:,1], .1) + 3.) & (speed < 40.)
    starts = np.where(np.diff(np.r_[False, planted, False].astype(int)) == 1)[0]
    ends = np.where(np.diff(np.r_[False, planted, False].astype(int)) == -1)[0]
    return [(a,b) for a,b in zip(starts,ends) if b-a>=12]


def cycle_candidates(pos, style):
    tr = tracks(pos)
    contacts = contact_windows(tr['pad'])
    rh = contact_windows(pos['b_RightToe'])
    rf = contact_windows(pos['b_RightFinger'])
    lh = contact_windows(pos['b_LeftToe'])
    result = []
    for (a,b),(c,_) in zip(contacts, contacts[1:]):
        length=c-a
        if not 38 <= length <= 175: continue
        duty=(b-a)/length
        if not .25<duty<.79: continue
        heading=tr['forward'][a:c].mean(0)
        if np.linalg.norm(heading)<(.985 if style=='trot' else .995): continue
        heading/=np.linalg.norm(heading)
        disp=tr['pad'][c]-tr['pad'][a]
        stride=disp@heading
        if stride<45 or abs(disp@np.cross(heading,[0,1,0]))> (.53 if style=='trot' else .13)*stride: continue
        offs=lambda seq: min(((x-a)/length for x,_ in seq if abs(x-a)<.65*length),key=abs,default=np.nan)
        diag,opp=offs(rh),offs(rf)
        if not np.isfinite(diag+opp) or abs(opp)<.34: continue
        if style=='trot' and (abs(diag)>.17 or not abs(offs(lh))>.32): continue
        if style=='walk' and abs(diag)<.14: continue
        result.append((a,b,c,duty,stride,diag,opp))
    return tr,result


def sampled_track(frames, values):
    return np.interp(frames, np.arange(len(values)), values)


def gait_profile(pos, style, name):
    tr, cycles = cycle_candidates(pos,style)
    duty = np.median([cycle[3] for cycle in cycles])
    phase = np.linspace(0, 1, 101)
    results = {}
    for a,b,c,_,_,_,_ in cycles:
        f = np.interp(phase, [0,duty,1], [a,b,c])
        heading = tr['forward'][a:c].mean(0)
        heading /= np.linalg.norm(heading)
        pad = tr['pad']
        proj = np.einsum('ij,j->i', pad - pad[a], heading)
        advance = sampled_track(f, proj)
        advance = np.clip((advance - proj[b])/(proj[c]-proj[b]),0,1)
        advance[phase < duty] = 0.
        height = sampled_track(f, pad[:,1])
        baseline = np.interp(f, [a,b,c], pad[[a,b,c],1])
        lift = np.maximum(0., height - baseline)
        lift[phase <= duty]=0
        lift /= max(.1,lift.max())
        values = {'advance':advance,'lift':lift}
        for key in ('elbow_deg','wrist_deg','distal_deg'):
            v=sampled_track(f,tr[key])
            # Remove endpoint drift across the contact seam with local corrections.
            difference=(v[-1]-v[0])/2
            v+= difference*np.maximum(0,1-phase/.12) - difference*np.maximum(0,1-(1-phase)/.12)
            values[key]=v
        for key,v in values.items():results.setdefault(key,[]).append(v)
    profile={key:np.median(v,axis=0).round(4).tolist() for key,v in results.items()}
    profile.update(phase=phase.round(4).tolist(),duty=float(duty),bvh=name,cycles=[[int(i) for i in r[:3]] for r in cycles])
    return profile


def jump_profile(pos):
    tr=tracks(pos)
    a,c=425,538
    f=np.linspace(a,c,101)
    phase=np.linspace(0,1,101)
    pad=tr['pad']
    horizontal=((pad-tr['shoulder'])*tr['forward']).sum(1)
    g={k:sampled_track(f,tr[k]) for k in ('elbow_deg','wrist_deg','distal_deg')}
    g['lift']=np.maximum(0.,sampled_track(f,pad[:,1])-2.0)
    g['lift']/=g['lift'].max()
    g['pad_forward_over_arm_length']=sampled_track(f,horizontal)/(23.3863+21.5040)
    g['pad_down_over_arm_length']=sampled_track(f,(tr['shoulder']-pad)[:,1])/(23.3863+21.5040)
    return dict({k:v.round(4).tolist() for k,v in g.items()},phase=phase.round(3).tolist(),
        bvh='dog_jump_006',frames=[a,c],fore_release=(433-a)/(c-a),fore_land=(507-a)/(c-a),
        hind_release=(452-a)/(c-a),hind_land=(526-a)/(c-a))


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('archive',type=Path)
    args=parser.parse_args()
    with args.archive.open('rb') as stream:
        digest = md5()
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
    if digest.hexdigest() != '746d592726eb7411f084518bfa1f3791':
        raise ValueError('The archive differs from the publisher checksum.')
    out={}
    for style,name in [('walk','dog_quad_walk_001'),('trot','dog_quad_run_001')]:
        out[style]=gait_profile(read_motion(args.archive,name),style,name)
    out['jump']=jump_profile(read_motion(args.archive,'dog_jump_006'))
    Path(__file__).with_name('foreleg.json').write_text(json.dumps(out,separators=(',',':'))+'\n')


if __name__=='__main__':
    main()
