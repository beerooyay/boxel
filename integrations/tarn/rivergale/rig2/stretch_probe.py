import sys; sys.path.insert(0,str(__import__('pathlib').Path(__file__).resolve().parent))
from gaits_anim import *
rig,me=open_rig(WORK+'/rivergale_v2.blend')
V=np.array([v.co for v in me.data.vertices]); E=np.array([e.vertices[:] for e in me.data.edges])
names=[g.name for g in me.vertex_groups]
L0=np.linalg.norm(V[E[:,0]]-V[E[:,1]],axis=1)+1e-9
for k in (3,5,0):
    pose(rig,WALK,WALK.period*k/12); bpy.context.view_layer.update()
    P=np.array([v.co for v in me.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh().vertices])
    r=np.linalg.norm(P[E[:,0]]-P[E[:,1]],axis=1)/L0
    low=(V[E[:,0],2]<.3)&(V[E[:,0],1]<-.2)
    bad=np.flatnonzero(low&(r>2.5))
    vs=np.unique(E[bad])
    print('frame',k,'stretched edges',len(bad),'max ratio %.1f'%r[low].max())
    if len(vs):
        print('  verts',len(vs),'bbox',V[vs].min(0).round(3),V[vs].max(0).round(3))
        for v in vs[:6]:
            print('  ',v,V[v].round(3),'->',P[v].round(3),sorted([(names[g.group],round(g.weight,2)) for g in me.data.vertices[v].groups],key=lambda t:-t[1]))
