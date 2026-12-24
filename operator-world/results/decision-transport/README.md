# How much simulation does a decision need?

Working note for the Prism follow-up. This experiment evaluates a decision, which is a lower-information output than the full state returned by the original paper. The certified path returns a winning action and can omit all state evaluation when the answer is fixed throughout its bounds. The original paper and the raw baseline remain separate artifacts.

## What we can prove

Take the exact shared observer schedule and evaluate a second time with a range of possible values at each input. A bounded update replaces an ordinary update. For each action it encloses the true loss in an interval [L, U]. Find the smallest upper bound U*. An action whose lower bound is above U* cannot win. For equality, keep it only if its index can win the tie against the incumbent. Exact replay of the remaining outputs, using the union of their shared histories, gives the same winner as full replay. A sole survivor needs no exact update.

The general composition and tie rule are checked in [Lean](../../proof/CounterfactualBounds.lean). The theorem takes sound local enclosures as an assumption. The six-bin operator supplies those enclosures directly. Its absorption coefficient is min(0.9, 0.03 + 0.1h). For nonnegative transport, rounded addition and nonnegative multiplication preserve interval endpoints. For incoming energy in [a,b] and absorption in [c,d], transmitted energy lies in [max(0, a-d), min(b, b-c)]. The bounds use the same ordered f32 additions, products and differences as the solver. Clamps follow from absorbed energy being between zero and the incoming energy. The loss is the absolute distance from the mean probe heat to a fixed target. Its lower endpoint is zero if the target lies inside the mean interval. References use the same rounding order and favor the lowest index in a tie. These claims assume finite values and the default floating-point semantics used by the Rust builds. Lean does not verify the machine arithmetic implementation. The exact-match tests check it independently from the proof assumptions.

Each prepared certificate is valid for any initial state inside the declared per-channel range. The host must guarantee that range. We amortize the interval evaluation and reuse it on new snapshots. Only the goal and, when needed, exact snapshot values are read during the timed decision. This is a first composition of tolerance and exact locality. It does not yet propagate adaptive error budgets into arbitrary cells online, certify an unbounded physical world, or cover global solver steps.

## Nonlinear result

Apple M4 Max, Rust 1.99.1, native release with link-time optimization. Seventeen schedules, three probes, 16 ticks. Two sources share the same directional line and influence the observer. This moves the original second source onto the optical path. Initial values vary independently by cell and channel with seeded snapshots. The exact shared baseline runs 39,887 updates. Each class has 1,024 goal sweep and 1,024 near-tie requests after warmup. Goal sweeps use a frozen range for each class. Near ties use midpoints between adjacent exact scores to stress the comparison and are generated outside the timed region. The two timed methods alternate order in each group. A prepared interval pass took 0.151–0.167 ms per class after about 55 ms of plan and selection setup.

| Input range | Goal | Decisions without rollout | Mean exact updates | Exact p95 | Certified p95 |
|---|---|---:|---:|---:|---:|
| Cold | Sweep | 810/1,024 | 5,692 | 97.542 µs | 92.208 µs |
| Cold | Near tie | 0/1,024 | 27,231 | 97.500 µs | 96.125 µs |
| Moderate | Sweep | 0/1,024 | 28,994 | 99.125 µs | 104.834 µs |
| Moderate | Near tie | 0/1,024 | 31,374 | 97.542 µs | 105.917 µs |
| Wide | Sweep | 0/1,024 | 39,887 | 97.375 µs | 97.375 µs |
| Wide | Near tie | 0/1,024 | 39,887 | 97.333 µs | 97.334 µs |

All 6,144 decisions matched exact replay. All 51 seven-component states per scene were checked against the enclosure. When any surviving branch ran, its returned states also matched bit for bit. All 17 actions won within each test group, so the zero-update result was not a single constant choice. Cold sweep mean update count fell by 85.7%. The measured median was about 42 ns for just the 17-bound lookup and decision, excluding setup, and p95 improved modestly because many tail requests still replayed branches. On the moderate cases the scan to select work can cost more than the saved updates. Wide intervals retained every branch. These cases stay in the trace.

