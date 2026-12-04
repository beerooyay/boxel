"""Bake the procedural clips onto the deform skeleton and export Rivergale for Unreal."""
import sys; sys.path.insert(0,str(__import__('pathlib').Path(__file__).resolve().parent))
from gaits_anim import *
out=sys.argv[sys.argv.index('--')+1]
FPS=30
import json
from clipmeta import CLIPS, write_json
rig,me=open_rig(WORK+'/rivergale_v2.blend')
bpy.context.scene.render.fps=FPS
deform=[b.name for b in rig.data.bones if b.use_deform or b.name=='root']
clips={}
T_WT=morph_length(WALK,TROT); T_TW=morph_length(TROT,WALK)
for name,fn,period in [('Idle',lambda t:idle_pose(rig,t),IDLE_PERIOD),
                       ('Walk',lambda t:pose(rig,WALK,t),WALK.period),
                       ('Trot',lambda t:pose(rig,TROT,t),TROT.period),
                       ('Gallop',lambda t:pose(rig,GALLOP,t),GALLOP.period),
                       ('Jump',lambda t:jump_any(rig,t,JUMP),JUMP.period),
                       ('Jump_Start',lambda t:jump_start(rig,t),CROUCH_S),
                       ('Jump_Hold',lambda t:jump_hold(rig,t),HOLD_PERIOD),
                       ('Jump_Launch',lambda t:jump_launch(rig,t,JUMP),JUMP.period-CROUCH_S),
                       ('Jump_Launch_Far',lambda t:jump_launch(rig,t,JUMP_FAR),JUMP_FAR.period-JUMP_FAR.CROUCH*JUMP_FAR.period),
                       ('Walk_Start',lambda t:pose(rig,WALK,t,scale=minjerk(t/WALK.period)),WALK.period),
                       ('Walk_Stop',lambda t:pose(rig,WALK,t,scale=1-minjerk(t/WALK.period)),WALK.period),
                       ('Gallop_Leap',lambda t:leap_pose(rig,t),leap_length()),
                       ('Walk_To_Trot',lambda t:morph_pose(rig,WALK,TROT,t,T_WT),T_WT),
                       ('Trot_To_Walk',lambda t:morph_pose(rig,TROT,WALK,t,T_TW),T_TW)]:
    n=max(2,round(period*FPS)); frames=[]
    for f in range(n+1):
        out_=fn(period*f/n); bpy.context.view_layer.update()  # period*f/n == (n/FPS)*f/n up to clip rounding
        mats={b:rig.convert_space(pose_bone=rig.pose.bones[b],matrix=rig.pose.bones[b].matrix,
                                  from_space='POSE',to_space='LOCAL').copy() for b in deform}
        if isinstance(out_,tuple):
            # root motion: ground travel moves to root, everything hanging off root keeps its world pose
            X=out_[0]; B=rig.data.bones; R0=B['root'].matrix_local
            Lr=mathutils.Matrix.Translation(R0.to_3x3().inverted()@Vec((0,-X,0)))
            Mr=R0@Lr; mats['root']=Lr
            for b in deform:
                if B[b].parent and B[b].parent.name=='root':
                    Mc=rig.pose.bones[b].matrix.copy()
                    mats[b]=(Mr@(R0.inverted()@B[b].matrix_local)).inverted()@Mc
        frames.append(mats)
    clips[name]=(frames,period)
    print('baked',name,n+1,'frames')
# strip the control layer
bpy.context.view_layer.objects.active=rig
for pb in rig.pose.bones:
    for c in list(pb.constraints): pb.constraints.remove(c)
bpy.ops.object.mode_set(mode='EDIT')
for b in list(rig.data.edit_bones):
    if b.name not in deform: rig.data.edit_bones.remove(b)
bpy.ops.object.mode_set(mode='OBJECT')
reset(rig)
rig.animation_data_create()
for name,(frames,period) in clips.items():
    act=bpy.data.actions.new(name); act.use_fake_user=True; rig.animation_data.action=act
    for f,mats in enumerate(frames):
        for b,m in mats.items():
            pb=rig.pose.bones[b]; pb.rotation_mode='QUATERNION'; pb.matrix_basis=m
            pb.keyframe_insert('location',frame=f); pb.keyframe_insert('rotation_quaternion',frame=f)
    # carry the clip metadata the runtime already expects
    act['cycle_s']=(len(frames)-1)/FPS
    if name in ('Walk','Trot','Gallop'):
        g={'Walk':WALK,'Trot':TROT,'Gallop':GALLOP}[name]
        act['stride_m']=g.stride; act['speed_mps']=g.stride/((len(frames)-1)/FPS)
    # one track per clip so the exporter writes all four
    meta=CLIPS.get(name,{})
    for k,v in meta.items(): act[k]=json.dumps(v) if isinstance(v,(dict,list)) else v
    tr=rig.animation_data.nla_tracks.new(); tr.name=name; tr.strips.new(name,0,act)
rig.animation_data.action=None
# textured coat for the engine
mat=me.data.materials[0]; nt=mat.node_tree; bsdf=nt.nodes['Principled BSDF']
for l in list(nt.links):
    if l.to_node==bsdf: nt.links.remove(l)
bsdf.inputs['Alpha'].default_value=1.
def tex(path,cs='sRGB'):
    t=nt.nodes.new('ShaderNodeTexImage'); t.image=bpy.data.images.load(path); t.image.colorspace_settings.name=cs; return t
c=tex(WORK+'/tex0.jpg'); nt.links.new(c.outputs['Color'],bsdf.inputs['Base Color'])
n=tex(WORK+'/tex2.jpg','Non-Color'); nm=nt.nodes.new('ShaderNodeNormalMap')
nt.links.new(n.outputs['Color'],nm.inputs['Color']); nt.links.new(nm.outputs['Normal'],bsdf.inputs['Normal'])
bsdf.inputs['Roughness'].default_value=.85
for o in list(bpy.data.objects):
    if o not in (rig,me): bpy.data.objects.remove(o)
bpy.ops.wm.save_as_mainfile(filepath=out.replace('.glb','.blend'))
bpy.ops.export_scene.gltf(filepath=out,export_format='GLB',export_animations=True,export_animation_mode='NLA_TRACKS',
    export_def_bones=True,export_skins=True,export_apply=False,export_yup=True,export_image_format='JPEG',
    export_force_sampling=True,export_frame_range=False,export_extras=True,export_influence_nb=4)
write_json(out.replace('.glb','_clips.json'))
print('exported',out)
