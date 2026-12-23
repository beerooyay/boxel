import bpy, sys, pathlib, array, json, math

out = pathlib.Path(
    sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "/tmp/prism-manta"
)
out.mkdir(exist_ok=True)
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
scene = bpy.context.scene
scene.frame_start = 1
scene.frame_end = 32
bpy.ops.mesh.primitive_cube_add(size=4, location=(0, 0, 0))
domain = bpy.context.object
domain.name = "Domain"
mod = domain.modifiers.new("Fluid", "FLUID")
mod.fluid_type = "DOMAIN"
d = mod.domain_settings
d.domain_type = "GAS"
d.resolution_max = 48
d.cache_type = "ALL"
d.cache_directory = str(out / "cache")
d.cache_frame_start = 1
d.cache_frame_end = 32
d.use_adaptive_domain = False
d.cache_data_format = "UNI"
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.42, location=(-0.4, 0, -1.25))
source = bpy.context.object
flow = source.modifiers.new("Fluid", "FLUID")
flow.fluid_type = "FLOW"
f = flow.flow_settings
f.flow_type = "BOTH"
f.flow_behavior = "INFLOW"
f.density = 0.8
f.fuel_amount = 0.8
f.temperature = 1.2
source.location.x = -0.45
source.keyframe_insert(data_path="location", frame=1)
source.location.x = 0.45
source.keyframe_insert(data_path="location", frame=32)
bpy.ops.object.select_all(action="DESELECT")
domain.select_set(True)
bpy.context.view_layer.objects.active = domain
bpy.ops.wm.save_as_mainfile(filepath=str(out / "smoke.blend"))
print("BAKE START", flush=True)
bpy.ops.fluid.bake_all()
print("BAKE END", flush=True)
for frame in [8, 16, 24, 32]:
    scene.frame_set(frame)
    bpy.context.view_layer.update()
    ds = (
        domain.evaluated_get(bpy.context.evaluated_depsgraph_get())
        .modifiers[0]
        .domain_settings
    )
    print(
        "FRAME",
        frame,
        "res",
        list(ds.domain_resolution),
        "density len",
        len(ds.density_grid),
        "max",
        max(ds.density_grid, default=0),
        "heat",
        len(ds.heat_grid),
        "flame",
        len(ds.flame_grid),
        "vel",
        len(ds.velocity_grid),
        flush=True,
    )
    dims = list(ds.domain_resolution)
    n = math.prod(dims)
    density = list(ds.density_grid)
    heat = list(ds.heat_grid)
    flame = list(ds.flame_grid)
    vel = list(ds.velocity_grid)
    if not (
        n
        and len(density) == n
        and len(heat) == n
        and len(flame) == n
        and len(vel) == 3 * n
    ):
        continue
    data = array.array("H")
    # A single declared scale for each channel throughout the sequence.
    # Zigzag retains signed heat and keeps physical zero encoded as zero.
    scales = [1.0, 4.0, 1.0, 64.0]
    minima = [math.inf] * 4
    maxima = [-math.inf] * 4
    for i in range(n):
        speed = math.sqrt(sum(vel[3 * i + j] ** 2 for j in range(3)))
        for c, value in enumerate((density[i], heat[i], flame[i], speed)):
            minima[c] = min(minima[c], value)
            maxima[c] = max(maxima[c], value)
            q = value / scales[c]
            if c == 1:
                assert -1 <= q <= 1, (frame, c, value)
                signed = round(q * 32767)
                code = 2 * signed if signed >= 0 else -2 * signed - 1
            else:
                assert 0 <= q <= 1, (frame, c, value)
                code = round(q * 65535)
            data.append(code)
    if sys.byteorder != "little":
        data.byteswap()
    (out / f"frame-{frame}.u16").write_bytes(data.tobytes())
    (out / f"frame-{frame}.json").write_text(
        json.dumps(
            {
                "dims": dims,
                "channels": ["density", "signed heat (zigzag)", "flame", "speed"],
                "scales": scales,
                "min": minima,
                "max": maxima,
                "frame": frame,
            }
        )
    )
