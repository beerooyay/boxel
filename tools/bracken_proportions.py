"""Shorten Bracken's rear metatarsus and keep the original paw contact tracks."""
import base64
import struct

import numpy as np
from scipy.spatial.transform import Rotation

from aven_stride import lengths, sample_animation, smooth, swing, transform, transpose, unit, world_pose
from bracken_contacts import BOUND_DOWN, CHAINS, pad_probes, sole


def restore_proportions(rig, pads):
    """Recover the original bind assets before re-running the full staging pass."""
    saved = rig.json.get('extras', {}).pop('brackenProportionsSource', None)
    if saved is None:
        return pads
    for node, translation in zip(rig.json['nodes'], saved['translations']):
        if translation is None:
            node.pop('translation', None)
        else:
            node['translation'] = translation
    rig.json['skins'][0]['inverseBindMatrices'] = saved['inverseBindMatrices']
    rig.json['meshes'][0]['primitives'][0]['attributes'] = saved['attributes']
    return base64.b64decode(saved['pads'])


def shape(points, heel, hock):
    """Compress the surface between the heel and hock, easing into the rump."""
    out = points.copy()
    y, z = points[:,1], points[:,2]
    rear = 1-smooth((z-.13)/.37)
    height = hock[1]-heel[1]
    # This rounded clamp has unit slope between the two cartilage zones,
    # leaving the digits and the sole at their original thickness.
    def ramp(t, width=.019):
        return np.where(t<0,0,np.where(t<width,t*t/(2*width),t-width/2))
    amount = rear*(ramp(y-heel[1]+.0095)-ramp(y-hock[1]+.0095))/height
    out[:,1:3] -= .5*amount[:,None]*(hock[1:3]-heel[1:3])
    return out


def edit_pad_bytes(data, deform):
    out = bytearray(data)
    at = 4
    assert out[:4]==b'PAD1'

    def count():
        nonlocal at
        number, = struct.unpack_from('<I',out,at)
        at += 4
        return number

    for _ in range(4):
        for _ in range(count()):
            for _ in range(count()):
                at += 32
                x,z,y,w = struct.unpack_from('<4f',out,at)
                a,b,c = 100*deform(np.array([[x,y,z]])/100)[0]
                struct.pack_into('<4f',out,at,a,c,b,w)
                at += 16
    assert at==len(out)
    return bytes(out)


def loaded_crouch(name, phase, time, profile):
    if name in ('Running_Leap','Jump_Launch'):
        land = profile['jump']['land']
        peak = .10 if name=='Jump_Launch' else .077
        return smooth((time-land)/peak)*(1-smooth((time-land-peak)/.148))
    if name=='Bound':
        # The front pair arrests the chest before the hinds move back under it.
        q = (phase-BOUND_DOWN[3])%1
        return smooth(q/.15)*(1-smooth((q-.15)/.23))
    return np.zeros_like(time)


def retarget(name, p, r, rest, new_rest, names, order, parents, samples, revised, times, profile):
    old_p, old_r = world_pose(p,r,order,parents)
    offset = new_rest-rest
    out_p, out_r = old_p+offset, old_r.copy()
    time = times.astype(float)
    drop = loaded_crouch(name,time/time[-1],time,profile)
    pelvis, chest = names.index('Pelvis'),names.index('Chest')
    front = smooth((rest[:,2]-rest[pelvis,2])/(rest[chest,2]-rest[pelvis,2]))
    water = name in ('Swim','Upright','UprightIdle')
    for i in order:
        if i in parents and names[i] not in ('Bracken','Root'):
            if not water:
                out_p[:,i,1] -= .021*front[i]+drop*(.020+.035*front[i])
            out_p[:,i,2] -= .037*drop*(1-front[i])

    for i, (old_pad, new_pad) in enumerate(zip(samples,revised)):
        side = 'L' if i<2 else 'R'
        fore = i%2==1
        upper, lower, ankle, paw = [names.index(k+'_'+side) for k in CHAINS[fore]]
        a = np.linalg.norm(new_rest[lower]-new_rest[upper])
        b = np.linalg.norm(new_rest[ankle]-new_rest[lower])
        first = old_p[:,lower]-old_p[:,upper]
        second = old_p[:,ankle]-old_p[:,lower]
        end = (old_p[:,paw]-old_p[:,ankle])*(1. if fore else .5)
        source = sole(old_p,old_r,old_pad)
        if not fore:
            airborne = smooth((source[:,1]-profile['floor']-.014)/.075)
            # Bring the unloaded knee up and forward to clear the floor as
            # the body settles onto the loaded pair. The touch points persist.
            tuck = airborne*drop
            source[:,1] += .106*tuck
            source[:,2] += .036*tuck
            out_p[:,upper,1] += .030*drop
        # Start with new ankle geometry posed at the same terminal joint.
        out_p[:,paw] = old_p[:,paw]
        out_p[:,ankle] = out_p[:,paw]-end
        target = out_p[:,ankle]+source-sole(out_p,out_r,new_pad)
        # When a foreshortened leg is at full reach, allow the scapula or
        # hip to travel toward the loaded foot before the toes have to slip.
        for step in range(3):
            root = out_p[:,upper].copy()
            delta = target-root
            d = lengths(delta)
            axis = unit(delta)
            if not water and step==0:
                excess = np.maximum(0,d-.99*(a+b))
                permitted = .028 if fore else .042
                shift = axis*np.minimum(excess,permitted)
                out_p[:,upper] += shift
                if fore:
                    out_p[:,names.index('Scapula_'+side)] += shift
                root += shift
                d = lengths(target-root)
            reach = np.clip(d,abs(a-b)+.0003,a+b-.0008)
            along = (a*a-b*b+reach**2)/(2*reach)
            natural = unit(first-axis*np.sum(first*axis,axis=1,keepdims=True))
            if not fore:
                # Under weight, fold the stifle up into the flank while its
                # hock stays behind it. Preserve the existing sideways pole.
                natural += drop[:,None]*np.array([0.,.75,.42])
            pole = unit(natural-axis*np.sum(natural*axis,axis=1,keepdims=True))
            knee = root+axis*along+pole*np.sqrt(np.maximum(0,a*a-along**2))
            out_p[:,lower] = knee
            out_p[:,ankle] = root+axis*reach
            out_p[:,paw] = out_p[:,ankle]+end
            out_r[:,upper] = swing(first,knee-root)@old_r[:,upper]
            out_r[:,lower] = swing(second,out_p[:,ankle]-knee)@old_r[:,lower]
            if step<2:
                target += source-sole(out_p,out_r,new_pad)

    for i in order:
        if i in parents:
            parent = parents[i]
            inv = transpose(out_r[:,parent])
            p[:,i] = transform(inv,out_p[:,i]-out_p[:,parent])
            r[:,i] = inv@out_r[:,i]


