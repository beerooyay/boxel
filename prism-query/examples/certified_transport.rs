//! Certify a nearest-target action for the nonlinear six-bin transport rule.
#[path = "transport/live_shave.rs"]
mod live_shave;

use prism_query::{Cell, Plan};
use std::{hint::black_box, time::Instant};

const HORIZON: u32 = 16;
const CHOICES: usize = 17;
const STENCIL: [Cell; 7] = [[0, 0, 0], [-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1]];
const PROBES: [Cell; 3] = [[0, 0, 0], [1, 0, 0], [0, 0, 1]];
type State = [f32; 7];

#[derive(Clone, Copy)]
struct Interval {
    lo: f32,
    hi: f32,
}

impl Interval {
    const ZERO: Self = Self { lo: 0.0, hi: 0.0 };

    fn add(self, rhs: Self) -> Self {
        Self { lo: self.lo + rhs.lo, hi: self.hi + rhs.hi }
    }

    fn loss(self, target: f32) -> Self {
        let left = (self.lo - target).abs();
        let right = (self.hi - target).abs();
        let lo = if self.lo <= target && target <= self.hi { 0.0 } else { left.min(right) };
        Self { lo, hi: left.max(right) }
    }
}

fn control(branch: usize, tick: u32, cell: Cell) -> u32 {
    u32::from((cell == [0, 0, 0] && (tick as usize) < branch) || (cell == [2, 0, 0] && tick >= 6 && branch % 3 == 1))
}

fn emission(token: u32, direction: usize) -> f32 {
    if direction == 1 { 0.025 * token as f32 } else { 0.0 }
}

fn alpha(heat: f32) -> f32 {
    (0.03 + 0.1 * heat).min(0.9)
}

fn transport(_: Cell, _: u32, token: u32, input: [State; 7]) -> State {
    let heat = input[0][6];
    let mut output = [0.0; 7];
    output[6] = heat;
    for (direction, incoming) in input[1..].iter().enumerate() {
        let arriving = incoming[direction] + emission(token, direction);
        let absorbed = arriving * alpha(heat);
        output[direction] = arriving - absorbed;
        output[6] += absorbed;
    }
    output
}

fn enclose(_: Cell, _: u32, token: u32, input: [[Interval; 7]; 7]) -> [Interval; 7] {
    let heat = input[0][6];
    let mut output = [Interval::ZERO; 7];
    output[6] = heat;
    for (direction, incoming) in input[1..].iter().enumerate() {
        let source = emission(token, direction);
        let lo = incoming[direction].lo + source;
        let hi = incoming[direction].hi + source;
        let absorbed = Interval { lo: lo * alpha(heat.lo), hi: hi * alpha(heat.hi) };
        output[direction] = Interval { lo: (lo - absorbed.hi).max(0.0), hi: (hi - absorbed.lo).min(hi) };
        output[6] = output[6].add(absorbed);
    }
    output
}

fn snapshot(cell: Cell, seed: u32, caps: State) -> State {
    let mut key = seed;
    for axis in cell {
        key = (key ^ axis as u32).wrapping_mul(0x7feb352d);
        key ^= key >> 15;
    }
    caps.map(|limit| {
        key = key.wrapping_mul(747796405).wrapping_add(2891336453);
        key ^= key >> 16;
        limit * ((key & 1023) as f32 / 1023.0)
    })
}

fn mean(states: &[State]) -> f32 {
    (states[0][6] + states[1][6] + states[2][6]) / 3.0
}

fn bounds(states: &[[Interval; 7]]) -> Interval {
    let sum = states[0][6].add(states[1][6]).add(states[2][6]);
    Interval { lo: sum.lo / 3.0, hi: sum.hi / 3.0 }
}

fn winner(values: &[State], target: f32, candidates: u64) -> usize {
    values
        .chunks_exact(3)
        .enumerate()
        .filter(|(i, _)| candidates & (1 << i) != 0)
        .min_by(|(i, a), (j, b)| (mean(a) - target).abs().total_cmp(&(mean(b) - target).abs()).then(i.cmp(j)))
        .unwrap()
        .0
}

fn candidates(predictions: &[Interval; CHOICES], target: f32) -> u64 {
    let losses = predictions.map(|bound| bound.loss(target));
    let (best_index, best) =
        losses.iter().enumerate().min_by(|(i, a), (j, b)| a.hi.total_cmp(&b.hi).then(i.cmp(j))).unwrap();
    losses.iter().enumerate().fold(0, |mask, (i, loss)| {
        if loss.lo < best.hi || (loss.lo == best.hi && i <= best_index) { mask | (1 << i) } else { mask }
    })
}

