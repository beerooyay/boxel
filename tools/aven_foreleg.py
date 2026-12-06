"""Set Aven's elbow clearance and the direction of his paws in glTF model space."""
import numpy as np
from scipy.spatial.transform import Rotation


from aven_stride import swing, unit


def apply_foreleg(clip, phase, positions, rotations, names):
    # Swimming and upright poses use the forearms as paddles or raised hands.
    if clip in ('Swim', 'Upright', 'UprightIdle'):
        return

    trunk = positions[:, names.index('spine_04')] - positions[:, names.index('spine_01')]
    trunk_heading = np.arctan2(trunk[:, 0], trunk[:, 2])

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
        # Ease into a bent elbow instead of snapping onto the fully straight
        # two-bone limit when the lateral paw correction extends the arm.
        distance = np.linalg.norm(goal - shoulder, axis=1)
        limit = np.sqrt(humerus_length**2 + forearm_length**2 -
                        2*humerus_length*forearm_length*np.cos(np.deg2rad(155)))
        reach = limit - .006*np.logaddexp(0., (limit-distance)/.006)
        reach = np.maximum(reach, np.abs(humerus_length-forearm_length)+1e-6)
        goal = shoulder + reach[:, None] * axis
        along = (reach**2 + humerus_length**2 - forearm_length**2) / (2 * reach)
        radius = np.sqrt(np.maximum(0, humerus_length**2 - along**2))
        centre = shoulder + along[:, None] * axis
        pole = elbow - centre
        pole[:, 0] += sign * .034
        pole -= axis * np.sum(pole * axis, axis=1, keepdims=True)
        # The carried right foreleg can cross its hinge plane in canter and
        # bound. Guide that near-straight section toward a backward, outward
        # pole before it flips, without changing the normal bent poses.
        correction = ease(-.065, .0, pole[:, 2])
        preferred = np.broadcast_to([sign*.32, 0., -1.], pole.shape).copy()
        preferred -= axis * np.sum(preferred*axis, axis=1, keepdims=True)
        pole = unit((1-correction[:,None])*unit(pole) + correction[:,None]*unit(preferred))
        new_elbow = centre + radius[:, None] * pole

        # The digit's local +Y follows the toes. Turn around vertical so the
        # sole keeps its authored pitch and bank. A tucked paw keeps its flex.
        direction = rotations[:, fingers, :, 1]
        heading = np.arctan2(sign * direction[:, 0], direction[:, 2])
        groundward_reach = np.clip(direction[:, 2] / .4, 0, 1)
        # The carried canter has the opposite wrist yaw from the Rig 2 walk.
        outward_limit = 27 if clip == 'Canter' else 6.5
        steer = np.clip(np.deg2rad(1.8) - heading, -np.deg2rad(9.7), np.deg2rad(outward_limit))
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

        hock, toes = [names.index(f'{bone}_{side}') for bone in ('foot', 'toes')]
        # The hock and knuckles follow the animal's forward plane. Projecting
        # in 3D keeps the motion continuous as the shaft passes through vertical
        # and the paw folds back behind the ankle.
        heading = trunk_heading + sign*np.deg2rad(2.5)
        track = np.column_stack((np.sin(heading), np.zeros_like(heading), np.cos(heading)))
        shaft = positions[:, toes] - positions[:, hock]
        depth = np.sum(shaft * track, axis=1)
        lateral = shaft[:, 0]*track[:, 2] - shaft[:, 2]*track[:, 0]
        # Carry the sideways sweep into fore/aft flexion, retaining the
        # authored clearance. Ease through the five-centimetre zone around a
        # vertical metatarsus so the hock can roll over the knuckle smoothly.
        sweep = depth * np.sqrt(1 + lateral**2 / (depth**2 + .05**2))
        aligned = track * sweep[:, None]
        aligned[:, 1] = shaft[:, 1]
        aligned = unit(aligned) * np.linalg.norm(shaft, axis=1, keepdims=True)
        positions[:, toes] = positions[:, hock] + aligned
        rotations[:, hock] = swing(shaft, aligned) @ rotations[:, hock]

        # Set the heading of the complete pad. The scan's heel-to-digit line
        # flares farther than its outside toe, especially on the right.
        # Rotate at the knuckle and keep the sole's pitch and roll intact.
        pinky_axis = [.40449, .89231, .20042] if side == 'l' else [-.40334, .85933, .31443]
        pinky = rotations[:, toes] @ pinky_axis
        pad_offset = 7.5 if side == 'l' else 11.5
        pad_heading = heading - sign*np.deg2rad(pad_offset)
        toe_turn = Rotation.from_euler('y', pad_heading - np.arctan2(pinky[:, 0], pinky[:, 2]))
        rotations[:, toes] = toe_turn.as_matrix() @ rotations[:, toes]


def ease(lo, hi, value):
    t = np.clip((value - lo) / (hi - lo), 0, 1)
    return t*t*(3-2*t)


