"""Seam check: max joint distance between the end of one clip and the start of the next (should be ~0 mm)."""
import sys; sys.path.insert(0,str(__import__('pathlib').Path(__file__).resolve().parent))
from gaits_anim import *
rig,me=open_rig(WORK+'/rivergale_v2.blend')
J=[b.name for b in rig.data.bones if b.use_deform]
def snap(fn,t):
    r=fn(t); bpy.context.view_layer.update(); X=r[0] if isinstance(r,tuple) else 0.
    return {b:(rig.pose.bones[b].head+Vec((0,X,0))).copy() for b in J}
T_WT=morph_length(WALK,TROT); T_TW=morph_length(TROT,WALK)
seams=[('Idle end -> Idle 0',(lambda t:idle_pose(rig,t),IDLE_PERIOD),(lambda t:idle_pose(rig,t),0)),
 ('Idle 0 -> Walk_Start 0',(lambda t:idle_pose(rig,t),0),(lambda t:pose(rig,WALK,t,scale=minjerk(t/WALK.period)),0)),
 ('Walk_Start end -> Walk 0',(lambda t:pose(rig,WALK,t,scale=minjerk(t/WALK.period)),WALK.period),(lambda t:pose(rig,WALK,t),0)),
 ('Walk end -> Walk_Stop 0',(lambda t:pose(rig,WALK,t),WALK.period),(lambda t:pose(rig,WALK,t,scale=1-minjerk(t/WALK.period)),0)),
 ('Walk_Stop end -> Idle 0',(lambda t:pose(rig,WALK,t,scale=1-minjerk(t/WALK.period)),WALK.period),(lambda t:idle_pose(rig,t),0)),
 ('Walk end -> Walk_To_Trot 0',(lambda t:pose(rig,WALK,t),WALK.period),(lambda t:morph_pose(rig,WALK,TROT,t,T_WT),0)),
 ('Walk_To_Trot end -> Trot 0',(lambda t:morph_pose(rig,WALK,TROT,t,T_WT),T_WT),(lambda t:pose(rig,TROT,t),0)),
 ('Trot_To_Walk end -> Walk 0',(lambda t:morph_pose(rig,TROT,WALK,t,T_TW),T_TW),(lambda t:pose(rig,WALK,t),0)),
 ('Gallop end -> Gallop_Leap 0',(lambda t:pose(rig,GALLOP,t),GALLOP.period),(lambda t:leap_pose(rig,t),0)),
 ('Gallop_Leap end -> Gallop 0',(lambda t:leap_pose(rig,t),leap_length()),(lambda t:pose(rig,GALLOP,t),0)),
 ('Idle 0 -> Jump_Start 0',(lambda t:idle_pose(rig,t),0),(lambda t:jump_start(rig,t),0)),
 ('Jump_Start end -> Hold 0',(lambda t:jump_start(rig,t),CROUCH_S),(lambda t:jump_hold(rig,t),0)),
 ('Hold end -> Hold 0',(lambda t:jump_hold(rig,t),HOLD_PERIOD),(lambda t:jump_hold(rig,t),0)),
 ('Hold 0 -> Launch 0',(lambda t:jump_hold(rig,t),0),(lambda t:jump_launch(rig,t),0)),
 ('Launch end -> Idle 0 (root-relative)',(lambda t:jump_launch(rig,t),JUMP.period*(1-JUMP.CROUCH)),(lambda t:idle_pose(rig,t),0)),
 ('Launch_Far end -> Idle 0 (root-relative)',(lambda t:jump_launch(rig,t,JUMP_FAR),JUMP_FAR.period*(1-JUMP_FAR.CROUCH)),(lambda t:idle_pose(rig,t),0))]
for name,(fa,ta),(fb,tb) in seams:
    A=snap(fa,ta); Bm=snap(fb,tb)
    w=sorted(J,key=lambda b:-(A[b]-Bm[b]).length)[:3]; print('%-44s %.2f mm'%(name,(A[w[0]]-Bm[w[0]]).length*1000),[(b,round((A[b]-Bm[b]).length*1000,1)) for b in w])
