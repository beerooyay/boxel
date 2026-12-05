"""Bracken's contact tracks on the packed web skeleton, in model-space metres."""
import struct
from io import BytesIO
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation

from aven_stride import lengths, swing, transform, transpose, unit, world_pose, smooth

# LH, LF, RH, RF. The hind pair drives, then the opposite fore leads the catch.
BOUND_DOWN = np.array([0., .55, .12, .43])
BOUND_DUTY = np.array([.34, .33, .34, .33])
CHAINS = (('Thigh', 'Shin', 'Hock', 'HindPaw'), ('UpperFore', 'LowerFore', 'Carpus', 'ForePaw'))


def pad_probes(rig, path):
    """Read the same weighted material samples the game uses under the paws."""
    with (BytesIO(path) if isinstance(path, bytes) else Path(path).open('rb')) as stream:
        if stream.read(4) != b'PAD1':
            raise ValueError('Invalid Bracken paw probes')

        def count():
            return struct.unpack('<I', stream.read(4))[0]

        pads = []
        for _ in range(4):
            samples = []
            for _ in range(count()):
                xyz = []
                for _ in range(count()):
                    name = stream.read(32).split(b'\0')[0].decode()
                    x, z, y, w = struct.unpack('<4f', stream.read(16))
                    xyz.append((rig.names.index(name), np.array([x,y,z,100.])/100, w))
                samples.append(xyz)
            pads.append(samples)

    skin = rig.json['skins'][0]
    raw = rig.raw(skin['inverseBindMatrices'], 'f', 16)
    matrix = {i: np.array(m).reshape(4,4).T for i,m in zip(skin['joints'],raw)}
    return [[[(i,(matrix[i]@p)[:3],w) for i,p,w in sample] for sample in paw] for paw in pads]


def sole(p, r, pad):
    points = np.stack([sum((p[:,i]+transform(r[:,i],q))*w for i,q,w in sample)
                       for sample in pad],axis=1)
    centroid = points.mean(axis=1)
    centroid[:,1] = np.sort(points[:,:,1],axis=1)[:,int(.17*points.shape[1])]
    return centroid


def pose_neck(local_r, names, phase, down, fast=False):
    # Phase lag follows the front load through the collar to the poll. The
    # muzzle follows a smaller, later arc, so it does not move in one block.
    a = 2*np.pi*(phase-down[1])
    front = np.sin(a)+.33*np.sin(2*a-.4) if fast else np.sin(2*a)
    lower = 4.4 if fast else 3.9
    for name, pitch, yaw in (
        ('Neck', 4.+lower*front, 2.6*np.sin(a-.62)),
        ('Head', -3.-.68*lower*np.sin((a if fast else 2*a)-.52), 1.5*np.sin(a-1.25)),
    ):
        n = names.index(name)
        axes = np.radians(np.column_stack((pitch, yaw, .75*np.sin(a-.6))))
        local_r[:,n] = Rotation.from_rotvec(axes).as_matrix()@local_r[:,n]


