"""Build an oriented, anatomical skeleton for Rivergale and skin it."""
import sys, time; sys.path.insert(0,str(__import__('pathlib').Path(__file__).resolve().parent))
from tarn_load import *
import scipy.sparse as sp, scipy.sparse.csgraph as cg
from mathutils import Vector as Vec
me,old=load(textured=False)
oldW=np.load(WORK+'/oldW.npy'); oldN=open(WORK+'/oldW_names.txt').read().split('\n')
bpy.data.objects.remove(old)
me.parent=None
for g in list(me.vertex_groups): me.vertex_groups.remove(g)
for m in list(me.modifiers): me.modifiers.remove(m)
me.data.transform(mathutils.Matrix.Translation((0,0,0.9495)))
V=np.array([v.co for v in me.data.vertices]); E=np.array([e.vertices[:] for e in me.data.edges])

# ---- tail plumes: geodesic centrelines from the old plume ownership
L=np.linalg.norm(V[E[:,0]]-V[E[:,1]],axis=1)+1e-6
dom=oldW.argmax(1); on=lambda n: oldN.index(n)
def plume_chain(side,level,segments=6):
    names=[f'Tail{level}{side}',f'Tail{level}{side}Tip']
    mask=np.isin(dom,[on(n) for n in names])|(dom==on('TailBase'))
    idx=np.flatnonzero(mask); rm=-np.ones(len(V),int); rm[idx]=np.arange(len(idx))
    e=mask[E[:,0]]&mask[E[:,1]]
    A=sp.coo_matrix((L[e],(rm[E[e,0]],rm[E[e,1]])),shape=(len(idx),)*2).tocsr()
    base=np.flatnonzero(dom[idx]==on('TailBase'))
    d=cg.dijkstra(A,directed=False,indices=base,min_only=True)
    plume=np.flatnonzero(np.isin(dom[idx],[on(n) for n in names])&np.isfinite(d))
    dd=d[plume]; qs=np.quantile(dd,np.linspace(0,1,segments+1))
    pts=[]
    for a,b in zip(qs[:-1],qs[1:]):
        s=plume[(dd>=a)&(dd<=b)]; pts.append(V[idx[s]].mean(0))
    # tip: extend along last direction to the farthest 2% of the plume
    far=plume[dd>=np.quantile(dd,.98)]; pts.append(V[idx[far]].mean(0))
    return pts
plumes={}
for side in 'LR':
    for level in ('Upper','Lower'):
        plumes[(side,level)]=plume_chain(side,level)
        print('plume',side,level,np.round(plumes[(side,level)],3).tolist())

# ---- skeleton (Blender: +X = animal left, -Y = forward, Z up, ground at 0)
arm=bpy.data.armatures.new('RivergaleRig'); rig=bpy.data.objects.new('RivergaleRig',arm)
bpy.context.scene.collection.objects.link(rig); bpy.context.view_layer.objects.active=rig
bpy.ops.object.mode_set(mode='EDIT'); eb=arm.edit_bones
UP=Vec((0,0,1)); FWD=Vec((0,-1,0))
def bone(name,head,tail,parent=None,roll_to=UP,connect=False,deform=True):
    b=eb.new(name); b.head=Vec(head); b.tail=Vec(tail)
    b.align_roll(roll_to)   # bone Z toward roll_to, so X is the lateral hinge
    if parent: b.parent=eb[parent]; b.use_connect=connect
    b.use_deform=deform; return b
bone('root',(0,0,0),(0,-.25,0),deform=False,roll_to=UP)
# spine runs tail->head so each child is further forward
spine=[(0,.36,.80),(0,.22,.80),(0,.08,.79),(0,-.06,.785),(0,-.20,.80),(0,-.33,.86)]
bone('pelvis',spine[0],spine[1],'root')
for i in range(1,5):
    bone(f'spine_0{i}',spine[i],spine[i+1],'pelvis' if i==1 else f'spine_0{i-1}',connect=True)
neck=[(0,-.33,.86),(0,-.40,.95),(0,-.445,1.04),(0,-.47,1.12)]
for i in range(3):
    bone(f'neck_0{i+1}',neck[i],neck[i+1],'spine_04' if i==0 else f'neck_0{i}',connect=True,roll_to=FWD if False else UP)
bone('head',(0,-.47,1.12),(0,-.80,1.15),'neck_03',connect=True)
bone('jaw',(0,-.50,1.10),(0,-.76,1.09),'head')
for s,sx in (('l',1),('r',-1)):
    bone(f'ear_{s}',(sx*.13,-.50,1.27),(sx*.17,-.48,1.50),'head',roll_to=FWD)
    # forelimb: scapula slopes from the withers down to the point of the shoulder
    bone(f'scapula_{s}',(sx*.085,-.21,.96),(sx*.14,-.37,.73),'spine_04',roll_to=FWD)
    bone(f'upperarm_{s}',(sx*.14,-.37,.73),(sx*.12,-.285,.46),f'scapula_{s}',connect=True,roll_to=FWD)
    bone(f'lowerarm_{s}',(sx*.12,-.285,.46),(sx*.125,-.37,.125),f'upperarm_{s}',connect=True,roll_to=FWD)
    bone(f'hand_{s}',(sx*.125,-.37,.125),(sx*.15,-.445,.05),f'lowerarm_{s}',connect=True,roll_to=FWD)
    bone(f'fingers_{s}',(sx*.15,-.445,.05),(sx*.17,-.545,.03),f'hand_{s}',connect=True,roll_to=UP)
    # hindlimb
    bone(f'thigh_{s}',(sx*.14,.30,.765),(sx*.145,.25,.52),'pelvis',roll_to=FWD)
    bone(f'calf_{s}',(sx*.145,.25,.52),(sx*.155,.535,.30),f'thigh_{s}',connect=True,roll_to=FWD)
    bone(f'foot_{s}',(sx*.155,.535,.30),(sx*.20,.49,.07),f'calf_{s}',connect=True,roll_to=FWD)
    bone(f'toes_{s}',(sx*.20,.49,.07),(sx*.27,.41,.03),f'foot_{s}',connect=True,roll_to=UP)
bone('tail_root',(0,.38,.82),(0,.50,.90),'pelvis')
for (side,level),pts in plumes.items():
    s=side.lower(); tag=('upper' if level=='Upper' else 'lower')
    pts=[np.array((0,.50,.90))]+pts[1:]
    prev='tail_root'
    for i in range(len(pts)-1):
        n=f'plume_{tag}_{s}_{i+1:02d}'
        bone(n,pts[i],pts[i+1],prev,connect=(i>0),roll_to=UP); prev=n
bpy.ops.object.mode_set(mode='OBJECT')
print('bones',len(arm.bones))

# ---- bone-heat skin
t=time.time()
bpy.ops.object.select_all(action='DESELECT'); me.select_set(True); rig.select_set(True)
bpy.context.view_layer.objects.active=rig
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
print('heat weights %.1fs'%(time.time()-t))
empty=[g.name for g in me.vertex_groups if not any(g.index in [x.group for x in v.groups] for v in me.data.vertices[:1])]
counts={g.name:0 for g in me.vertex_groups}
unweighted=0
for v in me.data.vertices:
    if not v.groups: unweighted+=1; continue
    best=max(v.groups,key=lambda x:x.weight); counts[me.vertex_groups[best.group].name]+=1
print('unweighted',unweighted); print(counts)
bpy.ops.wm.save_as_mainfile(filepath=WORK+'/rivergale_heat.blend')
