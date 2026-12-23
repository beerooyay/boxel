"""Model choice by validation score only, with equal training budgets."""

from pathlib import Path
import json
import sys


def best(root, kind):
    candidates = [root / f"{kind}-{i}.json" for i in [41, 42, 43]]

    def score(p):
        scores = json.loads(p.read_text())
        assert scores[-1][0] == 1000
        return min(row[2] for row in scores)

    return min(candidates, key=score).stem


if __name__ == "__main__":
    print(best(Path(sys.argv[1]), sys.argv[2]))
