"""Generate fresh paired histories, extra actions or independent Group D scenes."""

from concurrent.futures import ThreadPoolExecutor
import argparse
import csv
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import time

BAKE = Path(__file__).resolve().parents[2] / "branches" / "bake.py"
BLENDER = os.getenv("BLENDER", "/Applications/Blender.app/Contents/MacOS/Blender")
parser = argparse.ArgumentParser()
parser.add_argument("root", type=Path)
mode = parser.add_mutually_exclusive_group()
mode.add_argument("--group-d", action="store_true")
mode.add_argument("--extras-from", type=Path, metavar="PAIRED_FOLDER")
args = parser.parse_args()
ROOT = args.root.resolve()
PAIRED = args.extras_from.resolve() if args.extras_from else ROOT
if args.extras_from:
    assert PAIRED != ROOT
    assert (PAIRED / "manifest.csv").read_bytes() == Path(__file__).with_name(
        "manifest.csv"
    ).read_bytes()
STAGE = ROOT / "staging"
STAGE.mkdir(parents=True, exist_ok=True)
FRAME = 2 * 32**3


def schedules():
    if args.group_d:
        for i in range(10):
            for base in (130, 230):
                for arm in ["keep", "cut", *(f"wait{n}" for n in range(1, 16))]:
                    yield "D", base + i, arm
        return
    for i in [0, *range(40, 45), *range(1, 40)]:
        split = "dev" if i >= 40 else "train"
        for base in (40, 300):
            if args.extras_from:
                arm = (
                    "wait7"
                    if split == "dev"
                    else "cut"
                    if i % 2
                    else f"wait{1 + (i // 2 + 7) % 15}"
                )
            else:
                arm = (
                    "cut"
                    if split == "dev" or i % 2 == 0
                    else f"wait{1 + (i // 2) % 15}"
                )
                yield split, base + i, "keep"
            yield split, base + i, arm


def build(job):
    split, sid, arm = job
    name = f"{sid}-{arm}"
    dest = ROOT / name
    log = ROOT / (name + ".log")
    stage = STAGE / name
    if not dest.is_dir():
        if not stage.exists():
            with log.open("w") as out:
                subprocess.run(
                    [
                        BLENDER,
                        "-b",
                        "-t",
                        "1",
                        "--python-exit-code",
                        "1",
                        "--python",
                        str(BAKE),
                        "--",
                        str(STAGE),
                        str(sid),
                        arm,
                    ],
                    stdout=out,
                    stderr=subprocess.STDOUT,
                    check=True,
                    env=dict(os.environ, OMP_NUM_THREADS="1"),
                )
        assert any(
            line.startswith(f"OK {sid} {arm} ") for line in log.read_text().splitlines()
        )
        for extra in ["cache", "smoke.blend"]:
            path = stage / extra
            if path.is_dir():
                shutil.rmtree(path)
            elif path.is_file():
                path.unlink()
        stage.rename(dest)
    info = (dest / "config.json").read_bytes()
    config = json.loads(info)
    densities = (dest / "density.u16").read_bytes()
    n = 32 if arm == "keep" else (16 if arm == "cut" else 16 + int(arm[4:]))
    assert config["sid"] == sid and config["arm"] == arm
    assert len(config["emitters"]) == (1 if sid < 200 else 4)
    assert config["on"] == [1] * n + [0] * (32 - n)
    assert len(densities) == 32 * FRAME
    return (
        split,
        sid,
        arm,
        n,
        hashlib.sha256(densities).hexdigest(),
        hashlib.sha256(info).hexdigest(),
    )


def publish(rows):
    target = ROOT / "manifest.csv"
    tmp = ROOT / ".manifest-tmp"
    with tmp.open("w", newline="") as out:
        writer = csv.writer(out, lineterminator="\n")
        writer.writerow(
            ["split", "sid", "arm", "on_frames", "density_sha256", "config_sha256"]
        )
        writer.writerows(rows)
    tmp.replace(target)


start = time.monotonic()
rows = []
with ThreadPoolExecutor(max_workers=4) as pool:
    results = pool.map(build, schedules())
    for first in results:
        split, sid, arm = first[:3]
        a = (PAIRED / f"{sid}-keep/density.u16").read_bytes()
        if args.extras_from:
            branches = [first]
        else:
            assert arm == "keep"
            rows.append(first)
            branches = [next(results) for _ in range(16 if args.group_d else 1)]
        for branch in branches:
            _, _, arm, n = branch[:4]
            assert branch[:2] == (split, sid)
            b = (ROOT / f"{sid}-{arm}/density.u16").read_bytes()
            assert a[: n * FRAME] == b[: n * FRAME]
            assert a[n * FRAME : (n + 1) * FRAME] != b[n * FRAME : (n + 1) * FRAME]
            rows.append(branch)
        publish(rows)
        print(
            len(rows), split, sid, arm, round(time.monotonic() - start, 2), flush=True
        )
assert len(rows) == (340 if args.group_d else 90 if args.extras_from else 180)
