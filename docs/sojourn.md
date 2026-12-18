# Sojourn

The player uses [Rock Golem – Humanoid FREE](https://www.cgtrader.com/items/7308354/download-page) by [andriichykrii](https://www.cgtrader.com/designers/andriichykrii). The model and maps are third-party assets. Keep the FBX and original textures outside the repository.

## Rebuild

Run these from the repository root with Blender 5.1 and Python with Pillow installed.

```sh
blender -b --factory-startup --disable-autoexec --python tools/stage-sojourn.py -- "$HOME/Desktop/SK_GolemHumanoid.fbx" "$HOME/Desktop/textures"
python3 tools/sojourn-textures.py "$HOME/Desktop/textures"
node --test tests/explorer.mjs
```

The mesh stores inverse binds for the existing Sojourn motion frames. Finger and twist weights join their parent segments. Crystal tips grow relative to their attachment seams. The four channels of the relief map carry the two tangent normal components, emission and smoothness. Five stone finishes share that map. Only the active finish stays resident after a swap.

In Traveler, drag the model or focus it and use the arrow keys to turn it. The preview uses the same skin with neutral lighting. Changes save locally under `tarn.sojourn`.
