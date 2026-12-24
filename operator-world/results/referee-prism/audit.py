"""Summarize endpoint and equal-information controls."""
import collections
import csv
import math
from pathlib import Path

groups = collections.defaultdict(list)
with Path(__file__).with_name("ablation.csv").open() as stream:
    for row in csv.DictReader(stream):
        assert None not in row
        groups[row["class"], row["goal"], row["domain"]].append(row)
assert sum(map(len, groups.values())) == 6144
for key, rows in groups.items():
    counts = [
        sum(r[column] == "1" for r in rows)
        for column in ("prefix7_left", "exact_roots_left", "caps_only_left", "midpoint_correct")
    ]
    print(*key, f"n={len(rows)}", f"solo={counts[:3]}", f"midpoint_correct={counts[-1]}")
    if key[1] == "attainable":
        for mode in ("prefix", "fullword", "progressive", "exact"):
            ts = sorted(float(r[f"attainable_{mode}_us"]) for r in rows)
            print(f"  {mode}: p50={ts[math.ceil(.5 * len(ts))-1]:.3f} "
                  f"p95={ts[math.ceil(.95 * len(ts))-1]:.3f} max={ts[-1]:.3f} us")
