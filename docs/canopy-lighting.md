# Tarn canopy lighting · 29 November 2026

The reported veil could be reproduced beneath a valley maple. Removing the screen-space shafts alone did little for that particular view. In the public build, disabling the local mist visibly restored detail in the grass and bark. The dry-air term was scattering light through the canopy even on a clear day.

## Where the light comes from

| Stage | Finding and change |
|---|---|
| Screen-space shafts | Retired the radial sky sampler, its framebuffer, attachment, bindings and composite from the playable renderer. It estimated openings from brightness in the camera image and could add light over the shadow-aware atmosphere. |
| Local air | One quarter-resolution pass integrates the first 32 metres using scene depth, canopy, moisture and the actual sun shadows. Suspended dust is thinner, drifts in world coordinates and responds to cloud cover. Dry samples can skip the moisture lookup. Depth-aware reconstruction still protects foreground edges. |
| Distance haze and reflections | Material shaders formerly integrated the valley's low inversion through those same first 32 metres. The main view now starts that component beyond the local volume. The water reflection still integrates the full sightline because it has no separate local volume. Molecular distance haze is retained. |
| Lightweight shadows | Simplified tree crowns now cast into the lightweight shadow map. Fine foliage is omitted from that map to bound the cost. |
| Bloom and history | Bloom still handles bright highlights, and temporal reconstruction still stabilizes the scene. In the measured canopy crop, toggling bloom had negligible effect. The local mist is composited after scene history. |

## Matched frames

The live baseline was revision `0f28ed1`. The normal Chrome renderer was held at a fixed clock, camera, weather and sun angle, then rendered eight times before capture. Camera position was (21.12, terrain + 1.65, 35.43), yaw −1.36, pitch 0.12 and day angle 0.30. The 800 × 310 crop from (50, 264) of the 900 × 624 image covers the trunk, undergrowth and ground.

| Effect disabled in that view | Mean absolute grayscale change, live (0–255) | Revised |
|---|---:|---:|
| Local mist | 3.22 | 0.59 |
| Screen-space rays | <0.01 | Removed |
| Bloom | <0.01 | <0.01 |

These are changes in displayed pixel values for one sightline. They do not measure the density of mist throughout the valley. Clear, dusk and rainy scenes were also rendered in Chrome and in lightweight WebKit on macOS.

## GPU timings

Chrome 158, WebGL2 through Metal on an M4 Max, 960 × 600, HDR and 4× MSAA. Two runs per build, in opposite orders. Each cell lists the two separate run results in milliseconds. Driver queries for the whole frame and the post-processing chain sampled alternating sets of frames. Each view included 180 measured frames. All runs completed with zero graphics errors or invalid timer intervals.

| View and scope | Live medians | Revised medians | Live p95 | Revised p95 |
|---|---:|---:|---:|---:|
| Toward canopy light, whole frame | 14.44 / 14.61 | 13.87 / 14.36 | 17.67 / 19.36 | 16.29 / 19.96 |
| Toward canopy light, post-processing | 3.72 / 3.58 | 3.52 / 3.76 | 7.02 / 6.15 | 7.31 / 6.87 |
| Facing away, whole frame | 9.87 / 10.65 | 9.62 / 10.25 | 12.52 / 13.75 | 12.44 / 12.70 |
| Facing away, post-processing | 2.23 / 2.08 | 2.21 / 2.17 | 3.96 / 3.94 | 5.21 / 3.24 |

One conditional graphics pass and its render target are gone. Post-processing times overlap across runs. Whole-frame medians were slightly lower in these two views, and the slow end varied. A steady FPS improvement on phones still requires a physical-device measurement.

To repeat, serve each revision on its own local port and point the revised harness at each. Use the same Chrome installation and machine for both.

```sh
CHROME_CHANNEL=chrome UNCAPPED=1 LIGHTING=1 ROUTE=canopy-sun,canopy-away \
  node bench/performance.cjs http://127.0.0.1:8733/demo/ 960 600
```
