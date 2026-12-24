"""Choose one checkpoint on development scenes and lock it before the D replay."""

import sys
import argparse
from pathlib import Path
from hashlib import sha256
import json
import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "eval"))
import score  # noqa: E402


def data(root, sid, arm):
    return np.fromfile(root / f"{sid}-{arm}" / "density.u16", "<u2").reshape(
        32, 32, 32, 32
    )


def dev_eval(exe, weights, folder, other):
    rows = []
    for sid in [*range(80, 85), *range(340, 345)]:
        a = data(folder, sid, "keep")
        pred = score.forecasts(exe, weights, a[:16], sid >= 200, True)
        for arm, delay in [("keep", 16), ("cut", 0), ("wait7", 7)]:
            raw = data(other if delay == 7 else folder, sid, arm)
            assert np.array_equal(raw[: 16 + delay], a[: 16 + delay])
            y = raw[16:].astype("f") / 65535
            p = pred[delay].astype("f") / 65535
            rows.append(
                score.trajectory(
                    sid,
                    delay,
                    p,
                    y,
                    a[16:].astype("f") / 65535,
                    pred[16].astype("f") / 65535,
                )
            )
    frame = pd.DataFrame(rows)
    g = frame.groupby("sid")
    err = g.rollout_l1.mean()
    effect = g.effect_error.sum() / g.effect_scale.sum()
    return dict(
        single=err.iloc[:5].mean(),
        four=err.iloc[5:].mean(),
        effect=effect.mean(),
        score=err.mean() + 0.25 * effect.mean(),
    )


def choose(args):
    rows = []
    for name in ("motion", "smooth", "anchored", "focused", "cross"):
        path = HERE / name / "best.f32"
        rows.append(
            dict(
                run=name,
                sha256=sha256(path.read_bytes()).hexdigest(),
                **dev_eval(args.native, path, args.root, args.more),
            )
        )
    results = pd.DataFrame(rows)
    print(results.drop(columns="sha256").to_string(index=False))
    winner = min(rows, key=lambda x: x["score"])
    lock = {**winner, "native_sha256": sha256(args.native.read_bytes()).hexdigest()}
    print(json.dumps(lock))
    args.output.mkdir(exist_ok=False)
    results.to_csv(args.output / "development.csv", index=False)
    (args.output / "selection.json").write_text(json.dumps(lock, indent=2) + "\n")
    (args.output / "model.f32").write_bytes(
        (HERE / winner["run"] / "best.f32").read_bytes()
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("native", type=Path)
    p.add_argument("output", type=Path)
    p.add_argument("--root", type=Path, default=Path("/tmp/prism-fresh"))
    p.add_argument("--more", type=Path, default=Path("/tmp/prism-more"))
    choose(p.parse_args())
