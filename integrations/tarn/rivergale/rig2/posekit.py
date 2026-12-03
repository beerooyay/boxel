import sys; sys.path.insert(0,str(__import__('pathlib').Path(__file__).resolve().parent))
import bpy, math, mathutils
from mathutils import Vector as Vec, Euler
from ctrl_rig import build_controls
from paths import WORK, BUILD
def open_rig(path=WORK+'/rivergale_heat.blend'):
    bpy.ops.wm.open_mainfile(filepath=path)
    rig=bpy.data.objects['RivergaleRig']
    if 'paw_fore_l' not in rig.data.bones: build_controls(rig,-90.,90.)
    return rig, bpy.data.objects['RivergaleMeshy']
def clay(res=(1100,1100)):
    sc=bpy.context.scene; sc.render.engine='BLENDER_WORKBENCH'
    sh=sc.display.shading; sh.light='STUDIO'; sh.color_type='SINGLE'; sh.single_color=(.72,.72,.72)
    sh.show_cavity=True; sh.cavity_type='BOTH'; sh.show_shadows=False
    sc.render.resolution_x,sc.render.resolution_y=res; sc.render.film_transparent=False
    sc.display.shading.background_type='VIEWPORT' if hasattr(sh,'background_type') else None
    if 'Floor' not in bpy.data.objects:
        bpy.ops.mesh.primitive_plane_add(size=20,location=(0,0,0)); bpy.context.object.name='Floor'
def cam(loc,target,lens=50,ortho=None):
    sc=bpy.context.scene
    c=sc.camera
    if c is None:
        c=bpy.data.objects.new('Cam',bpy.data.cameras.new('Cam')); sc.collection.objects.link(c); sc.camera=c
    c.data.lens=lens; c.location=loc
    c.rotation_euler=(Vec(target)-Vec(loc)).to_track_quat('-Z','Y').to_euler()
    if ortho: c.data.type='ORTHO'; c.data.ortho_scale=ortho
    else: c.data.type='PERSP'
def shot(path):
    bpy.context.view_layer.update(); bpy.context.scene.render.filepath=path; bpy.ops.render.render(write_still=True)
def reset(rig):
    for pb in rig.pose.bones:
        pb.location=(0,0,0); pb.rotation_mode='XYZ'; pb.rotation_euler=(0,0,0); pb.scale=(1,1,1)
def rot(rig,name,deg_xyz):
    pb=rig.pose.bones[name]; pb.rotation_mode='XYZ'; pb.rotation_euler=[math.radians(a) for a in deg_xyz]
def move(rig,name,world_delta):
    """Translate a pose bone by a world-space offset (rest-relative)."""
    pb=rig.pose.bones[name]; b=rig.data.bones[name]
    m=b.matrix_local.to_3x3()
    if b.parent: m=b.parent.matrix_local.to_3x3().inverted()@m
    pb.location=b.matrix_local.to_3x3().inverted()@Vec(world_delta)
import numpy as np
LIMB={'fore':('hand','fingers'),'hind':('foot','toes')}
def rest_points(rig,limb,s):
    a,b=LIMB[limb]; B=rig.data.bones
    return B[f'{a}_{s}'].head_local.copy(), B[f'{b}_{s}'].head_local.copy(), B[f'{b}_{s}'].tail_local.copy()
def Rx(deg): return mathutils.Matrix.Rotation(math.radians(deg),3,'X')
def place(rig,name,world):
    """Set a root-parented control so its head sits at a world point."""
    b=rig.data.bones[name]; rig.pose.bones[name].location=b.matrix_local.to_3x3().inverted()@(Vec(world)-b.head_local)
def set_paw(rig,limb,s,W,hand_deg,toe_deg):
    W0,M0,T0=rest_points(rig,limb,s)
    M=Vec(W)+Rx(hand_deg)@(M0-W0); T=M+Rx(toe_deg)@(T0-M0)
    place(rig,f'ik_{limb}_{s}',W); place(rig,f'mcp_{limb}_{s}',M); place(rig,f'tip_{limb}_{s}',T)
    return M,T
def planted(rig,limb,s,dy,heel=0.,toe_roll=0.,lift=0.,dx=0.):
    """Paw on the ground shifted dy along the body. heel raises the wrist/hock about the knuckles;
    toe_roll raises the knuckles about the toe tips (push-off)."""
    W0,M0,T0=rest_points(rig,limb,s); off=Vec((dx,dy,lift))
    T=T0+off
    M=T-Rx(toe_roll)@(T0-M0)
    W=M-Rx(toe_roll+heel)@(M0-W0)
    place(rig,f'ik_{limb}_{s}',W); place(rig,f'mcp_{limb}_{s}',M); place(rig,f'tip_{limb}_{s}',T)
