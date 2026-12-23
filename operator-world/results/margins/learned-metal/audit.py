"""Validate complete coverage and parity before reporting Metal timings."""

import csv
from collections import defaultdict
from pathlib import Path
from statistics import median, quantiles
from sys import argv

HERE = Path(__file__).resolve().parent
OUT = Path(argv[1]) if len(argv) > 1 else HERE
SCENES = [*range(110, 120), *range(210, 220)]
METHODS = [
    "dense", "sparse", "slice", "cone", "recheck", "packed",
    "packed-slice", "packed-cone", "packed-recheck",
]
TRIALS = 18


def rows(path):
    with path.open() as f:
        yield from csv.DictReader(f)


def key(row):
    return int(row["sid"]), int(row["delay"])


def p95(xs):
    return quantiles(xs, n=100, method="inclusive")[94]


prior = {
    key(r): float(r["opacity_pred"])
    for r in rows(HERE / "../../branches/sightlines.csv")
    if r["model"] == "net-43" and r["bits"] == "16"
}
assert set(prior) == {(s, d) for s in SCENES for d in range(17)}
for row in rows(OUT / "predictions.csv"):
    assert float(row["cpu"]) == float(row["gpu"]) == prior.pop(key(row)), row
assert not prior

metrics = defaultdict(list)
seen = set()
for row in rows(OUT / "trials.csv"):
    sid, method, trial = int(row["sid"]), row["method"], int(row["trial"])
    assert (sid, method, trial) not in seen
    seen.add((sid, method, trial))
    assert int(row["cpu_diffs"]) == int(row["max_abs_error"]) == 0
    for k in ["wall_ms", "restore_ms", "gpu_ms", "encode_ms", "score_ms"]:
        x = float(row[k])
        assert 0 < x < 1000
        metrics[sid, method, k].append(x)
assert seen == {(s, m, t) for s in SCENES for m in METHODS for t in range(1, TRIALS+1)}
print(f"All {len(seen)} timed queries matched the same 340 archived predictions.")
print("All", 20*17*351, "distinct queried sample positions matched the CPU model.")
print("Column order: pooled wall p50/p95, GPU p50/p95, wall scene median, paired ratio vs packed, wins vs packed")
for group, ids in [("single", SCENES[:10]), ("multi", SCENES[10:]), ("all", SCENES)]:
    print(group)
    for m in METHODS:
        wall = [x for s in ids for x in metrics[s, m, "wall_ms"]]
        gpu = [x for s in ids for x in metrics[s, m, "gpu_ms"]]
        scenes = [median(metrics[s, m, "wall_ms"]) for s in ids]
        ratios = [median(metrics[s,"packed","wall_ms"])/x for s, x in zip(ids, scenes)]
        print(f"{m:16} {median(wall):.4f} {p95(wall):.4f} {median(gpu):.4f} {p95(gpu):.4f} "
              f"{median(scenes):.4f} {median(ratios):.3f} {sum(x>1 for x in ratios)}/{len(ids)}")

    for base, mode in [("sparse", "slice"), ("packed", "packed-slice")]:
        ratios = [median(metrics[s, base, "wall_ms"]) / median(metrics[s, mode, "wall_ms"]) for s in ids]
        print(f"{base} / {mode} median scene ratio {median(ratios):.3f}, wins {sum(x>1 for x in ratios)}/{len(ids)}")
