"""Build Rivergale's shared GLB and sole data for both engine adapters."""
import argparse
from functools import partial
import json
import math
from pathlib import Path
import sys

import numpy as np
from scipy.spatial.transform import Rotation

PACKAGE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PACKAGE))

import rig
from articulation_skin import add_articulation
from bake_soles import bake_gait_soles
from bundle import write_manifest
from forepaw import ForearmLedPaw
from gaits import run
from gltf import Glb, clip
from jump import jump
from posture import lookout, upright_walk
from scapula import skin_forequarters
from skin_continuity import stabilize_trunk
from stance_transition import author_transition, travel
from tuning import (BALANCED_PHASES, FREQUENCY, FULL_JUMP_RISE, HOP_RISE, JOG, JUMP_CROUCH, JUMP_TIME, RISE_TIME, SPRINT, STANCE,
                    STANCE_CHANGE_PERIOD, TAKEOFF, TOUCHDOWN, UPRIGHT_STANCE, UPRIGHT_STRIDE, UPRIGHT_TIME,
                    WALK_DURATION, WALK_STRIDE)
from walk import Pose, RollingPaw, walking_pose

SMOOTH = rig.smooth


def secondary_motion(pose,name,time,duration):
    wave=2.*math.pi*time/duration
    if name=='ForearmLedWalk':
        neck=rig.indices['Neck']
        head=rig.indices['Head']
        desired=pose.rotations[head]*rig.axis_rot('y',1.9*math.sin(wave-.62))*rig.axis_rot('x',1.15*math.sin(2.*wave-.90))
        pose.sync(neck)
        pose.rotate(head,desired)
    for side,sign in [('L',1),('R',-1)]:
        i=rig.indices['Ear_'+side]
        lag=wave+sign*.77
        if name in ('StandingJump','ChargedJump'):
            back=SMOOTH(.10,.25,time)*(1.-SMOOTH(.44,.68,time))
            lift=SMOOTH(.59,.73,time)*(1.-SMOOTH(.80,.91,time))
            pitch=12.*back-7.*lift+1.4*math.sin(lag*2.)
        else:
            pitch=3.1*math.sin(2.*lag-.9)+1.7*math.sin(lag)
        yaw=sign*(4.2*math.sin(lag-.25)+1.1*math.sin(2.*lag+.56))
        pose.local_rotation[i]=rig.axis_rot('y',yaw)*rig.axis_rot('x',pitch)*rig.axis_rot('z',sign*2.*math.sin(lag-.55))
        pose.sync(i)
    return pose


