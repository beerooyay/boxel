"""Measure the exported surfaces and the bones that actually drive them."""
from pathlib import Path
import json
import numpy as np
from scipy.spatial.transform import Rotation
from build import D,MOTION,Glb,rig

def inspect(path,walk):
    m=Glb(path,walk);rig.bind(m);tris=m.triangles
    assert np.isfinite(m.rest).all() and tris.max()<len(m.rest) and tris.min()>=0
    assert np.max(abs(m.weights.sum(1)-1))<.001
    vec=np.cross(m.rest[tris[:,1]]-m.rest[tris[:,0]],m.rest[tris[:,2]]-m.rest[tris[:,0]])
    attrs=m.doc['meshes'][0]['primitives'][0]['attributes'];normals=m.read(attrs['NORMAL'])
    assert np.all(np.isfinite(normals)) and np.isfinite(m.read(attrs['TEXCOORD_0'])).all()
    report=dict(vertices=len(m.rest),triangles=len(tris),degenerate=int((np.linalg.norm(vec,axis=1)<1e-12).sum()),
                zero_normals=int((np.linalg.norm(normals,axis=1)<.1).sum()))
    # Repeat the topology count after welding coincident UV seam positions.
    _,unique=np.unique(np.round(m.rest,6),axis=0,return_inverse=True)
    tri=unique[tris]
    all_edges=np.sort(np.concatenate([tri[:,[0,1]],tri[:,[1,2]],tri[:,[2,0]]]),axis=1)
    _,counts=np.unique(all_edges,axis=0,return_counts=True)
    report['welded_boundary_edges']=int((counts==1).sum())
    report['welded_nonmanifold_edges']=int((counts>2).sum())
    report['skin_influences']=int(np.max((m.weights>0).sum(1)))
    duration=max(float(m.read(s['input'])[-1,0]) for s in m.anim['samplers'])
    worlds=np.array([m.world_pose(t) for t in np.linspace(0,duration,61)])
    local_yaw={}; mass={}
    for name in ('Pelvis','Spine','Chest','Neck','Head'):
        j=rig.indices[name];p=rig.parents[j]
        R=worlds[:,p+1,:3,:3].transpose(0,2,1)@worlds[:,j+1,:3,:3]
        local_yaw[name]=round(float(np.ptp(Rotation.from_matrix(R).as_euler('xyz',degrees=True)[:,1])),2)
        mass[name]=round(float((m.weights*(m.joints==j)).sum()/len(m.rest)*100),2)
    report.update(local_yaw_range_deg=local_yaw,weight_percent=mass)
    # Sample the visible trunk, including UV seams but excluding submillimetre edges.
    ax=[rig.indices[n] for n in ('Pelvis','Spine','Chest','Neck')]
    region=(m.weights*np.isin(m.joints,ax)).sum(1)>.55
    faces=tris[region[tris].all(1)]
    edges=np.sort(np.concatenate([faces[:,[0,1]],faces[:,[1,2]],faces[:,[2,0]]]),axis=1)
    edges=np.unique(edges,axis=0);edges=edges[::max(1,len(edges)//3500)]
    ds=np.linalg.norm(m.rest[edges[:,0]]-m.rest[edges[:,1]],axis=1)
    keep=ds>.001;edges=edges[keep];ds=ds[keep]
    idx,rev=np.unique(edges,return_inverse=True);edges=rev.reshape(-1,2)
    hom=np.c_[m.rest[idx],np.ones(len(idx))]
    ratios=[]
    for w in worlds[::2]:
        skin=w[m.skin['joints']]@m.bind_inverse
        actual=np.einsum('nkij,nj,nk->ni',skin[m.joints[idx],:3],hom,m.weights[idx])
        ratios.extend(np.linalg.norm(actual[edges[:,0]]-actual[edges[:,1]],axis=1)/ds)
    report['trunk_walk_edge_ratio_p01_p99']=np.percentile(ratios,[1,99]).round(3).tolist()
    return report
audit={}
for n in ('Rivergale','Bracken','Pandan','Ajax'):
    audit[n]={'game':inspect(D/'Build'/(n+'.glb'),'Walk')}
    previous=json.loads((D/'previous-walk-audit.json').read_text())
    if n in previous:audit[n]['previous']=previous[n]
(D/'audit.json').write_text(json.dumps(audit,indent=2))
for n,a in audit.items():print(n,a)
