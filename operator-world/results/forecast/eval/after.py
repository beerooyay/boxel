"""Post hoc stress test. Exclude every frame shared before shutoff."""

import argparse
from hashlib import sha256
import json
from pathlib import Path
import tempfile

import numpy as np
import pandas as pd

import score

BASE = Path(__file__).resolve().parents[1]


def test(args, baseline):
    lock = json.loads((BASE / "heldout/lock.json").read_text())
    hashes = pd.read_csv(BASE / "heldout/data.csv").set_index("scene").sha256.to_dict()
    rows = []
    for name, exe, weights in [
        ("reference", baseline, score.BRANCHES / "weights/net-43.f32"),
        ("candidate", args.native, BASE / "selected/model.f32"),
    ]:
        assert sha256(weights.read_bytes()).hexdigest() == lock[name]
        archived = pd.read_csv(BASE / "heldout" / name / "accuracy.csv").set_index(
            ["sid", "delay"]
        )
        for sid in [*range(130, 140), *range(230, 240)]:
            keep = score.load(args.root, sid, 16, hashes)
            pred = (
                score.forecasts(exe, weights, keep[:16], sid >= 200, True).astype("f")
                / 65535
            )
            on = keep[16:].astype("f") / 65535
            for d in range(16):
                truth = score.load(args.root, sid, d, hashes)[16:].astype("f") / 65535
                assert np.array_equal(on[:d], truth[:d])
                assert (
                    abs(
                        score.rel(pred[d], truth) - archived.loc[(sid, d), "rollout_l1"]
                    )
                    < 1e-12
                )
                delta = truth[d:] - on[d:]
                estimated = pred[d, d:] - pred[16, d:]
                rows.append(
                    dict(
                        model=name,
                        sid=sid,
                        delay=d,
                        after=score.rel(pred[d, d:], truth[d:]),
                        effect_error=abs(estimated - delta).sum(dtype="d"),
                        effect_scale=abs(delta).sum(dtype="d"),
                    )
                )
    df = pd.DataFrame(rows)
    df.to_csv(args.output, index=False)
    g = df.groupby(["model", "sid"])
    stats = g.after.mean().to_frame()
    stats["change"] = g.effect_error.sum() / g.effect_scale.sum()
    print(
        "After shutdown only, mean per scene. Change uses total absolute change per scene."
    )
    print(stats.groupby(["model", stats.index.get_level_values("sid") // 100]).mean())
    print(stats.groupby("model").mean())
    print(
        "Improved scenes",
        (stats.loc["candidate"] < stats.loc["reference"]).sum().to_dict(),
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("native", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--root", type=Path, default=Path("/tmp/prism-group-d"))
    with tempfile.TemporaryDirectory() as tmp:
        test(parser.parse_args(), score.build(Path(tmp)))
