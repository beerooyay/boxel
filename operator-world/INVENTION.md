# Prism

## A persistent learned operator engine for physical worlds

**RB Labs — technical invention disclosure, 22 December 2026**

Research record 0.2. Companion to the [mathematical specification](PRISM.md) and [executable research crate](README.md). Prism is the standalone project name. This dated record establishes the research design, implementation status and candidate technical claims for evaluation. Public disclosure, name clearance and a formal claims review remain open.

### Abstract

Prism represents a three-dimensional world as a persistent spatial field of material-conditioned operators, vector geometry, typed physical quantities, optical state and numerical error bounds. A learned spatial controller proposes constitutive operators and detail budgets. Mathematical admissibility constraints turn proposals into compact executable laws for high-throughput computation. Shared transfers preserve accounted physical quantities. An adaptive representation retains information according to a declared error budget, with a residual ledger preserving conserved totals. Optical operators translate matter state to directional energy exchange and camera-space radiance with a discrete error envelope. A world-conditioned temporal neural renderer extends the appearance of the physical scene using its geometry, materials, motion and lighting. Compute scales with the active dependency graph and rendering workload, subject to the extent and complexity of physical activity.

### 1. The computational object

Prism extends Blaize Rouyea and Corey Bourgeois's certified-locality research, Corey's August 2026 *Light Prism Voxel: A Matter-Conditioned Local Operator Framework for Anisotropic Radiative Transport*, and the Shave/Crisp bitplane architecture developed in Iota. The 3D operator-world, native flux and Metal experiments establish the initial executable research record.

Each spatial cell or region carries a contract.

| Component | Contract |
|---|---|
| Address and shape | Integer world address, scale, vector geometry references and material identities |
| State | Units and bounds for mass, momentum, energy, constituent masses and optical degrees of freedom |
| Operator | Versioned executable law and admissible parameter block |
| Precision | Retained bitplanes, conservative residual ledger and carried error envelope |
| Dependencies | Declared physical neighbors, wider contextual tokens and external events |
| Appearance | Persistent spatial features, view-dependent radiance and rendering uncertainty |

Attention supplies a general mechanism for reasoning over tokens. Prism uses that capability to condition the laws of a world, with the laws executed by a compact numerical runtime. Matter may change phase, mix with neighboring material and participate in different optical interactions. Learned coefficients for operator selection and detail allocation can change over time while the physical admissibility contract is maintained.

### 2. General architecture

Let $X_t$ denote a typed world state, $G_t$ its region and dependency graph, $C_\theta$ a trainable contextual controller, $P$ a projection onto admissible coefficients, $F$ the physical execution step, and $S_\pi$ the precision representation chosen by policy $\pi$. With versioned source/event inputs $u_t$, the proposed update is

$$
W_t=P(C_\theta(\widehat X_t,G_t,u_t)),\qquad
\widehat X_{t+1}=S_{\pi_t}(F(\widehat X_t,W_t,u_t)).
$$

Shared face fluxes cancel in the global balance. The projection constrains learned closures to their admissible domains. The precision policy propagates a reference-relative error certificate and accounts for discarded spatial residuals. Dependence of W on approximate state introduces a coefficient-sensitivity term. Enlarging the controller's context enlarges the dependency graph. The complete learned controller remains a proposed implementation.

A continuous constitutive rule over a bounded local feature domain can be approximated by progressively richer basis functions. The current piecewise-linear scalar law illustrates this principle with 16 slopes, conservation and nonexpansiveness. More complex anisotropic, reactive and velocity-dependent laws need their own admissible families and approximation studies. Approximation quality, physical completeness and expressivity remain measurable research questions.

For a fixed-point reference X and approximation $\widehat X$, a sufficient single-step inequality is

$$
e_{t+1}\le L_t e_t+M_t\Delta W_t+\eta_t.
$$

