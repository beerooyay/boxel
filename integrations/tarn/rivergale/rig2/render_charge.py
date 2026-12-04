"""Charged jump take: Idle -> Jump_Start -> Jump_Hold x1.5 -> Jump_Launch_Far -> Idle, camera rides the root."""
import sys,os; sys.path.insert(0,str(__import__('pathlib').Path(__file__).resolve().parent))
from gaits_anim import *
out=sys.argv[sys.argv.index('--')+1]; os.makedirs(out,exist_ok=True)
rig,me=open_rig(WORK+'/rivergale_v2.blend'); clay((960,720))
TL=JUMP_FAR.period*(1-JUMP_FAR.CROUCH)
seq=[(lambda t:(idle_pose(rig,t),(0,0))[1],.6),(lambda t:(jump_start(rig,t),(0,0))[1],CROUCH_S),(lambda t:(jump_hold(rig,t%HOLD_PERIOD),(0,0))[1],1.5*HOLD_PERIOD),
     (lambda t:jump_launch(rig,t,JUMP_FAR),TL),(lambda t:(idle_pose(rig,t),(0,0))[1],1.0)]
f=0; base=0.
for fn,dur,*_ in seq:
    n=round(dur*30); X=0
    for i in range(n+ (1 if dur==TL else 0)):
        rig.location.y=-base; r=fn(i/30.); X=r[0]; Y=-(base+X)
        cam((3.4,-.75,.95),(0,-.75,.9),ortho=3.6); shot(f'{out}/a_{f:04d}.png')
        cam((1.9,-1.35+Y,1.0),(.03,-.10+Y,.55),lens=30); shot(f'{out}/b_{f:04d}.png'); f+=1
    if dur==TL: base+=X
