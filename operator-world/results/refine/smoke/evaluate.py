"""Score a frozen model's 17 forecasts against all previously unopened schedules."""

from pathlib import Path
import argparse
import numpy as np
import pandas as pd
from data import load, patch, BR
import sys

sys.path.insert(0, str(BR))
from decisions import lookup_schedules

HERE = Path(__file__).resolve().parent
METHODS = {0: "adaptive", 1: "always-field", 2: "original", 3: "history-control"}


def evaluate(args):
    folder = args.folder
    manifest = pd.read_csv(args.manifest)
    truths = []
    for sid, scene in manifest.groupby("sid"):
        assert len(scene) == 17
        frames = {}
        for row in scene.itertuples(index=False):
            frames[row.on_frames - 16] = load(
                (args.root / f"{sid}-{row.arm}/density.u16", row.density_sha256)
            )
        keep = frames[16]
        _, sensor = patch(keep[0].astype("f") / 65535, sid >= 200)
        z = []
        for d in range(17):
            assert np.array_equal(keep[: 16 + d], frames[d][: 16 + d])
            z.append(sensor(frames[d][-1].astype("f") / 65535))
        for d in range(17):
            truths.append((sid, d, z[d], z[-1] - z[d]))
    truth = pd.DataFrame(truths, columns=["sid", "delay", "opacity", "drop"])
    truth.to_csv(folder / "truth.csv", index=False)
    summary(folder, truth)


def summary(folder, truth):
    records = pd.read_csv(folder / "predictions.csv", float_precision="round_trip")
    timings = pd.read_csv(folder / "timings.csv")
    rows = []
    lut = lookup_schedules()
    assert len(truth) == 2040 and truth.sid.nunique() == 120
    assert len(records) == 120 * 4 * 4 * 17
    assert len(timings) == 120 * 4 * 4 * 8 and timings.ms.gt(0).all()
    for (sid, target), group in records.groupby(["sid", "target"]):
        y = truth.loc[truth.sid == sid].sort_values("delay")["drop"].to_numpy()
        assert len(y) == 17
        err = abs(y - target)
        best = 16 - int(np.argmin(err[::-1]))

        def add(name, d, stage=0, bits=0, margin=0.0, mae=float("nan")):
            rows.append(
                dict(
                    sid=sid,
                    target=target,
                    method=name,
                    delay=d,
                    oracle=best,
                    correct=int(d == best),
                    miss=err[d],
                    regret=err[d] - err[best],
                    stage=stage,
                    bits=bits,
                    margin=margin,
                    score_mae=mae,
                    outside=int(target < y.min() or target > y.max()),
                )
            )

        add("lookup", lut[sid // 100, target])
        add("oracle", best)
        for mode, tab in group.groupby("mode"):
            tab = tab.sort_values("delay")
            assert len(tab) == 17 and np.array_equal(tab.delay, np.arange(17))
            picks = tab.choice.unique()
            assert len(picks) == 1
            pred = tab["drop"].to_numpy()
            choice = 16 - int(np.argmin(abs(pred[::-1] - target)))
            assert choice == int(picks[0]), (sid, target, mode)
            add(
                METHODS[mode],
                choice,
                int(tab.stage.iloc[0]),
                int(tab.bits.iloc[0]),
                float(tab.margin.iloc[0]),
                float(abs(pred - y).mean()),
            )
    df = pd.DataFrame(rows)
    df.to_csv(folder / "decisions.csv", index=False)
    for m, t in df.groupby("method"):
        print(
            m,
            len(t),
            "exact",
            int(t.correct.sum()),
            "within tick",
            int((abs(t.delay - t.oracle) <= 1).sum()),
            "mean miss",
            t.miss.mean(),
            "regret",
            t.regret.mean(),
            "max regret",
            t.regret.max(),
            "score_mae",
            t.score_mae.mean(),
            "stage1",
            int(t.stage.sum()),
            "high-bit choices",
            int((t.bits == 8).sum()),
        )
    for mode, m in timings.groupby("mode"):
        print(
            "ms",
            METHODS[mode],
            len(m),
            "p50,p95,max",
            m.ms.quantile([0.5, 0.95, 1]).to_list(),
            "below 1",
            int((m.ms < 1).sum()),
        )
        t = df[df.method == METHODS[mode]].set_index(["sid", "target"])
        assert np.array_equal(
            m.choice, t.loc[pd.MultiIndex.from_frame(m[["sid", "target"]])].delay
        )
        assert np.array_equal(
            m.stage, t.loc[pd.MultiIndex.from_frame(m[["sid", "target"]])].stage
        )
    scene = df.groupby(["sid", "method"]).correct.mean().unstack()
    print("adaptive exact fraction by source count")
    print(
        "\n".join(
            row.rstrip()
            for row in scene.groupby(scene.index // 100).mean().to_string().splitlines()
        )
    )
    index = np.random.default_rng(93).integers(0, 60, (20000, 60))
    index2 = np.random.default_rng(94).integers(60, 120, (20000, 60))
    ids = np.c_[index, index2]
    for base in ["original", "lookup", "history-control", "always-field"]:
        x = (scene.adaptive - scene[base]).to_numpy()
        print(
            "accuracy gain vs",
            base,
            x.mean(),
            np.quantile(x[ids].mean(axis=1), [0.025, 0.975]).tolist(),
            "scene W/T/L",
            int((x > 0).sum()),
            int((x == 0).sum()),
            int((x < 0).sum()),
        )
    q = df[df.method == "adaptive"]
    print("out of range", q.outside.sum())
    print(
        "adaptive by stage",
        "\n".join(
            row.rstrip()
            for row in q.groupby("stage")
            .correct.agg(["sum", "size", "mean"])
            .to_string()
            .splitlines()
        ),
    )
    print("oracle mean miss", df[df.method == "oracle"].miss.mean())
    print(
        "timing outliers",
        timings[(timings.ms >= 1)].to_string(index=False, max_rows=16),
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("root", type=Path)
    p.add_argument("manifest", type=Path)
    p.add_argument("folder", type=Path)
    p.add_argument("--saved", action="store_true")
    a = p.parse_args()
    if a.saved:
        summary(
            a.folder, pd.read_csv(a.folder / "truth.csv", float_precision="round_trip")
        )
    else:
        evaluate(a)
