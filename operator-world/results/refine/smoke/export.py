"""Export six response kernels and the independently trained cheap baseline."""

import sys
import numpy as np
from pathlib import Path
from tune import train
from pick import recipe
from learn import features

out = Path(sys.argv[1])
v = np.load(out / "data.npz")
x, p, y = features(v)
with (out / "readout.bin").open("wb") as f:
    control = np.load("../control/weights.npz")
    for name in ["mu", "scale", "w", "anchors", "alpha"]:
        control[name].astype("<f8").tofile(f)
    for run in recipe():
        _, (sc, base, w, rows, avg, coeff) = train(run, x, p, y)
        assert np.isfinite(coeff).all()
        for values in [np.array([sc, base, len(rows)]), w, rows, avg, coeff]:
            values.astype("<f8").tofile(f)
