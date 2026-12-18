"""blender -b --factory-startup --python tools/stage-sojourn.py -- path/to/SK_GolemHumanoid.fbx path/to/textures

Rock Golem - Humanoid FREE by andriichykrii, CGTrader item 7308354.
Keep source files external. Bake the authored mesh to the 20 Sojourn motion frames.
"""
from pathlib import Path
import struct
import sys
import bpy
import numpy as np
from mathutils import Matrix, Vector

source, textures = map(Path, sys.argv[sys.argv.index('--')+1:])
out = Path(__file__).resolve().parents[1] / 'demo/sojourn'
out.mkdir(exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=str(source))
body, = [o for o in bpy.context.scene.objects if o.type == 'MESH']
mesh = body.data
rig = body.find_armature()
world = Matrix.Rotation(-1.57079632679, 4, 'X')
pos = [world @ body.matrix_world @ v.co for v in mesh.vertices]
norm = (world @ body.matrix_world).to_3x3().inverted().transposed()
bones = {b.name: world @ rig.matrix_world @ b.head_local for b in rig.data.bones}
slots = {'root.x': 0, 'spine_01.x': 15, 'spine_02.x': 16, 'spine_03.x': 1,
         'neck.x': 17, 'head.x': 2}
bind = [None]*20

def frame(origin, y=(0,1,0), x=(1,0,0), scale=(1,1,1)):
    y = Vector(y).normalized()
    z = Vector(x).cross(y).normalized()
    return (Matrix.Diagonal((*scale, 1)) @ Matrix((y.cross(z), y, z)).to_4x4()
            @ Matrix.Translation(-Vector(origin)))

# Torso and clavicle frames include their socket translations in the motion palette.
for j in [0, 15, 16, 1, 17]:
    bind[j] = frame((0,.951,.084), scale=(1.04,.835,.95))
bind[2] = frame((0,1.562,.09), scale=(.94,.94,.94))
for k, side in enumerate(['.l','.r']):
    j = 3+6*k
    # Lower the outer clavicle with the arm socket, keeping the neck anchored.
    bind[18+k] = frame((0,.951,.084), scale=(.99,.814,.95))
    bind[18+k][1][0] = -.04 if k == 0 else .04
    slots['shoulder'+side] = 18+k
    for i, names in enumerate([['thigh_stretch','thigh_twist'], ['leg_stretch','leg_twist'],
                               ['foot','toes_01'], ['arm_stretch','arm_twist'],
                               ['forearm_stretch','forearm_twist'], ['hand']]):
        for name in names:
            slots[name+side] = j+i
    for name in bones:
        if name.startswith('c_') and name.endswith(side):
            slots[name] = j+5
    def point(name):
        return bones[name+side]
    for slot, a, b, length in [(j,'thigh_stretch','leg_stretch',.411), (j+1,'leg_stretch','foot',.411),
                                (j+3,'arm_stretch','forearm_stretch',.301), (j+4,'forearm_stretch','hand',.255),
                                (j+5,'hand','c_middle1',.109)]:
        axis = point(b)-point(a)
        thick = {j: 1.075, j+1: 1.10, j+5: .90}.get(slot,.98)
        bind[slot] = frame(point(a),axis,scale=(thick,length/axis.length,thick))
    ankle = point('foot')
    fwd = point('toes_01')-ankle
    # Match the motion solver’s heel and toe contacts (-.09 to .19 m).
    bind[j+2] = Matrix.Translation((0,0,-.021)) @ frame(
        ankle,x=(fwd.z,0,-fwd.x),scale=(1,.091/(ankle.y-min(v.y for v in pos)),.78))

uv = mesh.uv_layers.active.data
# Group luminous crystal facets by UV island. Exclude the torso veins and eyes.
image = bpy.data.images.load(str(textures/'T_rg_humanoid_Emission.png'))
image.colorspace_settings.name = 'Non-Color'
image.scale(1024,1024)
pixels = np.empty(1024*1024*4, dtype='f')
image.pixels.foreach_get(pixels)
light = pixels.reshape(1024,1024,4)[:,:,0]
edges, adjacent, brightness = {}, [set() for p in mesh.polygons], []
for p in mesh.polygons:
    verts = [(mesh.loops[i].vertex_index,*uv[i].uv) for i in p.loop_indices]
    for a,b in zip(verts,verts[1:]+verts[:1]):
        other = edges.setdefault(tuple(sorted((a,b))),p.index)
        adjacent[other].add(p.index)
        adjacent[p.index].add(other)
    u,v = np.mean(verts,axis=0)[1:]
    brightness.append(light[int(v*1024)%1024, int(u*1024)%1024])
todo, gems = set(range(len(adjacent))), set()
while todo:
    stack = [todo.pop()]
    island = set(stack)
    while stack:
        more = adjacent[stack.pop()] & todo
        todo -= more
        island |= more
        stack.extend(more)
    if len(island)<60 and np.mean([brightness[i] for i in island])>.18:
        gems |= island
# Connected growth from fixed seams. All copies of a split vertex move together.
inside = set(range(len(pos)))
for face in mesh.polygons:
    if face.index not in gems:
        inside.difference_update(face.vertices)
offset = [Vector((0,0,0)) for v in pos]
links = [[] for v in pos]
for e in mesh.edges:
    a,b = e.vertices
    links[a].append(b)
    links[b].append(a)
while inside:
    stack = [inside.pop()]
    cluster = set(stack)
    roots = set()
    while stack:
        for b in links[stack.pop()]:
            if b in inside:
                inside.remove(b)
                cluster.add(b)
                stack.append(b)
            elif b not in cluster:
                roots.add(b)
    center = sum((pos[i] for i in roots),Vector()) / len(roots)
    for i in cluster:
        offset[i] = pos[i]-center

skin = []
for vertex in mesh.vertices:
    weights = {}
    for g in vertex.groups:
        slot = slots[body.vertex_groups[g.group].name]
        weights[slot] = weights.get(slot,0)+g.weight
    pairs = sorted(weights.items(),key=lambda w:-w[1])[:4]
    total = sum(w for j,w in pairs)
    pairs += [(0,0)]*(4-len(pairs))
    skin.append(([w/total for j,w in pairs],[j for j,w in pairs]))

records, indices = {}, []
for tri in mesh.loop_triangles:
    for i in tri.loops:
        v = mesh.loops[i].vertex_index
        n = (norm @ mesh.corner_normals[i].vector).normalized()
        t = uv[i].uv
        key = (v,tuple(n),(t.x,1-t.y))
        indices.append(records.setdefault(key,len(records)))
assert len(records)<65536
with (out/'body.bin').open('wb') as f:
    f.write(struct.pack('<4sII', b'SJN1',len(records),len(indices)))
    np.array([m.transposed() for m in bind],'<f4').tofile(f)
    for array, dtype in [([pos[i] for i,n,t in records],'<f4'),([n for i,n,t in records],'<f4'),
                         ([skin[i][0] for i,n,t in records],'<f4'),([skin[i][1] for i,n,t in records],'u1'),
                         ([t for i,n,t in records],'<f4'),([offset[i] for i,n,t in records],'<f4'),
                         (indices,'<u2')]:
        np.array(array,dtype).tofile(f)
print('Sojourn', len(records),'vertices',len(gems),'crystal triangles',sum(v.length>0 for v in offset),'growth vertices')
