use super::{
    CHOICES, HORIZON, Interval, PROBES, STENCIL, State, bounds, candidates, control, enclose, mean, snapshot,
    transport, winner,
};
use super::{alpha, emission};
use prism_query::{Cell, Plan, Selection};
use std::{hint::black_box, time::Instant};

const EDGE: usize = 37;
const SITES: usize = EDGE * EDGE * EDGE;
const OUTPUTS: usize = 3 * CHOICES;
const ALL: u64 = (1 << CHOICES) - 1;

fn slot([x, y, z]: Cell) -> usize {
    let shift = (EDGE / 2) as i32;
    ((x + shift) as usize * EDGE + (y + shift) as usize) * EDGE + (z + shift) as usize
}

/// The prefix plane and the residual plane are separate, so a prefix query
/// does not load the residual. Only queried cells are initialized here.
struct Snapshot {
    prefix: Vec<[u16; 7]>,
    suffix: Vec<[u16; 7]>,
}

impl Snapshot {
    fn new() -> Self {
        Self { prefix: vec![[0; 7]; SITES], suffix: vec![[0; 7]; SITES] }
    }

    fn fill(&mut self, cells: &[Cell], seed: u32, caps: State) {
        for &cell in cells {
            let index = slot(cell);
            let bits = snapshot(cell, seed, caps).map(f32::to_bits);
            self.prefix[index] = bits.map(|value| (value >> 16) as u16);
            self.suffix[index] = bits.map(|value| value as u16);
        }
    }

    fn exact(&self, cell: Cell) -> State {
        let index = slot(cell);
        let prefix = self.prefix[index];
        let tail = self.suffix[index];
        std::array::from_fn(|i| f32::from_bits(((prefix[i] as u32) << 16) | tail[i] as u32))
    }

    fn interval(&self, cell: Cell, precision: u32, caps: State) -> [Interval; 7] {
        let tail_mask = (1_u32 << (23 - precision)) - 1;
        let data = self.prefix[slot(cell)];
        std::array::from_fn(|i| {
            let low = ((data[i] as u32) << 16) & !tail_mask;
            let high = low | tail_mask;
            Interval { lo: f32::from_bits(low), hi: f32::from_bits(high).min(caps[i]) }
        })
    }
}

struct Scratch {
    intervals: Vec<[Interval; 7]>,
    exact: Vec<State>,
    bounded: [[Interval; 7]; OUTPUTS],
    values: [State; OUTPUTS],
}

impl Scratch {
    fn new(plan: &Plan<7>) -> Self {
        let size = plan.scratch_len();
        Self {
            intervals: vec![[Interval::ZERO; 7]; size],
            exact: vec![[0.0; 7]; size],
            bounded: [[Interval::ZERO; 7]; OUTPUTS],
            values: [[0.0; 7]; OUTPUTS],
        }
    }
}

fn prune(prediction: &[Interval; CHOICES], target: f32, eligible: u64) -> u64 {
    let mut losses = prediction.map(|bound| bound.loss(target));
    for (i, loss) in losses.iter_mut().enumerate() {
        if eligible & (1 << i) == 0 {
            *loss = Interval { lo: f32::INFINITY, hi: f32::INFINITY };
        }
    }
    let (incumbent, best) = losses
        .iter()
        .enumerate()
        .filter(|(i, _)| eligible & (1 << i) != 0)
        .min_by(|(i, a), (j, b)| a.hi.total_cmp(&b.hi).then(i.cmp(j)))
        .unwrap();
    losses.iter().enumerate().fold(0, |keep, (i, loss)| {
        let preferred = loss.lo < best.hi || (loss.lo == best.hi && i <= incumbent);
        keep | if preferred { eligible & (1 << i) } else { 0 }
    })
}

