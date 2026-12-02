"""Joint-limited placement and sole geometry in authoring coordinates."""
import math
import numpy as np
import rig

def apply_limb(pose, side, front, target, rotation, blade_lift=0., blade_glide=0.,
               fixed_hip=False, hock_share=.11, bend_limit=None, sole_floor=None,
               elbow_pole=None):
    names = ('UpperFore','LowerFore','ForePaw') if front else ('Thigh','Shin','Hock','HindPaw')
    limb = [rig.indices[name+'_'+side] for name in names]
    pivot = rig.parents[limb[0]] if front else limb[0]
    segments = np.diff(rig.rest[limb], axis=0)
    lengths = np.linalg.norm(segments, axis=1)
    sign = 1 if side == 'L' else -1
    pose.sync(pivot)
    if front:
        pose.move(pivot,[0.,blade_lift,blade_glide])
    pose.sync(limb[0])
    to_paw = target-pose.positions[limb[0]]
    limit = rig.stride_reach(lengths[0] if front else lengths[0]+lengths[2],lengths[1],
                            math.radians(15 if front else 31))
    planar = np.linalg.norm(to_paw[[0,2]])
    height = math.sqrt(max(.01,limit*limit-planar*planar))
    # A small upward paw target can use joint flexion. A stretched target
    # needs the proximal pivot to follow first, while the segment lengths stay fixed.
    escape = min(0., height+to_paw[1])
    if not fixed_hip:
        pose.move(pivot,[0.,escape,0.])
    pose.sync(limb[0])
    if bend_limit is not None:
        bend=math.radians(bend_limit)
        if front:
            minimum=rig.stride_reach(*lengths,bend)
        else:
            thigh,shin,hock=lengths
            minimum=math.hypot(thigh+shin*math.cos(bend)+hock*math.cos(hock_share*bend),
                               shin*math.sin(bend)+hock*math.sin(hock_share*bend))
        required_y=math.sqrt(max(0.,minimum**2-planar**2))
        highest=pose.positions[limb[0],1]-required_y
        excess=target[1]-highest
        ramp=.025
        if excess>-ramp:
            shift=(excess+ramp)**2/(4.*ramp) if excess<ramp else excess
            target[1]=max(sole_floor,target[1]-shift)
            support=max(0.,target[1]-highest)
            if not fixed_hip:
                pose.move(pivot,[0.,support,0.])
            pose.sync(limb[0])
    if front:
        pole=rig.axis_rot('y',sign*5.).apply(segments[0]) if elbow_pole is None else elbow_pole
        rotations=rig.solve_chain(pose.positions[limb[0]],target,*segments,pole)
    else:
        pole=rig.axis_rot('y',-sign*3.).apply([0.,0.,1.])
        rotations=rig.solve_hind_stride(pose.positions[limb[0]],target,segments,lengths,pole,hock_share)
    for i, rot in zip(limb, (*rotations,rotation)):
        pose.rotate(i,rot)
    error=np.linalg.norm(pose.positions[limb[-1]]-target)
    assert error<2e-5,(side,front,error,np.linalg.norm(target-pose.positions[limb[0]]),lengths.sum())
    paw_name = names[-1]+'_'+side
    pose.sync(rig.indices[paw_name+'Pad'])
    if front:
        pose.sync(rig.indices['ForeKnuckle_'+side])


def ground_paw(paw, pitch, x, z, lift):
    rotation=rig.axis_rot('x',pitch)
    min_y=np.einsum('j,nj->n',rotation.as_matrix()[1],paw.sole).min()
    return np.array([x,rig.GROUND+lift-min_y,z]), rotation
