"""Validate grid timing coverage and matched CPU/GPU workloads including fallback."""

from pathlib import Path
import sys
import pandas as pd

root = Path(__file__).resolve().parent
cols = ["gain", "phase", "threshold", "batch"]
expected = pd.MultiIndex.from_product(
    [[224, 248, 256], range(3), [-1, 39321, 52428], range(3)], names=cols
)
cpu = pd.read_csv(root / "validation.csv").groupby(cols).hits.first()
for path in sys.argv[1:] or [
    root / x
    for x in ("grid.csv", "grid-repeat.csv", "packing.csv", "packing-repeat.csv")
]:
    d = pd.read_csv(path)
    base = ["dense", "fixed", "adaptive"]
    modes = (
        base + ["packed_fixed", "packed", "packed64"]
        if "packed" in d.method.values
        else base
    )
    assert set(d.method) == set(modes) and len(d) == len(expected) * len(modes)
    assert (d.groupby(cols).position.nunique() == len(modes)).all()
    assert (d.groupby(cols).hits.nunique() == 1).all()
    assert ((d.mismatches == 0) & (d.wall_us > 0) & (d.gpu_us > 0)).all()
    assert (d[d.threshold == -1].hits == 256).all()
    assert (
        d[d.threshold > 0].groupby(cols).hits.first().sort_index() == cpu.sort_index()
    ).all()
    assert (d[d.method != "dense"].groupby(cols).fallback.nunique() == 1).all()
    t = d.pivot(index=cols, columns="method", values="wall_us").sort_index() / 1000
    assert t.index.equals(expected) and not t.isna().any().any()
    print(Path(path).name)
    for tie in [False, True]:
        timed = t[(t.index.get_level_values("threshold") == -1) == tie]
        print(
            "ties" if tie else "ordinary",
            "median ms",
            timed.median().round(5).to_dict(),
        )
        for name in (
            ["adaptive", "packed", "packed64"] if "packed" in modes else ["adaptive"]
        ):
            ratios = timed.div(timed[name], axis=0)
            print("paired control /", name, ratios.median().round(4).to_dict())
        batches = d[(d.method == "adaptive") & ((d.threshold == -1) == tie)]
        print(
            "batches with fallback",
            (batches.fallback > 0).sum(),
            "unresolved flags",
            batches.fallback.sum(),
        )
