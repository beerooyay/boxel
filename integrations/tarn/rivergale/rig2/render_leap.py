"""Gallop -> Gallop_Leap -> Gallop, one take; side view + a 3/4 camera close on the body."""
import sys,os; sys.path.insert(0,str(__import__('pathlib').Path(__file__).resolve().parent))
from gaits_anim import *
out=sys.argv[sys.argv.index('--')+1]; os.makedirs(out,exist_ok=True)
rig,me=open_rig(WORK+'/rivergale_v2.blend'); clay((960,720))
P=GALLOP.period; T=leap_length(); f=0
seq=[(lambda t:pose(rig,GALLOP,t%P),2*P),(lambda t:leap_pose(rig,t),T),(lambda t:pose(rig,GALLOP,t%P),2*P)]
for fn,dur in seq:
    for i in range(round(dur*30)):
        fn(i/30.)
        cam((3.2,-.15,1.0),(0,-.15,.9),ortho=2.8); shot(f'{out}/a_{f:04d}.png')
        cam((2.0,-1.6,1.15),(0,-.1,.75),lens=32); shot(f'{out}/b_{f:04d}.png'); f+=1
