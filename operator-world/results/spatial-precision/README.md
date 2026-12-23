# Prism — exact physical world memory

**RB Labs research note · 23 December 2026 · Apple M4 Max**

## Abstract

Persistent 3D worlds must retain spatial state across actions, time and camera motion. A compact representation is especially valuable when many regions are active, and its approximation errors can affect both future simulation and camera-space appearance. We study exact adaptive significant-bit encoding, support-preserving conservative residual redistribution, and numerical error certificates localized to finite causal influence within Prism.

On five synthetic four-channel conservative transport workloads over two horizons, the exact encoding reduced final numerical state payload by 2.64–6.53× relative to the same uncompressed sparse-brick solver, with identical sampled integer states and image outputs. Independent Blender Mantaflow snapshots gave 3.78–6.40× state-payload reduction after a declared fixed-point conversion. A Metal renderer consuming the same compact state via an active-window GPU decoding pass reduced uploaded atlas data by 3.01–4.35× while maintaining pixel parity on 192 paired 720p frames. GPU rendering time remained comparable to the native sparse renderer. CPU encoding increased complete offscreen frame time. The approximate methods maintained tested error envelopes, with tighter spatial certificates on short-horizon localized scenes and diminished gains on long-horizon or distributed activity.

![Recorded comparisons](prism-evidence.png)

This is a constrained experimental contribution to the wider [Prism architecture](../../PRISM.md). The system uses integer transport and deterministic optical compositing. The learned world controller and neural appearance decoder are subsequent research milestones.

## 1. Why now?

