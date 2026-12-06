# Rivergale rig 2

A new skeleton and skin for Rivergale. It is built so the legs stay attached to the body and the shoulders carry the chest. Five procedural clips (Idle, Walk, Trot, Gallop, Jump) are baked onto it for Unreal.

![gaits](renders/gait_strips.jpg)

![jump](renders/jump_strip.jpg)

[Clip video, side view plus leg close-up](renders/rivergale_rig2_gaits.mp4) · [jump video](renders/rivergale_jump.mp4) · [jump GIF](renders/rivergale_jump.gif) · [fore-leg close-up, walk](renders/walk_foreleg_closeup.jpg) · [walk GIF](renders/rivergale_walk.gif) · [stride poses](renders/stride_poses_fore_hind.jpg) · [shoulder close-ups](renders/shoulder_closeups.jpg)

## Why the old rig broke

The playable rig (`../source/RivergaleBase.glb`) had three problems.

1. **The shoulder blade owned no skin.** `Scapula_L` was the main influence on 0 vertices. From 58 cm up to the withers, the foreleg column was weighted entirely to `Chest`. The upper arm only owned a strip at the bottom of the ribcage. When the leg swung, that strip slid under a rigid torso, so the leg looked detached and the armpit pinched.
2. **The bind was translation-only.** No bone had an orientation, which left IK and the Unreal retargeter with no hinge or twist axis to work from.
3. **The trunk was too short.** It had 3 trunk bones, 1 neck bone and 2-bone tail plumes.

## What rig 2 is

| | old | rig 2 |
| --- | --- | --- |
| Bones | 38 (+2 ears) | 63 (root + 62 deform, including 8 half-rotation helpers) |
| Orientation | none | Y down the bone, X is the lateral hinge on every spine and limb bone |
| Trunk | Pelvis, Spine, Chest | pelvis, spine_01–04 |
| Neck | 1 | neck_01–03, head, jaw, ear_l/r |
| Forelimb | Scapula, UpperFore, LowerFore, ForePaw, Knuckle | scapula, upperarm, lowerarm, hand (metacarpus), fingers |
| Hindlimb | Thigh, Shin, Hock, HindPaw | thigh, calf, foot (metatarsus), toes |
| Hinge helpers | none | wrist, knuckle, hock, toejoint (per side). Each copies 50% of the distal bone so the skin rolls over the joint |
| Tail | 4 plumes × 2 | tail_root + 4 plumes × 6, fitted along each plume's geodesic centreline |
| Scapula skin | 0 vertices | about 1,380 vertices per side. It owns the withers and upper shoulder (82–98 cm), and the upper arm owns 50–66 cm. |

The skin starts from Blender bone-heat weights on the welded mesh (Meshy split it into 10,603 pieces, and welding gives one connected surface). It is then cleaned up anatomically:
- nothing crosses the midline
- the girdle bones leave the dorsal and ventral midline to the trunk
- the ears own only the pinna and the skull goes to `head`
- the axial share is blended smoothly along the spine curve
- below the belly the legs carry no trunk weight and the left/right split is hard, so the inner paws can't be dragged by the spine or by the opposite leg
- the lower-leg hinges (wrist, knuckle, hock, toe joint) each blend proximal bone → helper → distal bone along a quadratic curve across the joint's bisector plane. Zone half-widths are 5 cm at the wrist and hock, 3.5 cm at the knuckle and 4 cm at the toe joint. The metacarpus is only about 9 cm long, so a wider wrist zone bends the whole paw like rubber. No vertex sits on a hard seam, so the paw can't tear away from the leg
- a light Laplacian pass smooths the result, with 4 influences per vertex

Every change is tested on **loaded poses**: a planted foreleg at full reach, at mid-stance and at push-off, plus a folded swing, with the same set for the hind legs. Rest-pose metrics don't test anything.

## Clips

The gaits run in place at 30 fps. Jump carries root motion. Each action carries `cycle_s`, `stride_m` and `speed_mps` extras for the runtime.

