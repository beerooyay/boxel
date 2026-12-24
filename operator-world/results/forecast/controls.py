"""Additional A-fitted comparators for the center view. No test labels used in fitting."""

from pathlib import Path
import argparse
import sys
import pandas as pd
import numpy as np

here = Path(__file__).resolve().parent
sys.path.insert(0, str(here / "eval"))
import score  # noqa: E402
import report  # noqa: E402


def design(path, root):
    tab = pd.read_csv(path, float_precision="round_trip")
    x, y, z = [], [], []
    ids = []
    for sid, t in tab.groupby("sid"):
        ids.append(sid)
        # Read exactly the observed prefix, never future densities.
        v = (
            np.fromfile(root / f"{sid}-keep" / "density.u16", "<u2", count=16 * 32768)
            .reshape(16, 32, 32, 32)
            .astype("f")
            / 65535
        )
        plume, measure = score.c.observers(v[0], sid >= 200)
        x.append(
            [
                int(sid >= 200),
                plume.max(),
                plume.sum(dtype="d"),
                *(measure(v[i])[score.c.CENTER] for i in [0, 11, 14, 15]),
            ]
        )
        assert sorted(t.delay.tolist()) == list(range(17))
        t = t.sort_values("delay")
        y.append(t.opacity_true.iloc[-1] - t.opacity_true.to_numpy())
        z.append(t.opacity_pred.iloc[-1] - t.opacity_pred.to_numpy())
    return np.array(ids), np.array(x), np.array(y), np.array(z)


def compare(args):
    _, train, truth, est = design(args.train, args.a)
    ids, x, target, pred = design(args.query, args.root)
    assert not set(ids).intersection(score.c.TRAIN)
    direct = score.c.ridge(train, truth, x)
    plus = np.column_stack(
        [
            score.c.ridge(np.c_[train, est[:, j]], truth[:, j], np.c_[x, pred[:, j]])
            for j in range(17)
        ]
    )
    lut = score.b.lookup_schedules()
    records = []
    for i, sid in enumerate(ids):
        for k in score.b.TARGETS:
            for label, action in [
                ("lookup", lut[sid // 100, k]),
                ("oracle", score.b.choose(abs(target[i] - k))),
                ("direct", score.b.choose(abs(direct[i] - k))),
                ("raw", score.b.choose(abs(pred[i] - k))),
                ("augmented", score.b.choose(abs(plus[i] - k))),
            ]:
                records.append(
                    dict(
                        sid=sid,
                        target=k,
                        method=label,
                        delay=action,
                        miss=abs(target[i, action] - k),
                    )
                )
    df = pd.DataFrame(records)
    df.to_csv(args.output, index=False)
    errors = df.groupby(["sid", "method"]).miss.mean().unstack()
    print("Mean miss", errors.mean().to_dict())
    for label in ("lookup", "direct", "augmented"):
        print("raw vs", label, report.paired(errors[label], errors.raw))
    print("augmented vs direct", report.paired(errors.direct, errors.augmented))


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    for name in ("train", "query", "root", "output"):
        p.add_argument(name, type=Path)
    p.add_argument("--a", type=Path, default=Path("/tmp/prism-smoke-branches"))
    compare(p.parse_args())
