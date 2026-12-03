"""Track the outer pectoral crease from the lower shoulder towards the elbow."""
from pathlib import Path

import numpy as np

from build import Glb, rig
from bind_paint import fingerprint


def seam_anchors(mesh, side):
    """Ray-cast nine fixed bind-space stations onto the outer surface of the leg."""
    shoulder, elbow = rig.rest[[rig.indices[n + '_' + side] for n in ('UpperFore', 'LowerFore')]]
    height = shoulder[1] - elbow[1]
    sign = np.sign(shoulder[0])
    triangles = mesh.triangles
    vertices = mesh.rest[triangles]
    low, high = vertices[:, :, 1:].min(axis=1), vertices[:, :, 1:].max(axis=1)
    anchors, barycentric = [], []
    # The stations follow the fur crease identified by ray picking the native Bracken
    # swim frame. Scale both endpoints to the animal's humerus and sample on each flank.
    for fraction in np.linspace(0, 1, 9):
        depth = .38 + .30 * fraction + .024 * np.sin(np.pi * fraction)
        fore = .38 - .68 * fraction
        yz = [shoulder[1] - depth * height, shoulder[2] + depth * (elbow[2] - shoulder[2]) + fore * height]
        near = np.flatnonzero(((yz >= low) & (yz <= high)).all(axis=1))
        a, b, c = vertices[near].transpose(1, 0, 2)[:, :, 1:]
        ab, ac, aq = b - a, c - a, yz - a

        def det(first, second):
            return first[:, 0] * second[:, 1] - first[:, 1] * second[:, 0]

        area = det(ab, ac)
        full = np.abs(area) > 1e-12
        near, area = near[full], area[full]
        v = det(aq[full], ac[full]) / area
        w = det(ab[full], aq[full]) / area
        coords = np.c_[1 - v - w, v, w]
        inside = (coords >= -1e-7).all(axis=1)
        near, coords = near[inside], coords[inside]
        if not len(near):
            raise ValueError(f'No lateral pectoral surface at {side} station {fraction}')
        outer = np.argmax(sign * (vertices[near, :, 0] * coords).sum(axis=1))
        anchors.append(triangles[near[outer]])
        barycentric.append(coords[outer])
    return np.asarray(anchors), np.asarray(barycentric)


def lateral_seam_audit(path, actions=('Walk', 'Swim', 'Trot', 'Bound', 'Leap')):
    mesh = Glb(path)
    rig.bind(mesh)
    chest = rig.indices['Chest']
    samples = {}
    for side in ('L', 'R'):
        faces, bary = seam_anchors(mesh, side)
        rest = np.einsum('nvi,nv->ni', mesh.rest[faces], bary)
        rest_lengths = np.linalg.norm(np.diff(rest[:, 1:], axis=0), axis=1)
        rest_angle = np.degrees(np.arctan2(rest[-1, 1] - rest[0, 1], rest[0, 2] - rest[-1, 2]))
        ids = np.unique(faces)
        coords = np.c_[mesh.rest[ids], np.ones(len(ids))]
        samples[side] = (np.searchsorted(ids, faces), bary, ids, coords, rest_lengths.sum(), rest_angle)
    result = {}
    for name in actions:
        mesh.anim = next(clip for clip in mesh.doc['animations'] if clip['name'] == name)
        duration = max(mesh.read(s['input'])[-1, 0] for s in mesh.anim['samplers'])
        check_phase = .7355634 if name == 'Swim' else .8918921
        outcomes = {'L': [], 'R': []}
        for phase in np.unique(np.r_[np.linspace(0, 1, 41), check_phase]):
            _, skin = mesh.pose(phase * duration)
            chest_rotation, chest_center = skin[chest, :3, :3], skin[chest, :3, 3]
            for side, (faces, bary, ids, coords, rest_length, _) in samples.items():
                surface = np.einsum('nkij,nj,nk->ni', skin[mesh.joints[ids], :3], coords, mesh.weights[ids])
                local = np.einsum('ni,ij->nj', surface - chest_center, chest_rotation)
                line = np.einsum('nvi,nv->ni', local[faces], bary)
                direction = line[-1] - line[0]
                angle = np.degrees(np.arctan2(direction[1], -direction[2]))
                length = np.linalg.norm(np.diff(line[:, 1:], axis=0), axis=1).sum()
                outcomes[side].append([phase, angle, length / rest_length])
        result[name] = {}
        for side, data in outcomes.items():
            data = np.asarray(data)
            measured = data[np.argmin(abs(data[:, 0] - check_phase))]
            result[name][side] = dict(bind_angle_deg=round(float(samples[side][-1]), 2),
                                      sampled_angle_deg=round(float(measured[1]), 2),
                                      sampled_length_ratio=round(float(measured[2]), 3),
                                      upper_angle_p95_deg=round(float(np.percentile(data[:, 1], 95)), 2),
                                      max_length_ratio=round(float(data[:, 2].max()), 3))
    return result


