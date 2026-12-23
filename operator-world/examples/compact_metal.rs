//! Pixel-identical GPU rendering from the native and exact compressed atlases.
use boxel_operator_world::{
    CHANNELS, RenderAtlas,
    flux::{CompactRenderAtlas, ConservativeField, FluxLaw},
    metal::Renderer,
};
use std::{fs::File, io::Write, path::Path, time::Instant};

fn seed(field: &mut ConservativeField, busy: bool, divisor: i64) {
    let centers = if busy {
        vec![[-12, -2, -4], [10, -1, 5], [-3, 7, -6], [8, 6, -9], [-9, 12, 2], [3, 14, 8]]
    } else {
        vec![[-10, -2, -3], [8, -1, 5]]
    };
    for center in centers {
        for z in -4i64..=4 {
            for y in -3i64..=5 {
                for x in -4i64..=4 {
                    let d = x * x + (y * y) / 2 + z * z;
                    if d >= 20 {
                        continue;
                    }
                    for (channel, multiplier) in [1700, 2000, 1100, 2400].into_iter().enumerate() {
                        field.deposit(
                            [center[0] + x, center[1] + y, center[2] + z],
                            channel,
                            ((20 - d) * multiplier / divisor) as u16,
                        );
                    }
                }
            }
        }
    }
}
fn save(path: &Path, pixels: &[u8], width: usize, height: usize) {
    let mut output = File::create(path).unwrap();
    writeln!(output, "P6\n{width} {height}\n255").unwrap();
    for pixel in pixels.chunks_exact(4) {
        output.write_all(&pixel[..3]).unwrap();
    }
}
fn main() {
    let mut args = std::env::args().skip(1);
    let output = args.next().unwrap_or("/tmp/prism-compact-metal".into());
    let width = args.next().map(|s| s.parse().unwrap()).unwrap_or(960);
    let height = args.next().map(|s| s.parse().unwrap()).unwrap_or(540);
    std::fs::create_dir_all(&output).unwrap();
    let output = Path::new(&output);
    let mut csv = File::create(output.join("frames.csv")).unwrap();
    writeln!(csv,"scene,mode,frame,quality,atlas_bytes,buffer_bytes,step_ms,stage_ms,copy_ms,decode_ms,gpu_ms,wall_ms,differing_pixels,max_error").unwrap();
    let laws: [FluxLaw; CHANNELS] = std::array::from_fn(|c| FluxLaw::projected([38 + 8 * c as u16; 16]));
    let side = 64;
    for (label, busy, divisor) in [("local", false, 1), ("busy", true, 1), ("thin", false, 8)] {
        let mut reference = ConservativeField::new(0);
        let mut compact = ConservativeField::compact_exact();
        seed(&mut reference, busy, divisor);
        seed(&mut compact, busy, divisor);
        let mut native_renderer = Renderer::new_sparse(side, width, height).unwrap();
        let mut compact_renderer = Renderer::new_sparse(side, width, height).unwrap();
        let mut cached_renderer = Renderer::new_sparse(side, width, height).unwrap();
        let mut native_atlas = RenderAtlas::default();
        let mut packed_atlas = CompactRenderAtlas::default();
        let mut pixels: [Vec<u8>; 3] = std::array::from_fn(|_| vec![0; width * height * 4]);
        for frame in 0..32 {
            let mut step_times = [0.; 2];
            for i in [(frame % 2), ((frame + 1) % 2)] {
                let field = if i == 0 { &mut reference } else { &mut compact };
                let start = Instant::now();
                // Moving, low-amplitude impulses affect identical closed worlds.
                for c in 0..CHANNELS {
                    field.deposit([-9 + frame as i64 % 5, -2 + frame as i64 % 6, -3], c, (2500 / divisor) as u16);
                }
                field.step(&laws);
                step_times[i] = start.elapsed().as_secs_f64() * 1000.;
            }
            assert_eq!(reference.totals(), compact.totals());
            let mut stage_times = [0.; 2];
            let start = Instant::now();
            reference.render_atlas([-32; 3], side, &mut native_atlas);
            stage_times[0] = start.elapsed().as_secs_f64() * 1000.;
            let start = Instant::now();
            compact.compact_render_atlas([-32; 3], side, &mut packed_atlas);
            stage_times[1] = start.elapsed().as_secs_f64() * 1000.;
            for quality in [0, 1] {
                let mut p = native_renderer.params(frame as f32 / 30., 0.38 + frame as f32 * 0.025);
                p.mode = quality;
                let mut times = [0.; 3];
                let mut metrics = [boxel_operator_world::metal::MetalMetrics::default(); 3];
                for j in 0..3 {
                    let i = (frame + quality as usize + j) % 3;
                    let start = Instant::now();
                    metrics[i] = match i {
                        0 => native_renderer.sparse(&native_atlas, &p, &mut pixels[i]).unwrap(),
                        1 => compact_renderer.compact(&packed_atlas, &p, &mut pixels[i]).unwrap(),
                        _ => cached_renderer.compact_cached(&packed_atlas, &p, &mut pixels[i]).unwrap(),
                    };
                    times[i] = start.elapsed().as_secs_f64() * 1000.;
                }
                for i in 0..3 {
                    let differing =
                        pixels[0].chunks_exact(4).zip(pixels[i].chunks_exact(4)).filter(|(a, b)| a != b).count();
                    let error = pixels[0].iter().zip(&pixels[i]).map(|(a, b)| a.abs_diff(*b)).max().unwrap();
                    assert_eq!(differing, 0, "{label} mode {i} frame {frame} quality {quality} max error {error}");
                    let name = ["native", "direct", "cached"][i];
                    if frame == 20 && quality == 0 {
                        save(&output.join(format!("{label}-{name}.ppm")), &pixels[i], width, height);
                    }
                    let atlas = if i == 0 { native_atlas.bytes() } else { packed_atlas.bytes() };
                    let buffer = [
                        native_renderer.allocated_buffer_bytes(),
                        compact_renderer.allocated_buffer_bytes(),
                        cached_renderer.allocated_buffer_bytes(),
                    ][i];
                    let state = usize::from(i != 0);
                    writeln!(csv,"{label},{name},{frame},{quality},{atlas},{buffer},{:.5},{:.5},{:.5},{:.5},{:.5},{:.5},{differing},{error}",
                        step_times[state],stage_times[state],metrics[i].transfer_ms,metrics[i].simulation_ms,metrics[i].render_ms,times[i]).unwrap();
                }
            }
        }
    }
}
