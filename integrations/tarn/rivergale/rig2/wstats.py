import sys; sys.path.insert(0,str(__import__('pathlib').Path(__file__).resolve().parent))
import bpy, numpy as np
from paths import WORK, BUILD
tag=sys.argv[sys.argv.index('--')+1]
bpy.ops.wm.open_mainfile(filepath=WORK+f'/rivergale_{tag}.blend')
me=bpy.data.objects['RivergaleMeshy']
V=np.array([v.co for v in me.data.vertices]); names=[g.name for g in me.vertex_groups]
W=np.zeros((len(V),len(names)),np.float32)
for v in me.data.vertices:
    for g in v.groups: W[v.index,g.group]=g.weight
np.save(WORK+f'/W_{tag}.npy',W); open(WORK+f'/W_{tag}_names.txt','w').write('\n'.join(names))
def g(n): return W[:,names.index(n)]
for n in ('ear_l','scapula_l','upperarm_l','thigh_l','spine_04','head'):
    w=g(n); P=V[w>.5]
    print(n,'n>.5',len(P),'bbox',P.min(0).round(2) if len(P) else None,P.max(0).round(2) if len(P) else None)
left=[i for i,n in enumerate(names) if n.endswith('_l')]
print('left-bone weight on x<-0.03:',float(W[V[:,0]<-.03][:,left].sum(1).max()))
