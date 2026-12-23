"""Measure the part of the simulator's response impossible for this model."""

import argparse
from pathlib import Path
import numpy as np
from scipy.ndimage import distance_transform_cdt
from evaluate import HERE, reference, predict, patch, save


def test(root, preds):
    rows = []
    for sid in [*range(100, 110), *range(200, 210)]:
        keep = reference(root, sid, "keep")
        bg, _ = patch(keep[0], sid >= 200)
        # Changing the controller can first change sites one grid cell away.
        dist = distance_transform_cdt(keep[0] == bg, metric="chessboard")
        fork = predict(preds, sid, "net-43-16", "keep")
        for delay in range(16):
            arm = "cut" if delay == 0 else f"wait{delay}"
            truth = reference(root, sid, arm)[-1]
            effect = abs(truth - keep[-1])
            forecast = predict(preds, sid, "net-43-16", arm)[-1]
            outside = dist > 16 - delay
            assert (forecast[outside] == fork[-1][outside]).all()
            rows.append(
                dict(
                    sid=sid,
                    horizon=16 - delay,
                    changed_outside=int(np.count_nonzero(effect[outside])),
                    outside_l1=effect[outside].sum(dtype="d"),
                    total_l1=effect.sum(dtype="d"),
                    max_outside=effect[outside].max(initial=0),
                )
            )
    save(HERE / "unreachable.csv", rows)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("root", type=Path)
    p.add_argument("preds", type=Path)
    args = p.parse_args()
    test(args.root, args.preds)
