"""Set Aven's elbow clearance and forepaw heading in glTF model space."""
import numpy as np
from scipy.spatial.transform import Rotation


from aven_stride import swing, unit


def apply_foreleg(clip, phase, positions, rotations, names):
    # Swimming and upright poses use the forearms as paddles or raised hands.
    if clip in ('Swim', 'Upright', 'UprightIdle'):
        return

    for side, sign in [('l', 1), ('r', -1)]:
        upper, lower, hand, fingers = [
            names.index(f'{bone}_{side}')
            for bone in ('upperarm', 'lowerarm', 'hand', 'fingers')
        ]
        shoulder = positions[:, upper]
        elbow = positions[:, lower].copy()
        carpus = positions[:, hand].copy()
        humerus_length = np.linalg.norm(elbow - shoulder, axis=1)
        forearm_length = np.linalg.norm(carpus - elbow, axis=1)

        # Set the wrist 16 mm farther out. Solve the elbow on the circle where
        # both bones meet, using a slightly wider pole on its existing bend.
        goal = carpus.copy()
        goal[:, 0] += sign * .016
        axis = unit(goal - shoulder)
        reach = np.minimum(np.linalg.norm(goal - shoulder, axis=1),
                           humerus_length + forearm_length - 1e-8)
        goal = shoulder + reach[:, None] * axis
        along = (reach**2 + humerus_length**2 - forearm_length**2) / (2 * reach)
        radius = np.sqrt(np.maximum(0, humerus_length**2 - along**2))
        centre = shoulder + along[:, None] * axis
        pole = elbow - centre
        pole[:, 0] += sign * .034
        pole -= axis * np.sum(pole * axis, axis=1, keepdims=True)
        new_elbow = centre + radius[:, None] * unit(pole)

        # The digit's local +Y follows the toes. Turn around vertical so the
        # sole keeps its authored pitch and bank. A tucked paw keeps its flex.
        direction = rotations[:, fingers, :, 1]
        heading = np.arctan2(sign * direction[:, 0], direction[:, 2])
        groundward_reach = np.clip(direction[:, 2] / .4, 0, 1)
        steer = np.clip(np.deg2rad(4.8) - heading, -np.deg2rad(6.5), np.deg2rad(6.5))
        paw_delta = Rotation.from_euler('y', sign * steer * groundward_reach)
        upper_delta = swing(elbow - shoulder, new_elbow - shoulder)
        lower_delta = swing(carpus - elbow, goal - new_elbow)
        positions[:, fingers] = goal + paw_delta.apply(positions[:, fingers] - carpus)
        positions[:, lower] = new_elbow
        positions[:, hand] = goal
        for bone, delta in ((upper, upper_delta), (lower, lower_delta),
                            (hand, paw_delta.as_matrix()), (fingers, paw_delta.as_matrix())):
            rotations[:, bone] = delta @ rotations[:, bone]
        # The shared bake rebuilds the half-influence wrist and knuckle
        # from these final distal poses, preserving the original hinge rule.


def stabilize_shoulders(rig):
    """Soften the pectoral skin attachment while leaving the free arm and soles mobile."""
    from scipy.spatial import cKDTree

    mesh_node = next(n for n in rig.json['nodes'] if 'skin' in n)
    attr = rig.json['meshes'][mesh_node['mesh']]['primitives'][0]['attributes']
    bones = [rig.names[i] for i in rig.json['skins'][mesh_node['skin']]['joints']]

    def packed(key, dtype, width):
        acc = rig.json['accessors'][attr[key]]
        view = rig.json['bufferViews'][acc['bufferView']]
        stride = np.dtype(dtype).itemsize
        assert acc['componentType'] == {'u1': 5121, '<f4': 5126}[dtype]
        return np.ndarray((acc['count'], width), dtype, buffer=rig.bin,
                          offset=view.get('byteOffset', 0) + acc.get('byteOffset', 0),
                          strides=(view.get('byteStride', width * stride), stride))

    def ease(lo, hi, value):
        t = np.clip((value - lo) / (hi - lo), 0, 1)
        return t*t*(3-2*t)

    vertices = packed('POSITION', '<f4', 3)
    joints = packed('JOINTS_0', 'u1', 4)
    weights = packed('WEIGHTS_0', 'u1', 4)
    # Average coincident UV seam vertices together in bind space.
    points, vertex_map = np.unique(vertices, axis=0, return_inverse=True)
    vertex_map = vertex_map.ravel()
    skin = np.zeros((len(points), len(bones)), dtype=np.float32)
    np.add.at(skin, (vertex_map[:, None], joints), weights)
    skin /= np.bincount(vertex_map)[:, None] * 255
    x, y, z = points.T
    girdle = ease(.32, .46, y) * (1-ease(.94, 1.08, y)) * ease(.02, .14, z) * (1-ease(.55, .64, z))
    branches = [[bones.index(n+'_'+side) for n in ('lowerarm', 'upperarm', 'scapula')] for side in 'lr']
    arm_share = skin[:, branches[0]+branches[1]].sum(axis=1)
    free_arm = ease(.075, .125, abs(x)) * (1-ease(.54, .66, y)) * ease(.75, 1, arm_share)
    region = girdle * (1-free_arm)
    zone = np.flatnonzero(region > 0)
    # Central pectoral skin follows the ribs. The outer, loaded upper arm
    # keeps its own bones, including its bend into the shoulder.
    medial = region * (1-ease(.085, .255, abs(x))) * ease(.32, .47, y) * (1-ease(.75, .92, y))
    chest = bones.index('spine_04')
    for branch in branches:
        moved = skin[:, branch] * (medial[:, None] * [.96, .90, .48])
        skin[:, branch] -= moved
        skin[:, chest] += moved.sum(axis=1)

    distances, near = cKDTree(points).query(points[zone], k=180)
    kernel = np.exp(-.5*(distances/.025)**2)
    kernel /= kernel.sum(axis=1, keepdims=True)
    for bone in np.flatnonzero(np.any(skin[near[:, 0]] > 0, axis=0)):
        average = np.einsum('ij,ij->i', kernel, skin[near, bone])
        skin[zone, bone] += region[zone] * (average - skin[zone, bone])
    for branch, side in zip(branches, [1, -1]):
        moved = skin[np.ix_(zone, branch)] * (1-ease(0, .03, side*x[zone]))[:, None]
        skin[np.ix_(zone, branch)] -= moved
        skin[zone, chest] += moved.sum(axis=1)

    rows = np.flatnonzero(region[vertex_map] > 0)
    scores = skin[vertex_map[rows]]
    dominant = np.argsort(-scores, axis=1, kind='stable')[:, :4]
    shares = np.take_along_axis(scores, dominant, axis=1)
    quantized = np.rint(255 * shares / shares.sum(axis=1, keepdims=True)).astype(np.int16)
    quantized[:, 0] += 255 - quantized.sum(axis=1)
    joints[rows], weights[rows] = dominant, quantized
