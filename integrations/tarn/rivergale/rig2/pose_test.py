import sys; sys.path.insert(0,str(__import__('pathlib').Path(__file__).resolve().parent))
from posekit import *
tag=sys.argv[sys.argv.index('--')+1] if '--' in sys.argv else 'heat'
rig,me=open_rig(WORK+f'/rivergale_{tag}.blend')
clay((800,800))
def body(d):
    move(rig,'root',d)
    for limb in ('fore','hind'):
        for s in 'lr': pass
def pose_fore(name):
    reset(rig)
    for limb in ('fore','hind'):
        for s in 'lr': planted(rig,limb,s,0.)
    if name=='reach':   planted(rig,'fore','l',-.17,heel=-8); rot(rig,'scapula_l',(-14,0,0))
    if name=='loaded':  planted(rig,'fore','l',.02); rot(rig,'scapula_l',(0,0,0))
    if name=='pushoff': planted(rig,'fore','l',.20,heel=25,toe_roll=30); rot(rig,'scapula_l',(12,0,0))
    if name=='swing':
        W0,M0,T0=rest_points(rig,'fore','l')
        set_paw(rig,'fore','l',W0+Vec((0,.08,.16)),125,40); rot(rig,'scapula_l',(6,0,0))
def pose_hind(name):
    reset(rig)
    for limb in ('fore','hind'):
        for s in 'lr': planted(rig,limb,s,0.)
    if name=='reach':   planted(rig,'hind','l',-.20,heel=-6)
    if name=='loaded':  planted(rig,'hind','l',.0)
    if name=='pushoff': planted(rig,'hind','l',.22,heel=20,toe_roll=35)
    if name=='swing':
        W0,M0,T0=rest_points(rig,'hind','l')
        set_paw(rig,'hind','l',W0+Vec((0,-.05,.15)),70,40)
for n in ('reach','loaded','pushoff','swing'):
    pose_fore(n); cam((1.55,-.95,.95),(.12,-.33,.5),lens=40); shot(WORK+f'/t_{tag}_fore_{n}.png')
    pose_hind(n); cam((1.55,.95,.95),(.12,.38,.45),lens=40); shot(WORK+f'/t_{tag}_hind_{n}.png')
# shoulder close-ups, the area that failed in Unreal
for n in ('reach','loaded','pushoff','swing'):
    pose_fore(n); cam((.95,-.85,.80),(.12,-.30,.58),lens=38); shot(WORK+f'/t_{tag}_shoulder_{n}.png')