fn main() {
    if std::env::args().any(|arg| arg == "--referee") {
        live_shave::referee();
        return;
    }
    if std::env::args().any(|arg| arg == "--live-shave") {
        live_shave::benchmark();
        return;
    }
    if std::env::args().any(|arg| arg == "--lanes") {
        audit_lanes();
        return;
    }
    let all = (1 << CHOICES) - 1;
    let start = Instant::now();
    let plan = Plan::compile(&PROBES, HORIZON, CHOICES, STENCIL, 600_000, control).unwrap();
    let selective = plan.prepare_selection().unwrap();
    eprintln!("setup_ms={:.6},full_updates={}", start.elapsed().as_secs_f64() * 1e3, plan.update_count());
    let mut scratch = vec![[0.0; 7]; plan.scratch_len()];
    let mut reference = [[0.0; 7]; 51];
    let mut selected = reference;
    let mut interval_scratch = vec![[Interval::ZERO; 7]; plan.scratch_len()];
    let mut envelope = [[Interval::ZERO; 7]; 51];
    println!("class,goal,seed,target,choice,survivors,updates,total_updates,exact_us,certified_us");
    for (class, radiance, heat) in [("cold", 0.00005, 0.00005), ("moderate", 0.0002, 0.001), ("wide", 0.004, 0.04)] {
        let mut caps = [radiance; 7];
        caps[6] = heat;
        let start = Instant::now();
        plan.evaluate(&mut interval_scratch, &mut envelope, |_| caps.map(|hi| Interval { lo: 0.0, hi }), enclose)
            .unwrap();
        let predictions: [Interval; CHOICES] = std::array::from_fn(|i| bounds(&envelope[i * 3..i * 3 + 3]));
        eprintln!("{class},enclosure_ms={:.6}", start.elapsed().as_secs_f64() * 1e3);
        for k in 0..2112_u32 {
            let seed = 17591 + k * 71;
            let init = |c| snapshot(c, seed, caps);
            plan.evaluate(&mut scratch, &mut reference, init, transport).unwrap();
            for (forecast, actual) in envelope.iter().flatten().zip(reference.iter().flatten()) {
                assert!(forecast.lo <= *actual && *actual <= forecast.hi);
            }
            let group = if k % 2 == 0 { "sweep" } else { "near_tie" };
            let target = if group == "sweep" {
                let variation = ((seed.wrapping_mul(24667) >> 6) & 65535) as f32 / 65535.0;
                variation * (0.015 + heat)
            } else {
                let mut scores: [f32; CHOICES] = std::array::from_fn(|i| mean(&reference[i * 3..i * 3 + 3]));
                scores.sort_by(f32::total_cmp);
                let i = (k / 2) as usize % (CHOICES - 1);
                (scores[i] + scores[i + 1]) * 0.5
            };
            let run_full = |scratch: &mut [State], out: &mut [State]| {
                plan.evaluate(scratch, out, init, transport).unwrap();
                winner(out, target, all)
            };
            let run_certified = |scratch: &mut [State], out: &mut [State]| {
                let keep = candidates(black_box(&predictions), black_box(target));
                if keep.count_ones() == 1 {
                    (keep.trailing_zeros() as usize, keep, 0)
                } else {
                    let updates = selective.evaluate(keep, scratch, out, init, transport).unwrap();
                    (winner(out, target, keep), keep, updates)
                }
            };
            // Alternate which method sees a recently used snapshot.
            let (expected, full_ns, (choice, keep, updates), certified_ns);
            if k % 4 < 2 {
                let start = Instant::now();
                expected = black_box(run_full(&mut scratch, &mut reference));
                full_ns = start.elapsed();
                let start = Instant::now();
                (choice, keep, updates) = black_box(run_certified(&mut scratch, &mut selected));
                certified_ns = start.elapsed();
            } else {
                let start = Instant::now();
                (choice, keep, updates) = black_box(run_certified(&mut scratch, &mut selected));
                certified_ns = start.elapsed();
                let start = Instant::now();
                expected = black_box(run_full(&mut scratch, &mut reference));
                full_ns = start.elapsed();
            }
            assert_eq!(expected, choice, "class={class} seed={seed} target={target}");
            if updates > 0 {
                for (i, (a, b)) in selected.iter().zip(reference).enumerate() {
                    if keep & (1 << (i / 3)) != 0 {
                        assert_eq!(a.map(f32::to_bits), b.map(f32::to_bits));
                    }
                }
            }
            if k >= 64 {
                println!(
                    "{class},{group},{seed},{target},{choice},{},{updates},{},{:.6},{:.6}",
                    keep.count_ones(),
                    plan.update_count(),
                    full_ns.as_secs_f64() * 1e6,
                    certified_ns.as_secs_f64() * 1e6
                );
            }
        }
    }
}

// An independent, lane-batched local control. One compact spatial stencil,
// no across-action sharing, same f32 arithmetic per scenario.
const PADDED_LANES: usize = 20;
type Lanes = [[f32; PADDED_LANES]; 7];

