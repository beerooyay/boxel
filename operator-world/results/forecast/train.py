"""Paired fine-tuning of the original local rule with no deployment graph change."""

from pathlib import Path
import argparse
import csv
import json
import time
import sys
import numpy as np
import torch

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "branches"))
from learn import Rule  # noqa: E402


def pairs(folder, split, crop):
    samples = []
    rows = list(csv.DictReader((HERE / "bakes/manifest.csv").open()))
    ids = sorted({int(r["sid"]) for r in rows if r["split"] == split})
    for sid in ids:
        entries = sorted(
            [r for r in rows if int(r["sid"]) == sid], key=lambda r: r["arm"] != "keep"
        )
        assert len(entries) == 2 and entries[0]["arm"] == "keep"
        data = []
        for row in entries:
            raw = folder / f"{sid}-{row['arm']}" / "density.u16"
            data.append(np.fromfile(raw, "<u2").reshape(32, 32, 32, 32))
        t = int(entries[1]["on_frames"])
        assert np.array_equal(data[0][:t], data[1][:t])
        v = np.stack(data)
        bg = v[0, 0].copy()
        if sid >= 200:
            bg[:, :16, :16] = 0
        else:
            bg.fill(0)
        z, y, x = np.rint(
            [np.average(axis, weights=v[0, 0] - bg) for axis in np.indices(bg.shape)]
        ).astype(int)
        if crop:
            i, j = np.clip([x - 9, y - 9], 0, 14)
            sl = np.s_[:25, j : j + 18, i : i + 18]
            v = v[(slice(None), slice(None)) + sl]
            bg = bg[sl]
        samples.append((v[:, 14:], bg, v[0, 0], t - 16))
    vs, bgs, srcs, delays = [
        torch.from_numpy(np.stack(v).astype("f")) for v in zip(*samples)
    ]
    return vs / 65535, bgs / 65535, srcs / 65535, delays


def load(weights):
    model = Rule(False).to(memory_format=torch.channels_last_3d)
    vals = np.fromfile(weights, "<f4")
    assert len(vals) == 1312
    with torch.no_grad():
        model.a.weight.copy_(torch.from_numpy(vals[:1296].reshape(16, 3, 3, 3, 3)))
        model.b.weight.copy_(torch.from_numpy(vals[1296:].reshape(1, 16, 1, 1, 1)))
    return model


def save(model, path):
    np.concatenate(
        [w.detach().cpu().numpy().ravel() for w in model.parameters()]
    ).astype("<f4").tofile(path)


def forecast(model, v, bg, src, delay, n, ste):
    batch = len(v)
    cur = v[:, :, 1].flatten(0, 1)
    prev = v[:, :, 0].flatten(0, 1)
    out = []
    for j in range(n):
        other = torch.where((j < delay)[:, None, None, None], src, bg)
        u = torch.stack((src, other), 1).flatten(0, 1)
        pred = model(cur, prev, u)
        if ste:
            pred = pred + ((pred * 65535).round() / 65535 - pred).detach()
        prev, cur = cur, pred
        out.append(pred.view(batch, 2, *pred.shape[1:]))
    return torch.stack(out, 2)


def relative(a, b):
    dims = tuple(range(2, a.ndim))
    return (a - b).abs().sum(dims) / b.sum(dims).clamp_min(1e-6)


@torch.no_grad()
def check(model, dev):
    acc = []
    for i in range(0, len(dev[0]), 2):
        batch = [x[i : i + 2] for x in dev]
        p = forecast(model, *batch, 16, True)
        y = batch[0][:, :, 2:]
        err = relative(p, y).mean(1)
        effect = p[:, 1, -1] - p[:, 0, -1]
        target = y[:, 1, -1] - y[:, 0, -1]
        change = (effect - target).abs().flatten(1).sum(1) / target.abs().flatten(
            1
        ).sum(1)
        acc.append(torch.stack((err, change), 1))
    means = torch.cat(acc).reshape(2, -1, 2).mean(1)
    return [
        float(means[:, 0].mean() + 0.25 * means[:, 1].mean()),
        *means.flatten().tolist(),
    ]


def fit(args):
    torch.manual_seed(args.seed)
    torch.set_num_threads(args.threads)
    dataset = pairs(args.root, "train", True)
    dev = pairs(args.root, "dev", False)
    model = load(args.initial)
    opt = torch.optim.Adam(model.parameters(), lr=args.lr, betas=(0.9, 0.99))
    ema = load(args.initial)
    out = args.folder
    out.mkdir(exist_ok=False, parents=True)
    (out / "run.json").write_text(json.dumps(vars(args), default=str, indent=2) + "\n")
    log = (out / "validation.csv").open("w")
    writer = csv.writer(log, lineterminator="\n")
    writer.writerow(
        ["step", "score", "single", "single_effect", "four", "four_effect", "seconds"]
    )
    start = time.perf_counter()
    best = float("inf")
    for i in range(args.steps + 1):
        if i % args.interval == 0 or i == args.steps:
            result = check(ema, dev)
            writer.writerow([i, *result, time.perf_counter() - start])
            log.flush()
            print(
                i,
                *[round(x, 5) for x in result],
                round(time.perf_counter() - start, 1),
                flush=True,
            )
            if result[0] < best:
                best = result[0]
                save(ema, out / "best.f32")
        if i == args.steps:
            break
        frac = i / args.steps
        k = 8 if frac < 0.12 else 12 if frac < 0.3 else 16
        opt.param_groups[0]["lr"] = args.lr * (
            1 if frac < 0.5 else 0.3 if frac < 0.83 else 0.1
        )
        idx = torch.randint(0, len(dataset[0]), (args.batch,))
        v, bg, src, delay = [x[idx] for x in dataset]
        # Rotate in the horizontal plane only. Gravity fixes z.
        rot = i % 4
        if rot:
            v, bg, src = [torch.rot90(x, rot, (-1, -2)) for x in (v, bg, src)]
        if i % 8 >= 4:
            v, bg, src = [x.flip(-1) for x in (v, bg, src)]
        p = forecast(model, v, bg, src, delay, k, True)
        y = v[:, :, 2 : 2 + k]
        err = p - y

        def loss(d):
            return (
                (d.square() + args.l1 * d.abs()).flatten(2).sum(2) / y.flatten(2).sum(2)
            ).mean()

        objective = loss(err) + args.effect * loss((err[:, 1:] - err[:, :1]))
        opt.zero_grad(set_to_none=True)
        objective.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 0.15)
        opt.step()
        with torch.no_grad():
            for avg, w in zip(ema.parameters(), model.parameters()):
                avg.lerp_(w, 0.06)
    log.close()


if __name__ == "__main__":
    a = argparse.ArgumentParser()
    a.add_argument("folder", type=Path)
    a.add_argument("--root", type=Path, default=Path("/tmp/prism-fresh"))
    a.add_argument(
        "--initial", type=Path, default=Path("../branches/weights/net-43.f32")
    )
    a.add_argument("--threads", type=int, default=4)
    a.add_argument("--batch", type=int, default=2)
    a.add_argument("--steps", type=int, default=1250)
    a.add_argument("--seed", type=int, default=412)
    a.add_argument("--interval", type=int, default=50)
    a.add_argument("--lr", type=float, default=0.00025)
    a.add_argument("--l1", type=float, default=0.16)
    a.add_argument("--effect", type=float, default=0.4)
    fit(a.parse_args())
