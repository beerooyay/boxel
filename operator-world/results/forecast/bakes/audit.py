"""Check held-out scene isolation, exact branch points and byte-level bake identity."""

from collections import Counter
import argparse
import csv
from hashlib import sha256
import json
from pathlib import Path

import numpy as np

parser = argparse.ArgumentParser()
parser.add_argument("root", type=Path)
mode = parser.add_mutually_exclusive_group()
mode.add_argument("--group-d", action="store_true")
mode.add_argument("--extras-from", type=Path, metavar="PAIRED_FOLDER")
args = parser.parse_args()
root = args.root
manifest = root / "manifest.csv"
reference = Path(__file__).with_name(
    "group-d.csv"
    if args.group_d
    else "extras.csv"
    if args.extras_from
    else "manifest.csv"
)
assert manifest.read_bytes() == reference.read_bytes()
with manifest.open() as f:
    rows = list(csv.DictReader(f))
expected = (
    {*range(130, 140), *range(230, 240)}
    if args.group_d
    else {*range(40, 85), *range(300, 345)}
)
if args.extras_from:
    paired = args.extras_from / "manifest.csv"
    assert paired.read_bytes() == Path(__file__).with_name("manifest.csv").read_bytes()
    with paired.open() as f:
        original = list(csv.DictReader(f))
    assert len(original) == 2 * len(rows)
    rows = [
        item
        for i, extra in enumerate(rows)
        for item in (original[2 * i], original[2 * i + 1], extra)
    ]
stride = 17 if args.group_d else 3 if args.extras_from else 2
assert {int(row["sid"]) for row in rows} == expected and len(rows) == stride * len(
    expected
)
prefixes = set()
groups = Counter()
histories = set()


def load(row, folder=root):
    d = folder / f"{row['sid']}-{row['arm']}"
    data = (d / "density.u16").read_bytes()
    cfg = (d / "config.json").read_bytes()
    assert sha256(data).hexdigest() == row["density_sha256"]
    assert sha256(cfg).hexdigest() == row["config_sha256"]
    assert row["density_sha256"] not in histories
    histories.add(row["density_sha256"])
    scene = json.loads(cfg)
    assert scene["sid"] == int(row["sid"])
    assert scene["arm"] == row["arm"]
    assert scene["on"] == [int(t < int(row["on_frames"])) for t in range(32)]
    frames = np.frombuffer(data, dtype="<u2").reshape(32, 32, 32, 32)
    return scene, frames


for i in range(0, len(rows), stride):
    a = rows[i]
    sid = int(a["sid"])
    index = sid - (300 if sid >= 300 else 40)
    split = "D" if args.group_d else "train" if index < 40 else "dev"
    assert a["split"] == split
    assert a["arm"] == "keep" and a["on_frames"] == "32"
    left, plain = load(a, args.extras_from or root)
    n = 1 if sid < 200 else 4
    assert len(left["emitters"]) == n
    digest = sha256(plain[:16]).digest()
    assert digest not in prefixes
    prefixes.add(digest)
    if args.group_d:
        delays = range(16)
    else:
        delays = [0 if split == "dev" or index % 2 == 0 else 1 + (index // 2) % 15]
        if args.extras_from:
            delays.append(
                7 if split == "dev" else 0 if index % 2 else 1 + ((index // 2 + 7) % 15)
            )
    for j, delay in enumerate(delays, 1):
        b = rows[i + j]
        arm = "cut" if delay == 0 else f"wait{delay}"
        assert b["sid"] == a["sid"] and b["split"] == split and b["arm"] == arm
        until = 16 + delay
        assert until == int(b["on_frames"])
        right, branch = load(
            b, args.extras_from if args.extras_from and j == 1 else root
        )
        assert left["emitters"] == right["emitters"]
        assert np.array_equal(plain[:until], branch[:until])
        assert np.any(plain[until] != branch[until])
    if n == 4:
        # On four-emitter histories only the low x/low y emitter switches.
        assert np.all(np.sum(plain[0].reshape(32, 2, 16, 2, 16), axis=(0, 2, 4)) > 0)
        assert [x < 0 and y < 0 for (x, y, z), *_ in left["emitters"]] == [
            False,
            False,
            False,
            True,
        ]
    groups[split, n] += 1
if args.group_d:
    assert groups == {("D", 1): 10, ("D", 4): 10}
else:
    assert groups == {("train", 1): 40, ("train", 4): 40, ("dev", 1): 5, ("dev", 4): 5}
print(
    "Verified",
    len(histories),
    "distinct histories and",
    len(prefixes),
    "distinct initial states.",
)
print("Seeds by split and source count", dict(groups))
