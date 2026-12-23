# How much of the world does one decision need?

**Prism · RB Labs · 23 December 2026 · exploratory research record**

Suppose rain from 18 moving fronts crosses a valley. An observer needs to know whether the moisture at a bridge has reached a threshold. Even a nearby cell inside the physical region of influence may be left unresolved. Give that cell the entire admissible range at every tick. If the wettest and driest possible calculations agree on the decision, stop. If they disagree, widen the region and recover more history.

**This saved about 10× on one CPU thread against an already local history search.** On Metal the biggest gains came from a narrow field and packing its cells together. A well-chosen fixed local window was almost as fast overall. Exact ties often made the GPU path slower than full replay. These results concern sparse requests to a cold history. A program with the current state already in memory can simply read it.

![Final moisture and the first certified history length on the same grid](history.png)

The map uses the original, full spatial cone at each tested history length. Depth is the first *tested* sufficient length. The 77 cells requiring 128 ticks sit among 262,144 decisions. The colored bands are the cost of asking a question. They move if we change the threshold, even if the field stays still. [Independent NumPy replay](plot.py) checks every cell against dense evolution for each of the three gains. It also checks the sampled full-cone CPU depths.

[Protocol](protocol.md) · [Lean results](lean.md) · [Footprints and expected work](theory/README.md) · [Learned smoke on Metal](#learned-smoke-on-metal) · [Replay](#reproduce)

## What changed from Iota and Boxel

Blaize Rouyea and Corey Bourgeois studied the spatial cost of bounding a field error in [Certified Locality](../../../docs/certificate.md). [Iota's Shave](../rivals/LINEAGE.md) asked which precision lanes had to be read. The [earlier learned Prism experiment](../branches/README.md) followed the consequences of a changed action to specific observers. Here we allow the requested **decision** to determine how much history, spatial support or precision to read. We exercised those mechanisms separately so each gain has a clear baseline.

Let the exact answer be `X ≥ k`. Enclose X in [L,U]. Accept if L ≥ k. Reject if U < k. Otherwise pay for more information. Every result must be right for every permitted completion of the missing state, or use exact fallback. One cannot discard the missing state permanently on this evidence. A different query tomorrow may require it.

- **Overlap.** Bound the final aggregate. Several individually subthreshold perturbations can flip it together. Monotone updates preserve bounds with identical external inputs, even with correlated sources and saturation. A site can depend on omitted neighbors. Reset each omitted lower value to zero and each upper value to the cap before the next update. [`Dynamics.masked_bracket`](../../proof/MarginDecision.lean) proves enclosure for arbitrary masks over time.
- **Expected cost.** If the aggregate interval width after level j is ≤ B exp(−aj), the chance of a true margin ≤ r is ≤ C r^α for α > 0, and the conditional cost of a reached level is polynomial in j, then expected work per query is bounded uniformly in world size. This follows by summing cost times the chance of still being undecided. The constants must be uniform. There is no independence assumption. The [derivation and counterexamples](theory/README.md) include overlapping sources. Lean checks a related finite-population bound given a survivor count hypothesis. We did not establish that hypothesis for arbitrary worlds.
- **A spatial bound.** In a real-valued nonnegative stencil with sup-norm factor ρ < 1 and cap M, a diamond of radius r enclosing a target for d steps has final width at most Mρ^min(d,r+1) at the center. Trace the last min(d,r+1) updates back from the center. All updates in those layers were retained and their input intervals were at most M wide. A radius proportional to d therefore still gives exponential decay. Integer flooring can break that decay. The implemented test always propagates actual integer bounds.
- **Ties.** With Q=65536, `floor(((Q−t)s+t x)/Q)` fixes both s and s−1 whenever s≥1 and 0<t<Q. At the cutoff s, a constant forcing history of any length can still need the original bit. [Rust tests](../../src/optics.rs) cover every such t at s=45875. A tie can also resolve early when the whole interval is on the accepting side.
- **Limits of the slogans.** The paper's 844.28 is a continuum area for a mass-nine point. The corresponding discrete 3×3 test reached 845 sites. The 3.68 billion and 18,327 areas compare different damping laws. They cannot be read as acceleration factors. A 4× restart argument for halving tolerance needs the right work scaling. The [independent check](theory/numbers.txt) and [analysis](theory/README.md) distinguish area, space-time work and latency.

## Overlapping weather with neighbor exchange

A periodic 512² grid stores u16 moisture. Each step at site i applies

`x' = clamp(floor(((g−64) x + 16 sum(cardinal neighbors) + 32 (rain−12000))/256), 0, 65535)`.

We vary g through 224, 248 and 256. At 256 there is no explicit linear damping. Saturation and rounding remain. This is a synthetic stress test of the method. It does not simulate the structural mechanics of a bridge. Rain and the initial state are resident, costing about 128 MiB and 0.5 MiB respectively. No index over the correct answers is available to the query. Separately measured reference, input generation, file loading, scratch allocation and validation are excluded from query time.

### CPU

At depths 4, 8, …, 128 the control starts from [0,65535] on the full Manhattan diamond and shrinks it by one cell per tick. The narrow policy intersects that region with a diamond of radius max(1, d/8) and maintains an open boundary. At depth 256 both can recover the actual seed and run the exact cone. A staged variant tries radii 32, 64 and 128 at that last depth before expanding to 256. Cost counts pairs of endpoint updates including retries. A radius r at depth d costs `r(2r²+1)/3 + (d−r)(1+2r(r+1))` pairs. Setup and boundary writes enter timings.

The [pilot](bridge.csv) asked 256 questions at k=45875 plus 12 deliberately chosen ties per gain. Strong damping gave 4.27 ms for the 256 full-cone questions, versus 58.49 ms for a whole grid. With g=256 that became 56.24 versus 58.95 ms. The [narrow pilot](narrow.csv) took 0.70 and 19.44 ms respectively. These are sums of individual timings. [Pilot replay](bridge-repeat.csv) · [Narrow replay](narrow-repeat.csv).

For validation we fixed three fresh phase shifts in the same rain generator, two new cutoffs (60% and 80%), three gains and three batches each. Each of 54 batches queries 256 pseudorandom sites. Compare the same 13,824 flags on one M4 Max CPU thread. The table gives medians in milliseconds and the median of the **paired** control / narrow times.

| Gain | Full cone | Narrow | Paired | Paired on replay |
|---|---:|---:|---:|---:|
| 224 | 3.111 | 0.545 | 5.92× | 6.16× |
| 248 | 12.428 | 1.308 | 10.39× | 10.09× |
| 256 | 43.279 | 2.926 | 13.71× | 14.01× |
| All | 12.428 | 1.336 | **10.39×** | **10.09×** |

Narrow won 54/54 in each run. The smallest time ratio was 3.97×. The median paired work ratio was 14.85×. No validation probe needed a radius above 16. Narrow and staged therefore executed the same refinement levels, and the timing difference between them should be treated as noise or execution order. The replay repeats the same sites. The full-map CPU control answered every site in about 60 ms. This sparse crossover depends on query density, reuse and the opportunity to share work between probes.

[Grid law](bridge.hpp) · [Driver](bridge.cpp) · [First validation](validation.csv) · [Repeat](validation-repeat.csv) · [Audit](compare.py)

### Metal

All GPU versions use the same resident rain and seed. The dense version dispatches all 256 steps and gathers 256 answers. The local version assigns one 128-thread group to each probe and stores two endpoint trajectories in threadgroup memory. A 2,452-byte table lists all offsets up to radius 17 in distance order. At any radius, the live cells are a contiguous prefix of the table. This removes square traversal and integer division from that path. Each threadgroup can finish independently. The CPU checks for undecided results after synchronization. If even one remains unresolved, we charge a full dense solve and gather to the same timer.

Each table entry is median wall time in ms per 256 probes over the same 54 batches, with three additional batches of exact ties per phase and gain reported separately. The clock includes copying the queries, encoding, dispatch, synchronization, fallback detection and any fallback. We verified the complete dense GPU field against CPU when used, and all individual final flags. Reusable resources are prepared outside the clock. A warmup precedes each gain/phase set and method order rotates. The exploratory three-method runs preceded the six-method packing comparison.

| M4 Max | First | Repeat | Ties, first | Ties, repeat |
|---|---:|---:|---:|---:|
| Whole field | 2.144 | 2.163 | **2.133** | **2.146** |
| Fixed 128 ticks, square traversal | 0.794 | 0.794 | 2.919 | 2.924 |
| Adaptive 4 to 128, square traversal | 0.638 | 0.641 | 2.857 | 2.878 |
| Packed fixed 128 | 0.394 | 0.399 | 2.509 | 2.507 |
| Packed adaptive 4 to 128 | 0.392 | 0.399 | 2.563 | 2.563 |
| Packed 64 then 128 if needed | **0.383** | **0.386** | 2.553 | 2.560 |

The packed two-stage policy gained **5.61× and 5.62×** over dense on paired medians, but only **1.03× and 1.04×** over packed fixed. On the strongest damping setting alone it took about 0.19 ms versus about 0.40 ms for packed fixed. Repeated tiny refinements can consume the savings in synchronization. In the tie challenge 450 of 6,912 flags needed fallback across 24 of 27 batches. All ordinary batches cleared without it. Replaying an entire field for one hard flag is a concrete target for improvement. The 64-tick option was tried after seeing the first GPU data. Differences of a few percent require new, independently chosen workloads before recommending a default.

[Kernel](grid.metal) · [Host](grid.mm) · [Initial](grid.csv) · [Initial repeat](grid-repeat.csv) · [Packed](packing.csv) · [Packed repeat](packing-repeat.csv) · [Audit](grid_audit.py)

## One exact scalar query

For a bounded optical path, define Q=65,536, s and x in [0,Q−1], t in [0,Q], and c=(Q−t)s. The same blend can model a local reservoir driven by exogenous weather. The question `floor((c+t x)/Q) ≥ k` is equivalent to `c+t x ≥ Qk`. Starting at the camera or latest tick, pull the required cutoff backward through each layer.

1. If Qk ≤ c, return true. If Qk > c+t(Q−1), return false.
2. Otherwise t > 0. Require `1 + floor((Qk−c−1)/t)` of the remaining history.
3. At exhaustion compare to the actual background. Never flatten the sequential floors.

This yields the **earliest conclusive prefix when all unseen scalar values are admissible**. At any undecided prefix, zero and 65,535 are witnesses with opposite answers. If the rear state has a narrower known range, one can potentially stop earlier. [Lean proof](../../proof/OpticalDecision.lean) · [Rust implementation](../../src/optics.rs). A cached reciprocal plus a corrected high multiply avoids variable division. For u < 2³² and t ≥ 2, `floor(u floor(2³²/t)/2³²)` underestimates the quotient by at most one. A remainder test corrects it. The Metal LUT enforces t ≥ 2. The general Rust routine covers zero and one.

A separate Shave control clears each source's low byte, keeping its transmission and background exact. The result is a lower bound and the upper bound is at most 255 codes higher. Monotonicity and simultaneous translation of both inputs by 255 preserve that width through each floor. The GPU reads a separately stored high lane and falls back to the complete fold on ambiguity. This checks decision savings with a prebuilt lane, without claiming storage savings.

| Case | Queries | Trimmed / inverse reads | High byte settles | Trimmed ms | Inverse ms |
|---|---:|---:|---:|---:|---:|
| Smoke, depth 32 | 655,360 | 2.59× | 99.26% | 0.161 | 0.160 |
| Eight smoke scenes stacked | 655,360 | 5.70× | 99.04% | 1.540 | 0.937 |
| Slow forgetting | 262,144 | 5.82× | 99.42% | 0.446 | 0.225 |
| Overlapping rain | 262,144 | 27.42× | 99.73% | 0.462 | 0.149 |
| Fast forgetting | 262,144 | 100.77× | 99.77% | 0.456 | 0.128 |
| Cutoff equals output | 262,144 | 2.88× | 0% | 0.440 | 0.273 |

Wall medians above come from the fourth complete run. [Work counts](work.csv) are logical samples. For the rain path this means 2,447,393 of 67,108,864 samples, roughly 3.1× wall speedup against a full fold, or 1.55× against the 16-step two-endpoint control. The third run measured 0.149 ms for inverse as well. The first two measured 0.779 and 0.903 ms. On short smoke paths the first inverse result was slower than trimming alone (2.916 versus 1.949 ms). Fewer reads don't guarantee lower latency. Only 109,137 of those 655,360 smoke paths contained any active layer.

These queries are independent at each pixel or site. Smoke uses 20 always-on Mantaflow histories (group C), 32 frames each, a synthetic source, quantized transmission and a 32,768 cutoff. Stacking is synthetic. Rain uses the pilot weather as a local 256-tick input without neighbor exchange, coefficient `floor(Q exp(−j/32))` for j=1,4,16 and k=45,875 except in the tie case. Each GPU method matched the integer CPU reference on all 2,359,296 entries per repetition. Nine modes, 27 balanced measured rotations per input, three warmups. Timed from command encoding through synchronization. Fixture generation, span trimming, lookup table and lane preparation, validation and presentation are excluded.

[Inputs](../../examples/margin_inputs.rs) · [Metal](sensor.metal) · [Host](sensor.mm) · [Run 1](timing.csv) · [Run 2](repeat.csv) · [Run 3](verify1/sensors.csv) · [Run 4](verify2/sensors.csv) · [Audit](report.py)

## Learned smoke on Metal

Prism restored a checkpoint of an existing 1,312-weight predictor, rolled out 17 source shutoff schedules 16 steps into the future and scored 27 lines of sight for each option. This path uses a different guarantee. It clips the model's work to the backward dependencies of the requested samples, shares prefixes and packs active jobs. **The signed network never uses the monotone weather shortcut.** A method that rechecks when branches become identical incurs additional ordered dispatches and lost to plain packed slicing in the two verification runs.

| Chronological run | Packed + slice median / p95 ms | Paired speed vs packed | Scenes faster |
|---|---:|---:|---:|
| [Concurrent profiling](learned-metal/contention/trials.csv) | 1.073 / 19.004 | 1.71× | 19/20 |
| [After profiling](learned-metal/trials.csv) | 1.085 / 2.310 | 2.08× | 20/20 |
| [Immediate replay](learned-metal/repeat/trials.csv) | 17.565 / 22.983 | 1.32× | 19/20 |
| [Verification 1](verify1/trials.csv) | 0.983 / 1.094 | 1.96× | 20/20 |
| [Verification 2](verify2/trials.csv) | 0.992 / 1.100 | 1.98× | 20/20 |

Each run used 20 test scenes, nine methods and 18 timed rotations. All 119,340 indexed density samples and 340 opacity scores matched the CPU model, with archived scores verified across runs. The two latest full-grid packed controls took 1.945 and 1.948 ms, dense 3.881 and 3.887 ms. Verification includes restore, staging, command encoding, sync and CPU scoring. The underlying cause of the latency spikes is unresolved. No sustained frame rate is inferred. Model fidelity to Mantaflow remains the [earlier 21.43% and 18.75% trajectory error](../branches/README.md), and a cheap lookup is still competitive on action quality. [Full method and checks](learned-metal/README.md).

## Research claim

Selective refinement has direct precedent in [Elfverson, Hellman and Målqvist, Algorithm 1 and Lemma 5.2](https://publications.lib.chalmers.se/records/fulltext/252170/local_252170.pdf#page=9). Pulling a condition backward through a program has a long history in [weakest preconditions](https://www.cs.utexas.edu/~EWD/transcriptions/EWD04xx/EWD401.html). Volume renderers have long used [early ray termination and spatial skipping](https://www.graphics.stanford.edu/papers/Levoy-hpscans/raytrace-tog90/INDEX.HTM). The [literature and derivations](theory/README.md) give the distinctions.

The result to pursue is an exact decision service over persistent, partially resident, changing worlds. The evidence here supports a narrow claim about querying fixed histories. It measures neither a replacement 3D generator nor superiority to a frontier world model. A stronger test would ask for controller actions on held-out scenes under moving observers and edits, with certificates on the *same learned model's* action rankings. Count checkpoint creation, event lookup, memory, wall p95, fallbacks and simulator regret. Compare with a tuned fixed window, batched sparse inference, direct lookup and amortized persistent state. Report the decision density at which full updates win. No earlier reaction can be skipped if it changes later forcing unless its possibilities are also bounded.


## Reproduce

From the repository root with Rust 2024, Lean 4.35, Python 3.11, pandas, NumPy and Matplotlib. The GPU replays require Apple Metal, Foundation and Apple Clang with ARC. Times here are local to one M4 Max. These checks use the stored traces.

```sh
set -eu
cargo test --release --offline --workspace
cargo test --release --offline -p boxel-operator-world --features praetor,metal-preview
for f in operator-world/proof/*.lean; do lean -DwarningAsError=true "$f"; done
cd operator-world/results/margins
python3.11 -B theory/check.py | diff -u theory/numbers.txt -
python3.11 -B report.py
python3.11 -B compare.py
python3.11 -B grid_audit.py
for d in learned-metal/contention learned-metal learned-metal/repeat verify1 verify2; do
  python3.11 -B learned-metal/audit.py "$d"
done
```

Still in this directory, re-run the CPU and GPU spatial validation **without any Blender data**. Keep assertions enabled. The validation batches consume three synthetic inputs. The full run uses the [prior group C bakes](../branches/README.md#reproduce) for smoke and also outputs the original rain pilot. The local ignored archives `target/prism-replay/prism-{observers,decision-test}.tar.zst` can supply groups C and B respectively. Substitute the actual extracted directory names.

```sh
out=$(mktemp -d)
cargo run --release --offline -p boxel-operator-world --example margin_inputs -- --validation "$out"
clang++ -O3 -Wall -std=c++17 bridge.cpp -o "$out/bridge"
"$out/bridge" "$out" validate > "$out/cpu.csv"
python3.11 -B compare.py validation.csv "$out/cpu.csv"
clang++ -O3 -Wall -std=c++17 -fobjc-arc grid.mm -framework Foundation -framework Metal -o "$out/grid"
"$out/grid" "$out" > "$out/gpu.csv"
python3.11 -B grid_audit.py "$out/gpu.csv"

cargo run --release --offline -p boxel-operator-world --example margin_inputs -- /tmp/prism-observers "$out" > "$out/work.csv"
diff -u work.csv "$out/work.csv"
"$out/bridge" "$out/rain.bin" > "$out/pilot.csv"
"$out/bridge" "$out/rain.bin" narrow > "$out/narrow.csv"
python3.11 -B plot.py "$out"  # rewrites history.png
clang++ -O3 -Wall -std=c++17 -fobjc-arc sensor.mm -framework Foundation -framework Metal -o "$out/sensor"
"$out/sensor" "$out" 27 > "$out/sensors.csv"
python3.11 -B report.py "$out/sensors.csv"
```

Use the [learned Metal replay](learned-metal/README.md#replay) for group B. The current grid host reproduces the six-method experiment. The archived earlier three-method trials predate the packed variants. New timings can change with background work. Source, proofs, small numerical outputs and raw timing traces are versioned. No synthetic weather or simulator binaries are checked in.
