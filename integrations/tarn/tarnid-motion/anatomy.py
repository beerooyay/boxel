"""Fitted bind landmarks in the original GLBs' Y-up, +Z-forward space."""
import numpy as np
import rig

# Landmarks follow the side silhouette. Feet are measured independently below.
LANDMARKS = {
    'Ajax': {
        'axis': [(0,.06,-.13),(0,.08,.10),(0,.09,.41),(0,.18,.55),(0,.32,.62),(0,.44,.69)],
        'fore': [(.115,.15,.43),(.132,-.015,.52),(.133,-.225,.46),(.133,-.56,.53)],
        'hind': [(.14,.055,-.14),(.15,-.20,-.04),(.15,-.45,-.18)],
        'tail': [(0,.09,-.27),(0,-.025,-.36),(0,-.19,-.45),(0,-.37,-.58),(0,-.54,-.75),(0,-.62,-.88)]},
    'Pandan': {
        'axis': [(0,.115,-.22),(0,.15,.025),(0,.17,.29),(0,.20,.44),(0,.22,.56),(0,.225,.68)],
        'fore': [(.12,.26,.27),(.14,.085,.39),(.13,-.115,.34),(.13,-.31,.43)],
        'hind': [(.16,.11,-.23),(.18,-.105,-.12),(.18,-.26,-.28)],
        'tail': [(0,.10,-.37),(0,-.02,-.46),(0,-.12,-.56),(0,-.17,-.69),(0,-.15,-.82),(0,-.12,-.92)]}
}


def fit(model, species, points):
    spec = LANDMARKS[species]
    names, parents, positions = [], [], []
    def joint(name, parent, xyz):
        parents.append(names.index(parent) if parent else -1)
        positions.append(np.asarray(xyz)); names.append(name)
    joint('Root', None, (0,0,0))
    parent='Root'
    for name, xyz in zip(('Pelvis','Spine','Chest','Neck','UpperNeck','Head'), spec['axis']):
        joint(name,parent,xyz); parent=name
    parent='Pelvis'
    for i,xyz in enumerate(spec['tail']):
        name=f'Tail{i+1}'; joint(name,parent,xyz); parent=name
    for side,sign in [('L',1),('R',-1)]:
        for front in (True,False):
            links=('Scapula','UpperFore','LowerFore','Carpus','ForePaw') if front else ('Thigh','Shin','Hock','HindPaw')
            lower=(points[:,1]<points[:,1].min()+.025)&(points[:,0]*sign>.035)
            lower &= points[:,2]>.24 if front else (points[:,2]<.20)&(points[:,2]>-.38)
            foot=np.median(points[lower],axis=0); foot[1]+=.044;foot[2]-=.035
            limb=np.array(spec['fore' if front else 'hind']);limb[:,0]*=sign
            if species=='Ajax':
                limb[-1,2]+=sign*(.038 if front else .09)
            parent='Chest' if front else 'Pelvis'
            for label,xyz in zip(links,[*limb,foot]):
                name=label+'_'+side; joint(name,parent,xyz); parent=name
    loc=np.array(positions); rel=loc.copy()
    for i,p in enumerate(parents):
        if p>=0: rel[i]-=loc[p]
    mesh=model.doc['nodes'][0];mesh.pop('matrix',None);mesh.update(name=species,skin=0)
    for i,n in enumerate(names):
        node={'name':n,'translation':rel[i].tolist()}
        children=[j+1 for j,p in enumerate(parents) if p==i]
        if children:node['children']=children
        model.doc['nodes'].append(node)
    model.doc['scenes'][0]['nodes'].append(1)
    inv=np.tile(np.eye(4,dtype='f4'),(len(names),1,1));inv[:,3,:3]=-loc
    model.doc['skins']=[dict(name=species+'Skeleton',skeleton=1,joints=list(range(1,len(names)+1)),inverseBindMatrices=model.attr(inv,'MAT4',5126))]
    ix=np.zeros((len(points),4),'u1');ws=np.zeros_like(ix)
    for start in range(0,len(points),12000):
        sl=slice(start,start+12000); a=points[sl]
        score=np.full((len(a),len(names)),-1e6)
        for j,n in enumerate(names[1:],1):
            children=[i for i,p in enumerate(parents) if p==j]
            end=loc[children[0]] if children else loc[j]+[0,0,.08]
            if n=='Head':end=loc[j]+[0,.02,.20]
            axis=end-loc[j];u=np.clip(((a-loc[j])*axis).sum(1)/np.dot(axis,axis),0,1)
            delta=a-loc[j]-u[:,None]*axis
            # Wide fur and skin surfaces follow the segment in profile.
            delta[:,0]*=.60 if '_' in n else .36
            score[:,j]=-np.sum(delta**2,axis=1)/(.012 if '_' not in n else .006)
            if '_' in n:
                sign=1 if n.endswith('L') else -1
                score[:,j]-=12*rig.smooth(-.025,.052,-sign*a[:,0])
            if n=='Head' and species=='Ajax':
                score[:,j]+=18*rig.smooth(.47,.60,a[:,1])
            if n.startswith('Tail'):
                score[:,j]-=16*rig.smooth(-.36,-.24,a[:,2])
            if '_' in n and species=='Ajax':
                score[:,j]-=22*(1-rig.smooth(-.44,-.30,a[:,2]))
        order=np.argsort(-score,axis=1)[:,:5]
        top=np.take_along_axis(score,order,axis=1)
        # A departing fourth influence must approach zero before its index switches.
        values=np.exp((top-top[:,:1])*1.25)
        values=np.maximum(0.,values[:,:4]-values[:,4:])
        order=order[:,:4]; w=values/np.maximum(values.sum(1,keepdims=True),1e-12)
        quant=np.rint(w*255).astype('i2');quant[:,0]+=255-quant.sum(1)
        ix[sl]=order;ws[sl]=quant
    attrs=model.doc['meshes'][0]['primitives'][0]['attributes']
    attrs.update(JOINTS_0=model.attr(ix,'VEC4',5121,target=34962),WEIGHTS_0=model.attr(ws,'VEC4',5121,True,34962))
