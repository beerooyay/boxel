"""Keep the lower limbs from pulling small strips of trunk skin at joint seams."""
import numpy as np
from scipy.spatial import cKDTree

import rig
from gltf import read


def stabilize_trunk(model, vertices):
    attr = model.doc['meshes'][0]['primitives'][0]['attributes']
    joints = read(model, attr['JOINTS_0'], 4, 'u1')
    weights = read(model, attr['WEIGHTS_0'], 4, 'u1')
    x, y, z = vertices.T
    ease = rig.smooth
    rear = (ease(.09, .23, -z) * (1. - ease(.33, .49, -z)) *
            ease(-.58, -.39, y) * (1. - ease(-.18, -.065, y)))
    lower_thigh = (ease(.13, .22, -z) * (1. - ease(.36, .48, -z)) *
                   ease(-.635, -.54, y) * (1. - ease(-.485, -.365, y)))
    front = (ease(.058, .137, z) * (1. - ease(.26, .46, z)) *
             ease(-.58, -.38, y) * (1. - ease(-.22, -.07, y)))
    rows = np.flatnonzero((rear+front+lower_thigh)>0)
    scores = np.zeros((len(rows),len(rig.indices)))
    np.add.at(scores, (np.arange(len(rows))[:, None], joints[rows]), weights[rows] / 255.)
    ids = rig.indices
    for side, sign in [('L',1.),('R',-1.)]:
        # Only pull the central underside back onto its own axial supports.
        # Let the outer haunch and front upper arm follow their own limbs.
        medial = 1. - ease(.048, .21, sign*x[rows])
        for region, anchor, top, lower in [
            (rear[rows], 'Pelvis', 'Thigh', ('Shin','Hock','HindPaw')),
            (front[rows], 'Chest', 'UpperFore', ('LowerFore','ForePaw')),
        ]:
            branch = ids[top+'_'+side]
            remove = scores[:, branch]*region*medial*.83
            scores[:, branch] -= remove
            scores[:, ids[anchor]] += remove
            downstream = [ids[name+'_'+side] for name in lower]
            remove = scores[:, downstream]*region[:,None]
            scores[:, downstream] -= remove
            scores[:, ids[anchor]] += remove.sum(1)

    # Smooth neighboring influence transitions along the front of each
    # thigh, keeping the two legs out of each other's blend.
    hold = lower_thigh[rows]*ease(.043,.092,abs(x[rows]))*.85
    for sign in (-1.,1.):
        region = np.flatnonzero((sign*x[rows]>.035) & (lower_thigh[rows]>0.))
        where = vertices[rows[region]]
        distance, near = cKDTree(where).query(where,k=36)
        kernel = np.exp(-.5*(distance/.026)**2)
        kernel /= kernel.sum(1,keepdims=True)
        smoothed = np.einsum('nk,nkj->nj',kernel,scores[region[near]])
        scores[region] += (smoothed-scores[region])*hold[region,None]
    order = np.argsort(-scores, axis=1, kind='stable')[:, :4]
    shares = np.take_along_axis(scores, order, axis=1)
    quant = np.rint(255.*shares/shares.sum(1,keepdims=True)).astype(np.int16)
    quant[:,0] += 255 - quant.sum(1)
    joints[rows] = order
    weights[rows] = quant
    assert np.all(weights.sum(1)==255)
    attr['JOINTS_0'] = model.attr(joints,'VEC4',5121,target=34962)
    attr['WEIGHTS_0'] = model.attr(weights,'VEC4',5121,True,34962)
