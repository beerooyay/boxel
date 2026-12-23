"""Generate the research comparison from the recorded 720p and external tests."""

from pathlib import Path
import csv
import statistics as stats
import matplotlib.pyplot as plt
from PIL import Image

root = Path(__file__).parent


def rows(name):
    with (root / name).open() as file:
        return list(csv.DictReader(file))


smoke = rows("mantaflow-codecs.csv")
smoke.sort(key=lambda r: int(r["seed"]))
metal = rows("metal-720p.csv")
colors = {
    "native": "#8c9cab",
    "prism": "#6adfca",
    "cached": "#6adfca",
    "zstd1_best": "#cb9b73",
    "lz4_best": "#bdc9d5",
}
bg = "#0d151e"
fg = "#f1f5f7"
muted = "#b5c3ce"
plt.rcParams.update(
    {
        "font.family": "DejaVu Sans",
        "font.size": 11,
        "text.color": fg,
        "axes.labelcolor": muted,
        "axes.edgecolor": "#435566",
        "xtick.color": muted,
        "ytick.color": muted,
    }
)
fig = plt.figure(figsize=(16, 10), facecolor=bg)
fig.text(0.04, 0.952, "PRISM", fontsize=35, fontweight="bold", color="#6adfca")
fig.text(0.04, 0.903, "Exact physical world memory", fontsize=24, fontweight="bold")
fig.text(
    0.04,
    0.865,
    "RB Labs   •   Experimental results   •   23 December 2026   •   Apple M4 Max",
    fontsize=12,
    color=muted,
)

for left, filename, title, subtitle in [
    (0.04, "thin-native.png", "Native sparse atlas", "374,784 B median upload"),
    (
        0.525,
        "thin-cached.png",
        "Exact compact atlas + GPU cache",
        "86,148 B median upload",
    ),
]:
    ax = fig.add_axes([left, 0.52, 0.435, 0.30])
    ax.imshow(Image.open(root / filename))
    ax.axis("off")
    fig.text(left, 0.487, title, fontsize=15, fontweight="bold")
    fig.text(left, 0.46, subtitle, color=muted, fontsize=11)
fig.text(
    0.5,
    0.43,
    "720p • 0 differing pixels across 192 matched cached renderings",
    ha="center",
    fontsize=13,
    color="#6adfca",
    fontweight="bold",
)

ax = fig.add_axes([0.07, 0.105, 0.40, 0.25], facecolor=bg)
x = list(range(len(smoke)))
w = 0.24
for j, (key, label) in enumerate(
    [("native", "Native"), ("prism", "Prism"), ("zstd1_best", "Zstd 1")]
):
    ax.bar(
        [v + (j - 1) * w for v in x],
        [int(r[key]) / 1024 for r in smoke],
        width=w,
        color=colors[key],
        label=label,
    )
ax.set_xticks(x, [f"Frame {r['seed']}" for r in smoke])
ax.set_ylabel("Camera-window storage (KiB)")
ax.set_title(
    "Independent Mantaflow smoke", loc="left", color=fg, fontweight="bold", pad=12
)
ax.grid(axis="y", alpha=0.15)
ax.set_axisbelow(True)
ax.legend(
    loc="upper right", facecolor=bg, edgecolor="#435566", labelcolor=fg, fontsize=9
)
ax.spines[["top", "right"]].set_visible(False)

ax = fig.add_axes([0.57, 0.105, 0.38, 0.25], facecolor=bg)
gpu_scenes = ["local", "busy", "thin"]
for j, (mode, label) in enumerate([("native", "Native"), ("cached", "Prism cached")]):
    med = []
    for scene in gpu_scenes:
        selected = [
            r
            for r in metal
            if r["scene"] == scene
            and r["mode"] == mode
            and r["quality"] == "0"
            and int(r["frame"]) >= 5
        ]
        med.append(
            stats.median(
                sum(float(r[k]) for k in ("wall_ms", "step_ms", "stage_ms"))
                for r in selected
            )
        )
    ax.bar(
        [i + (j - 0.5) * 0.32 for i in range(3)],
        med,
        width=0.32,
        color=colors[mode],
        label=label,
    )
ax.set_xticks(range(3), ["Local", "Busy", "Thin"])
ax.set_ylabel("Complete offscreen frame (ms)")
ax.set_title(
    "720p, full-resolution volume", loc="left", color=fg, fontweight="bold", pad=12
)
ax.axhline(16.67, color="#cb9b73", lw=1.0, linestyle="--")
ax.set_ylim(0, 18)
ax.text(
    2.47, 16.8, "60 Hz budget", ha="right", va="bottom", color="#cb9b73", fontsize=9
)
ax.grid(axis="y", alpha=0.15)
ax.set_axisbelow(True)
ax.legend(
    loc="upper left", facecolor=bg, edgecolor="#435566", labelcolor=fg, fontsize=9
)
ax.spines[["top", "right"]].set_visible(False)
fig.text(
    0.04,
    0.028,
    "Exact after declared 16-bit quantization. Includes sparse simulation, staging, GPU rendering and readback; excludes game logic and display. Cached decoding uses an active-window working buffer.",
    color=muted,
    fontsize=10,
)
fig.savefig(root / "prism-evidence.png", dpi=155, facecolor=bg)