def build(source, output):
    before=Glb(source)
    rig.bind(before)
    model=Glb(source)
    stabilize_trunk(model,before.rest)
    add_articulation(model,before.rest)
    skin_joints, skin_weights=skin_forequarters(model,before.rest)
    model.doc['animations']=[]
    paws={name:RollingPaw(name,before.rest) for name in SPRINT.phases}
    walk_paws=paws.copy()
    sole_samples={}
    x, y, z = before.rest.T

    def joint_share(name):
        return np.sum(before.weights*(before.joints==rig.indices[name]),axis=1)

    for side,sign in [('L',1),('R',-1)]:
        front='ForePaw_'+side
        walk_paws[front]=ForearmLedPaw(front,before.rest,joint_share('ForeKnuckle_'+side),
                                         joint_share(front+'Pad'),pinky_roll=True)
        front_sole=(x*sign>0)&(y<-.89)&(z>.15)
        joints=before.joints[front_sole]
        sole_samples[front]=(joints,before.weights[front_sole],before.rest[front_sole,None,:]-rig.rest[joints])
    walk=partial(walking_pose,balanced=True,refined=True,torso_drop=.010,
                 shoulder_rotation=.75,rib_cage_motion=True)
    for name,duration,anim,extras in [
        ('ForearmLedWalk',WALK_DURATION,walk,{'stride_m':WALK_STRIDE, 'stance_fraction':STANCE, 'paw_phases':BALANCED_PHASES}),
        ('DiagonalJog',JOG.period,partial(run,gait=JOG,sole_samples=sole_samples),JOG.extras()),
        ('BoundSprint',SPRINT.period,partial(run,gait=SPRINT,sole_samples=sole_samples),SPRINT.extras()),
        ('RiseUpright',RISE_TIME,lookout,{}),
        ('UprightWalk',UPRIGHT_TIME,upright_walk,{'stride_m':UPRIGHT_STRIDE,
             'stance_fraction':UPRIGHT_STANCE,'paw_phases':{'HindPaw_L':0.,'HindPaw_R':.5}}),
        ('StandingJump',JUMP_TIME,jump,{'takeoff_s':TAKEOFF,'touchdown_s':TOUCHDOWN}),
        ('ChargedJump',JUMP_TIME,partial(jump,power=1.),{'takeoff_s':TAKEOFF,'touchdown_s':TOUCHDOWN}),
    ]:
        rate=2*FREQUENCY if name in ('BoundSprint','StandingJump','ChargedJump') else FREQUENCY
        times=np.linspace(0.,duration,round(duration*rate)+1,dtype=np.float32)
        gait_paws=walk_paws if name=='ForearmLedWalk' else paws
        clip(model,name,times,[secondary_motion(anim(float(t),gait_paws),name,float(t),duration) for t in times],rig.local)
        model.doc['animations'][-1]['extras']={'cycle_s':duration,**extras}
    ground_clips = {clip['name']: clip for clip in model.doc['animations']}
    def baked_pose(animation, t):
        # Use the exported clocks so a transition joins the actual
        # interpolated gait pose, including between two authored keys.
        model.anim = animation
        world = model.world_pose(t)
        pose = Pose()
        pose.positions = world[1:, :3, 3].copy()
        pose.rotations = list(Rotation.from_matrix(world[1:, :3, :3]))
        for i, parent in enumerate(rig.parents):
            inverse = pose.rotations[parent].inv() if parent >= 0 else Rotation.identity()
            position = pose.positions[i] - pose.positions[parent] if parent >= 0 else pose.positions[i]
            pose.translations[i] = inverse.apply(position)
            pose.local_rotation[i] = inverse * pose.rotations[i]
        return pose

    transition_soles = {}
    for name in walk_paws:
        side = 1 if name.endswith('L') else -1
        end = 1 if name.startswith('Fore') else -1
        rows = (x * side > 0) & (z * end > .15) & (y < -.89)
        joints = skin_joints[rows]
        transition_soles[name] = (joints, skin_weights[rows] / 255.,
                                  before.rest[rows, None, :] - rig.rest[joints])

    times = np.linspace(0., STANCE_CHANGE_PERIOD, round(2 * FREQUENCY * STANCE_CHANGE_PERIOD) + 1,
                        dtype=np.float32)
    for name, rising in (('WalkToUpright', True), ('UprightToWalk', False)):
        for suffix, phase in (('', 0.), ('Right', .5)):
            sample = author_transition(partial(baked_pose, ground_clips['ForearmLedWalk']),
                                       partial(baked_pose, ground_clips['UprightWalk']),
                                       transition_soles, rising, phase)
            poses = [sample(float(t)) for t in times[:-1]] + [sample(STANCE_CHANGE_PERIOD)]
            clip(model, name + suffix, times, poses, rig.local)
            model.doc['animations'][-1]['extras'] = {
                'cycle_s': STANCE_CHANGE_PERIOD, 'start_phase': phase,
                'stride_m': travel(1., rising), 'rising': rising,
            }
    output.mkdir(parents=True, exist_ok=True)
    model.save(output/'Rivergale.glb')
    # Preserve skinned sole samples in the same coordinate system as the GLB.
    soles=(y<-.89)&(abs(z)>.15)
    positions=before.rest[soles]
    probes=[]
    for v,joints,weights in zip(positions,skin_joints[soles],skin_weights[soles]/255.):
        probes.append({'position':dict(zip('xyz',map(float,v))),
                       'joints':joints.tolist(),'weights':weights.tolist()})
    data={'bones':[model.doc['nodes'][i]['name'] for i in model.doc['skins'][0]['joints']],'probes':probes}
    (output/'RivergaleSoles.json').write_text(json.dumps(data,separators=(',',':')))
    bake_gait_soles(output/'Rivergale.glb', output/'RivergaleWalkSoles.bin')
    bake_gait_soles(output/'Rivergale.glb', output/'RivergaleSprintSoles.bin', 'BoundSprint')
    profiles={a['name']:a['extras'] for a in model.doc['animations']}
    jump_profile={"crouch_s":JUMP_CROUCH,"tap_rise_m":HOP_RISE,"full_rise_m":FULL_JUMP_RISE}
    write_manifest(output, profiles, -rig.GROUND, jump_profile)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=PACKAGE / "source" / "RivergaleBase.glb")
    parser.add_argument("--output", type=Path, default=PACKAGE / "Build")
    args = parser.parse_args()
    build(args.source, args.output)
