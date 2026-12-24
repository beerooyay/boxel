use prism_query::{Cell, Plan};
use std::{hint::black_box, time::Instant};

const STENCIL: [Cell; 7] = [[0, 0, 0], [-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1]];
const HORIZON: u32 = 16;
const CHOICES: usize = 17;
const SIDE: i32 = 40;
type State = [f32; 7];

fn initial(cell: Cell, seed: u32, radiation: bool) -> State {
    let mut bits = seed.wrapping_add(123);
    for c in cell {
        bits = (bits ^ c as u32).wrapping_mul(0x7feb352d);
        bits ^= bits >> 15;
    }
    let level = (bits & 1023) as f32 / 1024.0;
    if radiation { [0.00005 * level; 7] } else { [0.001 * level, 0.001 * level, 0.0, 0.0, 0.0, 0.0, 0.0] }
}

fn wave(_: Cell, _: u32, token: u32, cells: [State; 7]) -> State {
    let center = cells[0][0];
    let laplacian = cells[1..].iter().fold(0.0, |sum, c| sum + (c[0] - center));
    [2.0 * center - cells[0][1] + 0.12 * laplacian + 0.01 * token as f32, center, 0.0, 0.0, 0.0, 0.0, 0.0]
}

fn transport(_: Cell, _: u32, token: u32, cells: [State; 7]) -> State {
    let heat = cells[0][6];
    let mut result = [0.0; 7];
    result[6] = heat;
    for direction in 0..6 {
        let arriving = cells[direction + 1][direction] + if direction == 1 { 0.025 * token as f32 } else { 0.0 };
        let absorbed = arriving * (0.03 + 0.1 * heat).min(0.9);
        result[direction] = arriving - absorbed;
        result[6] += absorbed;
    }
    result
}

fn index([x, y, z]: Cell) -> usize {
    ((z * SIDE + y) * SIDE + x) as usize
}

fn control(scenario: usize, tick: u32, cell: Cell, center: Cell) -> u32 {
    let second_site = [center[0], center[1] + 2, center[2]];
    u32::from((cell == center && (tick as usize) < scenario) || (cell == second_site && tick >= 6 && scenario % 3 == 1))
}

fn observe(state: State, radiation: bool) -> f32 {
    if radiation { state[6] } else { state[0] }
}

fn decision(output: &[State], radiation: bool) -> usize {
    output
        .chunks_exact(3)
        .enumerate()
        .min_by(|(_, a), (_, b)| {
            let cost = |states: &[State]| {
                (states.iter().map(|state| observe(*state, radiation)).sum::<f32>() / 3.0 - 0.01).abs()
            };
            cost(a).total_cmp(&cost(b))
        })
        .unwrap()
        .0
}

fn dense(seed: u32, probes: [Cell; 3], radiation: bool) -> Vec<State> {
    let mut initial_grid = vec![[0.0; 7]; SIDE.pow(3) as usize];
    for z in 0..SIDE {
        for y in 0..SIDE {
            for x in 0..SIDE {
                let c = [x, y, z];
                initial_grid[index(c)] = initial(c, seed, radiation);
            }
        }
    }
    let mut output = Vec::new();
    let update = if radiation { transport } else { wave };
    for branch in 0..CHOICES {
        let mut current = initial_grid.clone();
        let mut next = current.clone();
        for tick in 0..HORIZON {
            for z in 1..SIDE - 1 {
                for y in 1..SIDE - 1 {
                    for x in 1..SIDE - 1 {
                        let c = [x, y, z];
                        let inputs = STENCIL.map(|[a, b, d]| current[index([x + a, y + b, z + d])]);
                        next[index(c)] = update(c, tick, control(branch, tick, c, probes[0]), inputs);
                    }
                }
            }
            std::mem::swap(&mut current, &mut next);
        }
        output.extend(probes.into_iter().map(|c| current[index(c)]));
    }
    output
}

