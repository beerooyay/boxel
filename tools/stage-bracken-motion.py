"""Bake Bracken's land gaits and jump phases onto the packed browser rig.

Usage: python3 tools/stage-bracken-motion.py [PACKED_BRACKEN_GLB]
With no input, reuse the original channels preserved by the previous bake.
The shortened hind legs, skinned surface and sole probes share one bind-space edit.
"""
import json
from pathlib import Path
import sys

import numpy as np
from scipy.spatial.transform import Rotation, Slerp

from aven_stride import hierarchy, lengths, sample_animation, smooth, swing, transform, transpose, unit, world_pose
from tarnid_glb import Glb
from bracken_contacts import BOUND_DOWN, BOUND_DUTY, bound, pad_probes, pose_neck, fit_tracks, sole
from bracken_proportions import remodel, restore_proportions

# Metres per cycle from the source profile and the revised contact tracks.
STRIDES = {'Walk': (.68497,.82), 'Trot': (1.01307,1.19),
           'Canter': (1.11668,1.32), 'Bound': (1.25483,1.54)}
# Contact markers from Bracken's skinned sole probes. The second forepaw and
# both hind paws settle during the rest of the landing rather than during flight.
CROUCH, TAKEOFF, LAND = .115, .323, .698


def source_animation(rig):
    previous = rig.json.get('extras', {}).pop('brackenMotionSource', None)
    if previous:
        rig.json['animations'] = previous['animations']
        del rig.json['accessors'][previous['accessorCount']:]
        del rig.json['bufferViews'][previous['viewCount']:]
        del rig.bin[previous['bufferBytes']:]
    rig.json.setdefault('extras', {})['brackenMotionSource'] = {
        'animations': list(rig.json['animations']), 'accessorCount': len(rig.json['accessors']),
        'viewCount': len(rig.json['bufferViews']), 'bufferBytes': len(rig.bin),
    }


def write_clip(rig, name, times, p, r, reference_p, reference_r):
    """Write only the channels whose poses differ from the bind transforms."""
    animation = {'name': name, 'channels': [], 'samplers': []}
    clock = rig.add(times[:, None].tolist(), 'SCALAR', True)
    for index in range(p.shape[1]):
        for path, now, bind in (('translation', p[:, index], reference_p[index]),
                                ('rotation', r[:, index], reference_r[index])):
            if np.max(abs(now-bind))<1e-6:
                continue
            if path=='rotation':
                now = Rotation.from_matrix(now).as_quat()
                signs = np.where(np.sum(now[:-1]*now[1:], axis=1)<0,-1.,1.)
                now[1:] *= np.cumprod(signs)[:, None]
            data = rig.add(now.tolist(), 'VEC4' if path=='rotation' else 'VEC3')
            animation['channels'].append({'sampler':len(animation['samplers']), 'target':{'node':index,'path':path}})
            animation['samplers'].append({'input':clock,'output':data,'interpolation':'LINEAR'})
    return animation