def observed_cuff_audit(path):
    """Measure the specific tuft traced from the native close-up on a known game LOD."""
    observations = {'Bracken': ('Swim', .7355634), 'Pandan': ('Walk', .914286), 'Ajax': ('Walk', .8987343)}
    mesh = Glb(path)
    rig.bind(mesh)
    signature = fingerprint(mesh)
    for species, (clip, phase) in observations.items():
        with np.load(Path(__file__).with_name('axilla-paint') / f'{species}.npz', allow_pickle=False) as paint:
            if 'observed_cuff_faces' in paint and signature == paint['fingerprint'].item():
                faces = paint['observed_cuff_faces']
                trace = None
                if 'observed_cuff_trace_faces' in paint:
                    trace = paint['observed_cuff_trace_faces'], paint['observed_cuff_trace_barycentric']
                break
    else:
        return None
    mesh.anim = next(animation for animation in mesh.doc['animations'] if animation['name'] == clip)
    ids, local = np.unique(faces, return_inverse=True)
    local = local.reshape(faces.shape)
    duration = max(mesh.read(sampler['input'])[-1, 0] for sampler in mesh.anim['samplers'])
    _, skin = mesh.pose(phase * duration)
    weights = mesh.weights[ids]
    transforms = skin[mesh.joints[ids], :3, :]
    posed = np.einsum('nkij,nj,nk->ni', transforms, np.c_[mesh.rest[ids], np.ones(len(ids))], weights)

    def area_vectors(points):
        a, b, c = points[local].transpose(1, 0, 2)
        return np.cross(b - a, c - a)

    bind_normals, posed_normals = area_vectors(mesh.rest[ids]), area_vectors(posed)
    # Signed orientation compares each face to its bind normal transported
    # by local skin rotations. A whole limb rotating in space passes this check.
    rotation = np.einsum('nkij,nk->nij', transforms[:, :, :, :3], weights)
    expected = np.einsum('nij,nj->ni', rotation[local].mean(axis=1), bind_normals)
    opposed = (expected * posed_normals).sum(axis=1) < 0
    ratios = np.linalg.norm(posed_normals, axis=1) / np.linalg.norm(bind_normals, axis=1)
    result = dict(triangles=len(faces), opposed=int(opposed.sum()),
                  area_ratio_p05=round(float(np.percentile(ratios, 5)), 3))
    if trace is not None:
        # The six Ajax stations follow the fur crest away from the breast in
        # native walk frame 705. Chest space cancels torso pitch and camera roll.
        trace_faces, barycentric = trace
        trace_rows = np.searchsorted(ids, trace_faces)
        line = np.einsum('nvi,nv->ni', posed[trace_rows], barycentric)
        direction = np.einsum('i,ij->j', line[-1] - line[0], skin[rig.indices['Chest'], :3, :3])
        result['crest_inclination_deg'] = round(float(np.degrees(np.arctan2(direction[1], -direction[2]))), 2)
    return result


def observed_elbow_trace(mesh):
    """Follow Rivergale's visible elbow tuft in chest space across each action."""
    rig.bind(mesh)
    with np.load(Path(__file__).with_name('axilla-paint') / 'Rivergale.npz', allow_pickle=False) as paint:
        if fingerprint(mesh) != paint['fingerprint'].item():
            return None
        # These ten barycentric locations were picked on the actual 768 px Unreal
        # swim frame 180. The archive retains the source pixels alongside them.
        faces = mesh.triangles[paint['elbow_trace_face_ids']]
        barycentric = paint['elbow_trace_barycentric']
    ids, inverse = np.unique(faces, return_inverse=True)
    face_rows = inverse.reshape(faces.shape)
    rest = mesh.rest[ids]
    line = np.einsum('nv,nvi->ni', barycentric, rest[face_rows])
    bind_length = np.linalg.norm(np.diff(line, axis=0), axis=1).sum()
    coords = np.column_stack((rest, np.ones(len(ids))))
    chest = rig.indices['Chest']
    reported_phases = {'Walk': .8831171, 'Swim': .6502484}
    results = {}
    for animation in mesh.doc['animations']:
        mesh.anim = animation
        times = np.unique(np.concatenate([mesh.read(s['input'])[:, 0] for s in animation['samplers']]))
        samples = np.r_[times, .5 * (times[1:] + times[:-1])]
        mode = animation['name']
        if mode in reported_phases:
            samples = np.append(samples, reported_phases[mode] * times[-1])
        peak_length, peak_angle = 0., -180.
        for time in samples:
            _, skin = mesh.pose(float(time))
            world = np.einsum('nkij,nj,nk->ni', skin[mesh.joints[ids], :3], coords, mesh.weights[ids])
            local = np.einsum('ni,ij->nj', world - skin[chest, :3, 3], skin[chest, :3, :3])
            line = np.einsum('nv,nvi->ni', barycentric, local[face_rows])
            length = np.linalg.norm(np.diff(line, axis=0), axis=1).sum()
            direction = line[-1] - line[0]
            angle = np.degrees(np.arctan2(direction[1], abs(direction[2])))
            peak_length = np.maximum(peak_length, length / bind_length)
            peak_angle = np.maximum(peak_angle, angle)
        results[mode] = dict(max_length_ratio=float(peak_length), max_inclination_deg=float(peak_angle))
    return results