fn interpolate(
    mode: &[u32],
    initial_keep: u64,
    selection: &Selection<'_, 7>,
    store: &Snapshot,
    scratch: &mut Scratch,
    caps: State,
    target: f32,
) -> (usize, u64, usize, usize, usize, usize) {
    let mut keep = initial_keep;
    let mut bounded_updates = 0;
    let mut prefix_reads = 0;
    let mut exact_reads = 0;
    let mut stages = 0;
    for &bits in mode {
        if keep.count_ones() == 1 {
            break;
        }
        bounded_updates += selection
            .evaluate(
                keep,
                &mut scratch.intervals,
                &mut scratch.bounded,
                |c| {
                    prefix_reads += 1;
                    store.interval(c, bits, caps)
                },
                enclose,
            )
            .unwrap();
        stages += 1;
        let candidate_bounds = std::array::from_fn(|i| bounds(&scratch.bounded[3 * i..3 * i + 3]));
        keep = prune(&candidate_bounds, target, keep);
    }
    if keep.count_ones() == 1 {
        return (keep.trailing_zeros() as usize, keep, bounded_updates, 0, prefix_reads, stages);
    }
    let updates = selection
        .evaluate(
            keep,
            &mut scratch.exact,
            &mut scratch.values,
            |c| {
                exact_reads += 1;
                store.exact(c)
            },
            transport,
        )
        .unwrap();
    (winner(&scratch.values, target, keep), keep, bounded_updates, updates, prefix_reads + 2 * exact_reads, stages)
}

