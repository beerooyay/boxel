"""Headless Blender FLIP liquid bakes. Extract world-space water surface heights."""
import bpy
import pathlib
import sys
import random
import json
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

root=pathlib.Path(sys.argv[sys.argv.index("--")+1])
sid,delay=map(int,sys.argv[sys.argv.index("--")+2:])
root.mkdir(parents=True,exist_ok=False)
rng=random.Random(916293+sid)
pool_height=rng.uniform(.46,.86)
radius=rng.uniform(.3,.48)
inlet=[rng.uniform(-1.05,-.65),rng.uniform(-.25,.25),rng.uniform(.25,.8)]
velocity=[rng.uniform(.1,.75),rng.uniform(-.25,.25),rng.uniform(-1.2,-.35)]
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
scene=bpy.context.scene
scene.frame_start=1
scene.frame_end=32
bpy.ops.mesh.primitive_cube_add(size=4)
domain=bpy.context.object
mod=domain.modifiers.new("Fluid","FLUID")
mod.fluid_type="DOMAIN"
settings=mod.domain_settings
settings.domain_type="LIQUID"
settings.resolution_max=32
settings.cache_type="ALL"
settings.cache_directory=str(root/"cache")
settings.cache_frame_start=1
settings.cache_frame_end=32
settings.cache_data_format="UNI"
settings.use_mesh=True
settings.mesh_scale=1
settings.flip_ratio=.95
# Pool initially occupies the low section of the 4m cubical tank.
bpy.ops.mesh.primitive_cube_add(size=1,location=(0,0,-1.8+pool_height/2))
pool=bpy.context.object
pool.scale=(3.55,3.55,pool_height)
m=pool.modifiers.new("Pool","FLUID")
m.fluid_type="FLOW"
m.flow_settings.flow_type="LIQUID"
m.flow_settings.flow_behavior="GEOMETRY"
bpy.ops.mesh.primitive_uv_sphere_add(radius=radius,location=inlet)
source=bpy.context.object
m=source.modifiers.new("Tap","FLUID")
m.fluid_type="FLOW"
f=m.flow_settings
f.flow_type="LIQUID"
f.flow_behavior="INFLOW"
f.use_initial_velocity=True
f.velocity_coord=velocity
f.use_inflow=True
f.keyframe_insert(data_path="use_inflow",frame=1)
if delay<16:
    f.use_inflow=False
    f.keyframe_insert(data_path="use_inflow",frame=17+delay)
bpy.ops.object.select_all(action="DESELECT")
domain.select_set(True)
bpy.context.view_layer.objects.active=domain
bpy.ops.wm.save_as_mainfile(filepath=str(root/"liquid.blend"))
bpy.ops.fluid.bake_all()
coords=np.linspace(-1.5,1.5,13)
surfaces=[]
vel=[]
for frame in (1,15,16,32):
    scene.frame_set(frame)
    bpy.context.view_layer.update()
    dg=bpy.context.evaluated_depsgraph_get()
    obj=domain.evaluated_get(dg)
    assert bool(f.use_inflow)==(frame<=16+delay), (sid,delay,frame,f.use_inflow)
    mesh=obj.data
    vs=[obj.matrix_world@v.co for v in mesh.vertices]
    faces=[tuple(p.vertices) for p in mesh.polygons]
    tree=BVHTree.FromPolygons(vs,faces)
    field=np.empty((13,13),"f")
    for j,y in enumerate(coords):
        for i,x in enumerate(coords):
            hit,_,_,_=tree.ray_cast(Vector((x,y,2)),Vector((0,0,-1)),4)
            field[j,i]=hit.z if hit is not None else -2.
    surfaces.append(field)
    if frame in (15,16):
        v=np.asarray(obj.modifiers[0].domain_settings.velocity_grid[:],dtype="f")
        assert len(v)==32**3*3
        vel.append(v.reshape((32,32,32,3)))
    if frame==32 and sid in (5000,5100) and delay in (0,8,16):
        np.savez_compressed(root/"mesh.npz",vertices=np.array(vs,dtype="f"),faces=np.array(faces,dtype="i"))
np.savez_compressed(root/"state.npz",height=np.stack(surfaces),velocity=np.stack(vel))
(root/"config.json").write_text(json.dumps(dict(sid=sid,delay=delay,pool=pool_height,radius=radius,inlet=inlet,velocity=velocity)))
print("DONE",sid,delay,flush=True)
