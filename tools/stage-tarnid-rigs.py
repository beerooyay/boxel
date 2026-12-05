"""Prepare browser GLBs and reuse the Unreal pose-library timing and skin probes.

Usage: python3 tools/stage-tarnid-rigs.py EXPERIMENT_ROOT /path/to/gltfpack
"""
import configparser
import json
from pathlib import Path
import struct
import subprocess
import sys
from tempfile import TemporaryDirectory

root = Path(sys.argv[1])
tool = Path(sys.argv[2]).resolve()
out = Path(__file__).resolve().parents[1] / 'demo' / 'tarnid-rigs'
out.mkdir(exist_ok=True)
data = root / 'unreal-shore/Content/TarnLocomotion/Data'
config = configparser.ConfigParser()
config.read([root / 'unreal-shore/Config/TarnidLocomotion.ini', root / 'unreal-shore/Config/RivergaleRig2.ini'])


def flatten_unused_armature(source, destination):
    raw = source.read_bytes()
    size, = struct.unpack_from('<I', raw, 12)
    model = json.loads(raw[20:20 + size])
    roots = set(model['scenes'][model.get('scene', 0)]['nodes'])
    for index, node in enumerate(model['nodes']):
        if index not in roots and set(node.get('children', [])) == roots:
            # The runtime already treats the mesh and pelvis as scene roots.
            # Remove the unused Blender group's parent links for glTF validators.
            del node['children']
    chunk = json.dumps(model, separators=(',', ':')).encode()
    chunk += b' ' * (-len(chunk) % 4)
    tail = raw[20 + size:]
    destination.write_bytes(struct.pack('<5I', 0x46546c67, 2, 20 + len(chunk) + len(tail),
                                        len(chunk), 0x4e4f534a) + chunk + tail)


def profiles_for(data_file):
    raw = data_file.read_bytes()
    magic, version, bones, clips = struct.unpack_from('<4s3I', raw)
    assert magic == b'TRN1' and version == 2
    offset = 16 + bones * 32
    animations = {}
    for _ in range(clips):
        name, frames, period, stride, *timing = struct.unpack_from('<32sI10f', raw, offset)
        animations[name.split(b'\0', 1)[0].decode()] = {
            'stride': round(stride / 100, 5), 'duration': round(period, 6),
            'duty': [round(t, 4) for t in timing[:4]], 'phase': [round(t, 4) for t in timing[4:]]
        }
        offset += 76 + frames * bones * 28
    assert offset == len(raw)
    return animations


profiles = {}
with TemporaryDirectory() as tmp:
    for creature in ('Rivergale', 'Bracken', 'Pandan', 'Ajax'):
        rig2 = creature == 'Rivergale'
        if rig2:
            source = Path(tmp) / 'Rivergale.glb'
            flatten_unused_armature(root / 'tarnid-motion/Rig2/foreplants/staged/RivergaleRig2.glb', source)
        else:
            source = root / 'tarnid-motion/Build' / f'{creature}.glb'
        settings = config['RivergaleRig2' if rig2 else creature]
        subprocess.run([tool, '-i', source, '-o', out / f'{creature}.glb',
                        '-kn', '-km', '-ke', '-noq', '-af', '0', '-si', '0.62', '-se', '0.007',
                        '-tw', '-tl', '1536', '-tq', '8'], check=True)
        (out / f'{creature}.pads').write_bytes((data / settings['PadProbes']).read_bytes())
        profiles[creature] = {
            'floor': settings.getfloat('Floor') / 100,
            'waterline': settings.getfloat('SwimWaterline') / 100,
            'crouch': settings.getfloat('CrouchPhase', fallback=.115),
            'takeoff': settings.getfloat('TakeoffPhase', fallback=.308),
            'touchdown': settings.getfloat('TouchdownPhase', fallback=.698),
            'clips': profiles_for(data / settings.get('Data', f'{creature}.bin'))
        }
(out / 'profiles.json').write_text(json.dumps(profiles, separators=(',', ':')) + '\n')