Here $e_t$ bounds state error, $L_t$ bounds sensitivity of the fixed operator, $M_t\Delta W_t$ accounts for coefficient divergence in consistent units, and $\eta_t$ accounts for new quantization or omission. The implemented scalar family has $L_t\le1$ for a fixed parameter schedule. General control-dependent physics requires derived values of $L_t$ and $M_t$.

A ray query consumes geometry and optical state. The implemented optical interval maps bounded state to bounded discrete radiance. This supplies a numerical quality signal for allocation decisions.

$$
B_r=[L_r^-,L_r^+],\qquad \operatorname{width}(B_r)=L_r^+-L_r^-.
$$

The proposed scheduler can minimize total work and storage subject to physical-state uncertainty, quantity conservation and per-view tolerances. It can retain higher precision where important future physical events have large influence cones or where optical uncertainty exceeds a rendering budget. Multiple views share the same authoritative state.

### 3. Native runtime

The intended engine has five cooperating components.

1. A persistent spatial field for typed quantities, vector geometry and topology.
2. A contextual operator controller with admissibility projection.
3. Native face transfers, reactions and precision accounting.
4. A physical renderer querying geometry and optical state, including ray intervals for supported operations.
5. A learned temporal appearance decoder conditioned on the persistent field and the physical render.

The execution ABI exposes contiguous arrays of brick coordinates, state planes, typed parameters, material IDs, active faces and boundary events. Operator versions and physical time use deterministic replay identifiers. CPU and GPU kernels consume the same numerical contract. Native CPU execution uses Rust/Praetor with C differential controls. GPU execution targets Metal and subsequently a portable backend. Operator projection and parameter updates are amortized across regions or scheduled change events. Kernel compilation, memory movement, topology maintenance, neural inference and display presentation each have performance counters.

### 4. Candidate contributions and prior systems

The proposed contribution is the coupling of these mechanisms around a persistent authoritative operator field. Each item needs an independent ablation and broader literature and claims review.

| Research claim to test | Existing foundation | Discriminating experiment |
|---|---|---|
| Certified locality over learned physical operators | Diffusion locality, conservative numerical schemes and neural flux solvers | Compare dense, exact sparse and budgeted sparse executions, then vary the context and prove the additional error term. |
| Conservation-preserving precision allocation over active spatial fields | Bitplane encoding, adaptive grids and VDB compression | Match physical and rendered error under competing encodings, counting memory, transfers and active-support expansion. |
| Joint physical and optical uncertainty for precision allocation | Radiative transfer and adaptive volume rendering | Compare field-only, view-only and joint interval policies across camera and light changes. |
| Persistent optical features for a causal learned renderer | Neural radiance caching and 3D-guided generative rendering | Train matched model budgets with screen-space inputs and additional spatial-state features. Evaluate cross-view, temporal and material fidelity on held-out scenes. |
| A native interface for the combined pipeline | Sparse GPU simulation and compiled numerical kernels | Measure complete latency and memory against optimized sparse GPU and conventional rendering baselines, including phone thermals. |

