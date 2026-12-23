# Boxel Prism — first conservative learned operator

Paired CPU kernel benchmark on Apple M4 Max, 22 December 2026. The data is one million random `u16` endpoint pairs, regenerated deterministically from a fixed seed. One learned law is shared across all three backends. C and Praetor compile with Clang `-O3`, using the latter's emitted LLVM IR. Rust uses the workspace release profile. Three warm-up rounds followed by 21 timed rounds rotate the Rust, Praetor and C execution order. Every result buffer in every round is checked against Rust. Input preparation and parity checks are outside the timed kernel.

| Backend | Median elapsed | Million pairs/s | Relative time to C |
|---|---:|---:|---:|
| C | 0.687 ms | 1,455 | 1.000× |
| Praetor | 0.710 ms | 1,408 | 1.033× |
| Rust | 0.740 ms | 1,351 | 1.077× |

The Praetor face arithmetic is within 3.3% of the C reference for this run. This is a hot, contiguous CPU kernel measurement. Sparse scheduling, topology changes, GPU transfer, rendering and training are separate costs. The adaptive conservative field is driven by the Rust scheduler.

The synthetic reference is `floor(0.08*d + 0.32*d*d/(d+8000))`, chosen to test a nonlinear monotone law. Both the 16-bin and single-slope models are fitted to gradients spaced every 67 integer counts. The remaining 64,557 gradients are held out.

| Model | Held-out MAE (u16 counts) | Maximum error |
|---|---:|---:|
| Fitted single Q8 slope | 557.611 | 956 |
| Fitted bounded 16-bin Q8 slopes | 11.222 | 68 |

The learned law reduces held-out MAE by 49.7× on this synthetic constitutive curve. Its fitted slopes are `[45,79,86,92,95,97,98,99,100,100,100,101,101,101,101,101]`. The fitted linear slope is 90. These are interpolation results on a synthetic law, with no fluid, experimental material or neural rendering training data yet.

[Raw 21-round results](flux-trials.csv). Replay from the repository root:

```sh
cargo run -p boxel-operator-world --release --offline --features flux-bench,praetor --example flux_bench
cargo test -p boxel-operator-world --release --offline --features praetor
~/hunter/build/lean-toolchain/lean-4.35.0-darwin_aarch64/bin/lean operator-world/proof/Conservation.lean
```
