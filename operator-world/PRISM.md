# Prism

**A research architecture for learned, conservative, persistent 3D worlds and physically guided neural rendering**

Research specification, revision 0.3 · 23 December 2026 · RB Labs

**Experimental addendum.** [Learned futures](results/branches/README.md) tests a separate action-conditioned density model on Prism checkpoints. Its query replay theorem concerns equality with a full network rollout. The learned density rule has no conservation projection.

Prism is the standalone name of RB Labs’ three-dimensional operator-world architecture. It develops Blaize Rouyea and Corey Bourgeois's certified-locality work, Bourgeois's *Light Prism Voxel: A Matter-Conditioned Local Operator Framework for Anisotropic Radiative Transport* (August 2026), and Iota's Shave/Crisp representation into a unified simulation and rendering architecture. This specification describes both the executable implementation and its research direction.

## 1. The computational object

Let Ω be a domain with cells indexed by integer coordinates and a common length scale h. The persistent state of a cell consists of quantities and descriptors:

$$
X_i=(m_i,\mathbf p_i,E_i,\mathbf Y_i,L_i(\lambda,\omega),M_i,\mathbf z_i).
$$

Here m is mass, p is momentum, E is total energy, Y stores constituent masses, L represents angular/spectral radiance, M is material and geometry metadata, and z represents optional learned latent features. A field of typed cell states, material operators and explicit source events is the authoritative world. All quantities have declared units, ranges, discretization and ownership. For example, a mass state in kilograms per cell changes resolution through summation, while density in kilograms per cubic metre changes through a volume-weighted average.

A cell references a small operator program or parameter block. Operators consume neighbors, vector geometry, material and the physical time step. The engine schedules them by active support and declared information dependencies. The current implementation stores four normalized 16-bit channels and material-conditioned 14-feature integer operators. The general state above is a target ABI, with momentum, constituent mass and spatial angular radiance awaiting implementation. A passive angular energy primitive and bounded ray compositor now have standalone implementations.

### 1.1. The hierarchy

- **Regions** hold compact vector records, material definitions, spatial bounds and resolved detail references. A region can exist without resident dense matter.
- **Bricks** hold bitplane-packed values and residual ledgers for 8³ cells. Bricks and regions are the unit of storage, scheduling and transfer.
- **Faces** own shared transfers. Each physical exchange is evaluated once; its two endpoints receive opposite signed increments. Bricks exchange halos or boundary fluxes across their borders.
- **Rays** query world-space geometry and fields at the appropriate scale. Surface, emission, attenuation and motion inputs come from the same spatial state.

Analytic vector shapes use continuous positions and orientations, bounding tests and adaptive tessellation. This already supports arbitrarily oriented capsules and cubic Bézier paths. Domain addressing is sparse and independent of the active world extent. A large domain may contain extensive active matter, in which case its work and memory grow accordingly. The target scheduler should persist remote active state across visibility changes, with time-step and precision decisions based on physical influence, rather than treating visibility as physical existence.