| Clip | Cycle | Stride | Footfalls |
| --- | ---: | ---: | --- |
| Idle | 6.0 s | | two breaths, weight shift, head turn, ear flick, plume sway |
| Walk | 1.467 s | 0.79 m | lateral sequence LH, LF, RH, RF (the order in `../unity/MOTION-RESEARCH.md`); duty 0.62 fore, 0.64 hind |
| Trot | 0.833 s | 1.16 m | diagonal pairs with a 1.5% stagger; duty about 0.5 |
| Gallop | 0.533 s | 1.67 m | rotary; the back arches in gather and opens in extension, with flight after the hind push |
| Jump | 1.30 s | 1.40 m | standing pounce: crouch, fore lift-off at 0.39 s, hind push-off at 0.52 s, 0.38 m arc, staggered fore landing at 0.91 s, hinds at 1.04 s, absorb |

The legs are driven by two-bone IK with reverse-foot paws:
- **Stance:** the wrist or hock lifts late in stance, and the paw rolls over its toe tips at push-off.
- **Swing:** the fore paw folds back at the carpus and unfolds before contact, while the hind hock flexes.
- **Scapulae:** they rotate with the humerus and slide up under load.

Spine roll and yaw travel forward from the pelvis. The head lags the shoulders and is steadied against the trunk. The plumes and ears carry travelling waves that lag further toward the tips.

### Jump

The jump is a one-shot with root motion. `root` carries the 1.40 m of ground travel, and `pelvis` carries the height, so in Unreal enable root motion on the AnimSequence and it ends exactly one jump-length ahead. The action extras give `loop: false`, `root_motion_m`, `takeoff_s` and `touchdown_s` for montage notifies.

- **Body:** a short rock back, then a crouch with the spine gathered. The front rises about 18° as the forelegs leave, and the spine extends hard through the hind push. The body rotates nose-down through the flight to land fore-first, compresses on landing and settles.
- **Forelegs:** they leave first, fold tight under the chest (about 110° at the carpus), then reach forward and unfold before contact. Left leads right by about a frame.
- **Hindlegs:** they roll over the toes and stream back after push-off, tuck under the belly, then swing forward to land near the fore spots.
- **Head and tail:** the head stays level against the body pitch and drops to watch the landing. The ears pin back while airborne, and the plumes counter the pitch with lag toward the tips.

### Distortion and leeway

`audit.py` poses every other frame of Walk, Trot and Gallop and reports the worst absolute edge stretch per joint pair, plus the IK reach.

| | before | now |
| --- | ---: | ---: |
| wrist seam | 11 cm | ≤ 5 cm, spread over the hinge |
| knuckle | 6 cm | ≤ 6 cm at peak swing fold only, spread |
| hock | 7 cm | gone from the list |
| max IK reach | 1.000 (locked straight, paws skate) | 0.999 eased (soft IK) |

**Soft IK** (`soft_reach`) eases each paw target in as the leg nears full extension, so knees and elbows never lock and pop. The thresholds sit above each leg's standing reach: fore 0.975 (a canine foreleg stands at 0.96), hind 0.90.

### Foreleg line

- **Elbows:** the fore pole targets sit 16 cm outboard of the elbow, so the elbows track slightly out instead of knocking in under the chest.
- **Swing:** the paw arcs about 2 cm outward at mid-swing so it clears the stance leg.
- **Carpal fold in swing:** 68° at walk, 75° at trot and 88° at gallop, in line with canine kinematics. The paw curls with the pads facing back and the toes together. See `renders/foreleg_hang_closeups.jpg`.
- **Jump crouch:** 15.5 cm deep with the chest dipped 6°.

### Cadence and life

- **Footfall accents:** each touchdown gives a short body settle, stronger at trot and gallop.
- **Neck and head:** the neck base absorbs each fore landing and the head rides it out a beat later, while staying stabilised against trunk pitch. A slow look-drift is built from whole-cycle harmonics, so it still loops. The jaw breathes with the stride and pants more at trot.
- **Ears:** they swivel independently and flop slightly on landings.
- **Tail:** the plumes bounce off each hind landing with lag up the chain, and the tips add a third-harmonic flick.
- **Idle:** now 6 s, with three breaths, a weight shift, a look left, three quick sniffs, a look right, an ear swivel toward a sound and a slow tail swish.

