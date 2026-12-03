"""Track forearm surface rings relative to their radius in the exported actions."""
import argparse
import json
from pathlib import Path

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

from build import D, GAITS, Glb, rig


def cross_section(mesh, height, axis_point, remap):
    """Follow the connected outline around the selected limb through cut triangles."""
    points = mesh.rest
    faces = mesh.triangles
    heights = points[faces, 1]
    crossing = faces[(heights.min(1) < height) & (heights.max(1) > height)]
    if not len(crossing):
        return None
    high = points[crossing, 1] > height
    lone_vertex = np.nonzero(high != (high.sum(1) >= 2)[:, None])[1]
    ordered = crossing[np.arange(len(crossing))[:, None], (lone_vertex[:, None] + [0, 1, 2]) % 3]
    cut_edges = np.stack([ordered[:, [0, 1]], ordered[:, [0, 2]]], axis=1).reshape(-1, 2)
    _, first, inverse = np.unique(np.sort(remap[cut_edges], axis=1), axis=0,
                                  return_index=True, return_inverse=True)
    edge_vertices = cut_edges[first]
    end = points[edge_vertices]
    alpha = ((height - end[:, 0, 1]) / (end[:, 1, 1] - end[:, 0, 1]))[:, None]
    section = end[:, 0] + alpha * (end[:, 1] - end[:, 0])
    links = inverse.reshape(-1, 2)
    graph = coo_matrix((np.ones(len(links)), (links[:, 0], links[:, 1])),
                       shape=(len(section), len(section))).tocsr()
    _, labels = connected_components(graph, directed=False)
    component = labels[np.linalg.norm(section - axis_point, axis=1).argmin()]
    vertices = np.flatnonzero(labels == component)
    if np.ptp(section[vertices, 0]) > 2.2 * abs(axis_point[0]):
        return None  # A cut through both limbs or the rib cage is not a forearm ring.
    # Equal arc-length weighting prevents UV seams and irregular triangulation biasing the centroid.
    selected = links[labels[links[:, 0]] == component]
    length = np.linalg.norm(section[selected[:, 0]] - section[selected[:, 1]], axis=1)
    arc = np.bincount(selected.ravel(), weights=np.repeat(length / 2, 2), minlength=len(section))[vertices]
    arc /= arc.sum()
    return edge_vertices[vertices], alpha[vertices], section[vertices], arc


def audit_actions(path, actions=('Walk', 'Leap')):
    mesh = Glb(path)
    rig.bind(mesh)
    remap = np.unique(mesh.rest.round(6), axis=0, return_inverse=True)[1]
    rings = []
    for side in ('L', 'R'):
        elbow_id = rig.indices['LowerFore_' + side]
        wrist_id = rig.indices.get('Carpus_' + side, rig.indices['ForePaw_' + side])
        elbow, wrist = rig.rest[[elbow_id, wrist_id]]
        for fraction in (.06, .12, .20, .30, .40, .50):
            point = elbow + fraction * (wrist - elbow)
            ring = cross_section(mesh, point[1] + .00012345, point, remap)
            if ring is not None:
                rings.append((elbow_id, wrist - elbow, *ring))
    if not rings:
        raise ValueError(f'No independent forearm contours in {path}')
    vertices = np.unique(np.concatenate([edges.ravel() for _, _, edges, _, _, _ in rings]))
    coords = np.c_[mesh.rest[vertices], np.ones(len(vertices))]
    results = {}
    for mode in actions:
        mesh.anim = next(clip for clip in mesh.doc['animations'] if clip['name'] == mode)
        duration = max(mesh.read(s['input'])[-1, 0] for s in mesh.anim['samplers'])
        errors, width_ratios = [], []
        for t in np.linspace(0, duration, 41):
            _, skin = mesh.pose(t)
            deformed = np.einsum('nkij,nj,nk->ni', skin[mesh.joints[vertices], :3, :], coords, mesh.weights[vertices])
            for bone, shaft, edges, alpha, rest, arcs in rings:
                endpoints = deformed[np.searchsorted(vertices, edges)]
                surface = endpoints[:, 0] + alpha * (endpoints[:, 1] - endpoints[:, 0])
                rotation, translation = skin[bone, :3, :3], skin[bone, :3, 3]
                reference_center = rotation @ np.sum(rest * arcs[:, None], axis=0) + translation
                errors.append(100 * np.linalg.norm(np.sum(surface * arcs[:, None], axis=0) - reference_center))
                direction = rotation @ shaft
                normal = np.array([0, -direction[2], direction[1]])
                width_ratios.append(np.ptp(surface @ normal) / np.ptp(rest @ (rotation.T @ normal)))
        results[mode] = dict(rings=len(rings), poses=41, max_center_error_cm=round(max(errors), 3),
                             p95_center_error_cm=round(float(np.percentile(errors, 95)), 3),
                             min_profile_width_ratio=round(min(width_ratios), 3))
    return results


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--directory', type=Path, default=D / 'Build')
    parser.add_argument('--output', type=Path)
    parser.add_argument('--actions', nargs='+', choices=GAITS, default=list(GAITS))
    args = parser.parse_args()
    results = {name: audit_actions(args.directory / f'{name}.glb', args.actions)
               for name in ('Rivergale', 'Bracken', 'Pandan', 'Ajax')}
    report = json.dumps(results, indent=2)
    if args.output:
        args.output.write_text(report + '\n')
    print(report)
