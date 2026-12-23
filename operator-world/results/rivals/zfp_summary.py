"""Audit the paired byte counts and summarize six rotated CPU trials per case."""
from collections import defaultdict
import csv
import sys
from pathlib import Path
from statistics import median

ROOT = Path(__file__).resolve().parent
TRACES = Path(sys.argv[1]) if len(sys.argv) == 2 else ROOT
MODES = {
    "Prism": "prism",
    "ZfpZero": "zfp_zero",
    "Zstd1": "zstd1_interleaved",
    "Split1": "zstd1_split",
    "Delta1": "zstd1_delta",
    "Delta9": "zstd9_delta",
}


def rows(name, base=TRACES):
    with open(base / name, newline="") as f:
        return list(csv.DictReader(f))


def key(row):
    return row["scene"], row["seed"]


def summarize():
    original, transfer = rows("zfp.csv"), rows("zfp_transfer.csv")
    cases = {key(r): r for r in original + transfer}
    assert len(cases) == 54
    for source in ("generic-codecs.csv", "mantaflow-codecs.csv"):
        for old in rows("../spatial-precision/" + source, ROOT):
            r = cases[key(old)]
            for field in ("bricks", "native", "prism", "zstd1_best"):
                new = "zstd1_old_best" if field == "zstd1_best" else field
                assert old[field] == r[new], (key(old), field)
    traces = defaultdict(dict)
    for row in rows("zfp_timing.csv"):
        k, mode = key(row), row["mode"]
        assert row["atlas_bytes"] == cases[k][MODES[mode]], (k, mode)
        assert row["bricks"] == cases[k]["bricks"]
        for op in ("encode_us", "decode_us"):
            trials = traces[k, mode, op]
            i = int(row["round"])
            assert i not in trials
            trials[i] = float(row[op]) / int(row["bricks"])
    assert all(set(t) == set(range(1, 7)) for t in traces.values())
    assert len(traces) == len(cases) * len(MODES) * 2
    print("all", len(cases), "bricks", sum(int(r["bricks"]) for r in cases.values()),
          "positions", sum(int(r["unique_positions"]) for r in cases.values()))
    for mode in MODES:
        if mode == "Prism":
            continue
        wins = sum(median(traces[k, "Prism", "decode_us"].values()) <
                   median(traces[k, mode, "decode_us"].values()) for k in cases)
        print("Prism faster decode vs", mode, wins, "of", len(cases))
    for group, records in (
        ("synthetic", [r for r in original if r["scene"] != "mantaflow"]),
        ("Mantaflow", [r for r in original if r["scene"] == "mantaflow"]),
        ("transfer", transfer),
    ):
        print(group, len(records), "positions", sum(int(r["unique_positions"]) for r in records))
        assert all(int(r["mismatches"]) == 0 for r in records)
        for name in ("zfp_promoted", "zfp_best", "zstd1_old_best", "zstd1_best",
                     "zstd1_on_prism", "zstd1_hybrid", "zstd9_best", "whole9_best"):
            print(name, "bytes/Prism", round(median(int(r[name])/int(r["prism"]) for r in records), 4))
        for name in ("zstd1_split", "zstd1_delta", "zstd1_best"):
            rel = [int(r[name]) / int(r["zstd1_old_best"]) for r in records]
            print(name, "bytes/old", round(median(rel), 4), "smaller", sum(x < 1 for x in rel))
        print("mode | bytes/Prism | encode us/brick | decode us/brick | paired encode/Prism | paired decode/Prism")
        for mode, field in MODES.items():
            values = [median(int(r[field]) / int(r["prism"]) for r in records)]
            paired = []
            for op in ("encode_us", "decode_us"):
                by_case = [median(traces[key(r), mode, op].values()) for r in records]
                values.append(median(by_case))
                paired.append(median(v / median(traces[key(r), "Prism", op].values())
                                     for r, v in zip(records, by_case)))
            print(mode, *(f"{x:.4f}" for x in values + paired))


if __name__ == "__main__":
    summarize()
