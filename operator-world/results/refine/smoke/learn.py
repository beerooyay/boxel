"""Learn 17 response values with exact shared interpolation over delayed switches."""

import numpy as np
from scipy.optimize import minimize
from scipy.linalg import cho_solve, cho_factor
from pathlib import Path
import argparse

SPLIT = np.r_[0:60, 80:170]
TEST = np.arange(60, 80)
TARGETS = np.array([0.05, 0.10, 0.20, 0.30])


def choose(p):
    return 16 - np.argmin(abs(p[:, None, ::-1] - TARGETS[None, :, None]), axis=2)


def metrics(p, t):
    a = choose(p)
    opt = choose(t)
    gain = abs(np.take_along_axis(t, a, axis=1) - TARGETS) - abs(
        np.take_along_axis(t, opt, axis=1) - TARGETS
    )
    return [
        int((a == opt).sum()),
        np.mean(abs(p - t)) * 1e3,
        np.mean(gain) * 1e3,
        np.max(gain) * 1e3,
    ]


def fit_kernel(z, y, reg=0.12):
    # Estimate a length scale per variable from fully observed training histories.
    delta = (z[:, None] - z[None, :]) ** 2
    start = np.log(np.r_[np.full(z.shape[1], 0.25 / z.shape[1]), 0.0008])

    def opt(log_weights):
        weights = np.exp(log_weights)
        G = np.exp(-np.einsum("ijk,k->ij", delta, weights[:-1]))
        K = G + 1 + np.diag(np.full(len(z), weights[-1]))
        chol = cho_factor(K)
        inv = cho_solve(chol, np.eye(len(z)))
        beta = np.einsum("ij,jk->ik", inv, y)
        v = (beta * y).sum() / len(z)
        obj = 2 * np.log(np.diag(chol[0])).sum() + len(z) * np.log(v)
        h = inv - np.einsum("ij,kj->ik", beta, beta) / v
        grad = np.r_[-np.einsum("ij,ijk->k", h * G, delta), h.trace()] * weights
        return obj + reg * ((log_weights - start) ** 2).sum(), grad + 2 * reg * (
            log_weights - start
        )

    log_weights = minimize(
        opt, start, method="L-BFGS-B", jac=True, bounds=[(-14, 2)] * len(start)
    ).x
    return np.exp(log_weights[:-1]), np.exp(log_weights[-1])


def solve(
    x, y, p, columns, base=0.0, scale=0, reg=0.12, width=3.0, nfull=60, extra=True
):
    # Keep-on is always zero drop. Additional scenes have two shutdown labels each.
    train = np.r_[0:nfull, 80 : len(x)] if extra else np.arange(nfull)
    weights = np.ones(len(x)) if scale == 0 else x[:, scale]
    response = (y - base * p)[:, :16] / weights[:, None]
    avg = response[:nfull].mean(axis=0)
    response = response - avg
    u = x[:, columns]
    m = u[train].mean(axis=0)
    norm = np.maximum(np.std(u[train], axis=0), 1e-8)
    z = (u - m) / norm
    w, noise = fit_kernel(z[:nfull], response[:nfull], reg)
    factors = np.zeros(x.shape[1])
    factors[columns] = np.sqrt(w) / norm
    values = x * factors
    K = 1 + np.exp(-((values[train, None] - values[None]) ** 2).sum(axis=2))
    present = np.isfinite(response[train])
    i, j = np.where(present)
    d = np.arange(16)
    L = np.exp(-0.5 * ((d[:, None] - d) / width) ** 2)
    A = K[i[:, None], train[i]] * L[j[:, None], j]
    A.flat[:: len(i) + 1] += noise
    alpha = cho_solve(cho_factor(A), response[train][present])
    coeff = np.zeros_like(response[train])
    coeff[present] = alpha
    coeff = np.einsum("ij,jk->ik", coeff, L)
    pred = (avg + np.einsum("ji,jk->ik", K, coeff)) * weights[:, None] + base * p[
        :, :16
    ]
    return np.c_[pred, np.zeros(len(x))], (scale, base, factors, x[train], avg, coeff)


def features(v):
    r = v["p"].astype("d")
    t = r.mean(axis=(2, 3))
    p = t[:, 16:] - t
    x = np.c_[v["feat"], p[:, :16], t[:, 16], (r[:, 16] - r[:, 0]).mean(axis=2)]
    return x, p, v["y"]


