"""Recreate the fixed training and development inputs for the control."""

import csv
from hashlib import sha256
from pathlib import Path
import sys

import numpy as np

RESULTS = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(RESULTS / "branches"))
from evaluate import patch  # noqa: E402

GROUPS = [
    ("smoke-branches", "branches/data.csv"),
    ("decision-test", "branches/decision-data.csv"),
    ("observers", "branches/observer-data.csv"),
    ("group-d", "forecast/heldout/data.csv"),
]


def get():
    ids, inputs, out = [], [], []
    for i, (root, manifest) in enumerate(GROUPS):
        path = Path("/tmp") / ("prism-" + root)
        with (RESULTS / manifest).open() as f:
            hashes = {r["scene"]: r["sha256"] for r in csv.DictReader(f)}
        for j in range(10):
            for base in [100, 200]:
                sid = base + i * 10 + j
                ids.append(sid)
                scores = np.empty(17)
                for d in range(16, -1, -1):
                    arm = "cut" if d == 0 else "keep" if d == 16 else "wait" + str(d)
                    scene = f"{sid}-{arm}"
                    raw = (path / scene / "density.u16").read_bytes()
                    if sha256(raw).hexdigest() != hashes[scene]:
                        raise ValueError("Unrecognized history " + scene)
                    v = np.frombuffer(raw, "<u2").reshape(32, 32, 32, 32)
                    if d == 16:
                        keep = v
                        history = keep[[0, 14, 15]]
                        inputs.append(history)
                        _, opacity = patch(history[0].astype("f") / 65535, sid >= 200)
                    elif not np.array_equal(keep[: 16 + d], v[: 16 + d]):
                        raise ValueError("Mismatched action prefix " + scene)
                    scores[d] = opacity(v[-1].astype("f") / 65535)
                out.append(scores)
    return np.array(ids), np.array(inputs), np.array(out)
