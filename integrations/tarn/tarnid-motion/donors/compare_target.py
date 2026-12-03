"""Compare exported Tarn walk forelimbs to the contact-aligned canine reference.

Run with one or more directories containing Species.glb and Species.json pairs.
Angles refer to skeleton landmarks. The skin audit separately measures surface strain.
"""
import argparse
import json
from pathlib import Path
import sys

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from build import Glb, rig


def swing_errors(mesh, meta, dog, side, index):
    names = rig.indices
    wrist_name = "Carpus_" + side
    if wrist_name in names:
        wrist, digit = names[wrist_name], names["ForePaw_" + side]
    else:
        wrist, digit = names["ForePaw_" + side], names["ForeKnuckle_" + side]
    phase = np.linspace(meta["duties"][index], 1., 45)
    times = ((phase - meta["offsets"][index]) % 1.) * meta["duration"]
    pose = np.array([mesh.world_pose(t)[1:, :3, 3] for t in times])
    direction = pose[:, digit] - pose[:, wrist]
    pitch = np.degrees(np.arctan2(direction[:, 2], -direction[:, 1]))
    height = pose[:, digit, 1]
    lift = (height - min(height[0], height[-1])) / np.ptp(height)
    source_time = np.linspace(dog["duty"], 1., len(times))
    source_pitch = np.interp(source_time, dog["phase"], dog["distal_deg"])
    source_lift = np.interp(source_time, dog["phase"], dog["lift"])
    return [np.sqrt(np.mean((pitch - source_pitch)**2)),
            np.sqrt(np.mean((lift - source_lift)**2))]


def measure(path, dog):
    mesh = Glb(path, 'Walk')
    rig.bind(mesh)
    meta = json.loads(path.with_suffix('.json').read_text())['clips']['Walk']
    errors = np.mean([swing_errors(mesh, meta, dog, 'L', 1),
                      swing_errors(mesh, meta, dog, 'R', 3)], axis=0)
    # Rigid motion of the whole body must not count as socket translation.
    max_offset = 0.
    for t in np.linspace(0., meta['duration'], 101):
        pose = mesh.world_pose(t)
        for side in ('L','R'):
            joint = rig.indices['Scapula_'+side]
            parent = rig.parents[joint]
            offset = np.linalg.solve(pose[parent+1], pose[joint+1])[:3,3]
            max_offset = max(max_offset, np.linalg.norm(offset-rig.local[joint]))
    return dict(wrist_to_digit_rms_deg=round(errors[0], 2),
                normalized_digit_lift_rms=round(errors[1], 3),
                socket_max_displacement_cm=round(100*max_offset, 3))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('builds', type=Path, nargs='+')
    args = parser.parse_args()
    dog = json.loads(Path(__file__).with_name('foreleg.json').read_text())['walk']
    report = {str(folder): {n: measure(folder/(n+'.glb'), dog)
                           for n in ('Rivergale','Bracken','Pandan','Ajax')} for folder in args.builds}
    print(json.dumps(report, indent=2))
