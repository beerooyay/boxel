# Adaptive smoke forecast

Prism's previous 305 KB field predictor forecasts a 32³ density volume from frames 1, 15 and 16. We keep its weights and add a cheaper path that predicts the 17 opacity drops at the fixed central probe. A small decision margin triggers the expensive field network and its calibrated response readout.

## Held-out results

Group E uses 120 independent Blender scene IDs and all 17 possible shutoff times in each scene. The four original targets give 480 decisions with shared histories. The reference minimizes the absolute miss of the target drop, preferring the later switch on equal losses. The oracle means the best available simulated action. It still has mean target miss 0.01636, since schedules are discrete and 101 targets are outside the achievable range.

| Method | Exact | Within one tick | Mean extra opacity miss over oracle | Median ms | p95 ms |
|---|---:|---:|---:|---:|---:|
| Fixed lookup | 195/480 | 363/480 | 0.01799 | — | — |
| Prior Prism field | 311/480 | 464/480 | 0.00504 | 0.164 | 0.183 |
| History-only kernel | 349/480 | 467/480 | 0.00313 | 0.041 | 0.051 |
| Adaptive | 364/480 | 472/480 | 0.00244 | 0.052 | 0.194 |
| Always evaluate field | 366/480 | 475/480 | 0.00218 | 0.189 | 0.211 |

Times pool the original and replay runs. Every one of the 7,680 adaptive timed queries finished under 1 ms. The slowest was 0.355 ms. The adaptive path skipped the field network on 402/480 requests. It made two fewer exact choices than the always-field ensemble. Both fell far short of 99.5% simulator action accuracy.

Compared with the original field, adaptive accuracy improved by 11.04 percentage points (95% scene bootstrap interval 5.83 to 16.25 points). It improved by 3.125 points against the stronger history-only control (0.42 to 6.04). Mean excess miss fell by 51.67% against the original field. The single-source and four-source exact rates were 72.08% and 79.58%, respectively. The selected adaptive model was within one tick on 98.33% of requests. Matching the exact action is the primary metric.

[First run report](fresh/report.txt) · [All action outcomes](fresh/decisions.csv) · [Forecasts](fresh/predictions.csv) · [Simulated opacities](fresh/truth.csv) · [First timing run](fresh/timings.csv) · [Replay timing run](fresh/replay-timings.csv)

## Method and selection

[Inputs](inputs.h) comprise source and plume statistics, vertical profiles and their changes. Radius, spread, vertical moments and source density are drawn from the observations. Six kernels use subsets of these features and a Gaussian similarity with length scales fitted by regularized likelihood. The shared temporal kernel permits training on additional partially observed schedules from the earlier paired bakes. Three kernels predict only from summaries. Three combine the summaries with the old field's 17 predicted drops and the per-height average optical response.

For each request the history-only control and the average of the first three kernels are averaged equally. This yields 17 initial response scores. Compare the smallest predicted target miss with the next-smallest. At a margin of 0.004 opacity units or less, obtain the detailed prediction and average it with the cheap estimates using weights 0.25 and 0.75. The field constructs its own local spatial features and exact 17-action readout using the frozen Prism network. D was used to select kernel variants, ensemble weights and margin threshold. The cheapest threshold attaining the highest development accuracy was 0.004 (70 exact of 80 with 10 escalations). The candidate was frozen before evaluating E. The [selection sweep](development/margins.csv) shows the accuracy and refinement counts for the tested thresholds.

The [independent cheap control](../control/README.md) was fitted on all A–C schedules. The six additional kernels were fitted only on those A–C scenes and the earlier partial observations of training and development bakes. The earlier development bakes in that latter dataset were disjoint from D. Their availability for fitting has no bearing on E. The original field model is unchanged. The final response readout uses 601,216 bytes including the baseline parameters. It does not predict full trajectories, so the earlier density-rollout result remains a property of the frozen field model.

The margin is empirical. It detects some uncertain decisions but supplies no bound on the solver error. Among E requests, the cheap-only stage was correct 317/402 and the escalated stage 47/78. The latter comprises harder questions and the field failed to repair many of them. The low-bit interval check additionally recovered the answer using 8-bit bins on 418/480 final sets of learned scores. The query computes those scores first and then checks coarse intervals, so the measured speed improvement comes from avoiding the field on easy queries. The interval is exact for the scores it was constructed from, and no analogous claim is made for the physical simulator.

## Does the gate limit accuracy?

After opening E, a separate diagnostic ran the cheap-only branch for all targets. It chose 359 of 480 exactly. Always using the detailed branch gave 366. Even an oracle choosing whichever of these two predictions happened to agree with the simulator achieved just 370/480. If it could additionally choose between the original field and the independent control, the ceiling was 415/480. These are optimistic post hoc counts with access to true decisions, not additional models. They establish that selecting among the existing approximations cannot achieve the requested accuracy. Better physical information and prediction accuracy are needed. [Diagnostic choices](fresh/diagnostic.csv) · [Summary](fresh/diagnostic.txt).

## Replay

The code reuses the archived [native field runtime](../../forecast/direct/runtime/README.md). Build from here using the same Apple Silicon environment as the prior forecast. Data generation validates the hashes and reads E only during final evaluation. Prior scene data are available through the [earlier bake instructions](../../forecast/bakes/README.md) and the [group E archive](../bakes/README.md). The replay executable and response weights were byte-identical to the original.

```sh
set -eu
out=$(mktemp -d)
sh build.sh "$out"
python3.11 -B data.py "$out"
VECLIB_MAXIMUM_THREADS=1 python3.11 -B export.py "$out"
cmp "$out/readout.bin" readout.f64
mkdir "$out/E"
"$out/decide" ../../forecast/selected/model.f32 readout.f64 /tmp/prism-group-e E 8 .004 "$out/E"
cmp "$out/E/predictions.csv" fresh/predictions.csv
python3.11 -B evaluate.py /tmp/prism-group-e ../bakes/group-e.csv "$out/E"
python3.11 -B evaluate.py /tmp/prism-group-e ../bakes/group-e.csv fresh --saved
```

The primary query starts with a compressed Prism checkpoint, includes restore, both kinds of model computation where needed, the interval decision and final action. It excludes one-time setup (weight loading, allocation, probe placement and checkpoint encoding), filesystem reads, timing trace writes and offline checking. The history-only mode also uses the common descriptor scan, so it is a timed implementation of the control rather than an independently optimized minimum-latency version.
