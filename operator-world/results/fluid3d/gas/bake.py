"""Run the frozen Mantaflow smoke setup, with velocity and temperature observations.

Scene IDs are new. The parity of the ID selects one source or four.
"""
import json
import pathlib
import sys
import random
import bpy
import numpy as np

root,sid,delay=sys.argv[sys.argv.index("--")+1:]
sid,delay=int(sid),int(delay)
multi=sid%2==1
rng=random.Random(sid+8255)
out=pathlib.Path(root)
out.mkdir(exist_ok=False,parents=True)
n,frames=32,32
pos=[rng.uniform(-.95,.95),rng.uniform(-.95,.95),rng.uniform(-1.35,-.75)]
radius=rng.uniform(.31,.55)
density=rng.uniform(.55,.92)
temp=rng.uniform(.45,1.35)
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
scene=bpy.context.scene
scene.frame_start=1;scene.frame_end=frames
bpy.ops.mesh.primitive_cube_add(size=4)
domain=bpy.context.object
mod=domain.modifiers.new("Fluid","FLUID");mod.fluid_type="DOMAIN"
d=mod.domain_settings;d.domain_type="GAS";d.resolution_max=n;d.cache_type="ALL"
d.cache_directory=str(out/"cache");d.cache_frame_start=1;d.cache_frame_end=frames
d.use_adaptive_domain=False;d.cache_data_format="UNI"
emitters=[]
def add_source(pos,radius,density,temp):
    emitters.append([pos,radius,density,temp])
    bpy.ops.mesh.primitive_uv_sphere_add(radius=radius,location=pos)
    source=bpy.context.object
    flow=source.modifiers.new("Fluid","FLUID");flow.fluid_type="FLOW"
    f=flow.flow_settings;f.flow_type="SMOKE";f.flow_behavior="INFLOW"
    f.density=density;f.temperature=temp
    return f
if multi:
    for sx,sy in ((1,-1),(-1,1),(1,1),(-1,-1)):
        pos=[sx*rng.uniform(.85,1.1),sy*rng.uniform(.85,1.1),rng.uniform(-1.35,-.8)]
        f=add_source(pos,rng.uniform(.31,.45),rng.uniform(.55,.92),rng.uniform(.45,1.35))
else:f=add_source(pos,radius,density,temp)
f.use_inflow=True;f.keyframe_insert(data_path="use_inflow",frame=1)
if delay<16:
    f.use_inflow=False;f.keyframe_insert(data_path="use_inflow",frame=17+delay)
bpy.ops.object.select_all(action="DESELECT");domain.select_set(True);bpy.context.view_layer.objects.active=domain
bpy.ops.wm.save_as_mainfile(filepath=str(out/"smoke.blend"));bpy.ops.fluid.bake_all()
density=[];vel=[];heat=[]
for frame in (1,15,16,32):
    scene.frame_set(frame);bpy.context.view_layer.update()
    ds=domain.evaluated_get(bpy.context.evaluated_depsgraph_get()).modifiers[0].domain_settings
    assert bool(f.use_inflow)==(frame<=16+delay)
    v=np.array(ds.density_grid[:],dtype='f').reshape(n,n,n)
    density.append(np.rint(65535*v).astype('<u2'))
    if frame in (15,16):
        vel.append(np.asarray(ds.velocity_grid[:],dtype='f').reshape(n,n,n,3))
        a=np.asarray(ds.heat_grid[:],dtype='f')
        assert len(a)==n**3 and np.max(np.abs(a))>0
        heat.append(a.reshape(n,n,n))
np.savez_compressed(out/"state.npz",density=np.stack(density),velocity=np.stack(vel),heat=np.stack(heat))
(out/"config.json").write_text(json.dumps(dict(sid=sid,delay=delay,multi=multi,emitters=emitters)))
print("DONE",sid,delay,flush=True)
