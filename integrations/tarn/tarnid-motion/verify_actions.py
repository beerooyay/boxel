"""Check the exported loops, limb lengths and planted paw drift in flat-ground strides."""
import json

import numpy as np

from build import D, Glb, rig
from forearm_audit import audit_actions
from lateral_seam_audit import lateral_seam_audit, observed_cuff_audit, observed_elbow_trace
from locomotion import GAITS, PAIRS
from pectoral_audit import pectoral_audit
from plantar import pad_samples


def wrist_opening(points):
    radius, metacarpus = np.diff(points[:, 1:], axis=1).transpose(1, 0, 2)
    dot = (radius*metacarpus).sum(1)
    cosine = dot/(np.linalg.norm(radius, axis=1)*np.linalg.norm(metacarpus, axis=1))
    return np.degrees(np.arccos(-np.clip(cosine, -1., 1.)))


def verify_walk_reach(mesh, path, world, clip, floor):
    joints = mesh.skin["joints"]
    chest = world[:, joints[rig.indices["Chest"]]]
    pelvis = world[:, joints[rig.indices["Pelvis"]]]
    standing = rig.rest[rig.indices["UpperFore_L"], 1] - floor
    assert np.ptp(chest[:, 1, 3]) < .09*standing, (path, "excessive chest bob")
    relative = np.linalg.inv(pelvis) @ chest
    roll = np.degrees(np.arctan2(relative[:, 1, 0], relative[:, 0, 0]))
    assert 10. < np.ptp(roll) < 18., (path, "rib roll relative to pelvis")
    for transform in (pelvis, chest):
        yaw = np.degrees(np.arctan2(transform[:, 0, 2], transform[:, 2, 2]))
        assert np.ptp(yaw) > 8., (path, "walking axial rotation", np.ptp(yaw))
    for side in ("L", "R"):
        pad = rig.indices.get("ForeKnuckle_"+side, rig.indices["ForePaw_"+side])
        delta = world[:, joints[pad], :3, 3] - world[:, joints[rig.indices["UpperFore_"+side]], :3, 3]
        forward = np.einsum("ti,ti->t", chest[:, :3, 2], delta)
        assert forward.max() < .49*standing, (path, side, "forepaw overreaches")

        # Reconstruct the underside from all four vertex influences and sample
        # the central loaded portion of each support interval on flat ground.
        stems = ("UpperFore", "LowerFore", "Carpus", "ForePaw", "ForeKnuckle")
        chain = [rig.indices[key] for stem in stems if (key := stem+"_"+side) in rig.indices]
        faces, bary = pad_samples(mesh, chain)
        assert len(faces) >= 12, (path, side, "insufficient plantar samples")
        vertices, indices = np.unique(faces, return_inverse=True)
        indices = indices.reshape(faces.shape)
        phases = np.linspace(0., 1., len(world))
        k = 1 if side == "L" else 3
        support = ((phases+clip["offsets"][k]) % 1.) / clip["duties"][k]
        transforms = world[(support > .16) & (support < .80)][:, joints] @ mesh.bind_inverse
        coords = np.c_[mesh.rest[vertices], np.ones(len(vertices))]
        heights = np.einsum("tnkj,nj,nk->tn", transforms[:,mesh.joints[vertices],1],
                            coords, mesh.weights[vertices])
        separation = np.einsum("tfv,fv->tf", heights[:,indices], bary) - floor
        assert np.mean(np.abs(separation) <= .004) > .25, (path, side, "insufficient pad contact")
        assert np.mean(separation < -.005) < .025, (path, side, "buried pad")

    # Track the actual triangles visible in the two reported chest folds.
    with np.load(D/"axilla-paint"/(path.stem+".npz"), allow_pickle=False) as paint:
        if "reach_faces" not in paint:
            return
        from bind_paint import fingerprint
        if paint["fingerprint"].item() != fingerprint(mesh):
            return
        faces = mesh.triangles[paint["reach_faces"]]
        reported = float(paint["reach_phase"])
    vertices, corners = np.unique(faces, return_inverse=True)
    corners = corners.reshape(faces.shape)
    rest = mesh.rest[vertices]
    homogeneous = np.c_[rest, np.ones(len(rest))]
    def normals(triangles):
        return np.cross(triangles[:, 1]-triangles[:, 0], triangles[:, 2]-triangles[:, 0])
    neutral = normals(rest[corners])
    areas = np.linalg.norm(neutral, axis=1)
    neutral /= areas[:, None]
    phases = np.arange(80)/80
    near_contact = (phases + clip["offsets"][1]) % 1
    for f in np.r_[reported, phases[(near_contact > .85) | (near_contact < .20)]]:
        _, skin = mesh.pose(f*clip["duration"])
        moved = np.einsum("nkij,nj,nk->ni", skin[mesh.joints[vertices], :3],
                          homogeneous, mesh.weights[vertices])
        posed = normals(moved[corners])
        reference = np.einsum("nfkij,nj,nfk->ni", skin[mesh.joints[faces], :3, :3],
                              neutral, mesh.weights[faces])
        assert ((posed*reference).sum(1) > 0).all(), (path, f, "anterior chest fold inverted")
        assert np.percentile(np.linalg.norm(posed, axis=1)/areas, 5) > .50, (path, f, "anterior chest pinch")


