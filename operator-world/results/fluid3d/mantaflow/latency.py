"""Time the frozen first liquid model with resident observations, including feature extraction."""
import argparse
from pathlib import Path
import json,time
import numpy as np,pandas as pd
import model
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('root',type=Path);p.add_argument('predictions',type=Path);p.add_argument('output',type=Path);a=p.parse_args()
    params=dict(np.load(Path(__file__).parent/'results/model.npz'))
    truth=pd.read_csv(a.predictions,float_precision='round_trip')
    rows=[]
    for sid,t in truth.groupby('id'):
        folder=a.root/f'{sid}-16'
        cfg=json.loads((folder/'config.json').read_text())
        with np.load(folder/'state.npz') as state: h=state['height'][:3].copy()
        ref=t.sort_values('delay')['original' if 'original' in t else 'forecast'].to_numpy()
        for rep in range(-2,20):
            start=time.perf_counter_ns()
            x=model.inputs(h,cfg)[None,:]
            # Equivalent kernel without triggering the Apple Accelerate
            # spurious floating-point exception flags observed in batch BLAS.
            z=(x[:,params['columns']]-params['mean'])/params['std']
            q=params['anchors']
            dot=np.einsum('ni,mi->nm',z,q)/z.shape[1]
            if int(params['kind'])==0:k=1+dot
            elif int(params['kind'])==1:k=1+dot+np.exp(-((z[:,None]-q[None])**2).mean(2)/float(params['width']))
            else:k=(1+dot)**2
            pred=x[:,10,None]+np.einsum('ni,ij->nj',k,params['alpha'])*x[:,1,None]**int(params['power'])
            best=model.choose(pred,x[:,10,None]+model.TARGET_OFFSETS)
            elapsed=(time.perf_counter_ns()-start)/1e6
            assert np.allclose(pred[0],ref,rtol=0,atol=1e-10)
            if rep>=0:rows.append((sid,rep,elapsed,*best[0]))
    t=pd.DataFrame(rows,columns=['id','trial','ms','pick0','pick1','pick2','pick3'])
    t.to_csv(a.output,index=False)
    print(len(t),t.ms.quantile([.5,.95,1]).tolist(),'under1',int((t.ms<1).sum()))
