"""Run via Blender 5.1, one process per scene. Fixed 32^3 smoke domain."""

import json
import pathlib
import sys
import random
import bpy
import numpy as np

root, sid, arm = sys.argv[sys.argv.index("--") + 1 :]
sid = int(sid)
rng = random.Random(sid + 8255)
out = pathlib.Path(root).resolve() / f"{sid}-{arm}"
out.mkdir(exist_ok=False, parents=True)
n, frames = 32, 32
pos = [rng.uniform(-0.95, 0.95), rng.uniform(-0.95, 0.95), rng.uniform(-1.35, -0.75)]
radius = rng.uniform(0.31, 0.55)
density = rng.uniform(0.55, 0.92)
temp = rng.uniform(0.45, 1.35)
if arm == "train":
    switches = [1, rng.randint(8, 16), rng.randint(18, 22), rng.randint(24, 30)]
elif arm == "cut":
    switches = [1, 17]
elif arm.startswith("wait"):
    switches = [1, 17 + int(arm[4:])]
elif arm == "keep":
    switches = [1]
else:
    raise ValueError(arm)
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
scene = bpy.context.scene
scene.frame_start = 1
scene.frame_end = frames
bpy.ops.mesh.primitive_cube_add(size=4)
domain = bpy.context.object
mod = domain.modifiers.new("Fluid", "FLUID")
mod.fluid_type = "DOMAIN"
d = mod.domain_settings
d.domain_type = "GAS"
d.resolution_max = n
d.cache_type = "ALL"
d.cache_directory = str(out / "cache")
d.cache_frame_start = 1
d.cache_frame_end = frames
d.use_adaptive_domain = False
d.cache_data_format = "UNI"
emitters = []


def add_source(pos, radius, density, temp):
    emitters.append([pos, radius, density, temp])
    bpy.ops.mesh.primitive_uv_sphere_add(radius=radius, location=pos)
    source = bpy.context.object
    flow = source.modifiers.new("Fluid", "FLUID")
    flow.fluid_type = "FLOW"
    f = flow.flow_settings
    f.flow_type = "SMOKE"
    f.flow_behavior = "INFLOW"
    f.density = density
    f.temperature = temp
    return f


if sid >= 200:
    for sx, sy in ((1, -1), (-1, 1), (1, 1), (-1, -1)):
        pos = [
            sx * rng.uniform(0.85, 1.1),
            sy * rng.uniform(0.85, 1.1),
            rng.uniform(-1.35, -0.8),
        ]
        f = add_source(
            pos,
            rng.uniform(0.31, 0.45),
            rng.uniform(0.55, 0.92),
            rng.uniform(0.45, 1.35),
        )
else:
    f = add_source(pos, radius, density, temp)
for i, frame in enumerate(switches):
    f.use_inflow = i % 2 == 0
    f.keyframe_insert(data_path="use_inflow", frame=frame)
bpy.ops.object.select_all(action="DESELECT")
domain.select_set(True)
bpy.context.view_layer.objects.active = domain
bpy.ops.wm.save_as_mainfile(filepath=str(out / "smoke.blend"))
bpy.ops.fluid.bake_all()
values, controls = [], []
for frame in range(1, frames + 1):
    scene.frame_set(frame)
    bpy.context.view_layer.update()
    ds = (
        domain.evaluated_get(bpy.context.evaluated_depsgraph_get())
        .modifiers[0]
        .domain_settings
    )
    v = np.array(ds.density_grid[:], dtype=np.float32).reshape(n, n, n)
    assert 0 <= v.min() <= v.max() <= 1
    values.append(np.rint(65535 * v).astype("<u2"))
    controls.append(int(f.use_inflow))
assert values[0].max() > 0 and controls == [
    sum(s <= t for s in switches) % 2 for t in range(1, frames + 1)
]
np.stack(values).tofile(out / "density.u16")
(out / "config.json").write_text(
    json.dumps(dict(sid=sid, arm=arm, emitters=emitters, on=controls))
)
print("OK", sid, arm, [round(float(v.sum() / 65535), 1) for v in values])
