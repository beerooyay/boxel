"""Anatomical clean-up of the bone-heat skin."""
import sys; sys.path.insert(0,str(__import__('pathlib').Path(__file__).resolve().parent))
import bpy, numpy as np, scipy.sparse as sp
from paths import WORK, BUILD
bpy.ops.wm.open_mainfile(filepath=WORK+'/rivergale_heat.blend')
me=bpy.data.objects['RivergaleMeshy']; rig=bpy.data.objects['RivergaleRig']
V=np.array([v.co for v in me.data.vertices]); x,y,z=V.T
names=[g.name for g in me.vertex_groups]; ix={n:i for i,n in enumerate(names)}
W=np.load(WORK+'/W_heat.npy').astype(np.float64)
def ss(a,b,v):
    u=np.clip((v-a)/(b-a),0,1); return u*u*(3-2*u)
def take(src_cols, dst, frac):
    """Move frac of the weight in src columns to dst column."""
    for c in src_cols:
        m=W[:,c]*frac; W[:,c]-=m; W[:,dst]+=m

# 1. no bleed across the midline; the girdle bones also leave the dorsal and ventral midline to the trunk
for side,sx in (('l',1),('r',-1)):
    limb=[ix[n] for n in names if n.endswith('_'+side) and not n.startswith('ear') and not n.startswith('plume')]
    low=ss(.40,.30,z)
    keep=ss(.015,.06,sx*x)*(1-low)+(sx*x>0)*low   # below the belly the legs stand apart: bleed goes to the twin bone, never the trunk
    other='r' if side=='l' else 'l'
    for c in limb:
        dst=ix['spine_04'] if c in (ix['scapula_'+side],ix['upperarm_'+side]) else ix['pelvis']
        twin=ix[names[c][:-1]+other]
        moved=W[:,c]*(1-keep); W[:,c]-=moved
        W[:,dst]+=moved*(1-low); W[:,twin]+=moved*low
    for n in [n for n in names if n.startswith('ear_'+side) or n.startswith(f'plume_upper_{side}') or n.startswith(f'plume_lower_{side}')]:
        c=ix[n]; moved=W[:,c]*(1-ss(-.01,.03,sx*x)); W[:,c]-=moved; W[:,ix['tail_root' if n.startswith('plume') else 'head']]+=moved

# 2. ears own only the pinna
for side,sx in (('l',1),('r',-1)):
    c=ix['ear_'+side]; pinna=ss(1.29,1.37,z)*ss(.03,.07,sx*x)*(y>-.66)
    moved=W[:,c]*(1-pinna); W[:,c]-=moved; W[:,ix['head']]+=moved

# 3. skull to head, throat to the neck chain
skull=ss(-.45,-.53,y)*ss(1.0,1.08,z)
for n in ('neck_02','neck_03','spine_04'):
    c=ix[n]; moved=W[:,c]*skull; W[:,c]-=moved; W[:,ix['head']]+=moved

# 3b. unlock the yoke: the scapula/upper arm don't own the withers ridge, back of the neck or the chest front
#     rigidly. Hand part of it to the axial chain (it then gets the smooth spine_04/neck blend below).
for side,sx in (('l',1),('r',-1)):
    dorsal=ss(.86,1.00,z)*ss(-.28,-.36,y)*(1-ss(.10,.17,sx*x))*.65
    chest=ss(-.40,-.50,y)*ss(.40,.55,z)*(1-ss(.80,.95,z))*(1-ss(.08,.15,sx*x))*.5
    for b,f in (('scapula_',dorsal+chest*.8),('upperarm_',chest)):
        c=ix[b+side]; moved=W[:,c]*f; W[:,c]-=moved; W[:,ix['spine_04']]+=moved*.5; W[:,ix['neck_01']]+=moved*.5

# 4. redistribute the axial share smoothly along the spine curve (hat functions at joints)
axial=['pelvis','spine_01','spine_02','spine_03','spine_04','neck_01','neck_02','neck_03']
B=rig.data.bones
centres=np.array([[(B[n].head_local+B[n].tail_local)[k]/2 for k in range(3)] for n in axial])
share=W[:,[ix[n] for n in axial]].sum(1)
# project onto the polyline of bone centres (y,z) -> parameter t
P=centres[:,1:]; Q=V[:,1:]; best_t=np.zeros(len(V)); best_d=np.full(len(V),1e9)
for i in range(len(P)-1):
    a,b=P[i],P[i+1]; ab=b-a; t=np.clip(((Q-a)@ab)/(ab@ab),0,1)
    d=np.linalg.norm(Q-(a+t[:,None]*ab),axis=1); m=d<best_d; best_d[m]=d[m]; best_t[m]=i+t[m]
# clamp the ends: behind the pelvis centre stays pelvis, ahead of neck_03 stays neck_03 (head handled above)
hat=np.maximum(0,1-np.abs(best_t[:,None]-np.arange(len(axial))[None,:]))
hat/=hat.sum(1,keepdims=True)
# blend: keep 35% of heat's own axial split for local detail, 65% from the smooth curve
heat_axial=W[:,[ix[n] for n in axial]]
smooth_axial=hat*share[:,None]
W[:,[ix[n] for n in axial]]=.35*heat_axial+.65*smooth_axial


# 5. light Laplacian smoothing on the mesh graph, then 4 influences
E=np.array([e.vertices[:] for e in me.data.edges]); n=len(V)
A=sp.coo_matrix((np.ones(2*len(E)),(np.r_[E[:,0],E[:,1]],np.r_[E[:,1],E[:,0]])),shape=(n,n)).tocsr()
deg=np.asarray(A.sum(1)).ravel(); deg[deg==0]=1
# paws and digits keep crisp joints; smooth trunk, girdles and neck more
lock=np.zeros(n); lock[z<.06]=1.
for it in range(6):
    avg=(A@W)/deg[:,None]
    W=W+(.5*(1-lock))[:,None]*(avg-W)
