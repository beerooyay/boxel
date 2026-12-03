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
WALK=Gait('Walk',1.45,.79,.62,.64,{'hind_l':0.,'fore_l':.25,'hind_r':.5,'fore_r':.75},.115,.085,85,28,
          bob=.010,roll=2.2,yaw=3.,spine_yaw=2.6,spine_pitch=0.,head_bob=.012,tail=6.)
TROT=Gait('Trot',.84,1.16,.50,.48,{'hind_l':0.,'fore_r':.015,'hind_r':.5,'fore_l':.515},.13,.11,95,34,
          bob=.022,roll=1.4,yaw=1.6,spine_yaw=1.4,spine_pitch=1.5,head_bob=.010,tail=8.)
GALLOP=Gait('Gallop',.55,1.67,.30,.30,{'hind_l':0.,'hind_r':.12,'fore_l':.42,'fore_r':.54},.15,.15,105,45,
          bob=.05,roll=1.2,yaw=1.0,spine_yaw=1.,spine_pitch=11.,head_bob=.02,tail=14.)

def paw(rig,limb,s,p,g,scale=1.):
    duty=g.duty_f if limb=='fore' else g.duty_h; L=g.stride*duty*scale
    lift=(g.lift_f if limb=='fore' else g.lift_h)*scale; fold=(g.fold_f if limb=='fore' else g.fold_h)*scale
    W0,M0,T0=rest_points(rig,limb,s)
    def planted_pts(dy,heel,roll,up=0.):
        heel*=scale; roll*=scale
        off=Vec((0,dy,up)); T=T0+off; M=T-Rx(roll)@(T0-M0); W=M-Rx(roll+heel)@(M0-W0); return W,roll+heel,roll
    if p<duty:
        q=p/duty; dy=-L/2+L*q
        heel=-5*(1-ss(0,.18,q))+(20 if limb=='fore' else 16)*ss(.55,1,q)
        roll=28*ss(.80,1,q)
        W,ha,ta=planted_pts(dy,heel,roll)
        load=bump(q)
    else:
        u=(p-duty)/(1-duty)
        Wlo,hlo,tlo=planted_pts(L/2,20 if limb=='fore' else 16,28)   # = stance end, no pop
        Wtd,htd,ttd=planted_pts(-L/2,-5,0)
        k=minjerk(u)
        rise=bump(u**.7) if limb=='fore' else bump(u**.85)
        W=Wlo.lerp(Wtd,k)+Vec((0,0,lift*rise))
        # paw trails, folds under, then reaches and unfolds before contact
        f=(ss(.02,.30,u)*(1-ss(.45,.85,u))) if limb=='fore' else ss(0,.35,u)*(1-ss(.50,.92,u))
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
    # the chest isn't a box: it dips into each fore stance and rolls over the loaded leg, neck base follows late
    fsum=loads['fore_l']+loads['fore_r']
    for n,k in (('spine_03',.4),('spine_04',1.)):
        _e=rig.pose.bones[n].rotation_euler
        rig.pose.bones[n].rotation_euler=(_e.x-math.radians(2.2*k*(fsum-.6)),_e.y+math.radians(1.8*k*fl),_e.z)
    neck_pitch+=1.8*(fsum-.6)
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
    # start/stop ramps: the whole body motion fades with the stride
    if scale<1:
        for pb in rig.pose.bones:
            if rig.data.bones[pb.name].use_deform:
                pb.rotation_euler=[a*scale for a in pb.rotation_euler]; pb.location=pb.location*scale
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

# ---------------------------------------------------------------- standing pounce
class Jump:
    t_off={'fore':.30,'hind':.40}; t_land={'fore':.70,'hind':.80}
    CROUCH=.26      # the held-crouch pose: Jump_Start ends here, Jump_Launch starts here
    def __init__(s,name,period,distance,height): s.name,s.period,s.distance,s.height=name,period,distance,height
JUMP=Jump('Jump',1.30,1.40,.38)
# a charged pounce: same crouch, longer and higher flight
JUMP_FAR=Jump('Jump_Far',1.50,2.10,.50)

def _clip(u): return min(1.,max(0.,u))
def jump_body(u,J=JUMP):
    """Trunk path as (forward travel, height, pitch, spine flex). Pitch +: front up."""
    X=J.distance*minjerk(_clip((u-.22)/.70))-.035*math.sin(math.pi*_clip(u/.26))
    s=_clip((u-.34)/.46)
    Z=(-.10*ss(.06,.26,u)*(1-ss(.28,.40,u))+.05*ss(.30,.40,u)*(1-ss(.78,.90,u))
       +J.height*math.sin(math.pi*s)-.065*bump(_clip((u-.70)/.26)))
    pitch=-4*ss(.08,.24,u)*(1-ss(.26,.33,u))+18*ss(.26,.38,u)-30*ss(.42,.68,u)+12*ss(.74,.90,u)
    flex=(.6*ss(.06,.24,u)-1.4*ss(.26,.40,u)+1.1*ss(.44,.60,u)+.3*ss(.66,.80,u)-.6*ss(.80,.98,u))
    return X,Z,pitch,flex

