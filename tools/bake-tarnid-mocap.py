import numpy as np
import sys
from pathlib import Path


def read(path):
    header, data = path.read_text().split("MOTION")
    rows = data.strip().splitlines()
    assert abs(float(rows[1].split()[-1]) - 1 / 120) < 1e-6
    values = np.loadtxt(rows[2:])
    stack = []
    pos = {}
    rot = {}
    j = 0
    for line in header.splitlines():
        t = line.split()
        if not t:
            continue
        if t[0] in ["JOINT", "ROOT", "End"]:
            name = t[1]
        elif t[0] == "{":
            stack.append(name)
        elif t[0] == "}":
            stack.pop()
        elif t[0] == "CHANNELS":
            assert t[2:] == [
                "Xposition",
                "Yposition",
                "Zposition",
                "Zrotation",
                "Xrotation",
                "Yrotation",
            ]
            loc = values[:, j : j + 3]
            j += 3
            R = np.eye(3)
            for k in (2, 0, 1):
                a = np.deg2rad(values[:, j])
                j += 1
                u, v = (k + 1) % 3, (k + 2) % 3
                m = np.tile(np.eye(3), (len(a), 1, 1))
                m[:, u, u] = m[:, v, v] = np.cos(a)
                m[:, u, v] = -np.sin(a)
                m[:, v, u] = np.sin(a)
                R = R @ m
            if len(stack) == 1:
                pos[name] = loc
                rot[name] = R
            else:
                parent = stack[-2]
                pos[name] = pos[parent] + np.einsum("nij,nj->ni", rot[parent], loc)
                rot[name] = rot[parent] @ R
    return pos


paws = ["b_LeftToe", "b__LeftFinger", "b_RightToe", "b_RightFinger"]

# Run with Python and NumPy on the extracted raw_bvh_data directory.
# Intervals are measured from toe release to the next strike in the source.
# Order matches the rig probes: left hind, left fore, right hind, right fore.
sources = {
    "walk": (
        "quad_walk_001",
        747,
        841,
        [(811, 847), (827, 864), (764, 799), (782, 819)],
    ),
    "trot": (
        "quad_run_001",
        346,
        399,
        [(371, 397), (394, 422), (398, 423), (369, 396)],
    ),
    "gallop": (
        "fast_run_02_004",
        1046,
        1090,
        [(1062, 1090), (1075, 1106), (1059, 1086), (1084, 1114)],
    ),
    "leap": ("jump_002", 148, 196, [(148, 196)] * 4),
}


def project(p, begin, end, windows, jump):
    h = p["b_Hips"]
    c = p["b_Spine3"]
    head = p["b_Head"]
    f = c - h
    f[:, 1] = 0
    f /= np.linalg.norm(f, axis=1)[:, None]
    side = np.cross([0, 1, 0], f)
    width = np.linspace(0, 1, 33)

    def curve(v, lo=begin, hi=end):
        return np.interp(lo + width * (hi - lo), np.arange(len(h)), v)

    def project_axis(v, axis):
        return np.sum(v * axis, axis=1)

    def angle(vec):
        return np.arctan2(vec[:, 1], project_axis(vec, f))

    def wave(v):
        t = curve(v)
        if not jump:
            t -= (t[-1] - t[0]) * width
        return t - t.mean()

    tracks = [
        wave(angle(c - h)),
        wave(angle(head - c)),
        wave(project_axis(p["b_Spine1"] - h, side) / 20),
        wave((p["b_LeftArm"][:, 1] - p["b_RightArm"][:, 1]) / 18),
    ]
    for i, (paw, (a, b)) in enumerate(zip(paws, windows)):
        base = c if i % 2 else h
        delta = p[paw] - base
        x = curve(project_axis(delta, side), a, b)
        z = curve(project_axis(delta, f), a, b)
        y = curve(delta[:, 1] if jump else p[paw][:, 1], a, b)
        if jump:
            tracks.extend([(x - x.mean()) / 56, (y + 56) / 56, z / 56])
        else:
            x -= np.linspace(x[0], x[-1], len(x))
            y -= np.linspace(y[0], y[-1], len(y))
            tracks.extend([x / 56, np.maximum(0, y) / 56, (z - z[0]) / (z[-1] - z[0])])
    data = np.array(tracks).T
    assert np.isfinite(data).all() and np.max(abs(data)) < 4
    return np.rint(data * 10000).astype(int)


if __name__ == "__main__":
    print(
        "// See motion-credits.txt. Adapted from dog BVH by Lei Han et al., CC BY 4.0, https://doi.org/10.6084/m9.figshare.24968946"
    )
    print(
        "// https://creativecommons.org/licenses/by/4.0/ • Normalized, resampled and retargeted by tools/bake-tarnid-mocap.py"
    )
    for name, (file, a, b, windows) in sources.items():
        p = read(Path(sys.argv[1]) / ("dog_" + file + ".bvh"))
        print(f"export const {name}=new Int16Array([")
        for row in project(p, a, b, windows, name == "leap"):
            print(",".join(map(str, row)) + ",")
        print("]);")