pub(super) fn benchmark() {
    let start = Instant::now();
    let plan = Plan::compile(&PROBES, HORIZON, CHOICES, STENCIL, 600_000, control).unwrap();
    let select = plan.prepare_selection().unwrap();
    eprintln!(
        "plan_ms={:.6},updates={},inputs={}",
        start.elapsed().as_secs_f64() * 1e3,
        plan.update_count(),
        plan.required_initial_cells().len()
    );
    let mut store = Snapshot::new();
    let mut scratch = Scratch::new(&plan);
    let mut reference = Scratch::new(&plan);
    let modes: [(&str, &[u32]); 4] = [("static", &[]), ("prefix7", &[7]), ("progressive", &[3, 7]), ("ray7", &[])];
    println!(
        "class,goal,seed,mode,choice,static_left,left,interval_updates,exact_updates,plane_cell_reads,stages,query_us,exact_us,pack_us"
    );
    for (class, radiance, heat) in [("moderate", 0.0002, 0.001), ("wide", 0.004, 0.04)] {
        let mut caps = [radiance; 7];
        caps[6] = heat;
        plan.evaluate(
            &mut scratch.intervals,
            &mut scratch.bounded,
            |_| caps.map(|hi| Interval { lo: 0.0, hi }),
            enclose,
        )
        .unwrap();
        let cap_bounds: [Interval; CHOICES] = std::array::from_fn(|i| bounds(&scratch.bounded[3 * i..3 * i + 3]));
        let start = Instant::now();
        let ray = RayPlan::new(caps);
        eprintln!("{class}_ray_setup_ms={:.6}", start.elapsed().as_secs_f64() * 1e3);
        check_adversarial(&plan, &ray, &mut store, &mut reference, caps);
        for k in 0..2112_u32 {
            let seed = 17591 + k * 71;
            let start = Instant::now();
            store.fill(plan.required_initial_cells(), seed, caps);
            let pack = start.elapsed().as_secs_f64() * 1e6;
            plan.evaluate(&mut reference.exact, &mut reference.values, |c| store.exact(c), transport).unwrap();
            let (goal, target) = if k % 2 == 0 {
                let variation = ((seed.wrapping_mul(24667) >> 6) & 65535) as f32 / 65535.0;
                ("sweep", variation * (0.015 + heat))
            } else {
                let mut exact: [f32; CHOICES] = std::array::from_fn(|i| mean(&reference.values[3 * i..3 * i + 3]));
                exact.sort_by(f32::total_cmp);
                let i = (k as usize / 2) % (CHOICES - 1);
                ("near_tie", (exact[i] + exact[i + 1]) * 0.5)
            };
            let truth = winner(&reference.values, target, ALL);
            let mut elapsed = 0.0;
            let mut measurements = [(0, 0, 0, 0, 0, 0, 0.0); 4];
            // Rotate each method through the timing order.
            for order in 0..5 {
                let run = (k as usize / 2 + order) % 5;
                let start = Instant::now();
                if run == 4 {
                    plan.evaluate(&mut reference.exact, &mut reference.values, |c| store.exact(c), transport).unwrap();
                    black_box(winner(&reference.values, target, ALL));
                    elapsed = start.elapsed().as_secs_f64() * 1e6;
                } else {
                    let eligible = candidates(&cap_bounds, target);
                    let result = if run == 3 {
                        let (predictions, prefix_reads) = ray.evaluate(&store, caps, eligible);
                        let left = prune(&predictions, target, eligible);
                        let (choice, keep, _, exact_updates, exact_reads, _) =
                            interpolate(&[], left, &select, &store, &mut scratch, caps, target);
                        (choice, keep, 0, exact_updates, prefix_reads + exact_reads, 1)
                    } else {
                        interpolate(modes[run].1, eligible, &select, &store, &mut scratch, caps, target)
                    };
                    let (choice, keep, iu, eu, reads, steps) = black_box(result);
                    let micros = start.elapsed().as_secs_f64() * 1e6;
                    assert_eq!(choice, truth, "class={class} seed={seed} goal={goal}");
                    if eu != 0 {
                        for (i, (a, b)) in scratch.values.iter().zip(reference.values).enumerate() {
                            if keep & (1 << (i / 3)) != 0 {
                                assert_eq!(a.map(f32::to_bits), b.map(f32::to_bits));
                            }
                        }
                    }
                    measurements[run] = (choice, keep, iu, eu, reads, steps, micros);
                }
            }
            let (ray_bounds, _) = ray.evaluate(&store, caps, ALL);
            for (i, b) in ray_bounds.into_iter().enumerate() {
                let exact = mean(&reference.values[i * 3..i * 3 + 3]);
                assert!(b.lo <= exact && exact <= b.hi, "ray enclosure: {class} {seed} {i}");
            }
            if k >= 64 {
                let static_left = candidates(&cap_bounds, target).count_ones();
                for (i, (choice, keep, iu, eu, reads, steps, micros)) in measurements.into_iter().enumerate() {
                    let mode = modes[i].0;
                    println!(
                        "{class},{goal},{seed},{mode},{choice},{static_left},{},{iu},{eu},{reads},{steps},{micros:.6},{elapsed:.6},{pack:.6}",
                        keep.count_ones()
                    );
                }
            }
        }
    }
}

