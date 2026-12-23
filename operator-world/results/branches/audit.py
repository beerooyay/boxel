"""Cross-check PyTorch export and measure marginal entropy and precision costs."""

import argparse
import numpy as np
import torch
from learn import Rule
from model_choice import best
from evaluate import HERE, reference, predict, save, patch, rel
from pathlib import Path


def from_export(name):
    m = Rule(name == "linear").eval()
    file = best(HERE / "weights", "linear") if name == "linear" else name
    raw = np.fromfile(HERE / "weights" / f"{file}.f32", "<f4")
    torch.nn.utils.vector_to_parameters(torch.from_numpy(raw), m.parameters())
    return m


def entropy(v):
    p = np.bincount(v) / len(v)
    p = p[p > 0]
    return -(p * np.log2(p)).sum()


@torch.no_grad()
def run(root, preds):
    rows = []
    for sid in [*range(100, 110), *range(200, 210)]:
        x = reference(root, sid, "keep")
        bg, opacity = patch(x[0], sid >= 200)
        for arm in ["keep", "cut"]:
            y = predict(preds, sid, "net-43-16", arm)
            v = np.rint(y * 65535).astype("uint16")
            active = v[v != 0]
            state = reference(root, sid, arm)[16:]
            for name in ("linear", "net-41", "net-42", "net-43"):
                rule = from_export(name)
                old, now, source = [
                    torch.from_numpy(z[None])
                    for z in (x[14], x[15], bg if arm == "cut" else x[0])
                ]
                out = []
                for _ in range(16):
                    old, now = now, torch.round(rule(now, old, source) * 65535) / 65535
                    out.append(now[0].numpy())
                rust = predict(preds, sid, name + "-16", arm)
                d = np.abs(np.asarray(out) - rust) * 65535
                assert d[0].max() < 1.01 and rel(np.asarray(out), rust) < 0.005
                rec = dict(
                    sid=sid,
                    arm=arm,
                    model=name,
                    max_step1_counts=round(d[0].max()),
                    max_step16_counts=round(d[-1].max()),
                    torch_rust_l1=rel(np.asarray(out), rust),
                )
                if name == "net-43":
                    rec.update(
                        entropy_low4=entropy(active % 16),
                        entropy_upper4=entropy(active >> 12),
                        rollout_l1=rel(y, state),
                        opacity_vs_truth=abs(opacity(y[-1]) - opacity(state[-1])),
                    )
                    for bits in [12, 10, 8]:
                        low = predict(preds, sid, f"net-43-{bits}", arm)
                        rec[f"vs16_l1_{bits}"] = rel(low, y)
                        rec[f"vs16_opacity_{bits}"] = abs(
                            opacity(low[-1]) - opacity(y[-1])
                        )
                rows.append(rec)
    columns = dict.fromkeys({k for r in rows for k in r})
    save(HERE / "audit.csv", [{k: r.get(k, "") for k in sorted(columns)} for r in rows])


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("root", type=Path)
    p.add_argument("preds", type=Path)
    args = p.parse_args()
    torch.set_num_threads(3)
    run(args.root, args.preds)
