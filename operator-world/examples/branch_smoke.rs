//! Native 3D learned smoke replay. See results/branches for bake and training.
use boxel_operator_world::learned::{SmokeRule, Strategy, Volume, archive, restore};
use std::{fs, hint::black_box, path::Path, time::Instant};

const CELLS: usize = 32 * 32 * 32;
fn load(path: &Path) -> Vec<u16> {
    let raw = fs::read(path).unwrap();
    assert_eq!(raw.len(), 32 * CELLS * 2);
    raw.chunks_exact(2).map(|v| u16::from_le_bytes(v.try_into().unwrap())).collect()
}
fn write(path: &Path, frames: &[Volume]) {
    let data: Vec<u8> = frames.iter().flat_map(Volume::samples).flat_map(u16::to_le_bytes).collect();
    fs::write(path, data).unwrap();
}
fn median(v: &mut [f64]) -> f64 {
    v.sort_by(f64::total_cmp);
    v[v.len() / 2]
}
fn elapsed(t: Instant) -> f64 {
    t.elapsed().as_secs_f64() * 1000.
}
fn archived(f: &[Volume], shave: u32) -> usize {
    assert_eq!(f.len() % 4, 0);
    f.chunks(4)
        .map(|s| {
            let p: [Volume; 4] =
                std::array::from_fn(|j| Volume::new(&s[j].samples().map(|v| v >> shave).collect::<Vec<_>>()));
            let state = archive([&p[0], &p[1], &p[2], &p[3]]);
            for (a, b) in restore(&state).iter().zip(s) {
                assert!(a.samples().map(|v| v << shave).eq(b.samples()));
            }
            state.payload_bytes()
        })
        .sum()
}
fn main() {
    let a: Vec<_> = std::env::args().collect();
    let (root, weights, output) = (Path::new(&a[1]), Path::new(&a[2]), Path::new(&a[3]));
    fs::create_dir_all(output).unwrap();
    let trials: usize = a[4].parse().unwrap();
    let primary = &a[5];
    assert!(trials > 0 && trials % 3 == 0 && trials % 2 == 1);
    use std::io::Write;
    let mut plans = fs::File::create(output.join("plans.csv")).unwrap();
    writeln!(plans, "sid,bits,trial,full_ms,cone_ms,exact_ms").unwrap();
    println!(
        "sid,model,bits,horizon,edit,trials,keep_ms,full_ms,cone_ms,exact_ms,keep_calls,full_calls,cone_calls,exact_calls,changed,compared,mismatches,initial_payload,keep_payload,cut_payload"
    );
    let observers = a.get(7).is_some_and(|x| x == "observers");
    let offset = if observers { 20 } else { 0 };
    for sid in (100..110).chain(200..210).map(|s| s + offset) {
        let data = load(&root.join(format!("{sid}-keep/density.u16")));
        let cold = load(&root.join(format!("{sid}-cut/density.u16")));
        assert_eq!(data[..16 * CELLS], cold[..16 * CELLS], "different initial state");
        let frame = |i: usize| Volume::new(&data[(i - 1) * CELLS..i * CELLS]);
        let mut bg = data[..CELLS].to_vec();
        for (i, v) in bg.iter_mut().enumerate() {
            if sid < 200 || (i % 32 < 16 && i / 32 % 32 < 16) {
                *v = 0;
            }
        }
        let seed = archive([&frame(15), &frame(16), &frame(1), &Volume::new(&bg)]);
        let [lag, now, on, off] = restore(&seed);
        assert!(lag.samples().eq(frame(15).samples()) && now.samples().eq(frame(16).samples()));
        assert!(on.samples().eq(frame(1).samples()) && off.samples().eq(bg.iter().copied()));
        for name in ["linear", "net-41", "net-42", "net-43"] {
            if observers && name != primary {
                continue;
            }
            let file = if name == "linear" { a.get(6).map_or(name, String::as_str) } else { name };
            let w: Vec<f32> = fs::read(weights.join(format!("{file}.f32")))
                .unwrap()
                .chunks_exact(4)
                .map(|v| f32::from_le_bytes(v.try_into().unwrap()))
                .collect();
            for shave in [0, 4, 6, 8] {
                let main = name == primary;
                if (!main || observers) && shave != 0 {
                    continue;
                }
                let model = SmokeRule::from_weights(&w).shave_low(shave);
                let bits = 16 - shave;
                let exhaustive = main && shave == 0 && !observers;
                let horizons: &[usize] = if exhaustive { &[4, 8, 16] } else { &[16] };
                for &n in horizons {
                    let actions = vec![true; n];
                    let run = || model.forecast(lag.clone(), now.clone(), on.clone(), off.clone(), &actions);
                    let base = run();
                    let reps = if main && !observers { trials } else { 1 };
                    let base_ms = median(
                        &mut (0..reps)
                            .map(|_| {
                                let t = Instant::now();
                                let b = black_box(run());
                                let ms = elapsed(t);
                                drop(b);
                                ms
                            })
                            .collect::<Vec<_>>(),
                    );
                    let base_bytes = archived(base.output(), shave);
                    if n == 16 {
                        write(&output.join(format!("{sid}-{name}-{bits}-keep.u16")), base.output());
                    }
                    let modes = [Strategy::Full, Strategy::Cone, Strategy::Exact];
                    if main && n == 16 && !observers {
                        // No common trajectory is precomputed outside this timer.
                        for rep in 0..=trials {
                            let mut times = [0f64; 3];
                            for j in 0..3 {
                                let idx = (rep + j + sid) % 3;
                                let t = Instant::now();
                                let [lag, now, on, off] = restore(&seed);
                                let keep = model.forecast(lag, now, on, off, &actions);
                                for edit in 0..16 {
                                    let mut u = [true; 16];
                                    u[edit..].fill(false);
                                    drop(black_box(keep.branch(&u, modes[idx])));
                                }
                                drop(black_box(keep));
                                times[idx] = elapsed(t);
                            }
                            let [a, b, c] = times;
                            if rep > 0 {
                                writeln!(plans, "{sid},{bits},{rep},{a:.6},{b:.6},{c:.6}").unwrap();
                            }
                        }
                    }
                    for edit in if (main || name == "linear") && n == 16 { 0..16 } else { 0..1 } {
                        let mut branch = actions.clone();
                        branch[edit..].fill(false);

                        let full = base.branch(&branch, modes[0]);
                        let mut calls = [full.calls, 0, 0];
                        let mut changed = 0;
                        let mut checked = 0;
                        for idx in [1, 2] {
                            let out = base.branch(&branch, modes[idx]);
                            calls[idx] = out.calls;
                            assert_eq!(out.prefix, edit);
                            assert_eq!(out.frames.len(), n - edit);
                            changed += out.changed;
                            for (a, b) in out.frames.iter().zip(&full.frames) {
                                assert!(a.samples().eq(b.samples()));
                                checked += CELLS;
                            }
                        }
                        assert_eq!(checked, 2 * CELLS * (n - edit));
                        let mut times: [Vec<f64>; 3] = Default::default();
                        for rep in 0..reps {
                            for j in 0..3 {
                                let idx = (rep + j + sid + edit) % 3;
                                let t = Instant::now();
                                let out = black_box(base.branch(&branch, modes[idx]));
                                times[idx].push(elapsed(t));
                                drop(out);
                            }
                        }
                        let [a, b, c] = times.map(|mut v| median(&mut v));
                        let [x, y, z] = calls;
                        let bytes = if edit == 0 { archived(&full.frames, shave).to_string() } else { String::new() };
                        if n == 16 && edit > 0 {
                            write(&output.join(format!("{sid}-{name}-{bits}-wait{edit}.u16")), &full.frames);
                        }
                        if n == 16 && edit == 0 {
                            write(&output.join(format!("{sid}-{name}-{bits}-cut.u16")), &full.frames);
                        }
                        println!(
                            "{sid},{name},{bits},{n},{edit},{reps},{base_ms:.6},{a:.6},{b:.6},{c:.6},{},{x},{y},{z},{changed},{checked},0,{},{base_bytes},{bytes}",
                            base.calls,
                            seed.payload_bytes()
                        );
                    }
                }
            }
        }
    }
}
