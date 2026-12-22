# Metal 3D frame experiment

The operator world now renders its live 3D simulation volume directly on the Apple GPU. The renderer samples deposited and transported heat, moisture, light and aerosol in world coordinates, including reactions, and uses that state for volume opacity, emissive/scattering color, rock surface response and water shading. Water waves, rocks and distant ridges are procedural scene geometry and shading. This is an offscreen research scene with a moving camera, not a deployment inside Tarn.

## Four matched pipelines

1. Dense Rust CPU transport, complete padded lattice copied into a shared Metal buffer, full or reconstructed raymarch.
2. Exact sparse Rust transport, crop to the visible GPU brick atlas, same raymarch.
3. Budgeted sparse Rust transport with adaptive precision and native storage, crop to the visible GPU brick atlas, same raymarch.
4. Dense **GPU-resident** Metal transport, deposits applied on the GPU and the two dense state buffers remain resident across frames. This control has no full state upload each frame.

The shader computes the identical fourteen-feature integer operator as the Rust reference. Exact sparse rendering uses the same trilinear interpolation and ray sample positions. Empty interiors can be skipped conservatively until the last-cell interpolation layer. The optional reconstruction pass shades water, rocks and sky at full resolution, raymarches the volume at half width and half height, then depth-reconstructs opacity and scattering. It falls back to full rays at unresolved depth edges. This reconstruction is spatial and deterministic.

We timed synchronous offscreen frames on Apple M4 Max, including deposits, CPU simulation, atlas staging, shared-memory copies, GPU command submission, GPU execution, completion and 8-bit RGBA readback. The measurement excludes initial shader compilation, layout generation, video encoding, display present and any game logic. GPU stages use Metal command-buffer timestamps. The same scene, camera, event sequence and output quality apply to all four modes for each benchmark. Warm up 18 frames, then measure 30 frames in rotating pipeline order. The final source validation and repeated benchmark are recorded separately for reproducibility. The 384³ exact sparse median repeated at 6.19 ms, adaptive at 4.90 ms, GPU resident at 8.08 ms, dense CPU at 500.04 ms. The 128³ and 256³ localized full-quality results also repeated closely. See [repeat-frames.csv](repeat-frames.csv) and [repeat-parity.csv](repeat-parity.csv). These are actual measured frames, rather than projecting FPS from the earlier CPU-only transport result. Dense GPU is a strong matched control, though a production renderer may use additional optimizations such as texture hardware sampling and asynchronous overlap.

## Full-resolution 720p comparison (primary run)

| Domain and activity | Dense CPU (ms) | Dense GPU resident (ms) | Exact sparse (ms) | Adaptive sparse (ms) | CPU time saved (ms) |
|---|---:|---:|---:|---:|---:|
| 128³ localized | 21.84 | 4.35 | 5.18 | 4.90 | 16.94 |
| 128³ busy | 24.47 | 6.84 | 9.30 | 8.34 | 16.13 |
| 256³ localized | 159.18 | 5.27 | 6.49 | 4.86 | 154.32 |
| 384³ localized | 498.00 | 8.03 | 6.14 | 4.88 | 493.12 |

A 60 Hz frame budget is 16.67 ms. The 128³ localized fixture changes from over that budget to an approximately 4.90 ms offscreen rendering pipeline. At 384³, the exact sparse pipeline is also faster than the GPU-resident control (6.14 vs 8.03 ms), with equal output pixels. The adaptive pipeline uses less state and is about 1.65× faster than that GPU control on this larger localized fixture. On smaller or busier domains the GPU dense solver can be faster. The 384³ CPU dense comparison is about 102× at full-frame level. The complete frame includes much more than just the earlier integer stencil, and these ratios depend on world extent and activity.

At 128³ localized, the adaptive half-volume renderer takes about 3.34 ms versus 4.90 ms for adaptive full volume in the same 720p test. GPU-resident dense half-volume takes about 3.34 ms. See the [raw timings](frames.csv), [parity](parity.csv) and [animated comparison](index.html).

## Animation, quality and correctness

The two 180-frame 1280×720 videos render the same six-second scene at 30 frames/s. The exact version and the adaptive reconstructed version run in the sparse-only renderer, which allocates no dense volume or dense material map. Their measured median offscreen frame times including CPU transport and GPU rendering/readback are **5.830 ms** and **3.276 ms** respectively. P95 is 6.494 and 3.823 ms. The pipeline completed the adaptive clip with 23,330,832 bytes of allocated Metal buffer lengths, including full-resolution surface, output and reconstruction scratch buffers. Peak adaptive CPU state payload was 212,992 bytes, excluding maps, scratch and allocator metadata. Video encoding is outside the measured time. There are 180 decoded frames and zero consecutive duplicate frames in the reconstructed clip.

- The dense Metal state and the exact sparse Rust state match every cell of the dense Rust reference in all nine fixtures. Across all 30 measured frames per fixture, the exact sparse and GPU-dense rendered images are pixel-identical to the CPU-dense images at the same render quality. The final adaptive field error is at most 71/65,535, with the propagated bound at or below 512/65,535. The earlier Lean proof bounds the specified integer state update; final rendered-image error is measured separately.
- Over the full animation, the uncompressed reconstructed/adaptive output has RGB RMSE 1.4963/255 and PSNR **44.63 dB** versus full-volume exact. The reconstruction-only comparison on the final matched 720p benchmark frame has PSNR 63.63 dB (dense full versus dense half-volume); combining adaptive precision and half-volume reconstruction produces 46.33 dB on that frame. These are visual errors on this particular scene, not guaranteed image error bounds.
- Adding a second active region displaced by `[8e9, -16e9, 24e9]` lattice cells doubles approximate active-brick count, yet the visible atlas and RGB images match exactly in every frame. The median atlas copy is 204,800 bytes in both cases. The median total frame rises from 4.962 to 5.207 ms; GPU render is 4.548 vs 4.541 ms. The extra local CPU transport costs about 0.23 ms. This tests a view into an open-ended sparse field, with no allocated intermediate volume. See [distant-frames.csv](distant-frames.csv).

The sparse GPU render atlas uploads decoded 16-bit samples for resident visible bricks; the current packing optimization reduces CPU state payload, not the atlas's field payload. The large dense reference uploads a padded 384³ state of roughly 439 MiB per frame in CPU mode; its GPU-resident mode avoids that copy and holds two such buffers. The sparse path has a finite camera-local page table and is independent of the size of the global coordinate space. A native-device test remains necessary for sustained mobile rendering, real game traffic, thermals and display integration.

## Reproduce on macOS

Run from the Boxel worktree root. Metal is selected as an optional feature. `ffmpeg` encodes the comparison videos; the simulation benchmark itself does not require the encoder.

```sh
cargo test --workspace --release --offline
cargo test -p boxel-operator-world --release --features praetor,metal-preview --offline
cargo run -p boxel-operator-world --release --features metal-preview --example metal_scene --offline -- /tmp/boxel-metal-output bench
cargo run -p boxel-operator-world --release --features metal-preview --example metal_scene --offline -- /tmp/boxel-metal-output video
cargo run -p boxel-operator-world --release --features metal-preview --example metal_scene --offline -- /tmp/boxel-metal-output distant
```

The experimental renderer uses a Rust scheduler with a native Metal GPU pipeline. The existing Praetor backend can be selected alongside `metal-preview` for the simulation, with the same renderer and reference checks. The Praetor/Metal 64³ smoke replay also matched dense state and exact pixels in full and reconstructed volume modes. The research scene does not alter the Tarn release.
