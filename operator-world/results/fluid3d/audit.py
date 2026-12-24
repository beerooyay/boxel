"""Recompute decisions, timing summaries and source-group counts from retained traces."""
from pathlib import Path
import numpy as np
import pandas as pd
ROOT=Path(__file__).resolve().parent
def picks(values,target):
    q=np.asarray(values,dtype=np.float32)
    t=np.asarray(target,dtype=np.float32)
    return 16-np.argmin(np.abs(q[:,::-1]-t[:,None]),axis=1)
def native(root,method,expected):
    d=pd.read_csv(root/'decisions.csv',float_precision='round_trip')
    t=pd.read_csv(root/'timings.csv')
    assert len(d)==expected
    idcols=['id','water','size']+(['probe_count'] if 'probe_count' in d else [])
    v=d[[f'v{x}' for x in range(17)]].to_numpy()
    winner='exact' if 'exact' in d else 'winner' if 'winner' in d else 'choice'
    assert np.array_equal(picks(v,d.target),d[winner])
    check=d.set_index(idcols)
    assert not check.index.has_duplicates
    tab=check.loc[pd.MultiIndex.from_frame(t[idcols])]
    if 'raw' in d:
        assert np.array_equal(picks(d[[f'p{x}' for x in range(17)]],d.target),d.raw)
        assert (t.loc[t.method!=2,'choice'].to_numpy()==tab.loc[t.method.to_numpy()!=2,winner].to_numpy()).all()
        for m,g in d.groupby('water'):
            print('raw learned',m,int(g.learned.sum()),'/',len(g),'feasible',int(g.feasible.sum()),'score mae',np.abs(g[[f'v{i}' for i in range(17)]].to_numpy()-g[[f'p{i}' for i in range(17)]].to_numpy()).mean(),'extra miss',g.learned_error.mean())
    else:assert np.array_equal(tab[winner],t.choice)
    assert t.ms.gt(0).all()
    print(root.relative_to(ROOT),'exact reference',len(d))
    for key,m in t.groupby(['water']+(['probe_count'] if 'probe_count' in d else [])+[method]):
        print(key,len(m),'median,p95,max',*[round(v,6) for v in m.ms.quantile([.5,.95,1])],'under1',int((m.ms<1).sum()))
    if 'probe_count' in d:print('feasible',d.groupby(['water','probe_count']).feasible.agg(['sum','size']).to_string().rstrip())
def external(root,method):
    d=pd.read_csv(root/'decisions.csv')
    print(root.relative_to(ROOT))
    for k,m in d.groupby('method'):
        delta=abs(m[method]-m.oracle)
        print(k,len(m),'exact',int((delta==0).sum()),'within1',int((delta<=1).sum()),'regret',m.regret.mean(),'outside',m.outside.sum())
    if (root/'timings.csv').exists():
        t=pd.read_csv(root/'timings.csv')
        g=t.groupby('method') if 'method' in t else [('model' if root.name=='results' else 'ensemble',t)]
        for k,v in g:print(k,len(v),'median,p95,max',*[round(x,6) for x in v.ms.quantile([.5,.95,1])],'under1',int((v.ms<1).sum()))
if __name__=='__main__':
    native(ROOT/'test','method',2048)
    native(ROOT/'wide/test','method',2304)
    native(ROOT/'tight/test','method',1536)
    native(ROOT/'parallel/test','threads',1024)
    external(ROOT/'mantaflow/results','delay')
    external(ROOT/'mantaflow/transfer','delay')
    external(ROOT/'gas/results','choice')
    t=pd.read_csv(ROOT/'mantaflow/transfer/original-timings.csv')
    print('first FLIP model on fresh transfer seeds',len(t),*[round(x,6) for x in t.ms.quantile([.5,.95,1])],'under1',int((t.ms<1).sum()))
    d=pd.read_csv(ROOT/'test/resident/resident.csv')
    for key,m in d.groupby(['water','size']):
        print('resident',key,int(m.bytes.iloc[0]),len(m),*m.ms.quantile([.5,.95,1]),'under1',int((m.ms<1).sum()))
    a=pd.read_csv(ROOT/'development/acoustic.csv')
    for key,t in a.groupby('water'):
        phase=np.unwrap(np.angle(t.density_cos+1j*t.density_sin))
        c=np.polyfit(t.tick,phase,1)[0]/(2*np.pi/32*.12)
        attenuation=abs((t.density_cos.iloc[-1]+1j*t.density_sin.iloc[-1])/(t.density_cos.iloc[0]+1j*t.density_sin.iloc[0]))
        print('acoustic',key,c,attenuation)
