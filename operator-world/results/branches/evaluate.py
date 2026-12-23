"""Evaluate native open-loop predictions against withheld Blender trajectories."""

import hashlib
import json
from pathlib import Path
import argparse
import csv
import numpy as np

HERE = Path(__file__).resolve().parent


def load(path):
    return np.fromfile(path, "<u2").reshape(-1, 32, 32, 32).astype("f") / 65535


def save(path, rows):
    with path.open("w") as f:
        w = csv.DictWriter(f, list(rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def reference(root, sid, arm):
    return load(root / f"{sid}-{arm}" / "density.u16")


def predict(root, sid, model, arm):
    def path(tag):
        return root / f"{sid}-{model}-{tag}.u16"

    if arm.startswith("wait"):
        d = int(arm[4:])
        return np.concatenate([load(path("keep"))[:d], load(path(arm))])
    return load(path(arm))


def patch(seed, multi):
    # Estimate emitter position from its pre-intervention template alone.
    bg = seed.copy()
    if multi:
        bg[:, :16, :16] = 0
    else:
        bg[:] = 0
    src = seed - bg
    ctr = np.rint([np.average(g, weights=src) for g in np.indices(src.shape)]).astype(
        int
    )
    z, y, x = ctr
    assert 4 <= x <= 27 and 6 <= y <= 25 and z + 5 < 32

    def opacity(a):
        v = a[z + 3 : z + 6, y - 6 : y + 7, x - 4 : x + 5]
        assert v.shape == (3, 13, 9)
        return (1.0 - np.exp(-0.35 * v.sum(axis=1))).mean().item()

    return bg, opacity


def extrapolate(history, bg, delay):
    x, lag = history[15], history[14]
    frames = []
    for t in range(16):
        u = history[0] if t < delay else bg
        x, lag = np.maximum(u, (x + 0.65 * (x - lag)).clip(0, 1)), x
        frames.append(x)
    return np.stack(frames)


def rel(y, x):
    return abs(y - x).sum(dtype="d") / abs(x).sum(dtype="d")


def measure(root, preds):
    rows = []
    for sid in [*range(100, 110), *range(200, 210)]:
        keep = reference(root, sid, "keep")
        bg, opacity = patch(keep[0], sid >= 200)
        history = keep[:16]
        for delay in range(16, -1, -1):
            arm = "keep" if delay == 16 else "cut" if not delay else f"wait{delay}"
            target = reference(root, sid, arm)
            assert np.array_equal(keep[: 16 + delay], target[: 16 + delay]), (
                sid,
                delay,
            )
            truth = target[16:]
            models = ["linear-16", "net-43-16", "net-43-12", "net-43-10", "net-43-8"]
            if delay in (0, 16):
                models += ["net-41-16", "net-42-16"]
            samples = {name: predict(preds, sid, name, arm) for name in models}
            samples["persist"] = np.broadcast_to(history[-1], truth.shape)
            samples["extrapolate"] = extrapolate(history, bg, delay)
            if delay == 16:
                frozen = samples
            for model, y in samples.items():
                assert y.shape == truth.shape and np.array_equal(
                    y[:delay], frozen[model][:delay]
                )
                effect = truth[-1] - keep[-1]
                de = y[-1] - frozen[model][-1]
                # Compute paired changes from each model's own predicted always-on future.
                v = opacity(truth[-1])
                p = opacity(y[-1])
                rows.append(
                    dict(
                        sid=sid,
                        delay=delay,
                        model=model,
                        rollout_l1=rel(y, truth),
                        final_l1=rel(y[-1], truth[-1]),
                        mass_abs=abs(
                            y[-1].sum(dtype="d") / truth[-1].sum(dtype="d") - 1
                        ),
                        opacity_true=v,
                        opacity_pred=p,
                        opacity_abs=abs(p - v),
                        delta_opacity_abs=abs(
                            (p - opacity(frozen[model][-1])) - (v - opacity(keep[-1]))
                        ),
                        effect_l1=rel(de, effect) if delay != 16 else "",
                        effect_error=abs(de - effect).sum(dtype="d"),
                        effect_scale=abs(effect).sum(dtype="d"),
                    )
                )
    return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("preds", type=Path)
    args = parser.parse_args()
    save(HERE / "accuracy.csv", measure(args.root, args.preds))
    files = sorted(args.root.glob("*/density.u16"))
    assert len(files) == 364
    save(
        HERE / "data.csv",
        [
            dict(scene=f.parent.name, sha256=hashlib.sha256(f.read_bytes()).hexdigest())
            for f in files
        ],
    )
    for path in sorted((HERE / "weights").glob("*.json")):
        print(path.stem, min(json.loads(path.read_text()), key=lambda r: r[2]))
