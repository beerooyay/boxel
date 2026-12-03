# Foreleg motion sources

[Watch the dog and fox forelegs side by side](Dog-and-fox-forelegs.mp4)

## Canine motion capture

The numerical donor is Lei Han et al., *Lifelike Agility and Play in Quadrupedal Robots using Reinforcement Learning and Generative Pre-trained Models*, Figshare, 2024, licensed under CC BY 4.0. The publisher supplies the raw optical motion-capture BVHs. This folder contains an adaptation by the Tarn project: forward kinematics, stride selection, contact estimation, phase resampling and median aggregation. Keep this attribution with the curves and derived animations when distributing them. [Publisher record and credits](https://doi.org/10.6084/m9.figshare.24968946) · [Original archive](https://ndownloader.figshare.com/files/43971117) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

The source archive MD5 is `746d592726eb7411f084518bfa1f3791`. To regenerate the JSON, run `python3 extract.py /path/to/raw_bvh_data.zip` with NumPy and SciPy installed. The JSON records the source file and exact frame indices for every cycle.

| Action | Captured source | Samples used | Internal elbow angle |
|---|---|---|---:|
| Walk | dog_quad_walk_001 | 64 cycles, median at aligned phase | 128–178° |
| Fast diagonal gait | dog_quad_run_001 | 8 cycles, median at aligned phase | 124–176° |
| Jump | dog_jump_006 | Frames 425–538 of a single take at 120 Hz | 83–178° |

Elbow angle uses shoulder → elbow → wrist, with 180° at extension. Wrist angle uses elbow → wrist → digit. The distal direction measures the wrist-to-digit vector relative to down in the dog's sagittal plane, positive forward. The curves preserve the source's changing wrist flexion during swing. The jump's left forepaw lifts near frame 433 and lands near 507. The hind paws finish pushing near 452 and return near 526. These event frames are estimates from pad height.

The walk and fast-gait endpoints come from pad height and low world-space pad velocity. We select strides with forward displacement and alternating forefeet, then distinguish the faster diagonal samples using the hind-paw timing. The original take is named “run”. “Trot” is the Tarn controller slot and the diagonal pattern selected from the take. Estimated duty is the low-velocity planted fraction. Normalize each source interval independently to preserve this timing when mapping into the target duty factor. The walk and fast profiles store dimensionless forward advance and lift, plus angles in degrees. The jump adds pad position relative to the shoulder, divided by humerus-plus-forearm length. These captures represent one dog's actions.

## Independent fox animation comparison

The alternative is the **Khronos Fox** sample. PixelMannen created the model (CC0), tomkranis rigged and animated it (CC BY 4.0), and AsoboStudio and scurest converted it to glTF (CC BY 4.0). The comparison is a Tarn adaptation visualizing forward-kinematic joint tracks from the distributed asset. The forepaw endpoint is an attached point estimated from the distal paw vertices because the hand bone ends the fox chain. [Original sample, credits and licenses](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/Fox) · [Animated fox](https://sketchfab.com/3d-models/low-poly-fox-by-pixelmannen-animated-371dea88d7e04a76af5763f2a36866bc) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

The fox walk opens and closes the elbow through **86–180°**, a substantially deeper fold than the captured dog's median walk at **128–178°**. The fox run uses **84–153°**, while the dog's fast diagonal profile uses **124–176°**. The fox asset offers Survey, Walk and Run. The dog archive supplies separate jump takes and an explicit digit marker. For these tarnids the dog provides the stronger source for elbow/wrist timing and separate takeoff and landing phases. The fox remains an independent hand-keyed comparison.

The comparison video shows actual individual cycles in shoulder-relative coordinates at 65% speed. The dog walk uses frames 10215–10316 and the fast diagonal cycle uses 2587–2651. Each was chosen for stride length and duty near the selected cycles' medians. The shoulder point stays fixed to make the joint angles legible. Absolute world foot slip cannot be read from this view.
