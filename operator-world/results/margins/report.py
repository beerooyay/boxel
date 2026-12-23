"""Validate complete traces, count decision/sample work and report timings."""

from pathlib import Path
import sys
import pandas as pd

root = Path(__file__).resolve().parent
work = pd.read_csv(root / "work.csv").set_index("case")
cases = work.index.tolist()


def check(trace):
    t = pd.read_csv(trace)
    assert set(t.case) == set(cases)
    modes = "dense span bracket inverse shave hybrid divide short_shave long_bracket".split()
    assert set(t["mode"]) == set(modes)
    assert set(t.rep) == set(range(27)) and len(t) == 27 * len(modes) * len(cases)
    assert all(
        t["mode"] == (t.position + t.rep).mod(len(modes)).map(dict(enumerate(modes)))
    )
    assert t.mismatch.eq(0).all()
    assert all((t[k] > 0).all() for k in ["gpu_ms", "wall_ms"])
    assert (t["count"] == t.case.map(work.queries)).all()
    assert not t.duplicated(["case", "mode", "rep"]).any()
    assert (t.groupby(["case", "rep"]).position.nunique() == t["mode"].nunique()).all()
    assert t.groupby(["mode", "case"]).size().nunique() == 1
    print(trace, len(t), "trials")
    for stat in ["wall_ms", "gpu_ms"]:
        z = t.groupby(["mode", "case"])[stat].median().unstack()[cases]
        print(stat, "p50")
        print(z.round(4))
        if stat == "wall_ms":
            p = t.groupby(["mode", "case"])[stat].quantile(0.95).unstack()[cases]
            print("p95")
            print(p.round(4))
            print(
                "span / inverse", (z.loc["span"] / z.loc["inverse"]).round(3).to_dict()
            )
            print("fastest", z.idxmin().to_dict())
            print("span / best", (z.loc["span"] / z.min()).round(3).to_dict())


print(work)
print("Fraction answered with high byte only", work.high_only / work.queries)
print("Trimmed / inverse reads", work.span_reads / work.inverse_reads)
for path in sys.argv[1:] or [
    root / x
    for x in ("timing.csv", "repeat.csv", "verify1/sensors.csv", "verify2/sensors.csv")
]:
    check(path)
