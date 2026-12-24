"""Independent dense NumPy finite-volume reference in double precision."""
import argparse
from pathlib import Path
import numpy as np
import pandas as pd

def primitive(q):
    rho=q[...,0]+q[...,1]
    vol=q[...,0]+q[...,3]/.001225
    v=q[...,4:7]/rho[...,None]
    p=(vol-1)*(q[...,0]+.053*q[...,1])/vol
    return rho,v,p
def step(q,source,force,buoyancy,water,active):
    rho,v,p=primitive(q)
    change=np.zeros_like(q)
    # Independent conservative face form; periodic boundary.
    for d,axis in enumerate([2,1,0]):
        physical=q*v[...,d,None]
        physical[...,4+d]+=p
        # One unique outgoing face flux, then opposite face difference.
        face=.5*(physical+np.roll(physical,-1,axis=axis))- .625*(np.roll(q,-1,axis=axis)-q)
        change+=face-np.roll(face,1,axis=axis)
    q=q-.12*change
    if water:
        q[...,6]-=.00020*q[...,0]
        if active:q[source][6]+=force*(q[source][0]+q[source][1])
    else:
        q[...,6]+=buoyancy*(q[...,3]-q[...,1])
        if active:
            q[source][2]+=.012*q[source][1]
            q[source][3]+=.0015*q[source][1]
            q[source][6]+=.002*(q[source][0]+q[source][1])
    assert np.isfinite(q).all() and (q[...,0:4]>=0).all()
    return q

def replay(folder):
    for r in pd.read_csv(folder/'cases.csv',float_precision='round_trip').itertuples():
        initial=np.fromfile(folder/('water.f32' if r.water else 'smoke.f32'),'<f4').reshape(40,40,40,8).astype('d')
        source=(r.z,r.y,r.x)
        probe=(source,(r.z,r.y,r.x+1),(r.z+1,r.y,r.x))
        result=[]
        for delay in range(17):
            q=initial.copy()
            for t in range(1,17):q=step(q,source,r.force,r.buoyancy,bool(r.water),t<=delay)
            p=[q[i] for i in probe]
            y=np.array([c[6]/(c[0]+c[1]) if r.water else c[2]/.001225 for c in p]).mean()
            result.append(y)
        actual=np.array(result)
        native=np.array([getattr(r,f'v{i}') for i in range(17)])
        exact=np.max(abs(actual-native))
        choose=lambda v:16-np.argmin(abs(v[::-1]-r.target))
        assert exact<2e-6 and choose(actual)==choose(native)
        print('water' if r.water else 'smoke','max absolute score discrepancy',exact,'native and independent best',choose(native))
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('folder',type=Path);replay(p.parse_args().folder)
