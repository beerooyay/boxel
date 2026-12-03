"""Sample the underside of one paw at equal-area stations in the standing footprint."""

import numpy as np
from scipy.spatial.transform import Rotation


def pad_samples(model, chain):
    paw = model.rest
    end = model.skin["joints"][chain[-1]]
    center = -model.bind_inverse[chain[-1], :3, 3]
    floor = model.rest[:, 1].min()
    # Include faces weighted to a separate pad or digit child as well as the wrist.
    nodes = set(chain[-2:])
    nodes.update(
        i
        for i, node in enumerate(model.skin["joints"])
        if model.parents.get(node) == end
    )
    belongs = (model.weights * np.isin(model.joints, list(nodes))).sum(1) > 0.35
    eligible = (
        belongs & (paw[:, 0] * center[0] > 0) & (abs(paw[:, 2] - center[2]) < 0.22)
    )
    near = eligible & (paw[:, 1] < floor + 0.045)
    triangles = model.triangles[
        near[model.triangles].any(1) & eligible[model.triangles].all(1)
    ]
    if len(triangles) == 0:
        return np.empty((0, 3), dtype=int), np.empty((0, 3))
    a, b, c = paw[triangles].astype(float).transpose(1, 0, 2)
    u, v = b - a, c - a
    det = u[:, 0] * v[:, 2] - u[:, 2] * v[:, 0]
    valid = abs(det) > 1e-10
    u, v, a, det, triangles = (arr[valid] for arr in (u, v, a, det, triangles))
    corners = []
    bary = []
    low, high = np.quantile(paw[near][:, [0, 2]], [0.06, 0.94], axis=0)
    for x in np.linspace(low[0], high[0], 13):
        for z in np.linspace(low[1], high[1], 17):
            i = ((x - a[:, 0]) * v[:, 2] - (z - a[:, 2]) * v[:, 0]) / det
            j = (u[:, 0] * (z - a[:, 2]) - u[:, 2] * (x - a[:, 0])) / det
            hits = np.flatnonzero((i >= 0) & (j >= 0) & (i + j <= 1))
            if not len(hits):
                continue
            y = a[hits, 1] + i[hits] * u[hits, 1] + j[hits] * v[hits, 1]
            k = hits[np.argmin(y)]
            if y.min() <= floor + 0.032:
                corners.append(triangles[k])
                bary.append((1 - i[k] - j[k], i[k], j[k]))
    return np.asarray(corners, dtype=int).reshape(-1, 3), np.asarray(bary).reshape(
        -1, 3
    )


