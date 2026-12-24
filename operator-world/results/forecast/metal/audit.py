"""Verify exact observer parity and summarize paired, unfiltered Metal traces."""

from pathlib import Path
from statistics import median, quantiles
import argparse
import csv
import math
from collections import defaultdict

root = Path(__file__).resolve().parent
p = argparse.ArgumentParser(description=__doc__)
p.add_argument("trials", type=Path)
p.add_argument("predictions", type=Path)
p.add_argument(
    "sightlines",
    type=Path,
    nargs="?",
    default=root / "../../branches/sightlines.csv",
    help="Matching model's independently evaluated CPU scores (default is net-43)",
)
p.add_argument("--group", choices=["B", "D"], default="B")
args = p.parse_args()


def rows(path):
    with path.open() as f:
        yield from csv.DictReader(f)


def key(r):
    return int(r["sid"]), int(r["delay"])


def p95(x):
    return quantiles(x, n=100, method="inclusive")[94]


first = 130 if args.group == "D" else 110
ids = [*range(first, first + 10), *range(first + 100, first + 110)]
prior = {}
for row in rows(args.sightlines):
    if "bits" in row and (row["bits"] != "16" or row["model"] != "net-43"):
        continue
    assert key(row) not in prior
    prior[key(row)] = float(row["opacity_pred"])
assert set(prior) == {(s, d) for s in ids for d in range(17)}
for row in rows(args.predictions):
    assert prior.pop(key(row)) == float(row["cpu"]) == float(row["gpu"])
assert not prior
timings = defaultdict(list)
seen = set()
ordered = defaultdict(list)
for row in rows(args.trials):
    s, trial, m = int(row["sid"]), int(row["trial"]), row["method"]
    assert (s, trial, m) not in seen
    seen.add((s, trial, m))
    ordered[s, trial].append(m)
    assert int(row["cpu_diffs"]) == int(row["max_abs_error"]) == 0
    for k in ["wall_ms", "restore_ms", "encode_ms", "gpu_ms", "score_ms"]:
        x = float(row[k])
        assert x >= 0 and math.isfinite(x)
        assert x > 0 or k.endswith("score_ms")
        timings[s, m, k].append(x)

control = "packed-slice"
modes = [control, "direct", "tiled", "pipeline", "tiled-unroll"]
actual = {m for _, _, m in seen}
assert actual == set(modes) or (
    len(actual) == 2 and control in actual and actual <= set(modes)
)
modes = [m for m in modes if m in actual]
n = max(t for _, t, _ in seen)
assert n % len(modes) == 0
assert seen == {(s, t, m) for s in ids for t in range(1, n + 1) for m in modes}
for (s, t), order in ordered.items():
    assert order == [modes[(k + t + s) % len(modes)] for k in range(len(modes))]
print(
    f"{len(seen)} timed calls, {n} per scene per method. All 119,340 samples and 340 scores matched."
)
print(
    "Pooled wall p50, p95, max, GPU p50, restore p50 in ms. Median scene time ratio vs packed-slice, scenes faster, fraction under 1 ms."
)
for label, group in [("single", ids[:10]), ("four", ids[10:]), ("all", ids)]:
    print(label)
    for m in modes:

        def values(k):
            return [x for s in group for x in timings[s, m, k]]

        wall = values("wall_ms")
        ratios = [
            median(timings[s, control, "wall_ms"]) / median(timings[s, m, "wall_ms"])
            for s in group
        ]
        print(
            f"{m:14} {median(wall):.4f} {p95(wall):.4f} {max(wall):.4f} "
            f"{median(values('gpu_ms')):.4f} {median(values('restore_ms')):.4f} "
            f"{median(ratios):.3f} {sum(x > 1 for x in ratios)}/{len(group)} "
            f"{sum(x < 1 for x in wall) / len(wall):.2%}"
        )
