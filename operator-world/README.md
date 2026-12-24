# Prism — 3D operator world (research pilot)

[Nonlinear 3D fluid queries](results/fluid3d/README.md) reproduce 17 exact probe forecasts for thermal smoke and water–air mixtures under 1 ms at p95, including 125-cell observers using two threads. Independent Blender FLIP and smoke learned tests expose remaining accuracy limits.

[Adaptive decisions across smoke and water](results/refine/README.md) test a learned proposal with selective refinement. Water reached 1,024/1,024 exact decisions under the tested linear wave equation. Smoke reached 364/480 exact on new Blender scenes, with 0.194 ms p95 for the 17-choice query.

[Direct smoke forecasts](results/forecast/README.md) reduced 16-frame density error from 21.78% to 8.48% on 20 new scenes. One M4 Max CPU query returned 17 final visibility scores in 0.252 ms at p95. Full final volumes took 7.12 ms at the median.

[Exact decisions from partial worlds](results/margins/README.md) covers the overlapping rain experiment, Lean proofs and Metal timings for 17 learned futures.

[Learned smoke forecasts and exact replay](results/branches/README.md) include a new Lean theorem, matched reruns and controller tests. See also [NanoVDB](results/rivals/nano.md), [ZFP and Zstd](results/rivals/zfp.md) and [Iota to Prism](results/rivals/LINEAGE.md).

Prism is the standalone research name. See the [dated invention disclosure](INVENTION.md) and the [Prism research specification](PRISM.md) for the formal architecture, physics, learned operators, prior work and neural rendering design. The new [conservative learned transport experiments](results/prism/README.md) include a Lean proof and Praetor/C/Rust parity and performance.

The [exact physical world memory study](results/spatial-precision/README.md) adds support-aware conservative compression, spatial ray certificates, lossless adaptive numerical storage, independent Mantaflow snapshots and exact GPU rendering from compact atlas records.

An executable extension of the earlier 2D certified-locality work into a sparse, integer 3D state field. The experiment is in a standalone workspace crate. Tarn's released renderer and the original Boxel field remain independent of this research crate.

## Design

The project combines four ideas.

