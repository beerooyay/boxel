# Direct forecast runtime

Apple Silicon CPU, Accelerate in single-threaded mode, C++20, Rust 2024. Inputs are the source template, two observed smoke volumes and one bit indicating multiple sources. The 16-step forecasts use no subsequent simulator frames.

## Replay group B

Start in this directory with the [group B histories](../../../branches/README.md#reproduce) available. Substitute the chosen frozen checkpoint for the example weights.

```sh
set -eu
out=$(mktemp -d)
weights=../../selected/model.f32
root=/tmp/prism-decision-test
sh build.sh "$out"
"$out/run" --bench "$weights" "$root" B 20 "$out/predictions.csv" "$out/samples.u16" > "$out/trials.csv"
python3.11 -B audit.py "$out/trials.csv" "$out/predictions.csv" "$out/samples.u16"
clang++ -std=c++20 -O3 -ffp-contract=off -dynamiclib ../export.cpp -o "$out/features.dylib"
python3.11 -B parity.py "$out/run" "$out/features.dylib" "$weights" "$root" 110 210
```

Append `--reference path/to/sightlines.csv` to the audit to check the 340 opacity predictions against a separate full-volume evaluation with the same model. For group D, change the benchmark selector to D and use `--group D` in the audit with matching histories and reference files.

The optional sample file contains little-endian uint16 densities in ascending scene ID order, shape `[20,17,27,13]` for scene, shutdown delay, ray and position on the ray. B comprises 110–119 and 210–219. D comprises 130–139 and 230–239. Each view spans three z planes, nine x columns per plane and thirteen y samples per column. The view is fixed from the rounded center of mass of the controlled source. The opacity reduction uses double precision and a fixed ray order.

For [the evaluator](../../eval/score.py), run `run weights.f32 multi all_frames` with lowercase true or false for both flags. Standard input holds exactly three 32³ little-endian uint16 planes, ordered by frames 1, 15, 16, with x fastest. Standard output is uint16 of shape `[17,16,32,32,32]` or `[17,1,32,32,32]` for the final step alone.

## What is measured

The timer starts with a compressed Prism checkpoint. It covers the [same Rust restoration used for Metal](../../metal/seed.rs), full-grid source and plume statistics, feature extraction, model inference, quantization, sample gathering and 17 finished opacity scores. Each call recomputes from the checkpoint. File I/O, checkpoint construction, fixed probe coordinates, weights, workspace allocation and parity checks are outside timing. A 351-point request still scans all 32³ observations for global features.

Each scene has two warmups per method, then an even number of paired trials with alternating order. Both paths evaluate the final frame of all 17 schedules. **View** asks for 351 cells. **All** asks for 32,768 and gathers the same 351. Both evaluate features at every requested location and skip downstream matrix products when feature 255 forces zero. They share the same readout and the same 352-row BLAS blocks with ignored padding. The 17 delays use one shared trunk per point. A NEON kernel computes only the final readout column over delays, retaining channel order and quantizing with nearest-even rounding and saturation. Earlier frames in the separate all-frame path share the always-on prediction up to each shutdown.

Before timing each scene, the runtime checks exact restoration and compares all 32,768 optimized feature rows with [the training definition](../features.h). It computes an independent all-frame reference with SGEMM. Every timed result must agree exactly on all 5,967 requested densities and all 17 scores. The audit recomputes every opacity from the raw samples and checks trial completeness and order. Optional PyTorch parity uses the exported embeddings, separate f32 matrix and bias operations, and matching compiler contraction settings for the feature extractor. Fused operations or different BLAS backends can change rounding. Agreement tests the execution paths. Accuracy against actual simulated smoke requires the separate evaluator.
