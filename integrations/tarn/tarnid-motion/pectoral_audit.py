"""Measure pectoral tissue and its side profile in the moving rib cage's coordinates."""
import argparse
import json
from pathlib import Path

import numpy as np

from build import D, Glb, rig


def pectoral_points(points):
    shoulder, elbow = rig.rest[[rig.indices[n] for n in ('UpperFore_L', 'LowerFore_L')]]
    humerus_height = shoulder[1] - elbow[1]
    depth = (shoulder[1] - points[:, 1]) / humerus_height
    shaft_z = shoulder[2] + np.clip(depth, 0, 1) * (elbow[2] - shoulder[2])
    anterior = (points[:, 2] - shaft_z) / humerus_height
    lateral = np.abs(points[:, 0]) / abs(shoulder[0])
    band = (depth > -.30) & (depth < .78)
    sternum = band & (lateral < .60) & (anterior > -.05) & (anterior < 1.)
    pec = band & (lateral > .40) & (lateral < 1.55) & (anterior > .24) & (anterior < .90)
    return sternum, pec


def pectoral_audit(path, actions=('Walk', 'Swim', 'Trot', 'Bound', 'Leap')):
    model = Glb(path)
    rig.bind(model)
    _, first, remap = np.unique(model.rest.round(6), axis=0, return_index=True, return_inverse=True)
    points = model.rest[first]
    faces = remap[model.triangles]
    all_edges = np.unique(np.sort(faces[:, [[0, 1], [1, 2], [2, 0]]].reshape(-1, 2), axis=1), axis=0)
    sternum, pec = pectoral_points(points)
    masks = []
    for sign in (1, -1):
        same_side = sign * points[:, 0] >= 0
        surface = pec & same_side
        edges = all_edges[surface[all_edges].all(1)]
        delta = points[edges[:, 1]] - points[edges[:, 0]]
        length = np.linalg.norm(delta, axis=1)
        # Ignore short seam edges and nearly transverse edges in the side projection.
        projection = np.linalg.norm(delta[:, 1:], axis=1)
        keep = (length > .002) & (projection > .65 * length)
        edges, delta, length, projection = edges[keep], delta[keep], length[keep], projection[keep]
        oblique = abs(delta[:, 1]) > .50 * projection
        if not oblique.any() or not np.any(sternum & same_side):
            raise ValueError(f'No measurable sternum or oblique pectoral edges on side {sign} of {path}')
        masks.append((sternum & same_side, surface, edges, length, oblique))
    ids = np.flatnonzero(sternum | pec)
    coords = np.c_[points[ids], np.ones(len(ids))]
    bones, weights = model.joints[first[ids]], model.weights[first[ids]]
    chest = rig.indices['Chest']
    results = {}
    for name in actions:
        model.anim = next(a for a in model.doc['animations'] if a['name'] == name)
        duration = max(model.read(s['input'])[-1, 0] for s in model.anim['samplers'])
        sides = [[], []]
        for phase in np.unique(np.r_[np.linspace(0, 1, 41), .8918921]):
            _, skin = model.pose(phase * duration)
            xyz = np.einsum('nkij,nj,nk->ni', skin[bones, :3], coords, weights)
            local = np.einsum('ij,ni->nj', skin[chest, :3, :3], xyz - skin[chest, :3, 3])
            displacement = local[:, 2] - points[ids, 2]
            for i, (central, lateral, edges, length, oblique) in enumerate(masks):
                deformed = local[np.searchsorted(ids, edges)]
                edge = deformed[:, 1] - deformed[:, 0]
                stretch = np.percentile(np.linalg.norm(edge, axis=1) / length, 95)
                horizontal = np.abs(edge[:, 1]) < np.sin(np.deg2rad(15)) * np.linalg.norm(edge[:, 1:], axis=1)
                sides[i].append([max(0., -100 * np.percentile(displacement[central[ids]], 10)),
                                 max(0., -100 * np.percentile(displacement[lateral[ids]], 10)),
                                 stretch, 100 * np.mean(horizontal[oblique])])
        keys = ('sternum_sweep_cm', 'pectoral_sweep_cm', 'pectoral_edge_stretch_p95', 'flattened_oblique_edges_pct')
        # Each value is the worst sampled phase on one side, with fixed material points across takes.
        results[name] = {side: dict(zip(keys, np.max(data, axis=0).round(3).tolist()))
                         for side, data in zip(('L', 'R'), sides)}
    return results


def pectoral_summary(actions):
    samples = [side for sides in actions.values() for side in sides.values()]
    return {key: max(row[key] for row in samples) for key in samples[0]}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--directory', type=Path, default=D/'Build')
    parser.add_argument('--output', type=Path)
    parser.add_argument('--summary', action='store_true', help='Report the worst side and action for each metric.')
    args = parser.parse_args()
    report = {n: pectoral_audit(args.directory / f'{n}.glb') for n in ('Bracken', 'Rivergale', 'Pandan', 'Ajax')}
    if args.summary:
        report = {n: pectoral_summary(actions) for n, actions in report.items()}
    formatted = json.dumps(report, indent=2)
    if args.output:
        args.output.write_text(formatted + '\n')
    print(formatted)
