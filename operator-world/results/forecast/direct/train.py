"""Learn 16-horizon density heads. Selection has no access to any test scenes."""

from pathlib import Path
from time import perf_counter
import argparse
import json
import csv
import ctypes
import torch
from torch import nn
import numpy as np

HERE = Path(__file__).resolve().parent


def features(data):
    fn = ctypes.CDLL("/tmp/prism-features.dylib").describe
    fn.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
    fn.restype = None
    out = np.empty((32768, 256), np.float32)
    assert (
        data.shape == (4, 32, 32, 32)
        and data.dtype == np.uint16
        and data.flags.c_contiguous
    )
    fn(data.ctypes.data, out.ctypes.data)
    return out


def read(folder, sid, arm):
    a = np.fromfile(folder / f"{sid}-{arm}" / "density.u16", "<u2").reshape(
        32, 32, 32, 32
    )
    return a


def dataset(folder, split, extras=None):
    with (HERE.parent / "bakes/manifest.csv").open() as f:
        rows = list(csv.DictReader(f))
    for r in rows:
        r["dir"] = folder
    if extras is not None:
        with (HERE.parent / "bakes/extras.csv").open() as f:
            for row in csv.DictReader(f):
                row["dir"] = extras
                rows.append(row)
    bank = []
    missed = np.zeros(2)
    for row in sorted(rows, key=lambda r: int(r["sid"])):
        if row["split"] != split or row["arm"] == "keep":
            continue
        sid = int(row["sid"])
        on = read(folder, sid, "keep")
        off = read(row["dir"], sid, row["arm"])
        d = int(row["on_frames"]) - 16
        assert np.array_equal(on[: 16 + d], off[: 16 + d])
        bg = on[0].copy()
        if sid >= 200:
            bg[:, :16, :16] = 0
        else:
            bg.fill(0)
        desc = features(np.stack((on[14], on[15], on[0], bg)))
        support = desc[:, 255] > 0
        y = (
            np.stack((on[16:], off[16:]), 1)
            .reshape(16, 2, -1)
            .transpose(2, 1, 0)
            .astype("f")
            / 65535
        )
        missed += np.array([y[~support].sum(), y.sum()])
        x = desc[support].copy()
        target = y[support].copy()
        # Include all zeros lost by the support gate in the dev score.
        floor = (
            np.stack((on[0].ravel()[support], bg.ravel()[support]), 1).astype("f")
            / 65535
        )
        bank.append((x, target, floor, d, sid, support, y if split == "dev" else None))
    print(split, len(bank), "support misses", missed[0] / missed[1], flush=True)
    if split == "dev":
        return bank
    x = torch.from_numpy(np.concatenate([r[0] for r in bank]))
    y = torch.from_numpy(np.concatenate([r[1] for r in bank]))
    floor = torch.from_numpy(np.concatenate([r[2] for r in bank]))
    d = torch.cat([torch.full((len(r[0]),), r[3], dtype=torch.int64) for r in bank])
    return x, y, floor, d


class Direct(nn.Module):
    def __init__(self):
        super().__init__()
        self.trunk = nn.Sequential(
            nn.Linear(256, 128),
            nn.ReLU(),
            nn.Linear(128, 128),
            nn.ReLU(),
            nn.Linear(128, 128),
            nn.ReLU(),
            nn.Linear(128, 64),
        )
        self.action = nn.Linear(5, 64, bias=False)
        self.readout = nn.Linear(64, 16)
        d = torch.arange(17).float()[:, None] / 16
        self.register_buffer(
            "codes",
            torch.cat(
                (d, d**2, (d - 0.25).relu(), (d - 0.5).relu(), (d - 0.75).relu()), 1
            ),
        )
        self.register_buffer("time", torch.arange(16))
        with torch.no_grad():
            self.action.weight.mul_(0.25)
            self.readout.bias.fill_(0.02)

    def forward(self, x, d, base, raw_loss=False):
        h = self.trunk(x)
        emb = self.action(self.codes)
        y = self.readout(
            (
                h[:, None, :] + torch.stack([emb[16].expand(len(x), -1), emb[d]], 1)
            ).relu()
        )
        # Keep a small straight-through gradient for erroneously clipped predictions.
        bound = torch.maximum(base[:, :, None], y.clamp(0, 1))
        if self.training and not raw_loss:
            bound = 0.03 * y + 0.97 * bound + 0.03 * (bound - y).detach()
        on, off = bound.unbind(1)
        answer = torch.stack([on, torch.where(self.time < d[:, None], on, off)], 1)
        if raw_loss:
            return answer, torch.stack(
                [y[:, 0], torch.where(self.time < d[:, None], y[:, 0], y[:, 1])], 1
            )
        return answer

    def write(self, path):
        arrays = [
            *self.trunk.parameters(),
            self.action(self.codes),
            *self.readout.parameters(),
        ]
        np.concatenate([a.detach().numpy().ravel() for a in arrays]).astype(
            "<f4"
        ).tofile(path)


