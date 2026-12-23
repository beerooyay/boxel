"""Plot the measured trade-off for the six fixed codec paths."""
from statistics import median
from collections import defaultdict
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.lines import Line2D
from zfp_summary import key, rows, ROOT, MODES

trials = defaultdict(list)
for r in rows("zfp_timing.csv"):
    trials[key(r), r["mode"]].append(float(r["decode_us"]) / int(r["bricks"]))

primary = rows("zfp.csv")
groups = [
    ("16 steps  ·  25 snapshots", "#007D74", [r for r in primary if r["scene"] != "mantaflow"]),
    ("Mantaflow  ·  4 frames", "#CD552E", [r for r in primary if r["scene"] == "mantaflow"]),
    ("32 steps  ·  25 snapshots", "#4059A9", rows("zfp_transfer.csv")),
]
labels = ["Prism", "ZFP  ·  reversible", "Zstd 1  ·  interleaved", "Zstd 1  ·  byte lanes",
          "Zstd 1  ·  delta + lanes", "Zstd 9  ·  delta + lanes"]
ink = "#152739"
muted = "#445B6C"
plt.rcParams.update({"font.family": ["Helvetica Neue", "DejaVu Sans"], "text.color": ink,
                     "xtick.color": muted, "ytick.color": ink})
fig = plt.figure(figsize=(13.4, 8.3), facecolor="#FBFBF8")
fig.text(.035, .942, "RB LABS     /     PRISM                                         EXACT INTEGER STATE      •      M4 MAX CPU", fontsize=11, weight="bold", color=muted)
fig.text(.035, .871, "Prism decodes faster. Byte lanes save more space.", fontsize=29, weight="bold")
fig.text(.036, .82, "54 snapshots    /    8,734 bricks    /    17,887,232 scalar positions    /    zero roundtrip mismatches",
         fontsize=14, color=muted)
for x, (label, color, _) in zip([.222, .465, .733], groups):
    fig.add_artist(Line2D([x, x+.022], [.759, .759], color=color, lw=5, transform=fig.transFigure))
    fig.text(x+.032, .759, label, color=ink, fontsize=12, va="center")

for side, (x, title, limit) in enumerate([(.22, "Decode time per brick  (µs)", 7.2), (.636, "Atlas size  (% of Prism)", 125)]):
    ax = fig.add_axes([x, .167, .336, .515], facecolor="none")
    ax.set_xlim(0, limit)
    ax.set_ylim(-.55,5.55)
    ax.set_title(title, loc="left", fontsize=15, weight="bold", pad=10)
    ax.set_xticks([0,2,4,6] if side == 0 else [0,25,50,75,100])
    ax.set_yticks(range(6), labels=labels[::-1] if side == 0 else [""]*6)
    ax.tick_params(axis="y", length=0, pad=12, labelsize=12)
    ax.tick_params(axis="x", length=0, pad=8, labelsize=11)
    ax.set_axisbelow(True)
    ax.grid(axis="x", color="#DDE4E4")
    for spine in ax.spines.values():
        spine.set_visible(False)
    for i, (mode, field) in enumerate(MODES.items()):
        y = 5-i
        for j, (_, color, data) in enumerate(groups):
            v = median(median(trials[key(r), mode]) if side == 0 else 100*int(r[field])/int(r["prism"]) for r in data)
            ypos = y + .224*(1-j)
            ax.barh(ypos, v, height=.166, color=color)
            ax.text(v + limit*.015, ypos, f"{v:.2f}" if side == 0 else f"{v:.1f}", va="center", fontsize=10, color=ink)
fig.text(.035, .072, "Lower is better on both axes. Medians across snapshots, with six timed serial passes per codec and snapshot.",
         color=muted, fontsize=11.5)
fig.text(.035, .039, "ZFP uses zero-preserving promotion. Timing includes conversion to interleaved u16 and excludes GPU work.",
         color=muted, fontsize=11.5)
fig.savefig(ROOT / "zfp.png", dpi=160)
