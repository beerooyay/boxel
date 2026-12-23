"""Audit the recorded point traces and report paired storage and timing summaries."""

from collections import defaultdict
import csv
from pathlib import Path
from statistics import median

ROOT = Path(__file__).resolve().parent
rounds = defaultdict(list)
with (ROOT / 'nano_rounds.csv').open() as file:
    for row in csv.DictReader(file):
        rounds[row['snapshot'], row['trace']].append(row)

# If a second run is present, a deterministic replay must agree on the
# topology, compressed size, query distribution and checksums. Timings vary.
replay = ROOT / 'nano_replay.csv'
if replay.exists():
    with replay.open() as file:
        second = {(row['snapshot'], row['trace']): row for row in csv.DictReader(file)}
groups = defaultdict(list)
with (ROOT / 'nano_queries.csv').open() as file:
    for row in csv.DictReader(file):
        name, trace = row['snapshot'], row['trace']
        if replay.exists():
            repeat = second.pop((name, trace))
            assert all(repeat[c] == v for c, v in row.items() if not c.endswith('_ns'))
        runs = rounds.pop((name, trace))
        assert len(runs) == int(row['repetitions']) == 12
        assert int(row['nano_B']) == int(row['nano_grid_B']) + int(row['nano_sidecar_B'])
        assert int(row['nano_sidecar_B']) == 8 * (int(row['active_voxels']) + 1)
        for col in row:
            if col.endswith('_ns'):
                # Round and raw timings were independently rounded to picoseconds.
                assert abs(median(float(r[col]) for r in runs) - float(row[col])) < .0011
        for r in runs:
            assert 0 <= int(r['zstd64_misses']) <= int(r['zstd1_misses']) <= int(r['resident_queries']) <= int(row['queries'])
        row['miss_fraction'] = sum(int(r['zstd64_misses']) for r in runs) / max(1, sum(int(r['resident_queries']) for r in runs))
        group = name if name.startswith('tiled-') else 'mantaflow' if name.startswith('mantaflow') else 'synthetic'
        groups[group, trace].append(row)

assert not rounds
assert not replay.exists() or not second
for group, count in [('synthetic', 25), ('mantaflow', 4), ('tiled-synthetic', 1), ('tiled-mantaflow', 1)]:
    print(group)
    for trace in ('uniform', 'active', 'rows'):
        entries = groups[group, trace]
        assert len(entries) == count
        def med(column, baseline=None):
            return median(float(e[column]) / (float(e[baseline]) if baseline else 1) for e in entries)
        if trace == 'uniform':
            print('  median bytes', {c: med(c) for c in entries[0] if c.endswith('_B')})
            print('  median paired size ratio vs Prism', {c: round(med(c, 'prism_B'), 3)
                  for c in ['native_B', 'nano_B', 'nano_sidecar_B', 'flat_mask_B', 'zstd_B']})
        print(' ', trace, 'ns', {c: round(med(c), 3) for c in entries[0] if c.endswith('_ns')},
              'Zstd64 miss fraction', round(med('miss_fraction'), 3))
