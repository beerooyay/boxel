"""Run python3.11 -B check.py (requires NumPy). All threshold tests are strict."""
from math import e, exp, log, pi, sqrt
import numpy as np


def damped(q, ell=5.0, D=1.0):
    k = D / ell**2
    lo, hi = 0., q / (4 * pi * D)
    for _ in range(100):
        t = (lo + hi) / 2
        if log(q / (4 * pi * D * t)) > 1 + 2 * k * t:
            lo = t
        else:
            hi = t
    r = sqrt(4 * D * t * (1 + k * t))
    assert abs(q / (4*pi*D*t) * exp(-r*r/(4*D*t) - k*t) - 1) < 1e-12
    return r, pi*r*r


def lattice(side, half=240, horizon=1000):
    # Symmetry about both axes. Row/column 1 is the origin, 0 is a mirror,
    # and the screen at |coordinate| = half+1 kills paths.
    box = np.zeros((half+3, half+3))
    u = box[1:-1, 1:-1]
    u[:1+side//2, :1+side//2] = 9 / side**2
    eps = 1 / 255
    seen = np.zeros_like(u, dtype=bool)
    count = 0
    gap = eps
    for n in range(horizon+1):
        mask = u > eps
        seen |= mask
        count += multiplicity(mask)
        gap = min(gap, np.min(np.abs(u-eps)))
        if u.max() < eps:
            break
        box[0] = box[2]
        box[:, 0] = box[:, 2]
        u[:] = (u + box[2:, 1:-1] + box[:-2, 1:-1]
                + box[1:-1, 2:] + box[1:-1, :-2]) / 5
    # Exp-supermartingale bound for four signed axes, plus a conservative
    # absolute binary64 roundoff allowance for n steps and the threshold.
    err = 9 * 4 * exp(-half**2 / (2*horizon)) + 10 * (6*horizon+1) * 2**-53
    assert u.max() < eps and gap > err
    print(f"{side}x{side} footprint={multiplicity(seen)} lifetime={n} "
          f"cell_steps={count} min_gap={gap:.3g} omission_plus_roundoff<={err:.3g}")


def multiplicity(mask):
    return (4 * np.count_nonzero(mask[1:, 1:]) + 2 * np.count_nonzero(mask[1:, 0])
            + 2 * np.count_nonzero(mask[0, 1:]) + int(mask[0, 0]))


def check_preimages():
    checks = 0
    for Q in range(1, 13):
        for m in range(Q+1):
            for s in range(-Q, Q+1):
                for t in range(1, Q+1):
                    cutoff = 0 if s >= t else Q+1 if m == 0 else ((t-s)*Q+m-1)//m
                    for i in range(Q+1):
                        output = max(0, min(Q, s + (m*i)//Q))
                        assert (output >= t) == (i >= cutoff)
                        checks += 1
    Q = 65535
    assert all(1 + ((Q-1)*i)//Q == max(1, i) for i in range(Q+1))
    print(f"inclusive inverse matches={checks}, Q={Q} positive fixed codes={Q}")


if __name__ == "__main__":
    q = 9 * 255
    print(f"Point continuum q={q} area={q/e:.6f} lifetime={q/(4*pi*.2):.6f} "
          f"volume={q*q/(16*pi*.2):.6f}")
    print("q undamped_area damped_radius damped_area area_ratio")
    for q in [10**i for i in range(2, 11, 2)]:
        r, area = damped(q)
        print(f"{q:g} {q/e:.6f} {r:.6f} {area:.6f} {q/e/area:.6f}")
    lattice(1)
    lattice(3)
    check_preimages()
