"""Add independent ear controls without changing the bind shape."""
import numpy as np

import rig
from gltf import read


def add_articulation(model, vertices):
    doc=model.doc
    skin=doc['skins'][0]
    attr=doc['meshes'][0]['primitives'][0]['attributes']
    joints=read(model,attr['JOINTS_0'],4,'u1')
    weights=read(model,attr['WEIGHTS_0'],4,'u1')
    bind=read(model,skin['inverseBindMatrices'],16,'<f4').reshape(-1,4,4)
    x,y,z=vertices.T
    ease=rig.smooth
    def attach(name,parent,point,influence):
        nonlocal bind
        bone=rig.indices[parent]
        ix=len(rig.parents)
        assert len(doc['nodes'])==ix+1
        rig.indices[name]=ix
        rig.joint_names.append(name)
        rig.parents.append(bone)
        rig.rest=np.vstack((rig.rest,point))
        rig.local=np.vstack((rig.local,point-rig.rest[bone]))
        doc['nodes'][bone+1].setdefault('children',[]).append(ix+1)
        doc['nodes'].append({'name':name,'translation':rig.local[ix].tolist()})
        model.parents[ix+1] = bone+1
        skin['joints'].append(ix+1)
        inv=np.eye(4,dtype=np.float32)
        inv[3,:3]=-point
        bind=np.concatenate((bind,inv[None]))
        for i in np.flatnonzero(influence>0):
            parent_slots=np.flatnonzero((joints[i]==bone)&(weights[i]>0))
            if not len(parent_slots):
                continue
            parent_slot=parent_slots[0]
            share=int(round(weights[i,parent_slot]*influence[i]))
            free=np.flatnonzero(weights[i]==0)
            if len(free) and 0<share<weights[i,parent_slot]:
                joints[i,free[0]]=ix
                weights[i,free[0]]=share
                weights[i,parent_slot]-=share
            elif influence[i]>.82:
                # Rigid ear tips have no benefit from a residual skull weight.
                joints[i,parent_slot]=ix

    for side,sign in [('L',1.),('R',-1.)]:
        ear=ease(.30,.445,y)*ease(.056,.108,sign*x)*ease(.355,.435,z)*(1-ease(.568,.655,z))
        attach('Ear_'+side,'Head',np.array([sign*.151,.315,.503]),ear)

    assert np.all(weights.sum(1)==255)
    skin['inverseBindMatrices']=model.attr(bind,'MAT4',5126)
    attr['JOINTS_0']=model.attr(joints,'VEC4',5121,target=34962)
    attr['WEIGHTS_0']=model.attr(weights,'VEC4',5121,True,34962)
    return joints, weights
