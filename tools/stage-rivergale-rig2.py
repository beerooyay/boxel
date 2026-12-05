"""Stage the current Rivergale rig 2 build for the web demo.

Usage: python3 tools/stage-rivergale-rig2.py /path/to/gltfpack [CARRY_GLB]

* Mesh, skin and the authored clips come from
  integrations/tarn/rivergale/rig2/Build/RivergaleRig2.glb (bake_export.py).
  Gallop is published as Bound and Jump as Leap, the names the web
  controller asks for; every other baked clip ships under its own name.
* Codex's web-only clips (Canter, Swim, Upright, UprightIdle, TurnLeft,
  TurnRight) are carried over from CARRY_GLB (default: the currently staged
  demo/tarnid-rigs/Rivergale.glb). Their bones are renamed to rig 2 names,
  rest differences are folded in as deltas (only the pelvis floor offset in
  practice), and the hinge helpers (wrist, knuckle, hock, toejoint) are
  synthesised the way the rig drives them: half way from rest to the distal
  bone.
* Paw probes (.pads) are sampled from the rig 2 mesh soles and the
  Rivergale entry of profiles.json is rebuilt from the gait tables.
* NumPy and SciPy bake the web stride lengths, trunk response and foreleg
  posture into the packed clips. gltfpack 0.24 matches the staged mesh.
"""
import json
import math
from pathlib import Path
import struct
import io
import subprocess
import sys
from tempfile import TemporaryDirectory

from aven_foreleg import apply_foreleg, stabilize_shoulders
from aven_paws import align_outer_toes, shape_paws
from aven_spine import apply_spine
from aven_stride import STRIDES, retarget

repo = Path(__file__).resolve().parents[1]
build = repo / 'integrations/tarn/rivergale/rig2/Build/RivergaleRig2.glb'
out = repo / 'demo/tarnid-rigs'
tool = Path(sys.argv[1]).resolve()
carry_path = Path(sys.argv[2]) if len(sys.argv) > 2 else out / 'Rivergale.glb'

RENAME = {'Gallop': 'Bound', 'Jump': 'Leap'}
CARRY = ['Canter', 'Swim', 'Upright', 'UprightIdle', 'TurnLeft', 'TurnRight']
OLD = {'Pelvis': 'pelvis', 'Chest': 'spine_04', 'Neck': 'neck_01', 'Head': 'head', 'TailBase': 'tail_root'}
for s in 'LR':
    l = s.lower()
    OLD.update({f'Ear_{s}': f'ear_{l}', f'Scapula_{s}': f'scapula_{l}', f'UpperFore_{s}': f'upperarm_{l}',
                f'LowerFore_{s}': f'lowerarm_{l}', f'ForePaw_{s}': f'hand_{l}', f'ForeKnuckle_{s}': f'fingers_{l}',
                f'Thigh_{s}': f'thigh_{l}', f'Shin_{s}': f'calf_{l}', f'Hock_{s}': f'foot_{l}', f'HindPaw_{s}': f'toes_{l}'})
# helper -> distal bone it follows at half influence (same parent, same rest)
HELPERS = {f'{h}_{s}': f'{d}_{s}' for s in 'lr'
           for h, d in (('wrist', 'hand'), ('knuckle', 'fingers'), ('hock', 'foot'), ('toejoint', 'toes'))}
FLOAT, COUNTS = 5126, {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}


class Glb:
    def __init__(self, path):
        raw = path.read_bytes()
        size, = struct.unpack_from('<I', raw, 12)
        self.json = json.loads(raw[20:20 + size])
        at = 20 + size
        length, = struct.unpack_from('<I', raw, at)
        self.bin = bytearray(raw[at + 8:at + 8 + length])
        self.names = [n.get('name', '') for n in self.json['nodes']]

    def read(self, index):
        a = self.json['accessors'][index]
        fmt, top = {5126: ('f', 0), 5120: ('b', 127), 5121: ('B', 255), 5122: ('h', 32767), 5123: ('H', 65535)}[a['componentType']]
        assert top == 0 or a.get('normalized'), 'integer accessor'
        rows = [list(r) for r in self.raw(index, fmt, COUNTS[a['type']])]
        return rows if not top else [[max(-1., v/top) for v in r] for r in rows]

    def raw(self, index, fmt, n):
        a = self.json['accessors'][index]
        view = self.json['bufferViews'][a['bufferView']]
        size = struct.calcsize('<' + fmt)
        stride = view.get('byteStride', size * n)
        base = view.get('byteOffset', 0) + a.get('byteOffset', 0)
        return [struct.unpack_from(f'<{n}{fmt}', self.bin, base + i * stride) for i in range(a['count'])]

    def add(self, rows, kind, minmax=False):
        while len(self.bin) % 4:
            self.bin.append(0)
        flat = [v for row in rows for v in row]
        self.json['bufferViews'].append({'buffer': 0, 'byteOffset': len(self.bin), 'byteLength': 4 * len(flat)})
        self.bin += struct.pack(f'<{len(flat)}f', *flat)
        acc = {'bufferView': len(self.json['bufferViews']) - 1, 'componentType': FLOAT,
               'count': len(rows), 'type': kind}
        if minmax:
            acc['min'] = [min(r[i] for r in rows) for i in range(len(rows[0]))]
            acc['max'] = [max(r[i] for r in rows) for i in range(len(rows[0]))]
        self.json['accessors'].append(acc)
        return len(self.json['accessors']) - 1

    def write(self, path):
        while len(self.bin) % 4:
            self.bin.append(0)
        self.json['buffers'] = [{'byteLength': len(self.bin)}]
        chunk = json.dumps(self.json, separators=(',', ':')).encode()
        chunk += b' ' * (-len(chunk) % 4)
        path.write_bytes(struct.pack('<5I', 0x46546c67, 2, 28 + len(chunk) + len(self.bin), len(chunk), 0x4e4f534a)
                         + chunk + struct.pack('<2I', len(self.bin), 0x004e4942) + self.bin)


