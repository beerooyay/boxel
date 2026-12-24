import sys
import numpy as np
from pathlib import Path
from learn import features, sets, TEST, optimize, apply, metrics

out = Path(sys.argv[1])
x, p, y = features(np.load(out / "data.npz"))
extra = [64, 67, 70, 73, 76, 80, 81, 82, 83]
for n, (idx, scale, base, reg) in enumerate(
    [
        (2, 45, 0.0, 1.0),
        (0, 1, 0.0, 0.3),
        (3, 45, 0.0, 0.4),
        (3, 45, 0.2, 0.5),
        (2, 45, 0.5, 0.5),
        (5, 1, 0.1, 1.0),
        (2, 1, 0.0, 0.5),
        (0, 45, 0.0, 0.2),
        (2, 45, 0.0, 0.1),
        (3, 1, 0.05, 0.15),
    ]
):
    model = optimize(
        x, y, p, sets[idx] + (extra if base else []), scale=scale, base=base, reg=reg
    )
    pred = apply(x, p, model)
    print(n, *metrics(pred[TEST], y[TEST]), flush=True)
    np.savez(out / f"gp{n}.npz", *model)
