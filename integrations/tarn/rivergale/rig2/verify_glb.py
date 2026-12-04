import sys; sys.path.insert(0,str(__import__('pathlib').Path(__file__).resolve().parent))
from gaits_anim import *
# reference: procedural rig evaluated
rig,me=open_rig(WORK+'/rivergale_v2.blend')
checks=[('Walk',lambda t:pose(rig,WALK,t),WALK.period,10,44),('Gallop',lambda t:pose(rig,GALLOP,t),GALLOP.period,5,16),
        ('Trot',lambda t:pose(rig,TROT,t),TROT.period,7,25),('Jump',lambda t:jump_any(rig,t,JUMP),JUMP.period,20,39),
        ('Jump_Hold',lambda t:jump_hold(rig,t),HOLD_PERIOD,9,36),('Jump_Launch_Far',lambda t:jump_launch(rig,t,JUMP_FAR),JUMP_FAR.period*(1-JUMP_FAR.CROUCH),14,33),
        ('Idle',lambda t:idle_pose(rig,t),IDLE_PERIOD,77,180),('Walk_To_Trot',lambda t:morph_pose(rig,WALK,TROT,t,morph_length(WALK,TROT)),morph_length(WALK,TROT),30,round(morph_length(WALK,TROT)*30)),
        ('Gallop_Leap',lambda t:leap_pose(rig,t),leap_length(),27,round(leap_length()*30)),
        ('Walk_Start',lambda t:pose(rig,WALK,t,scale=minjerk(t/WALK.period)),WALK.period,20,44)]
ref={}
for name,fn,P,f,n in checks:
    fn(P*f/n); bpy.context.view_layer.update()
    ref[name]={b:(rig.matrix_world@rig.pose.bones[b].head).copy() for b in ('hand_l','foot_r','head','fingers_r','plume_upper_l_06')}
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.render.fps=30
bpy.ops.import_scene.gltf(filepath=BUILD+'/RivergaleRig2.glb')
arm=[o for o in bpy.data.objects if o.type=='ARMATURE'][0]
print('bones',len(arm.data.bones),'actions',[a.name for a in bpy.data.actions])
bpy.context.scene.render.fps=30
for name,fn,P,f,n in checks:
    act=bpy.data.actions[name] if name in bpy.data.actions else [a for a in bpy.data.actions if a.name.startswith(name)][0]
    arm.animation_data.action=act; bpy.context.scene.frame_set(f); bpy.context.view_layer.update()
    err=max(((arm.matrix_world@arm.pose.bones[b].head)-p).length for b,p in ref[name].items())
    print(name,'max joint error mm %.3f'%(err*1000))
