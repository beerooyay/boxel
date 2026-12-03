# Rivergale rig 2

A new skeleton and skin for Rivergale. It is built so the legs stay attached to the body and the shoulders carry the chest. Four procedural clips (Idle, Walk, Trot, Gallop) are baked onto it for Unreal.

![gaits](renders/gait_strips.jpg)

[Clip video, side view plus leg close-up](renders/rivergale_rig2_gaits.mp4) · [walk GIF](renders/rivergale_walk.gif) · [stride poses](renders/stride_poses_fore_hind.jpg) · [shoulder close-ups](renders/shoulder_closeups.jpg)

## Why the old rig broke

The playable rig (`../source/RivergaleBase.glb`) had three problems.

1. **The shoulder blade owned no skin.** `Scapula_L` was the main influence on 0 vertices. From 58 cm up to the withers, the foreleg column was weighted entirely to `Chest`. The upper arm only owned a strip at the bottom of the ribcage. When the leg swung, that strip slid under a rigid torso, so the leg looked detached and the armpit pinched.
2. **The bind was translation-only.** No bone had an orientation, which left IK and the Unreal retargeter with no hinge or twist axis to work from.
3. **The trunk was too short.** It had 3 trunk bones, 1 neck bone and 2-bone tail plumes.

## What rig 2 is

| | old | rig 2 |
| --- | --- | --- |
| Bones | 38 (+2 ears) | 55 (root + 54 deform) |
| Orientation | none | Y down the bone, X is the lateral hinge on every spine and limb bone |
| Trunk | Pelvis, Spine, Chest | pelvis, spine_01–04 |
| Neck | 1 | neck_01–03, head, jaw, ear_l/r |
| Forelimb | Scapula, UpperFore, LowerFore, ForePaw, Knuckle | scapula, upperarm, lowerarm, hand (metacarpus), fingers |
| Hindlimb | Thigh, Shin, Hock, HindPaw | thigh, calf, foot (metatarsus), toes |
| Tail | 4 plumes × 2 | tail_root + 4 plumes × 6, fitted along each plume's geodesic centreline |
| Scapula skin | 0 vertices | about 1,380 vertices per side. It owns the withers and upper shoulder (82–98 cm), and the upper arm owns 50–66 cm. |

The skin starts from Blender bone-heat weights on the welded mesh (Meshy split it into 10,603 pieces, and welding gives one connected surface). It is then cleaned up anatomically:
- nothing crosses the midline
- the girdle bones leave the dorsal and ventral midline to the trunk
- the ears own only the pinna and the skull goes to `head`
- the axial share is blended smoothly along the spine curve
- the lower legs are blended by projection along the bone chain, so the carpal pad and tufts follow the segment they sit on
- a light Laplacian pass smooths the result, with 4 influences per vertex

Every change is tested on **loaded poses**: a planted foreleg at full reach, at mid-stance and at push-off, plus a folded swing, with the same set for the hind legs. Rest-pose metrics don't test anything.

## Clips

All clips run in place at 30 fps. Each action carries `cycle_s`, `stride_m` and `speed_mps` extras for the runtime.

| Clip | Cycle | Stride | Footfalls |
| --- | ---: | ---: | --- |
| Idle | 4.0 s | | two breaths, weight shift, head turn, ear flick, plume sway |
| Walk | 1.467 s | 0.79 m | lateral sequence LH, LF, RH, RF (the order in `../unity/MOTION-RESEARCH.md`); duty 0.62 fore, 0.64 hind |
| Trot | 0.833 s | 1.16 m | diagonal pairs with a 1.5% stagger; duty about 0.5 |
| Gallop | 0.533 s | 1.67 m | rotary; the back arches in gather and opens in extension, with flight after the hind push |

The legs are driven by two-bone IK with reverse-foot paws:
- **Stance:** the wrist or hock lifts late in stance, and the paw rolls over its toe tips at push-off.
- **Swing:** the fore paw folds back at the carpus and unfolds before contact, while the hind hock flexes.
- **Scapulae:** they rotate with the humerus and slide up under load.

Spine roll and yaw travel forward from the pelvis. The head lags the shoulders and is steadied against the trunk. The plumes and ears carry travelling waves that lag further toward the tips.

## Build

You need Python 3.11.

```sh
python3.11 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
PYTHON=python ./build.sh       # about 30 s; writes Build/RivergaleRig2.glb and checks it
```

`build.sh` runs `prepare.py`, `build_rig.py`, `wstats.py`, `fix_weights.py`, `bake_export.py` and `verify_glb.py` in that order. `verify_glb.py` re-imports the GLB and checks that the baked clips reproduce the IK poses (max joint error 0.001 mm). `pose_test.py -- v2` and `render_clips.py -- Walk 2` render the clay review shots and need an EGL-capable Blender.

Where to change what:

| Change | File |
| --- | --- |
| Joint placement | `build_rig.py` |
| Skin clean-up | `fix_weights.py` |
| Gait timing, stride, lift, paw fold, body motion | `gaits_anim.py` (`WALK`, `TROT`, `GALLOP`, `idle_pose`) |
| IK and reverse-foot controls | `ctrl_rig.py`, `posekit.py` |

## Unreal

Import `Build/RivergaleRig2.glb` (glTF, metres, converted to centimetres on import). The four clips import as AnimSequences. For an IK Rig or retargeting, the chains are:
- spine: `pelvis` → `spine_04`
- neck: `neck_01` → `head`
- each foreleg: `scapula` → `fingers`
- each hindleg: `thigh` → `toes`
- each plume: `plume_<upper|lower>_<l|r>_01` → `_06`

Every bone has a real orientation, so Limb IK, foot placement and spring nodes work without per-bone fixes.

This is a parallel asset. The existing ShoreWalk adapter still expects the old joint names (`ForePaw_L` and so on) and the old clip set.

## Not done yet

- **Gallop** is a first pass. It needs more reach and a longer flight, ideally matched to reference footage.
- **Leap, swim and the upright stance/walk** have not been rebuilt on this rig. The timing research in `../motion/` still applies.
- **Plume and ear motion** is parametric. In Unreal, layer AnimDynamics or Control Rig springs on the plume chains for real follow-through.
- **Fore paw fold:** at full carpal flexion a small fur shard behind the wrist still stretches slightly.
