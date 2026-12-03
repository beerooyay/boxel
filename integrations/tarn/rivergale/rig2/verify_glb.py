import sys; sys.path.insert(0,str(__import__('pathlib').Path(__file__).resolve().parent))
from gaits_anim import *
# reference: procedural rig evaluated
rig,me=open_rig(WORK+'/rivergale_v2.blend')
checks=[('Walk',WALK,10,44),('Gallop',GALLOP,5,16),('Trot',TROT,7,25),('Jump',JUMP,20,39)]
ref={}
for name,g,f,n in checks:
    (jump_pose(rig,g.period*f/n) if g is JUMP else pose(rig,g,g.period*f/n)); bpy.context.view_layer.update()
    ref[name]={b:(rig.matrix_world@rig.pose.bones[b].head).copy() for b in ('hand_l','foot_r','head','fingers_r','plume_upper_l_06')}
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.render.fps=30
bpy.ops.import_scene.gltf(filepath=BUILD+'/RivergaleRig2.glb')
arm=[o for o in bpy.data.objects if o.type=='ARMATURE'][0]
print('bones',len(arm.data.bones),'actions',[a.name for a in bpy.data.actions])
bpy.context.scene.render.fps=30
for name,g,f,n in checks:
    act=[a for a in bpy.data.actions if a.name.startswith(name)][0]
    arm.animation_data.action=act; bpy.context.scene.frame_set(f); bpy.context.view_layer.update()
    err=max(((arm.matrix_world@arm.pose.bones[b].head)-p).length for b,p in ref[name].items())
    print(name,'max joint error mm %.3f'%(err*1000))
