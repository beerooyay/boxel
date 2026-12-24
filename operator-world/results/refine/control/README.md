# History-only smoke control

This control estimates 17 changes in final opacity from a fixed central probe. A shared kernel maps 24 summary features to one prediction per shutdown delay. Inference reads the emitter template from frame 1, the two density observations at frames 15 and 16, and the single/multi flag. Scene IDs are used solely to identify output rows.

The summaries describe the source peak, effective radius, height relative to the probe, current and earlier opacities, vertical and horizontal moments, density mass and rates of change. In four-emitter scenes the descriptors use the controlled quadrant. The simulated target still includes all four emitters. As in the original experiment, the controller minimizes absolute error from a target reduction and picks the latest time on an exact tie.

[Training](fit.py) uses all 17 delays in the 60 earlier scenes A, B and C. Training labels use the [original probe](../../branches/evaluate.py) on final simulator output from each schedule. The target vector is divided by the peak source density during fitting. The kernel combines a Gaussian with one fitted length per standardized variable, a linear term and a constant. A regularized profile likelihood sets the distance weights, linear scale and ridge penalty. The constant is 1 for scale estimation and 11 in the final regression. The saved file contains 60 standardized feature rows, the normalization parameters, kernel weights and regression coefficients.

D was used for development. Candidate variants included linear, polynomial and Gaussian kernels, multiple feature groups, different normalizations and neighboring probe augmentation. The selected variant uses peak normalization and the original probe only. **The D result is exploratory.** Retain a fresh evaluation before drawing conclusions. All fitting rows come from A, B and C.

| Development D | Value |
|---|---:|
| Independent scenes | 20 |
| Exact best delay | 69 / 80 |
| Within one tick | 80 / 80 |
| Mean target miss | 0.01304838 |
| Best available mean miss | 0.01237065 |
| Mean excess miss | 0.00067773 |

[All 340 predictions](development.csv) · [All 80 decisions](decisions.csv) · [Frozen parameters](weights.npz)

This model specializes to one fixed view and one family of interventions. It returns only predicted *changes* in opacity relative to the keep-on action. It supplies neither full smoke fields nor uncertainty guarantees. It has no reported native latency benchmark.

## Prediction

The Python entry point requires NumPy. Prepare an NPZ with three arrays. Use integer scene IDs in `sid` of shape `[n]`, boolean flags in `multi` of shape `[n]`, and little-endian uint16 density in `history` of shape `[n,3,32,32,32]` with axes scene, observed frame (1, 15, 16), z, y, x. Pass raw densities on 0–65535. This control expects the original rising-plume family with a live source, valid probe and positive current opacity.

```sh
python3.11 -B run.py predict history.npz predictions.csv
```

The CSV fields are `sid,delay,drop`. Delay 0 means cut immediately, delay 16 means keep on, and drop is relative to delay 16. [run.py](run.py) also exposes `predict(history, multi, params)` and `choices(drops)`.

## Reproduction

The run used Python 3.11, NumPy 2.2.6, SciPy 1.16.0 on arm64 macOS. Restore histories A–C from the [original experiment](../../branches/README.md#reproduce) and D from the [additional bakes](../../forecast/bakes/README.md) into the paths in [load.py](load.py). The loader validates all density hashes and shared prefixes. Execute here with assertions enabled.

```sh
export VECLIB_MAXIMUM_THREADS=1 OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
out=$(mktemp -d)
python3.11 -B fit.py "$out"
cmp "$out/decisions.csv" decisions.csv
python3.11 -B check.py
```

[Verification](check.py) checks row identity, batch order invariance, tie handling, CLI output and the archived D oracle. Optimization and numerical libraries can affect the last bits on another installation. The SHA-256 of the frozen weights is `33b4f4ce1f9f22bf2cb9f09e8a9697105437ded117310405d96bd4bc55481460`.
