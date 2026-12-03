"""Procedural Rivergale locomotion on the oriented rig: idle, walk, trot, gallop.
Conventions: bone local X is the lateral hinge; +X rotation swings a limb (or tips a spine bone) forward/up.
Paw angles: positive rolls the wrist/hock up behind the knuckles and folds the paw back in swing."""
import sys; sys.path.insert(0,str(__import__('pathlib').Path(__file__).resolve().parent))
from posekit import *
TAU=2*math.pi
def ss(a,b,v):
    u=min(1.,max(0.,(v-a)/(b-a))); return u*u*(3-2*u)
def minjerk(u): return u**3*(10+u*(-15+6*u))
def bump(u): return math.sin(math.pi*min(1,max(0,u)))**2

class Gait:
    def __init__(s,name,period,stride,duty_f,duty_h,phases,lift_f,lift_h,fold_f,fold_h,**body):
        s.__dict__.update(locals()); s.body=body
WALK=Gait('Walk',1.45,.79,.62,.64,{'hind_l':0.,'fore_l':.25,'hind_r':.5,'fore_r':.75},.075,.085,110,28,
          bob=.010,roll=2.2,yaw=3.,spine_yaw=2.6,spine_pitch=0.,head_bob=.012,tail=6.)
TROT=Gait('Trot',.84,1.16,.50,.48,{'hind_l':0.,'fore_r':.015,'hind_r':.5,'fore_l':.515},.10,.11,120,34,
          bob=.022,roll=1.4,yaw=1.6,spine_yaw=1.4,spine_pitch=1.5,head_bob=.010,tail=8.)
GALLOP=Gait('Gallop',.55,1.67,.30,.30,{'hind_l':0.,'hind_r':.12,'fore_l':.42,'fore_r':.54},.15,.15,112,45,
          bob=.05,roll=1.2,yaw=1.0,spine_yaw=1.,spine_pitch=11.,head_bob=.02,tail=14.)

def paw(rig,limb,s,p,g,scale=1.):
    duty=g.duty_f if limb=='fore' else g.duty_h; L=g.stride*duty*scale
    lift=(g.lift_f if limb=='fore' else g.lift_h)*scale; fold=(g.fold_f if limb=='fore' else g.fold_h)*scale
    W0,M0,T0=rest_points(rig,limb,s)
    def planted_pts(dy,heel,roll,up=0.):
        off=Vec((0,dy,up)); T=T0+off; M=T-Rx(roll)@(T0-M0); W=M-Rx(roll+heel)@(M0-W0); return W,roll+heel,roll
    if p<duty:
        q=p/duty; dy=-L/2+L*q
        heel=-5*(1-ss(0,.18,q))+(20 if limb=='fore' else 16)*ss(.55,1,q)
        roll=28*ss(.80,1,q)
        W,ha,ta=planted_pts(dy,heel,roll)
        load=bump(q)
    else:
        u=(p-duty)/(1-duty)
        Wlo,hlo,tlo=planted_pts(L/2,15 if limb=='fore' else 16,28)
        Wtd,htd,ttd=planted_pts(-L/2,-5,0)
        k=minjerk(u)
        W=Wlo.lerp(Wtd,k)+Vec((0,0,lift*bump(u**.85)))
        # paw trails, folds under, then reaches and unfolds before contact
        f=ss(0,.35,u)*(1-ss(.50,.92,u))
        ha=hlo*(1-k)+htd*k+fold*f
        ta=tlo*(1-k)+ttd*k+(fold*1.15 if limb=='fore' else fold*.7)*f
        load=0.; dy=L/2-L*k
        # keep every part of the paw above the ground: lift the wrist/hock by any deficit
        Mt=W+Rx(ha)@(M0-W0); Tt=Mt+Rx(ta)@(T0-M0)
        lowest=min(Mt.z-.045,Tt.z-.02)
        if lowest<0: W=W+Vec((0,0,-lowest))
    set_paw(rig,limb,s,W,ha,ta)
    return dy,load

def set_rot(rig,name,x=0.,y=0.,z=0.):
    pb=rig.pose.bones[name]; pb.rotation_mode='XYZ'; pb.rotation_euler=(math.radians(x),math.radians(y),math.radians(z))

