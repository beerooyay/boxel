"""Bake four underside heightfields from skinned contact poses.

Usage: python3 bake_soles.py [--model path.glb] [--output path.bin] [--clip name]
The binary schema uses little-endian numbers: RGPW, u32 version, u32 width,
f32 cm per sample, f32 height range, 4 x f32 XYZ joint-local centers (cm),
cycle seconds, stride cm, one stance fraction (v2) or four (v3), four phase offsets (all f32),
then four width-square grayscale layers. Layers increase along model +X (animal
left) in columns and +Z (forward) in rows. A pixel stores inverse clearance
from its sole's lowest point, with zero representing air or above-range skin.
"""
import argparse
import json
import struct
from pathlib import Path

import numpy as np
from gltf import Glb

BUILD = Path(__file__).resolve().parents[1] / "Build"
PAWS = ('ForePaw_L', 'ForePaw_R', 'HindPaw_L', 'HindPaw_R')
N = 96
PITCH = .40
HEIGHT_CM = 2.50
AA = 4

def raster(vertices, triangles, center, width, pitch):
    """Vertical ray/triangle intersections, keeping the first hit from below."""
    depth=np.full((width,width),np.inf)
    xy=(vertices[:,[0,2]]-center)/pitch+(width-1)/2
    height=vertices[:,1]
    for tri in triangles:
        points=xy[tri]
        lo=np.maximum(np.ceil(points.min(0)).astype(int),0)
        hi=np.minimum(np.floor(points.max(0)).astype(int),width-1)
        if np.any(hi<lo): continue
        a,b,c=points
        ab=b-a;ac=c-a
        det=ab[0]*ac[1]-ab[1]*ac[0]
        if abs(det)<1e-10: continue
        x0,y0=lo; x1,y1=hi+1
        yy,xx=np.ogrid[y0:y1,x0:x1]
        u=((xx-a[0])*ac[1]-(yy-a[1])*ac[0])/det
        v=(ab[0]*(yy-a[1])-ab[1]*(xx-a[0]))/det
        inside=(u>=-1e-8)&(v>=-1e-8)&(u+v<=1.+1e-8)
        h=height[tri]
        d=h[0]+u*(h[1]-h[0])+v*(h[2]-h[0])
        patch=depth[y0:y1,x0:x1]
        np.minimum(patch,d,where=inside,out=patch)
    return depth

def bake(model,name,time):
    world, skin=model.pose(time)
    bone=next(i for i,n in enumerate(model.nodes) if n.get('name')==name)
    foot_joints=[slot for slot,node in enumerate(model.skin['joints'])
                 if model.nodes[node].get('name') in (name,name+'Pad')]
    # Isolate this foot by its actual skin weights, then intersect its triangles.
    member=(np.where(np.isin(model.joints,foot_joints),model.weights,0.)).sum(axis=1)>.20
    tris=model.triangles[member[model.triangles].any(axis=1)]
    originals, remap=np.unique(tris.ravel(),return_inverse=True)
    p=model.rest[originals]; local_tris=remap.reshape(-1,3)
    homogeneous=np.c_[p,np.ones(len(p))]
    transformed=np.einsum('nkij,nj,nk->ni',skin[model.joints[originals],:3],
                          homogeneous,model.weights[originals])*100.
    ground=transformed[:,1].min()
    in_range=transformed[:,1] < ground+HEIGHT_CM
    triangles=local_tris[in_range[local_tris].any(axis=1)]
    bottom=transformed[in_range]
    bounds=np.array([bottom[:,[0,2]].min(0),bottom[:,[0,2]].max(0)])
    center=bounds.mean(0)
    # Pressure-weighted center on the actual footprint. Re-raster in joint coordinates
    # around this contact center so impacts/ripples use the middle of the loaded sole.
    raw=raster(transformed,triangles,center,N*AA,PITCH/AA)
    inside=np.clip(1-(raw-ground)/HEIGHT_CM,0,1)
    yy,xx=np.indices(inside.shape)
    center+=(np.array([(inside*xx).sum(),(inside*yy).sum()])/inside.sum()-(N*AA-1)/2)*PITCH/AA
    raw=raster(transformed,triangles,center,N*AA,PITCH/AA)
    pressure=np.clip(1-(raw-ground)/HEIGHT_CM,0,1)
    gray=np.rint(255*pressure.reshape(N,AA,N,AA).mean((1,3))).astype('u1')
    assert not gray[[0,-1]].any() and not gray[:,[0,-1]].any() and gray.max()>240
    pivot=np.array([center[0],ground,center[1],100.])
    offset=(np.linalg.inv(world[bone])@pivot)[:3]
    print(f'{name} loaded at {time:.4f} s, {len(triangles)} triangles, '
          f'{np.count_nonzero(gray)} covered cells, local offset cm {offset.round(3)}, '
          f'contact width/length cm {np.ptp(bounds,axis=0).round(2)}')
    return offset,gray

def bake_gait_soles(asset, output, clip="ForearmLedWalk"):
    model = Glb(asset, clip)
    gait = model.anim["extras"]
    period = gait["cycle_s"]
    version = 3 if "stance_by_paw" in gait else 2
    stance = ([gait["stance_by_paw"][name] for name in PAWS] if version == 3
              else [gait["stance_fraction"]] * len(PAWS))
    phases = [gait["paw_phases"][name] for name in PAWS]
    offsets, masks = zip(*(bake(model, name, (period * (1. - phase) + .5 * duty * period) % period)
                           for name, phase, duty in zip(PAWS, phases, stance)))
    with output.open("wb") as stream:
        stream.write(struct.pack("<4sIIff", b"RGPW", version, N, PITCH, HEIGHT_CM))
        stream.write(np.array(offsets, dtype="<f4").tobytes())
        header_stance = stance if version == 3 else stance[:1]
        stream.write(struct.pack(f"<{6 + len(header_stance)}f",
                                 period, 100 * gait["stride_m"], *header_stance, *phases))
        stream.write(np.stack(masks).tobytes())


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path, default=BUILD / "Rivergale.glb")
    parser.add_argument("--output", type=Path, default=BUILD / "RivergaleWalkSoles.bin")
    parser.add_argument("--clip", default="ForearmLedWalk")
    args = parser.parse_args()
    bake_gait_soles(args.model, args.output, args.clip)


if __name__ == "__main__":
    main()
