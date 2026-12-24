"""Evaluate observed-state prediction on new Mantaflow smoke scenes.

Compare the earlier frozen history-only control with refits using a
common prior. Full-state candidates additionally see velocity and heat.
"""
import argparse
import hashlib
import importlib.util
import json
import time
from pathlib import Path
import numpy as np
import pandas as pd

HERE=Path(__file__).resolve().parent
CONTROL=HERE.parents[1]/'refine'/'control'
spec=importlib.util.spec_from_file_location('prism_control',CONTROL/'run.py')
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
PARAMS=dict(np.load(CONTROL/'weights.npz'))
TARGETS=np.array([.05,.1,.2,.3])
def opacity(seed,multi,frame):
    src=seed.copy()
    if multi:src[:,16:,:]=0;src[:,:,16:]=0
    z,y,x=np.rint([np.average(grid,weights=src) for grid in np.indices(src.shape)]).astype(int)
    box=frame[z+3:z+6,y-6:y+7,x-4:x+5].astype('f')/65535
    assert box.shape==(3,13,9)
    return (1-np.exp(-.35*box.sum(axis=1))).mean().item()
def features(d,vel,heat,cfg,full=True):
    multi=cfg['multi']
    x=module.features(d,multi)
    pos,radius,density,temp=cfg['emitters'][-1]
    # Both new candidates know the emitter parameters. Prior does not.
    basic=np.r_[x,float(multi),radius,density,temp,*pos]
    prior=module.forecast(x[None,:],PARAMS)[0]
    if not full:return basic,prior
    end=16 if multi else 32
    weight=d[2,:,:end,:end].astype('d')/65535
    mass=weight.sum()
    v=vel[1,:,:end,:end]
    t=heat[1,:,:end,:end]
    q=np.einsum('zyx,zyxi->i',weight,v)/mass
    old=np.einsum('zyx,zyxi->i',weight,vel[0,:,:end,:end])/mass
    std=np.sqrt(np.einsum('zyx,zyxi->i',weight,(v-q)**2)/mass)
    h=np.sum(weight*t)/mass
    dh=np.sum(weight*(t-heat[0,:,:end,:end]))/mass
    hs=np.sqrt(np.sum(weight*(t-h)**2)/mass)
    basic=np.r_[basic,q, q-old,std,h,dh,hs,np.max(t)]
    assert np.isfinite(basic).all()
    return basic,prior

def load(root,ids):
    manifest=pd.read_csv(root/'manifest.csv');records=[];live=[]
    for sid in ids:
        table=manifest[manifest.sid==sid]
        assert len(table)==17
        src=root/f'{sid}-16'
        cfg=json.loads((src/'config.json').read_text())
        with np.load(src/'state.npz') as a:
            d=a['density'][:3].copy();v=a['velocity'].copy();h=a['heat'].copy()
        x,p=features(d,v,h,cfg)
        truth=[]
        for row in table.sort_values('delay').itertuples(index=False):
            pth=root/f'{sid}-{row.delay:02d}'
            assert hashlib.sha256((pth/'state.npz').read_bytes()).hexdigest()==row.state_sha256
            assert hashlib.sha256((pth/'config.json').read_bytes()).hexdigest()==row.config_sha256
            with np.load(pth/'state.npz') as a:
                assert np.array_equal(a['density'][:3],d)
                assert np.array_equal(a['velocity'],v)
                assert np.array_equal(a['heat'],h)
                truth.append(opacity(d[0],cfg['multi'],a['density'][-1]))
        truth=np.array(truth)
        records.append((sid,x,p,truth[-1]-truth))
        live.append((d,v,h,cfg))
    ids,x,p,y=map(np.asarray,zip(*records))
    return ids,x,p,y,live

def choose(p):
    return 16-np.argmin(abs(p[:,None,::-1]-TARGETS[None,:,None]),axis=2)
def metric(p,y):
    a,b=choose(p),choose(y)
    return (int((a==b).sum()),float(abs(p-y).mean()),float((abs(np.take_along_axis(y,a,1)-TARGETS)-abs(np.take_along_axis(y,b,1)-TARGETS)).mean()))
def kernel(z,q,kind,w):
    if kind==0:return 1+np.einsum('ni,mi->nm',z,q)/z.shape[1]
    return 1+np.exp(-((z[:,None,:]-q[None,:,:])**2).mean(2)/w)
