# Tarnid locomotion

Rivergale, Bracken, Pandan and Ajax each have 11 actions in their named GLB under `Build/`. Each library includes idle, walk, trot, canter, bound, leap, upright walk, upright idle, swim and both turns. The adjacent JSON records stride lengths, timings and paw contacts. The BIN and PADS files drive the Unreal shoreline controller.

[Watch all four animals](Sprint-and-spring-jumps.mp4) · [Watch the paws at half speed](Sprint-paw-and-jump-closeups.mp4) · [Motion capture credits](donors/README.md)

Run `python3 verify_actions.py` with NumPy and SciPy to check the exported clips. Run `python3 build.py --motion-only` to regenerate movement on the included meshes. Run `install.py` with the Unreal Editor Python runner in the existing Tarn shoreline project to import these libraries. The sibling unreal-shore directory contains the native module and locomotion configuration. The shoreline environment is a separate project asset.