### Running leap

![leap](renders/gallop_leap_strip.jpg)

[leap video](renders/rivergale_gallop_leap.mp4) · [slow-motion GIF](renders/rivergale_gallop_leap_slowmo.gif)

`Gallop_Leap` (1.52 s, in place at gallop speed like `Gallop`) starts and ends on Gallop frame 0, so it drops in at any LH_down with no blend.
- **Approach:** one stride. In the second stride the hinds plant closer together (RH 0.12 → 0.095 of a stride) for a two-footed push.
- **Flight:** at RH toe-off the gallop clock pauses for 0.42 s, which is about 1.3 m extra at 3 m/s. The body flies a 30 cm arc, pitching 16° nose-up off the hinds and then nose-down onto the fores. The spine extends, then gathers.
- **Paws:** they follow a flight path on a time-since-takeoff clock. The forelegs tuck under the chest (100° carpal fold), then reach and unfold. LF lands exactly on its gallop footfall and RF 66 ms later. The hinds stream back off the push, then swing through under the belly.
- **Head, ears and tail:** the head stays level and watches the landing, the ears pin back, and the plumes counter the pitch with lag.

Markers: `takeoff` 0.776 s, `land_LF` 1.196 s, `land_RF` 1.262 s, `LH_down` at clip end.

### Charged jump and transitions

![charged](renders/charged_jump_strip.jpg)

| Clip | Length | Notes |
| --- | ---: | --- |
| Jump_Start | 0.33 s | stand to crouch; ends on the exact Hold/Launch pose |
| Jump_Hold | 1.2 s loop | hips wiggle while the chest and head stay locked on target; ears prick, tail tips twitch. Every overlay is zero at t=0, so there's no pop on entry or exit |
| Jump_Launch | 0.96 s | crouch to land to stand, 1.40 m root motion |
| Jump_Launch_Far | 1.11 s | same crouch, 2.10 m and 0.50 m high (full charge) |
| Walk_To_Trot / Trot_To_Walk | 2.22 s | two strides; footfalls morph between lateral-sequence and diagonal pairs with the phase integrated, so they start on the source gait's frame 0 and end exactly on the target's |
| Walk_Start / Walk_Stop | 1.47 s | the stride, lift, paw roll and body motion ramp together (minjerk), so frame 0 of Start is standing and its last frame is Walk frame 0 |

