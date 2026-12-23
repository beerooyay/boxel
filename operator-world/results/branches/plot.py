"""Recreate the decision comparison directly from measured traces."""

from pathlib import Path
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import pandas as pd
import numpy as np

here = Path(__file__).resolve().parent
p = pd.read_csv(here / "plans.csv")
p = p.groupby(["sid", "bits"]).median().reset_index()
a = pd.read_csv(here / "accuracy.csv")
g = "#157666"
gold = "#b96b30"
navy = "#203346"
blue = "#3f719a"
grey = "#5e6c78"
plt.rcParams.update(
    {
        "font.family": "DejaVu Sans",
        "font.size": 10,
        "text.color": navy,
        "axes.labelcolor": grey,
        "ytick.color": grey,
        "xtick.color": grey,
    }
)
fig, ax = plt.subplots(1, 3, figsize=(16, 6.5), dpi=150)
fig.subplots_adjust(left=0.066, right=0.975, bottom=0.235, top=0.68, wspace=0.36)
fig.text(
    0.04,
    0.93,
    "RB LABS    /    PRISM      +      EXPERIMENTAL RESULTS",
    color=g,
    weight="bold",
    fontsize=10,
)
fig.text(
    0.04,
    0.848,
    "How much work does a different decision require?",
    fontsize=24,
    weight="bold",
)
fig.text(
    0.04,
    0.787,
    "17 possible shutoff times   •   16 steps ahead   •   10 unseen four-source scenes   •   32³ grid   •   Apple M4 Max, one CPU thread",
    fontsize=12,
    color=grey,
)
for q, title in zip(
    ax,
    [
        "Time for all 17 futures",
        "What happens to visibility?",
        "Cost of lower precision",
    ],
):
    q.set_title(title, weight="bold", loc="left", fontsize=14, pad=15)
    q.grid(axis="y", color="#e0e6e9", lw=0.8)
    q.set_axisbelow(True)
    q.spines[["left", "top", "right"]].set_visible(False)
    q.spines["bottom"].set_color("#c4d1d8")
    q.tick_params(length=0, pad=7)
ctrl = p.query("sid>=200 & bits==16")
vals = ctrl[["full_ms", "cone_ms", "exact_ms"]].values
q = ax[0]
for k, c in enumerate([navy, blue, g]):
    center = np.median(vals[:, k])
    q.bar(k, center, 0.66, color=c)
    q.text(
        k,
        center / 2,
        f"{center:.1f}",
        weight="bold",
        fontsize=13,
        ha="center",
        color="white",
        va="center",
    )
    q.scatter(
        k + np.linspace(-0.21, 0.21, 10),
        vals[:, k],
        s=19,
        c="white",
        edgecolors=c,
        zorder=5,
    )
q.set_ylim(0, 1.11 * vals.max())
q.set_xticks([0, 1, 2], ["Sparse\nrerun", "Fixed\ncone", "Rechecked\nchanges"])
q.set_ylabel("Milliseconds  /  median and individual scenes")
q = ax[1]
for model, col, text, style in [
    ("net-43-16", "opacity_true", "Mantaflow", navy),
    ("net-43-16", "opacity_pred", "Network", g),
    ("linear-16", "opacity_pred", "Fitted filter", gold),
]:
    t = a.query("sid>=200 & model==@model").pivot(
        index="delay", columns="sid", values=col
    )
    d = t.iloc[-1] - t
    q.plot(
        t.index,
        d.mean(axis=1),
        color=style,
        label=text,
        lw=2.5,
        ls="--" if text == "Fitted filter" else "-",
        marker="o",
        ms=3,
    )
q.set_xticks([0, 4, 8, 12, 16], ["Off now", "4", "8", "12", "On"])
q.legend(frameon=False, loc="best", fontsize=9)
q.set_ylabel("Mean drop in opacity versus always on")
q.set_xlabel("Extra steps before shutoff", labelpad=8)
q = ax[2]
bits = [16, 12, 10, 8]
for b in bits:
    speed = p.query("sid>=200 & bits==@b").exact_ms.median()
    m = "net-43-" + str(b)
    err = a.query("sid>=200 & model==@m").rollout_l1.mean() * 100
    q.scatter(speed, err, s=100, c=g if b == 16 else gold, zorder=4)
    q.annotate(
        f"{b} bits",
        xy=(speed, err),
        xytext=(6, 9),
        textcoords="offset points",
        weight="bold",
    )
q.set_ylim(17.5, 30)
q.set_xlim(
    p.query("sid>=200 & bits==8").exact_ms.median() - 1,
    p.query("sid>=200 & bits==16").exact_ms.median() + 2.5,
)
q.set_ylabel("Mean relative density error (%)")
q.set_xlabel("Milliseconds for all futures", labelpad=12)
fig.text(
    0.04,
    0.063,
    "All methods share the same prefix. Times include restoring the seed and building the common forecast. Opacity uses 27 local rays at the final step.",
    color=grey,
    fontsize=10,
)
fig.savefig(here / "timing.png")
