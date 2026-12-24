"""Independent liquid solver runs. Promote only the small extracted observations."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import csv
import hashlib
import os
import shutil
import subprocess

BAKE=Path(__file__).with_name('bake.py')
def run(root,job):
    sid,d=job
    dest=root/f'{sid}-{d:02d}'
    if not dest.is_dir():
        stage=root/'staging'/dest.name
        if stage.exists(): shutil.rmtree(stage)
        with (root/(dest.name+'.log')).open('w') as f:
            subprocess.run(['/Applications/Blender.app/Contents/MacOS/Blender','-b','-t','1','--python-exit-code','1','--python',str(BAKE),'--',str(stage),str(sid),str(d)],stdout=f,stderr=subprocess.STDOUT,check=True,env=dict(os.environ,OMP_NUM_THREADS='1'))
        assert (stage/'state.npz').exists()
        shutil.rmtree(stage/'cache')
        (stage/'liquid.blend').unlink()
        stage.rename(dest)
    return sid,d,hashlib.sha256((dest/'state.npz').read_bytes()).hexdigest(),hashlib.sha256((dest/'config.json').read_bytes()).hexdigest()
def main(a):
    root=a.root
    (root/'staging').mkdir(exist_ok=True,parents=True)
    ids=[*range(5000,5024),*range(5050,5058),*range(5100,5124)] if a.first is None else list(range(a.first,a.first+a.count))
    jobs=[(sid,d) for sid in ids for d in range(17)]
    # First all 17 per interleaved training/development/test scene, so progress is auditable.
    with ThreadPoolExecutor(max_workers=a.workers) as e:
        result=e.map(lambda job:run(root,job),jobs)
        with (root/'manifest.csv').open('w',newline='') as f:
            w=csv.writer(f,lineterminator='\n');w.writerow(['sid','delay','state_sha256','config_sha256'])
            for i,row in enumerate(result,1):
                w.writerow(row);f.flush()
                if i%17==0:print(i,'/',len(jobs),flush=True)
if __name__=='__main__':
 p=argparse.ArgumentParser()
 p.add_argument('root',type=Path);p.add_argument('--workers',type=int,default=6);p.add_argument('--first',type=int);p.add_argument('--count',type=int,default=24)
 main(p.parse_args())
