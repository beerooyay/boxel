"""Compare all density cells on D and display two predefined projections."""

import argparse
from pathlib import Path
import sys
import tempfile
import matplotlib

matplotlib.use("Agg")
from matplotlib import pyplot as plt
from matplotlib.colors import LinearSegmentedColormap
import pandas as pd
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / "eval"))
import score  # noqa: E402


def plot(a):
    fig = plt.figure(figsize=(13.6, 8.6), dpi=150, facecolor="#09131c")
    white = "#f4f6f5"
    label = "#9bb0bb"
    teal = "#71ead1"
    gold = "#ffba76"

    def text(x, y, s, size=11, c=white, align="left", weight="normal"):
        fig.text(x, y, s, color=c, ha=align, fontsize=size, fontweight=weight)

    text(
        0.046,
        0.945,
        "RB LABS    /    PRISM                                 LEARNED SMOKE",
        11,
        teal,
        weight="bold",
    )
    text(
        0.955,
        0.945,
        "HELD-OUT SIMULATIONS     /     GROUP D",
        10,
        label,
        "right",
        "bold",
    )
    text(
        0.045,
        0.868,
        "One source shuts off. Where does the smoke go?",
        23,
        weight="bold",
    )
    text(
        0.046,
        0.822,
        "Both forecasts start at frame 16. The source stops after frame 23. These views show frame 32.",
        13,
        label,
    )
    cmap = LinearSegmentedColormap.from_list(
        "alpha", ["#0e1f2e", "#31475d", "#7598aa", "#c9dddf", "#fff9e1"]
    )
    for j, t in enumerate(["Simulator", "Earlier model", "New model"]):
        text(0.046 + 0.195 * j, 0.754, t, 13, teal if j == 2 else white, weight="bold")
    text(0.68, 0.754, "Error across the whole volume", 13, weight="bold")
    text(0.681, 0.711, "Every dot is one scene, averaged", 11, label)
    text(0.681, 0.679, "over all 17 choices and 16 frames.", 11, label)
    with tempfile.TemporaryDirectory() as tmp:
        ref = score.build(Path(tmp))
        for row, sid in enumerate([130, 230]):
            raw = np.fromfile(a.root / f"{sid}-wait7/density.u16", "<u2").reshape(
                32, 32, 32, 32
            )
            cubes = [
                raw[-1],
                *(
                    score.forecasts(exe, w, raw[:16], sid >= 200, False)[7, 0]
                    for exe, w in [
                        (ref, score.BRANCHES / "weights/net-43.f32"),
                        (a.native, a.model),
                    ]
                ),
            ]
            for j, cube in enumerate(cubes):
                ax = fig.add_axes(
                    [0.046 + 0.195 * j, 0.456 - 0.326 * row, 0.184, 0.278]
                )
                alpha = 1 - np.exp(-0.35 * cube.sum(axis=1) / 65535)
                ax.imshow(
                    alpha,
                    origin="lower",
                    vmin=0,
                    vmax=0.9,
                    cmap=cmap,
                    interpolation="nearest",
                )
                ax.set_axis_off()
            text(
                0.046,
                0.421 - 0.326 * row,
                f"Scene {sid}    /    "
                + ("one source" if row == 0 else "four sources"),
                10,
                label,
            )
    ax = fig.add_axes([0.686, 0.215, 0.266, 0.418], facecolor="none")
    for k, name in enumerate(["reference", "candidate"]):
        d = (
            pd.read_csv(a.test / name / "accuracy.csv").groupby("sid").rollout_l1.mean()
            * 100
        )
        for j in range(2):
            y = 3 - j * 2 - k * 0.58
            x = d.iloc[10 * j : 10 * j + 10]
            c = teal if k else gold
            ax.scatter(
                x,
                y
                + np.linspace(-0.085, 0.085, len(x))[np.argsort(np.argsort(x.values))],
                color=c,
                s=26,
                alpha=0.82,
                edgecolors="none",
            )
            ax.vlines(x.mean(), y - 0.19, y + 0.19, color=white, linewidth=1.35)
            ax.text(
                1,
                y + 0.235,
                f"{'New' if k else 'Earlier'}     {x.mean():.2f}%",
                color=c,
                fontsize=10,
            )
        if not k:
            ax.text(1, 3.70, "ONE SOURCE", color=white, fontsize=10, weight="bold")
            ax.text(1, 1.70, "FOUR SOURCES", color=white, fontsize=10, weight="bold")
    ax.set_ylim(-0.1, 4.07)
    ax.set_xlim(0, 40)
    ax.set_xticks([0, 10, 20, 30, 40], labels=["0", "10%", "20%", "30%", "40%"])
    ax.set_yticks([])
    ax.tick_params(colors=label, length=0)
    ax.grid(axis="x", alpha=0.14)
    for sp in ax.spines.values():
        sp.set_visible(False)
    text(0.68, 0.146, "White marks show group means.", 11, label)
    text(0.68, 0.111, "Lower is better.", 11, label)
    text(
        0.046,
        0.037,
        "Front projections share one opacity scale. The chart measures relative absolute density error in 3D.",
        10,
        label,
    )
    fig.savefig(a.output)
    plt.close(fig)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    for name in ["native", "model", "test", "output"]:
        p.add_argument(name, type=Path)
    p.add_argument("--root", type=Path, default=Path("/tmp/prism-group-d"))
    plot(p.parse_args())
