"""Audit direct-mode paired timings, raw samples and optional evaluator parity."""
from collections import defaultdict
from pathlib import Path
from statistics import median, quantiles
import argparse
import csv
import math
import struct

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("trials", type=Path)
parser.add_argument("predictions", type=Path)
parser.add_argument("samples", type=Path)
parser.add_argument("--reference", type=Path, help="Matching full-volume sightlines.csv")
parser.add_argument("--group", choices=["B", "D"], default="B")
args = parser.parse_args()


def read(path):
    with path.open() as f:
        yield from csv.DictReader(f)


def predictions(path):
    values = {}
    for row in read(path):
        key = int(row["sid"]), int(row["delay"])
        assert key not in values
        values[key] = float(row["opacity_pred"])
    return values


first = 130 if args.group == "D" else 110
ids = [*range(first, first + 10), *range(first + 100, first + 110)]
pred = predictions(args.predictions)
assert set(pred) == {(s, d) for s in ids for d in range(17)}
if args.reference:
    assert predictions(args.reference) == pred
    print("All 340 predicted opacities equal the independent evaluator.")
raw = args.samples.read_bytes()
assert len(raw) == 2 * 20 * 17 * 27 * 13
rays = struct.iter_unpack("<13H", raw)
for sid in ids:
    for delay in range(17):
        total = 0.
        for k in range(27):
            total += 1. - math.exp(-.35 * sum(next(rays)) / 65535.)
        assert total / 27. == pred[sid, delay], (sid, delay)

runs = defaultdict(list)
seen = set()
for row in read(args.trials):
    s, trial, pos = (int(row[k]) for k in ("sid", "trial", "position"))
    m = row["method"]
    assert pos in (0, 1) and m == ("view", "all")[(s + trial - 1 + pos) % 2]
    assert (s, trial, m) not in seen
    seen.add((s, trial, m))
    assert int(row["mismatches"]) == 0
    wall = float(row["wall_ms"])
    parts = [float(row[k]) for k in ("restore_ms", "predict_ms", "score_ms")]
    assert all(math.isfinite(x) and x > 0 for x in [wall, *parts])
    assert math.isclose(sum(parts), wall, rel_tol=2e-5)
    runs[s, m].append(wall)

n = max(t for _, t, _ in seen)
assert n > 0 and n % 2 == 0
assert seen == {(s, t, m) for s in ids for t in range(1, n + 1) for m in ("view", "all")}
print(f"{n} paired trials per scene. All 119,340 raw samples agreed across paths.")
print("Pooled wall p50, p95, max in ms, fraction under 1 ms. No trials removed.")
for name, group in [("single", ids[:10]), ("four", ids[10:]), ("pooled", ids)]:
    for method in ("view", "all"):
        times = [x for s in group for x in runs[s, method]]
        p95 = quantiles(times, n=100, method="inclusive")[94]
        print(f"{name:7} {method:5} {median(times):.5f} {p95:.5f} {max(times):.5f}"
              f" {sum(x < 1 for x in times) / len(times):.2%}")
    ratios = [median(runs[s, "all"]) / median(runs[s, "view"]) for s in group]
    print(f"Median ratio of per-scene medians {median(ratios):.2f}x")
