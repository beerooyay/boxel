"""Compare a frozen model and net-43 on an untouched 17-way intervention test."""

import argparse
import csv
from hashlib import sha256
import json
from pathlib import Path
import tempfile

import numpy as np
import pandas as pd

import report
import score

IDS = (*range(130, 140), *range(230, 240))
GROUPS = ("accuracy", "sightlines", "decisions")
BASE = score.BRANCHES / "weights/net-43.f32"


def hashes(root):
    expected = {
        f"{sid}-{arm}"
        for sid in IDS
        for arm in ("cut", "keep", *(f"wait{n}" for n in range(1, 16)))
    }
    with (root / "manifest.csv").open() as f:
        manifest = list(csv.DictReader(f))
    assert len(manifest) == len(expected) == 340
    result = {}
    for row in manifest:
        sid = int(row["sid"])
        arm = row["arm"]
        name = f"{sid}-{arm}"
        assert name in expected and row["split"] == "D"
        expected.remove(name)
        n = 32 if arm == "keep" else 16 if arm == "cut" else 16 + int(arm[4:])
        assert int(row["on_frames"]) == n
        cfg = (root / name / "config.json").read_bytes()
        assert sha256(cfg).hexdigest() == row["config_sha256"]
        meta = json.loads(cfg)
        assert meta["sid"] == sid and meta["arm"] == arm
        assert meta["on"] == [1] * n + [0] * (32 - n)
        result[name] = row["density_sha256"]
    assert not expected and len(set(result.values())) == 340
    return result


def interval(values):
    rng = np.random.default_rng(212)
    idx = np.hstack(
        [j + rng.integers(0, 10, (20000, 10)) for j in range(0, len(values), 10)]
    )
    lo, hi = np.quantile(values.to_numpy()[idx].mean(axis=1), [0.025, 0.975])
    return f"{values.mean():.6f} [{lo:.6f}, {hi:.6f}]"


def audit(out, smoke):
    ids = score.b.SIDS if smoke else IDS
    old, new = [
        report.tables(out / model, GROUPS) for model in ("reference", "candidate")
    ]
    for table, n in zip(GROUPS, [340, 340, 240]):
        assert old[table].index.equals(new[table].index)
        assert len(new[table]) == n and set(
            new[table].index.get_level_values("sid")
        ) == set(ids)
    pd.testing.assert_series_equal(
        old["sightlines"].opacity_true, new["sightlines"].opacity_true, check_exact=True
    )
    controls = old["decisions"].index.get_level_values("model") != "model"
    pd.testing.assert_frame_equal(
        old["decisions"][controls], new["decisions"][controls], check_exact=True
    )
    if smoke:
        archived = report.tables(report.ARCHIVE)
        pd.testing.assert_frame_equal(
            old["decisions"],
            archived["decisions"][old["decisions"].columns],
            check_exact=True,
        )
        pd.testing.assert_series_equal(
            old["sightlines"].opacity_pred,
            archived["sightlines"].opacity_pred,
            check_exact=True,
        )
    old_density, old_choices, _ = report.scores(old)
    density, choices, _ = report.scores(new)
    truth = new["sightlines"].opacity_true.unstack("delay")
    drops = truth[16].to_numpy()[:, None] - truth
    outside = sum(
        ((target < drops.min(axis=1)) | (target > drops.max(axis=1))).sum()
        for target in score.b.TARGETS
    )
    lines = [
        "Group B dry run" if smoke else "Group D sealed evaluation",
        f"Outside observed range {outside}/80 (all included)",
        "Errors and paired gains with 95% scene bootstrap intervals. Positive gain favors candidate.",
    ]
    for group, sl in [
        ("single", slice(0, 10)),
        ("four", slice(10, 20)),
        ("pooled", slice(None)),
    ]:
        lines.append(group)
        for name in density:
            ref = old_density[name].iloc[sl]
            model = density[name].iloc[sl]
            lines.append(
                f"{name} {interval(model)} vs net-43 {ref.mean():.6f} {report.paired(ref, model)}"
            )
        target = choices.model.iloc[sl]
        lines.append(
            f"target miss {interval(target)} oracle {choices.oracle.iloc[sl].mean():.6f}"
        )
        for name, control in [
            ("lookup", choices.lookup),
            ("net-43", old_choices.model),
        ]:
            ref = control.iloc[sl]
            lines.append(f"vs {name} {interval(ref)} {report.paired(ref, target)}")
    result = "\n".join(lines) + "\n"
    (out / "report.txt").write_text(result)
    print(result, end="")


def run(args):
    # Freeze both model blobs before reading the test set. Only independent
    # seeds and release delays are used in the native inference process.
    reference = BASE.read_bytes()
    selected = args.weights.read_bytes()
    assert sha256(selected).hexdigest() == args.sha256 and selected
    if not args.native:
        assert len(selected) == 1312 * 4
    out = args.output
    out.mkdir(exist_ok=False, parents=True)
    metadata = dict(
        group="B" if args.smoke_b else "D",
        reference=sha256(reference).hexdigest(),
        candidate=args.sha256,
    )
    if args.native:
        metadata.update(
            executable=args.native.name,
            native_sha256=sha256(args.native.read_bytes()).hexdigest(),
        )
    (out / "lock.json").write_text(json.dumps(metadata, indent=2) + "\n")
    if args.smoke_b:
        ids = score.b.SIDS
        manifest = score.archived_hashes("B")
    else:
        ids = IDS
        manifest = hashes(args.root)
    score.save(
        out / "data.csv", [dict(scene=k, sha256=v) for k, v in sorted(manifest.items())]
    )
    with tempfile.TemporaryDirectory() as tmp:
        exe = score.build(Path(tmp))
        for label, blob in (("reference", reference), ("candidate", selected)):
            path = Path(tmp) / (label + ".f32")
            path.write_bytes(blob)
            dest = out / label
            dest.mkdir()
            predictor = (
                args.native.resolve() if label == "candidate" and args.native else exe
            )
            choices = score.evaluate(
                "D", ids, args.root, predictor, path, dest, manifest
            )
            score.save(dest / "decisions.csv", choices)
    if args.native:
        assert sha256(args.native.read_bytes()).hexdigest() == metadata["native_sha256"]
    audit(out, args.smoke_b)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("weights", type=Path)
    p.add_argument("output", type=Path)
    p.add_argument("--root", type=Path)
    p.add_argument(
        "--native",
        type=Path,
        help="Candidate-only alternate executable matching native.rs input/output",
    )
    p.add_argument("--sha256", required=True, help="Frozen candidate digest")
    p.add_argument(
        "--smoke-b",
        action="store_true",
        help="Check old B metrics instead of opening D",
    )
    args = p.parse_args()
    if args.root is None:
        args.root = Path(
            "/tmp/prism-decision-test" if args.smoke_b else "/tmp/prism-group-d"
        )
    run(args)