def _pts(rig,limb,s,dy,heel,roll):
    W0,M0,T0=rest_points(rig,limb,s); T=T0+Vec((0,dy,0)); M=T-Rx(roll)@(T0-M0); W=M-Rx(roll+heel)@(M0-W0)
    return W,roll+heel,roll

def _jump_trunk(rig,u,J=JUMP):
    X,Z,pitch,flex=jump_body(u,J); P=9.
    move(rig,'pelvis',(0,-X,Z))
    set_rot(rig,'pelvis',pitch+P*flex)
    for n,k in (('spine_01',-.25),('spine_02',-.45),('spine_03',-.45),('spine_04',-.25)):
        set_rot(rig,n,k*P*flex)
    return X,Z,pitch,flex

def _girdle(rig,u,J=JUMP):
    """World positions of the shoulder and hip joints with only the trunk posed."""
    reset(rig); _jump_trunk(rig,u,J); bpy.context.view_layer.update()
    pb=rig.pose.bones
    return {s:(pb['upperarm_'+s].head.copy(),pb['thigh_'+s].head.copy()) for s in 'lr'}

def _hermite(keys,u):
    """Catmull-Rom through (time, value) keys; values are tuples/Vectors."""
    ts=[k[0] for k in keys]
    i=max(0,min(len(keys)-2,sum(1 for t in ts if t<=u)-1))
    t0,t1=ts[i],ts[i+1]; v0,v1=keys[i][1],keys[i+1][1]
    vp=keys[i-1][1] if i>0 else v0; vn=keys[i+2][1] if i+2<len(keys) else v1
    tp=ts[i-1] if i>0 else t0-(t1-t0); tn=ts[i+2] if i+2<len(keys) else t1+(t1-t0)
    h=t1-t0; x=_clip((u-t0)/h)
    m0=[(b-a)/(t1-tp)*h for a,b in zip(vp,v1)]; m1=[(b-a)/(tn-t0)*h for a,b in zip(v0,vn)]
    h00=2*x**3-3*x**2+1; h10=x**3-2*x**2+x; h01=-2*x**3+3*x**2; h11=x**3-x**2
    return [h00*a+h10*ma+h01*b+h11*mb for a,b,ma,mb in zip(v0,v1,m0,m1)]

_GCACHE={}
def jump_pose(rig,t,J=JUMP,u=None):
    u=_clip(t/J.period) if u is None else u
    for k in list(J.t_off.values())+list(J.t_land.values()):
        if (J.name,k) not in _GCACHE: _GCACHE[(J.name,k)]=_girdle(rig,k,J)
    G=_girdle(rig,u,J)
    reset(rig); X,Z,pitch,flex=_jump_trunk(rig,u,J)
    D=J.distance; reach={}
    for s,sx in (('l',.012),('r',-.012)):
        for limb in ('fore','hind'):
            j=0 if limb=='fore' else 1
            stag=sx if limb=='fore' else -sx*.6      # left fore leads a touch, as in a real pounce
            to,tl=J.t_off[limb]+stag,J.t_land[limb]+stag
            W0,M0,T0=rest_points(rig,limb,s)
            R=W0-rig.data.bones[('upperarm_' if limb=='fore' else 'thigh_')+s].head_local
            if u<=to:
                if limb=='fore': heel=15*ss(to-.10,to,u); roll=25*ss(to-.06,to,u)
                else: heel=16*ss(to-.12,to,u); roll=32*ss(to-.07,to,u)
                W,ha,ta=_pts(rig,limb,s,0.,heel,roll)
            elif u>=tl:
                q=_clip((u-tl)/(1-tl))
                heel=-6*bump(_clip(q*2.2)); W,ha,ta=_pts(rig,limb,s,-D,heel,0.)
            else:
                Wo,ho,tao=_pts(rig,limb,s,0.,15 if limb=='fore' else 16,25 if limb=='fore' else 32)
                Wl,hl,tal=_pts(rig,limb,s,-D,-4,0.)
                So=_GCACHE[(J.name,J.t_off[limb])][s][j]; Sl=_GCACHE[(J.name,J.t_land[limb])][s][j]
                ro=Wo-So; rl=Wl-Sl
                if limb=='fore':
                    keys=[(to,(*ro,ho,tao)),
                          (to+.09,(*(R+Vec((0,.07,.30))),95,110)),
                          (to+.22,(*(R+Vec((0,-.04,.28))),80,95)),
                          (tl-.07,(*(R+Vec((0,-.27,.09))),-2,-4)),
                          (tl,(*rl,hl,tal))]
                else:
                    keys=[(to,(*ro,ho,tao)),
                          (to+.06,(*(R+Vec((0,.24,.14))),45,70)),
                          (to+.19,(*(R+Vec((0,-.12,.22))),32,25)),
                          (tl-.05,(*(R+Vec((0,-.05,.04))),2,0)),
                          (tl,(*rl,hl,tal))]
                v=_hermite(keys,u); W=G[s][j]+Vec(v[:3]); ha,ta=v[3],v[4]
                Mt=W+Rx(ha)@(M0-W0); Tt=Mt+Rx(ta)@(T0-M0)
                lowest=min(Mt.z-.045,Tt.z-.02)
                if lowest<0: W=W+Vec((0,0,-lowest))
            set_paw(rig,limb,s,W,ha,ta)
            if limb=='fore': reach[s]=(W-G[s][0]).y-R.y
    for s in 'lr':
        set_rot(rig,'scapula_'+s,-70*max(-.3,min(.3,reach[s])))
    # head stays level and looks at the landing spot; ears pin back in the air
    air=ss(.30,.40,u)*(1-ss(.74,.86,u))
    set_rot(rig,'neck_01',-.45*pitch-3*flex); set_rot(rig,'neck_02',-.2*pitch)
    set_rot(rig,'neck_03',-.15*pitch+4*air); set_rot(rig,'head',-.2*pitch-6*ss(.55,.72,u)*(1-ss(.80,.98,u)))
    for s,sx in (('l',1),('r',-1)): set_rot(rig,'ear_'+s,-22*air+3*ss(.86,.95,u),sx*6*air,0)
    # tail counter-balances the pitch and streams behind with lag toward the tips
    set_rot(rig,'tail_root',-.7*pitch+6*air)
    for s,sx in (('l',1),('r',-1)):
        for tag,lag0 in (('upper',.02),('lower',.035)):
            for i in range(1,7):
                _,_,pl,_=jump_body(u-lag0-.022*i,J)
                set_rot(rig,f'plume_{tag}_{s}_{i:02d}',-.35*(pl-pitch)*(1+.15*i)-2.5*air,0,sx*(1.5+.4*i)*air)
    return X,Z

