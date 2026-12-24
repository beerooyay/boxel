# Forecast evaluation

Run from this folder with Python 3.11, NumPy, pandas, Rust supporting edition 2024 and the [three original simulator groups](../../branches/README.md#reproduce). The model file contains 1,312 little-endian f32 weights in the [existing native layout](../../../src/learned.rs). Use a new directory for each result. The default roots are `/tmp/prism-smoke-branches`, `/tmp/prism-decision-test` and `/tmp/prism-observers`. Supply `--a`, `--b` and `--c` to change them.

```sh
tmp=$(mktemp -d)
python3.11 -B score.py ../../branches/weights/net-43.f32 "$tmp/reference"
python3.11 -B report.py "$tmp/reference"

python3.11 -B score.py /path/to/frozen.f32 "$tmp/candidate"
python3.11 -B report.py "$tmp/candidate"
```

Freeze the weights using training and development scenes only before these tests. The test scenes were used in prior experiments and remain separate from training. The score script checks the SHA-256 of all 1,020 simulator files against the existing manifests and checks equality of each pair of sibling histories through its last common input. The predictor receives only the weights, frames 1, 15 and 16 from the always-on history and the single/four source flag. It recomputes each divergent suffix in native f32 with a u16 recurrent state. [The Rust driver](native.rs) reuses exactly shared predictions across actions and never reads solver output for scoring. No GPU or latency measurement is involved here.

- **A** uses 20 scenes and every shutoff delay. Trajectory and final density errors are absolute differences summed and divided by the sum of the corresponding true densities, averaged first over 17 schedules and then over scenes. Effect error uses each model's change from its own keep-on forecast and divides summed absolute error across schedules by the total absolute true change within each scene.
- **B** scores four requested reductions in opacity across 20 other scenes. Predictions use f64 reduction in native ray order. A fixed lookup uses only group A simulator outcomes. The selected delay is scored against the independently baked result. Regret measures the excess absolute miss over the best actual delay. All targets count, even outside the achievable range.
- **C** uses all nine original views and four targets on another 20 scenes. It reuses the [frozen observer protocol](../../branches/observers.py), including f32 optical probes, the action lookup per view and a direct ridge control on history alone. A separate augmented ridge adds the candidate's predicted change. Controllers fit only to group A. The raw model is scored separately.

[The report](report.py) compares to the original uncalibrated net-43. It keeps each scene's schedules, targets and views together in 20,000 paired bootstrap resamples within source-count groups. A positive gain means the candidate made a smaller error. Each group has only ten independent scene seeds per source count. These intervals are descriptive.

The net-43 replay matched every shared metric exactly on 340 group A schedule rows, 340 group B opacities, 240 group B choices across three controllers and 3,600 group C choices across five controllers. The reference check runs automatically when the weights match the original digest. See [baseline audit](baseline.txt).

## Native query parity

To check one or more B prediction tables from the [Metal host](../metal/host.mm), use `python3.11 -B report.py "$tmp/candidate" --metal run1/predictions.csv run2/predictions.csv`. Every (scene, delay) key must appear exactly once. Both GPU and host CPU scores have to match the independently reconstructed 340 opacity predictions exactly. Separate raw density checks are performed by the Metal host.

## New group D

Freeze one candidate, recording its SHA-256 from the selected training checkpoint before accessing D. Only after freezing, run [holdout.py](holdout.py) with that recorded digest and a fresh output directory. Its default source is `/tmp/prism-group-d`, generated with the [new bake protocol](../bakes/README.md). The script's `--smoke-b` mode uses B and checks the previously archived net-43 outcomes. It is a development check that leaves D unopened.

```sh
python3.11 -B holdout.py ../../branches/weights/net-42.f32 "$tmp/dry-run" --smoke-b \
  --sha256 "$(shasum -a 256 ../../branches/weights/net-42.f32 | cut -d' ' -f1)"
python3.11 -B holdout.py /path/to/frozen.f32 "$tmp/holdout" --sha256 "$frozen_digest"
```

Each run saves the two weight digests in `lock.json` before loading the manifest. The command consumes independent copies of the frozen candidate and original net-43 weights, then performs full native replay for the same 20 scenes and 340 schedules. It verifies the manifest, configuration and density hashes and agreement of the inputs before each sibling action. The result covers group D only, with IDs 130–139 and 230–239. The action test follows B's single view, four fixed targets and unchanged A-derived lookup. The report includes every target, attainable or otherwise. It shows both density error and action quality on the same scenes. Its paired bootstrap resamples whole scenes within source counts. Two separate tests of practical interest are lower trajectory error for both source counts and lower pooled target miss than the lookup. For the latter a positive lower confidence bound on paired gain is stronger evidence than the raw mean alone.

## Alternate native predictor

Both `score.py` and `holdout.py` accept `--native /absolute/path/to/run` for the [direct predictor](../direct/runtime). This option replaces only the candidate in a holdout comparison. The reference remains the Rust net-43 implementation. Each result records the digest of the supplied binary and checks that it stayed the same through the run. The alternate binary receives the weight filename and lowercase booleans for multiple sources and full-frame output. Standard input is three unpadded little-endian u16 volumes in frame order 1, 15, 16. Standard output must contain 17 forecasts sorted by increasing shutoff delay, with 16 volumes each for A and D or one final volume each for B and C. Full sequences must agree exactly through the last common tick.

Group A center opacities are also written to `a-sightlines.csv`. They use the original f32 optical reduction for truth and predictions, which reproduces both columns in the prior accuracy archive. B and D retain the native f64 forecast and f32 ground truth conventions in `sightlines.csv`. Calibrated policy comparisons should be separated from the raw world-model metrics.
