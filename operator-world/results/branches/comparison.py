"""Plot matched costs and controller error from the two fresh evaluations."""

from pathlib import Path
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import pandas as pd
import numpy as np

base = Path(__file__).resolve().parent
ink, green, fog, amber = "#182e40", "#137a68", "#57748a", "#ae5b24"
q = pd.read_csv(base / "sight-times.csv")
times = q[q.sid >= 210].groupby(["method", "sliced", "sid"]).ms.median()
obs = pd.read_csv(base / "observers.csv").groupby(["model", "sid"]).error.mean()
fig = plt.figure(figsize=(14, 6.5), dpi=150)
fig.text(
    0.04,
    0.92,
    "RB LABS     /     PRISM     +     LEARNED 3D DYNAMICS",
    fontsize=10,
    weight="bold",
    color=green,
)
fig.text(
    0.04,
    0.82,
    "Faster forecasts. Do they change the decision?",
    fontsize=23,
    weight="bold",
    color=ink,
)
panels = [
    (
        0.04,
        "How long to evaluate 17 futures?",
        "Four emitters   /   10 scenes   /   median milliseconds",
        [
            "Sparse rerun",
            "Backward only",
            "Forward only",
            "Both cones",
            "Both + recheck",
        ],
        [
            times.loc[k].values
            for k in [
                ("Full", False),
                ("Full", True),
                ("Exact", False),
                ("Cone", True),
                ("Exact", True),
            ]
        ],
        [ink, fog, fog, fog, green],
        130,
        1,
    ),
    (
        0.53,
        "How close did we get to the requested view?",
        "Nine views   /   20 new scenes   /   mean opacity miss × 100",
        [
            "Best possible",
            "Direct fit",
            "Fit + forecast",
            "Fixed schedule",
            "Forecast alone",
        ],
        [
            100 * obs.loc[k].values
            for k in ["oracle", "direct", "augmented", "lookup", "net-43-16"]
        ],
        [fog, ink, green, fog, amber],
        7.7,
        2,
    ),
]
for left, title, subtitle, names, data, colors, limit, digits in panels:
    fig.text(left, 0.71, title, fontsize=13, weight="bold", color=ink)
    fig.text(left, 0.665, subtitle, fontsize=10, color=fog)
    ax = fig.add_axes([left + 0.115, 0.21, 0.325, 0.42])
    y = np.arange(5)[::-1]
    values = [(np.median(v) if digits == 1 else np.mean(v)) for v in data]
    ax.barh(y, values, color=colors, height=0.62)
    for i, v in enumerate(values):
        ax.text(
            v + limit * 0.018,
            y[i],
            f"{v:.{digits}f}",
            va="center",
            fontweight="bold",
            fontsize=11,
            color=colors[i],
        )
    ax.set_xlim(0, limit)
    ax.set_yticks(y, names)
    ax.set_xticks(np.arange(0, limit, 30 if digits == 1 else 2))
    ax.tick_params(length=0, pad=8, colors=ink)
    ax.set_axisbelow(True)
    ax.grid(axis="x", color="#e5ecef")
    for spine in ax.spines.values():
        spine.set_visible(False)
fig.text(
    0.04,
    0.082,
    "Every queried density matched the sparse network rerun. Timings include the shared forecast and optical scoring on one M4 Max CPU thread.",
    fontsize=10,
    color=ink,
)
fig.text(
    0.04,
    0.042,
    "The controller test used 720 requests. Adding a forecast to the direct fit changed mean error by 0.19%, with uncertainty spanning zero.",
    fontsize=10,
    color=ink,
)
fig.savefig(base / "comparison.png", facecolor="white")
