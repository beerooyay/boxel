"""Compute the entire grid independently. Plot the first certifying history per site."""

from pathlib import Path
import sys
import numpy as np
import pandas as pd
import matplotlib as mpl

mpl.use("Agg")
from matplotlib import pyplot as plt
from matplotlib.colors import LinearSegmentedColormap, ListedColormap

root = Path(__file__).resolve().parent
n, h, threshold = 512, 256, 45875
path = Path(sys.argv[1]) / "rain.bin"
assert tuple(np.fromfile(path, "<u4", count=3)) == (n * n, h, 4)
offset = 12 + 256 * 4
start = (
    np.fromfile(path, "<u2", count=n * n * 6, offset=offset)
    .reshape(n, n, 6)[:, :, 0]
    .astype(np.int32)
)
forcing = np.memmap(path, "<u2", mode="r", offset=offset + n * n * 12, shape=(h, n, n))


def replay(x, depth, gain):
    for f in forcing[:depth][::-1]:
        around = sum(np.roll(x, shift, axis) for shift in (1, -1) for axis in (0, 1))
        x = (gain - 64) * x + 16 * around + 32 * (f.astype(np.int32) - 12000)
        x = np.clip(x >> 8, 0, 65535)
    return x


def compute(gain):
    exact = replay(start, h, gain)
    low, high = np.zeros_like(start), np.full_like(start, 65535)
    depth = np.full_like(start, h)
    for d in [4, 8, 16, 32, 64, 128]:
        lower = replay(np.zeros_like(start), d, gain)
        upper = replay(np.full_like(start, 65535), d, gain)
        assert (
            (low <= lower) & (lower <= exact) & (exact <= upper) & (upper <= high)
        ).all()
        low, high = lower, upper
        decisive = (low >= threshold) | (high < threshold)
        assert ((low[decisive] >= threshold) == (exact[decisive] >= threshold)).all()
        depth[(depth == h) & decisive] = d
    rows = pd.read_csv(root / "bridge.csv").query("gain == @gain and tie == 0")
    assert len(rows) == rows.site.nunique() == 256
    assert (exact.ravel()[rows.site.to_numpy()] == rows.truth).all() and (
        depth.ravel()[rows.site.to_numpy()] == rows.depth
    ).all()
    print(
        gain,
        "histogram",
        dict(zip(*[v.tolist() for v in np.unique(depth, return_counts=True)])),
        "wet",
        int((exact >= threshold).sum()),
    )
    return exact, depth


def plot(x, depth):
    fg, muted, bg = "#eff5f6", "#a2b3bf", "#09121b"
    fig = plt.figure(figsize=(13.0, 7.9), dpi=150, facecolor=bg)

    def label(x, y, s, size, color=fg, weight="normal", align="left"):
        fig.text(x, y, s, ha=align, color=color, fontsize=size, fontweight=weight)

    label(
        0.04,
        0.944,
        "RB LABS     /     PRISM                                       CERTIFIED LOCALITY",
        10,
        "#70e5cb",
        "bold",
    )
    label(0.96, 0.944, "512 × 512    /    18 RAIN FRONTS", 10, muted, "bold", "right")
    label(
        0.04,
        0.861,
        "How far back does a wet or dry decision have to look?",
        23,
        fg,
        "bold",
    )
    label(
        0.04,
        0.812,
        "Each cell exchanges moisture with four neighbors. Both maps use the same 256 ticks of rain.",
        13,
        muted,
    )
    palette = [
        "#152a43",
        "#225879",
        "#238c94",
        "#76dbb8",
        "#ffe593",
        "#fa8051",
        "#ea3e70",
    ]
    color = LinearSegmentedColormap.from_list(
        "moist",
        ["#261e29", "#834f42", "#d69669", "#eed59f", "#569c9e", "#1a637c", "#103259"],
    )
    for j, left in enumerate([0.04, 0.522]):
        label(
            left,
            0.746,
            ["01    Final moisture", "02    First conclusive history length"][j],
            14,
            fg,
            "bold",
        )
        ax = fig.add_axes([left, 0.20, 0.442, 0.517])
        if not j:
            ax.imshow(x, cmap=color, vmin=0, vmax=55000, interpolation="nearest")
            ax.contour(x, levels=[threshold - 0.5], colors="#f7fffe", linewidths=0.95)
        else:
            ax.imshow(
                np.log2(depth) - 2,
                cmap=ListedColormap(palette),
                vmin=-0.5,
                vmax=6.5,
                interpolation="nearest",
            )
        ax.set_axis_off()
    label(0.261, 0.156, "White line marks the 70% threshold", 11, muted, align="center")
    for k, c in enumerate(palette):
        pos = 0.533 + k * 0.063
        fig.patches.append(
            mpl.patches.Rectangle(
                (pos, 0.154), 0.012, 0.019, transform=fig.transFigure, facecolor=c
            )
        )
        label(pos + 0.016, 0.155, str(4 << k), 10)
    label(
        0.04,
        0.076,
        f"{(depth <= 16).mean():.1%} of sites settled within 16 ticks.  {(depth > 32).mean():.2%} needed more than 32.",
        15,
        fg,
        "bold",
    )
    label(
        0.04,
        0.031,
        "All 262,144 flags agree with full replay.  Synthetic field   /   gain 224 of 256   /   doubled history at each refinement",
        10,
        muted,
    )
    fig.savefig(root / "history.png")
    plt.close(fig)


for g in (224, 248, 256):
    state, depths = compute(g)
    if g == 224:
        plot(state, depths)
