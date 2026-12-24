from learn import solve, features, metrics, TEST
from pathlib import Path
import sys
import numpy as np
import csv

inputs = [
    [
        1,
        2,
        3,
        4,
        5,
        6,
        7,
        9,
        10,
        13,
        14,
        15,
        44,
        45,
        46,
        48,
        49,
        50,
        51,
        52,
        53,
        54,
        55,
        60,
        61,
        62,
        63,
    ],
    [
        1,
        2,
        3,
        4,
        5,
        6,
        9,
        13,
        14,
        15,
        44,
        45,
        46,
        48,
        49,
        50,
        51,
        52,
        53,
        54,
        55,
        56,
        57,
        58,
        59,
        60,
        61,
        62,
        63,
    ],
    [
        1,
        2,
        3,
        4,
        5,
        6,
        7,
        9,
        10,
        13,
        14,
        15,
        16,
        30,
        31,
        32,
        33,
        34,
        35,
        42,
        43,
        44,
        45,
        46,
        48,
        49,
        50,
        51,
        52,
        53,
        54,
        55,
    ],
    [1, 2, 3, 4, 5, 6, 9, 13, 14, 15, 45, 46, 48, 49, 50, 51, 63],
    [1, 2, 3, 4, 5, 6, 9, 13, 14, 15, 45, 46, 48, 49, 50, 51, 56, 57, 58, 59, 63],
    [
        1,
        2,
        3,
        4,
        5,
        6,
        9,
        13,
        14,
        15,
        45,
        46,
        48,
        49,
        50,
        51,
        52,
        53,
        54,
        55,
        56,
        57,
        58,
        59,
        63,
        33,
        34,
        41,
        42,
    ],
]
extra = [64, 67, 70, 73, 76, 80, 81, 82, 83]


def train(run, x, p, y, nfull=60):
    idx, base, scale, reg, w = run
    f = inputs[idx] + (extra if base else [])
    return solve(x, y, p, f, base, scale, reg, w or 3.0, nfull=nfull, extra=w > 0)


def sweep(folder):
    x, p, y = features(np.load(folder / "data.npz"))
    with (folder / "grid.csv").open("w") as f:
        log = csv.writer(f, lineterminator="\n")
        log.writerow(
            [
                "features",
                "base",
                "scale",
                "penalty",
                "width",
                "correct",
                "mae",
                "regret",
                "worst",
            ]
        )
        for idx in range(len(inputs)):
            for base in [0.0, 0.15, 0.4]:
                for sc in [1, 45]:
                    for reg in [0.06, 0.35]:
                        for w in [0, 3.5]:
                            run = idx, base, sc, reg, w
                            pred, _ = train(run, x, p, y)
                            assert np.isfinite(pred).all()
                            log.writerow([*run, *metrics(pred[TEST], y[TEST])])


if __name__ == "__main__":
    sweep(Path(sys.argv[1]))
