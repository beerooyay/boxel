use boxel_operator_world::*;
use std::{hint::black_box, time::Instant};

fn setup() -> (Layout, Bank) {
    let mut map = Layout::new(0);
    map.cubic([[-14., 0., -12.], [-5., 10., 3.], [9., -6., -3.], [14., 6., 10.]], 3.5, 0.08, 1).unwrap();
    map.push(Capsule::new([-7., -5., -3.], [7., -5., 3.], 4.0, 2).unwrap());
    let bank = Bank::new(&[
        Operator::medium([0.; 3], 14, 0, 32, 8, 8).unwrap(),
        Operator::medium([1.0, 0.6, -0.3], 10, 65, 32, 16, 20).unwrap(),
        Operator::medium([-0.4, 0.7, 0.6], 7, 32, 36, 22, 18).unwrap(),
    ])
    .unwrap();
    (map, bank)
}
fn deposits(step: usize, clouds: usize) -> impl Iterator<Item = ([i64; 3], usize, u16)> {
    (0..clouds).flat_map(move |i| {
        let (x, y, z) = if clouds >= 64 {
            ((i % 4) as i64 * 12 - 18, ((i / 4) % 4) as i64 * 12 - 18, (i / 16) as i64 * 12 - 18)
        } else {
            (
                ((i * 5 + step) % 17) as i64 - 8,
                ((i * 11 + step / 2) % 15) as i64 - 7,
                ((i * 7 + step / 3) % 17) as i64 - 8,
            )
        };
        [([x, y, z], LIGHT, 62000), ([x, y, z], MOISTURE, 50000), ([x, y, z], HEAT, 26000)]
    })
}
fn hash(samples: &[u16]) -> u64 {
    samples.iter().fold(0xcbf29ce484222325_u64, |h, v| (h ^ u64::from(*v)).wrapping_mul(0x100000001b3))
}
fn main() {
    let steps = 24;
    let (layout, bank) = setup();
    let backend = if cfg!(feature = "praetor") { "praetor" } else { "rust" };
    println!(
        "backend,side,sources,repeat,dense_step_and_deposit_ms,exact_step_and_deposit_ms,adaptive_step_and_deposit_ms,native_adaptive_step_and_deposit_ms,dense_payload_bytes,exact_peak_payload,adaptive_peak_payload,adaptive_peak_full_payload,adaptive_peak_layout_cache,adaptive_candidate_cells,adaptive_peak_bricks,max_bound,final_error,exact_error,exact_hash,adaptive_hash"
    );
    for (side, sources) in [(64, 3), (96, 3), (128, 3), (96, 32), (96, 64)] {
        for repeat in 0..3 {
            let origin = [-(side as i64) / 2; 3];
            let mut dense = Dense::new(origin, side);
            dense.set_layout(&layout, &bank).unwrap();
            let mut exact = Sparse::exact();
            let mut adaptive = Sparse::new(512);
            let mut native = Sparse::new(512);
            native.set_packing(false);
            let (mut dense_ms, mut exact_ms, mut adaptive_ms, mut native_ms) = (0., 0., 0., 0.);
            let (
                mut peak_exact,
                mut peak_adaptive,
                mut peak_full,
                mut peak_material,
                mut peak_bricks,
                mut max_bound,
                mut candidates,
            ) = (0, 0, 0, 0, 0, 0, 0);
            for step in 0..steps {
                // Rotate paired order to reduce fixed thermal/cache bias.
                for mode in
                    [(step + repeat) % 4, (step + repeat + 1) % 4, (step + repeat + 2) % 4, (step + repeat + 3) % 4]
                {
                    let now = Instant::now();
                    match mode {
                        0 => {
                            if step % 3 == 0 {
                                for (p, c, v) in deposits(step, sources) {
                                    dense.deposit(p, c, v);
                                }
                            }
                            dense.step(&bank).unwrap();
                            dense_ms += now.elapsed().as_secs_f64() * 1000.;
                        }
                        1 => {
                            if step % 3 == 0 {
                                exact.deposit_many(deposits(step, sources));
                            }
                            let stats = exact.step(&layout, &bank).unwrap();
                            exact_ms += now.elapsed().as_secs_f64() * 1000.;
                            peak_exact = peak_exact.max(stats.payload_bytes);
                        }
                        2 => {
                            if step % 3 == 0 {
                                adaptive.deposit_many(deposits(step, sources));
                            }
                            let s = adaptive.step(&layout, &bank).unwrap();
                            adaptive_ms += now.elapsed().as_secs_f64() * 1000.;
                            peak_adaptive = peak_adaptive.max(s.payload_bytes);
                            peak_full = peak_full.max(s.full_payload_bytes);
                            peak_material = peak_material.max(s.layout_cache_bytes);
                            peak_bricks = peak_bricks.max(s.resident);
                            max_bound = max_bound.max(s.bound);
                            candidates += s.candidates * BRICK_CELLS;
                        }
                        _ => {
                            if step % 3 == 0 {
                                native.deposit_many(deposits(step, sources));
                            }
                            native.step(&layout, &bank).unwrap();
                            native_ms += now.elapsed().as_secs_f64() * 1000.;
                        }
                    }
                }
            }
            let mut error = 0;
            let mut exact_error = 0;
            let mut vals = Vec::new();
            let mut approx = Vec::new();
            // The same 24-step finite propagation cone is contained in the compared core.
            // Comparison checks the entire declared volume, including the exterior margin.
            for z in origin[2]..origin[2] + side as i64 {
                for y in origin[1]..origin[1] + side as i64 {
                    for x in origin[0]..origin[0] + side as i64 {
                        for c in 0..4 {
                            let a = adaptive.sample([x, y, z], c);
                            assert_eq!(a, native.sample([x, y, z], c));
                            let e = exact.sample([x, y, z], c);
                            let d = dense.sample([x, y, z], c);
                            error = error.max(a.abs_diff(d));
                            exact_error = exact_error.max(e.abs_diff(d));
                            if [x, y, z].iter().all(|v| v.abs() < 24) {
                                vals.push(e);
                                approx.push(a);
                            }
                        }
                    }
                }
            }
            assert_eq!(exact_error, 0);
            assert!(error <= adaptive.bound());
            assert!(max_bound <= 512);
            println!(
                "{backend},{side},{sources},{repeat},{:.4},{:.4},{:.4},{:.4},{},{peak_exact},{peak_adaptive},{peak_full},{peak_material},{candidates},{peak_bricks},{max_bound},{error},{exact_error},{:016x},{:016x}",
                dense_ms / steps as f64,
                exact_ms / steps as f64,
                adaptive_ms / steps as f64,
                native_ms / steps as f64,
                dense.payload_bytes(),
                hash(&vals),
                hash(&approx)
            );
            black_box((vals, approx));
        }
    }
}
