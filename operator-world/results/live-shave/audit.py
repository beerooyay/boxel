"""Rebuild the benchmark summary and optional figure from the raw trace."""
import argparse
import collections
import csv
import math
from pathlib import Path

HERE = Path(__file__).parent


def percentile(rows, field, fraction):
    values = sorted(float(row[field]) for row in rows)
    return values[math.ceil(fraction * len(values)) - 1]


def audit():
    grouped = collections.defaultdict(list)
    with (HERE / "timings.csv").open() as stream:
        for row in csv.DictReader(stream):
            grouped[row["class"], row["goal"], row["mode"]].append(row)
    assert len(grouped) == 16
    for key, rows in grouped.items():
        assert len(rows) == 1024 and len({row["seed"] for row in rows}) == 1024
        assert all(float(row["query_us"]) < 1000 for row in rows)
        zero = sum(int(row["exact_updates"]) == 0 for row in rows)
        leaves = sum(int(row["left"]) for row in rows) / len(rows)
        print(*key, f"zero={zero}", f"mean_survivors={leaves:.3f}",
              f"median_us={percentile(rows, 'query_us', .5):.3f}",
              f"p95_us={percentile(rows, 'query_us', .95):.3f}",
              f"max_us={percentile(rows, 'query_us', 1):.3f}",
              f"exact_p95_us={percentile(rows, 'exact_us', .95):.3f}")
    return grouped


def figure(groups, path):
    import matplotlib.pyplot as plt

    labels = [("moderate", "sweep"), ("wide", "sweep"),
              ("moderate", "near_tie"), ("wide", "near_tie")]
    fig, axes = plt.subplots(1, 2, figsize=(7.45, 2.65), sharey=True)
    ticks = [0, 1, 2, 3]
    for label, field, percentile_level, color, shift in [
        ("Exact replay", "exact_us", .5, "#697789", -.16),
        ("Ray bound + fallback", "query_us", .5, "#007688", .16),
    ]:
        means = [percentile(groups[(*key, "ray7")], field, percentile_level) for key in labels]
        tails = [percentile(groups[(*key, "ray7")], field, .95) for key in labels]
        axes[0].barh([i + shift for i in ticks], means, height=.29, color=color, label=label)
        axes[0].scatter(tails, [i + shift for i in ticks], color=color, s=18, marker="D", zorder=3)
    axes[0].set(yticks=ticks, yticklabels=["Moderate sweep", "Wide sweep", "Moderate near tie", "Wide near tie"],
                xlabel="Latency (µs), bar = median, diamond = p95", xlim=(0, 117))
    axes[0].invert_yaxis()
    axes[0].legend(loc="upper center", bbox_to_anchor=(.52, 1.20), fontsize=7, frameon=False, ncol=2)
    zeroes = [sum(int(row["exact_updates"]) == 0 for row in groups[(*key, "ray7")]) / 10.24 for key in labels]
    bars = axes[1].barh(ticks, zeroes, height=.46, color="#007688")
    axes[1].bar_label(bars, fmt="%.1f%%", padding=3, fontsize=8)
    axes[1].set(xlabel="Queries with zero exact updates", xlim=(0, 116), xticks=[0, 25, 50, 75, 100])
    for ax in axes:
        ax.spines[["top", "right"]].set_visible(False)
        ax.tick_params(labelsize=8)
        ax.xaxis.label.set_fontsize(8)
    fig.tight_layout(pad=.8)
    fig.savefig(path, bbox_inches="tight")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--figure", type=Path)
    args = parser.parse_args()
    results = audit()
    if args.figure:
        figure(results, args.figure)
