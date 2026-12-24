# Prism · nonlinear three-dimensional fluid queries

**RB Labs · 24 December 2026 · local research**

Prism now evaluates local counterfactuals in a nonlinear 3D conservative fluid discretization with a moving liquid–gas interface or a thermal gas with a suspended smoke tracer. Exact causal restriction and shared replay retain the same numerical result as evaluating all 17 schedules separately. We test the numerical physics and compare independent implementations. We also run separate Blender Mantaflow liquid and smoke forecasting experiments. The external solver results remain substantially less accurate.

![Measured local query scaling and the effect of using two CPU threads](scale.png)

## Main results

| System and query | Fresh scenes | Exact optimal choice | p95 wall ms | Under 1 ms |
|---|---:|---:|---:|---:|
| Nonlinear smoke, 3-cell probe, learned + exact check | 1,024 | 1,024/1,024 | 0.339 | 4,096/4,096 |
| Nonlinear water, 3-cell probe, learned + exact check | 1,024 | 1,024/1,024 | 0.366 | 4,096/4,096 |
| Sharper nonlinear smoke, 27-cell probe, two threads | 256 | 256/256 | 0.382 | 1,536/1,536 |
| Sharper nonlinear water, 27-cell probe, two threads | 256 | 256/256 | 0.396 | 1,536/1,536 |
| Sharper nonlinear smoke, 125-cell probe, two threads | 256 | 256/256 | 0.589 | 1,535/1,536 |
| Sharper nonlinear water, 125-cell probe, two threads | 256 | 256/256 | 0.604 | 1,536/1,536 |

The native solver scores **all 17 exact final probe responses**, including their discrete best action, on each scene. The 125-cell tests use a persistent worker and the calling thread. They include synchronization and all output calculations. The one slow smoke request took 1.062 ms. All tested workloads in this table met the p95 criterion, but the strict one-millisecond maximum was missed in that stress test.

[Protocol](protocol.md) · [Complete audit](report.txt) · [Primary raw decisions](test/decisions.csv) · [Primary timings](test/timings.csv) · [Parallel decisions](parallel/test/decisions.csv) · [Parallel timings](parallel/test/timings.csv) · [Lean proof](../../proof/FluidCone.lean)

### The learned model and exact correction

The one-thread three-cell model fits a regularized quadratic regression to observations of local density, velocity, thermal content and source parameters. It was trained on 512 scenes per material and selected on 128 separate development scenes per material. All 1,024 holdout scenes per material use IDs 10000–11023 with world dimensions cycling through 40, 128, 512 and 2,048. Each ID supplies one independently drawn goal. Of the 1,024 targets for smoke, 795 were attainable, and 764 were attainable for water. All 17 responses were distinct per scene.

| Method | Smoke exact | Water exact | Smoke p95 ms | Water p95 ms |
|---|---:|---:|---:|---:|
| Learned proposal alone | 1,017/1,024 | 954/1,024 | 0.00317 | 0.00371 |
| Independent local all-branch replay | 1,024/1,024 | 1,024/1,024 | 2.641 | 2.614 |
| Exact shared query | 1,024/1,024 | 1,024/1,024 | 0.337 | 0.366 |
| Learned proposal + exact shared query | 1,024/1,024 | 1,024/1,024 | 0.339 | 0.366 |

The learned model's mean absolute final score error was 9.15e−6 for smoke and 3.57e−5 for water. This smoke distribution is highly regular compared with Blender smoke. Automatic verification computed the exact local response on every trial and replaced seven wrong smoke choices and 70 wrong water choices. No calibrated model error bound is credited. Because there are presently no physical bounds on the learned proposal, it saves no execution time in the verified path.

## Physical model

The state at a cell contains liquid mass, gas mass, an advected aerosol tracer, gas thermal mass and three momentum components. The mixture has one velocity. We use dimensionless units with reference liquid density 1 and gas reference density 0.001225, an approximately 816:1 density contrast. Reference sound speeds have squared values 1 and 0.053. The gas thermal mass equals gas density times relative temperature. The pressure closure is

$$
v_f = m_l + q_T / 0.001225,
\qquad
p = (v_f-1) (m_l c_l^2 + m_g c_g^2)/v_f .
$$

It models a common relative compression with an equilibrium volume at reference pressure. It is a simplified barotropic pressure law with thermal expansion of the gas. The conservation update is an explicit cell-centered 3D finite-volume method with mass and momentum fluxes based on the shared velocity and pressure, and tracer/thermal fluxes based on advection. The fixed-speed Rusanov flux uses a conservative speed bound of 1.25 with step-to-cell-size ratio 0.12. The second implementation uses a local maximum characteristic speed on each face, which reduces unnecessary numerical diffusion, and adds incident vortical velocity perturbations. Water uses a small downward body force and a localized jet impulse. Smoke uses thermal buoyancy and localized tracer, heat and momentum injection.