def qmul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return [aw*bx + ax*bw + ay*bz - az*by, aw*by - ax*bz + ay*bw + az*bx,
            aw*bz + ax*by - ay*bx + az*bw, aw*bw - ax*bx - ay*by - az*bz]


def qinv(q):
    return [-q[0], -q[1], -q[2], q[3]]


def slerp(a, b, t):
    d = sum(x*y for x, y in zip(a, b))
    if d < 0:
        b, d = [-x for x in b], -d
    if d > .9995:
        r = [x + (y - x)*t for x, y in zip(a, b)]
    else:
        th = math.acos(d)
        s = math.sin(th)
        r = [(math.sin((1 - t)*th)*x + math.sin(t*th)*y)/s for x, y in zip(a, b)]
    n = math.sqrt(sum(x*x for x in r))
    return [x/n for x in r]


def rest(glb, name):
    node = glb.json['nodes'][glb.names.index(name)]
    return node.get('translation', [0, 0, 0]), node.get('rotation', [0, 0, 0, 1])


def tracks(glb, animation):
    """{(bone, path): (times, values)} with bones under rig 2 names."""
    found = {}
    animation = animation.get('extras', {}).get('sourceMotion', animation)
    for ch in animation['channels']:
        target = ch['target']
        if target['path'] not in ('translation', 'rotation'):
            continue
        sampler = animation['samplers'][ch['sampler']]
        assert sampler.get('interpolation', 'LINEAR') in ('LINEAR', 'STEP')  # STEP only on constant tracks
        name = glb.names[target['node']]
        found[(OLD.get(name, name), target['path'])] = (glb.read(sampler['input']), glb.read(sampler['output']), name)
    return found


def helper_track(rig, helper, distal, src):
    rt, rq = rest(rig, helper)
    times, values, _ = src
    return times, [slerp(rq, v, .5) for v in values]


def check_helper_rule(rig):
    """The synthesised helper must match what the bake produced on our own clips."""
    worst = 0
    for anim in rig.json['animations']:
        tr = tracks(rig, anim)
        for helper, distal in HELPERS.items():
            _, synth = helper_track(rig, helper, distal, tr[(distal, 'rotation')])
            baked = tr[(helper, 'rotation')][1]
            worst = max(worst, max(2*math.degrees(math.acos(min(1, abs(sum(a*b for a, b in zip(p, q))))))
                                   for p, q in zip(synth, baked)))
    print(f'helper rule vs baked clips: worst {worst:.3f} deg')
    assert worst < 1.0


def carry(rig, src):
    have = {a['name'] for a in rig.json['animations']}
    for anim in src.json['animations']:
        name = anim['name'].split('|')[-1]
        if name not in CARRY or name in have:
            continue
        tr = tracks(src, anim)
        channels, samplers = [], []

        def emit(bone, path, times, values):
            samplers.append({'input': rig.add([[t[0]] for t in times], 'SCALAR', True),
                             'output': rig.add(values, 'VEC3' if path == 'translation' else 'VEC4'),
                             'interpolation': 'LINEAR'})
            channels.append({'sampler': len(samplers) - 1, 'target': {'node': rig.names.index(bone), 'path': path}})

        for (bone, path), (times, values, srcname) in tr.items():
            if bone in HELPERS:
                continue  # resynthesised from the distal bone below
            if bone not in rig.names:
                raise SystemExit(f'{name}: no rig 2 bone for {srcname}')
            (nt, nq), (ot, oq) = rest(rig, bone), rest(src, srcname)
            if path == 'translation':
                values = [[v[i] - ot[i] + nt[i] for i in range(3)] for v in values]
            else:
                delta = qmul(nq, qinv(oq))
                values = [qmul(delta, v) for v in values]
            emit(bone, path, times, values)
        for helper, distal in HELPERS.items():
            if (distal, 'rotation') in tr:
                times, values = helper_track(rig, helper, distal, tr[(distal, 'rotation')])
                emit(helper, 'rotation', times, values)
        rig.json['animations'].append({'name': name, 'channels': channels, 'samplers': samplers})
        print(f'carried {name}: {len(channels)} channels')
    missing = set(CARRY) - {a['name'] for a in rig.json['animations']}
    if missing:
        raise SystemExit(f'carry GLB lacks {sorted(missing)}')


