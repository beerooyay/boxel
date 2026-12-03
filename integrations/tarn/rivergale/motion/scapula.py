"""Blend the sliding shoulder blade into the rib cage and the upper foreleg."""
import numpy as np

import rig


def blend_forequarters(vertices, weights):
    """Let the outer rib cage follow its own shoulder and anchor the sternum."""
    x, y, z = vertices.T
    ids = rig.indices
    upper = rig.rest[ids['UpperFore_L']]
    elbow = rig.rest[ids['LowerFore_L']]
    scale = upper[1] - elbow[1]
    h = (y - upper[1]) / scale
    u = (z - upper[2]) / scale
    smooth = rig.smooth
    core = (smooth(-1.22, -.55, u) * (1. - smooth(.26, .86, u)) *
            smooth(-1.54, -.54, h) * (1. - smooth(.26, 1.22, h)))
    seam = (smooth(-1.10, -.77, h) * (1. - smooth(-.24, .42, h)) *
            smooth(-1.45, -.95, u) * (1. - smooth(.60, 1.06, u)))
    for side, sign in (('L', 1.), ('R', -1.)):
        lateral = sign * x / upper[0]
        outside = smooth(.25, 1.12, lateral)
        blade = ids['Scapula_' + side]
        arm = ids['UpperFore_' + side]
        forearm = ids['LowerFore_' + side]
        chest = ids['Chest']

        # Free the medial sternum from the upper arm and keep the elbow's
        # influence off the torso-facing side of the attachment.
        release = seam * (.38 * (1. - outside))
        for link in (arm, forearm):
            shifted = weights[:, link] * release
            weights[:, link] -= shifted
            weights[:, chest] += shifted

        shoulder = core * outside
        axial = [ids[name] for name in ('Chest', 'Spine', 'Neck')]
        tissue = weights[:, axial] * (.33 * shoulder[:, None])
        weights[:, axial] -= tissue
        toward_arm = .49 * (1. - smooth(-.66, .13, h))
        weights[:, blade] += tissue.sum(axis=1) * (1. - toward_arm)
        weights[:, arm] += tissue.sum(axis=1) * toward_arm

        # The top of the upper arm shares the blade's motion through the
        # attachment, and gradually becomes rigid further down the limb.
        blend = weights[:, arm] * shoulder * .23 * smooth(-1.11, -.27, h)
        weights[:, arm] -= blend
        weights[:, blade] += blend


def skin_forequarters(model, vertices):
    """Run the shoulder blend on Rivergale's packed weights."""
    from gltf import read

    attributes = model.doc['meshes'][0]['primitives'][0]['attributes']
    joints = read(model, attributes['JOINTS_0'], 4, 'u1')
    packed = read(model, attributes['WEIGHTS_0'], 4, 'u1')
    scores = np.zeros((len(vertices), len(rig.indices)))
    np.add.at(scores, (np.arange(len(vertices))[:, None], joints), packed / 255.)
    before = scores.copy()
    blend_forequarters(vertices, scores)
    rows = np.any(abs(scores - before) > 1e-8, axis=1)
    scores = scores[rows]

    order = np.argsort(-scores, axis=1, kind='stable')[:, :4]
    shares = np.take_along_axis(scores, order, axis=1)
    quant = np.rint(255 * shares / shares.sum(axis=1, keepdims=True)).astype(np.int16)
    quant[:, 0] += 255 - quant.sum(axis=1)
    joints[rows] = order
    packed[rows] = quant
    assert np.all(packed.sum(axis=1) == 255)
    attributes['JOINTS_0'] = model.attr(joints, 'VEC4', 5121, target=34962)
    attributes['WEIGHTS_0'] = model.attr(packed, 'VEC4', 5121, True, 34962)
    return joints, packed
