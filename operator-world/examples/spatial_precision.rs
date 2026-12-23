//! Matched-replay ablation: full precision, uniform residuals, support-aware
//! residuals, and global versus spatial optical error bounds.
use boxel_operator_world::{
    AEROSOL, CHANNELS, HEAT, LIGHT, MOISTURE, RenderAtlas,
    flux::{CompactRenderAtlas, ConservativeField, FluxLaw},
    optics::{Interval, OpticalLaw, Q, Rgb},
};
use std::{io::Write, path::Path, time::Instant};

const SIDE: usize = 64;
const ORIGIN: [i64; 3] = [-(SIDE as i64) / 2; 3];
type State = [u16; CHANNELS];
const BACKGROUND: Rgb = [Q * 3 / 10, Q * 4 / 10, Q * 6 / 10];

fn index(p: [usize; 3]) -> usize {
    (p[2] * SIDE + p[1]) * SIDE + p[0]
}

fn sample(field: &ConservativeField) -> Vec<State> {
    (0..SIDE.pow(3))
        .map(|i| {
            let p = [i % SIDE, i / SIDE % SIDE, i / (SIDE * SIDE)].map(|x| x as i64 - SIDE as i64 / 2);
            std::array::from_fn(|c| field.sample(p, c))
        })
        .collect()
}

fn rays() -> Vec<Vec<usize>> {
    let mut rays = Vec::new();
    for axis in 0..3 {
        for b in 0..SIDE {
            for a in 0..SIDE {
                rays.push(
                    (0..SIDE)
                        .rev()
                        .map(|depth| {
                            let mut p = [0; 3];
                            p[axis] = depth;
                            p[(axis + 1) % 3] = a;
                            p[(axis + 2) % 3] = b;
                            index(p)
                        })
                        .collect(),
                );
            }
        }
    }
    rays
}

fn law(extinction_gain: u16) -> OpticalLaw {
    let mut extinction = [0; CHANNELS];
    extinction[AEROSOL] = extinction_gain;
    extinction[MOISTURE] = extinction_gain / 3;
    let mut source = [[0; CHANNELS]; 3];
    for (c, (heat, light)) in [(48000, 35000), (20000, 40000), (5000, 48000)].into_iter().enumerate() {
        source[c][HEAT] = heat;
        source[c][LIGHT] = light;
    }
    OpticalLaw::new(extinction, source)
}

fn deposit(field: &mut ConservativeField, p: [i64; 3], strength: u16) {
    for (c, gain) in [(AEROSOL, 4), (MOISTURE, 3), (HEAT, 2), (LIGHT, 4)] {
        let quantity = ((u32::from(strength) * gain) / 4) as u16;
        assert_eq!(field.deposit(p, c, quantity), quantity, "fixture saturated");
    }
}

fn world(field: &mut ConservativeField, scenario: &str, seed: i64) {
    let cloud = |field: &mut ConservativeField, center: [i64; 3], radius: i64| {
        for z in -radius..=radius {
            for y in -radius..=radius {
                for x in -radius..=radius {
                    let r = x * x + 2 * y * y + z * z;
                    if r < radius * radius {
                        let strength = ((radius * radius - r) * (320 + seed % 47)).min(52000) as u16;
                        deposit(field, [center[0] + x, center[1] + y, center[2] + z], strength);
                    }
                }
            }
        }
    };
    match scenario {
        "cloud" => cloud(field, [seed % 5 - 2, 0, seed % 7 - 3], 9),
        "separated" => {
            cloud(field, [-19, -2, -3], 5);
            cloud(field, [18, 4, 5], 6);
            cloud(field, [1_000_000, 0, 0], 5);
        }
        "filament" => {
            for i in -19..20 {
                deposit(
                    field,
                    [i, (i * i + seed) % 7 - 3, ((i + seed) * 3).rem_euclid(9) - 4],
                    (30000 + seed % 1000) as u16,
                );
            }
        }
        "distributed" => {
            for i in 0..48 {
                let p = [(i * 17 + seed * 3) % 47 - 23, (i * 31 + seed * 7) % 47 - 23, (i * 13 + seed * 11) % 47 - 23];
                deposit(field, p, 24000);
            }
        }
        "dense_patch" => {
            let mut rng = seed as u64 + 1;
            for z in -6..6 {
                for y in -6..6 {
                    for x in -6..6 {
                        rng = rng.wrapping_mul(6364136223846793005).wrapping_add(1);
                        deposit(field, [x, y, z], 16000 + ((rng >> 32) % 45000) as u16);
                    }
                }
            }
        }
        _ => unreachable!(),
    }
}