On 23 December 2026 the unfiltered 30-day alphaXiv Hot feed placed Martel at rank 2 and DMap at rank 8. Our topic search also surfaced *Beyond Pixel Histories*, *HY-World 2.0*, *L3G-World*, and *Hybrid Particle-Voxel Dynamics*. There is substantial interest in explicit, persistent spatial memory and interactive 3D models. Martel generates a hierarchical geometry and appearance representation from an image. Hybrid Particle-Voxel Dynamics predicts action-conditioned latents and renders spatially aligned observations. An efficient physical-state substrate could complement these approaches. [Martel](https://www.alphaxiv.org/abs/2612.35454) · [DMap](https://www.alphaxiv.org/abs/2612.35478) · [L3G-World](https://www.alphaxiv.org/abs/2610.40614) · [Hybrid Particle-Voxel Dynamics](https://www.alphaxiv.org/abs/2611.04492)

Sparse volumetric representation, bit packing and GPU decompression are established techniques. Related systems include NanoVDB, dynamic GPU NanoVDB, hierarchical compressed VDB rendering, ZFP compressed arrays and NeuralVDB. Our testable contribution concerns the integration of exact numerical memory, support-preserving conservative approximation, locally certified state uncertainty and optical-query execution for a persistent operator field. Independent evaluations against those optimized spatial systems remain necessary. [NanoVDB](https://research.nvidia.com/labs/prl/nanovdb/nanovdb2021.pdf) · [Dynamic GPU NanoVDB](https://arxiv.org/abs/2611.08665) · [Compressed VDB rendering](https://arxiv.org/abs/2504.04564) · [ZFP compressed arrays](https://doi.org/10.1177/10943420241284023)

## 2. Exact and approximate representations

### Exact variable-width encoding

A resident 8³ brick contains 512 cells with four unsigned 16-bit fields. Partition the values into 32 spatial channel slices of 64 samples. Let $m=\min_i x_i$, $M=\max_i x_i$. Define $w=\lceil\log_2(M-m+1)\rceil$, with $w=0$ for a constant slice. Store the base $m$ and fixed-width digits $d_i=x_i-m$. Because $0\le d_i<2^w$ whenever $w>0$, reconstruction $x_i=m+d_i$ is exact.

For sparse slices, store a 64-bit nonzero mask, the minimum positive value, and only positive digits. A sample can be located by the population count of mask bits preceding its cell. Select the smaller exact representation per slice. Thirty-two 16-bit offsets enable random access. A brick falls back to raw storage when its encoded payload would be larger. CPU execution packs and unpacks sequential 64-bit words, while random access extracts a single digit directly.

This representation preserves every bit of the declared integer state, including zeros and total quantities. The numerical precision budget remains available for approximation in workloads that need it.

### Support-preserving conservative approximation

An earlier conservative Shave representation retained upper bitplanes and redistributed the low-bit total across every cell in a channel. This can seed previously empty cells. Let Q be the quantization step, $t_i=x_i\bmod Q$, $P=\{i:t_i>0\}$, $n=|P|$, and $R=\sum_{i\in P}t_i$.

For $n>0$, assign each cell in P a tail of $\lfloor R/n\rfloor$ plus one for the first $R\bmod n$ cells in deterministic order. Cells outside P receive zero. Since $n\le R\le n(Q-1)$, all restored positive tails remain in [1,Q−1] and their sum is R. The per-cell tail error is at most Q−1. This preserves exact zero/nonzero support **at compression time** and conserves the total. Approximate subsequent dynamics can still develop different supports from the exact reference. The support masks cost 256 bytes per brick plus 16 bytes for per-channel quotient/remainder data. Raw full-precision storage is selected when the bitplane saving cannot pay this additional metadata.

### Spatial error history

Let $\epsilon_{\tau,b}$ be the maximum measured compression perturbation inside brick b after step $\tau$. The six face matchings of each subsequent complete step are nonexpansive under the fixed operator schedule and can propagate dependence by at most two cells along each axis. Identical saturating deposits are also nonexpansive. The carried global error is the sum of maximum per-step compression losses. A sharper spatial upper bound is

$$
E_t(p)=\sum_{\tau\le t}\max_{b:\,\operatorname{dist}_\infty(p,b)\le 2(t-\tau)}
\epsilon_{\tau,b}
$$

with maximum over an empty set equal to zero. Unrolling the nonexpansive local dependency relation gives this sum of causal layer maxima. The implementation stores loss-bearing brick coordinates and maxima and rasterizes expanded support into a requested finite window. This avoids charging physically unreachable regions with unrelated compression losses. It can overestimate error substantially after enough time has elapsed for the cones to overlap. Optical intervals compose this bound through the discrete homogeneous-segment ray model described in [§4.2 of the Prism specification](../../PRISM.md). The production-style Metal scene has pixel parity tests for exact encoding but does not implement the approximate optical interval certificate.

[Lean proof](../../proof/SpatialPrecision.lean) checks minimum-relative reconstruction, integer digit extraction, support-ledger bounds and conservation, causal interval extension and the maximum/sum inequality. Earlier proofs establish admissibility of the pair operator and bounds of the discrete optical blend. All are checked without admitted theorems. Correspondence of the Rust and Metal implementations is validated experimentally.

## 3. Matched transport experiments

The domain used for sampling and camera queries is 64³, with all solver modes using the same sparse topology, conservative flux laws and initial sources. Each closed-world run performs 8 or 16 six-matching steps. Workload families are clouds, separated sources including a distant source at coordinate 1,000,000, filaments, distributed impulses and a dense randomized patch. Held-out seeds 11–15 change placement, material strengths and the flux slopes. Two precision budgets (64 and 512 integer counts), two optical-extinction settings (100 and 512), and all three axis-aligned cameras are evaluated. The exact compact and exact native solvers repeat in both budget runs because the approximate solvers are the experimental variable.

Four storage modes are compared. Exact native is the sparse full-precision control. Exact compact uses significant-bit encoding. Uniform and support-preserving ledgers both retain the same global error accounting and optionally query local certificates. Execution order rotates over time. Every mode preserves the closed-system channel totals. At the end of each run every sample in the camera window is compared with the exact reference.

| 16-step workload | Final state payload reduction, median | Compact / native CPU step time, median |
|---|---:|---:|
| Cloud | 3.35× | 1.40× |
| Separated | 4.96× | 1.36× |
| Filament | 5.16× | 1.36× |
| Distributed | 5.76× | 1.33× |
| Dense patch | 2.70× | 1.41× |

Across both horizons the exact mode reduced final state payload by 2.64–6.53×. All exact-compact radiance comparisons have zero numerical error. All approximate ray comparisons fell inside the predicted intervals. There are 14,745,600 recorded ray comparisons, including 9,830,400 approximate interval comparisons and 2,457,600 exact-compact comparisons. These counts include repeated budgets and multiple rendering conditions. State payload includes the stored numerical data, codec indexes and residual metadata. Timing includes field decoding, all physical exchanges, allocation and re-encoding. It excludes optical sampling and GPU rendering. Peak reported payload is the post-step resident payload plus allocated loss-history vectors. It excludes temporary fully decoded working state, map nodes and allocator overhead.

The support-aware ledger is beneficial primarily relative to uniform redistribution. At 8 steps and tolerance 512 the dense-patch median peak payload was 2.06× exact-native for uniform redistribution and 1.05× exact-native for support-aware redistribution. It was 1.98× and 1.53×, respectively, for the separated case. The approximate modes often still allocate more memory than the exact compact mode, especially when their global error budgets are consumed.

For the higher-extinction setting and budget 512, the uniform global optical interval certified zero rays to a width of 1% of one normalized radiance unit in the filament fixture after eight steps. The support-aware local interval certified a median 4,720 of 12,288 rays to this width. At sixteen steps the benefit largely disappeared because the expanding cones cover the query window. Distributed activity had only 60 such rays at eight steps. This establishes a finite-horizon locality benefit and identifies a need for sharper weighted dependency certificates.

## 4. Independent solver and generic compression controls

Blender 5.1.0's Mantaflow solver bakes a moving smoke/fire inflow for 32 frames in a 48³ gas domain. Four snapshots are exported as density, signed heat, flame and velocity magnitude. Each channel uses a fixed scale across the sequence (1, 4, 1, 64). Signed heat uses zigzag codes so zero stays zero. No exported values exceeded their declared scales. The conversion rounds floating-point quantities to normalized integer counts and is itself an approximation. The codec roundtrip is lossless **after** this declared conversion. Every one of 1,769,472 integer samples is verified against the bake export. The imported field totals also agree.

| Mantaflow frame | Native state payload | Compact state payload | Reduction | Differing values |
|---|---:|---:|---:|---:|
| 8 | 888,192 B | 138,731 B | 6.40× | 0 |
| 16 | 888,192 B | 174,142 B | 5.10× | 0 |
| 24 | 888,192 B | 206,236 B | 4.31× | 0 |
| 32 | 888,192 B | 234,799 B | 3.78× | 0 |

The [external export script](mantaflow.py), [declared ranges and hashes](mantaflow-inputs.json) and [raw results](mantaflow.csv) make the external check reproducible. [Blender's fluid domain API](https://docs.blender.org/api/5.1/bpy.types.FluidDomainSettings.html) exposes the underlying grids. This test checks compressed memory on a separate simulator's results. It does not measure Prism's ability to reproduce the Mantaflow dynamics.

We also compare native sparse atlas payload with a simple occupancy-mask/u16 encoder and blockwise LZ4 and Zstd level 1. For each generic compressor, choose the smaller of channel-planar and interleaved layouts and raw storage per brick, with a four-byte directory entry and one-byte mode. All decompression calls are checked for exact roundtrip. Atlas page metadata is included. The generic codecs can decode individual bricks, while Prism can also read an individual value directly.

Across 25 held-out snapshots at 16 steps, Prism's median atlas size is 4.60× smaller than native, 1.53× smaller than the mask baseline and 1.25× smaller than LZ4. Zstd level 1 is typically slightly more compact (median Prism/Zstd ratio about 1.07). For the external Mantaflow snapshots, Prism's atlas sizes are within 8% of Zstd level 1, and smaller than the tested LZ4 representation. We measured storage for the generic codecs rather than comparing differently optimized language/library timing paths. Native ZFP and VDB implementations are important additional controls.

## 5. GPU rendering

The existing Metal surface and volume renderer is evaluated on the same 64³ camera window for three 32-frame moving-source fixtures, at 1280×720. There are full-resolution and half-volume reconstruction modes. Each uses declared identical camera paths and physical events. Native uses the original sparse atlas. Direct compact reads variable-width records inside every voxel query. Cached compact uploads the same records, unpacks each active brick once into a GPU working buffer, relocates the page table, and uses the native trilinear renderer.

Both compressed paths produce exactly the native RGBA output on all 192 paired renders at 720p, or 176,947,200 compared pixels per path. The direct path is far slower because it redundantly decodes each trilinear footprint. The cached path retains low rendering latency. All three paths execute the corresponding CPU simulation and staging. Reported complete offscreen time includes GPU upload, decoding where applicable, shading, synchronization and readback. The first five frames are excluded from timings. Image parity covers every frame.

| Workload, full volume | Native upload | Compact upload | Native complete median | Compact cached median | Compact cached P95 |
|---|---:|---:|---:|---:|---:|
| Local | 509,952 B | 145,504 B | 8.14 ms | 8.59 ms | 10.04 ms |
| Busy | 886,784 B | 295,016 B | 11.60 ms | 12.38 ms | 14.10 ms |
| Thin | 374,784 B | 86,148 B | 6.94 ms | 7.23 ms | 7.92 ms |

The cached GPU render pass medians were 6.67, 9.06 and 5.70 ms for the three full-volume workloads. The separate unpack dispatch was approximately 0.010–0.014 ms measured using Metal command-buffer timestamps. CPU compression remained the main overhead. For the half-volume mode, complete cached medians were 4.98, 7.11 and 4.13 ms. The cached path reduces upload and resident CPU state payload. It additionally allocates a decoded GPU atlas, so total live GPU buffer capacity is modestly higher than native in this test. The direct path can retain only compressed records on-device but its computation cost makes it impractical here. A streaming camera cache with reuse across frames is the next GPU optimization.

These timings are offscreen frame measurements on one M4 Max. They exclude the full Tarn game, display presentation and mobile thermal constraints. The existing dense, sparse and half-volume rendering smoke checks continue to pass.

## 6. Research direction and remaining work

The strongest established result is exact physical-state compression competitive with generic block compressibility, coupled to a GPU render path that retains image parity and near-native shading latency. The hypothesis is that an explicit physical world can retain a compact, directly addressable memory substrate with known numerical behavior, allowing learned material operators and appearance inference to operate over persistent state.

The next publication-quality experiments need longer and more complex material trajectories, optimized VDB/ZFP controls, measured end-to-end memory including temporary active state, CPU encode optimizations and a streamed GPU working-set cache. A learned operator or latent appearance model could then consume the same field and demonstrate what the representation contributes to learned-world accuracy and latency. The current results establish the numerical prototype and motivate those experiments. They remain insufficient to claim general superiority over modern spatial systems, or a trained generative world model.

## 7. Replay

From the repository root:

    cargo test --workspace --release --offline
    cargo test -p boxel-operator-world --release --offline --features praetor,metal-preview
    ~/hunter/build/lean-toolchain/lean-4.35.0-darwin_aarch64/bin/lean operator-world/proof/SpatialPrecision.lean
    cargo run -p boxel-operator-world --release --offline --example spatial_precision -- 11 5 16 /tmp/prism-heldout-snapshots
    cargo run -p boxel-operator-world --release --offline --example spatial_precision -- 11 5 8
    python3 operator-world/results/spatial-precision/compare_codecs.py /tmp/prism-heldout-snapshots
    /Applications/Blender.app/Contents/MacOS/Blender -b -t 4 --python operator-world/results/spatial-precision/mantaflow.py -- /tmp/prism-manta
    cargo run -p boxel-operator-world --release --offline --example external_volume -- /tmp/prism-manta /tmp/prism-manta-snapshots 48
    python3 operator-world/results/spatial-precision/compare_codecs.py /tmp/prism-manta-snapshots
    cargo run -p boxel-operator-world --release --offline --features metal-preview --example compact_metal -- /tmp/prism-720p 1280 720

[16-step raw trials](held-out-final.csv) · [8-step raw trials](held-out-short.csv) · [Generic codec controls](generic-codecs.csv) · [Mantaflow codec controls](mantaflow-codecs.csv) · [720p frame traces](metal-720p.csv) · [540p frame traces](metal-540p.csv) · [Legacy GPU parity](legacy-metal-parity.csv).