def pose(rig,g,t,scale=1.):
    reset(rig); ph=t/g.period; c=TAU*ph; b=g.body
    shoulder={}; loads={}
    for key,off in g.phases.items():
        limb,s=key.split('_'); p=(ph-off)%1.
        dy,load=paw(rig,limb,s,p,g,scale); shoulder[key]=dy; loads[key]=load
    # trunk: vertical bob twice per cycle (lowest in mid support), roll/yaw follow the hind support
    hl=loads['hind_l']-loads['hind_r']; fl=loads['fore_l']-loads['fore_r']
    if g.name=='Gallop':
        # gather when the hinds swing under the body, extend after the hind push.
        # Arch and extension cancel along the chain, so the chest stays level.
        gather=.5-.5*math.cos(c-TAU*.62); flex=gather-.45
        P=b['spine_pitch']
        support=(loads['fore_l']+loads['fore_r']+loads['hind_l']+loads['hind_r'])
        pb_loc=(0,0,b['bob']*(1-min(1.,support))-.02)
        # front rises while the hinds drive, drops onto the leading forelimb
        pitch=4.*(loads['hind_l']+loads['hind_r'])-4.*(loads['fore_l']+loads['fore_r'])
        set_rot(rig,'pelvis',P*flex+pitch)
        for n,k in (('spine_01',.3),('spine_02',-.5),('spine_03',-.5),('spine_04',-.3)):
            set_rot(rig,n,k*P*flex,0,b['spine_yaw']*math.sin(c-.4))
        neck_pitch=-pitch*.8+3*flex
    else:
        bob=-b['bob']*(loads['fore_l']+loads['fore_r']+loads['hind_l']+loads['hind_r'])/2+b['bob']
        pb_loc=(0,0,bob-b['bob']*.6)
        set_rot(rig,'pelvis',b['spine_pitch']*math.sin(2*c),b['roll']*hl,b['yaw']*math.sin(c))
        for i,n in enumerate(('spine_01','spine_02','spine_03','spine_04')):
            # lateral wave travels forward; the rib cage rolls with the fore support
            set_rot(rig,n,-b['spine_pitch']*.4*math.sin(2*c-.5*i),
                    (-b['roll']*hl*.5 if i==0 else b['roll']*.35*fl),
                    -b['yaw']*math.sin(c-.35*i)/(1.4 if i==0 else 2.2)+b['spine_yaw']*.4*math.sin(c-.9-.3*i))
        neck_pitch=0.
    move(rig,'pelvis',pb_loc)
    # scapulae ride with the humerus: forward reach rotates the blade forward, support slides it up
    for s in 'lr':
        dy=shoulder['fore_'+s]
        set_rot(rig,'scapula_'+s,-70*dy*(1.25 if g.name=='Gallop' else 1.))
        move(rig,'scapula_'+s,(0,0,.010*loads['fore_'+s]-.004))
    # neck and head: head lags the shoulders and is stabilised against the trunk pitch
    hb=b['head_bob']
    set_rot(rig,'neck_01',neck_pitch-3*math.sin(2*c-.6),0,-1.2*math.sin(c-.5))
    set_rot(rig,'neck_02',-1.5*math.sin(2*c-.9),0,-.8*math.sin(c-.8))
    set_rot(rig,'neck_03',-neck_pitch*.6+1.5*math.sin(2*c-1.2),0,.6*math.sin(c-1.1))
    set_rot(rig,'head',-neck_pitch*.5+2.*math.sin(2*c-1.5),0,1.*math.sin(c-1.3))
    for s,sx in (('l',1),('r',-1)):
        set_rot(rig,'ear_'+s,4*math.sin(2*c-1.9+sx*.4),sx*3*math.sin(c-1.6),0)
    # tail plumes: travelling wave with increasing lag and amplitude toward the tips
    A=b['tail']
    for s,sx in (('l',1),('r',-1)):
        for tag,lag0 in (('upper',.4),('lower',.7)):
            for i in range(1,7):
                lag=lag0+.38*i+(.15 if s=='r' else 0)
                amp=A*(.35+.12*i)
                set_rot(rig,f'plume_{tag}_{s}_{i:02d}',amp*.55*math.sin(2*c-lag) if g.name!='Gallop' else amp*.8*math.sin(c-lag),
                        0,amp*math.sin(c-lag))
    set_rot(rig,'tail_root',(4*math.sin(2*c-.3) if g.name!='Gallop' else 10*math.sin(c-.9)),0,A*.4*math.sin(c-.2))
    # pole targets follow the body so knees and elbows stay in their planes
    return

def idle_pose(rig,t,period=4.0):
    reset(rig); c=TAU*t/period
    for limb in ('fore','hind'):
        for s in 'lr': planted(rig,limb,s,0.)
    breathe=math.sin(c*2)  # two breaths per loop
    set_rot(rig,'spine_03',.8*breathe); set_rot(rig,'spine_04',.6*breathe)
    move(rig,'pelvis',(0,0,.004*breathe-.003))
    shift=math.sin(c)
    set_rot(rig,'pelvis',0,1.2*shift,.8*shift)
    for s in 'lr': move(rig,'scapula_'+s,(0,0,.003*breathe))
    look=ss(.15,.35,(t/period)%1)*(1-ss(.55,.8,(t/period)%1))
    set_rot(rig,'neck_02',-2+1.0*breathe,0,6*look); set_rot(rig,'head',2,0,10*look)
    flick=math.exp(-((((t/period)%1)-.62)/.02)**2)
    set_rot(rig,'ear_l',3*math.sin(c)+14*flick,0,0); set_rot(rig,'ear_r',3*math.sin(c+.7),0,0)
    for s in 'lr':
        for tag,lag0 in (('upper',.4),('lower',.8)):
            for i in range(1,7):
                set_rot(rig,f'plume_{tag}_{s}_{i:02d}',2.5*math.sin(c*2-lag0-.4*i),0,(3+.8*i)*math.sin(c-lag0-.45*i))
