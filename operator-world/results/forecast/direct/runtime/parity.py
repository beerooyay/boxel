"""Independent CPU PyTorch reference for the native direct forecast."""
import argparse
import ctypes
from pathlib import Path
import subprocess
import numpy as np
import torch

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("native", type=Path)
parser.add_argument("dylib", type=Path)
parser.add_argument("weights", type=Path)
parser.add_argument("inputs", type=Path)
parser.add_argument("sids", type=int, nargs="+")
args = parser.parse_args()
torch.set_num_threads(1)
describe = ctypes.CDLL(str(args.dylib.resolve())).describe
describe.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
describe.restype = None


def reference(history, multi):
    src = history[0]
    bg = src.copy()
    if multi:
        bg[:, :16, :16] = 0
    else:
        bg.fill(0)
    data = np.stack([history[14], history[15], src, bg])
    desc = np.empty((32768, 256), np.float32)
    describe(data.ctypes.data, desc.ctypes.data)
    raw = torch.from_numpy(np.fromfile(args.weights, "<f4"))

    def read(*shape):
        nonlocal raw
        n = int(np.prod(shape))
        value, raw = raw[:n].reshape(*shape), raw[n:]
        return value

    def linear(x, units):
        # Explicit f32 bias *after* the matrix product, as in run.cpp.
        w = read(units, x.shape[-1])
        return x.matmul(w.T.contiguous()) + read(units)

    support = desc[:, 255] > 0
    h = torch.from_numpy(desc[support])
    for _ in range(3):
        h = linear(h, 128).relu()
    h = linear(h, 64)
    action = read(17, 64)
    y = linear((h[None] + action[:, None]).relu(), 16)
    assert not len(raw)
    result = np.zeros((17, 16, 32768), np.uint16)
    pred = (y.clamp(0, 1) * 65535).round().numpy().astype(np.uint16)
    for d in range(17):
        for t in range(16):
            choice = 16 if d > t else d
            floor = src if choice == 16 else bg
            result[d, t, support] = np.maximum(pred[choice, :, t], floor.ravel()[support])
    return result


def native(history, multi, full):
    raw = subprocess.check_output(
        [args.native.resolve(), args.weights, str(multi).lower(), str(full).lower()],
        input=history[[0, 14, 15]].tobytes(),
    )
    return np.frombuffer(raw, "<u2").reshape(17, 16 if full else 1, 32768)


for sid in args.sids:
    file = args.inputs / f"{sid}-keep" / "density.u16"
    observed = np.fromfile(file, "<u2", count=16 * 32768).reshape(16, 32, 32, 32)
    multi = sid >= 200
    truth = reference(observed, multi)
    full = native(observed, multi, True)
    final = native(observed, multi, False)
    np.testing.assert_array_equal(full, truth)
    np.testing.assert_array_equal(final[:, 0], full[:, -1])
    print(f"scene {sid} exact, {full.size:,} all-frame values and {final.size:,} final values")
