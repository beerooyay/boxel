"""Score the frozen moving-observer protocol on withheld Mantaflow scenes."""

import argparse
import hashlib
from pathlib import Path

import numpy as np
from decisions import NET, TARGETS, choose
from evaluate import HERE, patch, predict, reference, save

TRAIN = (*range(100, 110), *range(200, 210))
TEST = (*range(120, 130), *range(220, 230))
PROBES = [(dx, height) for height in (2, 4, 6) for dx in (-3, 0, 3)]
CENTER = PROBES.index((0, 4))
MODELS = ("oracle", "lookup", NET, "direct", "augmented")


def observers(seed, multi):
    bg, central = patch(seed, multi)
    source = seed - bg
    z, y, x = np.rint(
        [np.average(axis, weights=source) for axis in np.indices(seed.shape)]
    ).astype(int)

    # Keep all 27 chords in the denominator. A ray outside the grid contributes
    # zero optical depth, and a partial ray integrates only its in-domain part.
    def measure(frame):
        box = np.pad(frame, 7)
        values = []
        for dx, height in PROBES:
            k, j, i = z + 7 + height, y + 7, x + 7 + dx
            rays = box[k - 1 : k + 2, j - 6 : j + 7, i - 4 : i + 5]
            assert rays.shape == (3, 13, 9)
            values.append((1.0 - np.exp(-0.35 * rays.sum(axis=1))).mean())
        assert values[CENTER] == central(frame)
        return np.asarray(values, dtype=np.float64)

    return source, measure


def gather(root, preds, ids, manifest=None):
    x = np.empty((len(ids), 9, 7))
    truth = np.empty((len(ids), 9, 17))
    model = np.empty_like(truth)
    for i, sid in enumerate(ids):
        keep = reference(root, sid, "keep")
        assert keep.shape == (32, 32, 32, 32)
        source, opacity = observers(keep[0], sid >= 200)
        x[i, :, :3] = [int(sid >= 200), source.max(), source.sum(dtype="d")]
        x[i, :, 3:] = np.stack([opacity(keep[t - 1]) for t in (1, 12, 15, 16)], axis=1)
        for d in range(16, -1, -1):
            arm = "keep" if d == 16 else "cut" if d == 0 else f"wait{d}"
            case = keep if d == 16 else reference(root, sid, arm)
            assert case.shape == keep.shape
            assert np.array_equal(case[: 16 + d], keep[: 16 + d]), (
                sid,
                arm,
                "bake prefix",
            )
            y = predict(preds, sid, NET, arm)
            if d == 16:
                frozen = y
            assert y.shape == keep[16:].shape
            assert np.array_equal(y[:d], frozen[:d]), (sid, arm, "prediction prefix")
            truth[i, :, d] = opacity(case[-1])
            model[i, :, d] = opacity(y[-1])
            if manifest is not None:
                scene = f"{sid}-{arm}"
                path = root / scene / "density.u16"
                manifest.append(
                    dict(
                        scene=scene,
                        sha256=hashlib.sha256(path.read_bytes()).hexdigest(),
                    )
                )
    return x, truth[:, :, 16:] - truth, model[:, :, 16:] - model


def ridge(train, values, test):
    """Fit with an unpenalized intercept and unit penalty on standardized coefficients."""
    mean = train.mean(axis=0)
    scale = train.std(axis=0)
    scale[scale == 0] = 1
    x = (train - mean) / scale
    baseline = values.mean(axis=0)
    gram = np.einsum("ni,nj->ij", x, x)
    rhs = np.einsum("ni,n...->i...", x, values - baseline)
    weights = np.linalg.solve(gram + np.eye(x.shape[1]), rhs)
    result = baseline + np.einsum("ni,i...->n...", (test - mean) / scale, weights)
    assert np.isfinite(result).all()
    return result


