"""Drop superseded tracks and rebake metadata from the distributable GLBs."""
from pathlib import Path
import sys

from tarnid_glb import Glb


def compact(table, references):
    """Preserve table order and update every live index in place."""
    used = sorted({obj[key] for obj, key in references})
    remap = {old: new for new, old in enumerate(used)}
    for obj, key in references:
        obj[key] = remap[obj[key]]
    return [table[i] for i in used]


def pack(path):
    rig = Glb(path)
    model = rig.json
    # This packer is specific to the interleaved, single-buffer authored rigs.
    # New extensions may reference buffer views or accessors of their own.
    if set(model.get('extensionsUsed', [])) - {'EXT_texture_webp'} or len(model['buffers']) != 1:
        raise ValueError(f'Unrecognised rig layout in {path}')
    for key in ('brackenMotionSource', 'brackenProportionsSource'):
        model.get('extras', {}).pop(key, None)
    access = [(skin, 'inverseBindMatrices') for skin in model['skins']]
    for mesh in model['meshes']:
        for primitive in mesh['primitives']:
            access.append((primitive, 'indices'))
            for attrs in [primitive['attributes'], *primitive.get('targets', [])]:
                access.extend((attrs, key) for key in attrs)
    for animation in model['animations']:
        animation.get('extras', {}).pop('sourceMotion', None)
        for sampler in animation['samplers']:
            access.extend([(sampler, 'input'), (sampler, 'output')])
    model['accessors'] = compact(model['accessors'], access)
    views = [(a, 'bufferView') for a in model['accessors'] if 'bufferView' in a]
    for accessor in model['accessors']:
        if 'sparse' in accessor:
            views.extend((accessor['sparse'][k], 'bufferView') for k in ('values', 'indices'))
    views.extend((image, 'bufferView') for image in model['images'] if 'bufferView' in image)
    model['bufferViews'] = compact(model['bufferViews'], views)
    data = bytearray()
    for view in model['bufferViews']:
        data.extend(bytes(-len(data) % 4))
        start = view.get('byteOffset', 0)
        view['byteOffset'] = len(data)
        data.extend(rig.bin[start:start + view['byteLength']])
    rig.bin = data
    rig.write(path)


if __name__ == '__main__':
    for name in ('Rivergale', 'Bracken'):
        pack(Path(sys.argv[1]) / (name + '.glb'))
