"""One continuous take through the transition graph: Idle -> Walk_Start -> Walk -> Walk_To_Trot -> Trot x2
-> Trot_To_Walk -> Walk_Stop -> Idle. Side view (a_) + leg close-up (b_), clay."""
import sys,os; sys.path.insert(0,str(__import__('pathlib').Path(__file__).resolve().parent))
from gaits_anim import *
out=sys.argv[sys.argv.index('--')+1]; os.makedirs(out,exist_ok=True)
rig,me=open_rig(WORK+'/rivergale_v2.blend'); clay((960,720))
T_WT=morph_length(WALK,TROT); T_TW=morph_length(TROT,WALK)
seq=[(lambda t:idle_pose(rig,t),1.8,'Idle'),(lambda t:pose(rig,WALK,t,scale=minjerk(t/WALK.period)),WALK.period,'Walk_Start'),
     (lambda t:pose(rig,WALK,t),WALK.period,'Walk'),(lambda t:morph_pose(rig,WALK,TROT,t,T_WT),T_WT,'Walk_To_Trot'),
     (lambda t:pose(rig,TROT,t%TROT.period),2*TROT.period,'Trot'),(lambda t:morph_pose(rig,TROT,WALK,t,T_TW),T_TW,'Trot_To_Walk'),
     (lambda t:pose(rig,WALK,t,scale=1-minjerk(t/WALK.period)),WALK.period,'Walk_Stop'),(lambda t:idle_pose(rig,t),2.0,'Idle')]
f=0; labels=[]
for fn,dur,name in seq:
    n=round(dur*30)
    for i in range(n):
        fn(i/30.); labels.append(name)
        cam((3.0,-.05,.8),(0,-.05,.75),ortho=2.3); shot(f'{out}/a_{f:04d}.png')
        cam((1.75,-1.30,.98),(.03,-.08,.50),lens=34); shot(f'{out}/b_{f:04d}.png'); f+=1
open(f'{out}/labels.txt','w').write('\n'.join(labels))
