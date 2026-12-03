"""Bind free forearm sleeves to their own radius, blending the attachment onto the rib cage."""
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components, dijkstra
from scipy.spatial import cKDTree

from gltf import Glb
from pectoral_skin import pectoral_binding
import rig

# Height above the elbow where the independent foreleg surface ends, expressed
# as a fraction of humerus length. Bracken and Pandan have deeper armpits.
FREE_SLEEVE_HEIGHT = {'Bracken': -.11, 'Rivergale': .02, 'Pandan': -.12, 'Ajax': .02}


def apply_rivergale_wrist_binding(points, joints, weights):
    # Painted on the game LOD, with identical weights across split UV vertices.
    # These six-action fitted weights protect the plantar surface and balance
    # wrist edge compression, stretch and triangle area during carpal recovery.
    with np.load(Path(__file__).with_name('rivergale_wrist_weights.npz')) as brush:
        distance, nearest = cKDTree(brush['points']).query(points)
        matched = distance < 1e-6
        if np.unique(nearest[matched]).size != len(brush['points']):
            return
        bone_ids = np.array([rig.indices[name] for name in brush['names']])
        joints[matched] = bone_ids[brush['joints'][nearest[matched]]]
        weights[matched] = brush['weights'][nearest[matched]]


def surface_graph(model):
    # UV seams split indices for shading. Weld positions only in this analysis graph.
    points, remap = np.unique(model.rest.round(6), axis=0, return_inverse=True)
    faces = remap[model.triangles]
    edges = np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]])
    edges = np.unique(np.sort(edges, axis=1), axis=0)
    length = np.linalg.norm(points[edges[:, 0]] - points[edges[:, 1]], axis=1)
    graph = coo_matrix((length, (edges[:, 0], edges[:, 1])), shape=(len(points), len(points))).tocsr()
    return points, remap, graph + graph.T


def sleeve_distance(points, remap, graph, shoulder, elbow, paw, free_height):
    arm_length = np.linalg.norm(elbow - shoulder)
    low = np.flatnonzero(points[:, 1] < elbow[1] + free_height * arm_length)
    _, labels = connected_components(graph[low][:, low], directed=False)
    foot = labels[np.linalg.norm(points[low] - paw, axis=1).argmin()]
    free = low[labels == foot]
    if np.median(points[free, 0]) * paw[0] <= 0:
        raise ValueError("Forearm sleeve crosses to the opposite paw")
    return dijkstra(graph, indices=free, min_only=True)[remap] / arm_length


def soften_upper_attachment(points, weights, distance, arm_length):
    # The inner forearm can nearly touch the opposite limb. Spatial diffusion is
    # appropriate above the armpit but would pull the two free forearms together.
    spacing = .024
    coords = ((points - points.min(0)) / spacing + 2).T
    cells = np.rint(coords).astype(int)
    shape = tuple(cells.max(1) + 3)
    labels = np.ravel_multi_index(cells, shape)
    def field(values):
        grid = np.bincount(labels, weights=values, minlength=np.prod(shape)).reshape(shape)
        return map_coordinates(gaussian_filter(grid, .52 * arm_length / spacing), coords, order=1)
    density = np.maximum(field(np.ones(len(points))), 1e-12)
    blend = rig.smooth(.06, .80, distance) * (1 - rig.smooth(1.6, 2.8, distance))
    for joint in range(weights.shape[1]):
        original = weights[:, joint]
        weights[:, joint] = original + blend * (field(original) / density - original)


def repair_forequarters(path, output=None, species=None, use_wrist_paint=True):
    model = Glb(path)
    free_height = FREE_SLEEVE_HEIGHT.get(species or path.stem, -.22)
    rig.bind(model)
    points, remap, graph = surface_graph(model)
    x, y, _ = model.rest.T
    original = np.zeros((len(x), len(rig.rest)))
    np.add.at(original, (np.arange(len(x))[:, None], model.joints), model.weights)

    distances, masks, role_fields, chains, lengths = [], [], [], [], []
    for side in ('L', 'R'):
        names = [f'{stem}_{side}' for stem in ('Scapula', 'UpperFore', 'LowerFore', 'Carpus', 'ForePaw')]
        chain = [rig.indices[name] for name in names if name in rig.indices]
        _, shoulder, elbow, wrist = rig.rest[chain[:4]]
        arm_length = np.linalg.norm(shoulder - elbow)
        distance = sleeve_distance(points, remap, graph, shoulder, elbow, rig.rest[chain[-1]], free_height)
        depth = (shoulder[1] - y) / arm_length
        hinge = rig.smooth(.48, 1.14, depth)
        socket = rig.smooth(-.4, .68, depth)
        distances.append(distance)
        lengths.append(arm_length)
        masks.append(rig.smooth(wrist[1] + .12 * (elbow[1] - wrist[1]), wrist[1] + .55 * (elbow[1] - wrist[1]), y))
        role_fields.append(np.c_[1 - socket, socket * (1 - hinge), socket * hinge])
        chains.append(chain)

    distance = np.asarray(distances)
    nearest = np.min(distance, axis=0)
    blend = (1 - rig.smooth(.1, 2.7, nearest)) * np.maximum(*masks)
    affinity = np.exp(-(distance / .92) ** 2) / (.011 + distance**2)
    side_share = affinity / np.maximum(affinity.sum(0), 1e-12)
    width = abs(rig.rest[chains[0][1], 0])
    torso = rig.smooth(.03, .60, nearest)
    side_share[0] = side_share[0] * (1 - torso) + torso * rig.smooth(-1., 1., x / width)
    side_share[1] = 1 - side_share[0]
    medial = torso * (1 - rig.smooth(.02, 1.05, np.abs(x) / width))
    blend *= 1 - .55 * medial
    corrected = original * (1 - blend[:, None])
    for side, (roles, chain) in enumerate(zip(role_fields, chains)):
        # At the midline the sternum shares the rib cage and sliding blades.
        support = (1 - rig.smooth(.40, 1.85, distance[side])) * (1 - .95 * medial)
        roles[:, 1:] *= support[:, None]
        roles[:, 0] = 1 - roles[:, 1:].sum(1)
        corrected[:, chain[:3]] += roles * (blend * side_share[side])[:, None]
    soften_upper_attachment(model.rest, corrected, nearest, np.mean(lengths))
    order = np.argsort(-corrected, axis=1)[:, :5]
    top = np.take_along_axis(corrected, order, axis=1)
    kept = top[:, :4] - .9 * top[:, 4:]
    kept /= kept.sum(1, keepdims=True)
    if (species or path.stem) == 'Rivergale' and use_wrist_paint:
        apply_rivergale_wrist_binding(model.rest, order[:, :4], kept)
    joints = order[:, :4].astype('u1')
    weights = kept.astype('<f4')
    pectoral_binding(model, species or path.stem, joints, weights, (points, remap, graph))

    # Preserve the locations used by motion-only refresh and all geometry bytes.
    attributes = model.doc['meshes'][0]['primitives'][0]['attributes']
    for key, data in (('JOINTS_0', joints), ('WEIGHTS_0', weights)):
        accessor = model.doc['accessors'][attributes[key]]
        view = model.doc['bufferViews'][accessor['bufferView']]
        assert accessor['componentType'] == (5121 if key == 'JOINTS_0' else 5126)
        buf = np.ndarray(data.shape, data.dtype, buffer=model.buf,
                         offset=view.get('byteOffset', 0) + accessor.get('byteOffset', 0),
                         strides=(view.get('byteStride', 4 * data.itemsize), data.itemsize))
        buf[:] = data
    model.save(output or path)