def remodel(rig, profile, original_pads, rest_p, rest_r, order, parents, writer):
    rest, axes = world_pose(rest_p[None],rest_r[None],order,parents)
    rest, axes = rest[0],axes[0]
    names = rig.names
    heel, hock = (rest[names.index(name+'_L')] for name in ('HindPaw','Hock'))

    def deform(points):
        return shape(points,heel,hock)

    reshaped = deform(rest)
    for name in ('Bracken','Root'):
        i = names.index(name)
        reshaped[i] = rest[i]
    for side in 'LR':
        ankle, paw = (names.index(name+'_'+side) for name in ('Hock','HindPaw'))
        reshaped[paw] = rest[paw]
        reshaped[ankle] = .5*(rest[ankle]+rest[paw])
        for name in ('Shin','Thigh'):
            i = names.index(name+'_'+side)
            reshaped[i] = rest[i]+reshaped[ankle]-rest[ankle]
    changed_bind = rest_p.copy()
    for i,parent in parents.items():
        changed_bind[i] = axes[parent].T@(reshaped[i]-reshaped[parent])

    skin = rig.json['skins'][0]
    primitive = rig.json['meshes'][0]['primitives'][0]
    attributes = primitive['attributes']
    nodes = rig.json['nodes']
    old_pads = pad_probes(rig,original_pads)
    rig.json['extras']['brackenProportionsSource'] = {
        'translations':[n.get('translation') for n in nodes],
        'inverseBindMatrices':skin['inverseBindMatrices'], 'attributes':dict(attributes),
        'pads':base64.b64encode(original_pads).decode('ascii'),
    }
    # Keep the same UVs and weights. Move the actual skin and transform its
    # normal field through the same deformation.
    positions = np.array(rig.read(attributes['POSITION']))
    normals = np.array(rig.read(attributes['NORMAL']))
    epsilon = 1e-5
    jacobian = np.stack([(deform(positions+step)-deform(positions-step))/(2*epsilon)
                         for step in epsilon*np.eye(3)],axis=-1)
    revised_normals = unit(np.linalg.solve(transpose(jacobian),normals[:,:,None])[:,:,0])
    attributes['POSITION'] = rig.add(deform(positions).tolist(),'VEC3',True)
    attributes['NORMAL'] = rig.add(revised_normals.tolist(),'VEC3')
    matrices = np.zeros((len(skin['joints']),4,4))
    matrices[:,:3,:3] = axes[skin['joints']]
    matrices[:,:3,3] = reshaped[skin['joints']]
    matrices[:,3,3] = 1.
    skin['inverseBindMatrices'] = rig.add(transpose(np.linalg.inv(matrices)).reshape(-1,16).tolist(),'MAT4')
    new_pad_bytes = edit_pad_bytes(original_pads,deform)
    new_pads = pad_probes(rig,new_pad_bytes)

    clips = []
    for animation in rig.json['animations']:
        p,r,t,_ = sample_animation(rig,animation,rest_p,rest_r)
        name = animation['name']
        retarget(name,p,r,rest,reshaped,names,order,parents,old_pads,new_pads,t,profile)
        clips.append(writer(rig,name,t,p,r,changed_bind,rest_r))
    for i in parents:
        if np.max(abs(changed_bind[i]-rest_p[i]))>1e-8:
            nodes[i]['translation'] = changed_bind[i].tolist()
    rig.json['animations'] = clips
    return new_pad_bytes
