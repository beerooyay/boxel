"""Check identity and branch points of E without interpreting simulator outcomes."""

import argparse
import csv
from hashlib import sha256
import io
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
RESULTS = HERE.parents[1]
FRAME = 32**3 * 2
PRIOR = {
    "prism-smoke-branches": "branches/data.csv",
    "prism-decision-test": "branches/decision-data.csv",
    "prism-observers": "branches/observer-data.csv",
    "prism-fresh": "forecast/bakes/manifest.csv",
    "prism-more": "forecast/bakes/extras.csv",
    "prism-group-d": "forecast/bakes/group-d.csv",
}
HEADERS = ["sid", "source_sha256", "prefix_sha256", "observation_sha256"]
SIDS = {i + base for base in [140, 240] for i in range(60)}


def digest(data):
    return sha256(data).hexdigest()


def signature(data):
    # The source, the complete frame 1..16 prefix, and the three forecast input planes.
    assert len(data) == 32 * FRAME
    return (
        digest(data[:FRAME]),
        digest(data[: 16 * FRAME]),
        digest(data[:FRAME] + data[14 * FRAME : 16 * FRAME]),
    )


def priors(folder):
    records = {}
    total = 0
    for group, saved in PRIOR.items():
        with (RESULTS / saved).open() as f:
            for row in csv.DictReader(f):
                if "scene" in row:
                    label, check = row["scene"], row["sha256"]
                else:
                    label, check = f"{row['sid']}-{row['arm']}", row["density_sha256"]
                sid = int(label.split("-")[0])
                data = (folder / group / label / "density.u16").read_bytes()
                assert digest(data) == check, label
                sig = signature(data)
                assert records.setdefault(sid, sig) == sig, label
                total += 1
    assert len(records) == 192 and total == 1654
    text = io.StringIO()
    writer = csv.writer(text, lineterminator="\n")
    writer.writerow(HEADERS)
    writer.writerows([sid, *records[sid]] for sid in sorted(records))
    return text.getvalue().encode()


def audit(folder):
    with (HERE / "prior.csv").open() as f:
        prior = list(csv.reader(f))
    assert prior[0] == HEADERS and len(prior) == 193
    assert not SIDS.intersection(int(row[0]) for row in prior[1:])
    sources, prefixes, observations = seen = [
        set(col) for col in list(zip(*prior[1:]))[1:]
    ]
    assert all(len(col) == 192 for col in seen)
    manifest = folder / "manifest.csv"
    assert manifest.read_bytes() == (HERE / "group-e.csv").read_bytes()
    with manifest.open() as f:
        records = list(csv.DictReader(f))
    assert len(records) == 2040
    index = {(int(r["sid"]), r["arm"]): r for r in records}
    histories = set()

    def read(sid, arm, until):
        row = index.pop((sid, arm))
        assert row["split"] == "E" and int(row["on_frames"]) == until
        scene = folder / f"{sid}-{arm}"
        data = (scene / "density.u16").read_bytes()
        config = (scene / "config.json").read_bytes()
        assert digest(config) == row["config_sha256"]
        assert digest(data) == row["density_sha256"] and len(data) == 32 * FRAME
        assert row["density_sha256"] not in histories
        histories.add(row["density_sha256"])
        info = json.loads(config)
        assert info["sid"] == sid and info["arm"] == arm
        assert info["on"] == [1] * until + [0] * (32 - until)
        return data, info["emitters"]

    for sid in sorted(SIDS):
        keep, emitters = read(sid, "keep", 32)
        assert len(emitters) == (1 if sid < 200 else 4)
        if sid >= 200:
            assert [(x < 0, y < 0) for (x, y, _), *_ in emitters] == [
                (False, True),
                (True, False),
                (False, False),
                (True, True),
            ]
        for known, value in zip(seen, signature(keep), strict=True):
            assert value not in known, sid
            known.add(value)
        for d in range(16):
            until = 16 + d
            branch, config = read(sid, f"wait{d}" if d else "cut", until)
            assert config == emitters, sid
            first = until * FRAME
            assert branch[:first] == keep[:first], (sid, d)
            assert branch[first : first + FRAME] != keep[first : first + FRAME], (
                sid,
                d,
            )
    assert not index
    print(
        "Verified 120 E scenes, 60 per source count, 2,040 distinct histories and 1,920 exact branch points."
    )
    print(
        "E and prior scenes combined. Unique source, prefix and three-plane observation counts",
        len(sources),
        len(prefixes),
        len(observations),
    )


def main():
    if not __debug__:
        raise ValueError("Enable assertions for this audit")
    p = argparse.ArgumentParser()
    p.add_argument("root", type=Path, nargs="?")
    p.add_argument(
        "--prior-root", type=Path, help="Parent directory of all six older sets"
    )
    p.add_argument(
        "--write-prior",
        type=Path,
        help="Create a new digest manifest from archived scenes",
    )
    args = p.parse_args()
    if args.prior_root:
        data = priors(args.prior_root)
        if args.write_prior:
            with args.write_prior.open("xb") as out:
                out.write(data)
        else:
            assert (HERE / "prior.csv").read_bytes() == data
        print(
            "Verified 1,654 prior histories on 192 scenes against the archived digests."
        )
    if args.root:
        audit(args.root)
    elif not args.prior_root:
        p.error("supply the E data root or --prior-root")


if __name__ == "__main__":
    main()
