"""Split the textures out of the seed GLB and record the old plume ownership.
(Blender 5.0's glTF importer crashes on this file's embedded JPEGs.)"""
import sys, json, struct; sys.path.insert(0,str(__import__('pathlib').Path(__file__).resolve().parent))
from paths import SOURCE, WORK
b=open(SOURCE,'rb').read(); n=struct.unpack('<I',b[12:16])[0]; d=json.loads(b[20:20+n]); binc=b[20+n+8:]
for k,i in enumerate(d['images']):
    v=d['bufferViews'][i['bufferView']]; o=v.get('byteOffset',0)
    open(f'{WORK}/tex{k}.jpg','wb').write(binc[o:o+v['byteLength']])
d.pop('images'); d.pop('textures',None); d.pop('samplers',None); d['materials']=[{'name':'Coat','doubleSided':True}]
js=json.dumps(d).encode(); js+=b' '*((4-len(js)%4)%4)
open(f'{WORK}/notex.glb','wb').write(struct.pack('<III',0x46546c67,2,12+8+len(js)+8+len(binc))+struct.pack('<II',len(js),0x4E4F534A)+js+struct.pack('<II',len(binc),0x004E4942)+binc)
from tarn_load import *
me,old=load(textured=False)
names=[g.name for g in me.vertex_groups]; W=np.zeros((len(me.data.vertices),len(names)))
for v in me.data.vertices:
    for g in v.groups: W[v.index,g.group]=g.weight
np.save(f'{WORK}/oldW.npy',W); open(f'{WORK}/oldW_names.txt','w').write('\n'.join(names))
print('prepared',WORK)
