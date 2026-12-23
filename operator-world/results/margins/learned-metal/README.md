# Branch queries on Apple Metal

**One request** asks for the predicted final opacity under each of 17 source-shutoff schedules, 16 model steps ahead. A schedule's 27 lines of sight each contain 13 cells. The test uses the existing [frozen smoke network](../../branches/weights/net-43.f32) and 20 [decision scenes](../../branches/decision-data.csv) at 32³ with 16-bit recurrent state. The requested answer is the same as [the CPU test](../../../examples/sightlines.rs). This computes all 17 choices without a target, confidence threshold or early exit.

[Two additional verification runs and complete five-run summary](../README.md#learned-smoke-on-metal)

## Robustness across the first three complete runs

**Backward slicing held up. Absolute milliseconds varied substantially.** The measured speed ratio compares each method against the matching full-grid sparse control, always sharing prefixes. Each entry is the median over 20 paired scene ratios. All three runs use the same machine, binary, inputs, 18 rotations and network. The predictions are byte-identical.

| Run in chronological order | Row slice speed ratio | Packed slice speed ratio | Row slice p50 / p95 ms | Packed slice p50 / p95 ms |
|---|---:|---:|---:|---:|
| [Concurrent profiler](contention/trials.csv) | 1.73× | 1.71× | 1.325 / 22.701 | 1.073 / 19.004 |
| [First after profiler exited](trials.csv) | 1.77× | 2.08× | 1.329 / 1.810 | 1.085 / 2.310 |
| [Immediate replay](repeat/trials.csv) | 1.70× | 1.32× | 5.754 / 28.956 | 17.565 / 22.983 |

The first trial overlapped a system-wide Metal profiler process. The second was timed after its exit. During the third run the desktop and browser were active and GPU timestamps showed large stalls. Their cause remains unresolved. The row-wise slice took the lowest median in the third run. The 1.085 ms median below is one observed operating point, unsuitable for a sustained latency claim. Isolated and sustained runs with power, clock, and queue telemetry would be needed for that claim. This evidence concerns the specific predictor on this Mac. It does not measure mobile latency or game frame rate.

## Primary run after profiler exit

In this run the fastest median came from **packing active cells into SIMD groups and clipping to the final sightlines' backward dependency region**. In the primary run this beat the corresponding unsliced packed control on all 20 scene medians. The median of the paired speed ratios was **1.70×** for 10 single-source scenes and **2.33×** for 10 four-source scenes. The method that rechecks differences against the original trajectory needs more ordered dispatches. It lost to packed clipping alone on pooled median wall time. The simple row-wise backward slice had the best pooled p95 in this run.

| Method | Single p50 ms | Four p50 ms | Pooled p50 ms | Pooled p95 ms | GPU p50 ms |
|---|---:|---:|---:|---:|---:|
| Dense | 4.326 | 4.376 | 4.338 | 6.323 | 4.124 |
| Active rows | 1.686 | 2.885 | 2.560 | 3.658 | 2.325 |
| Active rows + backward slice | 1.162 | 1.378 | 1.329 | 1.810 | 1.093 |
| Rows + slice + forward cone | 1.163 | 1.215 | 1.208 | 3.755 | 0.979 |
| Rows + slice + recheck | 1.140 | 1.172 | 1.167 | 1.858 | 0.932 |
| Packed | 1.567 | 2.605 | 2.347 | 4.082 | 2.119 |
| **Packed + backward slice** | **0.908** | **1.121** | **1.085** | **2.310** | **0.860** |
| Packed + slice + forward cone | 1.225 | 1.380 | 1.350 | 10.624 | 1.119 |
| Packed + slice + recheck | 1.195 | 1.324 | 1.290 | 2.042 | 1.070 |

[Trial log](trials.csv) · [Opacity agreement](predictions.csv) · [Audit](audit.py). Each method ran twice for warmup and 18 measured times per scene, cycling through all nine order positions twice. Each pooled percentile uses all 360 timed observations of that method, including stalls. The paired ratios first summarize each scene by its own median. The ratio of pooled medians generally differs from the median of paired ratios.

## Execution and verification

* The [Rust bridge](seed.rs) reads only the first 16 frames of each always-on history, follows the original centroid and source rules, archives frames 15 and 16 and the two source planes with Prism, and computes an independent full unsliced CPU reference.
* The [host](host.mm) starts the clock before restoring the compressed seed into four flat u16 planes. It times the restore, shared-memory staging, command encoding, execution, synchronization, reading 5,967 returned integer samples and computing the 17 opacity scores using CPU double precision. GPU time is the interval between the command buffer's GPU timestamps. File access, seed creation, compiling and allocating the reusable Metal workspace, validation and reporting are outside the clock. The five shared buffers have 6,253,534 logical bytes in total for every method. This excludes driver and CPU allocations. There is no full-frame rendering or retained movie.
* All [kernels](smoke.metal) share the unchanged prefix. At each step the always-on state and every already diverged suffix can advance in parallel. The dense control computes 152 full volumes. Sparse kernels skip zero neighborhoods via row bitmasks. The backward slice clips each step to the 9 × 13 × 3 query box expanded by one cell per remaining model step. A box is exact for this rectangular union of rays and this radius-one stencil, including the extra history lag.
* Row kernels map 32 x sites onto a SIMD group. Packed kernels use masks and population counts to gather only active jobs from four x rows per SIMD group. The GPU writes the scatter and support data directly. No indirect CPU count reads are needed. The simple methods use 16 rollout dispatches plus initialization and readout. Forward cone and recheck variants retain a full time axis for the clipped reference and run its 16 dispatches first, then 16 batched suffix dispatches. The geometric cone propagates possible differences. Rechecking propagates only actual differences after the u16 quantizer.
* Safe Metal math with explicit floating-point contraction disabled preserves the reference order of multiply and add. A pilot allowing contraction produced small discrepancies. The final kernels checked every output against the dense Metal path and the independent Rust forecast, **119,340 distinct scene × schedule × sample entries**, repeated on every timed call. The [audit](audit.py) requires all 340 opacity scores to match [the archived CPU predictions](../../branches/sightlines.csv) exactly. Parity means agreement with this frozen predictor. Its physical prediction errors against the separate simulator are unchanged.

## Replay

On an Apple M4 Max with a 32-lane execution width, macOS 26.5.2, Apple Clang 21, Rust supporting edition 2024 and Python 3, run the following after generating the [group B histories](../../branches/README.md#reproduce). The default model and inputs match the checked-in results. The benchmark accepts an absolute path to the directory containing the 110–119 and 210–219 always-on histories.

```sh
cd operator-world/results/margins/learned-metal
out=$(mktemp -d)
sh build.sh "$out"
"$out/run" /tmp/prism-decision-test 18 "$out/predictions.csv" 10 > "$out/trials.csv"
python3 audit.py "$out"
# Audit all three archived runs without rebuilding.
for d in contention . repeat; do python3 audit.py "$d"; done
```