# ---------------------------------------------------------------- charged jump: start / hold / launch
# Real crouch timing is in seconds, not jump fractions: the first .26 of the 1.3 s jump (0.34 s).
CROUCH_S=JUMP.CROUCH*JUMP.period
def _uc(J,t):
    """Map clip time to the jump's u so the crouch takes CROUCH_S on every jump size."""
    tc=J.CROUCH*J.period
    return (t/CROUCH_S)*J.CROUCH if t<CROUCH_S else J.CROUCH+(t-CROUCH_S)/(J.period-tc)*(1-J.CROUCH)
def jump_any(rig,t,J):
    """Whole jump with the shared crouch timing (tap to jump)."""
    return jump_pose(rig,0,J,u=_uc(J,t))
def jump_start(rig,t):
    """Stand -> charged crouch, CROUCH_S long. Ends on the exact Hold/Launch pose."""
    jump_pose(rig,0,JUMP,u=JUMP.CROUCH*_clip(t/CROUCH_S))
def _add(rig,n,x=0.,y=0.,z=0.):
    pb=rig.pose.bones[n]; e=pb.rotation_euler; pb.rotation_euler=(e.x+math.radians(x),e.y+math.radians(y),e.z+math.radians(z))
def _addloc(rig,n,w):
    pb=rig.pose.bones[n]; pb.location=pb.location+rig.data.bones[n].matrix_local.to_3x3().inverted()@Vec(w)
HOLD_PERIOD=1.2
def jump_hold(rig,t,period=HOLD_PERIOD):
    """Loop while charging. Every overlay is zero at t=0 so Start -> Hold -> Launch never pops.
    Hips wiggle side to side twice a loop while the chest and head stay locked on the target;
    tail tips twitch, ears prick forward, breathing quick and shallow."""
    jump_pose(rig,0,JUMP,u=JUMP.CROUCH); c=TAU*t/period; w=math.sin(2*c)
    _add(rig,'pelvis',0,1.6*math.sin(2*c+.6),4.5*w); _addloc(rig,'pelvis',(.012*w,0,-.006*(1-math.cos(2*c))/2))
    _add(rig,'spine_01',0,0,-2.6*w); _add(rig,'spine_02',0,0,-1.2*w); _add(rig,'spine_03',1.0*math.sin(4*c),0,-.5*w)
    _add(rig,'neck_01',0,0,-.5*w); _add(rig,'head',0,0,.4*w)       # head stays on target
    prick=(1-math.cos(c))/2
    for s,sx in (('l',1),('r',-1)): _add(rig,'ear_'+s,10*prick+2*math.sin(3*c+sx),0,0)
    _add(rig,'tail_root',0,0,-5*math.sin(2*c-.5))
    for s,sx in (('l',1),('r',-1)):
        for tag,lag0 in (('upper',.6),('lower',.9)):
            for i in range(1,7):
                k=max(0,i-3)
                _add(rig,f'plume_{tag}_{s}_{i:02d}',1.5*k*math.sin(4*c-lag0-.5*i),0,-3*math.sin(2*c-lag0-.35*i)+4*k*math.sin(4*c-lag0-.6*i))
def jump_launch(rig,t,J=JUMP):
    """Held crouch -> takeoff -> landing -> stand. Root motion from the crouch."""
    tc=J.CROUCH*J.period; u=J.CROUCH+_clip(t/(J.period-tc))*(1-J.CROUCH)
    X0=jump_body(J.CROUCH,J)[0]
    X,Z=jump_pose(rig,0,J,u=u)
    return X-X0,Z
