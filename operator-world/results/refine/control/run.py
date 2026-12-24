"""Forecast the 17 opacity drops using a small history-only Gaussian kernel."""

import argparse
import csv
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent
TARGETS = np.array([0.05, 0.10, 0.20, 0.30])


def features(history, multi):
    """Read frames 1, 15, 16. Use only the switched quadrant for four sources."""
    if history.shape != (3, 32, 32, 32) or history.dtype != np.uint16:
        raise ValueError("Expected three 32 cubed uint16 observations")
    # Retain the same coordinates when cropping other emitters.
    limit = 16 if multi else 32
    a = history[:, :, :limit, :limit].astype(float) / 65535.0
    # Marginals avoid computing expensive moments on the full volume.
    vz = a.sum(axis=(2, 3))
    vx = a.sum(axis=(1, 2))
    vy = a.sum(axis=(1, 3))
    nz = np.arange(32)
    nxy = nz[:limit]
    mass = vz.sum(axis=1)
    pk = a[0].max()
    if not pk or np.any(mass <= 0):
        raise ValueError("The benchmark expects a live emitter")
    sx = (nxy * vx[0]).sum() / mass[0]
    sy = (nxy * vy[0]).sum() / mass[0]
    zc = (vz * nz).sum(axis=1) / mass
    sz = zc[0]
    iz, iy, ix = [int(round(k)) for k in (sz, sy, sx)]
    if not (4 <= ix <= 27 and 6 <= iy <= 25 and 0 <= iz < 27):
        raise ValueError("Probe outside supported domain")
    r = (mass[0] / pk) ** (1 / 3)
    # The opacity convention for multi here follows a masked field, whereas
    # the solver targets include any neighbor that entered the probe.
    obs = a[:, iz + 3 : iz + 6, iy - 6 : iy + 7, ix - 4 : ix + 5]
    op = (1 - np.exp(-0.35 * obs.sum(axis=2))).sum(axis=(1, 2)) / 27
    zv = np.sqrt((vz[2] * (nz - zc[2]) ** 2).sum() / mass[2])
    spread = np.sqrt(
        ((vx[2] * (nxy - sx) ** 2) + (vy[2] * (nxy - sy) ** 2)).sum() / mass[2]
    )
    top = ((vz[:, iz:] * nz[iz:] ** 4).sum(axis=1) / vz[:, iz:].sum(axis=1)) ** 0.25
    delta = op[2] - op[1]
    if op[2] <= 0 or spread <= 0 or zc[2] <= sz:
        raise ValueError("Expected a rising plume filling the central probe")
    return np.array(
        [
            pk,
            r,
            sz - iz,
            op[2],
            delta,
            mass[2] / mass[0],
            (mass[2] - mass[1]) / mass[0],
            zc[2] - sz,
            zc[2] - zc[1],
            zv,
            spread,
            op[0],
            op[2] - op[0],
            top[2] - top[0],
            top[2] - top[1],
            op[2] / pk,
            op[2] / r,
            op[2] / mass[0],
            delta / op[2],
            np.log(mass[0]),
            np.log(pk),
            np.log(op[2]),
            np.log(zc[2] - sz),
            np.log(spread),
        ]
    )


def forecast(x, params):
    z = (x - params["mu"]) / params["scale"]
    anchors = params["anchors"]
    w = params["w"]
    r = np.einsum("ijk,k->ij", (z[:, None] - anchors) ** 2, w[:-2])
    h = np.einsum("ik,jk,k->ij", z, anchors, w[:-2])
    k = np.exp(-r) + w[-2] * h + 11.0
    return np.einsum("ij,jk->ik", k, params["alpha"]) * x[:, 0:1]


def choices(drops):
    loss = np.abs(drops[:, :, None] - TARGETS)
    return 16 - loss[:, ::-1].argmin(axis=1)


def predict(history, multi, params):
    if len(history) != len(multi) or history.ndim != 5:
        raise ValueError("Expected history [n,3,32,32,32] and one multi flag per scene")
    x = np.asarray([features(v, m) for v, m in zip(history, multi)])
    result = forecast(x, params)
    if not np.isfinite(result).all():
        raise ValueError("Non-finite forecasts")
    return result


def save(path, ids, p):
    if len(np.unique(ids)) != len(p) or len(ids) != len(p):
        raise ValueError("Expected unique IDs")
    with path.open("w", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(["sid", "delay", "drop"])
        for sid, values in zip(ids, p):
            writer.writerows((int(sid), d, v) for d, v in enumerate(values))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["predict"])
    parser.add_argument("history", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--weights", type=Path, default=ROOT / "weights.npz")
    args = parser.parse_args()
    with np.load(args.history) as obs, np.load(args.weights) as params:
        save(args.output, obs["sid"], predict(obs["history"], obs["multi"], params))
