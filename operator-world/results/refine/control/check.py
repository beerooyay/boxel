"""Check the frozen history-only predictor against the archived D decisions."""

import csv
from tempfile import TemporaryDirectory
from pathlib import Path
import subprocess
import sys

import numpy as np

from run import ROOT, choices, predict


def check():
    ids = np.array([base + j for j in range(10) for base in (130, 230)])
    files = [Path("/tmp/prism-group-d") / f"{sid}-keep" / "density.u16" for sid in ids]
    history = np.stack(
        [
            np.fromfile(f, "<u2", count=16 * 32**3).reshape(16, 32, 32, 32)[[0, 14, 15]]
            for f in files
        ]
    )
    with np.load(ROOT / "weights.npz") as params:
        output = predict(history, ids >= 200, params)
        assert (output[:, -1] == 0).all()
        assert np.allclose(
            output,
            predict(history[::-1], (ids >= 200)[::-1], params)[::-1],
            atol=1e-12,
            rtol=0,
        )
    decision = choices(output)
    assert (choices(np.zeros((1, 17))) == 16).all()
    with (ROOT / "decisions.csv").open() as f:
        recorded = list(csv.DictReader(f))
    table = ROOT / "../../forecast/heldout/candidate/decisions.csv"
    with table.open() as f:
        ref = {
            (int(r["sid"]), float(r["target"])): r
            for r in csv.DictReader(f)
            if r["model"] == "oracle"
        }
    assert len(recorded) == len(ref) == 80
    for row, choice in zip(recorded, decision.ravel(), strict=True):
        oracle = ref[int(row["sid"]), float(row["target"])]
        assert int(row["choice"]) == choice
        assert int(row["best"]) == int(oracle["oracle_delay"])
        assert abs(float(row["best_error"]) - float(oracle["error"])) < 1e-12
    with TemporaryDirectory() as work:
        inp = Path(work) / "history.npz"
        out = Path(work) / "test.csv"
        np.savez(inp, sid=ids, multi=ids >= 200, history=history)
        subprocess.run(
            [sys.executable, "-B", ROOT / "run.py", "predict", inp, out], check=True
        )
        data = np.loadtxt(out, skiprows=1, delimiter=",")
        assert np.array_equal(data[:, 0], np.repeat(ids, 17))
        assert np.array_equal(data[:, 1], np.tile(np.arange(17), 20))
        assert np.allclose(data[:, 2], output.ravel(), atol=1e-12, rtol=0)
    print(
        "D verification passed. 340 drops and 80 actions, order, tie rule and archived oracle."
    )


if __name__ == "__main__":
    check()