sets = [
    [
        0,
        1,
        2,
        3,
        4,
        5,
        6,
        7,
        8,
        9,
        10,
        11,
        12,
        13,
        14,
        15,
        16,
        17,
        18,
        19,
        44,
        45,
        46,
        47,
    ],
    [0, 1, 2, 3, 4, 5, 7, 9, 10, 13, 14, 15, 16, 44, 45, 46],
    [0, 1, 2, 3, 4, 5, 9, 13, 14, 15, 16, 31, 32, 33, 34, 35, 41, 42, 43, 45, 46],
    [
        0,
        1,
        2,
        3,
        4,
        5,
        6,
        7,
        9,
        10,
        12,
        13,
        14,
        15,
        16,
        23,
        24,
        31,
        32,
        33,
        34,
        35,
        39,
        40,
        41,
        42,
        43,
        44,
        45,
        46,
        47,
    ],
    [0, 1, 2, 3, 9, 13, 14, 15, 16, 45],
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 13, 14, 15, 16, 23, 24, 44, 45, 46],
]


def trial(v):
    x, p, y = features(v)
    print("existing", metrics(p[TEST], y[TEST]))
    for idx, f in enumerate(sets):
        for b in [0.0, 0.25, 1.0]:
            for sc in [0, 1, 45]:
                c = f + ([64, 67, 70, 73, 76, 80, 81, 82, 83] if b > 0 else [])
                pred, params = solve(x, y, p, c, b, sc)
                print(
                    idx,
                    b,
                    sc,
                    " ".join(f"{a:.3f}" for a in metrics(pred[TEST], y[TEST])),
                    flush=True,
                )


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("folder", type=Path)
    opt = cli.parse_args()
    trial(np.load(opt.folder / "data.npz"))


def optimize(x, y, p, cols, nfull=60, scale=45, base=0.0, reg=1.0, iterations=80):
    import torch

    torch.set_num_threads(1)
    torch.set_default_dtype(torch.float64)
    train = np.r_[0:nfull, 80 : len(x)]
    a = x[train][:, cols]
    mean = a.mean(0)
    sd = np.maximum(a.std(0), 1e-7)
    z = torch.from_numpy((a - mean) / sd)
    response = (y - base * p)[train, :16] / x[train, scale, None]
    i, j = np.where(np.isfinite(response))
    obs = torch.from_numpy(response[i, j])
    square = (z[:, None] - z[None]) ** 2
    dist = torch.arange(16)[:, None].double() - torch.arange(16)[None, :]
    init = np.log(np.r_[np.full(len(cols), 0.22 / len(cols)), 2.5, 0.0006])

    def opt(raw, final=False):
        log = torch.tensor(raw, requires_grad=True)
        w = log.exp()
        gram = torch.exp(-(square @ w[:-2])) + 1
        curve = torch.exp(-0.5 * (dist / w[-2]).square())
        K = gram[i[:, None], i] * curve[j[:, None], j]
        chol = torch.linalg.cholesky(K + torch.eye(len(i)) * w[-1])
        alpha = torch.cholesky_solve(obs[:, None], chol).flatten().detach()
        if final:
            bs = torch.zeros((len(train), 16))
            bs[i, j] = alpha
            factors = np.zeros(x.shape[1])
            factors[cols] = np.sqrt(w[:-2].detach().numpy()) / sd
            return (
                scale,
                base,
                factors,
                x[train],
                np.zeros(16),
                (bs @ curve).detach().numpy(),
            )
        with torch.no_grad():
            v = (obs @ alpha) / len(i)
            obj = chol.diag().log().sum() * 2 + len(i) * v.log()
            penalty = reg * (log - torch.from_numpy(init)).square().sum()
            g = torch.cholesky_inverse(chol) - torch.outer(alpha, alpha) / v
        (K * g).sum().backward()
        grad = log.grad.numpy()
        grad[-1] += w[-1].item() * g.trace().item()
        return (obj + penalty).item(), grad + 2 * reg * (raw - init)

    res = minimize(
        opt,
        init,
        method="L-BFGS-B",
        jac=True,
        bounds=[(-15, 1)] * len(cols) + [(0, 2.5), (-16, -3)],
        options={"maxiter": iterations},
    )
    assert np.isfinite(res.fun)
    return opt(res.x, True)


def apply(x, p, model):
    sc, base, factors, rows, avg, coeff = model
    k = np.exp(-(((x[:, None] - rows) * factors) ** 2).sum(2)) + 1
    return (
        np.c_[
            x[:, sc, None] * (avg + np.einsum("ij,jk->ik", k, coeff)), np.zeros(len(x))
        ]
        + base * p
    )
