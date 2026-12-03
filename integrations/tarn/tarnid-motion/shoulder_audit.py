"""Measure the same shoulder surface edges during every action on each animal."""
import json

import numpy as np

from build import D, Glb, rig


def shoulder_edges(mesh):
    faces = mesh.triangles
    edges = np.unique(np.sort(np.vstack([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]]), axis=1), axis=0)
    starts, ends = mesh.rest[edges[:, 0]], mesh.rest[edges[:, 1]]
    centers = (starts + ends) / 2
    lengths = np.linalg.norm(ends - starts, axis=1)
    region = np.zeros(len(centers), dtype=bool)
    for side in ("L", "R"):
        blade, upper, elbow = [rig.rest[rig.indices[f"{name}_{side}"]] for name in ("Scapula", "UpperFore", "LowerFore")]
        # A capsule down the blade and the upper half of the humerus includes the axilla.
        for start, end in ((blade, upper), (upper, (elbow + upper) / 2)):
            direction = end - start
            along = np.clip(np.einsum("ij,j->i", centers - start, direction) / (direction @ direction), 0, 1)
            distance = np.linalg.norm(centers - start - along[:, None] * direction, axis=1)
            region |= distance < 0.75 * np.linalg.norm(upper - elbow)
    kept = np.flatnonzero(region & (lengths > 0.001))
    sample = kept[np.linspace(0, len(kept) - 1, min(2000, len(kept)), dtype=int)]
    return edges[sample], lengths[sample]


def inspect_species(path):
    mesh = Glb(path)
    rig.bind(mesh)
    edges, lengths = shoulder_edges(mesh)
    vertices, order = np.unique(edges, return_inverse=True)
    lookup = order.reshape(-1, 2)
    coords = np.c_[mesh.rest[vertices], np.ones(len(vertices))]
    result = {}
    for action in mesh.doc["animations"]:
        mesh.anim = action
        duration = max(float(mesh.read(s["input"])[-1, 0]) for s in action["samplers"])
        ratios = []
        for t in np.linspace(0, duration, 31):
            skin = mesh.world_pose(t)[mesh.skin["joints"]] @ mesh.bind_inverse
            moved = np.einsum("nkij,nj,nk->ni", skin[mesh.joints[vertices], :3], coords, mesh.weights[vertices])
            ratios.extend(np.linalg.norm(moved[lookup[:, 0]] - moved[lookup[:, 1]], axis=1) / lengths)
        result[action["name"]] = np.round(np.percentile(ratios, [1, 99]), 3).tolist()
    return result


if __name__ == "__main__":
    results = {name: inspect_species(D / "Build" / f"{name}.glb") for name in ("Rivergale", "Bracken", "Pandan", "Ajax")}
    (D / "shoulder-audit.json").write_text(json.dumps(results, indent=2) + "\n")
    for name, actions in results.items():
        print(name, actions)