def forecast(x,p,a):
    z=(x[:,a['cols']]-a['mean'])/a['std']
    out=np.einsum('ij,jk->ik',kernel(z,a['anchors'],int(a['kind']),float(a['width'])),a['alpha'])
    return float(a['base'])*p+out
# Shared history features or same features supplemented with velocities and heat.
SETS=[
 [0,1,2,3,4,5,6,7,8,9,10,24,25,26,27,28,29,30],
 [0,1,3,4,6,7,8,9,10,13,14,24,25,26,27],
 [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,24,25,26,27],
 [0,1,3,4,7,8,13,14,24,25,26,27],
]
def train(a):
    ids,x,p,y,_=load(a.root,[*range(6000,6016),*range(6050,6058)])
    tr=ids<6050
    assert x.shape[1]==44
    a.out.mkdir(parents=True,exist_ok=True)
    traces=[]
    for full in [False,True]:
        best=None
        for i,subset in enumerate(SETS):
            for j,extra in enumerate([list(range(31,44)),[33,36,39,40,41,42,43]] if full else [[]]):
                cols=np.array(subset+extra)
                mean=x[tr][:,cols].mean(0);std=np.maximum(x[tr][:,cols].std(0),1e-7)
                z=(x[:,cols]-mean)/std
                for base in [.5,.8,1.]:
                    for kind in range(2):
                        for width in [.3,1,3] if kind==1 else [1]:
                            K=kernel(z,z[tr],kind,width)
                            for reg in [.01,.1,1,3,10]:
                                alpha=np.linalg.solve(K[tr]+np.eye(tr.sum())*reg,(y-base*p)[tr])
                                assert np.isfinite(alpha).all()
                                pred=base*p+np.einsum('ij,jk->ik',K,alpha)
                                m=metric(pred[~tr],y[~tr])
                                traces.append((full,i,j,base,kind,width,reg,*m))
                                score=(m[1],m[2],-m[0])
                                if best is None or score<best[0]:
                                    best=(score,dict(cols=cols,mean=mean,std=std,anchors=z[tr],alpha=alpha,base=base,kind=kind,width=width),m)
        name='thermal' if full else 'density'
        np.savez(a.out/(name+'.npz'),**best[1])
        print('D',name,best[2])
    pd.DataFrame(traces,columns=['full','features','extra','base','kind','width','ridge','exact','mae','regret']).to_csv(a.out/'development.csv',index=False)
    print('D frozen history control',metric(p[~tr],y[~tr]))
def test(a):
    ids,x,p,y,live=load(a.root,range(6100,6116))
    params={name:dict(np.load(a.out/(name+'.npz'))) for name in ['density','thermal']}
    predictions={'prior':p}
    for name,par in params.items():predictions[name]=forecast(x,p,par)
    rows=[]
    for name,q in predictions.items():
        print('fresh',name,metric(q,y))
        pa,oracle=choose(q),choose(y)
        for i,sid in enumerate(ids):
            for j,t in enumerate(TARGETS):
                d,b=pa[i,j],oracle[i,j]
                miss=abs(y[i,d]-t);best=abs(y[i,b]-t)
                rows.append((sid,t,name,d,b,miss,miss-best,int(t<y[i].min() or t>y[i].max())))
    pd.DataFrame(rows,columns=['id','target','method','choice','oracle','miss','regret','outside']).to_csv(a.out/'decisions.csv',index=False)
    rows=[(sid,d,y[i,d],*[predictions[k][i,d] for k in predictions]) for i,sid in enumerate(ids) for d in range(17)]
    pd.DataFrame(rows,columns=['id','delay','true',*predictions]).to_csv(a.out/'predictions.csv',index=False)
    times=[]
    for i,(d,v,h,cfg) in enumerate(live):
        for name,par in params.items():
            for rep in range(-2,15):
                start=time.perf_counter_ns()
                x,prior=features(d,v,h,cfg,name=='thermal')
                out=forecast(x[None,:],prior[None,:],par)
                choice=choose(out);elapsed=(time.perf_counter_ns()-start)/1e6
                assert np.allclose(out,predictions[name][i:i+1],atol=1e-10,rtol=0)
                if rep>=0:times.append((ids[i],name,rep,elapsed,*choice[0]))
    pd.DataFrame(times,columns=['id','method','trial','ms','d0','d1','d2','d3']).to_csv(a.out/'timings.csv',index=False)
if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('mode',choices=['train','test'])
    cli.add_argument('root',type=Path);cli.add_argument('out',type=Path)
    a=cli.parse_args()
    (train if a.mode=='train' else test)(a)