fn check_adversarial(plan: &Plan<7>, ray: &RayPlan, store: &mut Snapshot, scratch: &mut Scratch, caps: State) {
    // Check corners of the initial box as well as hot/cold checkerboards.
    for pattern in 0..5 {
        for &cell in plan.required_initial_cells() {
            let bits = caps.map(f32::to_bits);
            let high = match pattern {
                0 => false,
                1 => true,
                2 => cell.into_iter().sum::<i32>() % 2 == 0,
                3 => cell[0] >= 0,
                _ => cell[1] == 0,
            };
            let data = if high { bits } else { [0; 7] };
            store.prefix[slot(cell)] = data.map(|b| (b >> 16) as u16);
            store.suffix[slot(cell)] = data.map(|b| b as u16);
        }
        let (limits, _) = ray.evaluate(store, caps, ALL);
        plan.evaluate(&mut scratch.exact, &mut scratch.values, |c| store.exact(c), transport).unwrap();
        for (bound, states) in limits.into_iter().zip(scratch.values.chunks_exact(3)) {
            let value = mean(states);
            assert!(bound.lo <= value && value <= bound.hi);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prefixes_enclose_actual_values() {
        let mut data = Snapshot::new();
        let c = [1, 2, 3];
        for seed in 0..1000 {
            data.fill(&[c], seed, [0.04; 7]);
            let exact = data.exact(c);
            let mut prior = data.interval(c, 0, [0.04; 7]);
            for precision in 1..=7 {
                let next = data.interval(c, precision, [0.04; 7]);
                for j in 0..7 {
                    assert!(prior[j].lo <= next[j].lo && next[j].lo <= exact[j]);
                    assert!(exact[j] <= next[j].hi && next[j].hi <= prior[j].hi);
                }
                prior = next;
            }
        }
    }
}

const TICKS: usize = HORIZON as usize;
type RayLeaves = [[[Cell; 6]; TICKS]; 3];

#[derive(Clone, Copy)]
struct Transfer {
    gain_lo: f64,
    gain_hi: f64,
    source_lo: f64,
    source_hi: f64,
}

struct RayPlan {
    leaves: RayLeaves,
    transfer: Vec<[[[Transfer; 6]; TICKS]; 3]>,
}

fn upstream(cell: Cell, direction: usize, steps: usize) -> Cell {
    let offset = STENCIL[direction + 1];
    std::array::from_fn(|i| cell[i] + steps as i32 * offset[i])
}

impl RayPlan {
    fn new(caps: State) -> Self {
        // Each optical packet moves one cell per tick in a fixed direction.
        // Along such a path it can cross each of the two source sites once.
        let mut optical_cap = caps[1];
        for _ in 0..2 {
            optical_cap += emission(1, 1);
        }
        assert!(optical_cap < 1.0 && caps.iter().all(|v| *v >= 0.0 && *v < 1.0));
        let mut heat = caps[6];
        let decay: [(f64, f64); TICKS] = std::array::from_fn(|_| {
            let bounds = (1.0 - alpha(heat) as f64, 1.0 - alpha(0.0) as f64);
            let absorption = alpha(heat);
            for (direction, &cap) in caps[..6].iter().enumerate() {
                let incoming_cap = if direction == 1 { optical_cap } else { cap };
                heat += incoming_cap * absorption;
            }
            bounds
        });
        let transfer = (0..CHOICES)
            .map(|branch| {
                PROBES.map(|probe| {
                    std::array::from_fn(|tick| {
                        std::array::from_fn(|direction| {
                            let mut result = Transfer { gain_lo: 1.0, gain_hi: 1.0, source_lo: 0.0, source_hi: 0.0 };
                            for (j, &(lo, hi)) in decay.iter().enumerate().take(tick) {
                                let position = upstream(probe, direction, tick - j);
                                let pulse = emission(control(branch, j as u32, position), direction) as f64;
                                result.gain_lo *= lo;
                                result.gain_hi *= hi;
                                result.source_lo = (result.source_lo + pulse) * lo;
                                result.source_hi = (result.source_hi + pulse) * hi;
                            }
                            let pulse = emission(control(branch, tick as u32, probe), direction) as f64;
                            result.source_lo += pulse;
                            result.source_hi += pulse;
                            result
                        })
                    })
                })
            })
            .collect();
        let leaves = PROBES.map(|probe| {
            std::array::from_fn(|tick| std::array::from_fn(|direction| upstream(probe, direction, tick + 1)))
        });
        Self { leaves, transfer }
    }

    fn evaluate(&self, store: &Snapshot, caps: State, eligible: u64) -> ([Interval; CHOICES], usize) {
        self.evaluate_with(eligible, |cell, i| store.interval(cell, 7, caps)[i])
    }

    fn evaluate_with(&self, eligible: u64, load: impl Fn(Cell, usize) -> Interval) -> ([Interval; CHOICES], usize) {
        let mut reads = 0;
        let heat = PROBES.map(|p| {
            reads += 1;
            load(p, 6)
        });
        let roots = self.leaves.map(|ticks| {
            ticks.map(|dirs| {
                std::array::from_fn::<_, 6, _>(|i| {
                    reads += 1;
                    load(dirs[i], i)
                })
            })
        });
        let mut answers = [Interval::ZERO; CHOICES];
        for (branch, output) in answers.iter_mut().enumerate() {
            if eligible & (1 << branch) == 0 {
                continue;
            }
            let mut sum = Interval::ZERO;
            for (probe, mut temperature) in heat.into_iter().enumerate() {
                for (tick, entries) in roots[probe].iter().enumerate() {
                    let a = alpha(temperature.lo);
                    let b = alpha(temperature.hi);
                    for (d, &input) in entries.iter().enumerate() {
                        let p = self.transfer[branch][probe][tick][d];
                        // For inputs in [0, 1], each of the three rounded
                        // f32 operations on a hop errs by at most 2^-25.
                        // Attenuation is <= 1. 2e-6 covers all 16 hops and
                        // the negligible f64 affine evaluation roundoff.
                        const ROUNDING: f64 = 2e-6;
                        let lower = (p.gain_lo * input.lo as f64 + p.source_lo - ROUNDING).max(0.0) as f32;
                        let upper = (p.gain_hi * input.hi as f64 + p.source_hi + ROUNDING) as f32;
                        temperature.lo += lower * a;
                        temperature.hi += upper * b;
                    }
                }
                sum = sum.add(temperature);
            }
            *output = Interval { lo: sum.lo / 3.0, hi: sum.hi / 3.0 };
        }
        (answers, reads)
    }
}

/// Audit endpoint targets and compare against the same ray bound with exact
/// roots, or with the cap box and no snapshot reads.
pub(super) fn referee() {
    let plan = Plan::compile(&PROBES, HORIZON, CHOICES, STENCIL, 600_000, control).unwrap();
    let mut store = Snapshot::new();
    let mut scratch = Scratch::new(&plan);
    let mut fallback = Scratch::new(&plan);
    let selection = plan.prepare_selection().unwrap();
    println!(
        "class,goal,seed,domain,prefix7_left,exact_roots_left,caps_only_left,midpoint_correct,prefix7_us,exact_roots_us,attainable_prefix_us,attainable_fullword_us,attainable_progressive_us,attainable_exact_us"
    );
    for (class, radiance, heat) in [("moderate", 0.0002, 0.001), ("wide", 0.004, 0.04)] {
        let mut caps = [radiance; 7];
        caps[6] = heat;
        let ray = RayPlan::new(caps);
        let caps_only = ray.evaluate_with(ALL, |_, i| Interval { lo: 0.0, hi: caps[i] }).0;
        for k in 0..2112_u32 {
            let seed = 17591 + k * 71;
            store.fill(plan.required_initial_cells(), seed, caps);
            plan.evaluate(&mut scratch.exact, &mut scratch.values, |c| store.exact(c), transport).unwrap();
            let exact: [f32; CHOICES] = std::array::from_fn(|i| mean(&scratch.values[3 * i..3 * i + 3]));
            let mut order = exact;
            order.sort_by(f32::total_cmp);
            let variation = ((seed.wrapping_mul(24667) >> 6) & 65535) as f32 / 65535.0;
            let i = k as usize / 2 % (CHOICES - 1);
            let (goal, target) = if k % 2 == 0 {
                ("sweep", variation * (0.015 + heat))
            } else {
                ("near_tie", (order[i] + order[i + 1]) * 0.5)
            };
            let best = winner(&scratch.values, target, ALL);
            let run = |full: bool| {
                let (started, values) = if full {
                    let start = Instant::now();
                    let bounds = ray
                        .evaluate_with(ALL, |c, i| {
                            let v = store.exact(c)[i];
                            Interval { lo: v, hi: v }
                        })
                        .0;
                    (start, bounds)
                } else {
                    let start = Instant::now();
                    let bounds = ray.evaluate(&store, caps, ALL).0;
                    (start, bounds)
                };
                let candidates = black_box(prune(&values, target, ALL));
                (values, candidates, started.elapsed().as_secs_f64() * 1e6)
            };
            let (p, f) = if k % 4 < 2 {
                let p = run(false);
                (p, run(true))
            } else {
                let f = run(true);
                (run(false), f)
            };
            let domain = if target < order[0] || target > order[CHOICES - 1] { "outside" } else { "inside" };
            let no_snapshot = prune(&caps_only, target, ALL);
            for (pred, mask) in [(&p.0, p.1), (&f.0, f.1), (&caps_only, no_snapshot)] {
                assert!(mask & (1 << best) != 0);
                for (range, value) in pred.iter().zip(exact) {
                    assert!(range.lo <= value && value <= range.hi);
                }
            }
            let cheap =
                p.0.iter()
                    .enumerate()
                    .min_by(|(i, a), (j, b)| {
                        let loss = |x: &Interval| ((x.lo + x.hi) * 0.5 - target).abs();
                        loss(a).total_cmp(&loss(b)).then(i.cmp(j))
                    })
                    .unwrap()
                    .0;
            if k >= 64 {
                println!(
                    "{class},{goal},{seed},{domain},{},{},{},{},{:.6},{:.6},,,,",
                    p.1.count_ones(),
                    f.1.count_ones(),
                    no_snapshot.count_ones(),
                    u8::from(cheap == best),
                    p.2,
                    f.2
                );
                if k % 2 == 0 {
                    let interior = order[0] + variation * (order[CHOICES - 1] - order[0]);
                    let best = winner(&scratch.values, interior, ALL);
                    let prefix_mask = prune(&p.0, interior, ALL);
                    let full_mask = prune(&f.0, interior, ALL);
                    let cap_mask = prune(&caps_only, interior, ALL);
                    let hybrid = prune(&f.0, interior, prefix_mask);
                    for mask in [prefix_mask, full_mask, cap_mask, hybrid] {
                        assert!(mask & (1 << best) != 0);
                    }
                    let cheap =
                        p.0.iter()
                            .enumerate()
                            .min_by(|(i, a), (j, b)| {
                                let loss = |x: &Interval| ((x.lo + x.hi) * 0.5 - interior).abs();
                                loss(a).total_cmp(&loss(b)).then(i.cmp(j))
                            })
                            .unwrap()
                            .0;
                    let mut times = [0.0; 4];
                    for offset in 0..4 {
                        let mode = (k as usize / 2 + offset) % 4;
                        let start = Instant::now();
                        let decision = if mode == 3 {
                            plan.evaluate(&mut fallback.exact, &mut fallback.values, |c| store.exact(c), transport)
                                .unwrap();
                            winner(&fallback.values, interior, ALL)
                        } else {
                            let mut keep = ALL;
                            if mode != 1 {
                                let (coarse, _) = ray.evaluate(&store, caps, keep);
                                keep = prune(&coarse, interior, keep);
                            }
                            if mode != 0 && keep.count_ones() > 1 {
                                let (full, _) = ray.evaluate_with(keep, |c, i| {
                                    let v = store.exact(c)[i];
                                    Interval { lo: v, hi: v }
                                });
                                keep = prune(&full, interior, keep);
                            }
                            black_box(interpolate(&[], keep, &selection, &store, &mut fallback, caps, interior).0)
                        };
                        times[mode] = start.elapsed().as_secs_f64() * 1e6;
                        assert_eq!(decision, best);
                    }
                    println!(
                        "{class},attainable,{seed},inside,{},{},{},{},,,{:.6},{:.6},{:.6},{:.6}",
                        prefix_mask.count_ones(),
                        full_mask.count_ones(),
                        cap_mask.count_ones(),
                        u8::from(cheap == best),
                        times[0],
                        times[1],
                        times[2],
                        times[3]
                    );
                }
            }
        }
    }
}