A liquid–gas boundary appears through the partial densities. It is a diffuse interface with first-order fluxes. The experiment lacks interface reconstruction and capillary tension, a detailed ocean-wave model, a full energy equation, chemical reactions, combustion, phase change and turbulence closure. It has no physical solid collision boundaries in the held-out native benchmark. The full-grid reference is periodic and the tested probe's dependency region stays away from the boundaries. These tests establish numerical physical behavior for this specified solver. Realistic natural free surfaces and turbulent plumes require further validation. See the established [Rusanov flux](https://www.clawpack.org/riemann_book/html/Approximate_solvers.html) and [compressible two-fluid finite-volume formulation](https://www.sciencedirect.com/science/article/pii/S0021999113004312) for related numerical approaches. This prototype does not reproduce those papers' more advanced methods.

### Independent checks

- The [periodic 3D acoustic test](development/acoustic.csv) measured wave speeds of 0.99588 in liquid and 0.22937 in gas against theoretical values 1 and sqrt(0.053) ≈ 0.23022. The measured ratio was 4.342×. The wave amplitudes after 48 ticks were 88.21% and 87.14% of their original values.
- Advecting the initial liquid–gas contact for 48 steps preserved the liquid and gas masses within 7.3e−7 and 8.6e−7 relative error in single precision. [Conservation trace](development/conservation.txt)
- The [full-domain replay](development/dense.csv) simulated all 17 choices independently in a 40³ periodic world in 16 fresh cases (eight per fluid). It matched every local response. The measured characteristic speed in those audited states remained below 1.026, within the specified 1.25 numerical bound. Dense wall medians were roughly 85–90 ms and corresponding shared queries roughly 0.3–0.4 ms.
- A separately written [float64 NumPy face-form solver](double_reference.py) independently calculated all 17 responses on two 40³ cases. The maximum absolute native discrepancy was 4.39e−8 for smoke and 1.08e−7 for water. The preferred actions agreed. [Results](development/double-reference.txt)
- For the sharper solver, [four full 48³ test scenes](wide/test/dense.csv) also replayed all 17 actions with modified momentum outside the probe's initial dependency region. Every response remained identical. All native query benchmarks assert agreement against independent per-action local replay, with no reuse of action branches in that reference.

## Exact dependency geometry

Let the probe be a set of cells P and the source site s. The update reads the center and its six face neighbors. After t steps, a source intervention starting at delay d cannot alter sites whose Manhattan distance from s plus d is at least t. To answer the probe at horizon H, only sites of distance at most H−t from P are required at time t.

Compute the always-on trajectory inside the backwards dependency region. Each alternative shares all steps through its cutoff and all cells outside its forward influence region. Compute the exact intersection of these regions for the changed branch. No model-specific assumption of monotonicity or linearity is required. The later cube-observer implementation computes the real Manhattan distance to the full cube rather than a larger bounding diamond. The proof [FluidCone.lean](../../proof/FluidCone.lean) addresses the local update and cube geometry. All three theorem axiom audits use only standard Lean foundations. Numerical equivalence of the code and stencil is additionally tested by the retained replay traces.

The light cone is exact for this discretization because it uses a finite stencil and a fixed time step. An adaptive global timestep or pressure projection would require a new dependency analysis. The simulated 16 substeps at 0.12 dimensionless units per step must not be equated to 16 Blender frames or a fixed number of seconds at game scale.

## Scaling the world and the query

The [procedural scaling test](test/decisions.csv) addresses a cube with 2,048³ possible cells (8,589,934,592). State is generated from coordinates for the requested neighborhood, with unrelated state outside the neighborhood. It is not an allocated or continuously advanced 8.59-billion-cell world. For the three-cell query, the 40³ to 2,048³ change barely affects latency at fixed spatial resolution, timestep and horizon. A real dense 256³ resident observation used 536,870,912 bytes of material and momentum records. The measured query p95 on that resident state was 0.247 ms for smoke and 0.244 ms for water. Four independent scenes per size and fluid were tested with 16 timed repeated queries. [Resident timings](test/resident/resident.csv)

The initial larger-probe [LLF test](wide/test/timings.csv) had p95 0.841/0.763 ms for 27 samples and 1.275/1.299 ms for 125 samples (smoke/water). The fixed target ranges chosen for that first trial were unsuitable in particular for the smoke 27-cell observer (0 attainable targets). All 17 responses were nevertheless computed and checked exactly. We revised the target rule based on the previous batch for the [fresh tight-cone tests](tight/test/decisions.csv), which have different seeds. The tighter geometry also improved latency. The final parallel comparison tests fresh scenes with both the previous local single-thread query and the two-thread version, with all 17 values checked. The parallel 27-cell smoke and water target attainability counts were 225/256 and 76/256. For 125 cells they were 173/256 and 26/256. The low water attainability makes exact decision correctness alone a weak test; exact equality of every response is the stronger check here. All unreachable targets remain in the data.

Increasing the physics resolution at a fixed physical horizon or increasing the horizon grows the required local neighborhood. The cost of all active observers, advancing persistent state, global geometry, interactions and rendering remains outside this latency. This experiment is not an integrated Tarn performance measurement.

## Independent Blender physics

![Actual FLIP surfaces and the learned vs simulated response for one held-out scene](liquid-comparison.png)

