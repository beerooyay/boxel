"""Align the outside toes of Aven's scanned paws in bind space (metres)."""
import numpy as np


def smooth(lo, hi, values):
    t = np.clip((values - lo) / (hi - lo), 0, 1)
    return t*t*(3-2*t)


def align_outer_toes(points):
    """Curl the outer toe forward about its own pad. The medial thumb is outside this region."""
    p = np.asarray(points, dtype=np.float64)
    out = p.copy()
    lateral, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
    for x0, z0, heading, inward in ((.225, .400, 24, 19), (.322, -.500, 45, 15)):
        # The scan's outer toe and its neighbouring toe diverge from the pad.
        # Distance across that ray isolates the outer digit through the web.
        angle = np.deg2rad(heading)
        dx, dz = lateral-x0, z-z0
        along = dx*np.sin(angle) + dz*np.cos(angle)
        across = dx*np.cos(angle) - dz*np.sin(angle)
        amount = (smooth(-.042, .008, along) * (1-smooth(.135, .19, along))
                  * smooth(-.110, -.004, across) * (1-smooth(.045, .075, across))
                  * (1-smooth(.095, .15, y)))
        if z0 < 0:
            # Bend from the hind digit's first knuckle. A rotation about the
            # main pad would pull its claw across the neighbouring toe.
            dx, dz = lateral - .343, z + .466
        turn = -np.deg2rad(inward)*amount
        sine, cosine = np.sin(turn), np.cos(turn)
        out[:, 0] += np.sign(p[:, 0]) * ((cosine-1)*dx + sine*dz)
        out[:, 2] += -sine*dx + (cosine-1)*dz
        if z0 > 0:
            # The right pinky's shaft flares farther than the left in the scan.
            # Turn it at its own knuckle. Taper across its web and at the claw.
            shaft = amount * (p[:, 0] < 0) * smooth(-.065, -.018, across)
            shaft *= 1 - .95*smooth(.485, .510, out[:, 2])
            turn = -np.deg2rad(8.8)*shaft
            sine, cosine = np.sin(turn), np.cos(turn)
            dx, dz = -out[:, 0] - .250, out[:, 2] - .450
            out[:, 0] -= (cosine-1)*dx + sine*dz
            out[:, 2] += -sine*dx + (cosine-1)*dz
    # Preserve the volume of the forepad behind the steered outer digit.
    # Its outside edge is steeper on the right side of this scan.
    pad = smooth(.227, .244, lateral) * (1-smooth(.268, .296, lateral))
    pad *= np.exp(-((z-.422)/.026)**2) * (1-smooth(.065, .105, y))
    out[:, 0] += np.sign(p[:, 0]) * pad * np.where(p[:, 0] < 0, .0065, .002)
    return out


def shape_paws(rig):
    """Apply the same warp to the skinned surface and its authored normal field."""
    prim = rig.json['meshes'][0]['primitives'][0]
    def vectors(key):
        acc = rig.json['accessors'][prim['attributes'][key]]
        assert acc['componentType']==5126 and acc['type']=='VEC3'
        view = rig.json['bufferViews'][acc['bufferView']]
        return np.ndarray((acc['count'],3), '<f4', buffer=rig.bin,
                          offset=view.get('byteOffset',0)+acc.get('byteOffset',0),
                          strides=(view.get('byteStride',12),4))
    vertices, normals = vectors('POSITION'), vectors('NORMAL')
    p = vertices.astype(float)
    new = align_outer_toes(p)
    changed = np.any(abs(new - p)>1e-8, axis=1)
    q = p[changed]
    epsilon = 1e-5
    jacobian = np.stack([(align_outer_toes(q+step)-align_outer_toes(q-step))/(2*epsilon)
                         for step in epsilon*np.eye(3)],axis=-1)
    normal = np.linalg.solve(jacobian.transpose(0,2,1),normals[changed,:,None])[:,:,0]
    normals[changed] = normal/np.linalg.norm(normal,axis=1,keepdims=True)
    vertices[changed] = new[changed]
