"""Frozen fresh-scene intervention test. See protocol.md before scoring."""

import argparse
import csv
import hashlib
import json
from pathlib import Path

import numpy as np
from evaluate import HERE, patch, reference, save

TARGETS = (0.05, 0.10, 0.20, 0.30)
SIDS = (*range(110, 120), *range(210, 220))
NET = "net-43-16"
MODELS = (NET, "net-43-12", "net-43-10", "net-43-8", "linear-16")


def choose(gaps):
    """Select the last minimum, preferring longer inflow on an exact tie."""
    return 16 - int(np.argmin(gaps[::-1]))


def lookup_schedules():
    # Fit only to previously measured outcomes. Use one copy of each truth.
    arrays = {g: np.full((10, 17), np.nan) for g in (1, 2)}
    with (HERE / "accuracy.csv").open() as f:
        for row in csv.DictReader(f):
            if row["model"] != NET:
                continue
            g, index = divmod(int(row["sid"]), 100)
            delay = int(row["delay"])
            assert 0 <= delay <= 16 and np.isnan(arrays[g][index, delay])
            arrays[g][index, delay] = float(row["opacity_true"])
    schedules = {}
    for g, vals in arrays.items():
        assert np.isfinite(vals).all()
        changes = vals[:, 16:17] - vals
        for target in TARGETS:
            schedules[g, target] = choose(abs(changes - target).mean(axis=0))
    return schedules


def predictions(path):
    levels = {(sid, model): np.full(17, np.nan) for sid in SIDS for model in MODELS}
    with path.open() as f:
        for row in csv.DictReader(f):
            key = (int(row["sid"]), row["model"] + "-" + row["bits"])
            delay = int(row["delay"])
            assert 0 <= delay <= 16 and np.isnan(levels[key][delay]), (key, delay)
            val = float(row["opacity_pred"])
            assert 0 <= val <= 1
            levels[key][delay] = val
    for key, arr in levels.items():
        assert np.isfinite(arr).all(), key
    return levels


def outcomes(root, sid, manifest):
    keep = reference(root, sid, "keep")
    assert keep.shape == (32, 32, 32, 32)
    bg, opacity = patch(keep[0], sid >= 200)
    # Check that the f32 probe used in evaluate.py picks the same center as
    # the native planner, which computes a centroid in integer density units.
    src = keep[0] - bg
    quantized = np.rint(src.astype("d") * 65535)
    for axis in np.indices(src.shape):
        assert np.rint(np.average(axis, weights=src)) == np.rint(
            np.average(axis, weights=quantized)
        ), (sid, "probe center")
    values = np.empty(17)
    for delay in range(17):
        arm = "keep" if delay == 16 else "cut" if delay == 0 else f"wait{delay}"
        folder = root / f"{sid}-{arm}"
        path = folder / "density.u16"
        case = reference(root, sid, arm) if delay != 16 else keep
        n = 16 + delay
        assert case.shape == keep.shape
        assert np.array_equal(case[:n], keep[:n]), (sid, arm, "common prefix")
        config = folder / "config.json"
        if config.exists():
            meta = json.loads(config.read_text())
            assert meta["sid"] == sid and meta["arm"] == arm
            assert meta["on"] == [1] * n + [0] * (32 - n)
        values[delay] = opacity(case[-1])
        manifest.append(
            dict(
                scene=folder.name, sha256=hashlib.sha256(path.read_bytes()).hexdigest()
            )
        )
    return values


def score(root, pred_path):
    lookup = lookup_schedules()
    pred = predictions(pred_path)
    manifest, rows = [], []
    for sid in SIDS:
        true = outcomes(root, sid, manifest)
        changes = true[16] - true
        for target in TARGETS:
            gaps = abs(changes - target)
            oracle = choose(gaps)
            choices = {"oracle": oracle, "lookup": lookup[sid // 100, target]}
            for model in MODELS:
                vals = pred[sid, model]
                choices[model] = choose(abs(vals[16] - vals - target))
            for model, delay in choices.items():
                vals = pred.get((sid, model))
                rows.append(
                    dict(
                        sid=sid,
                        sources=1 if sid < 200 else 4,
                        target=target,
                        model=model,
                        delay=delay,
                        opacity_keep=true[16],
                        opacity_true=true[delay],
                        predicted_drop="" if vals is None else vals[16] - vals[delay],
                        realized_drop=changes[delay],
                        error=gaps[delay],
                        oracle_delay=oracle,
                        oracle_error=gaps[oracle],
                        regret=gaps[delay] - gaps[oracle],
                        outside_range=int(
                            target > changes.max() or target < changes.min()
                        ),
                    )
                )
    assert len(manifest) == 340 and len(rows) == 560
    return rows, manifest


def report(rows):
    # Each sampled subject keeps all four targets and every competing model.
    # Resampling each generator separately retains the 10+10 design.
    rng = np.random.default_rng(212)
    draws = np.hstack([offset + rng.integers(0, 10, (20000, 10)) for offset in (0, 10)])
    for label, subset, indices in [
        ("single", SIDS[:10], draws[:, :10]),
        ("multi", SIDS[10:], draws[:, 10:] - 10),
        ("all", SIDS, draws),
    ]:
        print(
            label,
            "targets outside achieved range",
            sum(
                r["outside_range"]
                for r in rows
                if r["sid"] in subset and r["model"] == "oracle"
            ),
            "of",
            4 * len(subset),
        )
        errors = {}
        for model in ("oracle", "lookup", *MODELS):
            per_scene = np.array(
                [
                    np.mean(
                        [
                            r["error"]
                            for r in rows
                            if r["sid"] == sid and r["model"] == model
                        ]
                    )
                    for sid in subset
                ]
            )
            errors[model] = per_scene
            print(
                f"  {model:12} error {per_scene.mean():.6f}  regret {(per_scene-errors['oracle']).mean():.6f}"
            )
        for base in ("lookup", "linear-16"):
            gain = errors[base] - errors[NET]
            boot = gain[indices].mean(axis=1)
            lo, hi = np.quantile(boot, [0.025, 0.975])
            print(
                f"  {base} minus {NET} mean error {gain.mean():+.6f} "
                f"paired scene bootstrap 95% [{lo:+.6f}, {hi:+.6f}] "
                f"net W/T/L {sum(gain > 0)}/{sum(gain == 0)}/{sum(gain < 0)}"
            )
            if errors[base].mean():
                sampled_base = errors[base][indices].mean(axis=1)
                if (sampled_base > 0).all():
                    low, high = np.quantile(boot / sampled_base, [0.025, 0.975])
                    print(
                        f"  relative reduction in mean error {gain.mean()/errors[base].mean():.2%}"
                        f" [ {low:.2%}, {high:.2%} ]"
                    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("predictions", type=Path)
    args = parser.parse_args()
    decisions, files = score(args.root, args.predictions)
    report(decisions)
    save(HERE / "decision-data.csv", files)
    save(HERE / "decisions.csv", decisions)
