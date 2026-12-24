"""Second FLIP experiment: include local velocity observations and more scene seeds.

Old evaluation seeds may be used for training here. The second test uses
only new scene IDs 5200–5223. Inference never inspects action outcomes.
"""
import argparse
import hashlib
import json
import time
from pathlib import Path
import numpy as np
import pandas as pd
import model

def describe(h,vel,cfg):
    v=model.inputs(h,cfg)
    # A few fixed 3D neighborhoods near the inlet, liquid surface and gauge.
    # The velocity array is in solver units and z/y/x/component order.
    points=[(int(round((cfg['inlet'][2]+2)*8)),int(round((cfg['inlet'][1]+2)*8)),int(round((cfg['inlet'][0]+2)*8))),
            (int(round(cfg['pool']*8+2)),16,10),
            (int(round(cfg['pool']*8+2)),16,20)]
    extra=[]
    for z,y,x in points:
        z,y,x=np.clip([z,y,x],3,28)
        a=vel[:,z-3:z+4,y-3:y+4,x-3:x+4]
        mean=a.mean(axis=(1,2,3),dtype='d')
        spread=a.std(axis=(1,2,3),dtype='d')
        extra.extend(mean[1]);extra.extend(mean[1]-mean[0]);extra.extend(spread[1])
    return np.r_[v,np.asarray(extra)]

def observations(root,ids):
    manifest=pd.read_csv(root/'manifest.csv')
    result=[]
    live=[]
    for sid in ids:
        rows=manifest[manifest.sid==sid]
        assert len(rows)==17
        with np.load(root/f'{sid}-16/state.npz') as f:
            h=f['height'][:3].copy();vel=f['velocity'].copy()
        cfg=json.loads((root/f'{sid}-16/config.json').read_text())
        x=describe(h,vel,cfg)
        y=[]
        for row in rows.sort_values('delay').itertuples(index=False):
            p=root/f'{sid}-{row.delay:02d}'
            assert hashlib.sha256((p/'state.npz').read_bytes()).hexdigest()==row.state_sha256
            assert hashlib.sha256((p/'config.json').read_bytes()).hexdigest()==row.config_sha256
            with np.load(p/'state.npz') as f:
                assert np.array_equal(f['height'][:3],h)
                assert np.array_equal(f['velocity'],vel)
                y.append(float(f['height'][-1].mean(dtype='d')))
        result.append((sid,x,y))
        live.append((h,vel,cfg))
    ids,x,y=map(np.asarray,zip(*result))
    return ids,x,y,live

SETS=[
    np.arange(30),
    np.arange(57),
    np.r_[np.arange(8),10,13,16,19,22,25,np.arange(30,57)],
    np.r_[1,2,4,5,7,10,13,16,19,22,25,26,27,28,29,np.arange(30,57)],
    np.array([0,1,2,3,4,5,6,7,10,13,16,19,22,25,26,27]),
    np.r_[np.arange(8),10,13,16,19,22,25],
    np.r_[np.arange(8),10,13,16,19,22,25,32,35,38,41,44,47,50,53,56],
]
def kernel(z,q,kind,width):
    lin=1+np.einsum('ni,mi->nm',z,q)/z.shape[1]
    if kind==0:return lin
    if kind==1:return lin+np.exp(-((z[:,None]-q[None])**2).mean(2)/width)
    return lin**2
def fit(x,y,columns,tr,kind,width,reg,power):
    mean=x[tr][:,columns].mean(0)
    scale=np.maximum(x[tr][:,columns].std(0),1e-7)
    z=(x[:,columns]-mean)/scale
    a=(y-x[:,10,None])/x[:,1,None]**power
    k=kernel(z,z[tr],kind,width)
    alpha=np.linalg.solve(k[tr]+np.eye(tr.sum())*reg,a[tr])
    assert np.isfinite(alpha).all()
    p=x[:,10,None]+np.einsum('ij,jk->ik',k,alpha)*x[:,1,None]**power
    return p,dict(columns=columns,mean=mean,scale=scale,anchors=z[tr],alpha=alpha,kind=kind,width=width,power=power)
def forecast(x,p):
    z=(x[:,p['columns']]-p['mean'])/p['scale']
    k=kernel(z,p['anchors'],int(p['kind']),float(p['width']))
    return x[:,10,None]+np.einsum('ij,jk->ik',k,p['alpha'])*x[:,1,None]**int(p['power'])
