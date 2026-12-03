"""Attach the pectoral to the rib cage with a compliant lateral axilla."""
from itertools import product
from pathlib import Path

import numpy as np
from scipy.sparse.csgraph import dijkstra

import rig
from bind_paint import fingerprint


def pectoral_binding(model, species, joints, weights, surface):
    with np.load(Path(__file__).with_name('pectoral_fields.npz'), allow_pickle=False) as fields:
        if species not in fields:
            return
        controls = fields[species]

    shoulder, elbow = rig.rest[[rig.indices[n] for n in ('UpperFore_L', 'LowerFore_L')]]
    height = shoulder[1] - elbow[1]
    x, y, z = model.rest.T
    depth = (shoulder[1] - y) / height
    shaft = shoulder[2] + np.clip(depth, 0, 1) * (elbow[2] - shoulder[2])
    front = (z - shaft) / height
    lateral = np.abs(x) / abs(shoulder[0])
    envelope = rig.smooth(-1.24, -.72, depth) * (1 - rig.smooth(.82, 1.035, depth))
    envelope *= rig.smooth(-1.45, -.85, front) * (1 - rig.smooth(1.30, 1.95, front))

    # Preserve complete triangles entering the forearm, including long faces
    # on Rivergale's game LOD. Fade only over connected surface above the cuff.
    _, remap, graph = surface
    below = (model.rest[model.triangles, 1] <= elbow[1]).any(axis=1)
    frozen = np.unique(remap[model.triangles[below]])
    clearance = dijkstra(graph, indices=frozen, min_only=True)[remap] / height
    envelope *= rig.smooth(0., .43, clearance)

    # Trilinear paint controls were fitted against edge extension, compression
    # and pectoral attachment across walk, trot, bound, swim and leap.
    low = np.array([-1.24, -1.45, 0.])
    high = np.array([1.06, 1.95, 2.02])
    last = np.array(controls.shape) - 1
    cell = np.clip((np.c_[depth, front, lateral] - low) / (high - low) * last, 0., last - .000001)
    index = cell.astype(int)
    part = cell - index
    blend = np.zeros(len(y))
    for corner in product(range(2), repeat=3):
        coeff = np.prod(np.where(corner, part, 1. - part), axis=1) * envelope
        blend += controls[tuple((index + corner).T)] * coeff

    rows = np.flatnonzero(blend > 0)
    dense = np.zeros((len(rows), len(rig.rest)))
    np.add.at(dense, (np.arange(len(rows))[:, None], joints[rows]), weights[rows])
    forelimb = [i for name, i in rig.indices.items()
                if name.split('_')[0] in ('Scapula', 'UpperFore', 'LowerFore', 'Carpus', 'ForePaw')]
    transferred = dense[:, forelimb] * blend[rows, None]
    dense[:, forelimb] -= transferred
    dense[:, rig.indices['Chest']] += transferred.sum(axis=1)
    order = np.argsort(-dense, axis=1)[:, :5]
    ranked = np.take_along_axis(dense, order, axis=1)
    kept = ranked[:, :4] - .85 * ranked[:, 4:]
    weights[rows] = kept / kept.sum(axis=1, keepdims=True)
    joints[rows] = order[:, :4]

    # The lateral crease and lower axilla were refined on the approved game
    # LOD. Store just the painted records; a changed bind keeps the fit above.
    local_paint = Path(__file__).with_name('axilla-paint') / f'{species}.npz'
    if local_paint.exists():
        with np.load(local_paint, allow_pickle=False) as paint:
            if paint['fingerprint'].item() == fingerprint(model):
                rows = paint['vertices']
                joints[rows] = paint['joints']
                weights[rows] = paint['weights']
