"""Clip metadata for the runtime: loop flags, root motion, sync markers and the transition graph.
Written into each action's glTF extras and into Build/RivergaleRig2_clips.json."""
import json
from gaits_anim import WALK, TROT, GALLOP, JUMP, JUMP_FAR, CROUCH_S, HOLD_PERIOD, LEAP, leap_length
LIMB={'hind_l':'LH','hind_r':'RH','fore_l':'LF','fore_r':'RF'}
def markers(g):
    """Footfall markers (seconds). Every gait starts on LH down, so sync groups line up by name."""
    out=[]
    for key,off in g.phases.items():
        duty=g.duty_f if key.startswith('fore') else g.duty_h
        out.append({'name':LIMB[key]+'_down','t':round((off%1)*g.period,4)})
        out.append({'name':LIMB[key]+'_up','t':round(((off+duty)%1)*g.period,4)})
    return sorted(out,key=lambda m:m['t'])
def jt(J,u):  # seconds into a full jump with the shared crouch
    tc=J.CROUCH*J.period
    return CROUCH_S*u/J.CROUCH if u<=J.CROUCH else CROUCH_S+(u-J.CROUCH)/(1-J.CROUCH)*(J.period-tc)
def jump_marks(J,launch=False):
    off=CROUCH_S if launch else 0.
    m=[('takeoff_fore',J.t_off['fore']),('takeoff_hind',J.t_off['hind']),('land_fore',J.t_land['fore']),
       ('land_hind',J.t_land['hind'])]
    return [{'name':n,'t':round(jt(J,u)-off,4)} for n,u in m]
CLIPS={
 'Idle':{'loop':True},
 'Walk':{'loop':True,'sync_group':'Locomotion','sync_markers':markers(WALK)},
 'Trot':{'loop':True,'sync_group':'Locomotion','sync_markers':markers(TROT)},
 'Gallop':{'loop':True,'sync_group':'Locomotion','sync_markers':markers(GALLOP)},
 'Walk_Start':{'loop':False,'sync_markers':markers(WALK),'speed_ramp':'minjerk 0 -> Walk speed'},
 'Walk_Stop':{'loop':False,'sync_markers':markers(WALK),'speed_ramp':'minjerk Walk speed -> 0'},
 'Walk_To_Trot':{'loop':False,'note':'two strides; footfalls morph from lateral-sequence to diagonal pairs; ends on Trot frame 0'},
 'Trot_To_Walk':{'loop':False,'note':'two strides; ends on Walk frame 0'},
 'Gallop_Leap':{'loop':False,'in_place':True,'speed_mps':round(GALLOP.stride/GALLOP.period,3),
   'note':'starts and ends on Gallop frame 0; one approach stride, takeoff off both hinds, %.2f s flight, lands LF then RF'%LEAP.F,
   'sync_markers':[{'name':'takeoff','t':round(LEAP.PAUSE*GALLOP.period,4)},{'name':'land_LF','t':round(LEAP.PAUSE*GALLOP.period+LEAP.F,4)},
                   {'name':'land_RF','t':round(LEAP.PAUSE*GALLOP.period+LEAP.F+.066,4)},{'name':'LH_down','t':round(leap_length(),4)}]},
 'Jump':{'loop':False,'root_motion_m':JUMP.distance,'sync_markers':jump_marks(JUMP)},
 'Jump_Start':{'loop':False},
 'Jump_Hold':{'loop':True},
 'Jump_Launch':{'loop':False,'root_motion_m':JUMP.distance,'sync_markers':jump_marks(JUMP,True)},
 'Jump_Launch_Far':{'loop':False,'root_motion_m':JUMP_FAR.distance,'sync_markers':jump_marks(JUMP_FAR,True)},
}
TRANSITIONS=[
 # from, to, blend seconds, rule
 ('Idle','Walk_Start',0.15,'move input (0 s blend if Idle is at frame 0); Walk_Start ends on Walk frame 0'),
 ('Walk_Start','Walk',0.0,'clip end (poses match exactly)'),
 ('Walk','Walk_Stop',0.0,'stop input; enter at the next LH_down so the phase matches'),
 ('Walk_Stop','Idle',0.0,'clip end (Walk_Stop ends exactly on Idle frame 0)'),
 ('Walk','Walk_To_Trot',0.0,'speed rising past 1.0 m/s; enter at LH_down (Walk frame 0)'),
 ('Walk_To_Trot','Trot',0.0,'clip end (poses match exactly)'),
 ('Trot','Trot_To_Walk',0.0,'speed falling below 0.9 m/s; enter at LH_down'),
 ('Trot_To_Walk','Walk',0.0,'clip end (poses match exactly)'),
 ('Walk','Trot',0.25,'fallback blend when the morph can\'t wait for LH_down; sync group Locomotion'),
 ('Trot','Gallop',0.2,'speed > 2.4 m/s; sync group Locomotion'),
 ('Gallop','Gallop_Leap',0.0,'jump pressed while galloping; enter at the next LH_down (Gallop frame 0)'),
 ('Gallop_Leap','Gallop',0.0,'clip end (poses match exactly)'),
 ('Idle','Jump_Start',0.1,'jump pressed'),
 ('Walk','Jump_Start',0.2,'jump pressed while walking'),
 ('Jump_Start','Jump_Hold',0.0,'button still held at clip end (poses match exactly)'),
 ('Jump_Start','Jump_Launch',0.0,'button released at clip end (tap = Jump)'),
 ('Jump_Hold','Jump_Launch',0.08,'release with charge < 0.6 s'),
 ('Jump_Hold','Jump_Launch_Far',0.08,'release with charge >= 0.6 s'),
 ('Jump_Launch','Idle',0.1,'clip end (ends on the standing pose = Idle frame 0)'),
 ('Jump_Launch','Walk',0.25,'move input after land_hind'),
]
def write_json(path):
    json.dump({'fps':30,'clips':CLIPS,'transitions':[dict(zip(('from','to','blend_s','rule'),t)) for t in TRANSITIONS]},
              open(path,'w'),indent=1)