fn transport_lanes(output: &mut Lanes, input: [&Lanes; 7], source: &[f32; PADDED_LANES]) {
    let alpha: [f32; PADDED_LANES] = input[0][6].map(alpha);
    output[6] = input[0][6];
    for (direction, incoming) in input[1..].iter().enumerate() {
        for lane in 0..PADDED_LANES {
            let amount = incoming[direction][lane] + if direction == 1 { source[lane] } else { 0.0 };
            let absorbed = amount * alpha[lane];
            output[direction][lane] = amount - absorbed;
            output[6][lane] += absorbed;
        }
    }
}

struct LaneStep {
    inputs: [usize; 7],
    source: [f32; PADDED_LANES],
}

fn audit_lanes() {
    let start = Instant::now();
    let shared = Plan::compile(&PROBES, HORIZON, CHOICES, STENCIL, 600_000, control).unwrap();
    eprintln!("shared_ms={:.6}", start.elapsed().as_secs_f64() * 1e3);
    let start = Instant::now();
    use std::collections::{BTreeSet, HashMap};
    let mut layers = vec![PROBES.into_iter().collect::<BTreeSet<_>>()];
    let neighbors = |[x, y, z]: Cell| STENCIL.map(|[a, b, c]| [x + a, y + b, z + c]);
    for _ in 0..HORIZON {
        let before = layers.last().unwrap().iter().copied().flat_map(neighbors).collect();
        layers.push(before);
    }
    let initial_cells: Vec<_> = layers.pop().unwrap().into_iter().collect();
    let mut index: HashMap<_, _> = initial_cells.iter().copied().enumerate().map(|(i, c)| (c, i)).collect();
    let steps: Vec<Vec<LaneStep>> = layers
        .into_iter()
        .rev()
        .enumerate()
        .map(|(tick, layer)| {
            let program = layer
                .iter()
                .copied()
                .map(|c| LaneStep {
                    inputs: neighbors(c).map(|n| index[&n]),
                    source: std::array::from_fn(|i| emission(control(i, tick as u32, c), 1)),
                })
                .collect();
            index = layer.into_iter().enumerate().map(|(i, c)| (c, i)).collect();
            program
        })
        .collect();
    let output_indices = PROBES.map(|p| index[&p]);
    let counts: Vec<_> = steps.iter().map(Vec::len).collect();
    eprintln!(
        "lanes_ms={:.6},site_counts={counts:?},shared_counts={:?}",
        start.elapsed().as_secs_f64() * 1e3,
        shared.updates_by_tick()
    );
    let mut scratch = vec![[0.0; 7]; shared.scratch_len()];
    let mut lane_current = vec![[[0.0; PADDED_LANES]; 7]; initial_cells.len()];
    let mut lane_next = vec![[[0.0; PADDED_LANES]; 7]; counts[0]];
    let mut reference = [[0.0; 7]; 51];
    let mut scores = reference;
    let mut caps = [0.0002; 7];
    caps[6] = 0.001;
    let all = (1 << CHOICES) - 1;
    println!("seed,shared_us,lanes_us");
    for k in 0..1056_u32 {
        let seed = 95171 + k * 53;
        let init = |c| snapshot(c, seed, caps);
        let target = 0.003;
        let mut run_shared = || {
            shared.evaluate(&mut scratch, &mut reference, init, transport).unwrap();
            black_box(winner(&reference, target, all));
        };
        let mut run_lanes = || {
            for (out, &c) in lane_current.iter_mut().zip(&initial_cells) {
                *out = init(c).map(|v| [v; PADDED_LANES]);
            }
            for tick in &steps {
                for (out, step) in lane_next.iter_mut().zip(tick) {
                    transport_lanes(out, step.inputs.map(|i| &lane_current[i]), &step.source);
                }
                std::mem::swap(&mut lane_current, &mut lane_next);
            }
            for (branch, cells) in scores.chunks_exact_mut(3).enumerate() {
                for (out, i) in cells.iter_mut().zip(output_indices) {
                    *out = lane_current[i].map(|bin| bin[branch]);
                }
            }
            black_box(winner(&scores, target, all));
        };
        let (s, l);
        if k % 2 == 0 {
            let start = Instant::now();
            run_shared();
            s = start.elapsed();
            let start = Instant::now();
            run_lanes();
            l = start.elapsed();
        } else {
            let start = Instant::now();
            run_lanes();
            l = start.elapsed();
            let start = Instant::now();
            run_shared();
            s = start.elapsed();
        }
        for (a, b) in reference.iter().zip(scores) {
            assert_eq!(a.map(f32::to_bits), b.map(f32::to_bits));
        }
        if k >= 32 {
            println!("{seed},{:.6},{:.6}", s.as_secs_f64() * 1e6, l.as_secs_f64() * 1e6);
        }
    }
}