class PadSupport:
    """Fit the bearing surface after the wrist and digit have taken their pose."""

    def __init__(self, model, chain, articulated_digit=False):
        self.has_digit = articulated_digit
        faces, bary = pad_samples(model, chain)
        self.available = len(faces) >= 4
        end = model.skin["joints"][chain[-1]]
        follows_foot = [chain[-1]] + [
            i
            for i, node in enumerate(model.skin["joints"])
            if model.parents.get(node) == end
        ]
        weight = (model.weights * np.isin(model.joints, follows_foot)).sum(1)
        center = -model.bind_inverse[chain[-1], :3, 3]
        vectors = model.rest[faces] - center
        self.foot = np.einsum("ij,ij,ijk->ik", bary, weight[faces], vectors)
        self.wrist = np.einsum("ij,ij,ijk->ik", bary, 1.0 - weight[faces], vectors)

    def settle(self, tip, foot, target, distal, contact, ground):
        if not self.available:
            return tip, foot, target - tip.apply(distal)
        # Bring the digit and wrist closer together through loading. Their
        # blended influences otherwise lift the palm even with a level toe.
        relative = (tip * foot.inv()).as_rotvec()
        fraction = np.linalg.norm(self.wrist) / max(
            np.linalg.norm(self.foot) + np.linalg.norm(self.wrist), 1e-9
        )
        foot = Rotation.from_rotvec(relative * min(0.46, fraction) * contact) * foot
        points = tip.apply(self.wrist) + foot.apply(self.foot)
        # Estimate the plane from the interior tread. Isolated claw tips and fur
        # at the silhouette give unstable normals if used as support points.
        centered = points - points.mean(0)
        sx, sz = np.linalg.lstsq(centered[:, [0, 2]], centered[:, 1], rcond=None)[0]
        vector = np.array([-sz, 0.0, sx])
        angle = np.linalg.norm(vector)
        if angle > 1e-8:
            rotation = Rotation.from_rotvec(
                -vector / angle * min(np.arctan(angle), 0.39) * contact
            )
            tip = Rotation.from_rotvec(rotation.as_rotvec() * 0.48) * tip
            foot = (
                Rotation.from_rotvec(rotation.as_rotvec() * (1.0 + 0.65 * fraction))
                * foot
            )
            points = tip.apply(self.wrist) + foot.apply(self.foot)
        if self.has_digit:
            # The long carpus and the digit share the same skin. Fit their
            # rotations independently to the distributed load across the palm.
            for _ in range(3):
                wrist_points = tip.apply(self.wrist)
                digit_points = foot.apply(self.foot)
                points = wrist_points + digit_points
                jac = np.column_stack(
                    (
                        -wrist_points[:, 2],
                        wrist_points[:, 0],
                        -digit_points[:, 2],
                        digit_points[:, 0],
                    )
                )
                # Keep sagittal flexion small while allowing the inside and
                # outside edges of the pad to settle together.
                wrist_mobility = np.array([0.035, 0.25])
                jac[:, :2] *= wrist_mobility
                jac -= jac.mean(axis=0)
                height = points[:, 1] - points[:, 1].mean()
                stability = len(height) * 0.00010
                angles = np.linalg.solve(
                    jac.T @ jac + stability * np.eye(4), -jac.T @ height
                )
                angles = np.clip(angles, -0.24, 0.24) * contact
                tip = (
                    Rotation.from_rotvec(
                        [
                            wrist_mobility[0] * angles[0],
                            0.0,
                            wrist_mobility[1] * angles[1],
                        ]
                    )
                    * tip
                )
                foot = Rotation.from_rotvec([angles[2], 0.0, angles[3]]) * foot
            points = tip.apply(self.wrist) + foot.apply(self.foot)
        low, bearing = np.percentile(points[:, 1], [1, 26])
        bearing = min(bearing, low + 0.0035)
        target[1] += contact * (ground - bearing - target[1])
        return tip, foot, target - tip.apply(distal)


def write_pad_probes(model, destination):
    """Export distributed sole samples and their bind-space skin influences."""
    import struct
    import rig

    with destination.open("wb") as stream:
        stream.write(b"PAD1")
        for side in ("L", "R"):
            for stems in (
                ("Thigh", "Shin", "Hock", "HindPaw"),
                ("UpperFore", "LowerFore", "Carpus", "ForePaw", "ForeKnuckle"),
            ):
                chain = [
                    rig.indices[key]
                    for stem in stems
                    if (key := stem + "_" + side) in rig.indices
                ]
                faces, bary = pad_samples(model, chain)
                # Evenly spaced footprint rays in bind space become a fixed set
                # of skin samples. Runtime uses the posed paw, including blends.
                count = min(36, len(faces))
                stream.write(struct.pack("<I", count))
                for row in np.linspace(0, len(faces) - 1, count, dtype=int):
                    ids = faces[row]
                    influence = model.weights[ids] * bary[row, :, None]
                    joints = model.joints[ids]
                    samples = []
                    for joint in np.unique(joints):
                        weights = np.sum(influence * (joints == joint), axis=1)
                        weight = weights.sum()
                        if weight < 1e-7:
                            continue
                        point = weights @ model.rest[ids] / weight
                        samples.append(
                            (
                                str(rig.joint_names[joint]).encode("ascii"),
                                *point[[0, 2, 1]] * 100,
                                weight,
                            )
                        )
                    stream.write(struct.pack("<I", len(samples)))
                    for sample in samples:
                        stream.write(struct.pack("<32s4f", *sample))
