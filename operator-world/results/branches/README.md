# How much of a learned future has to change?

**Prism · RB Labs · experimental record · 23 December 2026**

A smoke source switches off. What can change because of that decision? Which cells could ever affect the observer? The intersection is the part of the predicted world we need to revisit. After each step, a change can disappear when two predictions round to the same stored state. Both the old and new states matter because this model has memory.

**On one M4 Max CPU thread, Prism evaluated 17 shutoff choices for 27 sightlines in 17.0 ms in the four-source test.** A sparse rerun sharing every identical prefix took 108.0 ms. The median paired speedup was 6.29×. The toughest control already used the viewing region and a forward cone. Comparing against that control isolates a smaller 1.12× gain. Every requested density sample matched the same network rerun. Predicting the simulator and picking the right action were much harder.

[Watch the comparison](branches.mp4) · [Raw timing](sight-times.csv) · [Decision outcomes](decisions.csv) · [Lean proof](../../proof/BranchReplay.lean) · [Reproduce](#reproduce)

![One source turns off. The same camera sees the unedited simulator, the edited simulator and the learned forecast.](branches.png)

The illustration shows scene 200, the first four-source case. It had the highest mean rollout error in its group. Gold marks a spatial region. The renderer integrates the measured or predicted densities using the same lighting and camera. [The movie](film.py) interpolates between simulation steps for slow playback. No displayed frames enter the accuracy or timing tests.

## The thread from Iota

The question behind the [history and audio replay](../rivals/LINEAGE.md) was what information a computation actually has to read. In Iota the Shave kept a prefix of a number. Liquid decided how to encode the lanes. The archived Breather decided when to demote a layer and when to bring detail back. The surviving `lofi.miller` recovered **7,378,107 stereo frames** exactly. Tiled Zstd alone used 28.29 MB, Miller used 20.79 MB and a simpler differences-and-byte-lanes layout with Zstd used 20.34 MB on that recording.

Corey Bourgeois's *Light Prism Voxel* proposed giving matter a local response that can change as light deposits energy. Rouyea and Bourgeois's certified locality work asked how a skipped disturbance could affect a later computation. In [Prism's original operator](../../src/operator.rs), the Shave became a decision about stored spatial state, with inherited error. The [first 165× result](../rivals/LINEAGE.md) decomposes into about 115× from sparse execution and 1.43× more from an adaptive policy on one 128³ case. Adaptive packed storage actually took longer than exact sparse execution there.

Here the unit of interest is **a changed action and the specific future observation that depends on it**. An offscreen event still matters if it can affect the answer. Equal stored values let branches rejoin exactly. Original precision cannot be reconstructed from a lossy recurrent history. Forecasts at different precisions therefore have separate references.

Entropy describes uncertainty under a distribution. For equally likely compatible states it equals log₂ of their count. Marginal entropy of stored digits, numerical significance, and the influence of those digits on a decision are different quantities. We measured all three separately. The archive supports the technical lineage. The annotated Boxel copy does not establish who wrote the review comments or a reviewer endorsement of novelty.

## Where each representation wins

These comparisons use the earlier **four-channel 8³ brick** corpus, separate from the learned smoke tests below.

| Question | Observed result | Cost or limitation |
|---|---|---|
| How much memory buys direct addressing? | [NanoVDB 14.0](../rivals/nano.md) with one ValueOnIndex tree and exact u16×4 sidecar used 6.50 MB versus Prism's 3.15 MB on 25 tiled synthetic windows. | NanoVDB read occupied voxels in 22.90 ns versus 37.74 ns for Prism. A flat 5.98 MB mask took 7.51 ns. Uniform reads nearly tied Prism and NanoVDB. A bounded atlas has less addressing flexibility. |
| How fast can a thread recover complete resident bricks? | [Reversible ZFP 1.0.1 and Zstd 1.5.7](../rivals/zfp.md) both decoded slower in all 54 snapshots. Group median paired advantages for Prism were 6.04–6.36× vs zero-preserving ZFP and 2.67–3.28× vs split-byte Zstd level 1. | The smaller ZFP adapter beat Prism's size in 34/54 cases. The timing includes format conversion. These are serial CPU codec tests. |
| What should go on disk? | Miller-inspired per-channel differences, zigzag and byte lanes before Zstd 1 beat the previous best of planar and interleaved Zstd 1 on 54/54. Median savings were 10.41% original, 17.82% Mantaflow, 15.74% transfer. | Byte separation alone also won 54/54. Zstd can exploit structure across a larger block at the cost of full decode on a miss. |

The working design is a compact checkpoint, a decoded region for repeated access and transformed Zstd for archival use. A unified end-to-end memory hierarchy still needs measurement. The previous [Metal rendering experiments](../spatial-precision/README.md) have a separate workload and denominator.

## A learned local world model

Blender 5.1 Mantaflow provided 32³ volumes over 32 frames. Each bake changed source position, size, density and temperature by a deterministic scene seed, with matched seeds across sibling actions. We stored rounded u16 density. [Training](learn.py) used 20 single-emitter histories with repeated switching and two separate validation scenes with two schedules each. Given frames 15 and 16, predict 17 through 32 without reading any later truth. The frame-one inflow template is a known action input. In four-source scenes only the low-x, low-y emitter changes. The three others remain on. Four simultaneous sources were absent from training.

The local neural rule has 1,312 scalar weights. With current density x, previous density y and inflow u, its update in normalized units is

    residual = Conv1×1×1(ReLU(Conv3×3×3([x, 6(x−y), u])))
    next     = quantize(max(u, clamp(x + 0.65(x−y) + residual, 0, 1)))

There are 16 hidden channels and no biases. The fitted 81-weight control uses a single 3³ convolution with the same input, skip and floor. Each got 1,000 optimizer steps with seeds 41, 42 and 43 and a 2/5/10/16-step curriculum. Lowest validation trajectory error selected network 43 at step 950 and linear 43 at step 400. The budget-matched linear run followed an earlier 600-step pilot. [Validation records and exported parameters](weights/) are retained. Training used continuous states. Validation quantized each step. [Native evaluation](../../src/learned.rs) uses f32 in count units, rounded to u16. In the [export audit](audit.csv), first-step PyTorch and Rust predictions differed by at most one count, reaching 22 counts in the worst final comparison across models. Bitwise equality is tested within the native implementation.

This is a small learned emulator of one state variable with control input. Velocity, pressure and temperature are hidden. There is no conservation projection in this rule. The earlier [conservative transport proofs](../prism/README.md) have their own assumptions.

## The replay rule

Let D(t) be edited cells that differ from the always-on rollout, U(t) the changed source cells, R the radius-one 3D neighborhood, and Q(t) the ancestors of the final query. Seed both lag masks with zero after the shared prefix.

1. A candidate change at t+1 must read D(t), D(t−1) or U(t). Dilate their union by R, then intersect with Q(t+1). To request the whole forecast, keep all cells in Q.
2. Outside this intersection copy the requested part of the reference. Inside, clear stale reference values when a zero stencil implies zero output. Evaluate remaining active candidates with identical arithmetic.
3. The geometric strategy keeps this entire candidate mask. The tighter strategy compares the actual rounded words to the reference and propagates only disagreements. Keep both lag masks even if the current one empties.
4. To compute Q, start with the requested cells and dilate backward once per time step. The symmetric stencil includes its center so this nested region covers both lags. Partial frames remain private. A different query may require more work.

[Lean 4.35](../../proof/BranchReplay.lean) proves the recurrence preserves the full model's values under a local read contract, including both forward mask policies, arbitrary toggles, the zero-skip premise and the projected query. The proof assumes complete dependencies and the same deterministic rule. It does not verify machine instructions, row indexing, physical correctness or the effect of changing precision. A global normalization layer, pressure solve or untracked random draw would require a different dependency contract.

The [Rust tests](../../src/learned.rs) include boundary cells, toggling back, dense evaluation, empty queries and exact archive restoration. The seed uses Prism's four planes for two frames, the on template and the background. Four consecutive predicted states share one checkpoint in the storage test. Hot state is decoded. Each padded volume and activity mask uses 82,704 bytes before allocator overhead. Retaining an always-on tape plus one temporary branch costs roughly 3 MB at this resolution.

## A. Reconstruct all the futures

![Whole-forecast timing, predicted opacity changes and precision tradeoffs](timing.png)

The [protocol](protocol.md) records when we added each test. These are sequential, exploratory experiments. We count independent scene seeds as sampling units. Each group contains ten single-emitter and ten four-emitter seeds. Each schedule has its own bake with an exact density prefix match through the last shared step.

For IDs 100–109 and 200–209 we tried every remaining shutoff time plus always on. The [timed computation](plans.csv) restores a Prism seed once, builds the common reference, then rolls out the 16 changed suffixes sequentially. All methods share unchanged prefixes and skip zero neighborhoods. Allocation and disposal are timed. File reads, training, archive writing, validation and rendering are separate. Per-scene medians use nine repetitions with rotated order. Speedups are medians of **paired per-scene ratios**, which can differ from ratios of group medians. Brackets give descriptive 95% percentile intervals from 20,000 scene resamples.

| Sources | Sparse rerun | Geometric cone | Recheck each step | Rerun / rechecked | Cone / rechecked |
|---|---:|---:|---:|---:|---:|
| One | 32.18 ms | 24.43 ms | 21.05 ms | 1.50× [1.44, 1.54] | 1.16× [1.14, 1.17] |
| Four | 106.69 ms | 36.88 ms | 26.07 ms | 4.15× [3.90, 4.26] | 1.42× [1.39, 1.44] |

The 16-bit primary rechecked strategy matched the full network in **89,128,960/89,128,960** changed-suffix voxel comparisons (20 × 136 steps × 32³). [All strategies and precision sweeps](native.csv) recorded zero differences against their own full references. The [earlier pilot](pilot-plans.csv) preceded removing unused allocations from the rerun control. The primary predictions stayed identical. After adding query slicing, a further three-repeat run reproduced all 1,780 forecast files byte for byte.

With an existing always-on forecast, one immediate four-source edit over 16 steps cost 10.53 / 4.56 / 2.09 ms respectively. Rechecking still lost to a geometric cone on 20 of 320 individual action timings. In the [break-even test](stress.csv), cutting all four sources reduced the paired advantage over a rerun to 1.24×. Forcing every input cell on gave 524,288 evaluations each and made rechecking slower (34.97 versus 34.43 ms).

### Prediction and physical limits

[Density errors](accuracy.csv) are sums of absolute differences divided by sums of reference density over space and time, averaged over schedules then scenes. Action error compares the predicted change from the model's own always-on final state to the simulator change, summing absolute errors and absolute true changes over schedules before dividing within a scene.

| Model | One source trajectory | Four sources trajectory | One source effect | Four sources effect |
|---|---:|---:|---:|---:|
| Hold last state | 65.79% | 51.96% | 100% | 100% |
| Extrapolate and enforce source | 71.39% | 56.70% | 98.78% | 98.71% |
| Fitted single filter | 32.85% | 28.72% | 62.21% | 61.65% |
| Learned 16-bit | **21.43%** | **18.75%** | **40.24%** | **38.69%** |

The network reduced trajectory error versus the fitted filter on 20/20 scenes. Final-frame error averaged 39.33% and 30.68%. The worst single trajectory reached 36.82%. The four-source denominator includes three unchanged emitters, so the effect columns matter.

[Outside the model's reach](unreachable.csv), the simulator had changed cells in 98/160 single-source and 157/160 four-source edited final frames. These accounted for 0.0804% and 0.3935% of total absolute action effects respectively. Under this model's input contract they are impossible to predict as differences. Most error still occurs inside the reachable region.

### What did the Shave buy?

At nonzero network outputs in the 40 immediate-cut or always-on trajectories, the median marginal entropy of the low four bits was 3.984 of 4 bits. The upper four had 2.893. High entropy in a digit does not imply large optical influence. Dropping four low bits **on every recurrent step** changed the median trajectory by 1.65% relative L1 and the final visibility probe by 0.00337 on a 0–1 scale versus full precision.

| Retained bits | One / four trajectory error vs simulator | One / four stored payload | One / four plan time |
|---|---|---|---|
| 16 | 21.43 / 18.75% | 67,353 / 228,047 B | 21.05 / 26.07 ms |
| 12 | 21.86 / 18.96% | 45,879 / 158,294 B | 17.94 / 21.57 ms |
| 10 | 23.98 / 20.75% | 35,925 / 127,960 B | 16.16 / 19.17 ms |
| 8 | 32.18 / 27.87% | 25,918 / 96,551 B | 14.09 / 16.28 ms |

Payload is the median over scenes of the average of two complete 16-frame endpoint payloads, excluding topology and working memory. The CPU still uses u16. Truncation can erase faint activity, reducing work and changing dynamics. At eight bits the single-source mean absolute final mass error jumped from 6.12% to 36.07%. A guarantee on the controller's choice under lossy history would be a separate result.

## B. Ask the world a question

On **fresh** IDs 110–119 and 210–219 the query is mean opacity along 27 parallel rays centered above the controlled emitter. Each traverses 13 cells and returns 1 − exp(−0.35 × summed density). The optical coefficient is a probe convention. [The native planner](../../examples/sightlines.rs) reads only frames 1–16. It forecasts all 17 choices and compares every requested density with an unsliced rerun. There are 119,340 indexed comparisons for the primary sliced strategy at 16 bits (20 × 17 × 351).

| Forward strategy | Single, full region | Single, backward mask | Four, full region | Four, backward mask |
|---|---:|---:|---:|---:|
| Sparse rerun | 32.33 ms | 19.81 ms | 107.96 ms | 29.70 ms |
| Geometric cone | 23.83 ms | 15.55 ms | 40.38 ms | 18.92 ms |
| Rechecked changes | 20.32 ms | **14.21 ms** | 29.00 ms | **16.99 ms** |

[Sightline timing](sight-times.csv) includes seed decode, mask construction, reference, suffixes, gathering and scoring all opacities. It excludes template centroid setup, disk I/O, choosing a target afterward and rendering. Twelve rotations per scene follow one warmup. The intersection with rechecks was fastest on all 20 scenes. Four-source paired speedups were 6.29× [6.09, 6.83] versus the sparse rerun, 1.77× [1.70, 1.84] versus backward masking alone and 1.115× [1.109, 1.129] versus combined geometric cones. Median rule calls fell from 1,691,765 to 243,325. Single-source paired speedups were 2.14×, 1.33× and 1.08×. These timings are for answering the query only. Displaying or saving every full frame requires the larger computation in A.

### Did a person get a better answer?

Request a reduction of 0.05, 0.10, 0.20 or 0.30 in final opacity relative to leaving the source on. Pick the closest forecast, then score that choice on the independent simulator outcome. Keep all 80 requests, including 15 outside the achievable range. The simple control learned one fixed delay per target and source count from A's measured outcomes. It picked 9, 7, 4 and 0 steps in both groups.

| Controller | Mean absolute miss | Excess over best attainable |
|---|---:|---:|
| Oracle with every true outcome | 0.01363 | 0 |
| Fixed schedule | **0.03604** | 0.02241 |
| Learned model | 0.03967 | 0.02604 |
| Fitted single filter | 0.11070 | 0.09707 |

The model beat the filter on 20/20 scenes and the lookup on 9/20. The mean lookup minus network error was −0.00363 with paired 95% interval [−0.01131, +0.00390]. The lookup is nearly free at runtime and had labeled outcomes for these exact targets. For this narrow job it is the control to beat. [Every predicted opacity](sightlines.csv) and [every choice](decisions.csv) are available.

## C. Move the observer

The near tie in B prompted a final [frozen test](protocol.md#moving-the-observer). In scenes 120–129 and 220–229 we queried nine regions and four targets each. We refit the lookup per view on group A, then tried predicting the entire vector of 17 changes with ridge regression directly from the history. It knows source count, emitter peak and integral, and the observed opacity at frames 1, 12, 15 and 16. Its paired competitor gets one extra feature per action, the corresponding network forecast. Neither fits on group B or C. The 720 requests include 224 outside the achievable range. Overlapping queries count as repeated observations within each of 20 independent scenes.

![Timing of the native query alongside accuracy of the independent controller comparison](comparison.png)

| Strategy | All views | Central view | One source, all views | Four sources, all views |
|---|---:|---:|---:|---:|
| Best attainable | 0.03205 | 0.01876 | 0.02997 | 0.03412 |
| Schedule by view | 0.04956 | 0.04370 | 0.05039 | 0.04873 |
| Uncalibrated world forecast | 0.06029 | 0.04240 | 0.06275 | 0.05782 |
| Direct regression | 0.04077 | 0.02619 | 0.04273 | 0.03881 |
| Regression with forecast | 0.04069 | 0.02650 | 0.04194 | 0.03944 |

The primary comparison was a 0.000077 reduction in mean miss [−0.000396, +0.000560], or 0.19% [−0.97%, +1.39%] relative. It favored augmentation on 11/20 scenes. **There is no clear incremental decision benefit here.** The source-count splits even pull in opposite directions. The direct model would be my choice if this were the only job. This follow-up scores precomputed full trajectories. It makes no additional runtime claims. [Selections and regret](observers.csv) · [Code](observers.py)

## What the result competes with

* [Martel](https://arxiv.org/abs/2612.35454) resolves ambiguity in a single image into persistent explicit geometry and appearance, including 80 m worlds, Gaussians and textured meshes. A comparable generation claim requires generating held-out worlds from the same inputs and evaluating unseen views, geometry, coverage, controllability and cost. Prism here starts from measured state.
* [VoxWM](https://www.alphaxiv.org/abs/2612.37697) already combines persistent voxel memory with learned evolution, edits and revisits. Its larger world and interaction scope make “learned voxels” a poor originality claim. [WorldAtlas](https://www.alphaxiv.org/abs/2612.29238) also separates quality, controllability and long-horizon memory. We should test those axes separately if we add scene generation.
* [Adapton](https://matthewhammer.org/adapton/) developed demand-driven incremental computation. [CBinfer](https://cris.unibo.it/retrieve/handle/11585/624748/e1dcb332-08a7-7715-e053-1705fe0a6cc9/Cavigelli_et_al_2017_ICDSC_postprint.pdf) and [DeltaCNN](https://arxiv.org/abs/2203.03996) exploit changes in convolutional inference. [Incremental simulation](https://pubmed.ncbi.nlm.nih.gov/34366586/) and [SpecSims](https://www.ornl.gov/publication/specsims-scalable-speculative-tree-based-simulation-cloning-framework-finite-memory) address reuse across simulation variants. These are conceptual precedents. No latency ratio here compares their implementations.

The candidate contribution is an executable, proved rule for **which parts of a quantized, two-lag 3D prediction must be revisited for an edited action and a requested observation**, with explicit ablations for support, direction and rejoining. The general ingredients have substantial prior art. We still need a closer literature and implementation comparison before asserting novelty. Visibility on a research feed and endorsements cannot substitute for that comparison.

## What would change our assessment?

These are proposed RB Labs decision gates. They are deliberately stricter than a chart showing a large ratio against dense execution.

| Level | Evidence we would require |
|---|---|
| Good systems result | A checkable invariant, matched output, a competitive simple control, honest wall time including common work, a counterexample and reproducible traces. This pilot reaches that bar in its narrow regime. |
| Great research result | Independently reproduce it on another implementation, device and interacting physical system. Beat the strongest combination of spatial culling and change tracking at matched memory and output quality. Include optimized batched GPU rollouts, a direct controller, cold restore, p95 latency and crossover curves as activity grows. |
| Profound result | Under a fixed time and memory budget, solve new intervention tasks that cheaper predictors miss, on unseen geometries and long rollouts. Demonstrate a reliable bound on the cost of skipped detail that preserves decisions, or honestly abstains and recovers high precision when it cannot certify them. |
| Paradigm shift | Independent teams use the method to achieve capabilities or cost targets they could not reach with current tools. They reproduce the result across workloads and keep using it. |

**The cleanest next test comes from Corey.** Illuminate a photosensitive medium, change the light or move an occluder while it is out of view, and later ask which exposure will uncover a target from a different direction. Compare a frozen optical operator, direct regression, a conventional transport solver, full learned reruns and Prism. Score the bleaching front, energy balance under grid refinement, unseen-view transmittance, decision regret and complete cost. Hold out geometry, viewing directions and intervention families together. Long light paths and scattering can defeat a local stencil. Put those dependencies in the read contract and measure the cost of doing so.

The Shave hypothesis then has a falsifiable form. If a query loss for each candidate has a valid interval [L, U], discard a candidate only when its L exceeds another candidate's U. If the best U lies strictly below every competing L, finer detail cannot change the winner under those bounds. Otherwise refine from an intact checkpoint or abstain. This would extend Iota's decision logic to stored futures. The current 12-bit experiment supplies empirical observations only. Constructing tight multi-step intervals and testing whether they are worth their cost remains open.

## Reproduce

The full record contains **1,044** independently baked histories (20 training, four validation, three groups of 340). There are 60 distinct test scene seeds. [A data hashes](data.csv) · [B hashes](decision-data.csv) · [C hashes](observer-data.csv). Sources are procedural. Full solver caches and raw training data stay outside Git.

Tested on Apple M4 Max, Rust 1.99.1, Lean 4.35.0, Blender 5.1.0, Python 3.11, PyTorch 2.7.1 CPU, NumPy 2.2.6, SciPy 1.16.0, pandas 2.3.0, Matplotlib 3.10.3, Pillow 11.2.1 and ffmpeg. Film labels use macOS Arial. Other solvers, devices and compiler settings can change solver output, floating-point accumulation and timing. The checked-in weights are the reference. Scripts overwrite their named reports, so use a clean checkout for replay.

From the repository root, the short checks and both codec audits require no Blender bakes.

```sh
b=operator-world/results/branches
cargo test --workspace --release --offline
cargo test --release --offline -p boxel-operator-world --features praetor,metal-preview
for source in operator-world/proof/*.lean; do lean -DwarningAsError=true "$source"; done
python3.11 -B "$b/summary.py"
python3.11 -B operator-world/results/rivals/nano_summary.py
python3.11 -B operator-world/results/rivals/zfp_summary.py
```

The second Cargo command targets macOS. See the [NanoVDB build](../rivals/nano.md#replay) and [ZFP / Zstd build](../rivals/zfp.md) for the independent native readers and pinned dependencies.

To regenerate data, use fresh output folders with roughly 25 GB available. Set BLENDER to the executable if needed. If using the local verified `target/prism-replay/*.tar.zst` archives instead, replace the three bake lines by decompressing each archive with `zstd -dc "$file" | tar -xf - -C "$work"`. Each contains densities and action configurations, sufficient for these tests.

```sh
set -eu
b=operator-world/results/branches
work=$(mktemp -d)
a="$work/prism-smoke-branches"
d="$work/prism-decision-test"
o="$work/prism-observers"
bash "$b/data.sh" "$a"
bash "$b/data.sh" "$d" decisions
bash "$b/data.sh" "$o" observers
# Optional retraining, including the original short linear pilot
python3.11 -B "$b/learn.py" "$a" "$work/retrained" --runs 41 linear 42 43 matched
python3.11 -B "$b/model_choice.py" "$work/retrained" net
python3.11 -B "$b/model_choice.py" "$work/retrained" linear

cargo build -p boxel-operator-world --release --offline --examples
bin=target/release/examples
"$bin/branch_smoke" "$a" "$b/weights" "$work/p" 9 net-43 linear-43 > "$b/native.csv"
cp "$work/p/plans.csv" "$b/plans.csv"
"$bin/branch_stress" "$a" "$b/weights/net-43.f32" > "$b/stress.csv"
for step in evaluate audit unreachable; do
  python3.11 -B "$b/$step.py" "$a" "$work/p"
done
"$bin/sightlines" "$d" "$b/weights" "$b/sight-times.csv" > "$b/sightlines.csv"
python3.11 -B "$b/decisions.py" "$d" "$b/sightlines.csv"
"$bin/branch_smoke" "$o" "$b/weights" "$work/q" 3 net-43 linear-43 observers > "$b/observer-native.csv"
python3.11 -B "$b/observers.py" "$a" "$work/p" "$o" "$work/q"
for step in summary plot comparison; do python3.11 -B "$b/$step.py"; done
python3.11 -B "$b/film.py" "$a" "$work/p" --movie
```