#[derive(Default)]
struct Statistics {
    covered: usize,
    narrow: usize,
    max_width: u32,
    total_width: u64,
    max_actual: u32,
    total_actual: u64,
    identity_segments: usize,
    milliseconds: f64,
}

fn check(optical: &OpticalLaw, states: &[State], errors: &[u16], rays: &[Vec<usize>], reference: &[Rgb]) -> Statistics {
    let mut stats = Statistics::default();
    let start = Instant::now();
    for (ray, &target) in rays.iter().zip(reference) {
        let mut actual = BACKGROUND;
        let mut bounds = BACKGROUND.map(|v| Interval::new(v, v));
        for &i in ray {
            let state = states[i];
            let error = errors[i];
            if state == [0; CHANNELS] && error == 0 {
                stats.identity_segments += 1;
                continue;
            }
            actual = optical.segment(state).over(actual);
            bounds = optical.bounded(state, error).over(bounds);
        }
        stats.covered += usize::from(bounds.iter().zip(target).all(|(b, v)| b.contains(v)));
        let width = bounds.iter().map(|b| b.width()).max().unwrap();
        stats.narrow += usize::from(width <= Q / 100);
        stats.max_width = stats.max_width.max(width);
        stats.total_width += u64::from(width);
        let actual_error = actual.into_iter().zip(target).map(|(a, b)| a.abs_diff(b)).max().unwrap();
        stats.max_actual = stats.max_actual.max(actual_error);
        stats.total_actual += u64::from(actual_error);
    }
    stats.milliseconds = start.elapsed().as_secs_f64() * 1000.;
    assert_eq!(stats.covered, rays.len());
    stats
}