The caps, as (initial optical energy per bin, initial stored heat), were cold (0.00005, 0.00005), moderate (0.0002, 0.001), wide (0.004, 0.04). These are synthetic dimensionless workloads. Water and smoke results in the earlier draft concern exact locality alone.

## Stronger baselines

**Linear wave.** For the original wave model, the transpose of the linear recurrence gives common initial-state weights and 17 fixed source responses. The dot product plus all 17 offsets took 4.58 µs p95 on the goal sweep, against 84.88 µs for exact shared f32 replay. All 1,024 sweep choices agreed. On 1,024 targets built at decision boundaries, only 579 agreed with f32 replay, although the maximum score difference was 4.31e-9. The maximum deviation against direct f64 replay was 1.39e-17 across both sets. The analytic wave shortcut is a valid baseline when its floating-point contract is acceptable. We would move the wave result out of the paper headline.

**Independent action lanes.** The nonlinear transport control advances 20 contiguous lanes (17 actions and three padding lanes) using a compact cone with two rolling buffers. The lane-friendly inner loop uses the same arithmetic order in each lane. All states matched. On 1,024 interleaved queries, exact shared replay and the lane control took 110.9 and 1,692.9 µs p95. This is a measured Rust control, not a claim to beat a peak hand-tuned SIMD implementation or GPU batch. The setup difference was 56.07 minus 5.34 ms. Using median paired-run latencies of 0.101 and 1.608 ms, the measured crossover is about 34 repeated queries. This is workload-specific. The general crossover is the positive setup difference divided by the per-query saving, with no finite crossover where the saving is nonpositive.

**Per-tick sharing.** The preparation log retains the single-action spatial site count and the number of shared updates per tick. At the first tick almost all work is common (5,729 versions across 5,728 sites). At the last tick, three sites require 51 versions. The distribution follows the growth of the forward influence relative to the shrinking observation cone.

## Revision implications

The present evidence supports a focused nonlinear result with exact fallback, along with a clear account of where it saves time. The limit worth pushing is the width of the bounds for unknown or strongly varying initial states. Snapshot-aware refinement that uses a few reads to tighten them, and controls that separate correlated action scores, would test whether the method can save work on the moderate and wide groups. Neither the decision-interval rule nor exact work sharing is a first-in-field claim.

Explicit precedents to cite in the manuscript:

- Yoginath and Perumalla's CloneX GPU framework preserves separate-execution results and already evaluates heat diffusion. [Paper](https://doi.org/10.1145/3158669)
- Pecher et al.'s granular cloning shares work at the level of individual variables. [Paper](https://doi.org/10.1145/3200921.3200927)
- Hanai et al.'s exact-differential simulation reprocesses the portions of a discrete-event simulation altered by a scenario change. [Paper](https://doi.org/10.1145/3301499)
- Bounds for eliminating actions have established branch-and-bound precedents. [Online planning survey](https://pmc.ncbi.nlm.nih.gov/articles/PMC2748358/)

The annotated Light Prism Voxel scan does not by itself authenticate its handwriting. Equation (15) is an absorbed-power integral and should use the defined incoming radiance L⁻ with the corresponding spectral-directional coordinates. The natural reading of the note is a missing superscript, rather than a sign change on absorbed heat. Acknowledgment as a reviewer needs direct confirmation. The Mantaflow forecasts use supervised predictors on observed histories and source descriptors. Their misses belong in an appendix about the limits of transfer. A global pressure projection can give an update a global dependency, so a finite-hop certificate for the explicit native stencil does not apply to that projection.

## Reproduce
```sh
cargo test --release -p prism-query
lean -DwarningAsError=true operator-world/proof/CounterfactualBounds.lean
cargo run --release -p prism-query --example certified_transport > new-transport.csv
cargo run --release -p prism-query --example certified_transport -- --lanes > new-lanes.csv
cargo run --release -p prism-query --example measure -- --linear-audit > new-linear-wave.csv
python3 operator-world/results/decision-transport/audit.py
```

Run the latency commands sequentially. The two methods within each trial alternate order to reduce systematic warm-cache bias. The raw files are measurements from one host and include scheduling noise.
