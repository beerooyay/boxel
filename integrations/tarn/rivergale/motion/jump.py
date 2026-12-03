"""Rear-leg launch, flight articulation and staggered landing."""
import math
import numpy as np
import rig
from contacts import apply_limb, ground_paw
from tuning import HOP_RISE, JUMP_CROUCH, JUMP_TIME, RISE_PITCH, TAKEOFF, TOUCHDOWN
from walk import Pose

SMOOTH = rig.smooth

def air_arc(time, start, end):
    u=float(np.clip((time-start)/(end-start),0.,1.))
    return 4.*u*(1.-u)


def jump_paw(paw, side, time, flight, power, tuck):
    # At takeoff each pair rolls over its toes. The rear pair keeps its
    # support through the chest lift and leaves one paw at a time.
    if paw.fore:
        toe_off=.153 if side=='L' else .176
        touchdown=TOUCHDOWN+(.022 if side=='L' else 0.)
        base=.016
        raise_paws=SMOOTH(toe_off,TAKEOFF+.018,time)*(1.-SMOOTH(.12,.61,flight))
        early_lift=(.166+.115*power)*raise_paws
        tuck_lift=(.05+.055*power)*tuck
        tuck_back=(.073+.063*power)*tuck
        reach=(.091+.060*power)*SMOOTH(.43,.91,flight)
        roll=(10.+12.*power)*raise_paws+16.*tuck-6.*SMOOTH(.59,.96,flight)
        toe_roll=11.
    else:
        toe_off=TAKEOFF-(.021 if side=='R' else 0.)
        touchdown=.785 if side=='L' else .808
        base=.028
        early_lift=0.
        tuck_lift=(.069+.074*power)*tuck
        tuck_back=-(.081+.058*power)*tuck
        reach=(.046+.034*power)*SMOOTH(.47,.95,flight)
        roll=15.*tuck-3.*SMOOTH(.62,.99,flight)
        toe_roll=24.+8.*power
    first_pair=paw.fore==(side=='R')
    reset_start=.866 if first_pair else .930
    reset_end=.927 if first_pair else JUMP_TIME
    reset=1.-SMOOTH(reset_start,reset_end,time)
    arc=air_arc(time,toe_off,touchdown)
    pitch=paw.pitch+roll*arc+toe_roll*SMOOTH(toe_off-.045,toe_off,time)*(1.-SMOOTH(toe_off,toe_off+.080,time))
    if time>=touchdown:
        lift=(.013 if paw.fore else .010)*air_arc(time,reset_start,reset_end)
        forward=base+reach*reset
    else:
        lift=(.254+.031*power)*arc+early_lift+tuck_lift
        forward=base+reach-tuck_back
    target,orientation=ground_paw(paw,pitch,paw.rest[0],paw.rest[2]+forward,lift)
    toe_offset=rig.axis_rot('x',paw.pitch).apply(paw.toe)-orientation.apply(paw.toe)
    target[2]+=toe_offset[2]
    return target, orientation


