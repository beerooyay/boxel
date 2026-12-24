# Prism · 17 smoke forecasts from one observation

**RB Labs · 23 December 2026 · local research experiment**

A controller sees a plume at frame 16. It can turn one source off now, wait up to 15 ticks, or keep it running. How much will those 17 choices change visibility at frame 32?

On 20 new Mantaflow scenes, the new model reduced mean error across the whole 16-frame forecast from **21.78% to 8.48%**. A single-threaded M4 Max CPU returned the 17 final visibility scores in **0.191 ms median and 0.252 ms p95** from a compressed observation. Asking the same network for all 17 complete final volumes took **7.123 ms median**. The 16-frame simulation comparison was scored offline.

[Protocol](protocol.md) · [Frozen model](selected/model.f32) · [Selection](selected/development.csv) · [Holdout report](heldout/report.txt) · [Timing and controls](selected/audit.txt) · [Reproduction](#reproduction)

![The same two held-out smoke projections from Mantaflow and both predictors, with per-scene density errors](result.png)

The [figure](figure.py) uses the first scene of each type and delay 7 as specified before scoring. Each image integrates density through the volume along y. Separate plumes can overlap in projection. Accuracy includes every voxel.

## What changed

The [earlier predictor](../branches/README.md) advanced a learned rule one step at a time. A mistake in the first step became input to the second. The new operator learns how an observed plume changes over the next 16 frames together. It can answer a question about frame 32 directly. Most of the computation is identical across all 17 switch times.

- **Observations.** A frame-one source template, observed density at frames 15 and 16, and a single/four-source flag. For four emitters, the source in x < 16 and y < 16 is controlled. The other three stay on. No future solver state enters inference.
- **[Features](direct/features.h).** At each requested cell, orient a 3 × 3 × 9 window relative to the source. Read 81 densities, their scaled changes and the matching source values. Add 13 geometry, mass, motion and support features. The full grid is scanned for plume summaries, grouped by quadrant in the four-source case. Empty current windows receive zero by model definition. Any real smoke arriving there counts as error.
- **[Learned operator](direct/train.py).** A shared 256 → 128 → 128 → 128 → 64 network produces local features. A learned linear map of normalized delay, its square and three hinges shifts those features before a rectifier and 16 output heads. For steps before shutdown all branches reuse the keep-on prediction exactly. Clip outputs, apply the active emitter floor on supported cells and round to 16-bit density. There are 75,536 trainable scalars. Export stores 17 precomputed embeddings in place of the 5 × 64 map, yielding 76,304 floats or 305,216 bytes.
- **[Training](direct/cross/args.json).** The objective charges density error on paired trajectories and error in the difference caused by shutdown. The first two variants became unstable. Adding a penalty before clipping kept the model learning when outputs fell outside the valid range. The selected variant also used an extra schedule per training scene.
- **[Execution](direct/runtime/README.md).** Restore the Prism snapshot, gather the requested sites, run the shared network once per active site with Accelerate and evaluate the last output head across delays with NEON. No earlier forecast volumes are needed for a final visibility question. The cost includes the global scan, so larger grids will cost more.

This is a specialized surrogate for 32³ smoke, known source layouts and one shutdown in a fixed horizon. It cannot take arbitrary action sequences or advance a general game world. The changes include more data, a larger network, different features, supervision and runtime. This experiment does not isolate a single cause of the accuracy gain.

## A locked test on new scenes

The [610 new bakes](bakes/README.md) comprise 80 training scenes × 3 schedules, 10 development scenes × 3 and 20 test scenes × 17. Each split is balanced by source count. All 110 scenes have distinct observed prefixes. Within each scene the simulator runs agree through the last common input. Test group D consists of 130–139 and 230–239. There are **20 independent scenes**, with 340 correlated action outcomes.

The [selection script](direct/selection.py) compared five development checkpoints on the keep, cut and wait-seven runs. The criterion was mean rollout error plus 0.25 times final effect error. The [winning model and executable digests](selected/selection.json) match the [holdout lock](heldout/lock.json). Only this candidate and the original net-43 were scored on D. D is now a used test set. Future model selection needs another holdout.

| D metric | net-43 | Prism direct | 95% scene bootstrap interval for direct |
|---|---:|---:|---:|
| One source, all 16 frames | 22.81% | 8.72% | 8.20–9.32% |
| Four sources, all 16 frames | 20.75% | 8.23% | 7.88–8.61% |
| Both groups, all 16 frames | 21.78% | 8.48% | 8.16–8.83% |
| Final frame alone | 38.77% | 12.80% | 11.94–13.76% |
| Final change caused by shutdown | 40.47% | 22.28% | 21.59–22.93% |

Rollout error sums absolute density differences over all voxels and frames, divides by summed true density for that schedule, then averages schedules and scenes equally. Effect error compares each predicted change from keep-on to its simulated counterpart with total absolute simulated change as denominator within each scene. Lower is better. See [definitions and resampling](eval/README.md). Every scene improved in all three metrics. One scene still had mean rollout error above 10% (135 at 10.73%).

**Post hoc check.** Do the easy frames before the change dilute the result? [Exclude them](eval/after.py) and omit the unchanged schedule. Across the remaining 320 trajectories, post-switch density error went from 30.55% to 9.80% for one source and from 26.73% to 9.18% for four. Error in the change itself over the remaining frames went from 41.61% to 24.46% pooled. Both measures improved on all 20 scenes. [Results](heldout/after.txt) · [Per action](heldout/after.csv)

### Did the controller make better choices?

Each scene had four target drops in opacity (0.05, 0.10, 0.20, 0.30). Pick the delay with the closest predicted drop, breaking ties in favor of waiting longer. Measure the absolute miss using the independent simulator. Ten targets outside the achievable range stayed in the test.

| Method | Mean miss on D | Matches the simulator's preferred delay out of 80 |
|---|---:|---:|
| Original net-43 | 0.03996 | [34](heldout/reference/decisions.csv) |
| A-derived schedule by source count and target | 0.03022 | 40 |
| New model, raw | 0.01921 | 52 |
| History-only ridge regression | 0.01890 | 58 |
| History plus model estimate, ridge regression | 0.01782 | 58 |
| Best available simulated choice | 0.01237 | 80 |

The raw model reduced mean miss by 36.4% against the fixed schedule. The paired gain was 0.01101 with a 95% interval of 0.00268–0.02000, winning 10 scenes, tying 5 and losing 5. Within each source count alone the interval includes zero. Against history-only regression the gain was −0.00031 [−0.00370, 0.00297]. The hybrid's advantage over regression was also uncertain. The [regressions](controls.py) use A labels, source statistics and measured opacities at frames 1, 12, 15 and 16. They have an additional past observation and specialize to the target view. For this fixed query a cheap regression remains competitive. [Comparisons](selected/D1/controls.txt) · [Every decision](selected/D1/decisions.csv)

## What fits in a millisecond?

Each query returns 17 mean opacity values from a fixed set of 27 rays with 13 density samples per ray. Thus the predictor returns 5,967 requested densities internally. The control predicts all 557,056 final densities, gathers the same 5,967 and computes the same scores. Both paths use the same support rule and action sharing.

| M4 Max CPU, D | Calls | Median | p95 | Slowest | Under 1 ms |
|---|---:|---:|---:|---:|---:|
| [View run 1](selected/D1/audit.txt) | 400 | 0.200 ms | 0.270 ms | 0.310 ms | 400 |
| [View run 2](selected/D2/audit.txt) | 400 | 0.183 ms | 0.222 ms | 0.284 ms | 400 |
| View, pooled | 800 | 0.191 ms | 0.252 ms | 0.310 ms | 800 |
| All final densities, pooled | 800 | 7.123 ms | 9.295 ms | 10.890 ms | 0 |

Twenty trials per scene per run after two warmups per method. Order alternates. All measured trials count. Inputs, model and scratch space were resident. The timer starts at compressed checkpoint restoration and ends with the 17 scores. It excludes checkpoint creation, probe placement, I/O, validation, training, rendering and choosing a target-specific winner. [Raw run 1](selected/D1/trials.csv) · [Raw run 2](selected/D2/trials.csv). Pooled percentiles use linear interpolation. The median of within-scene ratios of medians was 32.63× and 33.09× in the two runs, relative to predicting the full final grid with this same model. This measures the value of sparse output requests. It is not a game frame rate or a speedup over Mantaflow.

All 119,340 D sample values matched the all-frame path for each run. All 340 opacities agreed with the separate evaluator. On B an independent [PyTorch calculation](direct/runtime/parity.py) with matching arithmetic also matched all [178,257,920 quantized outputs](selected/parity.txt) across 17 branches and 16 steps. This is execution agreement. The simulator comparison measures prediction accuracy separately.

The old [Metal test](metal/README.md) encountered strong GPU contention. No CPU versus GPU speed ratio is justified. The selected model runs on CPU with single-thread Accelerate and NEON. No mobile or integrated Tarn timing was measured.

## What the Shave bought here

The [earlier rain test](../margins/README.md) enclosed omitted history under monotone updates. A neural prediction does not inherit that guarantee. Here the bounds apply **after forecasting** to a decision based on quantized samples.

[Read only the high bits](policy.py) and allow every unread suffix to range from all zeros to all ones. Opacity increases with each chord sum. Bound each candidate's smallest and largest possible target miss, keeping the keep-on action's own drop exactly zero. If only one contender remains, it wins for every suffix. Otherwise read the exact low bits of the remaining contenders and the common reference and apply the original tie rule.

On D, 10 high bits settled 69 of 80 choices immediately. With 8 high bits only 19 settled immediately, but total logical bits read fell to 57.5% after selective refinement. All six tested precisions recovered all 80 full-precision model decisions on both [D](selected/D1/precision.txt) and [B](selected/B1/precision.txt). These are logical reads on already computed values. No time or physical memory saving from bit refinement is credited to the benchmark.

## Earlier benchmarks and boundaries

| Predictor | A single | A four | B target miss | C nine-view target miss |
|---|---:|---:|---:|---:|
| [Original](eval/baseline.txt) | 21.43% | 18.75% | 0.03967 | 0.06029 |
| [Paired recurrent fine-tune](paired/summary.txt) | 17.87% | 15.10% | 0.03920 | 0.05160 |
| [Direct](selected/summary.txt) | 8.64% | 7.73% | 0.01839 | 0.03616 |

A, B and C are retrospective. The direct model beat history-only regression on C by 0.00461 [0.00144, 0.00935]. C suggests that forecasting a field can help when the question moves. The strongest test would freeze a cheap alternative trained on the same scenes, with exactly the same inputs and a matched latency budget. Then change the observers, interventions, source layouts, grid size and simulator on fresh data. Replication on another machine and physical system would be needed before claiming broad utility.

## Reproduction

Run from this directory. The measured machine used an Apple M4 Max, macOS 26.5.2, Apple Clang 21, Rust 1.99.1 and Python 3.11 with NumPy 2.2.6, pandas 2.3.0, PyTorch 2.7.1 and Matplotlib 3.10.3. Use the [new bake instructions](bakes/README.md) with output folders `/tmp/prism-fresh`, `/tmp/prism-more` and `/tmp/prism-group-d`. The [previous bakes](../branches/README.md#reproduce) supply A, B and C. The D comparison with the frozen model only needs the D simulation files and the archived A lookup data. Bakes are excluded from Git.

```sh
# Summarize existing traces without running the predictor.
python3.11 -B audit.py
# Rebuild and replay with a new output path.
set -eu
out=$(mktemp -d)
sh direct/runtime/build.sh "$out"
bin="$out/run"
w=selected/model.f32
hash=5ba7b684ba02085809840b222aa019b42701416fc6bac1dbf9db8c701494a4bb
python3.11 -B eval/holdout.py "$w" "$out/D" --native "$bin" --sha256 "$hash"
python3.11 -B eval/after.py "$bin" "$out/after.csv"
python3.11 -B figure.py "$bin" "$w" "$out/D" "$out/result.png"
python3.11 -B eval/score.py "$w" "$out/ABC" --native "$bin"
python3.11 -B eval/report.py "$out/ABC"
for rep in 1 2; do
  for group in B D; do
    root=/tmp/prism-decision-test
    scores="$out/ABC"
    if [ "$group" = D ]; then
      root=/tmp/prism-group-d
      scores="$out/D/candidate"
    fi
    dest="$out/$group$rep"
    mkdir "$dest"
    "$bin" --bench "$w" "$root" "$group" 20 "$dest/predictions.csv" "$dest/samples.u16" > "$dest/trials.csv"
    python3.11 -B direct/runtime/audit.py "$dest/trials.csv" "$dest/predictions.csv" "$dest/samples.u16" --reference "$scores/sightlines.csv" --group "$group"
    python3.11 -B policy.py "$dest/samples.u16" "$dest/predictions.csv" "$dest/policy.csv"
    python3.11 -B controls.py "$out/ABC/a-sightlines.csv" "$scores/sightlines.csv" "$root" "$dest/decisions.csv"
  done
done
```

The [runtime instructions](direct/runtime/README.md) cover arithmetic parity. To regenerate the selected training run or recheck the candidate choice using the archived checkpoints, use the following commands with the same `out` and `bin`. The training feature extractor used compiler defaults. The native parity run uses contraction disabled. Changes to libraries and floating-point contraction may change the last bits of a retrained model.

```sh
clang++ -O3 -Wall -std=c++17 -dynamiclib direct/export.cpp -o /tmp/prism-features.dylib
python3.11 -B direct/train.py "$out/cross" --seed 405 --raw .2 --lr .0015 --l1 .05 --steps 15000 --threads 1 --extras /tmp/prism-more
python3.11 -B direct/selection.py "$bin" "$out/selection"
cmp "$out/selection/model.f32" selected/model.f32
```
