"""Diagonal trot and rotary gallop."""
import math
import numpy as np
import rig
from contacts import apply_limb, ground_paw
from tuning import SPRINT
from walk import Pose
from axial_motion import stride_yaw

SMOOTH = rig.smooth

def sprint_foreleg(pose, side, target, orientation, sole_floor, *, recover_shoulder=True):
    shoulder, elbow, wrist = [rig.indices[name+'_'+side]
                             for name in ('UpperFore','LowerFore','ForePaw')]
    pose.sync(shoulder)
    upper, lower = np.diff(rig.rest[[shoulder,elbow,wrist]],axis=0)
    start = pose.positions[shoulder]
    delta = target-start
    planar = np.linalg.norm(delta[[0,2]])
    lengths = np.linalg.norm([upper,lower],axis=1)
    minimum = rig.stride_reach(*lengths, math.radians(66.))
    if recover_shoulder:
        comfortable=rig.stride_reach(*lengths, math.radians(75.))
        rise=sole_floor-start[1]+math.sqrt(max(0.,comfortable**2-planar**2))
        if rise>0.:
            # Support the low chest from the shoulder blade during the fold.
            # A smooth cap keeps it within its travel on the rib cage.
            blade=rig.parents[shoulder]
            pose.move(blade,[0.,.044*SMOOTH(0.,.050,rise),0.])
            pose.sync(shoulder)
            delta=target-start
            planar=np.linalg.norm(delta[[0,2]])
    highest = start[1]-math.sqrt(max(0.,minimum**2-planar**2))
    # Let the wrist trail the advancing shoulder without folding up into the chest.
    excess = target[1] - highest
    ramp = .035
    if excess > -ramp:
        correction = excess if excess >= ramp else (excess + ramp)**2 / (4. * ramp)
        target[1] = max(sole_floor, target[1] - correction)
    sign = 1 if side=='L' else -1
    pole = np.array([sign*.08,-.34,-1.])
    rotations = rig.solve_chain(start,target,upper,lower,pole)
    for joint,rotation in zip((shoulder,elbow,wrist),(*rotations,orientation)):
        pose.rotate(joint,rotation)
    error = np.linalg.norm(pose.positions[wrist]-target)
    assert error<2e-5,(side,error,np.linalg.norm(target-start),lengths.sum())
    pose.sync(rig.indices['ForePaw_'+side+'Pad'])
    pose.sync(rig.indices['ForeKnuckle_'+side])


