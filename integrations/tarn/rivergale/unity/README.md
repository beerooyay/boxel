# Rivergale Beach

This Unity 6.3 test project uses the same rig for a variable-speed forearm-led walk, a diagonal jog, a bounding sprint, an upright walk, and a jump. Accelerating blends through the ground gaits, and sole samples correct floor clearance as the poses blend. E switches between all fours and the hind-leg stance. The terrain comes from Tarn's existing shoreline grid. The materials and water here are a compact Unity preview.

Open the project with `Open Rivergale Beach.command` after activating Unity. The launcher imports the assets and creates the beach scene on first open. If you open the project through Unity Hub, choose **Tarn → Open Rivergale Beach** in the editor. Press **Play** and focus the Game view.

- **WASD or arrows** to move and turn.
- **Option** to stroll, **Shift** to jog, and **Control** to sprint.
- **E** to change stance. Move forward once Rivergale is upright.
- **Hold and release Space** to jump from all fours. A tap keeps the little hop. Full charge takes 0.8 s.

[Gait research and measured rig heights](MOTION-RESEARCH.md)

The first import resolves glTFast from the Unity package registry. The project uses the Built-in Render Pipeline.

A ready-to-open project ZIP includes the exported asset. In a Boxel checkout, build the shared package with `python3 ../motion/build_motion.py`, then run `python3 stage.py` here. This copies the rig and soles and generates the C# clip timing from the bundle.
