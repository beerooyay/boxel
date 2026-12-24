"""Regenerate the paper's latency and work figure from recorded data."""
import csv
from pathlib import Path
import matplotlib.pyplot as plt

root = Path(__file__).parent
with (root / "summary.csv").open() as stream:
    rows = list(csv.DictReader(stream))
fig, (latency, work) = plt.subplots(1, 2, figsize=(7.5, 2.55), width_ratios=[1.8, 1])
colors = {"wave": "#246c85", "transport": "#994c23"}
for rule, color in colors.items():
    data = [row for row in rows if row["rule"] == rule]
    for name, style in [("p95_us", "-"), ("independent_p95_us", "--")]:
        latency.plot(range(len(data)), [float(row[name]) / 1000 for row in data],
                     style, marker="o", ms=3, color=color,
                     label=rule.capitalize() if style == "-" else None)
latency.axhline(1, color="#454545", lw=.7, alpha=.6)
latency.text(.13, 1.07, "1 ms", fontsize=8, color="#454545")
latency.set(xticks=range(4), xticklabels=["40³", "256³", "2,048³", "8,192³"],
            xlabel="Addressable grid", ylabel="Request p95 (ms)", ylim=(0, 3.25))
latency.legend(frameon=False, fontsize=8, loc="center right")
counts = [int(rows[0][k]) for k in ("independent_updates", "merged_updates")]
bars = work.barh(["Separate", "Shared"], counts, color=["#78919b", "#246c85"])
work.invert_yaxis()
work.bar_label(bars, labels=[f"{n:,}" for n in counts], padding=3, fontsize=8)
work.set(xlim=(0, 565000), xlabel="Cell updates per request", xticks=[0,200000,400000],
         xticklabels=["0","200k","400k"])
for axes in (latency, work):
    axes.spines[["top", "right"]].set_visible(False)
    axes.tick_params(labelsize=8)
fig.tight_layout(pad=.7)
fig.savefig(root / "query-results.pdf", bbox_inches="tight")