def verify(path):
    mesh = Glb(path)
    rig.bind(mesh)
    info = json.loads(path.with_suffix(".json").read_text())
    clips = info["clips"]
    floor = info["floor"]
    assert {anim["name"] for anim in mesh.doc["animations"]} == set(GAITS)
    # Paw order is left hind, left fore, right hind, right fore.
    # The diagonal pair provides the middle beat of a three-beat canter.
    canter = np.mod(-np.asarray(clips["Canter"]["offsets"]),1.)
    assert canter[0] < canter[1] < canter[3] and np.isclose(canter[1],canter[2]), (path,"canter contact order")
    worst_drift = 0.0
    phases = np.linspace(0.0, 1.0, 31)
    for anim in mesh.doc["animations"]:
        mesh.anim = anim
        mode = anim["name"]
        duration = max(float(mesh.read(s["input"])[-1, 0]) for s in anim["samplers"])
        poses = np.array([mesh.world_pose(t) for t in phases * duration])
        assert np.isfinite(poses).all(), (path, mode)
        authored = None
        if mode in ("Walk", "Trot", "Swim"):
            times = np.unique(np.concatenate([mesh.read(i["input"])[:, 0] for i in anim["samplers"]]))
            authored = np.asarray([mesh.world_pose(t) for t in times])
        if mode == "Walk":
            verify_walk_reach(mesh, path, authored, clips[mode], floor)
        if mode in ("Upright", "UprightIdle"):
            worlds = poses[:, mesh.skin["joints"]]
            hips = worlds[:, rig.indices["Pelvis"], :3, 3]
            trunk = worlds[:, rig.indices["Chest"], :3, 3] - hips
            incline = np.degrees(np.arctan2(trunk[:,1], trunk[:,2]))
            assert np.min(incline)>53., (path, mode, "trunk remains crouched")
            for k,side in ((0,"L"), (2,"R")):
                hind = worlds[:,rig.indices["HindPaw_"+side],:3,3]
                fore = worlds[:,rig.indices["ForePaw_"+side],:3,3]
                assert min(fore[:,1]-floor)>.30, (path, mode, "forepaw carrying weight")
                if mode=="Upright":
                    q = (phases + clips[mode]["offsets"][k]) % 1
                    duty = clips[mode]["duties"][k]
                    assert np.max(hind[q>duty,1])-np.median(hind[q<duty,1])>.03, (path,side,"hind foot never lifts")
                else:
                    assert np.ptp(hind[:,2])<.002, (path,side,"idle hind foot moves")
        if mode != "Leap":
            np.testing.assert_allclose(poses[0], poses[-1], atol=0.002)
        skin = poses[:, mesh.skin["joints"]] @ mesh.bind_inverse
        def surface(vertices):
            coords = np.c_[mesh.rest[vertices], np.ones(len(vertices))]
            return np.einsum("tnkij,nj,nk->tni", skin[:, mesh.joints[vertices], :3, :], coords, mesh.weights[vertices])
        if mode == "Swim":
            head = (mesh.weights * (mesh.joints == rig.indices["Head"])).sum(1) > .48
            snout = head & (mesh.rest[:, 2] > np.quantile(mesh.rest[head, 2], .985))
            muzzle = surface(np.flatnonzero(snout)[::4]).mean(1)
            assert np.min(muzzle[:, 1]) > info["swim_waterline_cm"] / 100 + .015, (path, "submerged muzzle")
        for side in ("L", "R"):
            blade = rig.indices[f"Scapula_{side}"]
            joint = mesh.skin["joints"][blade]
            parent = mesh.skin["joints"][rig.parents[blade]]
            relative = np.linalg.inv(poses[:, parent]) @ poses[:, joint]
            socket_error = np.linalg.norm(relative[:, :3, 3] - rig.local[blade], axis=1)
            assert socket_error.max() < .0001, (path, mode, side, "moving shoulder socket")
            if authored is not None:
                # The reported shelf appeared when the humerus swept back into the ribs.
                # Measure it in the chest frame so pitching the whole animal has no effect.
                shoulder = mesh.skin["joints"][rig.indices[f"UpperFore_{side}"]]
                elbow = mesh.skin["joints"][rig.indices[f"LowerFore_{side}"]]
                chest = mesh.skin["joints"][rig.indices["Chest"]]
                arm = authored[:, elbow, :3, 3] - authored[:, shoulder, :3, 3]
                local = np.einsum("tji,tj->ti", authored[:, chest, :3, :3], arm)
                rake = np.rad2deg(np.arctan2(-local[:, 2], -local[:, 1]))
                assert rake.max() < 65., (path, mode, side, "upper arm swept back", rake.max())
        peak = {}
        for k, (side, fore) in enumerate((("L", False), ("L", True), ("R", False), ("R", True))):
            links = ("UpperFore", "LowerFore", "Carpus", "ForePaw") if fore else ("Thigh", "Shin", "Hock", "HindPaw")
            names = [f"{link}_{side}" for link in links]
            wrist_name = names[-1]
            knuckle = f"ForeKnuckle_{side}"
            if fore and f"Carpus_{side}" not in rig.indices and knuckle in rig.indices:
                names.append(knuckle)
            joints = [mesh.skin["joints"][rig.indices[n]] for n in names if n in rig.indices]
            positions = poses[:, joints][:, :, :3, 3]
            lengths = np.linalg.norm(np.diff(positions, axis=1), axis=2)
            assert np.max(np.abs(lengths - lengths[0])) < 0.0001, (path, mode, names)
            if mode in ("Walk", "Leap"):
                ankle = rig.rest[rig.indices[wrist_name]]
                sole = ((mesh.rest[:, 0] * ankle[0] > 0) & (abs(mesh.rest[:, 2] - ankle[2]) < .18)
                        & (mesh.rest[:, 1] < floor + .044))
                pads = surface(np.flatnonzero(sole)[::2])
                height = pads[:, :, 1].min(1) - floor
                if mode == "Walk" and path.stem == "Rivergale":
                    pad_direction = pads.mean(1) - poses[:, mesh.skin["joints"][rig.indices[wrist_name]], :3, 3]
                    yaw = np.degrees(np.arctan2(pad_direction[:, 0], pad_direction[:, 2]))
                    assert np.median(abs(yaw)) < 12, (path, names[-1], "toe-out")
                if mode == "Leap":
                    peak[side, fore] = phases[height.argmax()]
            if mode == "Walk" and fore:
                # A planted pad can pass the slip test even with a collapsed wrist.
                # Measure the loaded portion of stance and the chest relative to bind.
                offset, duty = clips[mode]["offsets"][k], clips[mode]["duties"][k]
                loaded = (phases + offset) % 1 / duty
                support = positions[(loaded > .17) & (loaded < .84)]
                opening = wrist_opening(support)
                assert np.percentile(opening, 10) > 144., (path, side, "loaded wrist folds", opening.min())
                wrist_step = np.abs(np.diff(wrist_opening(authored[:, joints][:, :, :3, 3]))).max()
                assert wrist_step < 14., (path, side, "abrupt walking wrist", wrist_step)
                chest = rig.indices["Chest"]
                drop = rig.rest[chest, 1] - poses[:, mesh.skin["joints"][chest], 1, 3].min()
                standing = rig.rest[rig.indices["UpperFore_"+side], 1] - floor
                assert drop < .13*standing, (path, side, "excessive walking crouch", drop)
            if mode in PAIRS:
                offset, duty = clips[mode]['offsets'][k], clips[mode]['duties'][k]
                contact_phase = (phases + offset) % 1
                mask = (contact_phase > 0.12 * duty) & (contact_phase < 0.88 * duty)
                advance = phases[mask] - np.floor(phases[mask] + offset)
                planted_z = positions[mask, -1, 2] + advance * clips[mode]["stride_cm"] / 100
                worst_drift = max(worst_drift, 1000 * float(np.ptp(planted_z)))
        if mode == "Leap":
            for side in ("L", "R"):
                assert peak[side, False] - peak[side, True] >= .03, (path, side, "synchronous tuck", peak)
    assert worst_drift < 1.0, (path, worst_drift)
    # A planted paw and fixed bone lengths can both pass with a visibly detached
    # forearm. Check the actual free sleeve through walk and jump on both sides.
    radius_lengths = []
    for side in ("L", "R"):
        elbow = rig.indices[f"LowerFore_{side}"]
        wrist = rig.indices.get(f"Carpus_{side}", rig.indices[f"ForePaw_{side}"])
        radius_lengths.append(np.linalg.norm(rig.rest[wrist] - rig.rest[elbow]) * 100.)
    for mode, surface in audit_actions(path).items():
        assert surface["rings"] == 12, (path, mode, "incomplete forearm sections")
        assert surface["max_center_error_cm"] < .04 * min(radius_lengths), (path, mode, "forearm tracking", surface)
        assert surface["min_profile_width_ratio"] > .78, (path, mode, "forearm pinching", surface)
    for mode, sides in pectoral_audit(path, ("Walk", "Trot", "Swim")).items():
        for side, values in sides.items():
            upper = rig.rest[rig.indices[f"UpperFore_{side}"]]
            elbow = rig.rest[rig.indices[f"LowerFore_{side}"]]
            length_cm = 100. * np.linalg.norm(elbow - upper)
            assert values["pectoral_sweep_cm"] < .20 * length_cm, (path, mode, side, "chest pulled back", values)
            assert values["sternum_sweep_cm"] < .23 * length_cm, (path, mode, side, "sternum pulled back", values)
    # Follow the diagonal fold visible above the elbow in the reported frames.
    # Its front and back ends can move together and pass the pectoral drift test.
    for mode, sides in lateral_seam_audit(path, ("Walk", "Swim")).items():
        for side, seam in sides.items():
            assert seam["upper_angle_p95_deg"] < 0., (path, mode, side, "flattened shoulder fold", seam)
            assert seam["max_length_ratio"] < 1.18, (path, mode, side, "stretched shoulder fold", seam)
    cuff = observed_cuff_audit(path)
    if cuff is not None:
        assert cuff["opposed"] == 0 and cuff["area_ratio_p05"] > .20, (path, "outer elbow crease", cuff)
        if "crest_inclination_deg" in cuff:
            assert cuff["crest_inclination_deg"] < -5., (path, "flattened elbow crest", cuff)
    for mode, tuft in (observed_elbow_trace(mesh) or {}).items():
        assert tuft["max_length_ratio"] < 1.12, (path, mode, "stretched elbow tuft", tuft)
        assert tuft["max_inclination_deg"] < 0., (path, mode, "upturned elbow tuft", tuft)
    print(f"{path.stem}: {len(clips)} actions, chest and forearm surfaces verified, worst midstance forward drift {worst_drift:.3f} mm")


if __name__ == "__main__":
    for species in ("Rivergale", "Bracken", "Pandan", "Ajax"):
        verify(D / "Build" / f"{species}.glb")
