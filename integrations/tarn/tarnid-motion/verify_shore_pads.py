"""Measure the skinned forepaw surface against rendered terrain in a native walk review.

Run the shoreline review with -TarnidForeReview -TarnidPadTrace. Pass its Unreal
log to this script with the same Build meshes and shoreline content installed.
"""

from collections import defaultdict
from pathlib import Path
import json
import sys

import numpy as np
from scipy.spatial.transform import Rotation

from build import D, Glb, rig
from plantar import pad_samples


class ShoreGround:
    def __init__(self, content):
        self.bed = np.fromfile(content / "shore.bin", "<f4").reshape(129, 129, 2)
        self.relief = np.fromfile(content / "shore-relief.bin", "u1").reshape(128, 128)

    def vertex(self, xy):
        i, j = np.minimum(np.floor(xy).T.astype(int), 127)
        u, v = (xy.T - np.array([i, j]))[:, :, None]
        a, b, c, d = (
            self.bed[j, i],
            self.bed[j, i + 1],
            self.bed[j + 1, i],
            self.bed[j + 1, i + 1],
        )
        ground, water = (
            100
            * np.where(
                u + v < 1,
                a + u * (b - a) + v * (c - a),
                d + (1 - u) * (c - d) + (1 - v) * (b - d),
            )
        ).T
        ix, iy = (np.floor(xy * 32 + 0.5).astype(int) % 128).T
        fade = np.clip((8 - np.max(abs(xy - 64), axis=1)) * 0.5, 0, 1)
        return ground + (self.relief[iy, ix] / 255.0 - 0.5) * 5 * fade * np.clip(
            abs(ground - water) / 6.0, 0, 1
        )

    def height(self, points):
        xy = np.clip(points[:, :2] / 50.0 + 64, 0, 127.9999)
        step = np.where((xy >= 56) & (xy < 72), 1 / 16, 1)
        cell = np.floor(xy / step) * step
        u, v = ((xy - cell) / step).T
        dx = step * [1, 0]
        dy = step * [0, 1]
        a, b, c, d = [self.vertex(cell + offset) for offset in (0, dx, dy, dx + dy)]
        return np.where(
            u + v < 1,
            a + u * (b - a) + v * (c - a),
            d + (1 - u) * (c - d) + (1 - v) * (b - d),
        )


def read_capture(path):
    animals = defaultdict(dict)
    for line in path.read_text().splitlines():
        _, sep, record = line.partition("TARN_PAD_SKIN ")
        if not sep:
            continue
        frame, name, phase, bone, *values = record.split()
        # Each standard 210-frame side review starts with a straight walk,
        # then switches to a charged jump. Keep the steady part of the walk.
        if 14 <= int(frame) % 210 < 123:
            animals[name].setdefault((int(frame), float(phase)), {})[bone] = np.array(
                values, float
            )
    if not animals:
        raise ValueError("Capture has no native walk pad traces")
    return animals


def measure(species, frames, shore):
    path = D / "Build" / (species + ".glb")
    model = Glb(path)
    rig.bind(model)
    clip = json.loads(path.with_suffix(".json").read_text())["clips"]["Walk"]
    bind_cm = model.rest[:, [0, 2, 1]] * 100
    result = {}
    for k, side in [(1, "L"), (3, "R")]:
        stems = ("UpperFore", "LowerFore", "Carpus", "ForePaw", "ForeKnuckle")
        chain = [
            rig.indices[name]
            for stem in stems
            if (name := stem + "_" + side) in rig.indices
        ]
        faces, bary = pad_samples(model, chain)
        ids, indices = np.unique(faces, return_inverse=True)
        indices = indices.reshape(faces.shape)
        gaps = []
        for (_, phase), bones in frames.items():
            stance = ((phase + clip["offsets"][k]) % 1) / clip["duties"][k]
            if not 0.16 < stance < 0.80:
                continue
            if not all(bone in bones for bone in rig.joint_names):
                raise ValueError(
                    f"Incomplete native pose for {species} at phase {phase}"
                )
            transform = np.array([bones[bone] for bone in rig.joint_names])
            matrix = (
                Rotation.from_quat(transform[:, :4]).as_matrix()
                * transform[:, None, 7:10]
            )
            joints = model.joints[ids]
            weights = model.weights[ids]
            moved = np.einsum("nkij,nj,nk->ni", matrix[joints], bind_cm[ids], weights)
            moved += np.einsum("nki,nk->ni", transform[joints, 4:7], weights)
            sole = np.einsum("fv,fvi->fi", bary, moved[indices])
            gaps.append(10 * (sole[:, 2] - shore.height(sole)))
        if not gaps:
            raise ValueError(f"No planted samples for {species} {side}")
        heights = np.array(gaps)
        result[side] = dict(
            frames=len(gaps),
            sites_per_frame=len(bary),
            within_4mm_pct=round(100 * float(np.mean(abs(heights) <= 4)), 1),
            deeper_than_4mm_pct=round(100 * float(np.mean(heights < -4)), 1),
            median_clearance_mm=round(float(np.median(heights)), 1),
        )
    return result


if __name__ == "__main__":
    ground = ShoreGround(D.parent / "unreal-shore" / "Content")
    capture = read_capture(Path(sys.argv[1]))
    print(
        json.dumps(
            {n: measure(n, frames, ground) for n, frames in capture.items()}, indent=2
        )
    )
