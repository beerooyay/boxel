"""Produce development inputs without reading the E folder. Truth matches the original f32 sensor."""

from pathlib import Path
import csv
import ctypes
import sys
import numpy as np
import subprocess
from hashlib import sha256

HERE = Path(__file__).resolve().parent
FORE = HERE.parents[1] / "forecast"
BR = HERE.parents[1] / "branches"
sys.path.insert(0, str(BR))
from evaluate import patch  # noqa: E402

roots = ["smoke-branches", "decision-test", "observers", "group-d"]


def groups():
    for i, name in enumerate(roots):
        folder = Path("/tmp/prism-" + name)
        manifest = [
            BR / "data.csv",
            BR / "decision-data.csv",
            BR / "observer-data.csv",
            FORE / "heldout/data.csv",
        ][i]
        with manifest.open() as f:
            hashes = {r["scene"]: r["sha256"] for r in csv.DictReader(f)}
        for base in [100, 200]:
            for sid in range(base + 10 * i, base + 10 * i + 10):
                yield (
                    sid,
                    {
                        d: (folder / f"{sid}-{arm}/density.u16", hashes[f"{sid}-{arm}"])
                        for d, arm in enumerate(
                            ["cut"] + [f"wait{i}" for i in range(1, 16)] + ["keep"]
                        )
                    },
                )
    extras = {}
    for folder, manifest in [("fresh", "manifest"), ("more", "extras")]:
        with (FORE / "bakes" / f"{manifest}.csv").open() as f:
            for r in csv.DictReader(f):
                sid = int(r["sid"])
                extras.setdefault(sid, {})[int(r["on_frames"]) - 16] = (
                    Path("/tmp/prism-" + folder) / f"{sid}-{r['arm']}/density.u16",
                    r["density_sha256"],
                )
    yield from sorted(extras.items())


def load(src):
    path, digest = src
    b = path.read_bytes()
    assert sha256(b).hexdigest() == digest
    return np.frombuffer(b, "<u2").reshape(32, 32, 32, 32)


def center(v, multi):
    f = v[0].copy()
    if multi:
        f[:, 16:, :] = 0
        f[:, :, 16:] = 0
    z, y, x = (round(np.average(g, weights=f)) for g in np.indices(f.shape))
    assert 4 <= x <= 27 and 6 <= y <= 25 and z + 7 < 32
    return x, y, z


def rays(v, x, y, z):
    cut = v[..., z + 3 : z + 6, y - 6 : y + 7, x - 4 : x + 5].astype("f") / 65535
    return 1 - np.exp(-0.35 * cut.sum(-2))


def create(out):
    desc = ctypes.CDLL(str(out / "extract.dylib")).summary
    desc.argtypes = [ctypes.c_void_p, *[ctypes.c_int] * 4, ctypes.c_void_p]
    desc.restype = None
    rows = []
    for sid, paths in groups():
        on = load(paths[16])
        v = on[[0, 14, 15]].copy()
        multi = sid >= 200
        xyz = center(v, multi)
        mat = np.empty(64)
        desc(v.ctypes.data, multi, *xyz, mat.ctypes.data)
        _, measure = patch(v[0].astype("f") / 65535, multi)
        true = np.full((17, 3, 9), np.nan)
        raw = np.full(17, np.nan)
        for d, path in paths.items():
            vol = load(path)
            assert np.array_equal(on[: 16 + d], vol[: 16 + d])
            true[d] = rays(vol[-1], *xyz)
            raw[d] = measure(vol[-1].astype("f") / 65535)
        pred = subprocess.run(
            [out / "run", FORE / "selected/model.f32", str(multi).lower(), "false"],
            input=v.tobytes(),
            stdout=subprocess.PIPE,
            check=True,
        )
        p = rays(np.frombuffer(pred.stdout, "<u2").reshape(17, 32, 32, 32), *xyz)
        rows.append((sid, v, mat, raw[-1] - raw, p, true))
    sid, history, feat, y, p, truth = map(np.asarray, zip(*rows))
    assert len(set(sid)) == 170 and np.isfinite(feat).all()
    np.savez(
        out / "data.npz", sid=sid, history=history, feat=feat, y=y, p=p, truth=truth
    )


if __name__ == "__main__":
    create(Path(sys.argv[1]))