W[W<0]=0

# 5b. lower legs carry no trunk: anything axial below the belly goes to that leg's chain
trunk=[ix[n] for n in axial+['tail_root']]
lowleg=ss(.38,.28,z)
for side,sx in (('l',1),('r',-1)):
    for chain,ysel in ((('lowerarm','hand','fingers'),y<-.15),(('calf','foot','toes'),y>.15)):
        cols=[ix[f'{b}_{side}'] for b in chain]
        m=ysel&(sx*x>0)
        f=lowleg[m][:,None]
        moved=(W[np.ix_(np.flatnonzero(m),trunk)]*f).sum(1)
        W[np.ix_(np.flatnonzero(m),trunk)]*=(1-f)
        cw=W[np.ix_(np.flatnonzero(m),cols)]; cs=cw.sum(1,keepdims=True)
        dist=np.where(cs>1e-6,cw/np.maximum(cs,1e-9),np.array([[1.,0,0]]))
        W[np.ix_(np.flatnonzero(m),cols)]+=dist*moved[:,None]

# 6. lower-leg hinges get half-rotation helper bones (wrist, knuckle, hock, toe joint).
#    Each helper sits on the joint, follows the proximal bone and copies 50% of the distal bone's motion.
#    Around each joint the skin is a quadratic Bezier proximal -> helper -> distal, measured across the joint's
#    bisector plane, so the surface rolls over the hinge with leeway instead of tearing at a seam.
HELP={'fore':(('lowerarm','hand','wrist'),('hand','fingers','knuckle')),
      'hind':(('calf','foot','hock'),('foot','toes','toejoint'))}
WIDTH={'wrist':.05,'knuckle':.035,'hock':.05,'toejoint':.04}
bpy.context.view_layer.objects.active=rig; bpy.ops.object.mode_set(mode='EDIT'); eb=rig.data.edit_bones
for side in 'lr':
    for limb,pairs in HELP.items():
        for prox,dist,hn in pairs:
            d=eb[f'{dist}_{side}']; h=eb.new(f'{hn}_{side}')
            h.head=d.head.copy(); h.tail=d.tail.copy(); h.roll=d.roll; h.parent=eb[f'{prox}_{side}']; h.use_deform=True
bpy.ops.object.mode_set(mode='POSE')
for side in 'lr':
    for limb,pairs in HELP.items():
        for prox,dist,hn in pairs:
            c=rig.pose.bones[f'{hn}_{side}'].constraints.new('COPY_TRANSFORMS'); c.target=rig; c.subtarget=f'{dist}_{side}'; c.influence=.5
bpy.ops.object.mode_set(mode='OBJECT')
B=rig.data.bones
for side in 'lr':
    for limb,pairs in HELP.items():
        for prox,dist,hn in pairs:
            me.vertex_groups.new(name=f'{hn}_{side}'); names.append(f'{hn}_{side}'); ix[names[-1]]=len(names)-1
W=np.hstack([W,np.zeros((len(V),len(names)-W.shape[1]))])
def bez(a): return (1-a)**2, 2*a*(1-a), a*a
for side in 'lr':
    for limb,((p0,p1,h1),(_,p2,h2)) in HELP.items():
        chain=[p0,p1,p2]; cols=[ix[f'{b}_{side}'] for b in chain]
        share=W[:,cols].sum(1); sel=np.flatnonzero(share>.02)
        Q=V[sel]
        def across(j):
            pb,db=B[f'{chain[j]}_{side}'],B[f'{chain[j+1]}_{side}']
            J=np.array(db.head_local); n=np.array((pb.tail_local-pb.head_local).normalized()+(db.tail_local-db.head_local).normalized())
            n/=np.linalg.norm(n); return (Q-J)@n
        a1=np.clip(.5+across(0)/(2*WIDTH[h1]),0,1); a2=np.clip(.5+across(1)/(2*WIDTH[h2]),0,1)
        a1=a1*a1*(3-2*a1); a2=a2*a2*(3-2*a2)
        # anything above the elbow/knee end of the proximal bone stays with the heat weights' upper share
        b0,bh1,b1=bez(a1); m,hh2,dd=bez(a2)
        out=np.zeros((len(sel),5)); out[:,0]=b0; out[:,1]=bh1; out[:,2]=b1*m; out[:,3]=b1*hh2; out[:,4]=b1*dd
        allc=cols[:1]+[ix[f'{h1}_{side}']]+cols[1:2]+[ix[f'{h2}_{side}']]+cols[2:]
        W[np.ix_(sel,allc)]=out*share[sel,None]

order=np.argsort(-W,1)[:,:4]; top=np.take_along_axis(W,order,1); top[top<.01]=0
top/=top.sum(1,keepdims=True)
for g in me.vertex_groups: g.remove(range(n))
for k in range(4):
    for c in range(len(names)):
        sel=np.flatnonzero((order[:,k]==c)&(top[:,k]>0))
        if len(sel):
            vals=top[sel,k]
            # add in buckets of identical weight is slow; per-vertex add
            g=me.vertex_groups[c]
            for v,w in zip(sel.tolist(),vals.tolist()): g.add([v],w,'REPLACE')
dom=order[:,0]
print({names[c]:int((dom==c).sum()) for c in range(len(names)) if not names[c].startswith('plume')})
bpy.ops.wm.save_as_mainfile(filepath=WORK+'/rivergale_v2.blend')