def controllers(training, x, model):
    train, changes, forecasts = training
    lookup = {}
    direct = np.empty_like(model)
    augmented = np.empty_like(model)
    for p in range(9):
        for group in (1, 2):
            prior = changes[np.asarray(TRAIN) // 100 == group, p]
            for target in TARGETS:
                lookup[group, p, target] = choose(abs(prior - target).mean(axis=0))
        direct[:, p] = ridge(train[:, p], changes[:, p], x[:, p])
        # Each delay gets just its own simulated change, never other actions.
        for d in range(17):
            augmented[:, p, d] = ridge(
                np.column_stack([train[:, p], forecasts[:, p, d]]),
                changes[:, p, d],
                np.column_stack([x[:, p], model[:, p, d]]),
            )
    return lookup, {NET: model, "direct": direct, "augmented": augmented}


def score(training, test):
    x, changes, model = test
    lookup, forecasts = controllers(training, x, model)
    rows = []
    for i, sid in enumerate(TEST):
        for p, (dx, height) in enumerate(PROBES):
            actual = changes[i, p]
            for target in TARGETS:
                gap = abs(actual - target)
                best = choose(gap)
                for name in MODELS:
                    predicted = ""
                    if name == "oracle":
                        d = best
                    elif name == "lookup":
                        d = lookup[sid // 100, p, target]
                    else:
                        options = forecasts[name][i, p]
                        d = choose(abs(options - target))
                        predicted = options[d]
                    rows.append(
                        dict(
                            sid=sid,
                            sources=1 if sid < 200 else 4,
                            dx=dx,
                            height=height,
                            target=target,
                            model=name,
                            delay=d,
                            predicted_drop=predicted,
                            realized_drop=actual[d],
                            error=gap[d],
                            oracle_delay=best,
                            oracle_error=gap[best],
                            regret=gap[d] - gap[best],
                            outside_range=int(
                                target < actual.min() or target > actual.max()
                            ),
                        )
                    )
    assert len(rows) == 3600
    return rows


def report(rows):
    # The bootstrap samples scenes within each source-count stratum. Retain
    # every overlapping probe, target and method for each sampled scene.
    rng = np.random.default_rng(212)
    draws = np.hstack([j + rng.integers(0, 10, (20000, 10)) for j in (0, 10)])
    # Rows are generated in fixed scene, location, request and method order.
    errors = np.asarray([r["error"] for r in rows]).reshape(20, 9, 4, len(MODELS))
    scene = errors.mean(axis=2)

    def summary(label, matrix, indices):
        print(
            label,
            "mean error",
            dict(zip(MODELS, matrix.mean(axis=0).round(6).tolist())),
        )
        direct, aug = matrix[:, -2:].T
        gain = direct - aug
        boot = gain[indices].mean(axis=1)
        lo, hi = np.quantile(boot, [0.025, 0.975])
        print(
            f"  direct minus augmented {gain.mean():+.6f} paired 95% [{lo:+.6f}, {hi:+.6f}]"
            f"  augmented W/T/L {sum(gain>0)}/{sum(gain==0)}/{sum(gain<0)}"
        )
        if direct.min() > 0:
            lo, hi = np.quantile(boot / direct[indices].mean(axis=1), [0.025, 0.975])
            print(
                f"  relative mean error reduction {gain.mean()/direct.mean():.2%} [{lo:.2%}, {hi:.2%}]"
            )

    print(
        "Outside observed range",
        sum(r["outside_range"] for r in rows if r["model"] == "oracle"),
        "of 720",
    )
    summary("PRIMARY all nine", scene.mean(axis=1), draws)
    summary("single", scene[:10].mean(axis=1), draws[:, :10])
    summary("multi", scene[10:].mean(axis=1), draws[:, 10:] - 10)
    for p, (dx, height) in enumerate(PROBES):
        label = "central" if p == CENTER else "probe"
        summary(f"{label} dx={dx:+d} height={height}", scene[:, p], draws)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    for name in ("train_bakes", "train_preds", "test_bakes", "test_preds"):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    training = gather(args.train_bakes, args.train_preds, TRAIN)
    files = []
    test = gather(args.test_bakes, args.test_preds, TEST, files)
    assert len(files) == 340 and set(TRAIN).isdisjoint(TEST)
    results = score(training, test)
    report(results)
    save(HERE / "observer-data.csv", files)
    save(HERE / "observers.csv", results)
