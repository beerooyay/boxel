//! End-to-end frame comparison using the same GPU shading and fixed-point
//! transport. Captures simulation, staging, unified-memory copy, GPU timing,
//! readback and synchronous frame wall time separately.
use boxel_operator_world::{
    metal::{GpuDeposit, MetalMetrics, Renderer},
    *,
};
use std::{
    collections::BTreeMap,
    fs::{File, create_dir_all},
    io::{BufWriter, Write},
    path::Path,
    process::{Command, Stdio},
    time::Instant,
};

type Event = ([i64; 3], usize, u16);
const MODES: [&str; 4] = ["cpu_dense", "sparse_exact", "sparse_adaptive", "gpu_dense"];
fn scene() -> (Layout, Bank) {
    let mut layout = Layout::new(0);
    layout.cubic([[-10., -5., -3.], [-9., 1., -4.], [-6., 10., -5.], [-2., 20., -5.]], 6., 0.25, 1).unwrap();
    layout.cubic([[9., -5., 5.], [10., 2., 2.], [2., 8., -1.], [-6., 11., -7.]], 5., 0.25, 2).unwrap();
    let bank = Bank::new(&[
        Operator::medium([0.18, 0.85, -0.18], 11, 52, 15, 7, 8).unwrap(),
        Operator::medium([0.20, 1., -0.08], 8, 102, 16, 9, 12).unwrap(),
        Operator::medium([-0.58, 0.8, -0.22], 10, 82, 17, 8, 12).unwrap(),
    ])
    .unwrap();
    (layout, bank)
}
fn ball(events: &mut Vec<Event>, p: [f64; 3], amounts: [u16; 4], radius: f64) {
    let c = p.map(|v| v.round() as i64);
    let r = radius.ceil() as i64;
    for z in c[2] - r..=c[2] + r {
        for y in c[1] - r..=c[1] + r {
            for x in c[0] - r..=c[0] + r {
                let d = (x as f64 - p[0]).powi(2) + (y as f64 - p[1]).powi(2) + (z as f64 - p[2]).powi(2);
                if d > radius * radius {
                    continue;
                }
                let weight = (1. - d / (radius * radius)).powi(2);
                for (ch, v) in amounts.into_iter().enumerate() {
                    let value = (f64::from(v) * weight).round() as u16;
                    if value > 0 {
                        events.push(([x, y, z], ch, value));
                    }
                }
            }
        }
    }
}
fn scene_events(frame: usize, busy: bool) -> Vec<Event> {
    let t = frame as f64 / 30.;
    let mut events = Vec::with_capacity(2048);
    // Warm rock vent, moisture around it and a slowly moving lit water source.
    ball(&mut events, [-10.2 + 0.25 * (t * 1.6).sin(), -3.1, -3.0], [59000, 49000, 9500, 13000], 2.7);
    ball(&mut events, [-8.3, -1.5 + 0.65 * (t * 1.9).sin(), -3.3], [28000, 54000, 6000, 19000], 2.3);
    ball(
        &mut events,
        [9.0 + 2.4 * (t * 0.78).sin(), -2.4 + 2.1 * (t * 0.88).sin().abs(), 5.3 + 1.9 * (t * 0.54).cos()],
        [12000, 51000, 49000, 4000],
        2.7,
    );
    let p = [3.4 + 5.3 * (t * 0.72).cos(), 3.3 + 2.9 * (t * 0.78).sin(), 1.5 + 3.0 * (t * 0.54).sin()];
    ball(&mut events, p, [18000, 30000, 57000, 5000], 2.0);
    if busy && frame % 3 == 0 {
        for i in 0..64 {
            let x = (i % 4) as f64 * 11. - 16.5;
            let y = ((i / 4) % 4) as f64 * 6. - 2.;
            let z = (i / 16) as f64 * 11. - 16.5;
            ball(&mut events, [x, y, z], [14000, 31000, 28000, 8000], 1.3);
        }
    }
    events
}
fn gpu_events(events: &[Event], side: usize) -> Vec<GpuDeposit> {
    let mut grouped = BTreeMap::<u32, [u32; 4]>::new();
    let w = side + 2;
    for &(p, c, value) in events {
        let q = p.map(|v| v + side as i64 / 2);
        assert!(q.iter().all(|&v| v >= 0 && v < side as i64));
        let [x, y, z] = q.map(|v| v as usize + 1);
        let i = ((z * w + y) * w + x) as u32;
        let row = grouped.entry(i).or_default();
        row[c] = (row[c] + u32::from(value)).min(65535);
    }
    grouped.into_iter().map(|(index, amount)| GpuDeposit::new(index, amount)).collect()
}
fn ms(start: Instant) -> f64 {
    start.elapsed().as_secs_f64() * 1000.
}
fn params(render: &Renderer, frame: usize) -> boxel_operator_world::metal::SceneParams {
    let t = frame as f32 / 30.;
    render.params(t, 0.38 + t * 0.10 + 0.14 * (t * 0.45).sin())
}
fn ppm(path: &Path, rgba: &[u8], width: usize, height: usize) {
    let mut file = BufWriter::new(File::create(path).unwrap());
    write!(file, "P6\n{width} {height}\n255\n").unwrap();
    let rgb: Vec<u8> = rgba.chunks_exact(4).flat_map(|p| p[..3].iter().copied()).collect();
    file.write_all(&rgb).unwrap();
}
fn image_error(a: &[u8], b: &[u8]) -> (u8, f64) {
    let mut max = 0;
    let mut square = 0_u64;
    for (pa, pb) in a.chunks_exact(4).zip(b.chunks_exact(4)) {
        for c in 0..3 {
            let e = pa[c].abs_diff(pb[c]);
            max = max.max(e);
            square += u64::from(e) * u64::from(e);
        }
    }
    (max, (square as f64 / (a.len() / 4 * 3) as f64).sqrt())
}
#[derive(Clone, Copy, Default)]
struct Frame {
    cpu_ms: f64,
    stage_ms: f64,
    metal: MetalMetrics,
    total_ms: f64,
    uploaded: usize,
    bricks: usize,
    payload: usize,
    bound: u16,
}
fn benchmark(
    out: &Path,
    width: usize,
    height: usize,
    side: usize,
    busy: bool,
    reconstruct: bool,
    warm: usize,
    frames: usize,
    log: &mut impl Write,
    parity: &mut impl Write,
) {
    let label = if busy { "busy" } else { "local" };
    let quality = if reconstruct { "half_volume" } else { "full" };
    eprintln!("benchmark {side}³ {width}x{height} {label} {quality}");
    let (layout, bank) = scene();
    let origin = [-(side as i64) / 2; 3];
    let mut dense = Dense::new(origin, side);
    dense.set_layout(&layout, &bank).unwrap();
    let mut renderer = Renderer::new(side, width, height, &dense, &bank).unwrap();
    let mut exact = Sparse::exact();
    let mut adaptive = Sparse::new(512);
    adaptive.set_packing(false);
    let mut atlas = RenderAtlas::default();
    let mut rgba: Vec<Vec<u8>> = (0..4).map(|_| vec![0; width * height * 4]).collect();
    let mut errors = [0_u8; 3];
    let mut mse = [0_f64; 3];
    let mut observed = 0_u16;
    let mut bound_peak = 0;
    for frame in 0..warm + frames {
        let events = scene_events(frame, busy);
        let mut p = params(&renderer, frame);
        p.mode = u32::from(reconstruct);
        let mut times = [Frame::default(); 4];
        // Rotate evaluation order each frame, while each mode retains its own state.
        for offset in 0..4 {
            let mode = (frame + offset) % 4;
            let start = Instant::now();
            let mut timing = Frame::default();
            match mode {
                0 => {
                    let t = Instant::now();
                    for &(p, c, v) in &events {
                        dense.deposit(p, c, v);
                    }
                    dense.step(&bank).unwrap();
                    timing.cpu_ms = ms(t);
                    timing.uploaded = dense.padded_samples().len() * 2;
                    timing.payload = timing.uploaded;
                    timing.metal = renderer.cpu_dense(&dense, &p, &mut rgba[mode]).unwrap();
                }
                1 | 2 => {
                    let world = if mode == 1 { &mut exact } else { &mut adaptive };
                    let t = Instant::now();
                    world.deposit_many(events.iter().copied());
                    let stats = world.step(&layout, &bank).unwrap();
                    timing.cpu_ms = ms(t);
                    let t = Instant::now();
                    world.render_atlas(origin, side, &mut atlas);
                    timing.stage_ms = ms(t);
                    timing.uploaded = atlas.bytes();
                    timing.bricks = stats.resident;
                    timing.payload = stats.payload_bytes;
                    timing.bound = stats.bound;
                    timing.metal = renderer.sparse(&atlas, &p, &mut rgba[mode]).unwrap();
                }
                _ => {
                    let t = Instant::now();
                    let gpu = gpu_events(&events, side);
                    timing.stage_ms = ms(t);
                    timing.uploaded = gpu.len() * 32;
                    timing.payload = dense.payload_bytes();
                    timing.metal = renderer.gpu_dense(&gpu, &p, &mut rgba[mode]).unwrap();
                }
            }
            timing.total_ms = ms(start);
            times[mode] = timing;
        }
        // Every render is complete before timing ends. Comparisons and output
        // encoding are deliberately outside the timed frame.
        if frame >= warm {
            for mode in 0..4 {
                let d = times[mode];
                let g = d.metal;
                writeln!(log,"{side},{width},{height},{label},{quality},{},{},{:.4},{:.4},{:.4},{:.4},{:.4},{:.4},{:.4},{:.4},{},{},{},{},{}",MODES[mode],frame-warm,d.cpu_ms,d.stage_ms,g.transfer_ms,g.encode_ms,g.simulation_ms,g.render_ms,g.read_ms,d.total_ms,d.uploaded,d.bricks,d.payload,d.bound,events.len()).unwrap();
            }
            for i in 1..4 {
                let (peak, rmse) = image_error(&rgba[0], &rgba[i]);
                errors[i - 1] = errors[i - 1].max(peak);
                mse[i - 1] += rmse * rmse;
            }
            bound_peak = bound_peak.max(adaptive.bound());
        }
        if frame == warm + frames - 1 {
            let gpu = renderer.read_gpu_state().unwrap();
            let dense_values = dense.padded_samples();
            assert_eq!(gpu.len(), dense_values.len());
            // Full accumulated GPU integer-state equality. No cross-backend shader tolerance.
            let gpu_error = gpu.iter().zip(dense_values).map(|(a, b)| a.abs_diff(*b)).max().unwrap();
            assert_eq!(gpu_error, 0, "GPU transport diverged");
            let mut exact_error = 0;
            for z in origin[2]..origin[2] + side as i64 {
                for y in origin[1]..origin[1] + side as i64 {
                    for x in origin[0]..origin[0] + side as i64 {
                        for ch in 0..4 {
                            let p = [x, y, z];
                            let reference = dense.sample(p, ch);
                            exact_error = exact_error.max(reference.abs_diff(exact.sample(p, ch)));
                            observed = observed.max(reference.abs_diff(adaptive.sample(p, ch)));
                        }
                    }
                }
            }
            assert_eq!(exact_error, 0, "exact sparse transport diverged");
            assert_eq!(errors[0], 0, "exact sparse renderer pixel parity diverged");
            assert_eq!(errors[2], 0, "dense GPU renderer pixel parity diverged");
            assert!(observed <= adaptive.bound());
            writeln!(parity,"{side},{width},{height},{label},{quality},{gpu_error},{exact_error},{observed},{},{bound_peak},{},{:.6},{},{:.6},{},{:.6}",adaptive.bound(),errors[0],(mse[0]/frames as f64).sqrt(),errors[1],(mse[1]/frames as f64).sqrt(),errors[2],(mse[2]/frames as f64).sqrt()).unwrap();
            if !busy && side == 128 && width == 1280 {
                for mode in 0..4 {
                    ppm(&out.join(format!("{}-{quality}.ppm", MODES[mode])), &rgba[mode], width, height);
                }
            }
        }
    }
}
fn encoder(file: &Path, width: usize, height: usize) -> std::process::Child {
    Command::new("ffmpeg")
        .args([
            "-y",
            "-v",
            "error",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgba",
            "-s",
            &format!("{width}x{height}"),
            "-r",
            "30",
            "-i",
            "-",
            "-c:v",
            "libx264",
            "-preset",
            "fast",
            "-crf",
            "18",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
        ])
        .arg(file)
        .stdin(Stdio::piped())
        .spawn()
        .unwrap()
}
fn video(out: &Path, width: usize, height: usize, side: usize, frames: usize, warm: usize) {
    let (layout, bank) = scene();
    let origin = [-(side as i64) / 2; 3];
    let mut renderer = Renderer::new_sparse(side, width, height).unwrap();
    let mut exact = Sparse::exact();
    let mut adaptive = Sparse::new(512);
    adaptive.set_packing(false);
    let mut atlas = RenderAtlas::default();
    let mut rgba = [vec![0; width * height * 4], vec![0; width * height * 4]];
    let mut reference = encoder(&out.join("steam-exact.mp4"), width, height);
    let mut reconstructed = encoder(&out.join("steam-reconstructed.mp4"), width, height);
    let mut pipes = [reference.stdin.take().unwrap(), reconstructed.stdin.take().unwrap()];
    let mut times = [Vec::new(), Vec::new()];
    let mut rms_sum = 0.;
    let mut pixel_peak = 0;
    let mut max_bound = 0;
    let mut peak_gpu_buffers = 0;
    let mut peak_sparse_bytes = 0;
    let mut log = BufWriter::new(File::create(out.join("video-frames.csv")).unwrap());
    writeln!(log, "frame,exact_ms,reconstructed_ms,pixel_max,pixel_rmse,active_bricks,bound").unwrap();
    for frame in 0..warm + frames {
        let events = scene_events(frame, false);
        let mut elapsed = [0.; 2];
        for mode in [frame % 2, (frame + 1) % 2] {
            let world = if mode == 0 { &mut exact } else { &mut adaptive };
            let mut p = params(&renderer, frame);
            p.mode = mode as u32;
            let t = Instant::now();
            world.deposit_many(events.iter().copied());
            world.step(&layout, &bank).unwrap();
            world.render_atlas(origin, side, &mut atlas);
            renderer.sparse(&atlas, &p, &mut rgba[mode]).unwrap();
            elapsed[mode] = ms(t);
        }
        if frame >= warm {
            let (peak, rmse) = image_error(&rgba[0], &rgba[1]);
            pixel_peak = pixel_peak.max(peak);
            rms_sum += rmse * rmse;
            max_bound = max_bound.max(adaptive.bound());
            peak_gpu_buffers = peak_gpu_buffers.max(renderer.allocated_buffer_bytes());
            peak_sparse_bytes = peak_sparse_bytes.max(adaptive.payload_bytes());
            writeln!(
                log,
                "{},{:.4},{:.4},{},{:.6},{},{}",
                frame - warm,
                elapsed[0],
                elapsed[1],
                peak,
                rmse,
                adaptive.resident(),
                adaptive.bound()
            )
            .unwrap();
            for mode in 0..2 {
                times[mode].push(elapsed[mode]);
                pipes[mode].write_all(&rgba[mode]).unwrap();
            }
            if frame == warm + frames / 2 {
                ppm(&out.join("video-exact.ppm"), &rgba[0], width, height);
                ppm(&out.join("video-reconstructed.ppm"), &rgba[1], width, height);
            }
        }
    }
    drop(pipes);
    assert!(reference.wait().unwrap().success());
    assert!(reconstructed.wait().unwrap().success());
    let rmse = (rms_sum / frames as f64).sqrt();
    let mut stats = File::create(out.join("video-timing.txt")).unwrap();
    writeln!(stats,"Sparse-only renderer: peak allocated Metal buffer lengths={peak_gpu_buffers} bytes; peak adaptive CPU state payload={peak_sparse_bytes} bytes (excludes CPU metadata)").unwrap();
    for (mode, t) in times.iter_mut().enumerate() {
        t.sort_by(f64::total_cmp);
        writeln!(stats,"{} {}x{}, {} frames, median {:.3} ms, p95 {:.3} ms (CPU simulation/staging, GPU rendering and readback, excludes encoding)",if mode==0{"exact full volume"}else{"adaptive reconstructed volume"},width,height,frames,t[t.len()/2],t[t.len()*95/100]).unwrap();
    }
    writeln!(stats,"Uncompressed frame comparison: RGB peak={pixel_peak}, aggregate RGB RMSE={rmse:.6}, PSNR={:.3} dB, peak state bound={max_bound}",20.*(255./rmse).log10()).unwrap();
}
fn distant(out: &Path) {
    let (layout, bank) = scene();
    let side = 64;
    let origin = [-32; 3];
    let width = 1280;
    let height = 720;
    let mut renderer = Renderer::new_sparse(side, width, height).unwrap();
    let mut worlds = [Sparse::exact(), Sparse::exact()];
    let mut atlas = RenderAtlas::default();
    let mut pixels = [vec![0; width * height * 4], vec![0; width * height * 4]];
    let shift = [8_000_000_000_i64, -16_000_000_000, 24_000_000_000];
    let mut log = BufWriter::new(File::create(out.join("distant-frames.csv")).unwrap());
    writeln!(log, "mode,frame,total_ms,cpu_sim_ms,stage_ms,gpu_render_ms,upload_bytes,resident_bricks,render_bricks")
        .unwrap();
    for frame in 0..48 {
        let events = scene_events(frame, false);
        let remote: Vec<_> = events.iter().map(|&(p, c, v)| (std::array::from_fn(|i| p[i] + shift[i]), c, v)).collect();
        let p = params(&renderer, frame);
        let mut uploaded = [0; 2];
        for mode in [frame % 2, (frame + 1) % 2] {
            let t = Instant::now();
            let world = &mut worlds[mode];
            let ts = Instant::now();
            world.deposit_many(events.iter().copied());
            if mode == 1 {
                world.deposit_many(remote.iter().copied());
            }
            world.step(&layout, &bank).unwrap();
            let simulation = ms(ts);
            let ts = Instant::now();
            world.render_atlas(origin, side, &mut atlas);
            let stage = ms(ts);
            uploaded[mode] = atlas.bytes();
            let metal = renderer.sparse(&atlas, &p, &mut pixels[mode]).unwrap();
            let total = ms(t);
            if frame >= 18 {
                writeln!(
                    log,
                    "{},{},{:.4},{:.4},{:.4},{:.4},{},{},{}",
                    if mode == 0 { "local" } else { "local_plus_distant" },
                    frame - 18,
                    total,
                    simulation,
                    stage,
                    metal.render_ms,
                    atlas.bytes(),
                    world.resident(),
                    atlas.values.len() / BRICK_VALUES
                )
                .unwrap();
            }
        }
        assert_eq!(uploaded[0], uploaded[1]);
        assert_eq!(pixels[0], pixels[1], "distant state affected local camera");
    }
}
fn main() {
    let args: Vec<_> = std::env::args().collect();
    let out = Path::new(args.get(1).map(String::as_str).unwrap_or("/tmp/living-boxel-metal"));
    create_dir_all(out).unwrap();
    let mode = args.get(2).map(String::as_str).unwrap_or("all");
    if mode == "distant" {
        distant(out);
        return;
    }
    if mode == "smoke" {
        let mut log = File::create(out.join("smoke.csv")).unwrap();
        let mut parity = File::create(out.join("smoke-parity.csv")).unwrap();
        benchmark(out, 320, 180, 64, false, false, 4, 4, &mut log, &mut parity);
        benchmark(out, 320, 180, 64, false, true, 4, 4, &mut log, &mut parity);
        return;
    }
    if mode != "video" {
        let mut log = BufWriter::new(File::create(out.join("frames.csv")).unwrap());
        let mut parity = BufWriter::new(File::create(out.join("parity.csv")).unwrap());
        writeln!(log,"side,width,height,workload,quality,pipeline,frame,cpu_sim_ms,stage_ms,transfer_ms,encode_ms,gpu_sim_ms,gpu_render_ms,readback_ms,total_ms,upload_bytes,active_bricks,state_payload_bytes,bound,event_count").unwrap();
        writeln!(parity,"side,width,height,workload,quality,gpu_state_error,exact_state_error,adaptive_state_error,adaptive_bound,peak_bound,exact_pixel_max,exact_pixel_rmse,adaptive_pixel_max,adaptive_pixel_rmse,gpu_pixel_max,gpu_pixel_rmse").unwrap();
        for (w, h, s, b, r) in [
            (960, 540, 64, false, false),
            (960, 540, 128, false, false),
            (1280, 720, 128, false, false),
            (1280, 720, 128, true, false),
            (1280, 720, 256, false, false),
            (1280, 720, 128, false, true),
            (1280, 720, 128, true, true),
            (1280, 720, 256, false, true),
            (1280, 720, 384, false, false),
        ] {
            benchmark(out, w, h, s, b, r, 18, 30, &mut log, &mut parity);
            log.flush().unwrap();
            parity.flush().unwrap();
        }
    }
    if mode != "bench" {
        video(out, 1280, 720, 128, 180, 40);
    }
}
