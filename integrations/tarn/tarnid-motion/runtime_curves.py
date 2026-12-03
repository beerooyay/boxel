"""Write the verified local pose samples in Unreal axes for the shoreline controller."""
import struct
import numpy as np
from scipy.spatial.transform import Rotation,Slerp
from gltf import Glb
import rig
from locomotion import GAITS

def swim_waterline(model, floor, duration):
    # A floor-relative immersion alone can submerge the whole neck of a
    # long-legged animal. Fit the surface against the moving upper rib cage.
    spine, chest, neck = [rig.indices[n] for n in ('Spine', 'Chest', 'Neck')]
    points = model.rest
    trunk = (points[:, 2] > rig.rest[spine, 2]) & (points[:, 2] < rig.rest[chest, 2] + .03)
    trunk &= (np.abs(points[:, 0]) < .13)
    trunk &= (model.weights * np.isin(model.joints, [spine, chest, neck])).sum(1) > .5
    vertices = np.flatnonzero(trunk)[::4]
    coords = np.c_[points[vertices], np.ones(len(vertices))]
    dorsal_surface = []
    for t in np.linspace(0, duration, 30, endpoint=False):
        _, skin = model.pose(t)
        heights = np.einsum('nkj,nj,nk->n', skin[model.joints[vertices], 1, :], coords, model.weights[vertices])
        dorsal_surface.append(np.percentile(heights, 95))
    return float(min(-.13 * floor, np.mean(dorsal_surface) - .015))


def write_curves(path, info):
    model=Glb(path);rig.bind(model)
    def label(s):
        return s.encode('ascii').ljust(32,b'\0')
    with path.with_suffix('.bin').open('wb') as out:
        out.write(struct.pack('<4sIII',b'TRN1',2,len(rig.rest),len(GAITS)))
        for name in rig.joint_names:out.write(label(name))
        for anim in model.doc['animations']:
            name=anim['name'];meta=info['clips'][name];duration=meta['duration']
            if name == 'Swim':
                model.anim = anim
                info['swim_waterline_cm'] = 100 * swim_waterline(model, info['floor'], duration)
            n=round(duration*60)+1;times=np.linspace(0,duration,n)
            q=np.zeros((n,len(rig.rest),4));q[:,:,3]=1.
            t=np.tile(rig.local,(n,1,1))
            for c in anim['channels']:
                sampler=anim['samplers'][c['sampler']];clock=model.read(sampler['input']).ravel()
                val=model.read(sampler['output']);i=c['target']['node']-1
                if c['target']['path']=='translation':
                    t[:,i]=np.array([np.interp(times,clock,v) for v in val.T]).T
                elif c['target']['path']=='rotation':
                    q[:,i]=Slerp(clock,Rotation.from_quat(val))(np.clip(times,clock[0],clock[-1])).as_quat() if len(clock)>1 else val[0]
            # Translation deltas preserve the native reference offsets, including
            # non-zero roots and tracks stripped as constant by the GLB optimizer.
            data=np.concatenate([(t-rig.local)[...,[0,2,1]]*100,q[...,[0,2,1,3]]*[-1,-1,-1,1]],axis=2)
            assert np.isfinite(data).all()
            out.write(label(name));out.write(struct.pack('<I10f', n, duration, meta['stride_cm'], *meta['duties'], *meta['offsets']))
            out.write(data.astype('<f4').tobytes())