`seams.py` checks every edge of the transition graph. All joins are 0.00–0.15 mm, except a jump landing into Idle, which is 2–4 mm and covered by a 0.1 s blend. Idle frame 0 is exactly the standing pose. Every gait starts on LH touchdown. `Build/RivergaleRig2_clips.json` (also in each action's extras) lists loop flags, root motion, footfall sync markers (`LH_down`, `RF_up`, …), takeoff and landing markers, and the transition graph with blend times. Use the markers for Unreal sync groups so Walk, Trot and Gallop blend paw-for-paw.

The **withers, back of the neck and chest front** are no longer locked to the scapula. Part of that skin goes to the spine_04/neck_01 blend, and the chest now dips into each fore stance and rolls over the loaded leg.

## Build

You need Python 3.11.

```sh
python3.11 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
PYTHON=python ./build.sh       # about 30 s; writes Build/RivergaleRig2.glb and checks it
```

`build.sh` runs `prepare.py`, `build_rig.py`, `wstats.py`, `fix_weights.py`, `bake_export.py` and `verify_glb.py` in that order. `verify_glb.py` re-imports the GLB and checks that the baked clips reproduce the IK poses (max joint error 0.001 mm). `audit.py`, `seams.py`, `render_chain.py -- <dir>`, `render_charge.py -- <dir>`, `pose_test.py -- v2`, `fore_probe.py -- walk <dir>`, `jump_probe.py -- <dir>`, `stretch_probe.py` and `render_clips.py -- Walk 2` render the clay review shots and need an EGL-capable Blender.

Where to change what:

| Change | File |
| --- | --- |
| Joint placement | `build_rig.py` |
| Skin clean-up | `fix_weights.py` |
| Gait timing, stride, lift, paw fold, body motion | `gaits_anim.py` (`WALK`, `TROT`, `GALLOP`, `idle_pose`, `JUMP`/`jump_body`/`jump_pose`) |
| IK and reverse-foot controls | `ctrl_rig.py`, `posekit.py` |

## Unreal

Import `Build/RivergaleRig2.glb` (glTF, metres, converted to centimetres on import). All clips import as AnimSequences. For an IK Rig or retargeting, the chains are:
- spine: `pelvis` → `spine_04`
- neck: `neck_01` → `head`
- each foreleg: `scapula` → `fingers`
- each hindleg: `thigh` → `toes`
- each plume: `plume_<upper|lower>_<l|r>_01` → `_06`

Every bone has a real orientation, so Limb IK, foot placement and spring nodes work without per-bone fixes.

This is a parallel asset. The existing ShoreWalk adapter still expects the old joint names (`ForePaw_L` and so on) and the old clip set.

## Not done yet

- **Gallop** is a first pass. It needs more reach and a longer flight, ideally matched to reference footage.
- **Swim and the upright stance/walk** have not been rebuilt on this rig. The timing research in `../motion/` still applies.
- **Plume and ear motion** is parametric. In Unreal, layer AnimDynamics or Control Rig springs on the plume chains for real follow-through.
- **Trot ↔ Gallop** still use a sync-group blend. Their body models differ (the gallop's arch/extension against the trot's wave), so a phase morph like Walk ↔ Trot needs its own design.

## Web demo staging

`python3 tools/stage-rivergale-rig2.py /path/to/gltfpack` builds the playable assets in
`demo/tarnid-rigs/` from `Build/RivergaleRig2.glb` and updates Aven's entry in
`profiles.json`. The Python staging step uses NumPy, SciPy and Pillow.

- The player chooses **Aven** in the valley. The source files retain the Rivergale rig key.
  Gallop ships as `Bound` and Jump as `Leap`. The controller plays the authored walk
  starts and stops, matches paw contacts across moving gait changes, and plays the
  held crouch, two launches and bounding leap.
- Codex's web clips (Canter, Swim, Upright, UprightIdle, TurnLeft/Right) are carried over
  from the previously staged GLB: bones renamed, rest deltas folded in, hinge helpers
  synthesised as `slerp(rest, distal, .5)` (matches the baked clips to 0.04 deg).
- Paw probes are sampled from the left soles and mirrored.
- In the web build Aven travels 1.04 m per full walk cycle, 1.44 m at a trot,
  1.65 m at a canter and 1.96 m in a bound. These distances drive the movement
  clock and the reach of all four paws. The shoulder blade moves with the foreleg
  so the elbow can retain a bend at full reach. Each hind paw turns about its
  hock. The outer digits follow the line of travel and the thumbs sit on the
  inside. The sole probes follow the same toe shape as the visible skin.
  The neck reaches forward as Aven takes his first step, then returns upright at rest.
- The browser walk tops out at 1.25 m/s. Gait changes begin at 1.39 m/s for trot,
  1.95 m/s for canter and 2.85 m/s for bound. The clips carry the spine and neck cadence.
- The trot and gallop source clips use Claude's wider back and neck motion. The
  runtime also carries his wider-elbow and straighter-hock stance, alongside the
  existing expressions and tail gather. A partial horizon response steadies
  the eyes through the stride.
- The web bake uses one contact schedule for its trot, canter and bound. Each
  paw sweeps back during support at travel speed and eases into and out of a
  separate swing arc. The bake solves the elbows and hocks against those sole
  paths and joins both pairs of legs to the running leap. Ground gait phase
  follows distance, and the controller scores the visible sole paths when
  choosing the incoming phase and blend length.
- Tap, charged, and running jumps share the web spring bake in
  `tools/aven_jump.py`. The forelegs brace and release while the back paws
  still carry the push. The hips lower and the rear hocks fold around the
  planted pads from crouch through forepaw release. The hocks and toe joints
  keep their lengths and turn together through flight. The staged profile
  carries the spring's takeoff and landing times. The runtime eases the baked
  height around the collision arc.

- Jump transitions carry the displayed joint velocities into the incoming pose.
  Supporting paws briefly retain their ground contact as the blend releases.
