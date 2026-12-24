# Group E · held-out smoke histories

[Group E](group-e.csv) continues the [preceding smoke experiment](../../forecast/README.md). The test has 60 one-source scenes (IDs 140–199) and 60 four-source scenes (240–299). Each seed is evaluated at 17 schedules, giving 2,040 simulator runs. Statistical resampling should use the 120 scene seeds as units. Sibling schedules and targets on the same scene share observations.

Each run uses the unchanged [Blender generator](../../branches/bake.py), seeded by scene ID plus 8,255. The controlled emitter stays on through frame 16. It then stops immediately or after 1–15 additional frames, or continues through frame 32. The fourth emitter in the low-x, low-y quadrant is the controlled source in multi-source scenes. Other emitters continue. A run writes `config.json` and `density.u16` within `{id}-{arm}`, where the arm is `keep`, `cut` or `wait1` through `wait15`. Density is a little-endian uint16 array in frame, z, y, x order of shape 32 × 32 × 32 × 32.

## Replay

Run from this folder on macOS arm64 with Python 3.11. Reference bakes used Blender 5.1.0 build adfe2921d5f3 and up to nine concurrent single-thread processes. The `BLENDER` environment variable can override the executable path. Solver versions and platforms can affect byte identity. Allow about 4 GiB for the output, additional temporary space and a 5 GiB free-space reserve. Disable Python optimization so assertions run.

```sh
set -eu
e=$(mktemp -d)
python3.11 -B fresh.py "$e" --workers 6
python3.11 -B audit.py "$e"
```

[Generation](fresh.py) checks the generator digest, then publishes the manifest atomically after each complete scene. A worker only promotes finished bakes from staging. Successfully published runs can be reused at the same destination. Leave logs and large histories outside Git.

[Audit](audit.py) verifies both files per run against the archived hashes. It also checks the controls, identical emitter configurations within a scene, shared density bytes through the scheduled frame, divergence at the very next frame, and uniqueness of finished histories. It makes no predictions or measurements of policy accuracy.

## Prior-scene isolation

The [prior signatures](prior.csv) come from the 1,654 archived runs across 192 earlier seeds. For each seed they cover frame 1, all 16 observation frames, and exactly the three input planes (1, 15, 16) of the previous predictor. The E audit rejects both seed collisions and identical observation hashes. New seeds stay within the same simulator distribution. Success on E alone says little about shifts in physics or source layouts.

To independently rebuild and compare the prior signatures, place the original [training and A/B/C](../../branches/README.md#reproduce) and [paired, additional and D](../../forecast/bakes/README.md) outputs under one parent using the six folder names in `audit.py`. For the original local paths, run the following.

```sh
python3.11 -B audit.py "$e" --prior-root /tmp
```

This additionally checks each previous density file against its original manifest. Using the archived signatures alone is sufficient to run the structural E audit.