The actual solver tests use Blender 5.1.0 Mantaflow with pressure projection and liquid FLIP particles and mesh reconstruction. Four target decisions per scene are correlated. All 17 separate simulations are scored, and held-out input prefixes match across sibling schedules. Neither learned predictor has a sound physical error enclosure for that solver.

| External test | Exact best action | Within one tick | p95 query |
|---|---:|---:|---:|
| Liquid first learned model, 24 held-out scenes | 42/96 | 87/96 | 0.040 ms |
| Liquid first model, 24 further unseen scenes | 39/96 | 76/96 | 0.039 ms |
| Liquid expanded velocity ensemble, same new scenes | 32/96 | 69/96 | 0.174 ms |
| Smoke frozen earlier history control, 16 unseen scenes | 47/64 | 64/64 | — |
| Smoke calibrated density + source features | 49/64 | 64/64 | 0.169 ms |
| Smoke velocity + heat extension | 42/64 | 64/64 | 0.893 ms |

The two liquid batches comprise 1,360 individual bakes. The new smoke experiment comprises 680 separate bakes. Timing includes feature extraction and all 17 learned forecasts and four target choices from resident histories. File I/O, training and external solver bakes are excluded. Every trial for the shown timed external models finished under 1 ms. The external accuracy objective clearly remains unmet.

Adding velocity and heat summaries harmed the small external gas surrogate, as did adding velocity summaries to the second liquid ensemble. This provides evidence that adding observational features without a physically constrained evolution model and enough fitting data is insufficient. It does not establish that these state variables are irrelevant to the physics. The more realistic solver is substantially harder for these regressors than our reduced native benchmark.

[Liquid protocol](mantaflow/protocol.md) · [First liquid decisions](mantaflow/results/decisions.csv) · [Second liquid protocol](mantaflow/transfer/protocol.md) · [Second liquid decisions](mantaflow/transfer/decisions.csv) · [External smoke protocol](gas/protocol.md) · [Smoke decisions](gas/results/decisions.csv)

## Reproduction

Run from this directory on Apple Silicon with Clang, Python 3.11, NumPy, pandas and Matplotlib. The original code and model hashes are in the per-test locks. Stored trace summaries can be reproduced without running the simulator.

```sh
set -eu
python3.11 -B audit.py
shasum -a 256 -c test/lock.sha256
shasum -a 256 -c wide/test/lock.sha256
shasum -a 256 -c tight/test/lock.sha256
shasum -a 256 -c parallel/test/lock.sha256
out=$(mktemp -d)
clang++ -O3 -Wall -Wextra -std=c++20 -ffp-contract=off bench.cpp -o "$out/native"
"$out/native" train "$out/train.csv"
VECLIB_MAXIMUM_THREADS=1 python3.11 -B fit.py "$out/train.csv" "$out/models"
"$out/native" dense "$out/dense"
"$out/native" physics "$out/physics"
"$out/native" test "$out/test" models
"$out/native" resident "$out/resident"
clang++ -O3 -std=c++20 -ffp-contract=off check_export.cpp -o "$out/export"
"$out/export" "$out/double"
python3.11 -B double_reference.py "$out/double"
clang++ -O3 -std=c++20 -ffp-contract=off wide/test.cpp -o "$out/wide"
"$out/wide" "$out/wide-test"
clang++ -O3 -std=c++20 -ffp-contract=off tight/test.cpp -o "$out/tight"
"$out/tight" "$out/tight-test"
clang++ -O3 -std=c++20 -ffp-contract=off parallel/parallel.cpp -o "$out/parallel"
"$out/parallel" "$out/parallel-test"
python3.11 -B figure.py
```

The external model scripts accept training and test modes and validate the manifests and exact matching observations. Replay the old static model and the later transfer model independently. Restore the ignored local archives under `target/prism-replay` into `/tmp` using `zstd -dc archive.tar.zst | tar -xf - -C /tmp`, or regenerate through each generator. The liquid arrays include actual height maps and solver velocity grids, and the gas arrays include density, velocity and the active buoyancy heat grid. A first smoke pilot inadvertently exported the fire temperature channel, which is zero for plain smoke. That pilot was discarded from the final fit and replaced by independent bakes using the buoyancy heat channel.

```sh
python3.11 -B mantaflow/generate.py /tmp/prism-liquid-final --workers 6
python3.11 -B mantaflow/generate.py /tmp/prism-liquid-transfer --first 5200 --count 24 --workers 6
python3.11 -B gas/generate.py /tmp/prism-gas-thermal --workers 8
python3.11 -B mantaflow/model.py test /tmp/prism-liquid-final mantaflow/results
python3.11 -B mantaflow/transfer.py test /tmp/prism-liquid-transfer mantaflow/transfer
python3.11 -B gas/model.py test /tmp/prism-gas-thermal gas/results
```

Replays can write regenerated result files to a separate folder supplied with copies of the corresponding saved parameters. All 4,089 files in the three archives were byte-compared with the live extracts (1,911 + 817 + 1,361). All 47 existing release-mode Rust tests passed. The new Lean proof was checked with warnings treated as errors. The measured machine was an Apple M4 Max.
