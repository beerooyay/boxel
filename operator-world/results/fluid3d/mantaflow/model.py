"""Predict mean mesh surface-envelope height for a separate FLIP solver."""
from pathlib import Path
import argparse
import json
import hashlib
import numpy as np
import pandas as pd

DIR=Path(__file__).resolve().parent
TARGET_OFFSETS=np.array([-.04,-.015,.015,.04])
IDS_TRAIN=range(5000,5024)
IDS_DEV=range(5050,5058)
IDS_TEST=range(5100,5124)
def inputs(h,config):
    # Dimensions are world metres. No future observation is read.
    # The first nine values describe the known initial pool and inlet.
    base=np.r_[config['pool'],config['radius'],config['inlet'],config['velocity']]
    mean=h.mean((1,2),dtype='d')
    # Centered spatial mean/variation, gauge patches and short-term observation.
    spread=h.std((1,2),dtype='d')
    west=h[:,:,0:6].mean((1,2),dtype='d')
    east=h[:,:,7:13].mean((1,2),dtype='d')
    north=h[:,7:13,:].mean((1,2),dtype='d')
    south=h[:,:6,:].mean((1,2),dtype='d')
    return np.r_[base,mean,spread,west,east,north,south,mean[2]-mean[1],mean[2]-mean[0],
                 west[2]-west[1],east[2]-east[1]]
def build(root,ids):
    manifest=pd.read_csv(root/'manifest.csv')
    rows=[]
    observed=[]
    for sid in ids:
        table=manifest[manifest.sid==sid]
        assert len(table)==17
        def read(d):
            row=table[table.delay==d].iloc[0]
            folder=root/f'{sid}-{d:02d}'
            state=(folder/'state.npz').read_bytes()
            config=(folder/'config.json').read_bytes()
            assert hashlib.sha256(state).hexdigest()==row.state_sha256
            assert hashlib.sha256(config).hexdigest()==row.config_sha256
            return np.load(folder/'state.npz'),json.loads(config)
        with read(16)[0] as a:
            h=a['height'][:3].copy()
            velocity=a['velocity'].copy()
        cfg=read(16)[1]
        x=inputs(h,cfg)
        values=[]
        for d in range(17):
            a,c=read(d)
            assert c['sid']==sid and c['delay']==d
            cfg_other=dict(c)
            cfg_other['delay']=16
            assert cfg_other==cfg
            with a:
                assert np.array_equal(a['height'][:3],h)
                assert np.array_equal(a['velocity'],velocity)
                values.append(float(a['height'][-1].mean(dtype='d')))
        rows.append((sid,x,values))
        observed.append((np.array([cfg[k] for k in ('pool','radius')]+cfg['inlet']+cfg['velocity'],dtype='d'),h))
    ids,x,y=map(np.asarray,zip(*rows))
    cfgs,heights=map(np.asarray,zip(*observed))
    return ids,x,y,cfgs,heights
def choose(y,target):
    return 16-np.argmin(abs(y[:,None,::-1]-target[:,:,None]),axis=-1)
def evaluate(p,y,x):
    target=x[:,10,None]+TARGET_OFFSETS
    a,b=choose(p,target),choose(y,target)
    return int((a==b).sum()),float(abs(p-y).mean()),float((abs(np.take_along_axis(y,a,1)-target)-abs(np.take_along_axis(y,b,1)-target)).mean())
# feature sets chosen from known configuration, observed height maps and summary features.
FEATURES=[
    np.array([1,2,3,4,5,6,7,10,12,13,16,19,22,25,26,27,28,29]),
    np.arange(30),
    np.array([0,1,2,4,5,7,10,13,16,19,22,25,26,27]),
    np.array([1,4,7,10,13,16,19,22,25,27]),
    np.array([0,1,2,3,4,5,6,7])
]
def transform(x,columns,mean,std):
    z=(x[:,columns]-mean)/std
    return z
def kernel(z,q,kind,width):
    if kind==0:return 1+z@q.T/z.shape[1]
    if kind==1:return 1+z@q.T/z.shape[1]+np.exp(-((z[:,None]-q[None])**2).mean(2)/width)
    return (1+z@q.T/z.shape[1])**2