def jump(time, paws, power=0.):
    flight=float(np.clip((time-TAKEOFF)/(TOUCHDOWN-TAKEOFF),0.,1.))
    air=air_arc(time,TAKEOFF,TOUCHDOWN)
    crouch=SMOOTH(0.,JUMP_CROUCH,time)*(1.-SMOOTH(JUMP_CROUCH,TAKEOFF,time))
    front_load=SMOOTH(.022,.151,time)*(1.-SMOOTH(.151,.203,time))
    rise=(.35+.19*power)*SMOOTH(.147,TAKEOFF,time)*(1.-SMOOTH(.09,.52,flight))
    tuck=SMOOTH(.06,.36,flight)*(1.-SMOOTH(.45,.84,flight))
    prepare=SMOOTH(.48,.91,flight)*(1.-SMOOTH(.729,.827,time))
    fore_land=SMOOTH(.715,.775,time)*(1.-SMOOTH(.775,.923,time))
    land=SMOOTH(.751,.828,time)*(1.-SMOOTH(.828,JUMP_TIME,time))
    effort=.55+.45*power
    elbow_drive=SMOOTH(0.,.123,time)*(1.-SMOOTH(.886,JUMP_TIME,time))
    p=Pose()
    for name in ('Root','Pelvis','Spine','Chest','Neck','Head','TailBase'):
        i=rig.indices[name]
        if name=='Pelvis':
            p.translations[i]+=[0.,HOP_RISE*air-(.191+.084*power)*crouch-(.098+.068*power)*land,
                                -(.055+.022*power)*crouch-.021*rise+.033*land]
            angle=RISE_PITCH[name]*rise-(12.+7.*power)*crouch+(8.*tuck+8.*prepare)*effort+5.*land
            p.local_rotation[i]=rig.axis_rot('x',angle)
        elif name=='Spine':
            angle=RISE_PITCH[name]*rise+(6.+4.*power)*crouch+(13.*tuck-5.*prepare)*effort+5.*fore_land
            p.local_rotation[i]=rig.axis_rot('x',angle)
        elif name=='Chest':
            angle=(4.+2.*power)*front_load-6.*rise-(5.*tuck+8.*prepare)*effort+(6.+3.*power)*fore_land
            p.local_rotation[i]=rig.axis_rot('x',angle)*rig.axis_rot('z',2.2*effort*math.sin(2.*math.pi*flight)*air)
        elif name=='Neck':
            angle=-5.*front_load+RISE_PITCH[name]*rise+(-8.*tuck-6.*prepare)*effort-4.*fore_land
            p.local_rotation[i]=rig.axis_rot('x',angle)
        elif name=='Head':
            p.rotate(i,rig.axis_rot('x',3.*front_load-25.*rise+(3.*tuck+6.*prepare)*effort+5.*fore_land))
            continue
        elif name=='TailBase':
            p.local_rotation[i]=rig.axis_rot('x',(-30.*rise+16.*tuck-20.*prepare)*effort+7.*land)
        p.sync(i)
    for side,sign in [('L',1),('R',-1)]:
        upper=rig.indices['UpperFore_'+side]
        elbow=rig.indices['LowerFore_'+side]
        neutral=rig.axis_rot('y',sign*5.).apply(rig.rest[elbow]-rig.rest[upper])
        pole=neutral+elbow_drive*(np.array([sign*.08,-.34,-1.])-neutral)
        for height in ('Upper','Lower'):
            for depth,suffix in enumerate(('','Tip')):
                i=rig.indices['Tail'+height+side+suffix]
                lag=flight*math.pi*2.-.49*depth-.27*(height=='Lower')-.17*sign
                p.local_rotation[i]=rig.axis_rot('x',math.sin(lag)*air*effort*(4.+2.*depth))
                p.sync(i)
        for name in ('ForePaw_'+side,'HindPaw_'+side):
            paw=paws[name]
            anchor,orient=jump_paw(paw,side,time,flight,power,tuck)
            if paw.fore:
                blade=rig.indices['Scapula_'+side]
                p.local_rotation[blade]=rig.axis_rot('x',-13.*crouch-13.*rise+6.*prepare)
                # As the forepaws tuck, allow them to trail a sliding blade
                # rather than folding the whole forearm into the brisket.
                sole_floor=rig.GROUND-np.einsum('j,nj->n',orient.as_matrix()[1],paw.sole).min()
            else:
                sole_floor=None
            apply_limb(p,side,paw.fore,anchor,orient,
                       blade_lift=.026*front_load+.020*rise+.046*tuck-.013*fore_land,
                       blade_glide=-.021*front_load+.060*rise+.023*prepare,
                       fixed_hip=not paw.fore,hock_share=.11+.20*crouch+.10*tuck,
                       elbow_pole=pole,bend_limit=111. if paw.fore else None,sole_floor=sole_floor)
    return p
