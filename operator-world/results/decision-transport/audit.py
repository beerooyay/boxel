"""Summarize the retained traces using nearest-rank percentiles."""
import collections
import csv
import math
from pathlib import Path

ROOT = Path(__file__).parent


def groups(name, keys):
    out = collections.defaultdict(list)
    with (ROOT / name).open() as stream:
        for row in csv.DictReader(stream):
            out[tuple(row[key] for key in keys)].append(row)
    return out


def pct(rows, key, fraction):
    return sorted(float(row[key]) for row in rows)[math.ceil(fraction * len(rows)) - 1]


for key, rows in groups("timings.csv", ["class", "goal"]).items():
    assert len(rows) == 1024 and len({row["seed"] for row in rows}) == 1024
    zeros = sum(int(row["updates"]) == 0 for row in rows)
    mean = sum(int(row["updates"]) for row in rows) / len(rows)
    print(*key, f"zero={zeros}", f"winners={len({row['choice'] for row in rows})}",
          f"mean_updates={mean:.0f}", f"p95_exact_us={pct(rows,'exact_us',.95):.3f}",
          f"p95_certified_us={pct(rows,'certified_us',.95):.3f}")

for key, rows in groups("linear-wave.csv", ["goal"]).items():
    assert len(rows) == 1024
    parity = sum(row["exact_choice"] == row["adjoint_choice"] for row in rows)
    print(*key, f"adjoint={parity}/{len(rows)}", f"p95_exact_us={pct(rows,'exact_us',.95):.3f}",
          f"p95_adjoint_us={pct(rows,'adjoint_us',.95):.3f}",
          f"max_f64_error={pct(rows,'max_f64_error',1):.3g}",
          f"max_f32_error={pct(rows,'max_f32_error',1):.3g}")

rows = groups("lanes.csv", [])[()]
assert len(rows) == 1024
for name in ("shared_us", "lanes_us"):
    print(name, f"median_us={pct(rows,name,.5):.3f}", f"p95_us={pct(rows,name,.95):.3f}")