fn experiment(scenario: &str, seed: i64, tolerance: u16, steps: usize, rays: &[Vec<usize>], snapshots: Option<&Path>) {
    let mut fields = [
        ConservativeField::new(0),
        ConservativeField::localized(tolerance, false),
        ConservativeField::localized(tolerance, true),
        ConservativeField::compact_exact(),
    ];
    let laws = std::array::from_fn(|channel| {
        FluxLaw::projected(std::array::from_fn(|k| (24 + 5 * k + channel * 8 + seed as usize % 7) as u16))
    });
    for field in &mut fields {
        world(field, scenario, seed);
    }
    let mut step_times = [0.; 4];
    let mut peak_bytes = [0; 4];
    let mut peak_bricks = [0; 4];
    let totals = fields[0].totals();
    for tick in 0..steps {
        for j in 0..fields.len() {
            let i = (tick + j + seed as usize) % fields.len();
            let start = Instant::now();
            fields[i].step(&laws);
            step_times[i] += start.elapsed().as_secs_f64() * 1000.;
            assert_eq!(fields[i].totals(), totals);
            peak_bytes[i] = peak_bytes[i].max(fields[i].payload_bytes() + fields[i].certificate_bytes());
            peak_bricks[i] = peak_bricks[i].max(fields[i].resident());
        }
    }
    let states = fields.each_ref().map(sample);
    if tolerance == 512 {
        if let Some(dir) = snapshots {
            let mut native = RenderAtlas::default();
            let mut compact = CompactRenderAtlas::default();
            fields[0].render_atlas(ORIGIN, SIDE, &mut native);
            fields[3].compact_render_atlas(ORIGIN, SIDE, &mut compact);
            let stem = dir.join(format!("{scenario}-{seed}"));
            let mut raw = std::io::BufWriter::new(std::fs::File::create(stem.with_extension("bin")).unwrap());
            for value in &native.values {
                raw.write_all(&value.to_le_bytes()).unwrap();
            }
            std::fs::write(stem.with_extension("meta"), format!("{},{}", native.pages.len() * 4, compact.bytes()))
                .unwrap();
        }
    }
    let local: [(Vec<u16>, f64); 4] = fields.each_ref().map(|field| {
        let start = Instant::now();
        let bounds = field.error_window(ORIGIN, [SIDE; 3]);
        (bounds, start.elapsed().as_secs_f64() * 1000.)
    });
    for i in 0..fields.len() {
        for ((approx, exact), &error) in states[i].iter().zip(&states[0]).zip(&local[i].0) {
            assert!(error <= fields[i].bound());
            assert!(approx.iter().zip(exact).all(|(a, b)| a.abs_diff(*b) <= error));
        }
    }
    for gain in [100, 512] {
        let optical = law(gain);
        let start = Instant::now();
        let reference: Vec<Rgb> = rays
            .iter()
            .map(|ray| {
                ray.iter().fold(BACKGROUND, |behind, &i| {
                    if states[0][i] == [0; CHANNELS] { behind } else { optical.segment(states[0][i]).over(behind) }
                })
            })
            .collect();
        let ref_ms = start.elapsed().as_secs_f64() * 1000.;
        for i in 0..fields.len() {
            let global = vec![fields[i].bound(); SIDE.pow(3)];
            for (mode, error, prepare_ms) in [("global", &global, 0.), ("local", &local[i].0, local[i].1)] {
                if (i == 0 || i == 3) && mode == "local" {
                    continue;
                }
                let stats = check(&optical, &states[i], error, rays, &reference);
                let count = rays.len();
                let zero = error.iter().filter(|&&v| v == 0).count();
                let label = ["exact", "uniform", "support", "compact"][i];
                println!(
                    "{scenario},{seed},{tolerance},{steps},{gain},{label},{mode},{},{},{},{},{},{},{:.4},{zero},{count},{},{},{},{},{:.4},{},{:.4},{},{:.4},{:.4},{ref_ms:.4}",
                    fields[i].bound(),
                    fields[i].resident(),
                    fields[i].payload_bytes(),
                    fields[i].certificate_bytes(),
                    peak_bricks[i],
                    peak_bytes[i],
                    step_times[i] / steps as f64,
                    stats.covered,
                    stats.narrow,
                    stats.max_actual,
                    stats.max_width,
                    stats.total_width as f64 / count as f64,
                    stats.identity_segments,
                    stats.total_actual as f64 / count as f64,
                    SIDE.pow(3),
                    prepare_ms,
                    stats.milliseconds
                );
            }
        }
    }
}

fn main() {
    let mut args = std::env::args().skip(1);
    let first: i64 = args.next().map(|s| s.parse().unwrap()).unwrap_or(1);
    let count: i64 = args.next().map(|s| s.parse().unwrap()).unwrap_or(1);
    let steps: usize = args.next().map(|s| s.parse().unwrap()).unwrap_or(8);
    let snapshots = args.next();
    let snapshots = snapshots.as_deref().map(Path::new);
    if let Some(path) = snapshots {
        std::fs::create_dir_all(path).unwrap();
    }
    let rays = rays();
    println!(
        "scene,seed,tolerance,steps,extinction,codec,certificate,global_bound,resident_bricks,state_bytes,certificate_bytes,peak_bricks,peak_total_bytes,step_ms,zero_bound_cells,rays,covered,narrow,max_actual,max_width,mean_width,identity_segments,mean_actual,window_cells,prepare_ms,certified_composite_ms,exact_composite_ms"
    );
    for seed in first..first + count {
        for scenario in ["cloud", "separated", "filament", "distributed", "dense_patch"] {
            for tolerance in [64, 512] {
                experiment(scenario, seed, tolerance, steps, &rays, snapshots);
            }
        }
    }
}
