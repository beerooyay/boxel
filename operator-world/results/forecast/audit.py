"""Recompute pooled timing and decision summaries from the checked-in records."""

import json
from hashlib import sha256
from pathlib import Path

import pandas as pd

base = Path(__file__).resolve().parent
locked = base / "selected"
chosen = json.loads((locked / "selection.json").read_text())
seal = json.loads((base / "heldout/lock.json").read_text())
assert (
    chosen["sha256"]
    == seal["candidate"]
    == sha256((locked / "model.f32").read_bytes()).hexdigest()
)
assert chosen["native_sha256"] == seal["native_sha256"]
for group, first in [("B", 110), ("D", 130)]:
    inputs = [locked / f"{group}{i}" for i in (1, 2)]
    assert (inputs[0] / "samples.u16").read_bytes() == (
        inputs[1] / "samples.u16"
    ).read_bytes()
    scenes = [*range(first, first + 10), *range(first + 100, first + 110)]
    index = pd.MultiIndex.from_product(
        [scenes, range(1, 21), ["all", "view"]], names=["sid", "trial", "method"]
    )
    runs = [pd.read_csv(folder / "trials.csv") for folder in inputs]
    for t in runs:
        assert t.set_index(index.names).sort_index().index.equals(index)
        assert (t.mismatches == 0).all() and (t.wall_ms > 0).all()
    print(group, "combined trials, wall ms")
    for name, t in pd.concat(runs).groupby("method"):
        w = t.wall_ms
        print(
            name,
            len(t),
            "p50 %.6f p95 %.6f max %.6f under 1 ms %d"
            % (w.median(), w.quantile(0.95), w.max(), (w < 1).sum()),
        )
        print(
            "median component times",
            t[["restore_ms", "predict_ms", "score_ms"]].median().round(6).to_dict(),
        )
    decisions = pd.read_csv(inputs[0] / "decisions.csv")
    actions = decisions.pivot(index=["sid", "target"], columns="method", values="delay")
    assert actions.shape == (80, 5) and actions.notna().all().all()
    print(
        "Counts matching best simulated delay",
        actions.eq(actions.oracle, axis=0).sum().to_dict(),
    )
    print("Mean misses", decisions.groupby("method").miss.mean().round(7).to_dict())
    policy = pd.read_csv(inputs[0] / "policy.csv")
    picks = policy.pivot(index=["sid", "target"], columns="bits", values="delay")
    assert picks.shape == (80, 6) and picks.eq(actions.raw, axis=0).all().all()
print("Selected weights and executable digests agree with the holdout lock.")
