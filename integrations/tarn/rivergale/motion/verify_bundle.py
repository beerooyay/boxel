"""Validate the shared clip, skin and contact contract before import."""

import argparse
import json
from pathlib import Path
import struct
import sys
import numpy as np

PACKAGE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PACKAGE))
from bundle import CLIPS, load_bundle
from bake_soles import PAWS
from gltf import Glb
from rig import GROUND
from stance_transition import travel
from tuning import BALANCED_PHASES


def verify_stance_change(asset, path, profile, times, rows, nodes):
    names = ["ForearmLedWalk", "UprightWalk"]
    rising = profile["rising"]
    if not rising:
        names.reverse()
    phase = profile["start_phase"]
    for endpoint, name in zip((rows[0], rows[-1]), names):
        gait = Glb(path, name)
        np.testing.assert_allclose(
            endpoint, gait.world_pose(phase * gait.anim["extras"]["cycle_s"]), atol=2e-5)
    progress = np.linspace(0., 1., 101)
    poses = np.asarray([asset.world_pose(float(t)) for t in progress * times[-1]])
    root_travel = np.asarray([travel(p, rising) for p in progress])
    _, y, z = asset.rest.T
    sole_rows = (y < -.89) & (abs(z) > .15)
    vertices = np.c_[asset.rest[sole_rows], np.ones(sole_rows.sum())]
    binding = poses[:, asset.skin["joints"]] @ asset.bind_inverse
    heights = np.einsum('tnki,ni,nk->tn', binding[:, asset.joints[sole_rows], 1, :],
                        vertices, asset.weights[sole_rows])
    np.testing.assert_array_less(GROUND - .001, heights)
    np.testing.assert_array_less(heights[:, z[sole_rows] < 0].min(axis=1), GROUND + .001)
    for name in ("HindPaw_L", "HindPaw_R"):
        foot_phase = (progress + phase + BALANCED_PHASES[name]) % 1.
        midstance = ((foot_phase > .16) & (foot_phase < .44) &
                     (progress > .14) & (progress < .86))
        planted = poses[midstance, nodes[name], :3, 3].copy()
        planted[:, 2] += root_travel[midstance]
        assert len(planted) >= 10
        np.testing.assert_array_less(np.ptp(planted[:, [0, 2]], axis=0), [.001, .001])


def verify(directory):
    bundle = load_bundle(directory)
    path = directory / "Rivergale.glb"
    probes = json.loads((directory / "RivergaleSoles.json").read_text(encoding="utf-8"))
    walk = Glb(path, CLIPS[0])
    assert bundle["ground_offset_m"] > 0
    assert 0 < bundle["jump"]["crouch_s"] < bundle["clips"]["StandingJump"]["takeoff_s"]
    assert probes["bones"] == [walk.nodes[i]["name"] for i in walk.skin["joints"]]
    assert probes["probes"] and all(abs(sum(p["weights"]) - 1.) < 1e-6 for p in probes["probes"])

    for clip in CLIPS:
        asset = Glb(path, clip)
        profile = bundle["clips"][clip]
        assert asset.anim["extras"] == profile
        assert all(channel["target"]["path"] in ("rotation", "translation") for channel in asset.anim["channels"])
        times = asset.read(asset.anim["samplers"][0]["input"]).ravel()
        assert np.all(np.diff(times) > 0.) and abs(times[-1] - profile["cycle_s"]) < 1e-6
        rows = [asset.pose(t)[0] for t in np.linspace(float(times[0]), float(times[-1]), 17)]
        nodes = {entry["name"]: i for i,entry in enumerate(asset.nodes)}
        for side in "LR":
            for chain in (("UpperFore","LowerFore","ForePaw"), ("Thigh","Shin","Hock","HindPaw")):
                ids = [nodes[name+"_"+side] for name in chain]
                positions = np.asarray([frame[ids,:3,3] for frame in rows])
                rest = np.linalg.norm([asset.nodes[i]["translation"] for i in ids[1:]], axis=1)
                lengths = np.linalg.norm(np.diff(positions,axis=1), axis=2)
                np.testing.assert_allclose(lengths,np.tile(rest,(len(rows),1)),rtol=0,atol=3e-6)
        if "start_phase" in profile:
            verify_stance_change(asset, path, profile, times, rows, nodes)

    masks = [("ForearmLedWalk", "RivergaleWalkSoles.bin", 2)]
    if "RivergaleSprintSoles.bin" in bundle["sha256"]:
        masks.append(("BoundSprint", "RivergaleSprintSoles.bin", 3))
    for clip, file, expected_version in masks:
        raw = (directory / file).read_bytes()
        magic, version, side, spacing, height = struct.unpack_from("<4sIIff", raw)
        assert magic == b"RGPW" and version == expected_version and spacing > 0 and height > 0
        timing = bundle["clips"][clip]
        stance = ([timing["stance_by_paw"][name] for name in PAWS] if version == 3
                  else [timing["stance_fraction"]])
        count = 6 + len(stance)
        header = 68 + count * 4
        assert len(raw) == header + 4 * side * side
        np.testing.assert_allclose(struct.unpack_from(f"<{count}f", raw, 68),
                                   [timing["cycle_s"], 100 * timing["stride_m"], *stance,
                                    *(timing["paw_phases"][name] for name in PAWS)], rtol=1e-6)
        assert np.all(np.frombuffer(raw[header:], dtype="u1").reshape(4, -1).max(axis=1) > 0)
    print(f"Verified {len(CLIPS)} clips, fixed limb lengths, stance joins and hind-paw plants, "
          f"{len(masks)} sets of contact masks, and matching sole probes.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, nargs="?", default=PACKAGE/"Build")
    verify(parser.parse_args().directory)