fn evaluate(plan: &Plan<7>, scratch: &mut [State], output: &mut [State], seed: u32, radiation: bool) {
    if radiation {
        plan.evaluate(scratch, output, |c| initial(c, seed, true), transport).unwrap();
    } else {
        plan.evaluate(scratch, output, |c| initial(c, seed, false), wave).unwrap();
    }
}

fn main() {
    eprintln!(
        "rule,side,initial,merged_updates,independent_updates,scratch_bytes,compile_ms,median_us,p95_us,max_us,independent_p95_us,under_1ms,dense_checks,dense_median_ms"
    );
    for radiation in [false, true] {
        for side in [40, 256, 2048, 8192] {
            let center = [side / 2; 3];
            let [x, y, z] = center;
            let probes = [center, [x + 1, y, z], [x, y, z + 1]];
            let before = Instant::now();
            let plan = Plan::compile(&probes, HORIZON, CHOICES, STENCIL, 600_000, |branch, tick, c| {
                control(branch, tick, c, center)
            })
            .unwrap();
            let compile = before.elapsed().as_secs_f64() * 1000.0;
            let separate: Vec<_> = (0..CHOICES)
                .map(|branch| {
                    Plan::compile(&probes, HORIZON, 1, STENCIL, 600_000, |_, tick, c| control(branch, tick, c, center))
                        .unwrap()
                })
                .collect();
            let mut scratch = vec![[0.0; 7]; plan.scratch_len()];
            let mut separate_scratch = vec![[0.0; 7]; separate[0].scratch_len()];
            let mut output = [[0.0; 7]; 51];
            let mut independent = output;
            let mut times = Vec::new();
            let mut control_times = Vec::new();
            let mut dense_times = Vec::new();
            for seed in 0..528 {
                let start = Instant::now();
                evaluate(&plan, &mut scratch, &mut output, seed, radiation);
                black_box(decision(&output, radiation));
                let fast = start.elapsed().as_secs_f64() * 1e6;
                let start = Instant::now();
                for (i, p) in separate.iter().enumerate() {
                    evaluate(p, &mut separate_scratch, &mut independent[i * 3..i * 3 + 3], seed, radiation);
                }
                black_box(decision(&independent, radiation));
                let slow = start.elapsed().as_secs_f64() * 1e6;
                for (a, b) in output.iter().zip(independent) {
                    assert!(a.iter().all(|v| v.is_finite()));
                    assert_eq!(a.map(f32::to_bits), b.map(f32::to_bits));
                }
                if seed >= 16 {
                    times.push(fast);
                    control_times.push(slow);
                    println!("{},{side},{seed},{fast:.6},{slow:.6}", if radiation { "transport" } else { "wave" });
                }
                if side == 40 && seed < 4 {
                    let start = Instant::now();
                    let reference = dense(seed, probes, radiation);
                    dense_times.push(start.elapsed().as_secs_f64() * 1000.0);
                    for (a, b) in output.iter().zip(reference) {
                        assert_eq!(a.map(f32::to_bits), b.map(f32::to_bits));
                    }
                }
            }
            times.sort_by(f64::total_cmp);
            control_times.sort_by(f64::total_cmp);
            dense_times.sort_by(f64::total_cmp);
            let p95 = (times.len() * 95).div_ceil(100) - 1;
            eprintln!(
                "{},{side},{},{},{},{},{compile:.3},{:.3},{:.3},{:.3},{:.3},{},{},{}",
                if radiation { "transport" } else { "wave" },
                plan.required_initial_cells().len(),
                plan.update_count(),
                plan.independent_update_count(),
                scratch.len() * std::mem::size_of::<State>(),
                times[times.len() / 2],
                times[p95],
                times.last().unwrap(),
                control_times[p95],
                times.iter().filter(|&&us| us < 1000.0).count(),
                dense_times.len(),
                dense_times.get(dense_times.len() / 2).map_or(String::new(), |ms| format!("{ms:.3}"))
            );
        }
    }
}