def duration(rig, name):
    anim = next(a for a in rig.json['animations'] if a['name'] == name)
    return round(max(rig.json['accessors'][s['input']]['max'][0] for s in anim['samplers']), 6)


def pads(rig):
    """PAD1: four paws (LH, LF, RH, RF) of sole samples, each a list of
    (bone name, x, z, y in cm, weight) influences in bind space."""
    node = next(n for n in rig.json['nodes'] if 'skin' in n)
    prim = rig.json['meshes'][node['mesh']]['primitives'][0]
    joints = [rig.names[j] for j in rig.json['skins'][node['skin']]['joints']]
    pos = rig.read(prim['attributes']['POSITION'])
    comp = rig.json['accessors'][prim['attributes']['JOINTS_0']]['componentType']
    jnt = rig.raw(prim['attributes']['JOINTS_0'], {5121: 'B', 5123: 'H'}[comp], 4)
    wts = rig.read(prim['attributes']['WEIGHTS_0'])
    fore = {'hand', 'fingers', 'knuckle', 'wrist'}
    hind = {'toes', 'foot', 'toejoint', 'hock'}
    groups = {k: [] for k in range(4)}
    for v, (p, j, w) in enumerate(zip(pos, jnt, wts)):
        top = joints[j[max(range(4), key=lambda k: w[k])]]
        base, _, side = top.rpartition('_')
        if side not in 'lr' or base not in fore | hind:
            continue
        groups[(0 if side == 'l' else 2) + (1 if base in fore else 0)].append(v)
    # Sample the left soles and mirror them: the skeleton is symmetric but the
    # sculpt is not quite, and lopsided probes make one forepaw sink.
    left = {}
    for i in (0, 1):
        vs = groups[i]
        floor = min(pos[v][1] for v in vs)
        sole = sorted((v for v in vs if pos[v][1] < floor + .012), key=lambda v: (pos[v][2], pos[v][0]))
        sole = sole[::max(1, len(sole)//64)][:64]
        print(f'paw {i}: {len(vs)} verts, sole {len(sole)} samples, low {floor*100:.2f} cm')
        left[i] = [(pos[v], [(joints[jj], ww) for jj, ww in zip(jnt[v], wts[v]) if ww > 1e-4]) for v in sole]
    mirror = lambda name: name[:-2] + '_r' if name.endswith('_l') else name
    blob = bytearray(struct.pack('<I', 0x31444150))
    for i in range(4):
        samples = left[i % 2]
        # Select corresponding points on the two soles first. Then apply each
        # side's toe shape, including the asymmetry of the right outer forepad.
        side = -1 if i >= 2 else 1
        shaped = align_outer_toes([(side*x, y, z) for (x, y, z), _ in samples])
        blob += struct.pack('<I', len(samples))
        for (x, y, z), (_, infl) in zip(shaped, samples):
            if i >= 2:
                infl = [(mirror(name), ww) for name, ww in infl]
            total = sum(ww for _, ww in infl)
            blob += struct.pack('<I', len(infl))
            for name, ww in infl:
                blob += name.encode().ljust(32, b'\0') + struct.pack('<4f', x*100, z*100, y*100, ww/total)
    return bytes(blob)


def webp_textures(rig, size=2048):
    """2k WebP coat maps (the npm/wasm gltfpack has no texture encoder)."""
    from PIL import Image
    for index, image in enumerate(rig.json['images']):
        view = rig.json['bufferViews'][image.pop('bufferView')]
        start = view.get('byteOffset', 0)
        picture = Image.open(io.BytesIO(bytes(rig.bin[start:start + view['byteLength']])))
        picture.thumbnail((size, size), Image.LANCZOS)
        normal = any(m.get('normalTexture', {}).get('index') is not None and
                     rig.json['textures'][m['normalTexture']['index']]['source'] == index for m in rig.json['materials'])
        encoded = io.BytesIO()
        picture.convert('RGB').save(encoded, 'WEBP', quality=92 if normal else 86, method=6)
        while len(rig.bin) % 4:
            rig.bin.append(0)
        rig.json['bufferViews'].append({'buffer': 0, 'byteOffset': len(rig.bin), 'byteLength': encoded.tell()})
        rig.bin += encoded.getvalue()
        image.update(bufferView=len(rig.json['bufferViews']) - 1, mimeType='image/webp')
        print(f"texture {image.get('name')}: {picture.size[0]}x{picture.size[1]} webp {encoded.tell()//1024} KiB")
    for texture in rig.json['textures']:
        texture['extensions'] = {'EXT_texture_webp': {'source': texture.pop('source')}}
    for key in ('extensionsUsed', 'extensionsRequired'):
        rig.json[key] = sorted(set(rig.json.get(key, [])) | {'EXT_texture_webp'})


def stance(offset):
    return round((1 - offset) % 1, 4)


def profile(rig, old):
    # Gait tables mirror gaits_anim.py (period, stride, duty fore/hind, offsets).
    walk = (.79, .62, .64, {'LH': 0, 'LF': .25, 'RH': .5, 'RF': .75})
    trot = (1.16, .50, .48, {'LH': 0, 'RF': .015, 'RH': .5, 'LF': .515})
    gallop = (1.67, .30, .30, {'LH': 0, 'RH': .12, 'LF': .42, 'RF': .54})
    clips = dict(old['clips'])

    def gait(name, table):
        stride, df, dh, off = table
        clips[name] = {'stride': stride, 'duration': duration(rig, name), 'duty': [dh, df, dh, df],
                       'phase': [stance(off[k]) for k in ('LH', 'LF', 'RH', 'RF')]}
    gait('Walk', walk)
    gait('Trot', trot)
    gait('Bound', gallop)
    clips['Idle'] = {'stride': 0.0, 'duration': duration(rig, 'Idle'), 'duty': [1.0]*4, 'phase': [0.0]*4}
    # Jump (published as Leap), 1.3 s: fore paws leave at .39 s and land at .91 s,
    # hinds leave at .52 s and land at 1.04 s; the crouch bottoms out at .26.
    T = duration(rig, 'Leap')
    fore = ((T - .91) + .39)/T, (1 - .91/T) % 1
    hind = ((T - 1.04) + .52)/T, (1 - 1.04/T) % 1
    clips['Leap'] = {'stride': 0.0, 'duration': T, 'duty': [round(hind[0], 4), round(fore[0], 4)]*2,
                     'phase': [round(hind[1], 4), round(fore[1], 4)]*2}
    for name in CARRY:
        clips[name] = dict(clips[name], duration=duration(rig, name))
    for name, (_, longer) in STRIDES.items():
        clips[name]['stride'] = longer
    # Rig 2 sits on the ground (floor 0); the waterline is measured from the
    # mesh origin, so fold the old origin offset in to keep the same draft.
    return {**old, 'floor': 0.0, 'waterline': round(old['waterline'] - old['floor'], 5), 'crouch': .26, 'takeoff': round(.52/T, 4), 'touchdown': round(.94/T, 4),
            # Keep a response band above normal walking, then follow speed
            # through the running gaits. Playback consumes distance per cycle.
            'walkSpeed': 1.25,
            'gaits': {'trot': 1.39, 'canter': 1.95, 'bound': 2.85},
            # The baked clips already carry their own spine, neck and chest
            # cadence, so the controller's per-step sway would double it.
            'sway': 0,
            'clips': clips}


rig = Glb(build)
check_helper_rule(rig)
for anim in rig.json['animations']:
    anim['name'] = RENAME.get(anim['name'], anim['name'])
carry(rig, Glb(carry_path))
probes = pads(rig)
webp_textures(rig)
profiles_path = out / 'profiles.json'
profiles = json.loads(profiles_path.read_text())
profiles['Rivergale'] = profile(rig, profiles['Rivergale'])
with TemporaryDirectory(dir=out) as tmp:
    staged = Path(tmp) / 'Rivergale.glb'
    rig.write(staged)
    # Milder than the other Tarnids: the rig 2 coat keeps 90% of its
    # triangles and 2k textures so the hinge skinning has geometry to bend.
    subprocess.run([tool, '-i', staged, '-o', Path(tmp) / 'packed.glb', '-kn', '-km', '-ke', '-noq', '-af', '0',
                    '-si', '0.9', '-se', '0.004'], check=True)
    packed = Glb(Path(tmp) / 'packed.glb')
    shape_paws(packed)
    stabilize_shoulders(packed)
    retarget(packed, apply_spine, apply_foreleg)
    final = Path(tmp) / 'aven.glb'
    packed.write(final)
    final.replace(out / 'Rivergale.glb')
(out / 'Rivergale.pads').write_bytes(probes)
profiles_path.write_text(json.dumps(profiles, separators=(',', ':')) + '\n')
print('Rivergale profile:', json.dumps({k: v for k, v in profiles['Rivergale'].items() if k != 'clips'}))
