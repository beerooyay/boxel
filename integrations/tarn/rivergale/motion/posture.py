"""Rise and two-paw locomotion."""
import math
import numpy as np
import rig
from contacts import apply_limb, ground_paw
from tuning import RISE_PITCH, RISE_TIME, UPRIGHT_HEEL_ANGLE, UPRIGHT_STANCE, UPRIGHT_STRIDE, UPRIGHT_TIME
from walk import Pose

SMOOTH = rig.smooth

def upright_arm(p,side,sign,release,anchor,orient):
    blade=rig.indices['Scapula_'+side]
    upper=rig.indices['UpperFore_'+side]
    elbow=rig.indices['LowerFore_'+side]
    wrist=rig.indices['ForePaw_'+side]
    p.sync(blade)
    p.sync(upper)
    a=rig.rest[elbow]-rig.rest[upper]
    b=rig.rest[wrist]-rig.rest[elbow]
    open_arm=rig.axis_rot('z',sign*12.)*rig.axis_rot('x',-15.)
    sweep=rig.axis_rot('y',-sign*4.)*rig.axis_rot('x',-47.)
    goal=p.positions[upper]+open_arm.apply(a)+sweep.apply(b)
    anchor+=(goal-anchor)*release
    apply_limb(p,side,True,anchor,orient*rig.axis_rot('x',37.*release))


def upright_hind_leg(pose, side, target, paw_rotation, flatten, heel_angle=UPRIGHT_HEEL_ANGLE):
    thigh,shin,hock,paw=[rig.indices[name+'_'+side]
                         for name in ('Thigh','Shin','Hock','HindPaw')]
    upper, lower, rear_foot=np.diff(rig.rest[[thigh,shin,hock,paw]],axis=0)
    sign=1 if side=='L' else -1
    knee_pole=np.array([sign*.052,0.,1.])
    pose.sync(thigh)
    hip=pose.positions[thigh]
    if flatten<1.:
        standing=rig.solve_hind_stride(hip,target,(upper,lower,rear_foot),
                         np.linalg.norm([upper,lower,rear_foot],axis=1),knee_pole)
        standing_dir=standing[-1].apply(rear_foot)/np.linalg.norm(rear_foot)
    heel=math.radians(heel_angle)
    low_heel=np.array([sign*.14,-math.sin(heel),math.cos(heel)])
    direction=low_heel if flatten==1. else standing_dir+(low_heel-standing_dir)*flatten
    foot_rotation=rig.aim(rear_foot,direction)
    # Solve from the low heel back to the hip. A planted paw determines
    # the hock position via the entire rear-foot bone.
    heel_target=target-foot_rotation.apply(rear_foot)
    leg=rig.solve_chain(hip,heel_target,upper,lower,knee_pole)
    for joint,rotation in zip((thigh,shin,hock,paw),(*leg,foot_rotation,paw_rotation)):
        pose.rotate(joint,rotation)
    error=np.linalg.norm(pose.positions[paw]-target)
    assert error<2e-5,(side,error,hip,heel_target)
    pose.sync(rig.indices['HindPaw_'+side+'Pad'])


def lookout(time, paws):
    progress=time/RISE_TIME
    load=SMOOTH(0.,.24,progress)
    rise=SMOOTH(.12,.95,progress)
    release=SMOOTH(.18,.78,progress)
    p=Pose()
    for name in ('Root','Pelvis','Spine','Chest','Neck','Head','TailBase'):
        i=rig.indices[name]
        if name=='Pelvis':
            sink=SMOOTH(.30,1.,rise)
            p.translations[i]+=[0.,-.054*load+.146*rise-.169*sink,-.145*load-.047*rise]
        elif name=='TailBase':
            p.local_rotation[i]=rig.axis_rot('x',27.*rise)
        if name in RISE_PITCH:
            p.local_rotation[i]=rig.axis_rot('x',RISE_PITCH[name]*rise)
        p.sync(i)
    for side,sign in [('L',1),('R',-1)]:
        for height in ['Upper','Lower']:
            for suffix in ['','Tip']:
                p.sync(rig.indices['Tail'+height+side+suffix])
        rear=paws['HindPaw_'+side]
        anchor, orient=ground_paw(rear,rear.pitch,rear.rest[0],rear.rest[2]+.028,0.)
        upright_hind_leg(p,side,anchor,orient,SMOOTH(.24,.90,rise))
        fore=paws['ForePaw_'+side]
        anchor,orient=ground_paw(fore,fore.pitch,fore.rest[0],fore.rest[2]+.016,0.)
        upright_arm(p,side,sign,release=release,anchor=anchor,orient=orient)
    return p


def upright_walk(time, paws):
    phase=time/UPRIGHT_TIME
    wave=math.sin(2.*math.pi*(phase-.045))
    p=lookout(RISE_TIME,paws)
    pelvis=rig.indices['Pelvis']
    p.translations[pelvis]+=[.024*wave,-.027+.014*wave**2,0.]
    p.local_rotation[pelvis]=rig.axis_rot('y',3.*wave)*p.local_rotation[pelvis]
    chest=rig.indices['Chest']
    p.local_rotation[chest]=rig.axis_rot('y',-2.*wave)*rig.axis_rot('z',-2.6*wave)
    for i in range(len(rig.rest)):
        p.sync(i)
    for side,sign in [('L',1),('R',-1)]:
        paw=paws['HindPaw_'+side]
        f=(phase+(0. if side=='L' else .5))%1.
        reach=UPRIGHT_STRIDE*(UPRIGHT_STANCE*.5-f)
        lift=0.
        pitch=paw.pitch
        heel_angle=UPRIGHT_HEEL_ANGLE
        if f<UPRIGHT_STANCE:
            support=f/UPRIGHT_STANCE
            pitch+=2.5*SMOOTH(.89,1.,support)
        else:
            u=(f-UPRIGHT_STANCE)/(1.-UPRIGHT_STANCE)
            reach+=UPRIGHT_STRIDE*u**3*(10.+u*(-15.+6.*u))
            lift=.047*math.sin(math.pi*u)**2
            pitch+=2.5*(1.-SMOOTH(0.,.56,u))
            heel_angle+=7.*math.sin(math.pi*u)**2
        anchor,orient=ground_paw(paw,pitch,paw.rest[0]+sign*.018,
                                 paw.rest[2]+.085+reach,lift)
        upright_hind_leg(p,side,anchor,orient,1.,heel_angle)
    return p
