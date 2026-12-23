"""Summarize by scene, never treating decisions or voxels as iid."""

from pathlib import Path
import pandas as pd
import numpy as np

here = Path(__file__).resolve().parent
rng = np.random.default_rng(212)


def interval(x):
    y = rng.choice(np.asarray(x), size=(20000, len(x)), replace=True)
    lo, hi = np.quantile(np.median(y, axis=1), [0.025, 0.975])
    return f"{np.median(x):.3f} [{lo:.3f}, {hi:.3f}]"


def group(df):
    for g in (100, 200):
        yield g, df[(df.sid >= g) & (df.sid < g + 10)]


def report():
    d = pd.read_csv(here / "native.csv")
    a = pd.read_csv(here / "accuracy.csv")
    p = pd.read_csv(here / "plans.csv")
    assert len(d) == 1680 and len(a) == 2460 and len(p) == 720
    assert d.mismatches.sum() == 0
    assert (d.exact_calls <= d.cone_calls).all() and (
        d.cone_calls <= d.full_calls
    ).all()
    assert (p.groupby(["sid", "bits"]).size() == 9).all()
    print("Native comparisons", d.compared.sum())
    main = d.query('model=="net-43" & bits==16 & horizon==16')
    print("Primary one strategy comparisons", main.compared.sum() // 2)
    for g, s in group(a):
        print("\nSCENES", g, "to", g + 9)
        y = s.groupby(["sid", "model"])
        score = y[
            ["rollout_l1", "final_l1", "mass_abs", "opacity_abs", "delta_opacity_abs"]
        ].mean()
        score["effect_relative"] = y.effect_error.sum() / y.effect_scale.sum()
        print("Means of per-scene averages over schedules (41,42 endpoints only)")
        print(score.groupby("model").mean().round(5).to_string())
        print(
            "Full vs fitted linear, median paired relative reduction [bootstrap 95% interval]"
        )
        net = score.xs("net-43-16", level="model")
        lin = score.xs("linear-16", level="model")
        for col in ["rollout_l1", "effect_relative", "opacity_abs"]:
            print(
                col, interval(1 - net[col] / lin[col]), "wins", sum(net[col] < lin[col])
            )
        print(
            "Endpoint trajectory mean",
            s.query("delay==0 | delay==16")
            .groupby("model")
            .rollout_l1.mean()
            .round(5)
            .to_dict(),
        )
        print("Worst scene mean L1", net.rollout_l1.idxmax(), net.rollout_l1.max())
        print("Largest single L1", s.query('model=="net-43-16"').rollout_l1.max())
    for g, s in group(p):
        print("\nSCENES", g, "to", g + 9)
        frame = (
            s.groupby(["sid", "bits"])[["full_ms", "cone_ms", "exact_ms"]]
            .median()
            .reset_index()
        )
        for bits in [16, 12, 10, 8]:
            r = frame[frame.bits == bits]
            ratio = r.full_ms / r.exact_ms
            print(
                "17 futures",
                bits,
                r[["full_ms", "cone_ms", "exact_ms"]].median().round(3).tolist(),
                "full/exact",
                interval(ratio),
                "min",
                round(ratio.min(), 3),
                "cone/exact",
                interval(r.cone_ms / r.exact_ms),
            )
            st = d.query(
                'model=="net-43" & bits==@bits & horizon==16 & edit==0 & @g <= sid < @g+10'
            )
            print(
                "median payload per trajectory, avg of two endpoints",
                ((st.keep_payload + st.cut_payload) / 2).median(),
            )
        for h in [4, 8, 16]:
            r = d.query(
                'model=="net-43" & bits==16 & horizon==@h & edit==0 & @g <= sid < @g+10'
            )
            print(
                "immediate shutoff",
                h,
                r[["full_ms", "cone_ms", "exact_ms"]].median().round(3).tolist(),
                interval(r.full_ms / r.exact_ms),
                "min",
                round((r.full_ms / r.exact_ms).min(), 3),
            )
        print(
            "Per-branch exact losses to cone",
            sum(
                main.query("@g<=sid<@g+10").exact_ms
                > main.query("@g<=sid<@g+10").cone_ms
            ),
        )


def additional():
    print("\nRecurrent precision and cross-runtime checks")
    audit = pd.read_csv(here / "audit.csv")
    print(
        audit.groupby("model")[
            ["max_step1_counts", "max_step16_counts", "torch_rust_l1"]
        ].max()
    )
    print(audit[audit.model == "net-43"].median(numeric_only=True))
    for g, u in group(pd.read_csv(here / "unreachable.csv")):
        print(
            "Beyond possible influence",
            g,
            len(u),
            sum(u.outside_l1 > 0),
            u.outside_l1.sum() / u.total_l1.sum(),
        )
    for case, u in pd.read_csv(here / "stress.csv").groupby("edit"):
        scene = u.groupby("scene").median(numeric_only=True)
        print(
            "Stress",
            case,
            scene.median().to_dict(),
            (scene.full_ms / scene.exact_ms).median(),
        )
    q = pd.read_csv(here / "sight-times.csv")
    assert (
        len(q) == 1440 and (q.groupby(["sid", "method", "sliced"]).size() == 12).all()
    )
    for lo in [110, 210]:
        s = q[(lo <= q.sid) & (q.sid < lo + 10)]
        mat = (
            s.groupby(["sid", "method", "sliced"])
            .ms.median()
            .unstack(["method", "sliced"])
        )
        print("\nSightlines scenes", lo, "to", lo + 9)
        print(mat.median())
        print("Median calls", s.groupby(["method", "sliced"]).calls.median())
        best = mat["Exact", True]
        for col in mat:
            print(
                col,
                "over Exact sliced",
                interval(mat[col] / best),
                "wins",
                sum(mat[col] > best),
            )
        print("Fastest per scene", mat.idxmin(axis=1).value_counts())


if __name__ == "__main__":
    report()
    additional()
