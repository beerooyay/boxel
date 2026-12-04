"""Running leap review: 16 frames side view, world-fixed camera, in place at gallop speed."""
import sys; sys.path.insert(0,str(__import__('pathlib').Path(__file__).resolve().parent))
from gaits_anim import *
out=sys.argv[sys.argv.index('--')+1]
rig,me=open_rig(WORK+'/rivergale_v2.blend'); clay((600,420))
T=leap_length(); N=24
for k in range(N):
    leap_pose(rig,T*k/(N-1)); cam((3.2,-.15,.95),(0,-.15,.85),ortho=3.0); shot(f'{out}/l_{k:02d}.png')
