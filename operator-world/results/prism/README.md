# Prism — first conservative learned operator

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

## Optical certificate

22 December 2026, same Apple M4 Max. The [fixture](../../examples/optical_certificate.rs) deposits a bounded 3D cloud of heat, aerosol, moisture and light into three conservative fields. All three use the same four fixed piecewise-linear gradient laws and eight time steps with six face matchings per step. The zero-tolerance sparse field is the fixed-point reference. The scalar solver has separate dense parity tests. For each field, the fixture evaluates the same 48 × 48 orthographic array of 48-segment rays through the volume, with the same homogeneous-segment material mapping and background. It compares every exact reference RGB value with the discrete interval predicted from approximate state and its carried global error bound.

One normalized radiance unit is 65,536 counts. The width threshold in the last column is 655 counts (about 1% of that unit). Maximum widths are conservative uncertainty envelopes. Actual error is measured in the linear integer radiance domain.

| Field budget | Final state bound | Resident bricks | State payload | Rays enclosed | Max RGB error | Max interval width | Rays with width ≤ 655 |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 0 | 0 | 57 | 234,384 B | 2,304/2,304 | 0 | 0 | 2,304 |
| 64 | 64 | 59 | 242,608 B | 2,304/2,304 | 922 | 4,808 | 2,110 |
| 512 | 512 | 99 | 407,088 B | 2,304/2,304 | 2,288 | 20,114 | 1,598 |

All exact RGB channels lie inside their respective intervals. This verifies the runtime composition on the fixture alongside Lean's proof of the discrete blend. Formal correspondence with the entire Rust implementation remains a separate verification target. The exact RGB-only composite took 0.298 ms, and the adaptive RGB-plus-interval loop took 0.811–0.836 ms across the three runs. These are single CPU timings of the compositing loops over prepared samples, excluding field simulation, sample extraction, full geometry and device presentation.

The global error bound becomes pessimistic along longer rays. A local certificate can tighten it by including propagation support and regional radiance sensitivity. The memory results reveal a limitation of the current conservative representation. Distributing a brick's residual across all its cells can seed previously empty cells, expand later exchange support and increase the total live brick count. By the end of this fixture the cumulative error allowance has also been consumed, reducing the ability to continue shaving. The storage policy must account for both bytes per brick and the change in resident count. A support-aware residual codec and per-region error budgets are specific next experiments. Their extra metadata and decoding overhead need to be included in benchmarking.

Replay and proof audit:

    cargo run -p boxel-operator-world --release --offline --example optical_certificate
    cargo test -p boxel-operator-world --release --offline --features praetor,metal-preview
    ~/hunter/build/lean-toolchain/lean-4.35.0-darwin_aarch64/bin/lean operator-world/proof/Optics.lean

[Raw optical fixture](optical-certificate.csv). [Optical arithmetic and interval proof](../../proof/Optics.lean).
