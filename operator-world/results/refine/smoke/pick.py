from tune import train
from learn import features, metrics, TEST
import numpy as np
import sys
from pathlib import Path


# Calibrate a residual on forecast rays separately from simple history summaries.
def recipe():
    return [
        (5, 0.0, 1, 0.35, 0.0),
        (2, 0.0, 45, 0.35, 0.0),
        (4, 0.0, 1, 0.06, 3.5),
        (1, 0.4, 45, 0.06, 3.5),
        (4, 0.4, 45, 0.06, 3.5),
        (3, 0.25, 1, 0.25, 3.5),
    ]


def compare(folder):
    x, p, y = features(np.load(folder / "data.npz"))
    z = np.array([train(c, x, p, y)[0][TEST] for c in recipe()])
    a = z[0]
    b = (a + z[1] + z[2]) / 3
    c = z[3:].mean(axis=0)

    def log(label, v):
        print(label, *metrics(v, y[TEST]))

    log("stage1", a)
    log("stage2", b)
    log("plus field", c)
    for w in [0.2, 0.35, 0.5, 0.65, 0.8]:
        for cap in [0.003, 0.005, 0.01, 0.02]:
            log((w, cap), b + np.clip((c - b) * w, -cap, cap))
    print(
        "spread",
        np.round(
            np.quantile(abs((c - b) * 0.5), [0.25, 0.5, 0.75, 0.9, 0.95], axis=0), 4
        ),
    )
    print("control")
    s = np.genfromtxt("../control/development.csv", delimiter=",", skip_header=1)
    s = s[np.lexsort((s[:, 1], s[:, 0]))][:, 2].reshape(-1, 17)
    log("control", s)
    for w in [0.15, 0.25, 0.4, 0.5, 0.75]:
        log(w, 0.5 * (s + b) * (1 - w) + w * c)


if __name__ == "__main__":
    compare(Path(sys.argv[1]))
