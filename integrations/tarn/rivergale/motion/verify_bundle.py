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

    raw = (directory / "RivergaleWalkSoles.bin").read_bytes()
    magic, version, side, spacing, height = struct.unpack_from("<4sIIff", raw)
    assert magic == b"RGPW" and version == 2 and spacing > 0 and height > 0
    assert len(raw) == 96 + 4 * side * side
    a = bundle["clips"][CLIPS[0]]
    np.testing.assert_allclose(struct.unpack_from("<7f",raw,68),
                               [a["cycle_s"],100*a["stride_m"],a["stance_fraction"],
                                *(a["paw_phases"][name] for name in PAWS)],rtol=1e-6)
    assert np.all(np.frombuffer(raw[96:], dtype="u1").reshape(4,-1).max(axis=1) > 0)
    print("Verified 7 clips, fixed limb lengths, 4 walk contact masks and matching sole probes.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, nargs="?", default=PACKAGE/"Build")
    verify(parser.parse_args().directory)
