"""Restore approved pre-forequarter paint for an unchanged, packed game mesh."""
from hashlib import sha256
from pathlib import Path

import numpy as np

import rig


PAINT = Path(__file__).resolve().with_name('bind-paint')


def fingerprint(model):
    # Bone indices are stored in palette order. A different palette, parent
    # tree, bind transform, vertex order or triangle list needs a fresh fit.
    skin = model.doc['skins'][0]
    names = [model.doc['nodes'][i]['name'] for i in skin['joints']]
    digest = sha256('\0'.join(names).encode())
    for array, dtype in ((rig.parents, '<i4'), (model.read(skin['inverseBindMatrices']), '<f4'),
                         (model.rest, '<f4'), (model.triangles, '<u4')):
        data = np.ascontiguousarray(array, dtype=dtype)
        digest.update(np.asarray(data.shape, dtype='<u8').tobytes())
        digest.update(data.tobytes())
    return digest.hexdigest()


def save_paint(model, destination):
    """Capture the approved base skin before running localized rig repairs."""
    np.savez_compressed(destination, fingerprint=fingerprint(model),
                        joints=np.ascontiguousarray(model.joints.T, dtype='u1'),
                        weights=np.ascontiguousarray(model.weights.T, dtype='<f4'))


def restore_paint(model, species):
    path = PAINT / f'{species}.npz'
    if not path.exists():
        return False
    with np.load(path, allow_pickle=False) as paint:
        if fingerprint(model) != paint['fingerprint'].item():
            return False
        model.joints = np.ascontiguousarray(paint['joints'].T)
        model.weights = np.ascontiguousarray(paint['weights'].T)
    return True
