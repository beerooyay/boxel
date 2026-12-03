import bpy, bmesh, numpy as np, math, mathutils
from paths import WORK, BUILD
def load(weld=True, textured=True):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    bpy.ops.import_scene.gltf(filepath=WORK+'/notex.glb')
    me=bpy.data.objects['RivergaleMeshy']; old=bpy.data.objects['RivergaleMotionRig']
    if weld:
        bm=bmesh.new(); bm.from_mesh(me.data)
        bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=1e-5)
        bm.to_mesh(me.data); bm.free()
    if textured:
        mat=me.data.materials[0]; mat.use_nodes=True
        nt=mat.node_tree; bsdf=nt.nodes.get('Principled BSDF')
        tex=nt.nodes.new('ShaderNodeTexImage'); tex.image=bpy.data.images.load(WORK+'/tex0.jpg')
        nt.links.new(tex.outputs['Color'],bsdf.inputs['Base Color'])
        bsdf.inputs['Roughness'].default_value=.85
    return me, old
def setup_render(res=(1200,800), engine='CYCLES', samples=24):
    sc=bpy.context.scene; sc.render.engine=engine
    if engine=='CYCLES':
        sc.cycles.samples=samples; sc.cycles.device='CPU'; sc.cycles.use_denoising=True
    sc.render.resolution_x, sc.render.resolution_y = res
    w=bpy.data.worlds.new('W'); sc.world=w; w.use_nodes=True
    w.node_tree.nodes['Background'].inputs[0].default_value=(.55,.6,.66,1); w.node_tree.nodes['Background'].inputs[1].default_value=.9
    sun=bpy.data.objects.new('Sun',bpy.data.lights.new('Sun','SUN')); sun.data.energy=3.2
    sun.rotation_euler=(math.radians(50),math.radians(10),math.radians(140)); sc.collection.objects.link(sun)
    bpy.ops.mesh.primitive_plane_add(size=30,location=(0,0,-0.9495))
    fl=bpy.context.object; m=bpy.data.materials.new('Floor'); m.use_nodes=True
    m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value=(.32,.3,.27,1)
    fl.data.materials.append(m)
def camera(loc, target, lens=50):
    sc=bpy.context.scene
    cam=sc.camera or bpy.data.objects.new('Cam',bpy.data.cameras.new('Cam'))
    if not sc.camera: sc.collection.objects.link(cam); sc.camera=cam
    cam.data.lens=lens; cam.location=loc
    d=mathutils.Vector(target)-mathutils.Vector(loc)
    cam.rotation_euler=d.to_track_quat('-Z','Y').to_euler()
def render(path):
    bpy.context.scene.render.filepath=path; bpy.ops.render.render(write_still=True)
def ortho(loc,target,scale):
    camera(loc,target); c=bpy.context.scene.camera; c.data.type='ORTHO'; c.data.ortho_scale=scale