def step_reach(gain, names, local_p, local_r, rest_world, order, parents, phase):
    """Extend the contact sweep and keep the planted paw where the clock puts it."""
    original_p, original_r = world_pose(local_p, local_r, order, parents)
    p, r = original_p.copy(), original_r.copy()
    limbs, settle = [], np.zeros(len(p))

    for side in 'LR':
        # The old foreleg has a carpal joint and the hind leg has a hock.
        for chain, blade, max_bend in [
            (('UpperFore','LowerFore','Carpus','ForePaw'),'Scapula',161),
            (('Thigh','Shin','Hock','HindPaw'),None,162),
        ]:
            upper, lower, ankle, paw = [names.index(bone+'_'+side) for bone in chain]
            a = original_p[:,lower]-original_p[:,upper]
            b = original_p[:,ankle]-original_p[:,lower]
            length_a,length_b = lengths(a),lengths(b)
            clearance = original_p[:,paw,1]-rest_world[paw,1]
            air = np.clip((clearance-.025)/.085,0,1)
            # Keep the loaded travel exact. Ease the extra reach away during
            # recovery so the hind foot can tuck up without snapping straight.
            sweep = (original_p[:,paw,2]-rest_world[paw,2])*gain*(1-air*air*(3-2*air))
            target = original_p[:,ankle].copy()
            target[:,2] += sweep
            if blade:
                scapula = names.index(blade+'_'+side)
                p[:,scapula,2] += .42*sweep
                p[:,upper,2] += .42*sweep
            # Take the added reach through the leg's flexion and the support
            # of the trunk. A larger stride never needs longer bones.
            relative = p[:,upper] - target
            reach2 = length_a[:,0]**2+length_b[:,0]**2-2*length_a[:,0]*length_b[:,0]*np.cos(np.deg2rad(max_bend))
            remaining = np.maximum(0,relative[:,1]-.047)
            limit = np.sqrt(np.maximum(.001,reach2-relative[:,0]**2-remaining**2))
            ease_at_reach = np.sign(relative[:,2])*.003*np.logaddexp(0.,(abs(relative[:,2])-limit)/.003)
            target[:,2] += ease_at_reach
            relative[:,2] -= ease_at_reach
            height = np.sqrt(np.maximum(.001,reach2-relative[:,0]**2-relative[:,2]**2))
            settle = np.maximum(settle, .0025*np.logaddexp(0.,(relative[:,1]-height)/.0025))
            limbs.append((upper,lower,ankle,paw,target,a,b,length_a,length_b))

    # Lower the pelvis and its descendants together. Keep the scene root at
    # the collision origin and the paw aims at their recorded surface height.
    body = {names.index('Pelvis')}
    for index in order:
        if parents.get(index) in body:
            body.add(index)
    settle = (.60*settle + .20*np.interp((phase-.033)%1,phase,settle)
              + .20*np.interp((phase+.033)%1,phase,settle))
    p[:,sorted(body),1] -= settle[:,None]
    for upper,lower,ankle,paw,goal,a,b,length_a,length_b in limbs:
        base = p[:,upper]
        axis = unit(goal-base)
        reach = np.clip(lengths(goal-base),abs(length_a-length_b)+.0001,length_a+length_b-.0002)
        along = (length_a**2-length_b**2+reach**2)/(2*reach)
        pole = unit(a-axis*np.sum(a*axis,axis=1,keepdims=True))
        hinge = base+axis*along+pole*np.sqrt(np.maximum(0,length_a**2-along**2))
        p[:,lower] = hinge
        p[:,ankle] = base+axis*reach
        p[:,paw] = p[:,ankle]+original_p[:,paw]-original_p[:,ankle]
        r[:,upper] = swing(a,hinge-base)@original_r[:,upper]
        r[:,lower] = swing(b,p[:,ankle]-hinge)@original_r[:,lower]

    for i in order:
        parent=parents.get(i)
        if parent is None:
            local_p[:,i],local_r[:,i]=p[:,i],r[:,i]
        else:
            inv=transpose(r[:,parent])
            local_p[:,i]=transform(inv,p[:,i]-p[:,parent])
            local_r[:,i]=inv@r[:,i]


def segment(p, r, original, start, end, duration):
    out = np.linspace(0,duration,round(duration*45)+1,dtype=np.float32)
    time = np.linspace(start,end,len(out)).clip(original[0],original[-1])
    position = np.stack([np.column_stack([np.interp(time,original,c) for c in p[:,i].T])
                         for i in range(p.shape[1])],axis=1)
    angles = np.stack([Slerp(original,Rotation.from_matrix(r[:,i]))(time).as_matrix()
                       for i in range(r.shape[1])],axis=1)
    return out,position,angles


