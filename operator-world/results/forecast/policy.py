"""Which decisions really need the low bits? Diagnostic on native samples.

The reader gets only the most significant bits of every final sample first.
No answer is accepted because it is merely close to a reference.
"""

import argparse
import math
from pathlib import Path
import pandas as pd
import numpy as np


def opacity(rays):
    v = 0.0
    for s in rays:
        v += 1.0 - math.exp(-0.35 * int(s) / 65535.0)
    return v / 27.0


def choose(loss):
    return 16 - int(np.argmin(loss[::-1]))


def query(high, missing, low_for, target):
    # The exact native score is monotone in each integer chord sum. The
    # common reference for delay 16 is always compared to itself.
    floors = high.astype("u4").sum(2)
    lo = np.array([opacity(row) for row in floors])
    hi = np.array([opacity(row + 13 * ((1 << missing) - 1)) for row in floors])
    left = (lo[16] - hi) - target
    right = (hi[16] - lo) - target
    left[16] = right[16] = -target
    best_possible = np.maximum(0, np.maximum(left, -right))
    worst_possible = np.maximum(abs(left), abs(right))
    contenders = np.flatnonzero(best_possible <= worst_possible.min())
    if len(contenders) == 1:
        return int(contenders[0]), 0
    # Read the common reference once, then just the unresolved competitors.
    read = np.union1d(contenders, [16])
    vals = np.array([opacity(floors[j] + low_for(j).astype("u4").sum(1)) for j in read])
    penalty = np.full(17, np.inf)
    penalty[read] = abs((vals[-1] - vals) - target)
    return choose(penalty), len(read)


def main(a):
    # Check the exact sampled math library over this finite input domain.
    prev = -1.0
    for i in range(13 * 65535 + 1):
        y = 1.0 - math.exp(-0.35 * i / 65535.0)
        assert prev <= y
        prev = y
    raw = np.fromfile(a.samples, "<u2").reshape(20, 17, 27, 13)
    frame = pd.read_csv(a.predictions, float_precision="round_trip").sort_values(
        ["sid", "delay"]
    )
    assert len(frame) == 340
    records = []
    for (sid, table), samples in zip(frame.groupby("sid"), raw, strict=True):
        scores = np.array([opacity(path.sum(1)) for path in samples])
        assert np.array_equal(scores, table.opacity_pred.to_numpy())
        for target in [0.05, 0.1, 0.2, 0.3]:
            truth = choose(abs(scores[16] - scores - target))
            for bits in (4, 8, 10, 12, 14, 16):
                lost = 16 - bits
                hi = (samples >> lost) << lost

                def low_for(j):
                    return samples[j] & ((1 << lost) - 1)

                pick, n = query(hi, lost, low_for, target)
                assert pick == truth
                records.append(
                    dict(
                        sid=sid,
                        target=target,
                        bits=bits,
                        delay=pick,
                        refine=n,
                        bit_fraction=(bits * 17 + lost * n) / (16 * 17),
                    )
                )
    df = pd.DataFrame(records)
    df.to_csv(a.output, index=False)
    print(
        df.groupby("bits").agg(
            exact=("delay", "size"),
            early=("refine", lambda x: (x == 0).sum()),
            mean_refined=("refine", "mean"),
            mean_bit_fraction=("bit_fraction", "mean"),
        )
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("samples", type=Path)
    p.add_argument("predictions", type=Path)
    p.add_argument("output", type=Path)
    main(p.parse_args())
