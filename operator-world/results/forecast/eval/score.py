"""Re-evaluate a frozen model against all prior simulator trajectories and action tests."""

import argparse
import csv
import hashlib
import json
import math
from pathlib import Path
import subprocess
import sys
import tempfile

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "branches"))
import decisions as b
import observers as c
from evaluate import patch, rel, save


HERE = Path(__file__).resolve().parent
BRANCHES = HERE.parents[1] / "branches"


def build(tmp):
    lib = tmp / "libboxel_operator_world.rlib"
    exe = tmp / "forecast"
    rust = ["rustc", "--edition", "2024", "-O"]
    subprocess.run(
        [
            *rust,
            "--crate-type",
            "rlib",
            "--crate-name",
            "boxel_operator_world",
            HERE.parents[2] / "src/lib.rs",
            "-o",
            lib,
        ],
        check=True,
    )
    subprocess.run(
        [
            *rust,
            HERE / "native.rs",
            "--extern",
            f"boxel_operator_world={lib}",
            "-o",
            exe,
        ],
        check=True,
    )
    return exe


def forecasts(exe, weights, history, multi, full):
    # Restrict model-side access to source template and last two observed volumes.
    seed = history[[0, 14, 15]].tobytes()
    result = subprocess.run(
        [exe, weights, str(multi).lower(), str(full).lower()],
        input=seed,
        stdout=subprocess.PIPE,
        check=True,
    )
    values = np.frombuffer(result.stdout, "<u2").reshape(
        17, 16 if full else 1, 32, 32, 32
    )
    if full:
        for d in range(16):
            assert np.array_equal(values[d, :d], values[16, :d])
    return values


def load(root, sid, delay, hashes):
    arm = "keep" if delay == 16 else "cut" if delay == 0 else f"wait{delay}"
    name = f"{sid}-{arm}"
    data = (root / name / "density.u16").read_bytes()
    assert hashlib.sha256(data).hexdigest() == hashes[name], name
    return np.frombuffer(data, "<u2").reshape(32, 32, 32, 32)


def native_scores(template, multi, frames):
    # Emulate the Rust CPU / Metal host query, including f64 reduction order.
    src = template.copy()
    if multi:
        src[:, 16:, :] = 0
        src[:, :, 16:] = 0
    z, y, x = (round(np.average(a, weights=src)) for a in np.indices(src.shape))
    samples = frames[:, z + 3 : z + 6, y - 6 : y + 7, x - 4 : x + 5]
    assert samples.shape == (17, 3, 13, 9)
    chords = samples.sum(axis=2).reshape(17, 27)
    result = []
    for rays in chords:
        value = 0.0
        for ray in rays:
            value += 1.0 - math.exp(-0.35 * int(ray) / 65535.0)
        result.append(value / 27.0)
    return np.array(result)


def trajectory(sid, d, y, truth, keep, frozen):
    delta = truth[-1] - keep[-1]
    error = (y[-1] - frozen[-1]) - delta
    return dict(
        sid=sid,
        delay=d,
        rollout_l1=rel(y, truth),
        final_l1=rel(y[-1], truth[-1]),
        effect_error=abs(error).sum(dtype="d"),
        effect_scale=abs(delta).sum(dtype="d"),
    )


def archived_hashes(group):
    manifest = {"A": "data", "B": "decision-data", "C": "observer-data"}[group]
    with (BRANCHES / f"{manifest}.csv").open() as f:
        return {r["scene"]: r["sha256"] for r in csv.DictReader(f)}