def run(time, paws, gait, sole_samples):
    phase=time/gait.period
    cycle=2.*math.pi*phase
    drive=gait.drive
    gallop=gait is SPRINT
    extension=math.cos(cycle-2.*math.pi*.46)
    gather=.5-.5*extension
    hip_wave=math.cos(cycle-2.*math.pi*.40)
    front_wave=math.cos(cycle-2.*math.pi*.57)
    load=.5-.5*math.cos(2.*cycle-2.*math.pi*.52)
    p=Pose()
    axial_yaw=stride_yaw(cycle,.66 if gallop else .84)
    for name in ('Root','Pelvis','Spine','Chest','Neck','Head','TailBase'):
        i=rig.indices[name]
        if name=='Pelvis':
            height= -.043+.018*extension if gallop else -.010+.021*load
            p.translations[i]+=[.006*math.sin(cycle),height,-.015]
            p.local_rotation[i]=rig.axis_rot('x',2.9-4.2*hip_wave-2.5*gather if gallop else 1.4+1.3*math.sin(cycle))
        elif name=='Spine':
            p.local_rotation[i]=rig.axis_rot('x',2.5+7.5*extension+11.7*gather if gallop else .8*math.sin(2.*cycle-.8))
        elif name=='Chest':
            p.local_rotation[i]=rig.axis_rot('x',1.3-5.*front_wave+4.*gather if gallop else .5*math.sin(2.*cycle)) * rig.axis_rot('z',(2.75 if gallop else 1.35)*math.sin(cycle+.28))
        elif name=='Neck':
            p.local_rotation[i]=rig.axis_rot('y',1.8*math.sin(cycle-.35))*rig.axis_rot('x',1.4+2.8*front_wave)
        elif name=='Head':
            p.local_rotation[i]=(rig.axis_rot('y',2.1*math.sin(cycle-.8))*
                        rig.axis_rot('x',3.2+3.1*math.sin(cycle-.77) if gallop else 2.+1.6*math.sin(2.*cycle-1.1))*
                        rig.axis_rot('z',1.6*math.sin(cycle-.3)))
        elif name=='TailBase':
            p.local_rotation[i]=rig.axis_rot('x',-5.+3.5*math.sin(cycle-.65))
        if name in axial_yaw:
            p.local_rotation[i]=rig.axis_rot('y',axial_yaw[name])*p.local_rotation[i]
        p.sync(i)
    for side,sign in [('L',1),('R',-1)]:
        for height in ['Upper','Lower']:
            for level,suffix in enumerate(['','Tip']):
                i=rig.indices['Tail'+height+side+suffix]
                p.local_rotation[i]=rig.axis_rot('x',(4.-level)*math.sin(cycle-.8-.4*level))
                p.sync(i)
        for paw in [paws['ForePaw_'+side],paws['HindPaw_'+side]]:
            name=rig.joint_names[paw.index]
            f=(phase+gait.phases[name])%1.
            stance=gait.fore_stance if paw.fore else gait.hind_stance
            reach=gait.stride*(stance*.5-f)
            lift=0.
            roll=0.
            tuck=0.
            load=0.
            if f<stance:
                q=f/stance
                load=math.sin(math.pi*q)**2
                roll=13.*SMOOTH(.68,1.,q)-5.*(1.-SMOOTH(0.,.16,q))
            else:
                u=(f-stance)/(1.-stance)
                reach+=gait.stride*u**3*(10.+u*(-15.+6.*u))
                if gallop and paw.fore:
                    # Reverse direction earlier in the air. Contact speed at the
                    # start and end stays matched to the speed of the body.
                    reach+=gait.stride*(1.-stance)*7.2*(u*(1.-u))**2*(1.-2.*u)
                tuck=math.sin(math.pi*u)**2
                lift=((.060+.022*drive) if paw.fore else (.070+.032*drive))*tuck
                roll=13.*(1.-SMOOTH(0.,.8,u))
                roll+=((12.+12.*drive) if paw.fore else 8.)*tuck-5.*SMOOTH(.76,1.,u)
            pitch=paw.pitch+roll
            anchor,orient=ground_paw(paw,pitch,paw.rest[0]+sign*.012*tuck,
                                     paw.rest[2]+reach+(.010 if paw.fore else .048),lift)
            sole_floor=anchor[1]-lift
            roll_pivot=paw.toe if roll>0. else paw.heel
            anchor[2]+=(rig.axis_rot('x',paw.pitch).apply(roll_pivot)-orient.apply(roll_pivot))[2]
            if gallop and paw.fore:
                blade=rig.indices['Scapula_'+side]
                p.local_rotation[blade]=rig.axis_rot('x',-24.*reach+5.*load-3.*gather)*rig.axis_rot('z',sign*3.*load)
                recovery=SMOOTH(stance,.30,f)*(1.-SMOOTH(.39,.56,f))
                # Translate within the rib cage's frame. The wrist solver never
                # pulls the shoulder blade down to make a longer step.
                p.translations[blade]+=[sign*.014,.012+.040*tuck+.014*load+.046*recovery+.044*gather,.25*reach]
                p.sync(blade)
            elif paw.fore:
                blade=rig.indices['Scapula_'+side]
                p.local_rotation[blade]=rig.axis_rot('x',-5.5*reach/.275+4.*load)*rig.axis_rot('z',sign*3.*load)
            if not (gallop and paw.fore):
                apply_limb(p,side,paw.fore,anchor,orient,blade_lift=.019*tuck-.014*load,
                           blade_glide=.04*reach/.255,bend_limit=82. if gallop else None,
                           fixed_hip=gallop, hock_share=.24 if gallop else .11,
                           sole_floor=sole_floor)
            if gallop and paw.fore:
                sprint_foreleg(p,side,anchor,orient,sole_floor)
                joints, weights, relative=sole_samples[name]
                # In the deep gallop fold a few heel vertices follow the
                # forearm. Fit the contact using their real skin transforms.
                valid=np.unique(joints[weights>0])
                for _ in range(3):
                    y_axes=np.zeros_like(rig.rest)
                    y_axes[valid]=[p.rotations[i].as_matrix()[1] for i in valid]
                    heights=np.einsum('nkj,nkj->nk',y_axes[joints],relative)+p.positions[joints,1]
                    correction=rig.GROUND-float(np.min(np.sum(weights*heights,axis=1)))
                    if correction<=.0004:
                        break
                    anchor[1]+=correction
                    sprint_foreleg(p,side,anchor,orient,max(sole_floor,anchor[1]),recover_shoulder=False)
    return p