Martel generates persistent 3D scenes using spatial hierarchy and finer content. VDB/NanoVDB provide sophisticated sparse storage. Dynamic GPU NanoVDB adds GPU-native topology changes and voxel-sequential stencil operations. These are architectural baselines for Prism. [Martel](https://arxiv.org/abs/2612.35454) · [Dynamic GPU NanoVDB](https://research.nvidia.com/labs/prl/publication/sifakis2026dynamic/) · [Hierarchically compressed GPU VDB rendering](https://arxiv.org/abs/2504.04564)

The original Transformer demonstrates attention as a flexible learned computation. Conservative neural PDE systems incorporate structural conservation and learned constitutive functions. Prism's research concerns the joint treatment of shared transfers, quantized precision, locality certificates, ray uncertainty and native scheduling. [Transformer](https://arxiv.org/abs/1706.03762) · [Flux Neural Operator](https://arxiv.org/abs/2605.05488) · [FluxGNN](https://www.kz.tsukuba.ac.jp/~mitsume/publications/graph-neural-pde-solvers-with-conservation-and-similarity-equivariance?lang=en)

NVIDIA's DLSS 5 demonstrates 3D-guided real-time appearance enhancement using engine-derived imagery, motion/history and authored controls. Neural radiance caching learns spatial light transport. Prism proposes a per-world physical feature interface and a causal, compact neural appearance decoder that work together with its precision-aware physical base renderer. [DLSS 5](https://research.nvidia.com/labs/adlr/DLSS5/) · [Neural radiance caching](https://arxiv.org/abs/2106.12372)

### 5. Hyperrealism research program

The objective is material-specific fidelity under dynamic interaction.

- **Water and ice** — thermally and mechanically coupled flow, a refractive surface, absorption, directional scattering, wave normals, foam, spray and wet terrain.
- **Atmosphere, steam, smoke and fire** — velocity, constituents, temperature, extinction, emission, scattering, light coupling and buoyancy.
- **Land and vegetation** — coherent terrain geometry, multiscale surface materials, wetness, subsurface leaf scattering, directional wind and contact response.
- **Characters** — authored silhouettes, skeletal motion and carefully preserved material and facial features across view changes.

The appearance module receives physically rendered HDR imagery, depth, normals, material/instance IDs, roughness, direct and indirect light, optical thickness, motion, disocclusion flags, artist controls and persistent spatial features. It predicts high-frequency appearance or calibrated material/light residuals with a valid-history confidence gate. Training data can come from high-quality offline scene rendering, calibrated material imagery and physically matched low-cost frames. A small causal decoder with fused quantized inference is the first hardware target.

Training must hold out entire scenes, materials, lighting configurations and camera paths. Evaluation includes water-surface stability, moving shadows, visibility changes, fine foliage and material preservation. The physical replay enables testing against consistent high-quality references. The discrete radiance certificate covers the base compositor. Certification of a learned appearance output remains an open research question.

### 6. Evidence and milestones

| Evidence | Measurement |
|---|---|
| Sparse simulation | 21–165× Rust dense-to-native-sparse step ratio on the three-source 64³–128³ fixtures |
| Full 384³ Metal scene | 4.88 ms adaptive sparse vs 8.03 ms resident dense GPU, localized activity |
| 720p animation | 3.276 ms median reconstructed vs 5.830 ms exact full-volume, 44.631 dB PSNR |
| Compiled scalar operator | 0.710 ms Praetor vs 0.687 ms C for one million pair operations |
| Learned scalar curve | 49.7× lower held-out MAE compared with a fitted constant Q8 slope on a synthetic nonlinear law |
| Passive optics | Lean-checked transfer budget and tested conservation of incident counts |
| Discrete optical certificate | 2,304 of 2,304 RGB rays enclosed for each of three field-precision budgets |

The first three measurements concern the original 3D operator and Metal renderer. The conservative learned flux, passive angular transfer and certified ray compositor are separate experiments. The optical result covers a discrete homogeneous-segment renderer. The system is currently experimental.

1. Integrate conservative transport and the optical certificate into the Metal pipeline. Implement local certificates, support-aware precision and deterministic cross-brick scheduling.
2. Add moving sources, density/velocity coupling, physically calibrated liquid flow, heat and phase changes. Build matched GPU sparse references and continuous convergence fixtures.
3. Train the context controller on reference physical trajectories. Export admissible native laws and measure inference overhead, accuracy and certificate propagation.
4. Capture animated reference scenes and train the independent temporal appearance module with matched compute budgets.
5. Integrate a development mode into Tarn for end-to-end evaluation, including sustained 60 Hz input and presentation, memory limits, phone thermals and variable scene activity.

The success criterion is a complete scene with demonstrable physical fidelity, consistent high-quality appearance and competitive sustained frame times on the actual device.
