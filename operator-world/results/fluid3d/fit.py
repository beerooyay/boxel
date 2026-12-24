"""Fit separate small response regressions on the native fluid training scenes."""
import argparse
from pathlib import Path
import numpy as np
import pandas as pd

def design(x):
    columns=[np.ones(len(x))]
    columns.extend(x.T)
    columns.extend(x[:,i]*x[:,j] for i in range(x.shape[1]) for j in range(i,x.shape[1]))
    return np.column_stack(columns)

def fit(table,out):
    out.mkdir(parents=True,exist_ok=True)
    for water,t in table.groupby('water'):
        name='water' if water else 'smoke'
        features=t[[f'f{i}' for i in range(18)]].to_numpy()
        values=t[[f'v{i}' for i in range(17)]].to_numpy()
        train=t.id.to_numpy()<2512
        x,y=features[train],values[train]
        mean=x.mean(0)
        std=x.std(0)
        inv=np.divide(1,std,out=np.zeros_like(std),where=std>1e-12)
        a=design((x-mean)*inv)
        b=design((features[~train]-mean)*inv)
        # Standardized polynomial ridge. Choose on development only.
        best=None
        for penalty in [.001,.01,.1,1,10]:
            g=np.einsum('ni,nj->ij',a,a)+np.eye(a.shape[1])*penalty
            w=np.linalg.solve(g,np.einsum('ni,nj->ij',a,y))
            error=np.mean(abs(np.einsum('ni,ij->nj',b,w)-values[~train]))
            print(name,penalty,error)
            if best is None or error<best[0]:best=(error,penalty,w)
        with (out/(name+'.f64')).open('wb') as f:
            for v in [mean,inv,best[2]]:v.astype('<f8').tofile(f)
        print(name,'selected',best[:2])
if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('table',type=Path);p.add_argument('out',type=Path)
    a=p.parse_args()
    fit(pd.read_csv(a.table,float_precision='round_trip'),a.out)
