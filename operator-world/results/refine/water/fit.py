"""Fit the background height using only high bits of a 13x13 patch."""

from pathlib import Path
import subprocess
import sys
import numpy as np

values = subprocess.check_output([sys.argv[1], "train"])
a = np.frombuffer(values, "<f8").reshape(2048, 340)
x, y = a[:, :-1], a[:, -1]
assert np.isfinite(a).all()
gram = np.einsum("bi,bj->ij", x, x)
rhs = np.einsum("bi,b->i", x, y)
w = np.linalg.solve(gram + np.eye(x.shape[1]) * 0.1, rhs)
assert (
    np.isfinite(w).all()
    and np.max(np.abs(np.einsum("ij,j->i", gram, w) + 0.1 * w - rhs)) < 1e-6
)
Path(sys.argv[2]).write_bytes(w.astype("<f8").tobytes())
