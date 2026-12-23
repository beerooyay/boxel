"""Train on complete 3D Mantaflow trajectories. Selection uses validation IDs only."""

import argparse
import json
import time
from pathlib import Path
import numpy as np
import torch
from torch import nn


def read(root, sid, arm):
    p = root / f"{sid}-{arm}"
    x = np.fromfile(p / "density.u16", "<u2").reshape(32, 32, 32, 32)
    u = json.loads((p / "config.json").read_text())["on"]
    return torch.from_numpy(x.astype("f") / 65535), torch.tensor(u, dtype=torch.float32)


def dataset(root, ids):
    return tuple(torch.stack(a) for a in zip(*(read(root, i, k) for i, k in ids)))


class Rule(nn.Module):
    def __init__(self, linear):
        super().__init__()
        self.linear = linear
        self.a = nn.Conv3d(3, 1 if linear else 16, 3, bias=False, padding=1)
        if not linear:
            self.b = nn.Conv3d(16, 1, 1, bias=False)
        self.a.weight.data.mul_(0.2)

    def forward(self, x, lag, source):
        delta = x - lag
        inputs = torch.stack((x, delta * 6, source), dim=4).permute(0, 4, 1, 2, 3)
        y = self.a(inputs)
        if not self.linear:
            y = self.b(y.relu())
        z = x + 0.65 * delta + y[:, 0]
        return torch.maximum(source, z.clamp(0.0, 1.0))


def rollout(net, x, u, start, steps, quantize=False):
    idx = torch.arange(len(x))
    cur, old = x[idx, start - 1], x[idx, start - 2]
    out = []
    for j in range(steps):
        source = x[:, 0] * u[idx, start + j, None, None, None]
        cur, old = net(cur, old, source), cur
        if quantize:
            cur = (cur * 65535).round() / 65535
        out.append(cur)
    return torch.stack(out, 1)


def train(trainset, valid, folder, linear, seed, matched=False):
    torch.manual_seed(seed)
    name = (
        f"linear-{seed}"
        if linear and matched
        else "linear"
        if linear
        else f"net-{seed}"
    )
    net = Rule(linear).to(memory_format=torch.channels_last_3d)
    opt = torch.optim.Adam(net.parameters(), lr=0.002)
    x, u = trainset
    vx, vu = valid
    tic = time.perf_counter()
    best = float("inf")
    total = 600 if linear and not matched else 1000
    log = []
    for i in range(1, total + 1):
        frac = i / total
        k = 2 if frac < 0.22 else 5 if frac < 0.55 else 10 if frac < 0.86 else 16
        opt.param_groups[0]["lr"] = (0.002 if linear else 0.004) * (
            1 if frac < 0.5 else 0.35 if frac < 0.86 else 0.1
        )
        rows = torch.randint(len(x), (4,))
        t = torch.randint(2, 33 - k, (4,))
        pred = rollout(net, x[rows], u[rows], t, k)
        ref = x[rows[:, None], t[:, None] + torch.arange(k)]
        err = pred - ref
        loss = (err.square() + 0.05 * err.abs()).mean() * 1000
        opt.zero_grad(set_to_none=True)
        loss.backward()
        nn.utils.clip_grad_norm_(net.parameters(), 0.5)
        opt.step()
        if i % 50 == 0 or i == 1:
            with torch.no_grad():
                val = rollout(net, vx, vu, 16, 16, True)
                error = (
                    (
                        (val - vx[:, 16:]).abs().sum((1, 2, 3, 4))
                        / vx[:, 16:].sum((1, 2, 3, 4))
                    )
                    .mean()
                    .item()
                )
                print(
                    name,
                    i,
                    k,
                    round(error, 5),
                    round(time.perf_counter() - tic, 2),
                    flush=True,
                )
                log.append([i, k, error])
                if error < best:
                    best = error
                    np.concatenate(
                        [p.detach().numpy().flatten() for p in net.parameters()]
                    ).astype("<f4").tofile(folder / f"{name}.f32")
    (folder / f"{name}.json").write_text(json.dumps(log, indent=1) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--runs", nargs="+", default=["linear", "41", "42", "43"])
    args = parser.parse_args()
    args.out.mkdir(exist_ok=True, parents=True)
    torch.set_num_threads(5)
    data = dataset(args.root, [(i, "train") for i in range(20)])
    dev = dataset(args.root, [(i, k) for i in (30, 31) for k in ("cut", "keep")])
    for run in args.runs:
        if run == "matched":
            for i in [41, 42, 43]:
                train(data, dev, args.out, True, i, True)
        else:
            train(
                data,
                dev,
                args.out,
                run == "linear",
                41 if run == "linear" else int(run),
            )
