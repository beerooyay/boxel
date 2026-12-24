"""Check a forecast score directory, print paired scene comparisons to frozen controls."""

import argparse
from hashlib import sha256
import json
from pathlib import Path
import numpy as np
import pandas as pd

ARCHIVE = Path(__file__).resolve().parents[2] / "branches"
KEYS = {
    "accuracy": ["sid", "delay"],
    "sightlines": ["sid", "delay"],
    "decisions": ["sid", "target", "model"],
    "observers": ["sid", "target", "dx", "height", "model"],
}


def tables(path, groups=KEYS):
    out = {}
    for table in groups:
        keys = KEYS[table]
        rows = pd.read_csv(path / f"{table}.csv", float_precision="round_trip")
        if path == ARCHIVE:
            if table == "sightlines":
                rows = rows.query("model=='net-43' and bits==16")
            elif table == "accuracy":
                rows = rows.query("model=='net-43-16'")
            else:
                rows["model"] = rows["model"].replace({"net-43-16": "model"})
                if table == "decisions":
                    rows = rows[rows.model.isin(["model", "lookup", "oracle"])]
        out[table] = rows.set_index(keys, verify_integrity=True).sort_index()
    return out


def scores(data):
    t = data["accuracy"].groupby("sid")
    error = t[["rollout_l1", "final_l1"]].mean()
    error["effect_l1"] = t.effect_error.sum() / t.effect_scale.sum()

    def choices(name):
        return data[name].groupby(["sid", "model"]).error.mean().unstack()

    return (
        error,
        choices("decisions"),
        choices("observers") if "observers" in data else None,
    )


def paired(control, model):
    # Resample each stratum of ten independent seeds, retaining sibling actions and probes.
    assert model.index.equals(control.index) and len(model) in (10, 20)
    rng = np.random.default_rng(212)
    idx = np.hstack(
        [j + rng.integers(0, 10, (20000, 10)) for j in range(0, len(model), 10)]
    )
    diff = (control - model).to_numpy()
    lo, hi = np.quantile(diff[idx].mean(axis=1), [0.025, 0.975])
    return f"gain {diff.mean():+.6f} 95% [{lo:+.6f}, {hi:+.6f}] W/T/L {(diff > 0).sum()}/{(diff == 0).sum()}/{(diff < 0).sum()}"


def check_metal(expected, paths):
    for path in paths:
        actual = (
            pd.read_csv(path, float_precision="round_trip")
            .set_index(["sid", "delay"], verify_integrity=True)
            .sort_index()
        )
        assert len(actual) == 340 and actual.index.equals(expected.index), path
        for label in ["cpu", "gpu"]:
            difference = abs(actual[label] - expected.opacity_pred)
            assert (difference == 0).all(), (path, label, difference.max())
        print(path.name, "matched all 340 native CPU/GPU scores")


def main(directory, metal):
    prior = tables(ARCHIVE)
    current = tables(directory)
    check_metal(current["sightlines"], metal)
    info = json.loads((directory / "model.json").read_text())
    print("Evaluating", info["weights"], info["sha256"])
    parity = (
        info["sha256"]
        == sha256((ARCHIVE / "weights/net-43.f32").read_bytes()).hexdigest()
    )
    for name, df in current.items():
        previous = prior[name]
        assert previous.index.equals(df.index), name
        if parity:
            cols = previous.columns.intersection(df.columns)
            pd.testing.assert_frame_equal(previous[cols], df[cols], check_exact=True)
            print(name, len(df), "rows matched archived baseline")
        elif name in {"decisions", "observers"}:
            controls = df.index.get_level_values("model").isin(
                ["lookup", "oracle", "direct"]
            )
            pd.testing.assert_frame_equal(
                previous.loc[controls, df.columns], df.loc[controls], check_exact=True
            )
    if (directory / "a-sightlines.csv").exists():
        a_view = (
            pd.read_csv(directory / "a-sightlines.csv", float_precision="round_trip")
            .set_index(["sid", "delay"], verify_integrity=True)
            .sort_index()
        )
        assert a_view.index.equals(prior["accuracy"].index)
        for key in ["opacity_true", "opacity_pred"] if parity else ["opacity_true"]:
            pd.testing.assert_series_equal(
                prior["accuracy"][key], a_view[key], check_exact=True
            )
    a, b, c = scores(current)
    old_a, old_b, old_c = scores(prior)
    for label, ids in (("single", slice(0, 10)), ("four", slice(10, 20))):
        print("A", label)
        for metric in a:
            actual = a[metric].iloc[ids]
            ref = old_a[metric].iloc[ids]
            print(
                metric,
                f"{actual.mean():.4%} prior {ref.mean():.4%}",
                paired(ref, actual),
            )
    for label, table, baseline in (("B", b, old_b), ("C", c, old_c)):
        print(label, "mean target miss", table.mean().round(6).to_dict())
        print(label, "model vs net-43", paired(baseline.model, table.model))
        print(label, "model vs lookup", paired(table.lookup, table.model))
        if label == "C":
            print(label, "model vs direct", paired(table.direct, table.model))
            print(label, "augmented vs direct", paired(table.direct, table.augmented))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument(
        "--metal",
        type=Path,
        nargs="+",
        default=[],
        help="Compare native samples with one or more Metal predictions.csv files",
    )
    args = parser.parse_args()
    main(args.output, args.metal)
