"""Distortion audit: every 2nd frame of each gait, edge stretch/compress ratios grouped by the joint they straddle,
plus IK reach (target distance / chain length) so we know no leg snaps straight."""
import sys; sys.path.insert(0,str(__import__('pathlib').Path(__file__).resolve().parent))
from gaits_anim import *
rig,me=open_rig(WORK+'/rivergale_v2.blend')
V=np.array([v.co for v in me.data.vertices]); E=np.array([e.vertices[:] for e in me.data.edges])
names=[g.name for g in me.vertex_groups]
dom=np.zeros(len(V),int); dw=np.zeros(len(V))
for v in me.data.vertices:
    for g in v.groups:
        if g.weight>dw[v.index]: dw[v.index]=g.weight; dom[v.index]=g.group
L0=np.linalg.norm(V[E[:,0]]-V[E[:,1]],axis=1)+1e-9
leg=np.array([any(k in names[d] for k in ('arm','hand','finger','thigh','calf','foot','toe','scapula')) for d in dom])
emask=leg[E[:,0]]|leg[E[:,1]]
B=rig.data.bones
chain={s:{'fore':B['upperarm_'+s].length+B['lowerarm_'+s].length,'hind':B['thigh_'+s].length+B['calf_'+s].length} for s in 'lr'}
clips=[('Walk',WALK),('Trot',TROT),('Gallop',GALLOP)]
if len(sys.argv)>1 and sys.argv[-1]=='jump': clips=[]
for name,g in clips:
    worst={}; reach=0
    n=round(g.period*30)
    for f in range(0,n,2):
        pose(rig,g,g.period*f/n); bpy.context.view_layer.update(); dg=bpy.context.evaluated_depsgraph_get()
        P=np.array([v.co for v in me.evaluated_get(dg).to_mesh().vertices])
        r=np.linalg.norm(P[E[:,0]]-P[E[:,1]],axis=1)/L0
        dL=np.abs(np.linalg.norm(P[E[:,0]]-P[E[:,1]],axis=1)-L0); bad=emask&(dL>.012)&((r>1.8)|(r<.45))
        for e in np.flatnonzero(bad):
            k=tuple(sorted((names[dom[E[e,0]]],names[dom[E[e,1]]])))
            val=dL[e]*100
            if val>worst.get(k,(0,))[0]: worst[k]=(val,f,tuple(V[E[e,0]].round(3)),tuple(sorted([(names[x.group],round(x.weight,2)) for x in me.data.vertices[E[e,0]].groups],key=lambda t:-t[1])))
        for s in 'lr':
            for limb,up in (('fore','upperarm_'),('hind','thigh_')):
                pb=rig.pose.bones; tgt=pb[('hand_' if limb=='fore' else 'foot_')+s].head; hd=pb[up+s].head
                rr=(tgt-hd).length/chain[s][limb]
                if rr>reach: reach=rr; rinfo=(f,limb,s)
    print(name,'IK reach max %.3f'%reach,rinfo,'| distorted joints:',
          '')
    for k,v in sorted(worst.items(),key=lambda t:-t[1][0])[:7]: print('   ',k,round(v[0],1),'f',v[1],v[2],v[3])