def predict(x,params):
    idx=params['columns'].astype('i')
    z=transform(x,idx,params['mean'],params['std'])
    val=kernel(z,params['anchors'],int(params['kind']),float(params['width']))@params['alpha']
    return x[:,10,None]+val*x[:,1,None]**int(params['power'])
def train(args):
    ids,x,y,_,_=build(args.root,[*IDS_TRAIN,*IDS_DEV])
    tr=ids<5050
    best=None
    trace=[]
    for i,columns in enumerate(FEATURES):
        m=x[tr][:,columns].mean(0);sd=np.maximum(x[tr][:,columns].std(0),1e-8)
        z=transform(x,columns,m,sd)
        for power in [0,1,2]:
            values=(y-x[:,10,None])/x[:,1,None]**power
            for kind in range(3):
                for width in [.2,1,5] if kind==1 else [1]:
                    k=kernel(z,z[tr],kind,width)
                    for reg in [.001,.01,.1,1]:
                        alpha=np.linalg.solve(k[tr]+np.eye(tr.sum())*reg,values[tr])
                        p=x[:,10,None]+(k@alpha)*x[:,1,None]**power
                        metric=evaluate(p[~tr],y[~tr],x[~tr])
                        trace.append((i,power,kind,width,reg,*metric))
                        score=(-metric[0],metric[2],metric[1])
                        if best is None or score<best[0]:
                            best=(score,dict(columns=columns,mean=m,std=sd,anchors=z[tr],alpha=alpha,kind=kind,width=width,power=power))
    args.out.mkdir(exist_ok=True,parents=True)
    pd.DataFrame(trace,columns=['features','power','kernel','width','ridge','exact','mae','regret']).to_csv(args.out/'development.csv',index=False)
    p=best[1];np.savez(args.out/'model.npz',**p)
    ypred=predict(x,p)
    print('D',evaluate(ypred[~tr],y[~tr],x[~tr]),'selected',best[0])
    # Training mean changes, baseline, only fitted to known geometry and height.
    baseline=((y[tr]-x[tr,10,None])/x[tr,1,None]**2).mean(0)
    np.save(args.out/'lookup.npy',baseline)
    # Export standalone native reader.
    with (args.out/'weights.f64').open('wb') as f:
        arrays=[np.array([len(p['columns']),len(p['anchors']),int(p['kind']),float(p['width']),int(p['power'])]),p['columns'],p['mean'],p['std'],p['anchors'],p['alpha'],baseline]
        for a in arrays:np.asarray(a,dtype='<f8').tofile(f)
def test(args):
    ids,x,y,config,h=build(args.root,IDS_TEST)
    params=np.load(args.out/'model.npz')
    pred=predict(x,params)
    lookup=x[:,10,None]+x[:,1,None]**2*np.load(args.out/'lookup.npy')
    target=x[:,10,None]+TARGET_OFFSETS
    print('Held-out FLIP',evaluate(pred,y,x),'lookup',evaluate(lookup,y,x))
    rows=[]
    for j,sid in enumerate(ids):
        for k,t in enumerate(target[j]):
            best=choose(y,target)[j,k]
            for name,value in [('model',pred),('lookup',lookup)]:
                d=choose(value,target)[j,k]
                miss=abs(y[j,d]-t)
                rows.append((sid,t,name,d,best,miss,miss-abs(y[j,best]-t),int(t<y[j].min() or t>y[j].max())))
    pd.DataFrame(rows,columns=['id','target','method','delay','oracle','miss','regret','outside']).to_csv(args.out/'decisions.csv',index=False)
    with (args.out/'predictions.csv').open('w') as f:
        f.write('id,delay,actual,forecast,lookup\n')
        for i,sid in enumerate(ids):
            for d in range(17):f.write(f'{sid},{d},{y[i,d]:.17g},{pred[i,d]:.17g},{lookup[i,d]:.17g}\n')
    with (args.out/'native-input.f64').open('wb') as f:
        for sid,c,hs in zip(ids,config,h):
            np.r_[sid,c,hs.flatten()].astype('<f8').tofile(f)
if __name__=='__main__':
    cli=argparse.ArgumentParser();cli.add_argument('mode',choices=['train','test']);cli.add_argument('root',type=Path);cli.add_argument('out',type=Path);a=cli.parse_args()
    (train if a.mode=='train' else test)(a)
