"""Fit controls on A/B/C and score the development split D."""

import argparse
import csv
from pathlib import Path

import numpy as np
from scipy.optimize import minimize

from load import get
from run import TARGETS, choices, features, forecast, save


def fit(x, y):
    mu = x.mean(axis=0)
    scale = x.std(axis=0)
    v = (x - mu) / scale
    y = y / x[:, 0:1]
    pair = (v[:, None, :] - v[None, :, :]) ** 2
    prod = v[:, None, :] * v[None, :, :]
    n, d = v.shape
    eye = np.eye(n)
    prior = np.log(np.r_[np.full(d, 0.2 / d), 1, 0.003])

    def kernel(w):
        z = np.einsum("ijk,k->ij", pair, w[:-2])
        h = np.einsum("ijk,k->ij", prod, w[:-2])
        g = np.exp(-z)
        return g + w[-2] * h + w[-1] * eye, g, h

    def objective(logw):
        w = np.exp(logw)
        base, g, h = kernel(w)
        k = base + 1
        inv = np.linalg.inv(k)
        alpha = np.einsum("ij,jk->ik", inv, y)
        scale = np.sum(alpha * y)
        # Some Accelerate versions leave floating-point flags set despite a
        # finite log determinant. Verify the result independently using Cholesky.
        with np.errstate(over="ignore", invalid="ignore", divide="ignore"):
            sign, logdet = np.linalg.slogdet(k)
        check = 2 * np.log(np.diag(np.linalg.cholesky(k))).sum()
        if sign != 1 or not np.isclose(check, logdet, rtol=1e-8, atol=1e-8):
            raise ArithmeticError("Unstable determinant")
        cost = n * np.log(scale) + logdet
        grad = inv - (n / scale) * np.einsum("ik,jk->ij", alpha, alpha)
        deriv = np.einsum("ij,ijk->k", -grad * g, pair) + w[-2] * np.einsum(
            "ij,ijk->k", grad, prod
        )
        jac = np.r_[deriv, np.sum(grad * h), np.trace(grad)] * w
        return cost + 0.1 * np.sum((logw - prior) ** 2), jac + 0.2 * (logw - prior)

    result = minimize(
        objective, prior, jac=True, method="L-BFGS-B", bounds=[(-12, 6)] * len(prior)
    )
    if not result.success:
        raise RuntimeError(result.message)
    w = np.exp(result.x)
    # Tune length scales with a unit constant. Fit final weights with the
    # larger constant used for the loose intercept in the ridge controls.
    base, _, _ = kernel(w)
    alpha = np.linalg.solve(base + 11, y)
    return dict(mu=mu, scale=scale, w=w, anchors=v, alpha=alpha)


def train(folder):
    ids, h, s = get()
    x = np.array([features(hist, sid >= 200) for hist, sid in zip(h, ids)])
    changes = s[:, 16:] - s
    train = np.isin(ids % 100, np.arange(30))
    dev = ~train
    assert train.sum() == 60 and dev.sum() == 20
    params = fit(x[train], changes[train])
    folder.mkdir(exist_ok=True, parents=True)
    np.savez(folder / "weights.npz", **params)
    drops = forecast(x[dev], params)
    save(folder / "development.csv", ids[dev], drops)
    actual = changes[dev]
    selected = choices(drops)
    oracle = choices(actual)
    errors = []
    with (folder / "decisions.csv").open("w", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(
            ["sid", "target", "choice", "best", "error", "best_error", "regret"]
        )
        for sid, t, a, b in zip(ids[dev], actual, selected, oracle):
            for target, choice, best in zip(TARGETS, a, b):
                loss = abs(t - target)
                errors.append([loss[choice], loss[best], loss[choice] - loss[best]])
                writer.writerow([sid, target, choice, best, *errors[-1]])
    print("D development exact", np.sum(selected == oracle), "/", selected.size)
    print("Within one tick", np.sum(abs(selected - oracle) <= 1))
    print("Mean miss, oracle, regret", np.mean(errors, axis=0))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("out", type=Path)
    train(p.parse_args().out)