Martel provides a useful example of hierarchical 3D layout and detail. VDB/NanoVDB establish sparse volumetric data structures and GPU access. Dynamic GPU NanoVDB also implements topology changes and efficient sparse stencil processing. Prism combines its hierarchy with explicitly scheduled operators, compressed physical state and a carried numerical certificate. [Martel](https://arxiv.org/abs/2612.35454) · [NanoVDB](https://research.nvidia.com/labs/prl/publication/nanovdb/) · [Dynamic GPU NanoVDB](https://research.nvidia.com/labs/prl/publication/sifakis2026dynamic/) · [VDB](https://www.museth.org/Ken/OpenVDB_files/Museth_TOG13.pdf)

## 2. Physics as constrained computation

### 2.1. Conservation at a face

For a finite-volume quantity U with integral Uᵢ over cell i, the discrete conservation law is

$$
U_i^{n+1}=U_i^n -\Delta t\sum_{f\in\partial i} A_f\widehat F_{i,f} + \Delta t\,S_i.
$$

A is face area, F is flux density and S is the integrated source rate. The shared flux obeys Fᵢⱼ = −Fⱼᵢ for opposite face normals. Summing the update over a closed mesh cancels interior exchanges and leaves only known boundary and source terms. In a full fluid solver this applies separately to mass and the components of momentum and energy with the correct fluxes and sources. The equations for an inviscid gas, for instance, are

$$
\partial_t \rho + \nabla\cdot(\rho\mathbf v)=0,\qquad
\partial_t(\rho\mathbf v)+\nabla\cdot(\rho\mathbf v\otimes\mathbf v+pI)=\rho\mathbf g,
$$
$$
\partial_t E+\nabla\cdot((E+p)\mathbf v)=\rho\mathbf g\cdot\mathbf v+Q.
$$

Constitutive relations close the physics (e.g. equation of state, viscosity, and heat flux −κ∇T). Water requires an appropriate incompressible or compressible liquid discretization, free-surface handling and pressure treatment. Fire requires species, reaction rates, temperature, buoyancy, radiation and fuel/oxygen bookkeeping. Earth fracture requires stress, contact and material failure. Each family needs its own consistency, positivity and stability analysis. A learned closure may propose coefficients within those relations. Their dimensional units and conservation identities remain explicit.

### 2.2. Implemented conservative learned primitive

The first new solver exchanges a nonnegative scalar quantity along a matched pair via a learned function of the gradient. Its domain is 16-bit unsigned integer cell contents, with a separately declared physical scale for each channel once calibrated. Let a,b be its endpoints, d = a−b, and q be an odd signed flux magnitude determined by 16 piecewise-linear slopes. We compute

$$
a'=a-q(d),\quad b'=b+q(d),\qquad a'+b'=a+b.
$$

For d ≥ 0, let k = floor(d/4096), r = d mod 4096, and choose integer slopes sₖ∈[0,128]. The implemented arithmetic is

$$
q(d)=16\sum_{j<k}s_j+\left\lfloor\frac{s_k r}{256}\right\rfloor,\qquad q(-d)=-q(d).
$$

The slopes are obtained by box-constrained least squares. Each successive segment begins at its predecessor's endpoint. Its discrete increments are 0 or 1 and |q(d)|≤|d|/2. Hence the endpoints stay within their original extrema, and the map is monotone in both inputs. Simultaneous translation of both inputs translates both outputs by the same amount. Thus if each input is perturbed by at most ε, monotonicity bounds each output between the unperturbed output ±ε. This establishes ℓ∞ nonexpansiveness. Across the lattice, six disjoint face matchings (even and odd on each of three axes) compose these maps. The support advances locally with each matching. Matching order is fixed for deterministic replay. The splitting introduces directional/time discretization error in a continuous PDE interpretation; that error requires independent convergence and isotropy measurements.

The law approximates gradient-dependent scalar transport. It is a real fitted operator with exact integer exchange, and can serve as one constitutive primitive for diffusion and heat transfer. Full velocity-dependent advection, pressure forces, combustion and optical energy transfer require the typed multi-channel operators above.

The Lean proof in [`proof/Conservation.lean`](proof/Conservation.lean) establishes the pair conservation identity, nonexpansive pair map under its admissibility condition, integer slope increment and segment boundary arithmetic, plus the residual ledger identities below. Native tests enumerate every possible gradient and compare the sparse solver to an independent dense lattice scheduler.

### 2.3. Conservative Shave and the Crisp byte

Let Q=2^(8−k) where k is the number of retained low-byte planes. Split each sample uᵢ into its retained multiple vᵢ of Q and tail tᵢ∈[0,Q−1]. Store the retained planes and, for each conserved channel of a brick with N cells, the integer ledger R=Σtᵢ. At decode, assign R div N to each cell and one additional count to the first R mod N cells in fixed order. The restoration satisfies

$$
\sum_i \widetilde u_i=\sum_i u_i,\quad |\widetilde u_i-u_i|\le Q-1.
$$

For N=512, the maximum tail ledger is 130,560, fitting in 17 bits. Four 32-bit ledgers add 16 bytes per brick. Keeping only the upper byte reduces the 4,096-byte numerical payload to 2,064 bytes (49.6% reduction). This excludes object metadata, temporary unpacked buffers and allocator overhead. Full keep retains every sample exactly.

The split retains global quantity while moving small amounts inside the brick during restoration. For a nonexpansive operator with a fixed parameter schedule, a carried error bound evolves as eₙ₊₁≤eₙ+maxᵢ|δᵢ|. The implementation chooses the keep level within the remaining bound and measures the local loss. In a closed system it preserves totals through exchange and compression. Saturating deposits report the accepted amount explicitly, and exact and approximate runs can accept different totals at saturation. Because loss can accumulate even without change in total, the policy eventually requires full precision unless a tighter contraction certificate, authoritative checkpoint or physical error reset is available. A packed cell is an approximation; storing R alone cannot recover its exact original spatial distribution.

The follow-up implements two additional representation modes. Support-aware redistribution preserves the set of positive tails at compression time, with exact totals and the earlier tail-error guarantee. A separate exact significant-bit codec selects dense or occupancy-indexed minimum-relative integer codes per 64-value spatial channel slice, preserving every numerical bit. Across synthetic held-out scenarios this exact encoding reduces state payload by 2.64–6.53×, and on independent quantized Mantaflow fields by 3.78–6.40×. It adds CPU encoding overhead, with direct GPU queries or a decoded active-window cache available for rendering. [Exact physical world memory study](results/spatial-precision/README.md)

### 2.4. Passive optical transport

Corey Bourgeois's optical framework represents a material-dependent transfer between angular/spectral bins:

$$
\mathbf L^+=K(M,\rho,T,\mathbf Y)\mathbf L^-+\mathbf e.
$$

For passive material, K is nonnegative and every weighted column sum is bounded by its incident-energy weight. Choose nonnegative raw entries, normalize each column to its allowed energy budget and retain an explicit absorption/escape term. If L represents spectral radiance, the weights include the proper angular, spectral, area and projection factors needed to measure energy flux. This gives passivity in the discretized optical model; reciprocity, phase function normalization and angular accuracy require further constraints. For a coupled matter/light operator, absorbed radiative energy is credited to matter and thermally emitted energy debited, with external light tracked at the boundaries. The fully coupled solver must account for mass, momentum and energy independently, with appropriate fixed-point ranges.

### 2.5. Implemented angular energy operator

In the implementation, the angular bins contain energy counts in a common quantum. Write $a_i$ for the incident count, $w_{ij}$ for the integer fraction directed from i to j, and Q = 65536. Project a proposed nonnegative column onto $\sum_j w_{ij}\le Q$ by scaling and rounding down when its sum exceeds Q. The operator evaluates

$$
b_j=\sum_i \left\lfloor w_{ij} a_i/Q\right\rfloor,\qquad
A=\sum_i\left(a_i-\sum_j\left\lfloor w_{ij}a_i/Q\right\rfloor\right).
$$

Since each quantized transfer is at most its real-valued budget, $A\ge 0$ and $\sum_j b_j+A=\sum_i a_i$. The implementation assigns coefficient and transfer rounding residuals to absorption. With calibrated weights, the ledger can separately track physical absorption and numerical residuals. For general directional radiance, discretization must first convert to common energy-flux counts using the quadrature and projected area weights in §2.4. The current primitive handles up to 64 angular bins. Spatial angular-field evolution and feedback into the thermal field are future work.

[`src/optics.rs`](src/optics.rs) executes the primitive and [`proof/Optics.lean`](proof/Optics.lean) verifies its natural-number budget and conservation. Tests exercise extreme u32 inputs, directional transfers and projected random columns. The operator is a deliberately small, compiled potential target for a learned material controller.

## 3. The Prism Transformer architecture

The world operator is divided into a **physical execution program** and a **learned proposal program**. The latter can use transformer attention to condition material laws on wider contexts, select resolution and predict appearance features. Physical transfers continue to execute through bounded, shared face or reaction operators. This permits more expressive models without depending on their unconstrained output for exact conservation.

### 3.1. Spatial context and operators

For each active brick b, construct a token x_b from material embeddings, bounded geometric descriptors, aggregate moments, gradients, residual summaries, time step, physical sources and optional latent state. Where a face needs finer control, a token represents its endpoints in a common orientation. With learned embeddings Q,K,V and relative position/scale bias β, a head performs

$$
y_b=\sum_{c\in\mathcal N(b)}\mathrm{softmax}_c((Qx_b)^T(Kx_c)/\sqrt{d}+\beta(b,c))\,Vx_c.
$$

Here N(b) combines nearby bricks, region summary tokens and declared event inputs. Attention heads can specialize in momentum, optical direction, phase or geometry. A residual MLP maps the attended context into a proposal for flux slopes, material transport coefficients, reaction rates, anisotropy, resolution and rendering features. Its physical head is projected to an admissible set. Face parameters must be shared when approached from either endpoint. A material context can be evaluated once per region or frame and cached. A runtime update may use fine-cell state as input if its sensitivity is accounted for.

This is the proposed neural generalization of the existing compiled operator bank, with local attention and sparse storage. Dense global attention costs O(B²d) for B tokens; bounded neighborhoods of K tokens cost O(BKd) for attention, plus projection/MLP compute and hierarchical summaries. At 512 active brick tokens, 24 neighbors and 32 attention dimensions, the score/value work is approximately 0.79 million scalar multiply-accumulates per head, excluding projections, softmax, geometry and execution. Larger contexts can be implemented by stacking layers or via region summaries. The achievable accuracy, training scale and inference latency need measurement. [Transformer](https://arxiv.org/abs/1706.03762)

### 3.2. How learning affects the certificate

Consider two states x,y, feature map φ with Lipschitz constant Lφ and state-conditioned operator A. By adding and subtracting A(x)φ(y), one obtains

$$
\|A(x)\phi(x)-A(y)\phi(y)\|_\infty\le
\|A(x)\|_\infty L_\phi\|x-y\|_\infty+M\|A(x)-A(y)\|_\infty,
$$

where M bounds the feature magnitude. For fixed-point rows with Q8 coefficients, integer differences contribute at most ceil((G e + M ΔW)/256) when G bounds the fixed-operator effective feature gains and ΔW bounds the row ℓ1 coefficient difference. This is computed before adding local compression loss. Projecting each operator separately guarantees its own admissibility. A controller driven by approximate state can still choose different coefficients, requiring a bound on ΔW. An external, deterministic control schedule shared by both executions sets ΔW=0. Live learned weight changes must use that shared schedule or pay a provable sensitivity allowance. Persistence and replay of the controller's event inputs and versions are part of this design.

If a neighborhood attention layer introduces additional dependencies, those dependencies enlarge the influence region. Rendering heads can use global camera history without expanding the authoritative physical support because their outputs remain visual. Attention does not automatically retain certified locality; its bounded neighborhood, depth, parameter changes and dependency graph define the certificate.

### 3.3. Compile down to native kernels

- **Training boundary.** Fit in floating point using synthetic and reference data, physics-constrained targets and explicit held-out regions or trajectories. Export calibrated bounded quantized weights and material IDs.
- **Inference boundary.** Evaluate fixed or lightweight dynamically selected operator laws using integer arithmetic, structured lookup tables, fused loops and batched bricks. Propose less frequently than the physical inner loop when possible. Use Praetor for auditable native kernel generation; existing Rust and C equivalents provide differential controls.
- **Hardware boundary.** Group brick atlas buffers and operator parameters into GPU-visible layouts. Batch cross-brick face operations without atomics where matchings allow, cache unchanged inputs and stage only dirty regions. The existing Metal experiment implements a GPU-resident dense reference and sparse-atlas volume rendering. The conservative extension currently runs on CPU; scheduling its shared face updates directly on GPU is a separate milestone.

The executable demonstration fits 16 Q8 slopes to a synthetic nonlinear curve and runs them through both exact and conservatively shaved state. One million pair updates ran in approximately 0.71 ms through the Praetor kernel versus 0.69 ms for matched C. It is evidence for compact compiled operator inference. A trainable attention controller, fluid model and quantized neural renderer are still designs. [Benchmark and replay](results/prism/README.md)

## 4. Hyperrealistic rendering

Prism's visual ambition is a temporally stable, physically anchored renderer combining sparse simulation, efficient conventional physically based shading and a causal learned appearance stage. Render and simulation use the same world-space fields and geometry. A ray can sample liquid surfaces, suspended droplets, fog, smoke, flame emission, wet material and their shadows in the same coordinate system.

### 4.1. Start with transport and geometry

The surface rendering equation is

$$
L_o(x,\omega_o)=L_e(x,\omega_o)+\int_{\Omega^+} f_r(x,\omega_i,\omega_o)L_i(x,\omega_i)(\mathbf n\cdot\omega_i)_+d\omega_i.
$$

Energy-conserving BRDFs, good normal/material maps, roughness, geometric shadowing, reflection/refraction and indirect lighting determine much of apparent realism. For participating media along a ray, let σ_t=σ_a+σ_s define extinction and T(t)=exp(−∫₀ᵗ σ_t ds). The outgoing radiance is approximated as

$$
L_{cam}=T(t_{end})L_{surface}+\int_0^{t_{end}}T(t)[j_e(t)+\sigma_s(t)L_{scatter}(t)]dt.
$$

The scattering term contains incident light integrated against a normalized phase function. This connects the persistent optical and matter state to physically meaningful smoke, steam, cloud, atmosphere and fire. Water requires wave displacement/velocity, a physically refractive surface, depth absorption and scattering, foam production and transport. Strong art direction, believable texture detail and anatomically accurate motion are still needed for a photoreal game.

Prior approaches show how to reduce the cost of expensive lighting: temporal/spatial importance resampling for direct light and neural caching for indirect light. They are candidates for the reference and runtime renderer, paired with depth-aware volume reconstruction and sparse world queries. [Kajiya's rendering equation](https://icg.gwu.edu/sites/g/files/zaxdzs6126/files/downloads/The%20rendering%20equation.pdf) · [ReSTIR](https://research.nvidia.com/labs/rtr/publication/bitterli2020spatiotemporal/) · [Neural radiance caching](https://arxiv.org/abs/2106.12372)

### 4.2. Carry the world certificate through the ray

For a homogeneous segment of length $\delta$ with extinction $\sigma_t\ge0$ and constant source function $S$, the equation of transfer reduces to

$$
L_{\rm near}=(1-T)S+T L_{\rm far},\quad T=e^{-\sigma_t\delta}.
$$

When $\sigma_t>0$, $S=j/\sigma_t$ for total source density j. This form describes the bounded constant-source case, including its transparent limit $T=1$. Independent emission at zero extinction requires an additive emission term in the general transfer equation. [Physically Based Rendering, equation of transfer](https://pbr-book.org/4ed/Light_Transport_II_Volume_Rendering/The_Equation_of_Transfer)

Prism's implemented Q16 compositor evaluates $F(t,S,R)=\lfloor((Q-t)S+tR)/Q\rfloor$, using integer RGB radiance and transmission $t\in[0,Q]$. Let the material law and incoming background supply certified intervals $t\in[t_l,t_h]$, $S\in[S_l,S_h]$, $R\in[R_l,R_h]$. F is monotone in S and R. For fixed S and R, the numerator is affine in t, and floor is monotone. The extrema therefore satisfy

$$
F_{\rm lower}=\min(F(t_l,S_l,R_l),F(t_h,S_l,R_l)),\qquad
F_{\rm upper}=\max(F(t_l,S_h,R_h),F(t_h,S_h,R_h)).
$$

Each exact discrete channel is enclosed by these endpoints. Iterate from the background to the eye to enclose the entire ray, including every integer rounding. A deterministic material map uses nonnegative dot products of the four state channels for source radiance and optical-depth index. A 257-entry monotone transmission table samples exp(−k/32), k = 0…256. Saturation and quantization are part of the discrete model. Consequently a field interval gives a valid source interval, and reversing its optical-depth endpoints bounds transmission. The Lean proof verifies the blend interval, while the implementation and tests connect it to the tabulated material map and composed rays.

The [optical certificate experiment](results/prism/README.md#optical-certificate) exercises this bridge on a conservatively transported 48³ volume. It certifies all 2,304 RGB rays for each of three precision budgets. Interval width measures the worst-case uncertainty of the discrete rendering model. It can guide retaining more information in future updates or sampling a better available authoritative representation. Once a state's spatial residual is discarded, increasing subsequent precision alone cannot reconstruct that lost detail.

The subsequent spatial certificate records each brick's compression loss and propagates its possible influence through a finite causal envelope. A window sums the maximum reachable loss per historical step, then supplies its cell-specific bounds to the existing ray interval compositor. This tightens the certificate for localized activity over short horizons. The bounds become pessimistic once the influence cones overlap broadly. [Study and proof audit](results/spatial-precision/README.md#spatial-error-history)

The continuous problem requires another error term. With constant coefficients, $|T-T'|\le\delta|\sigma_t-\sigma_t'|$. For additive emission $E=j\int_0^\delta e^{-\sigma_t s}\,ds$, if $|j'|\le J$, then $|E-E'|\le\delta |j-j'|+(J\delta^2/2)|\sigma_t-\sigma_t'|$. These terms follow from the mean value theorem on the nonnegative extinction domain, and can be propagated with measured or certified material and geometry bounds. This proof has yet to be mechanized. Surface intersections, multiple scattering, temporal reconstruction, tone mapping and the learned appearance stage require their own treatment.

### 4.3. Reconstruct appearance with world guidance

NVIDIA's DLSS 5 research describes a causal 3D-guided generative appearance stage conditioned on rendered frames, engine motion vectors, previous temporal state and artist controls. Renderer-derived scene attributes supervise model training. It demonstrates the importance of preserving authorial and temporal constraints for a real-time learned renderer. We can independently develop a Prism model with those principles and build directly on our spatial simulation. NVIDIA's publication does not expose its production model weights or a complete implementation. [DLSS 5 research](https://research.nvidia.com/labs/adlr/DLSS5/)

Prism's proposed renderer receives inexpensive base radiance and a geometry/physics buffer H_t containing:

- World position or reconstructed depth, normals, material/instance ID, texture albedo and roughness/metalness.
- Direct and indirect irradiance estimates, optical thickness, transmittance, volume emission, directional light, water velocity and material wetness.
- Pixel motion and object transforms, disocclusion flags, history validity, camera exposure and artist controls.
- Compact world-space radiation features anchored to the same persistent bricks, with view direction and geometry visibility supplied to the decoder.

The network predicts linear-HDR appearance residuals or calibrated light/material parameters and uncertainties. A causal estimator warps previous history to the current frame using motion vectors, invalidates it on disocclusion or inconsistent geometry, and merges it with H_t. One candidate output is

$$
I_t=\operatorname{toneMap}(\max(0,R_t+g_t\odot\Delta R_{\theta,t})),
$$

where R_t is the conventional physically shaded radiance and g_t is a confidence gate computed from valid history, condition checks and material/geometry boundaries. At riskier pixels the engine can fall back to more physical samples. The appearance stage does not update authoritative geometry, collisions, event outcomes or conserved physical state. That allows aggressive perceptual inference with an independent physical replay.

A practical first model uses a small multiscale convolutional/attention decoder, local pixel patches and recurrent hidden state, with world-space features concatenated at corresponding scales. Quantization-aware training and device-dependent widths permit a fused FP16 or INT8 implementation. A region-level latent can be cached across frames and reused by several cameras. Different viewing directions need view-dependent inputs to avoid baked-in light and inconsistent reflections. The high-frequency outputs must be constrained by normals/material boundaries and artist-authored textures. Geometry remains testable from the conventional renderer.

### 4.4. Training and falsification

Generate sequences of paired low-cost and high-sample physically rendered frames, with exact camera motion, object transforms, shadow changes, atmospheric states, lighting discontinuities, masks and physical channels. Use a held-out split by entire scene, material, lighting and traversal to avoid learning only one valley or camera path. Photographic material data can extend appearance priors, with scene geometry and authored material retained in the input. Train with a weighted combination of linear radiance/reconstruction error, perceptual feature loss, motion-reprojected temporal error on valid pixels, material and boundary consistency, and physical parameter penalties where the output has calibrated units. Use a bounded, reference-tested temporal history and mark disocclusions. This is independent supervised training with additional controls for temporal and visual stability.

Evaluate real-time quality on fixed camera sequences and dynamic interaction. Measure HDR error, structural similarity/perceptual distance, temporal reprojection error, flicker, material preservation, disocclusion artifacts, silhouette continuity and water reflection boundary stability. Inspect video at normal speed and frame-by-frame, especially turning, swimming, splashes, dense vegetation, fire and low light. A/B the same base renderer with ordinary spatial/temporal reconstruction, learned reconstruction and physically rendered references. Report matched quality and frame costs with P50/P95/P99, peak live GPU memory, thermals and mobile sustained performance. A per-pixel error metric alone cannot establish subjective realism.

## 5. Measured starting point

The earlier Metal scene already renders transport-driven steam and moisture, water response, rocks, sky and directional light. It provides a reproducible frame-quality and performance fixture on Apple M4 Max.

| Stage/fixture | Existing measurement |
|---|---:|
| 384³ localized domain, full-resolution dense CPU frame | 498 ms |
| Same fixture, GPU-resident dense reference | 8.03 ms |
| Same fixture, exact sparse full-resolution | 6.14 ms |
| Same fixture, adaptive sparse full-resolution | 4.88 ms |
| 180-frame 720p sequence, exact full volume | 5.830 ms median |
| Same sequence, adaptive depth-reconstructed volume | 3.276 ms median |
| Reconstructed sequence against exact matched render | 44.631 dB PSNR |

The full-resolution exact sparse and dense modes produced identical image pixels in the matched fixture. The 180-frame comparison uses spatial reconstruction, and the new conservative flux solver has not yet been wired into this renderer. Results include synchronous render and readback for an offscreen experiment. They exclude full Tarn game logic and device presentation. The GPU dense control is faster in some small/busy domains; schedule selection should depend on active occupancy. [Metal methodology, images and video](results/metal/README.md)

A 60 Hz game has 16.67 ms for the entire delivered frame. A 3.276 ms median offscreen research frame is promising evidence. The product goal is to keep the complete simulation/render/graphics/gameplay pipeline within its budget on each target. Integration must separately measure frame pacing, memory and sustained thermal behavior. On mobile, the first priority is a compact dynamic brick pool and a low-cost physical renderer with full-quality focal assets, fair dense-vs-sparse controls and safe GPU residency. Only introduce a neural pass after establishing enough measured headroom.

## 6. Invention outline

**Research thesis.** A spatial operator field can unify persistent simulation and high-quality real-time rendering while separating the cost of learned context from the cost of every physical exchange. A quantized operator's allowable behavior can be derived mathematically and checked before execution. A spatial error budget can determine representation fidelity, and the rendering pipeline can use the same physical field to condition learned appearance.

The proposed combination consists of:

1. A persistent, vector-addressed region/brick hierarchy that couples geometry, optical state and typed physical quantities.
2. Shared, conservatively constrained learned face operators plus explicit sources and reactions, with native execution through compact quantized laws.
3. Certified numerical locality and precision budgets combined with mass-preserving residual ledgers in packed bricks.
4. Optical energy exchange with a ledger and a propagated interval for discrete camera radiance.
5. Hierarchical local attention that proposes operators and detail levels, with a quantitative allowance for state-dependent parameter divergence.
6. World-anchored neural appearance reconstruction, constrained by geometry, material, causal motion/history and authored light, evaluated independently of the physical certificate.

| Prior work | Relevant contribution | Proposed Prism research question |
|---|---|---|
| Boxel certified locality | Error envelopes and regional accounting for diffusion | Extend support and error budgets to constrained, learned multi-channel 3D operators. |
| Corey's Light Prism Voxel | Matter-conditioned angular radiative transfer | Couple passive energy accounting to typed matter and sparse persistent fields. |
| Iota Shave/Crisp | Bitplane precision representation | Keep per-brick conserved ledgers while allocating encoding precision against a propagated error bound. |
| Martel, VDB/NanoVDB, dynamic NanoVDB | Hierarchical 3D generation, dynamic GPU sparse grids and stencil computation | Execute certified physical operators and optical queries over vector-authored persistent state. |
| Transformer and conservative learned PDE solvers | Attention, learned flux functions and conservation-aware neural solvers | Bound context dependencies and quantized coefficient sensitivity while co-scheduling representation and physics. |
| ReSTIR, NRC, DLSS 5 | Efficient lighting, neural radiance caches and learned 3D-guided appearance | Build an independent learned appearance module conditioned on Prism's world-space physics and authored control. |

The literature already contains conservative neural PDE architectures, including recurrent/transformer-conditioned flux approaches, so the research hypothesis concerns the combined spatial scheduling, proof and precision architecture plus rendering. [Flux Neural Operator](https://arxiv.org/abs/2605.05488) · [FluxGNN](https://www.kz.tsukuba.ac.jp/~mitsume/publications/graph-neural-pde-solvers-with-conservation-and-similarity-equivariance?lang=en). Formal novelty and patentability require a more exhaustive search and claims analysis; the implementation and measurements below establish this project's current contribution.

## 7. Research deliverables and success gates

| Layer | Executable evidence | Next falsifiable gate |
|---|---|---|
| Physical storage and locality | Sparse vector layout, original Q8 operator, packed Crisp, exact conservative scalar exchange, Lean proofs, dense parity | Multiresolution conserved quantities with cross-level fluxes, stronger locality/error certificates and dense convergence on advective fixtures. |
| Learned operator | Fitted nonlinear gradient law; 49.7× lower MAE on the synthetic held-out curve | Fit material closures to unseen physical trajectories, compare against conventional solvers and characterize out-of-distribution errors. |
| Native execution | Praetor/Rust/C kernel parity and matched timing | End-to-end GPU sparse face scheduling, hardware and occupancy comparison, persistent state under motion. |
| Real-time optical rendering | Matched Metal scene, exact pixel parity and 44.631 dB reconstruction fixture, discrete optical energy and ray interval tests | Physically coupled animated water, smoke, flame, participating media and geometry-based high-sample training capture. |
| Neural appearance | Specified model and evaluation protocol | Train and compare a temporally stable small model on several independent sequences, including the same camera traversals, changing geometry and lighting. |
| Edge deployment | Prior desktop offscreen timings | Integrate experimental render mode into Tarn after correctness and motion/appearance acceptance; profile real desktop and iPhone sessions against the complete 60 Hz budget. |

See the [dated invention disclosure](INVENTION.md) for the more specific research claims and the proposed product milestones. The implementation lives in the existing `operator-world` crate, whose interfaces retain the pilot's name for compatibility. The research branch is a local Boxel worktree. The released Tarn renderer remains an independent product until integration measurements establish a basis for switching.