- **Martel-style spatial hierarchy.** A layout region measures 64 lattice cells on each side and holds 8³ detail bricks, each measuring 8³ voxels. Regions cull analytic vector shapes by their conservative bounding boxes; bricks only rasterize fine geometry where a coarse distance test cannot resolve the material. Cubic Bézier paths are adaptively subdivided into capsules with arbitrary orientations and an authored flatness tolerance. Geometry can extend or be edited through vector records instead of allocating the entire world. This implements the layout/detail concept from [Martel](https://arxiv.org/abs/2612.35454), with deterministic geometry authored by vector paths.
- **Matter-conditioned operators.** Each voxel selects an operator by its material. Four integer channels represent heat, moisture, radiance and aerosol. The operator samples its own state and six axial faces. Cross-channel reactions change according to the local state. This is an initial reduced model inspired by Corey Bourgeois's *Light Prism Voxel: A Matter-Conditioned Local Operator Framework for Anisotropic Radiative Transport* (August 2026).
- **Shave/Crisp.** The Iota architecture's upper-byte plus retained lower bitplanes is adapted to normalized `u16` state. A Crisp byte records the keep level, stable flag, lattice flag and physical storage mode. The engine actually packs the dropped bitplanes out of RAM in compact mode. Native storage and packed storage produce identical numerical states, so the renderer or runtime can select the faster representation for its workload. The view policy may spend less of the available error budget in important bricks.
- **Praetor.** The package `boxel_operator` contains the 3D transport and bit-shave kernels and can be consumed as a real Praetor path dependency. The optional Cargo feature compiles its native code through `ourc` and Clang, and uses the same Rust scheduler as the Rust backend. `Operator::projected` turns a controller's nonnegative proposed row weights into an admissible fixed-point operator. A learned controller could propose those weights while the admissibility checks keep its outputs inside the proven update family.

### Update model

Every sample is an unsigned 16-bit integer. Source and vector authoring coordinates are supported within ±10¹² lattice cells on each axis. For each destination channel, the update is

```
F_c(u) = floor(sum_j w[c,j] * f_j(u) / 256)
```

`f_j` consists of four local values, six directional samples of the channel, and four reaction features:

- `absorbed = min(light, moisture)` and `transmitted = light - absorbed`
- `evaporating = min(moisture, heat)` and `remaining = moisture - evaporating`

The minimum features have Lipschitz factor 1 in the sup norm. The remainder features have factor 2. The effective row gain is `sum(weight * factor)`, constrained to at most 256. A directional vector becomes six finite fixed-point inflow weights. The arbitrary vector geometry and ray directions remain continuous-valued up to the representation precision.

For the same external material IDs, operator sequence and source events in both runs, the global integer error envelope is

```
inherited = ceil(gain * previous_bound / 256)
next_bound = inherited + max_local_loss
```

The scheduler visits occupied bricks and their nonzero adjacent faces. The zero configuration maps to zero. A candidate can be omitted if its computed peak fits the remaining budget. Otherwise the bitwise OR of its samples bounds every discarded tail, allowing a safe keep-level choice. Saturating deposits are nonexpansive. A view-aware local cap can reduce loss in selected bricks while preserving the global envelope. Previously discarded information remains part of the propagated error budget.

The Lean file [`proof/Locality.lean`](proof/Locality.lean) proves the weighted integer bounds, nonlinear reaction factors, Q8 floor, no-overflow bound for the `u32` accumulator, shave-tail arithmetic and recurrence invariant. The proof concerns the specified integer update and shared material IDs. Packed indexing, native lowering, rasterization and implementation behavior are exercised by differential tests. The analytic vector rasterizer uses conservative floating-point culling guards and has independent direct point-sampling tests. It has no machine-checked geometry certificate yet. The physical model is a reduced reactive transport system with a sup-norm certificate. Spectral radiance and globally flux-conservative hydrodynamics require separate models and proofs.

## Replay

From the Boxel repository root:

```sh
cargo test --workspace --release --offline
cargo test -p boxel-operator-world --release --features praetor --offline
cargo run -p boxel-operator-world --release --example measure --offline
cargo run -p boxel-operator-world --release --example measure --features praetor --offline
cargo run -p boxel-operator-world --release --example volume_view --offline -- /tmp/boxel-volume-view
```

The Praetor feature uses `ourc` on PATH and Clang, with `OURC`, `PRAETOR_RUNTIME`, `CC` and `AR` overrides. By default the runtime is read from `~/Praetor/compiler/runtime`. Host builds are supported by the experimental bridge. The standalone package consumer also runs with `our`:

```sh
cd operator-world/praetor/operator_probe
our check
our build --release --locked
./build/operator_probe
```

Local Lean verification is available with the installed Lean 4.35 compiler:

```sh
~/hunter/build/lean-toolchain/lean-4.35.0-darwin_aarch64/bin/lean operator-world/proof/Locality.lean
```

## Measured evidence

The raw CSVs in [`results`](results) contain the trials on an Apple M4 Max, in release mode. The reference is a dense Rust lattice, with material lookup baked outside the timed loop. The two sparse backends have identical scheduling, quantization, cache structure and injected events. Each case repeats 24 steps three times, in rotated execution order. Timings include deposits and transport, and exclude the independent comparison, initial dense layout bake and rendering. All final dense versus exact-sparse comparisons cover the full declared volume. Exact and adaptive hashes also match across the Rust and Praetor trials, and the alternate adaptive storage modes are compared cell for cell.

| Kernel | Side | Sources per injection | Dense ms | Exact sparse ms | Packed adaptive ms | Native adaptive ms | Dense/native ratio |
|---|---:|---:|---:|---:|---:|---:|---:|
| rust | 64³ | 3 | 2.213 | 0.153 | 0.155 | 0.106 | 21.0× |
| rust | 96³ | 3 | 7.459 | 0.154 | 0.158 | 0.107 | 69.5× |
| rust | 128³ | 3 | 17.736 | 0.155 | 0.158 | 0.107 | 165.0× |
| rust | 96³ | 32 | 7.483 | 0.263 | 0.364 | 0.227 | 33.0× |
| rust | 96³ | 64 | 7.470 | 0.931 | 1.334 | 0.858 | 8.7× |
| praetor | 64³ | 3 | 2.201 | 0.250 | 0.225 | 0.174 | 12.7× |
| praetor | 96³ | 3 | 7.534 | 0.255 | 0.227 | 0.175 | 42.9× |
| praetor | 128³ | 3 | 17.806 | 0.255 | 0.228 | 0.175 | 101.5× |
| praetor | 96³ | 32 | 7.529 | 0.434 | 0.512 | 0.377 | 20.0× |
| praetor | 96³ | 64 | 7.515 | 1.591 | 1.967 | 1.489 | 5.0× |

For the 128³ three-source fixture, compact adaptive storage peaks at 64,512 bytes of state payload (63 KiB), compared with 167,936 bytes (164 KiB) for exact sparse state and 17,576,000 bytes for the dense reference's padded current-state buffer. Packed storage needs 25% fewer bytes than the same adaptive resident bricks in native format. Both sparse modes also have operator tables, layout caches, maps, next buffers and allocator overhead; these numbers represent state payload rather than process RSS. The 64 dispersed-source fixture peaks at 491,520 packed state bytes. The 64³/96³/128³ sparse three-source measurements visit the same candidate cells regardless of the dense domain size. An additional exact test separates emitters by tens of billions of lattice cells and visits exactly twice the work of the single-emitter fixture.

The largest final adaptive state error across these fixtures is 92/65,535 (0.14% of a full-scale channel), within the requested 512/65,535 bound (0.78%). Exact sparse state equals the dense state. Packing and unpacking cost CPU time, so the native adaptive mode is the faster of the two on this machine. The Praetor transport is also slower than the Rust transport in these fixtures. These measurements are simulation-kernel results. A sustained mobile or GPU frame rate still requires native-device profiling and a renderer budget.

### Volume rendering and precision control

The native example renders the actual simulation field at 800×460 using continuous trilinear sampling, surface intersection against the authored vector geometry, shadows, and a simple state-responsive color/opacity transfer function. It is an experimental visualization. The fixed reference, adaptive and view-focused versions use the same camera, material geometry, events and rendering function.

| Precision policy | State payload at final frame | Max observed normalized state error | Final bound (u16) | Image PSNR vs exact | Mean pixel-channel error (0–255) |
|---|---:|---:|---:|---:|---:|
| Exact | 200,704 B | 0 | 0 | — | 0 |
| Uniform adaptive budget | 82,944 B | 0.0016480 | 504 | 32.14 dB | 2.9158 |
| View-focused local caps | 102,400 B | 0.0013733 | 507 | 36.15 dB | 1.8611 |

[View the rendered comparison](results/index.html). Image metrics are measured from the RGB outputs; the original transport certificate is a channel-state guarantee before rendering. The conservative solver now also has a separate [discrete optical certificate](results/prism/README.md#optical-certificate) that propagates its error envelope into ray radiance. The view-focused policy has reduced observed image error at the cost of additional active payload, with the global bound preserved.

### Next experiments

1. Replace the six-face scalar transport with flux-conservative directional/spectral channels and face-local material transfer operators, using the quadrature weights in the Light Prism framework. Derive a certified local norm for the coupled physical update.
2. Make layout regions stream from disk into a sparse brick atlas; add independently tested refinement/coarsening and regional error envelopes. Frame time should follow visible geometry and active matter separately.
3. Put the checked integer kernels on Metal/WebGPU, including efficient packed lanes and native/packed switching based on measured hardware costs. Use dense parity fixtures and device traces on iPhone and desktop before integrating into Tarn.
4. Use a learned spatial controller to propose admissible weights and render reconstruction parameters through the existing projection boundary. Measure the controller separately. Any controller driven by approximated state will need a bound on how its weight decisions change with state uncertainty. Rendering and image-quality errors need their own certificate or measured tests.

The experiment is a deterministic adaptive operator runtime. Training a 3D generative transformer, a complete radiative/fluid solver, and end-to-end game rendering are subsequent research stages.

## Native Metal rendering follow-up

The operator world now has a measured GPU volume and surface renderer, with
an exact resident GPU-dense transport control, camera-local sparse atlas,
animated light and steam, and a half-resolution volume reconstruction pass.
See the [animated comparison and frame timings](results/metal/index.html) and
[technical benchmark report](results/metal/README.md).
