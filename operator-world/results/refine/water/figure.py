"""Plot the first correction in the held-out water decision trace."""

import csv
from pathlib import Path
import sys

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

root = Path(__file__).absolute().parent
with (root / "decisions.csv").open() as f:
    row = next(r for r in csv.DictReader(f) if r["ridge_pick"] != r["oracle"])
r = {k: int(v) for k, v in row.items()}
goal = r["target_q"] / 2**32
delays = np.arange(17)
truth = np.array([r[f"height{i}"] for i in delays]) / 2**32
raw = truth + (r["ridge_lo"] - r["height0"]) / 2**32
low = truth + (r["hybrid_lo"] - r["height0"]) / 2**32
high = truth + (r["hybrid_hi"] - r["height0"]) / 2**32
proposal, winner = r["ridge_pick"], r["oracle"]
assert (proposal, winner) == (9, 7)
bg, fg, ink = "#09131c", "#edf6f7", "#a7bcc7"
teal, gold, gray = "#72ead0", "#ffb574", "#243744"
fig = plt.figure(figsize=(12.8, 6.8), dpi=145, facecolor=bg)


def text(x, y, s, size=12, color=fg, bold=False, align="left"):
    fig.text(
        x,
        y,
        s,
        fontsize=size,
        color=color,
        ha=align,
        fontweight="bold" if bold else "normal",
    )


text(
    0.052,
    0.924,
    "RB LABS    /    PRISM                           WATER WAVES",
    11,
    teal,
    True,
)
text(
    0.95,
    0.924,
    f"FIRST CORRECTED DECISION     /     SCENE {r['sid']}",
    10,
    ink,
    True,
    "right",
)
text(0.05, 0.826, "When should we shut off the water?", 24, fg, True)
text(
    0.052,
    0.766,
    "Choose the shutoff time that brings the gauge closest to its target after 16 ticks.",
    13,
    ink,
)


def axis(x, w):
    a = fig.add_axes([x, 0.225, w, 0.375], facecolor=bg)
    a.tick_params(colors=ink, labelsize=10, length=0, pad=7)
    for sp in a.spines.values():
        sp.set_visible(False)
    a.set_axisbelow(True)
    a.grid(axis="y", color=gray)
    a.axhline(goal, color=fg, ls=(0, (4, 4)), lw=1.1)
    a.set_xlabel("Shutoff time in ticks", color=ink, labelpad=9)
    return a


text(0.052, 0.657, "01     The model picks tick 9", 14, gold, True)
text(0.56, 0.657, "02     A closer check certifies tick 7", 14, teal, True)
a = axis(0.093, 0.377)
a.set_ylabel("Final gauge height", color=ink, labelpad=9)
a.set(xticks=delays[::2], xlim=(-0.4, 16.4), ylim=(-50, 540))
a.plot(delays, truth, color=teal, marker="o", lw=2, ms=4)
a.plot(delays, raw, color=gold, marker="o", lw=2, ms=4)
a.plot(proposal, raw[proposal], "o", color=gold, mec=fg, ms=10)
a.text(0, goal + 20, f"Target  {goal:.1f}", color=fg)
a.text(0.9, 442, "Full simulation", color=teal, fontweight="bold")
a.text(12, 92, "Estimate", color=gold, fontweight="bold")
a.annotate(
    "", xy=(5, truth[5]), xytext=(3, 423), arrowprops=dict(arrowstyle="-", color=teal)
)
a.annotate(
    "",
    xy=(11, raw[11]),
    xytext=(13.5, 128),
    arrowprops=dict(arrowstyle="-", color=gold),
)
b = axis(0.598, 0.349)
b.set(
    xticks=[6, 7, 8, 9],
    xlim=(5.55, 9.45),
    ylim=(177, 311),
    yticks=[180, 210, 240, 270, 300],
)
for d in [6, 7, 8, 9]:
    c = teal if d == winner else ink
    b.vlines(d, low[d], high[d], color=c, lw=5)
    b.scatter(d, truth[d], s=50, c=c, edgecolors=bg, zorder=4)
b.text(8.45, goal + 5, "Target", color=fg)
b.text(5.78, 291, "Possible heights after refinement", color=ink)
text(
    0.052,
    0.064,
    f"Closing at tick 7 gives a final height of {truth[7]:.1f}. Prism only needs to narrow the height to {low[7]:.1f}–{high[7]:.1f} to settle this decision.",
    11,
    fg,
)
fig.savefig(Path(sys.argv[1]) if len(sys.argv) > 1 else root / "probe.png")