def fit_tracks(local_p, local_r, names, order, parents, rest_p, rest_r, pads, goals, pitch):
    """Keep each selected sole on its animation track using fixed-length limb IK."""
    p, r = world_pose(local_p, local_r, order, parents)
    for i, samples in enumerate(pads):
        fore = i%2 == 1
        side = 'L' if i<2 else 'R'
        sign = 1 if side=='L' else -1
        upper, lower, ankle, paw = [names.index(j+'_'+side) for j in CHAINS[fore]]
        socket = p[:,upper].copy()
        # Point the pad forward and roll through toe-off around its own ankle.
        tip = Rotation.from_rotvec(np.column_stack((pitch[:,i],pitch[:,i]*0,pitch[:,i]*0))).as_matrix()
        tip = tip@rest_r[paw]
        adjustment = goals[:,i]-sole(p,r,samples)
        base_offset = rest_p[paw]-rest_p[ankle]
        neutral_end = (goals[:,i,2]-rest_p[paw,2])*(.83 if fore else .62)
        flex = np.clip(-neutral_end/(.145 if fore else .21),-.78,.78)
        end_rot = Rotation.from_rotvec(np.column_stack((flex,flex*0,flex*0))).as_matrix()
        end = transform(end_rot,base_offset)
        source_a = p[:,lower]-socket
        source_b = p[:,ankle]-p[:,lower]
        a, b = lengths(source_a), lengths(source_b)

        # Two small corrections compensate for the skin between the toe and
        # ankle bones. That skin must put its pad down in the same place as IK.
        aim = p[:,paw]+adjustment
        goal = aim-end
        for attempt in range(3):
            if fore:
                blade = names.index('Scapula_'+side)
                reach = goal-socket
                reserve = np.maximum(0, lengths(reach)-.985*(a+b))
                shift = unit(reach)*reserve
                if attempt==0:
                    p[:,blade] += shift
                    p[:,upper] += shift
            base = p[:,upper]
            axis = unit(goal-base)
            dist = np.clip(lengths(goal-base),abs(a-b)+.0003,a+b-.0014)
            along = (a*a-b*b+dist*dist)/(2*dist)
            natural = np.array([(.18 if fore else .13)*sign,0.,-1. if fore else 1.])
            pole = unit(natural-axis*np.sum(natural*axis,axis=1,keepdims=True))
            hinge = base+axis*along+pole*np.sqrt(np.maximum(0,a*a-along*along))
            p[:,lower], p[:,ankle] = hinge, base+axis*dist
            p[:,paw] = p[:,ankle]+end
            r[:,upper] = swing(rest_p[lower]-rest_p[upper]+np.zeros_like(hinge),hinge-base)@rest_r[upper]
            r[:,lower] = swing(rest_p[ankle]-rest_p[lower]+np.zeros_like(hinge),p[:,ankle]-hinge)@rest_r[lower]
            r[:,ankle] = swing(base_offset+np.zeros_like(end),end)@rest_r[ankle]
            r[:,paw] = tip
            if attempt < 2:
                goal += goals[:,i]-sole(p,r,samples)

    for i in order:
        parent = parents.get(i)
        if parent is not None:
            inv = transpose(r[:,parent])
            local_p[:,i] = transform(inv,p[:,i]-p[:,parent])
            local_r[:,i] = inv@r[:,i]


def bound(local_p, local_r, rest_local, names, order, parents, pads, phase, stride, floor):
    rest_p,rest_r = world_pose(rest_local[0][None],rest_local[1][None],order,parents)
    rest_p,rest_r = rest_p[0],rest_r[0]
    pelvis = names.index('Pelvis')
    local_p[:,pelvis,1] = rest_local[0][pelvis,1]-.037 + .009*np.cos(2*np.pi*(phase-.31))
    for name in ('Pelvis','Spine','Chest','Neck','Head'):
        i = names.index(name)
        delta = Rotation.from_matrix(rest_local[1][i].T@local_r[:,i]).as_rotvec()
        local_r[:,i] = rest_local[1][i]@Rotation.from_rotvec(delta*np.array([.36,.42,.43])).as_matrix()
    pose_neck(local_r,names,phase,BOUND_DOWN,fast=True)
    targets = []
    angle = []
    for i,pad in enumerate(pads):
        fore = i%2 == 1
        neutral = sole(rest_p[None],rest_r[None],pad)[0]
        q = (phase-BOUND_DOWN[i])%1
        t = np.clip((q-BOUND_DUTY[i])/(1-BOUND_DUTY[i]),0,1)
        load = np.clip(q/BOUND_DUTY[i],0,1)
        arc = np.sin(np.pi*t)**2
        push = .20*smooth((load-.73)/.27)-.12*(1-smooth(load/.19))
        recovery = .20*(1-smooth(t/.34))-.12*smooth((t-.55)/.27)
        roll = np.where(q<BOUND_DUTY[i],push,recovery)
        x = neutral[0]+np.sign(neutral[0])*(.011 if fore else .003)*(1+.42*arc)
        z = neutral[2] + stride*(.5*BOUND_DUTY[i]-q+smooth(t)) + (.027 if fore else .038)
        y = floor+.002+(.096 if fore else .146)*arc
        targets.append(np.column_stack((x,y,z)))
        angle.append(roll+(.28 if fore else .37)*arc)
    goals = np.stack(targets,axis=1)
    fit_tracks(local_p,local_r,names,order,parents,rest_p,rest_r,pads,goals,np.stack(angle,axis=1))