def underarm_skin(points, faces, skin, bones):
    """Spread the arm/sternum blend along their surface, across the connected armpit."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components, dijkstra

    edges = np.unique(np.sort(faces[:, [[0, 1], [1, 2], [2, 0]]].reshape(-1, 2), axis=1), axis=0)
    a, b = edges.T
    lengths = np.linalg.norm(points[a] - points[b], axis=1)
    graph = coo_matrix((lengths, (a, b)), shape=(len(points), len(points))).tocsr()
    graph = graph + graph.T
    _, height, depth = points.T

    def surface_below(ceiling, landmarks):
        below = height < ceiling
        _, labels = connected_components(graph[below][:, below], directed=False)
        for point in landmarks:
            nearest = np.argmin(np.linalg.norm(points[below] - point, axis=1))
            indices = np.flatnonzero(below)[labels == labels[nearest]]
            yield indices[height[indices] > .33]

    # At these heights the scanned forearms and belly are disconnected pieces
    # of surface. A distance through air would attach pale belly fur to a leg.
    seeds = list(surface_below(.493, [[.13,.10,.37], [-.13,.10,.37]]))
    seeds.extend(surface_below(.515, [[0,.49,.19]]))
    distance = np.column_stack([dijkstra(graph, indices=ids, min_only=True, limit=.37) for ids in seeds])
    nearest = distance.min(axis=1)
    blend = ease(.24,.35,height) * (1-ease(.535,.70,height)) * ease(.02,.10,depth) * (1-ease(.50,.58,depth))
    zone = np.flatnonzero((nearest < .28) & (blend > 0))
    share = np.exp(-2.2 * ((distance[zone] - nearest[zone,None]) / .105)**2)
    share /= share.sum(axis=1, keepdims=True)
    upper = ease(.36,.56,height[zone])
    skin[zone] *= 1 - blend[zone,None]
    share *= blend[zone,None]
    skin[zone, bones.index('spine_04')] += share[:,2]
    for i, side in enumerate('lr'):
        skin[zone, bones.index('upperarm_'+side)] += upper * share[:,i]
        skin[zone, bones.index('lowerarm_'+side)] += (1-upper) * share[:,i]
    return zone


def tuck_underarm(vertices, normals):
    """Lift the inner fur into the armpit and carry its scanned normals through the edit."""
    def lift(p):
        x, y, z = p.T
        height = ease(.38,.52,y) * (1-ease(.56,.76,y))
        depth = ease(.065,.20,z) * (1-ease(.29,.42,z))
        return .082 * height * depth * (1-ease(.10,.21,abs(x)))

    offset = lift(vertices)
    region = offset > 0
    xyz = vertices[region].astype(float)
    # Inverse transpose of the local vertical displacement gradient. This
    # retains the fine fur normals of the scan along the newly tucked fold.
    eps = .0001
    gradient = np.column_stack([(lift(xyz+axis)-lift(xyz-axis)) / (2*eps) for axis in np.eye(3)*eps])
    n = normals[region].copy()
    n[:,1] /= 1 + gradient[:,1]
    n[:,0] -= n[:,1]*gradient[:,0]
    n[:,2] -= n[:,1]*gradient[:,2]
    normals[region] = n / np.linalg.norm(n, axis=1, keepdims=True)
    vertices[:,1] += offset


def stabilize_shoulders(rig):
    """Soften the pectoral skin attachment while leaving the free arm and soles mobile."""
    from scipy.spatial import cKDTree

    mesh_node = next(n for n in rig.json['nodes'] if 'skin' in n)
    primitive = rig.json['meshes'][mesh_node['mesh']]['primitives'][0]
    attr = primitive['attributes']
    bones = [rig.names[i] for i in rig.json['skins'][mesh_node['skin']]['joints']]

    def packed(index, dtype, width):
        acc = rig.json['accessors'][index]
        view = rig.json['bufferViews'][acc['bufferView']]
        stride = np.dtype(dtype).itemsize
        assert acc['componentType'] == {'u1': 5121, '<u2': 5123, '<u4': 5125, '<f4': 5126}[dtype]
        return np.ndarray((acc['count'], width), dtype, buffer=rig.bin,
                          offset=view.get('byteOffset', 0) + acc.get('byteOffset', 0),
                          strides=(view.get('byteStride', width * stride), stride))

    vertices = packed(attr['POSITION'], '<f4', 3)
    joints = packed(attr['JOINTS_0'], 'u1', 4)
    weights = packed(attr['WEIGHTS_0'], 'u1', 4)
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

    index_accessor = primitive['indices']
    index_type = rig.json['accessors'][index_accessor]['componentType']
    indices = packed(index_accessor, {5123:'<u2', 5125:'<u4'}[index_type], 1).reshape(-1)
    connected_zone = underarm_skin(points, vertex_map[indices].reshape(-1,3), skin, bones)
    region[connected_zone] = 1
    rows = np.flatnonzero(region[vertex_map] > 0)
    scores = skin[vertex_map[rows]]
    dominant = np.argsort(-scores, axis=1, kind='stable')[:, :4]
    shares = np.take_along_axis(scores, dominant, axis=1)
    quantized = np.rint(255 * shares / shares.sum(axis=1, keepdims=True)).astype(np.int16)
    quantized[:, 0] += 255 - quantized.sum(axis=1)
    joints[rows], weights[rows] = dominant, quantized
    joints[weights == 0] = 0
    tuck_underarm(vertices, packed(attr['NORMAL'], '<f4', 3))