@torch.no_grad()
def check(net, dev):
    metrics = []
    net.eval()
    for x, y, floor, d, sid, ok, full in dev:
        est = net(
            torch.from_numpy(x), torch.full((len(x),), d), torch.from_numpy(floor)
        )
        all_est = np.zeros_like(full)
        all_est[ok] = (est * 65535).round().numpy() / 65535
        e = np.abs(all_est - full).sum((0, 2)) / full.sum((0, 2))
        delta = np.diff(full[:, :, -1], axis=1)
        act = (
            np.abs(np.diff(all_est[:, :, -1], axis=1) - delta).sum()
            / np.abs(delta).sum()
        )
        metrics.append([e.mean(), act])
    means = np.mean(np.array(metrics).reshape(2, 5, 2), axis=1)
    return [float(means[:, 0].mean() + 0.25 * means[:, 1].mean()), *means.ravel()]


def fit(a):
    torch.set_num_threads(a.threads)
    torch.manual_seed(a.seed)
    net = Direct()
    avg = Direct()
    avg.load_state_dict(net.state_dict())
    x, y, base, d = dataset(a.root, "train", a.extras)
    valid = dataset(a.root, "dev")
    opt = torch.optim.AdamW(net.parameters(), lr=0.002, weight_decay=1e-4)
    rates = torch.optim.lr_scheduler.OneCycleLR(
        opt, max_lr=a.lr, total_steps=a.steps, pct_start=0.08, cycle_momentum=False
    )
    a.folder.mkdir(exist_ok=False, parents=True)
    (a.folder / "args.json").write_text(
        json.dumps(vars(a), default=str, indent=2) + "\n"
    )
    log = (a.folder / "validation.csv").open("w")
    writer = csv.writer(log, lineterminator="\n")
    writer.writerow(
        ["step", "score", "single", "single_effect", "four", "four_effect", "seconds"]
    )
    start = perf_counter()
    best = 1e10
    # Balance active material with background, retaining near-zero examples.
    live = torch.where(y.amax((1, 2)) > 0.02)[0]
    for i in range(1, a.steps + 1):
        idx = torch.cat(
            [
                torch.randint(len(x), (a.batch // 2,)),
                live[torch.randint(len(live), (a.batch // 2,))],
            ]
        )
        if a.raw > 0:
            p, pre = net(x[idx], d[idx], base[idx], True)
        else:
            p = net(x[idx], d[idx], base[idx])
        error = p - y[idx]
        diff = error[:, 1] - error[:, 0]

        def objective(z):
            return (z.square() + a.l1 * z.abs()).mean()

        loss = objective(error) + a.effect * objective(diff)
        if a.raw > 0:
            loss = loss + a.raw * (pre - y[idx]).square().mean()
        opt.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(net.parameters(), 0.15)
        opt.step()
        rates.step()
        with torch.no_grad():
            for v, w in zip(avg.parameters(), net.parameters()):
                v.lerp_(w, 0.05)
        if i % a.interval == 0 or i == 1 or i == a.steps:
            result = check(avg, valid)
            writer.writerow([i, *result, perf_counter() - start])
            log.flush()
            print(
                i,
                *[round(float(v), 5) for v in result],
                round(perf_counter() - start, 2),
                flush=True,
            )
            if result[0] < best:
                avg.write(a.folder / "best.f32")
                best = result[0]
    log.close()


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("folder", type=Path)
    p.add_argument("--root", type=Path, default=Path("/tmp/prism-fresh"))
    p.add_argument("--seed", type=int, default=401)
    p.add_argument("--threads", type=int, default=3)
    p.add_argument("--steps", type=int, default=6500)
    p.add_argument("--interval", type=int, default=250)
    p.add_argument("--batch", type=int, default=2048)
    p.add_argument("--lr", type=float, default=0.002)
    p.add_argument("--effect", type=float, default=0.35)
    p.add_argument("--l1", type=float, default=0.1)
    p.add_argument("--raw", type=float, default=0.0)
    p.add_argument("--extras", type=Path)
    fit(p.parse_args())
