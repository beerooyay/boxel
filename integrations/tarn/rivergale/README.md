# Rivergale native motion

Unity and Unreal consume a single rig and seven clips. The browser keeps its JavaScript Rivergale controller in `demo/`. The shared motion pack does not depend on Unity, Unreal, or the browser. Unreal's shoreline walk still feeds Tarn's Boxel contact and water effects.

## Build once

From this directory, using Python 3.11 or 3.12:

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r motion/requirements.txt
python motion/build_motion.py
python motion/verify_bundle.py
```

`source/RivergaleBase.glb` is the authored seed, with the ordered skeleton, coat, and paw weights. The build puts `Rivergale.glb`, sole samples in model coordinates, walk contact masks, and hashed clip metadata in `Build/`. Set `--source` to use another compatible seed or `--output` to keep parallel exports.

| Change | File |
| --- | --- |
| Clip timing, stride, contact order and rise angles | [tuning.py](motion/tuning.py) |
| Walk and front-paw follow-through | [walk.py](motion/walk.py), [forepaw.py](motion/forepaw.py) |
| Jog and sprint | [gaits.py](motion/gaits.py) |
| Two-paw stance and walk | [posture.py](motion/posture.py) |
| Jump and landing | [jump.py](motion/jump.py) |
| Joint limits, geometry, and skin | [rig.py](motion/rig.py), [contacts.py](motion/contacts.py), [skin_continuity.py](motion/skin_continuity.py), [articulation_skin.py](motion/articulation_skin.py) |

The authoring scripts use Rivergale's joint names and a parent-first, translation-only bind. Retarget a new creature to that contract or adapt the solver and contact regions for its proportions. The exported glTF is Y-up, +Z forward, in metres. Stroll and walk reuse the same clip at different speeds. The stance runs in reverse to return to all fours. The two jump clips share a takeoff and landing clock so a runtime can blend charge levels.

## Unity beach

Run `python unity/stage.py`, then open [the Unity project](unity/README.md) with Unity 6.3. The stage script copies the asset and generates C# timing constants from the shared metadata. Unity owns the input, pose blending, camera, and shoreline materials.

The Unity ground texture is [Coast Sand Rocks 02](https://polyhaven.com/a/coast_sand_rocks_02) from Poly Haven.

## Existing TarnShore project in Unreal

Copy the three files in [unreal/ShoreWalk](unreal/ShoreWalk/) into the existing project's `Source/TarnShore/`. Apply `unreal/shore-replay-clock.patch` once with `git apply` from the TarnShore project root to enable elapsed-time playback. Rebuild TarnShoreEditor, then run [install_motion.py](unreal/install_motion.py) in the full Unreal editor with `-ExecutePythonScript`. Set `TARN_RIVERGALE_BUNDLE` to use an export outside `Build/`. The importer checks all seven durations and writes the asset paths used by the shore replay.

On the TarnShore project, `./"Open Shoreline.command" -RivergaleShoreWalk -ShoreWalkOverview` runs the animated shoreline crossing. Add `-RecordShoreWalk -UseFixedTimeStep -FPS=60` for a frame sequence. With `-RivergaleShoreWalk` alone, the camera also follows the paw-contact details. This path plays the new walk and drives the existing sand and water effects from its paw joints. The other six clips are imported for use in the editor.

The existing TarnShore project supplies the landscape, materials, and Boxel runtime that the adapter loads.