def stage(rig, profile, pads_path):
    original_pads=restore_proportions(rig,pads_path.read_bytes())
    source_animation(rig)
    nodes,names=rig.json['nodes'],rig.names
    order,parents=hierarchy(nodes)
    rest_p=np.array([n.get('translation',[0,0,0]) for n in nodes],dtype=float)
    rest_r=Rotation.from_quat([n.get('rotation',[0,0,0,1]) for n in nodes]).as_matrix()
    rest_world,rest_axes=world_pose(rest_p[None],rest_r[None],order,parents)
    pads=pad_probes(rig,original_pads)
    actions={a['name']:a for a in rig.json['animations']}
    for name, (baseline,stride) in STRIDES.items():
        p,r,t,_=sample_animation(rig,actions[name],rest_p,rest_r)
        phase=t/t[-1]
        if name=='Bound':
            bound(p,r,(rest_p,rest_r),names,order,parents,pads,phase,stride,profile['floor'])
            profile['clips'][name].update(phase=[round(float(x),4) for x in (1-BOUND_DOWN)%1],
                                          duty=BOUND_DUTY.tolist())
        else:
            step_reach(stride/baseline-1,names,p,r,rest_world[0],order,parents,phase)
            gait=profile['clips'][name]
            pose_neck(r,names,phase,(1-np.array(gait['phase']))%1)
        actions[name]=write_clip(rig,name,t,p,r,rest_p,rest_r)
        profile['clips'][name]['stride']=stride

    p,r,t,_=sample_animation(rig,actions['Leap'],rest_p,rest_r)
    length=float(t[-1])
    crouch=CROUCH*length
    def trim(name,start,end,duration):
        clock,pos,rot=segment(p,r,t,start,end,duration)
        actions[name]=write_clip(rig,name,clock,pos,rot,rest_p,rest_r)
    trim('Jump_Start',0,crouch,.21)
    # At the hold the paws remain loaded and only the ears settle against the neck.
    time,pos,rot=segment(p,r,t,crouch,crouch,.9)
    nod=np.sin(2*np.pi*time/time[-1])**2
    for name,sign in [('Ear_L',1),('Ear_R',-1)]:
        ear=names.index(name)
        rot[:,ear]=Rotation.from_rotvec(np.column_stack((.022*nod,nod*0,sign*.015*nod))).as_matrix()@rot[:,ear]
    actions['Jump_Hold']=write_clip(rig,'Jump_Hold',time,pos,rot,rest_p,rest_r)
    trim('Jump_Launch',crouch,length,length-crouch)
    # Retain the standing launch and give the moving catch its own ground
    # track. The forepaws travel back under the chest while the body carries on.
    clock,pos,rot=segment(p,r,t,crouch,length,length-crouch)
    world,axes=world_pose(pos,rot,order,parents)
    goals=np.stack([sole(world,axes,pad) for pad in pads],axis=1)
    for i, touchdown in enumerate((.846,.72,.814,.698)):
        since=clock-(touchdown*length-crouch)
        # Decay into the placed paw before impact and give way on the first
        # stride after landing. The standing crouch and airborne pose agree.
        lead=smooth((since+.095)/.095)
        goals[:,i,2] += lead*(.045-3.55*np.clip(since,0,.11))
    power=smooth((clock-(LAND*length-crouch)+.10)/.10)
    # During the catch, use the same wide elbow plane and full sole targets
    # as the bound. Blend local poses into the original flight before contact.
    fixed_p,fixed_r=pos.copy(),rot.copy()
    fit_tracks(fixed_p,fixed_r,names,order,parents,rest_world[0],rest_axes[0],pads,goals,
               np.zeros(goals.shape[:2]))
    for i in range(len(names)):
        delta=Rotation.from_matrix(transpose(rot[:,i])@fixed_r[:,i]).as_rotvec()
        rot[:,i]=rot[:,i]@Rotation.from_rotvec(delta*power[:,None]).as_matrix()
    pos+=(fixed_p-pos)*power[:,None,None]
    actions['Running_Leap']=write_clip(rig,'Running_Leap',clock,pos,rot,rest_p,rest_r)
    # Both jump distances use the same push and contact poses. The flight
    # clock is supplied by collision, so this clip can serve both releases.
    profile.update(walkSpeed=1.24,runSpeed=3.55,sway=0,
                   gaits={'trot':1.39,'canter':1.93,'bound':2.65},
                   jump={'takeoff':round(TAKEOFF*length-crouch,5),
                         'land':round(LAND*length-crouch,5),'chargedHeight':1.24})
    rig.json['animations']=list(actions.values())
    return remodel(rig,profile,original_pads,rest_p,rest_r,order,parents,write_clip)


def main():
    out=Path(__file__).resolve().parents[1]/'demo/tarnid-rigs'
    target=out/'Bracken.glb'
    source=Path(sys.argv[1]) if len(sys.argv)>1 else target
    rig=Glb(source)
    path=out/'profiles.json'
    profiles=json.loads(path.read_text())
    pads=out/'Bracken.pads'
    probes=stage(rig,profiles['Bracken'],pads)
    packed=target.with_suffix('.staged')
    rig.write(packed)
    packed.replace(target)
    pads.write_bytes(probes)
    path.write_text(json.dumps(profiles,separators=(',', ':'))+'\n')


if __name__=='__main__':
    main()
