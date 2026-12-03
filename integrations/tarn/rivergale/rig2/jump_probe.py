"""Jump review: 16 frames side view + fore-leg close-ups tracking the body."""
import sys; sys.path.insert(0,str(__import__('pathlib').Path(__file__).resolve().parent))
from gaits_anim import *
out=sys.argv[sys.argv.index('--')+1]
rig,me=open_rig(WORK+'/rivergale_v2.blend'); clay((640,420))
N=16
for k in range(N):
    t=JUMP.period*k/(N-1); X,Z=jump_pose(rig,t)
    cam((3.2,-.8,1.0),(0,-.8,1.0),ortho=3.6); shot(f'{out}/js_{k:02d}.png')
    cam((1.6,-.1-X,.5+Z),(0,-.1-X,.5+Z),ortho=1.6); shot(f'{out}/jc_{k:02d}.png')