def evaluate(group, ids, root, exe, weights, out, hashes=None):
    if hashes is None:
        hashes = archived_hashes(group)
    full = group in ("A", "D")
    center_only = group in ("B", "D")
    features = np.empty((20, 9, 7))
    actual = np.empty((20, 9, 17))
    estimated = np.empty_like(actual)
    metrics, probes = [], []
    for i, sid in enumerate(ids):
        multi = sid >= 200
        keep = load(root, sid, 16, hashes)
        pred = forecasts(exe, weights, keep[:16], multi, full)
        initial = keep[:16].astype("f") / 65535
        if center_only:
            _, center = patch(initial[0], multi)
        else:
            source, probe = c.observers(initial[0], multi)
            features[i, :, :3] = [int(multi), source.max(), source.sum(dtype="d")]
            features[i, :, 3:] = np.stack(
                [probe(initial[t - 1]) for t in (1, 12, 15, 16)], axis=1
            )
        if center_only:
            estimates = native_scores(keep[0], multi, pred[:, -1])
        for d in range(16, -1, -1):
            case = keep if d == 16 else load(root, sid, d, hashes)
            assert np.array_equal(case[: 16 + d], keep[: 16 + d]), (sid, d)
            if full:
                truth = case[16:].astype("f") / 65535
                y = pred[d].astype("f") / 65535
                if d == 16:
                    frozen = y
                    on = truth
                metrics.append(trajectory(sid, d, y, truth, on, frozen))
            final = case[-1].astype("f") / 65535
            if not center_only:
                actual[i, :, d] = probe(final)
                estimated[i, :, d] = probe(pred[d, -1].astype("f") / 65535)
            if full or center_only:
                probes.append(
                    dict(
                        sid=sid,
                        delay=d,
                        opacity_true=center(final)
                        if center_only
                        else actual[i, c.CENTER, d],
                        opacity_pred=estimates[d]
                        if center_only
                        else estimated[i, c.CENTER, d],
                    )
                )
    if full:
        save(out / "accuracy.csv", metrics)
    if center_only:
        save(out / "sightlines.csv", probes)
        return decisions(probes, ids)
    if group == "A":
        save(out / "a-sightlines.csv", probes)
    return features, actual[:, :, 16:] - actual, estimated[:, :, 16:] - estimated


def decisions(rows, ids):
    schedules = b.lookup_schedules()
    results = []
    for sid in ids:
        data = sorted((r for r in rows if r["sid"] == sid), key=lambda r: r["delay"])
        assert [r["delay"] for r in data] == list(range(17))
        truth, est = (
            np.array([r[k] for r in data]) for k in ("opacity_true", "opacity_pred")
        )
        drop = truth[16] - truth
        for target in b.TARGETS:
            miss = abs(drop - target)
            oracle = b.choose(miss)
            for strategy, d in (
                ("oracle", oracle),
                ("lookup", schedules[sid // 100, target]),
                ("model", b.choose(abs(est[16] - est - target))),
            ):
                results.append(
                    dict(
                        sid=sid,
                        target=target,
                        model=strategy,
                        delay=d,
                        error=miss[d],
                        oracle_delay=oracle,
                        regret=miss[d] - miss[oracle],
                    )
                )
    return results


def run(args):
    out = args.output
    out.mkdir(exist_ok=False, parents=True)
    digest = hashlib.sha256(args.weights.read_bytes()).hexdigest()
    metadata = {"weights": args.weights.name, "sha256": digest}
    if args.native:
        metadata.update(
            executable=args.native.name,
            native_sha256=hashlib.sha256(args.native.read_bytes()).hexdigest(),
        )
    with tempfile.TemporaryDirectory() as tmp:
        exe = args.native.resolve() if args.native else build(Path(tmp))
        training = evaluate("A", c.TRAIN, args.a, exe, args.weights, out)
        save(
            out / "decisions.csv", evaluate("B", b.SIDS, args.b, exe, args.weights, out)
        )
        test = evaluate("C", c.TEST, args.c, exe, args.weights, out)
        # Keep the original data split, lookup fit and ridge features.
        rows = c.score(training, test)
        for row in rows:
            if row["model"] == b.NET:
                row["model"] = "model"
        save(out / "observers.csv", rows)
    assert hashlib.sha256(args.weights.read_bytes()).hexdigest() == digest
    if args.native:
        assert (
            hashlib.sha256(args.native.read_bytes()).hexdigest()
            == metadata["native_sha256"]
        )
    (out / "model.json").write_text(json.dumps(metadata, indent=2) + "\n")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("weights", type=Path)
    p.add_argument("output", type=Path)
    p.add_argument(
        "--native",
        type=Path,
        help="Alternate executable matching native.rs input/output",
    )
    p.add_argument("--a", type=Path, default=Path("/tmp/prism-smoke-branches"))
    p.add_argument("--b", type=Path, default=Path("/tmp/prism-decision-test"))
    p.add_argument("--c", type=Path, default=Path("/tmp/prism-observers"))
    run(p.parse_args())
