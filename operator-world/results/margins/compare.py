"""Check paired coverage and compare wall costs across the three grid policies."""

from pathlib import Path
import sys
import pandas as pd

root = Path(__file__).resolve().parent
cols = ["gain", "phase", "threshold", "batch"]
methods = ["cone", "narrow", "staged"]
index = pd.MultiIndex.from_product(
    [[224, 248, 256], range(3), [39321, 52428], range(3)], names=cols
)
prior = None
for path in sys.argv[1:] or [root / "validation.csv", root / "validation-repeat.csv"]:
    df = pd.read_csv(path)
    assert set(df.method) == set(methods) and len(df) == len(methods) * len(index)
    assert (df.groupby(cols).position.nunique() == 3).all()
    assert (df.groupby(cols).hits.nunique() == 1).all()
    assert ((df.wall_us > 0) & (df.site_steps > 0) & (df.dense_map_us > 0)).all()
    checks = df.drop(columns=["wall_us", "dense_map_us"])
    if prior is not None:
        pd.testing.assert_frame_equal(prior, checks)
    prior = checks
    t = df.pivot(index=cols, columns="method", values="wall_us").sort_index() / 1000
    assert t.index.equals(index) and not t.isna().any().any()
    t["dense"] = df.groupby(cols).dense_map_us.first() / 1000
    t["vs_narrow"] = t.cone / t.narrow
    t["vs_staged"] = t.cone / t.staged
    t["pair_work"] = (
        df[df.method == "cone"].set_index(cols).site_steps
        / df[df.method == "staged"].set_index(cols).site_steps
    )
    print(Path(path).name, "medians in ms, paired ratios of time and work")
    print(t.groupby(level="gain").median().round(4))
    print("All", t.median().round(4).to_dict())
    print(
        "Narrow vs cone wins, smallest ratio",
        (t.vs_narrow > 1).sum(),
        t.vs_narrow.min(),
    )
    print(
        "Staged beats cone, dense",
        (t.vs_staged > 1).sum(),
        (t.staged < t.dense).sum(),
        "of",
        len(t),
    )
    print("Smallest ratio", t.vs_staged.min(), "worst batch ms", t.staged.max())
    print("Maximum staged radius", df[df.method == "staged"].max_radius.max())
