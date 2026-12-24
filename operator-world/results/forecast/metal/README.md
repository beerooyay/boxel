# Synchronous Metal observer test

The input is a 1,312-weight [native network](../../../src/learned.rs) in single precision. Each request starts from a compressed four-plane Prism snapshot and scores 17 alternative source schedules after 16 steps. It returns 27 optical probes per option, aggregated to one opacity score each. The [prior benchmark](../../margins/learned-metal/README.md) describes the same data, branch layout and viewing geometry.

- **packed-slice** is the prior sparse control, sharing identical prefixes and clipping all 16 steps to the ancestors of the view. A SIMD group packs active jobs across four rows.
- **direct** restores the same checkpoint straight into four Metal planes from the decoded brick atlas, eliminating the intermediate padded CPU volumes and CPU masks. This applies to all subsequent methods. Each scene is checked against standard restoration before timing.
- **tiled** packs active jobs across four y rows and two z slices. The halo for their 3³ neighborhoods spans 24 row masks, fitting one SIMD group.
- **tiled-unroll** retains that tile shape and unrolls the inner 27-sample loop by three, preserving the exact order of f32 operations and the u16 quantizer.
- **pipeline** adds exact disagreement masks to tiled-unroll. In dispatch t the shared trajectory computes frame t and edited branches read the completed reference frame t−1. Unaffected cells copy it. The changed set includes both prior lag masks and changed forcing, expanded by the network radius. The shared trajectory starts one step early. A final drain step brings the branches to the requested horizon. This takes 17 rollout dispatches instead of the previous separate 16-step reference and 16-step branch passes. The unmasked control needs 16.

Wall time includes restoring the checkpoint, staging, command encoding, GPU execution, synchronization and CPU opacity calculation. Checkpoint creation, setup, file access, compilation and validation sit outside the timer. Each measured request runs independently. The host compares all 5,967 requested density samples per call to an unsliced Rust prediction and the original packed control. An exact model match says nothing about simulator fidelity. The [independent score run](../eval/README.md) measures that separately.

## Reproduce

From this directory on an M4 Max with Apple Clang, Rust 2024 and Python 3.11, using group B from the [previous bakes](../../branches/README.md#reproduce).

```sh
set -eu
out=$(mktemp -d)
sh build.sh "$out"
"$out/run" /tmp/prism-decision-test 10 "$out/predictions.csv" 10 ../../branches/weights/net-43.f32 > "$out/trials.csv"
python3.11 -B audit.py "$out/trials.csv" "$out/predictions.csv"
```

To compare a frozen model against its own packed control, append the candidate name. Provide the matching score CSV to the audit. B uses IDs 110–119 and 210–219. Optional selector D uses 130–139 and 230–239, with matching input files and independently evaluated scores required.

```sh
"$out/run" "$inputs" 18 "$out/predictions.csv" 10 "$weights" tiled-unroll B > "$out/trials.csv"
python3.11 -B audit.py "$out/trials.csv" "$out/predictions.csv" "$scores/sightlines.csv" --group B
```

Each scene has two warmups per method, then balanced rotations. Use a multiple of five repetitions for the full study or an even count for a pair. The audit expects ten scenes per source group. All percentiles pool the requested unfiltered observations.

[Original net-43 trials](baseline/trials.csv) · [Predictions](baseline/predictions.csv) · [Audit](baseline/summary.txt). In this run IOAccelerator reported 99% device utilization in samples immediately before and after the benchmark. Desktop GPU time was highly contended. Every mode missed the 1 ms target. The baseline logged 17.96 ms wall median and 24.81 ms p95. Tiled-unroll logged 17.10 and 23.15 ms respectively. These measurements describe that operating condition. A quiet-device latency claim requires a separate test.
