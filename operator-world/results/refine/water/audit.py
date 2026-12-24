"""Replay decisions, intervals, fallbacks and latency summaries with Python integers."""

from collections import Counter, defaultdict
from statistics import quantiles, median
from pathlib import Path
from csv import DictReader
import sys

folder = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(".")
ids = list(range(5000, 6024))
methods = ["fixed", "ridge", "shave", "hybrid"]
times = defaultdict(list)
stages = defaultdict(Counter)
seen = set()
hits = Counter()
uniques = Counter()
picks = Counter()
low = Counter()
needed = Counter()
outside = 0
ties = 0
changed = 0
for r in DictReader((folder / "trials.csv").open()):
    sid, rep, pos, ns = (int(r[k]) for k in ("sid", "rep", "position", "ns"))
    m = r["method"]
    assert ns > 0 and sid in ids and 0 <= rep < 4 and 0 <= pos < 4
    assert m == methods[(sid + rep + pos) % 4]
    assert (sid, rep, pos) not in seen
    seen.add((sid, rep, pos))
    times[m].append(ns)
assert len(seen) == len(ids) * 16
rows = list(DictReader((folder / "decisions.csv").open()))
assert list(map(lambda r: int(r["sid"]), rows)) == ids


def check(r):
    global outside, ties, changed
    truth = [r[f"height{d}"] for d in range(17)]
    target = r["target_q"]

    def best(b):
        return min(range(17), key=lambda d: (abs(truth[d] - truth[0] + b - target), -d))

    who = best(truth[0])
    assert who == r["oracle"]
    picks[who] += 1
    ties += sum(abs(x - target) == abs(truth[who] - target) for x in truth) > 1
    uniques[len(set(truth))] += 1
    outside += not min(truth) <= target <= max(truth)
    times["dense"].append(r["dense_ns"])
    for m in methods:
        win, stage, count, lows, left, right = (
            r[m + "_" + k] for k in ("pick", "stage", "count", "lows", "lo", "hi")
        )
        if m == "ridge":
            assert left == right and best(left) == win
        else:
            assert 0 <= lows <= count <= 1026 and 0 <= stage <= 3
            assert left <= truth[0] <= right and win == who
            assert best(left) == best(right) == win
            if stage == 0:
                assert lows == 0
            if stage == 3:
                assert lows == count and left == right == truth[0]
            if m == "hybrid" and stage == 0:
                assert win == r["ridge_pick"]
            low[m] += lows
            needed[m] += count
        hits[m] += win == who
        stages[m][stage] += 1
    changed += r["ridge_pick"] != r["hybrid_pick"]


for r in rows:
    check({k: int(v) for k, v in r.items()})
print(
    "Scenes",
    len(rows),
    "dense action heights",
    len(rows) * 17,
    "outside range",
    outside,
    "exact ties",
    ties,
)
print(
    "Unique height counts",
    dict(uniques),
    "preferred action histogram",
    sorted(picks.items()),
)
print("Regression choices corrected", changed)
for m in methods:
    print(m, "exact decisions", hits[m], "stages", sorted(stages[m].items()))
    if needed[m]:
        print(
            f"  Low nibbles read on {low[m]} of {needed[m]} nonzero adjoint terms, logical bits {(2 * needed[m] + low[m]) / (3 * needed[m]):.3%}"
        )
print("One complete query in ms. Count, p50, p95, maximum, below one ms")
for m in methods + ["dense"]:
    t = times[m]
    print(
        f"{m:7} {len(t):4} {median(t) / 1e6:.6f} {quantiles(t, n=100, method='inclusive')[94] / 1e6:.6f} {max(t) / 1e6:.6f} {sum(v < 1e6 for v in t)}"
    )
