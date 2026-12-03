"""Check the native 13-second-per-species spring review at 30 and 60 Hz."""
import argparse
from collections import defaultdict
from dataclasses import dataclass
from itertools import groupby
from pathlib import Path

import numpy as np


@dataclass
class Frame:
    species: str
    mode: str
    phase: float
    charge: float
    power: float
    speed: float
    height: float
    blend: float


def check_replay(path, hz):
    frames = {}
    joints = defaultdict(dict)
    pads = defaultdict(dict)
    for line in path.read_text().splitlines():
        _, marker, payload = line.partition("TARN_SPRING")
        if not marker:
            continue
        kind, number, *values = payload.split(" ")
        f = int(number)
        if kind == "_JOINT":
            joints[f][values[0]] = np.array(values[1:], float)
        elif kind == "_PAD":
            paw, stance, lower_sole, _ = values
            pads[f][int(paw)] = (int(stance), float(lower_sole))
        elif kind == "":
            frames[f] = Frame(*values[:2], *map(float, values[2:]))

    species = ("Rivergale", "Bracken", "Pandan", "Ajax")
    assert sorted(frames) == list(range(13 * hz * len(species))), "incomplete replay"
    results = {}
    for index, name in enumerate(species):
        segment = range(index * 13 * hz, (index + 1) * 13 * hz)
        assert all(frames[f].species == name and len(pads[f]) == 4 for f in segment), name
        changes = [(f, frames[f - 1].mode, frames[f].mode) for f in segment[1:]
                   if frames[f].mode != frames[f - 1].mode]
        for pair in (("Walk", "Trot"), ("Trot", "Canter"), ("Canter", "Bound")):
            entry = next(f for f, old, new in changes if (old, new) == pair)
            for joint in ("Chest", "Head"):
                step = np.linalg.norm(joints[entry][joint] - joints[entry - 1][joint])
                assert step < 90. / hz, (name, pair, joint, "entry discontinuity", step)
        # A shared translation could move every joint without articulating the trunk.
        for mode in ("Walk", "Trot", "Canter", "Bound", "Upright"):
            active = [f for f in segment if frames[f].mode == mode and frames[f].blend > .985]
            for a, b in (("Chest", "Pelvis"), ("Head", "Chest")):
                relative = [joints[f][a] - joints[f][b] for f in active]
                assert np.ptp(relative, axis=0).max() > 1., (name, mode, a, b)
        def stance(f):
            return tuple(pads[f][k][0] for k in range(4))  # LH, LF, RH, RF
        upright = {stance(f) for f in segment if frames[f].mode == "Upright" and frames[f].blend > .985}
        assert upright == {(1, 0, 0, 0), (0, 0, 1, 0), (1, 0, 1, 0)}, (name, upright)

        jumps = []
        for jumping, group in groupby(segment, lambda f: frames[f].mode == "Leap"):
            if not jumping:
                continue
            sample = list(group)
            peak = max(sample, key=lambda f: frames[f].height)
            assert stance(peak) == (0, 0, 0, 0) and min(p[1] for p in pads[peak].values()) > 5., name
            for start, end, support in ((.20, .27, (1, 0, 1, 0)), (.73, .78, (0, 1, 0, 1))):
                contact = [f for f in sample if start < frames[f].phase < end]
                assert contact and all(stance(f) == support for f in contact), (name, start)
            for start, end, paws in ((.22, .30, (0, 2)), (.73, .78, (1, 3))):
                # Check real sole samples after IK. A stance flag alone also
                # passed when the stretched leg floated above the sloped bank.
                gaps = [abs(pads[f][k][1]) for f in sample if start < frames[f].phase < end
                        for k in paws if pads[f][k][0]]
                assert gaps and max(gaps) < 1., (name, start, gaps)
            loading = [f for f in sample if frames[f].charge > 0.]
            drop = joints[loading[0]]["Pelvis"][2] - min(joints[f]["Pelvis"][2] for f in loading)
            flight = sum(frames[f].height > .01 for f in sample) / hz
            crouch = min(joints[f]["Pelvis"][2] for f in sample if .07 < frames[f].phase < .14)
            jumps.append((frames[peak].height, flight, max(frames[f].charge for f in loading), drop, crouch))
        assert len(jumps) == 2, (name, len(jumps))
        charged, tap = jumps
        assert charged[2] > .6 and tap[2] < .15 and charged[3] > 3., (name, jumps)
        assert charged[0] > 2 * tap[0] and charged[1] > tap[1], (name, jumps)
        assert tap[4] - charged[4] > 2., (name, "same takeoff crouch for tap and charge")
        results[name] = jumps
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("log30", type=Path)
    parser.add_argument("log60", type=Path)
    args = parser.parse_args()
    low = check_replay(args.log30, 30)
    high = check_replay(args.log60, 60)
    for name in high:
        for a, b in zip(low[name], high[name]):
            assert abs(a[0] - b[0]) < 1.0 and abs(a[1] - b[1]) <= 1/30 + 1e-6, (name, a, b)
        charged, tap = high[name]
        print(f"{name}: charged apex {charged[0]:.1f} cm, tap {tap[0]:.1f} cm, "
              f"pelvis lowers {charged[3]:.1f} cm while charging")
