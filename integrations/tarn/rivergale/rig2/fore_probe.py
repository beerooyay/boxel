"""Front-leg review: 12 frames of a clip from the side and the front."""
import sys; sys.path.insert(0,str(__import__('pathlib').Path(__file__).resolve().parent))
from gaits_anim import *
which=sys.argv[sys.argv.index('--')+1]; out=sys.argv[sys.argv.index('--')+2]
rig,me=open_rig(WORK+'/rivergale_v2.blend'); clay((520,520))
g={'walk':WALK,'trot':TROT,'gallop':GALLOP}[which]
for k in range(12):
    pose(rig,g,g.period*k/12)
    cam((1.9,-.33,.45),(0,-.33,.45),ortho=1.05); shot(f'{out}/fs_{k:02d}.png')
    cam((0,-2.2,.45),(0,-.33,.45),ortho=1.05); shot(f'{out}/ff_{k:02d}.png')
