# Fresh paired smoke histories

Training uses 80 scene seeds, split evenly between one and four emitters. Development uses 10 new seeds, five per group. Each seed has two 32-frame Blender Mantaflow bakes on a 32³ grid. The split unit is the whole scene. [Manifest](manifest.csv) records the exact schedule, density and configuration digests for all 180 histories.

| Split | Single emitter IDs | Four emitter IDs | Keep | Cut at frame 17 | Later cut |
|---|---|---|---:|---:|---:|
| Train | 40–79 | 300–339 | 80 | 40 | 40 |
| Dev | 80–84 | 340–344 | 10 | 10 | 0 |

Frames start at 1. The keep arm runs continuously. Even training IDs and all development IDs have an immediate cut arm. Odd training IDs have a later cut after 1–15 more ticks. For each training range, subtract its first ID to obtain i. The delay for odd i is 1 + (floor(i/2) mod 15). Delays 1–5 thus appear twice in each source group.

Each scene directory is named `{sid}-{arm}` and contains the original `config.json` and `density.u16` in little-endian frame, z, y, x order. Frame 1 is the source template. In a four-emitter scene the switch controls only the last emitter, in x < 16 and y < 16. The other three stay on. `on_frames` counts consecutive on frames of the controlled emitter.

## Replay

Run from this directory with Python 3.11 and NumPy. Use a fresh destination and keep assertions enabled.

```sh
out=$(mktemp -d)
python3.11 -B fresh.py "$out"
python3.11 -B audit.py "$out"
```

[Generator](fresh.py) runs the unmodified [Blender script](../../branches/bake.py) with up to four simultaneous single-thread processes and OMP_NUM_THREADS=1. The reference is Blender 5.1.0 build adfe2921d5f3 on macOS arm64. Set BLENDER to override the macOS executable path. SHA-256 of the bake script is `de79152838634beab63febc987859fc6154c7d827cbc05efbfef01b1ec00e3b6`. Changes to the solver or platform may affect byte identity.

Each completed pair enters the output manifest atomically after a byte-for-byte prefix check and a first-divergence check. [Audit](audit.py) additionally checks exact reference digests, unique prefixes through frame 16 across all seeds, matched emitter settings, source placement and split membership. Bakes and their logs stay outside Git. Intermediate caches and project files generated inside the staging directory are removed after each successful run.

## Independent Group D

Use a separate folder for the [held-out manifest](group-d.csv). IDs 130–139 have one emitter and 230–239 have four. For every seed, simulate all 17 schedules. The resulting 340 histories support a matched comparison across decisions on 20 held-out scenes. All 17 alternatives share frames 1 through 16. Keep these IDs out of training and model selection.

```sh
test_out=$(mktemp -d)
python3.11 -B fresh.py "$test_out" --group-d
python3.11 -B audit.py "$test_out" --group-d
```

In this mode the generator publishes only complete 17-schedule sets. The same checks cover the first frame of divergence for all 320 edited histories. Treat the 20 independent scene IDs as sampling units. The sibling schedules share the same initial state.

## Additional schedules on the original 90 seeds

An [extra schedule per seed](extras.csv) gives each training and development scene three bakes, comprising keep, cut and one delayed cut. The additional 80 training and 10 development histories preserve the train/dev split. Odd training IDs add a cut at frame 17. Even training IDs add a delayed cut using 1 + ((floor(i/2) + 7) mod 15) more steps. All development IDs add a delayed cut after seven more steps.

With the original paired output in `$out`, store the extras separately. Join both manifests on `sid` and filter by `arm` to load all three schedules.

```sh
more=$(mktemp -d)
python3.11 -B fresh.py "$more" --extras-from "$out"
python3.11 -B audit.py "$more" --extras-from "$out"
```

The generator verifies each new action against its original keep arm. The audit validates all 270 histories together and checks the original and extra manifests independently.
