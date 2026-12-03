"""Build game meshes and phase-compatible motions from the four authored sculpts."""
import argparse,json,sys,subprocess,shutil,tempfile
from pathlib import Path
import numpy as np
D=Path(__file__).resolve().parent
MOTION=D.parent/'rivergale/motion'
sys.path[:0]=[str(MOTION),str(D.parent/'bracken-motion')]
import rig
from gltf import Glb,clip
from author_bracken import read_sculpt
from anatomy import fit
from surface_weights import smooth_surface
from runtime_curves import write_curves
from plantar import write_pad_probes
from locomotion import GAITS,Body,contact_timing

def axial_skin(m):
    ids=[rig.indices[n] for n in ('Pelvis','Spine','Chest','Neck','UpperNeck','Head') if n in rig.indices]
    stations=rig.rest[ids]; segments=np.diff(stations,axis=0)
    joints=m.joints.copy();packed=np.rint(m.weights*255).astype('u1')
    for start in range(0,len(joints),8192):
        sl=slice(start,start+8192);points=m.rest[sl];weights=np.zeros((len(points),len(rig.rest)))
        np.add.at(weights,(np.arange(len(points))[:,None],joints[sl]),packed[sl]/255.)
        pool=weights[:,ids].sum(1); head=weights[:,ids[-1]].copy()
        offset=points[:,None,1:]-stations[None,:-1,1:]
        vec=segments[:,1:]; frac=np.clip((offset*vec).sum(2)/(vec*vec).sum(1),0,1)
        near=np.linalg.norm(offset-frac[:,:,None]*vec,axis=2).argmin(1)
        along=near+frac[np.arange(len(points)),near]
        fields=np.exp(-.5*((along[:,None]-np.arange(len(ids)))/.66)**2)
        fields/=fields.sum(1,keepdims=True)
        blend=.68*(1-rig.smooth(.35,.9,head))
        weights[:,ids]=(1-blend[:,None])*weights[:,ids]+blend[:,None]*pool[:,None]*fields
        order=np.argsort(-weights,axis=1)[:,:5];values=np.take_along_axis(weights,order,axis=1)
        values=values[:,:4]-values[:,4:]; order=order[:,:4]
        q=np.rint(255*values/values.sum(1,keepdims=True)).astype('i2');q[:,0]+=255-q.sum(1)
        joints[sl]=order;packed[sl]=q
    attrs=m.doc['meshes'][0]['primitives'][0]['attributes']
    attrs.update(JOINTS_0=m.attr(joints,'VEC4',5121,target=34962),WEIGHTS_0=m.attr(packed,'VEC4',5121,True,34962))

MOTION_CREDIT = (
    "Foreleg animation adapted by the Tarn project from Lei Han et al., "
    "Lifelike Agility and Play in Quadrupedal Robots using Reinforcement Learning "
    "and Generative Pre-trained Models (2024), https://doi.org/10.6084/m9.figshare.24968946, "
    "CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)."
)


def author_actions(m, body, report):
    existing = m.doc['asset'].get('copyright', '')
    if MOTION_CREDIT not in existing:
        m.doc['asset']['copyright'] = (existing + ' ' + MOTION_CREDIT).strip()
    report['copyright'] = m.doc['asset']['copyright']
    m.doc['animations'] = []
    for name,(base,duty,stride) in GAITS.items():
        duration=round(base*body.tempo*60)/60;times=np.linspace(0,duration,round(duration*60)+1)
        poses=[body.pose(name,t*base*body.tempo/duration) for t in times]
        if name!='Leap':
            np.testing.assert_allclose(poses[0].positions,poses[-1].positions,atol=1e-5)
        clip(m,name,times.astype('f4'),poses,rig.local)
        offsets, duties = contact_timing(name, body.species)
        report['clips'][name]={'offsets': offsets, 'duties': duties, 'duration':duration,'stride_cm':round(100*stride*body.stride_scale*body.height,3)}


def refresh_actions(n, out):
    """Rebake poses on the installed game mesh, preserving its exact surface and bind."""
    path = out / (n + '.glb')
    report = json.loads(path.with_suffix('.json').read_text())
    bake_game_actions(Glb(path), n, path, report)
    print(n, 'updated poses', flush=True)


def bake_game_actions(m, n, path, report):
    """Solve from the final game LOD, including the painted plantar contact surface."""
    rig.bind(m)
    # The marked tail of the buffer contains only the tracks from our last refresh.
    extras = m.doc['asset'].setdefault('extras', {})
    marker = extras.get('tarnMotionStart')
    first = (list(map(int, marker.split(','))) if isinstance(marker, str) else marker)
    if first is None:
        first = [len(m.buf), len(m.doc['accessors']), len(m.doc['bufferViews'])]
    extras['tarnMotionStart'] = ','.join(map(str, first))
    m.buf = m.buf[:first[0]]
    del m.doc['accessors'][first[1]:]
    del m.doc['bufferViews'][first[2]:]
    author_actions(m, Body(m, n), report)
    with tempfile.TemporaryDirectory(dir=path.parent) as tmp:
        stage = Path(tmp) / path.name
        m.save(stage)
        write_curves(stage, report)
        write_pad_probes(m, stage.with_suffix(".pads"))
        stage.with_suffix('.json').write_text(json.dumps(report, indent=2))
        for suffix in ('.glb', '.bin', '.json', '.pads'):
            stage.with_suffix(suffix).replace(path.with_suffix(suffix))


def build(n,out,pack):
    out.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        stage=Path(tmp)/'fit.glb'
        if n in ('Ajax','Pandan'):
            source=Path.home()/f'Library/Mobile Documents/com~apple~CloudDocs/Desktop/{n.lower()}.glb'
            m=read_sculpt(source);a=m.doc['meshes'][0]['primitives'][0]['attributes']
            fit(m,n,m.read(a['POSITION']));m.doc['animations']=[];m.save(stage)
        else:
            source=(MOTION.parent/'Build/Rivergale.glb' if n=='Rivergale' else D.parent/'bracken-motion/Bracken.glb')
            shutil.copyfile(source,stage)
        m=Glb(stage);rig.bind(m);axial_skin(m);m.doc['animations']=[]
        report={'source':str(source),'input_triangles':len(m.triangles),'input_vertices':len(m.rest),
                'floor':float(m.rest[:, 1].min()),'bones':len(rig.rest),'clips':{}}
        original_credit = m.doc['asset'].get('copyright', '')
        raw=Path(tmp)/'bound.glb';m.save(raw)
        packed_path = Path(tmp) / (n+'.glb')
        subprocess.run([pack,'-i',str(raw),'-o',str(packed_path),'-si','0.095','-sp','-se','0.005','-noq','-kn','-km','-ke'],check=True)
        smooth_surface(packed_path, n)
        packed = Glb(packed_path)
        # Buffer offsets from an input mesh do not apply to a freshly packed LOD.
        packed.doc['asset'].get('extras', {}).pop('tarnMotionStart', None)
        packed.doc['asset']['copyright'] = original_credit
        report['game_triangles'] = len(packed.triangles)
        bake_game_actions(packed, n, out / packed_path.name, report)
        print(n,report['input_triangles'],report['game_triangles'],flush=True)
if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--gltfpack',default='gltfpack')
    parser.add_argument('--motion-only', action='store_true')
    parser.add_argument('species',nargs='*',default=['Ajax','Pandan','Bracken','Rivergale'])
    args=parser.parse_args()
    for n in args.species:
        if args.motion_only: refresh_actions(n, D/'Build')
        else: build(n, D/'Build', args.gltfpack)