def train(a):
    ids,x,y,_=observations(a.root,[*model.IDS_TRAIN,*model.IDS_DEV,*model.IDS_TEST])
    tr=(ids<5050)|(ids>=5100)
    best=[]
    for i,columns in enumerate(SETS):
        for kind in [0,1,2]:
            for width in [.25,1,4] if kind==1 else [1]:
                for reg in [.003,.03,.3,1,3]:
                    for power in [0,1,2]:
                        p,params=fit(x,y,columns,tr,kind,width,reg,power)
                        quality=model.evaluate(p[~tr],y[~tr],x[~tr])
                        # Minimize development MAE, then decision regret, to
                        # avoid selection on just a handful of exact ties.
                        best.append((quality[1],quality[2],-quality[0],i,kind,width,reg,power,params,p))
    best.sort(key=lambda v:v[:8])
    a.out.mkdir(exist_ok=True,parents=True)
    pd.DataFrame([v[:8] for v in best],columns=['mae','regret','neg_exact','features','kernel','width','ridge','power']).to_csv(a.out/'development.csv',index=False)
    for j,v in enumerate(best[:3]):np.savez(a.out/f'model{j}.npz',**v[8])
    p=np.array([v[9] for v in best[:3]]).mean(0)
    print('D mean of three lowest MAE',model.evaluate(p[~tr],y[~tr],x[~tr]))
    baseline=((y[tr]-x[tr,10,None])/x[tr,1,None]**2).mean(0)
    np.save(a.out/'lookup.npy',baseline)
def test(a):
    ids,x,y,live=observations(a.root,range(5200,5224))
    params=[dict(np.load(a.out/f'model{j}.npz')) for j in range(3)]
    p=np.array([forecast(x,m) for m in params]).mean(0)
    lookup=x[:,10,None]+x[:,1,None]**2*np.load(a.out/'lookup.npy')
    initial=model.predict(x[:,:30],np.load(a.previous/'model.npz'))
    print('F new ensemble',model.evaluate(p,y,x),'old model',model.evaluate(initial,y,x),'lookup',model.evaluate(lookup,y,x))
    targets=x[:,10,None]+model.TARGET_OFFSETS
    results=[]
    for j,sid in enumerate(ids):
        for k,goal in enumerate(targets[j]):
            oracle=model.choose(y,targets)[j,k]
            for name,pred in [('ensemble',p),('original',initial),('lookup',lookup)]:
                d=model.choose(pred,targets)[j,k]
                miss=abs(y[j,d]-goal)
                results.append((sid,goal,name,d,oracle,miss,miss-abs(y[j,oracle]-goal),int(goal<y[j].min() or goal>y[j].max())))
    pd.DataFrame(results,columns=['id','target','method','delay','oracle','miss','regret','outside']).to_csv(a.out/'decisions.csv',index=False)
    # Time the actual Python query with resident input and all 17 responses.
    # Include feature extraction, ensemble inference and all four decisions.
    timing=[]
    for j,(h,v,cfg) in enumerate(live):
        for rep in range(-2,20):
            start=time.perf_counter_ns()
            inp=describe(h,v,cfg)[None,:]
            f=np.array([forecast(inp,m) for m in params]).mean(0)
            picked=model.choose(f,inp[:,10,None]+model.TARGET_OFFSETS)
            elapsed=(time.perf_counter_ns()-start)/1e6
            assert np.allclose(f,p[j:j+1],rtol=0,atol=1e-12)
            if rep>=0:timing.append((ids[j],rep,elapsed,*picked[0]))
    pd.DataFrame(timing,columns=['id','trial','ms','pick0','pick1','pick2','pick3']).to_csv(a.out/'timings.csv',index=False)
    for label,q in [('ensemble',p),('original',initial),('lookup',lookup)]:
        pass
    rows=[(sid,d,y[j,d],p[j,d],initial[j,d],lookup[j,d]) for j,sid in enumerate(ids) for d in range(17)]
    pd.DataFrame(rows,columns=['id','delay','truth','ensemble','original','lookup']).to_csv(a.out/'predictions.csv',index=False)

if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('mode',choices=['train','test']);cli.add_argument('root',type=Path);cli.add_argument('out',type=Path);cli.add_argument('--previous',type=Path,default=Path(__file__).parent/'results')
    a=cli.parse_args()
    (train if a.mode=='train' else test)(a)
