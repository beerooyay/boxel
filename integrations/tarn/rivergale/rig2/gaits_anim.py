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
WALK=Gait('Walk',1.45,.79,.62,.64,{'hind_l':0.,'fore_l':.25,'hind_r':.5,'fore_r':.75},.115,.085,68,28,
          bob=.010,roll=2.2,yaw=3.,spine_yaw=2.6,spine_pitch=0.,head_bob=.012,tail=6.,neck=1.,sink_f=.04)
TROT=Gait('Trot',.84,1.16,.50,.48,{'hind_l':0.,'fore_r':.015,'hind_r':.5,'fore_l':.515},.13,.11,75,34,
          bob=.022,roll=2.0,yaw=2.5,spine_yaw=2.0,spine_pitch=3.,head_bob=.010,tail=8.,neck=1.5,sink_f=.09)
GALLOP=Gait('Gallop',.55,1.67,.30,.30,{'hind_l':0.,'hind_r':.12,'fore_l':.42,'fore_r':.54},.15,.15,88,45,
          bob=.05,roll=1.6,yaw=1.6,spine_yaw=1.6,spine_pitch=16.,head_bob=.02,tail=14.,neck=2.1,sink_f=.11)

LEAP_OFF={}
SCAP=35.    # scapula swing (deg per metre of paw travel): carries the shoulder joint toward the reaching paw.
            # (-70 swung it away and left the forepaw short of the ground at every touchdown.)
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
        # lift fast, carry the paw high through the reach, then set it down
        # late and nearly vertically (an early-peaking arc dragged the paw
        # through the ground half way through the forward sweep)
        rise=ss(0,.32,u)*(1-ss(.74,1,u)) if limb=='fore' else ss(0,.36,u)*(1-ss(.70,1,u))
        # the folded forepaw swings down as it straightens for the reach; carry
        # the wrist up while it unfolds so the toes trace one arc, not two
        unfold=(.07*ss(.38,.62,u)*(1-ss(.70,.92,u)) if limb=='fore' else 0.)*scale
        W=Wlo.lerp(Wtd,k)+Vec(((1 if s=='l' else -1)*(.018 if limb=='fore' else .012)*rise*scale,0,lift*rise+unfold))   # swing arcs slightly out, clears the stance leg
        # paw trails, folds under, then reaches and unfolds before contact
        f=(ss(.02,.30,u)*(1-ss(.45,.85,u))) if limb=='fore' else ss(0,.35,u)*(1-ss(.50,.92,u))
        ha=hlo*(1-k)+htd*k+fold*f
        ta=tlo*(1-k)+ttd*k+(fold*.9 if limb=='fore' else fold*.7)*f
        load=0.; dy=L/2-L*k
        # running-leap hook: airborne paws ride the body's leap displacement plus a tuck/fold offset
        lo=LEAP_OFF.get(f'{limb}_{s}')
        if lo: W=W+lo[0]; ha+=lo[1]; ta+=lo[2]
        # keep every part of the paw above the ground: lift the wrist/hock by any deficit
        Mt=W+Rx(ha)@(M0-W0); Tt=Mt+Rx(ta)@(T0-M0)
        # (the rest heights of the knuckle and toe controls are exactly how far
        # they sit above the pad bottom; a fixed guess let the swing scrape)
        lowest=min(Mt.z-M0.z,Tt.z-T0.z)-.01*rise*scale
        if lowest<0: W=W+Vec((0,0,-lowest))
    set_paw(rig,limb,s,W,ha,ta)
    return dy,load

SOFT={'fore':.975,'hind':.90}   # soft IK (above each leg's standing reach: fore .96, hind .85): legs ease toward full extension and never lock straight
def soft_reach(rig):
    """Pull any over-reaching paw target back along the shoulder/hip line with a soft-IK falloff,
    carrying its knuckle and toe controls with it, so the knee never snaps and the paw never skates."""
    bpy.context.view_layer.update(); pb=rig.pose.bones; B=rig.data.bones
    for s in 'lr':
        for limb,(up,lo) in (('fore',('upperarm_','lowerarm_')),('hind',('thigh_','calf_'))):
            L=B[up+s].length+B[lo+s].length; H=pb[up+s].head
            ik=pb[f'ik_{limb}_{s}']; T=rig.data.bones[f'ik_{limb}_{s}'].head_local+B[f'ik_{limb}_{s}'].matrix_local.to_3x3()@ik.location
            d=(T-H).length/L
            k=SOFT[limb]
            if d>k:
                dn=k+(1-k)*(1-math.exp(-(d-k)/(1-k)))*.98
                delta=(T-H).normalized()*(dn-d)*L
                for c in ('ik','mcp','tip'):
                    nb=f'{c}_{limb}_{s}'; pb[nb].location=pb[nb].location+B[nb].matrix_local.to_3x3().inverted()@delta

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
    # cadence: a short settle right after each paw lands (periodic gaussian around touchdown)
    def hit(key,w=.045,lag=.03):
        d=((ph-g.phases[key]-lag+.5)%1.)-.5; return math.exp(-(d/w)**2)
    hit_f=hit('fore_l')+hit('fore_r'); hit_h=hit('hind_l')+hit('hind_r')
    accent=getattr(g,'accent',{'Walk':.006,'Trot':.010,'Gallop':.014}.get(g.name,.006))
    if g.name=='Gallop':
        # gather when the hinds swing under the body, extend after the hind push.
        # Arch and extension cancel along the chain, so the chest stays level.
        gather=.5-.5*math.cos(c-TAU*.62); flex=gather-.45
        P=b['spine_pitch']
        support=(loads['fore_l']+loads['fore_r']+loads['hind_l']+loads['hind_r'])
        pb_loc=(0,0,b['bob']*(1-min(1.,support))-.02)
        # front rises while the hinds drive, drops onto the leading forelimb
        pitch=6.*(loads['hind_l']+loads['hind_r'])-6.*(loads['fore_l']+loads['fore_r'])
        set_rot(rig,'pelvis',P*flex+pitch)
        for n,k in (('spine_01',.3),('spine_02',-.5),('spine_03',-.5),('spine_04',-.3)):
            set_rot(rig,n,k*P*flex,0,b['spine_yaw']*math.sin(c-.4))
        neck_pitch=-pitch*.7+6*flex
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
        pb_loc=(pb_loc[0],pb_loc[1],pb_loc[2]-accent*(.6*hit_h+hit_f))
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
        set_rot(rig,'scapula_'+s,SCAP*dy*(1.25 if g.name=='Gallop' else 1.))
        move(rig,'scapula_'+s,(0,0,.010*loads['fore_'+s]-.004-b.get('sink_f',0.)*scale))   # the chest sinks in the shoulder sling at speed
    # neck and head: the neck base absorbs each fore landing and the head rides it out a beat later,
    # stabilised against the trunk pitch; a slow look drift (whole-cycle harmonics, so it still loops)
    hb=b['head_bob']; nod=hit('fore_l',.06,.06)+hit('fore_r',.06,.06)
    look=2.4*math.sin(c-.7)+1.1*math.sin(3*c+.4)
    # range of motion through the neck grows with the gait (body['neck'])
    k=b.get('neck',1.)*getattr(g,'neck_gain',1.)
    set_rot(rig,'neck_01',neck_pitch-3*k*math.sin(2*c-.6)+2.2*nod,.8*k*math.sin(c-.4),-1.2*k*math.sin(c-.5)+.3*look)
    set_rot(rig,'neck_02',-1.5*k*math.sin(2*c-.9)-1.0*nod,.6*k*math.sin(c-.7),-.8*k*math.sin(c-.8)+.3*look)
    set_rot(rig,'neck_03',-neck_pitch*.6+1.5*k*math.sin(2*c-1.2)-.8*nod,0,.6*k*math.sin(c-1.1)+.2*look)
    set_rot(rig,'head',-neck_pitch*.5+2.*k*math.sin(2*c-1.5)-.6*nod,-1.2*k*math.sin(c-1.0),1.*k*math.sin(c-1.3)+.4*look)
    set_rot(rig,'jaw',1.2*(1+math.sin(2*c-2.2))*getattr(g,'pant',1. if g.name=='Walk' else 1.8))   # breathing with the stride
    for s,sx in (('l',1),('r',-1)):
        # ears swivel independently and flop back a little on each landing
        set_rot(rig,'ear_'+s,4*math.sin(2*c-1.9+sx*.4)-3*nod+2*math.sin(3*c+sx),sx*3*math.sin(c-1.6),sx*4*math.sin(c-.5+sx*.9))
    # tail plumes: travelling wave with increasing lag and amplitude toward the tips
    A=b['tail']
    for s,sx in (('l',1),('r',-1)):
        for tag,lag0 in (('upper',.4),('lower',.7)):
            for i in range(1,7):
                lag=lag0+.38*i+(.15 if s=='r' else 0)
                amp=A*(.35+.12*i)
                tip=max(0,i-3)/3.
                bounce=(hit('hind_l',.08,.05+.03*i)+hit('hind_r',.08,.05+.03*i))*(1.5+.6*i)
                set_rot(rig,f'plume_{tag}_{s}_{i:02d}',(amp*.55*math.sin(2*c-lag) if g.name!='Gallop' else amp*.8*math.sin(c-lag))-bounce,
                        0,amp*math.sin(c-lag)+amp*.25*tip*math.sin(3*c-lag*1.3))
    set_rot(rig,'tail_root',(4*math.sin(2*c-.3) if g.name!='Gallop' else 10*math.sin(c-.9))-1.5*hit_h,0,A*.45*math.sin(c-.2))
    soft_reach(rig)
    # start/stop ramps: the whole body motion fades with the stride
    if scale<1:
        for pb in rig.pose.bones:
            if rig.data.bones[pb.name].use_deform:
                pb.rotation_euler=[a*scale for a in pb.rotation_euler]; pb.location=pb.location*scale
    return

IDLE_PERIOD=6.0
def idle_pose(rig,t,period=IDLE_PERIOD):
    """6 s idle. Every term is zero at t=0, so frame 0 is exactly the standing pose the gaits, Walk_Stop
    and the jump landings end on. Beats: three breaths, weight shift, look left, sniff, look right,
    an ear swivel toward a sound, slow tail swish."""
    reset(rig); u=(t/period)%1; c=TAU*u
    for limb in ('fore','hind'):
        for s in 'lr': planted(rig,limb,s,0.)
    win=lambda a,b,c_,d: ss(a,b,u)*(1-ss(c_,d,u))
    breathe=math.sin(3*c)
    set_rot(rig,'spine_02',.4*breathe); set_rot(rig,'spine_03',.9*breathe); set_rot(rig,'spine_04',.7*breathe)
    shift=math.sin(c)
    move(rig,'pelvis',(.006*shift,0,.004*breathe*(1-math.cos(c))/2))
    set_rot(rig,'pelvis',0,1.4*shift,.9*shift)
    set_rot(rig,'spine_01',0,-.6*shift,-.5*shift)
    for s in 'lr': move(rig,'scapula_'+s,(0,0,.003*breathe))
    lookL=win(.10,.20,.30,.40); lookR=win(.58,.68,.78,.88)
    sniff=win(.42,.45,.53,.56)*(.5-.5*math.cos(TAU*6*(u-.42)))   # three quick nose dips
    yaw=14*lookL-12*lookR
    set_rot(rig,'neck_01',-3*sniff+.8*breathe,0,.25*yaw)
    set_rot(rig,'neck_02',-4*sniff,0,.35*yaw); set_rot(rig,'neck_03',2*sniff,0,.2*yaw)
    set_rot(rig,'head',-5*sniff+1.5*math.sin(c-.5)*lookL,0,.35*yaw+3*math.sin(2*c)*lookR*0)
    set_rot(rig,'jaw',.8*(1-math.cos(3*c))/2)
    swivel=win(.20,.24,.34,.40)
    flick=math.exp(-(((u-.70)/.012)**2))
    set_rot(rig,'ear_l',3*math.sin(c)+12*flick,0,22*swivel); set_rot(rig,'ear_r',3*math.sin(c+.7)*(1-math.cos(c))/2,0,8*swivel)
    for s,sx in (('l',1),('r',-1)):
        for tag,lag0 in (('upper',.4),('lower',.8)):
            for i in range(1,7):
                tip=max(0,i-3)
                set_rot(rig,f'plume_{tag}_{s}_{i:02d}',2.5*math.sin(3*c-lag0-.4*i)*(1-math.cos(c))/2,0,
                        ((3+1.1*i)*math.sin(c-lag0-.45*i)+1.2*tip*math.sin(2*c-.6*i))*(1-math.cos(c))/2)
    set_rot(rig,'tail_root',0,0,4*math.sin(c-.2)*(1-math.cos(c))/2)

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
    Z=(-.155*ss(.06,.26,u)*(1-ss(.28,.40,u))+.05*ss(.30,.40,u)*(1-ss(.78,.90,u))
       +J.height*math.sin(math.pi*s)-.065*bump(_clip((u-.70)/.26)))
    pitch=-6*ss(.08,.24,u)*(1-ss(.26,.33,u))+18*ss(.26,.38,u)-30*ss(.42,.68,u)+12*ss(.74,.90,u)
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
                set_rot(rig,f'plume_{tag}_{s}_{i:02d}',(1-ss(.88,1.,u))*(-.35*(pl-pitch)*(1+.15*i))-2.5*air,0,sx*(1.5+.4*i)*air)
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
    _add(rig,'pelvis',0,1.6*math.sin(2*c),4.5*w); _addloc(rig,'pelvis',(.012*w,0,-.006*(1-math.cos(2*c))/2))
    _add(rig,'spine_01',0,0,-2.6*w); _add(rig,'spine_02',0,0,-1.2*w); _add(rig,'spine_03',1.0*math.sin(4*c),0,-.5*w)
    _add(rig,'neck_01',0,0,-.5*w); _add(rig,'head',0,0,.4*w)       # head stays on target
    prick=(1-math.cos(c))/2; env=prick
    for s,sx in (('l',1),('r',-1)): _add(rig,'ear_'+s,10*prick+2*math.sin(3*c+sx)*env,0,0)
    _add(rig,'tail_root',0,0,-5*math.sin(2*c-.5)*env)
    for s,sx in (('l',1),('r',-1)):
        for tag,lag0 in (('upper',.6),('lower',.9)):
            for i in range(1,7):
                k=max(0,i-3)
                _add(rig,f'plume_{tag}_{s}_{i:02d}',env*1.5*k*math.sin(4*c-lag0-.5*i),0,env*(-3*math.sin(2*c-lag0-.35*i)+4*k*math.sin(4*c-lag0-.6*i)))
def jump_launch(rig,t,J=JUMP):
    """Held crouch -> takeoff -> landing -> stand. Root motion from the crouch."""
    tc=J.CROUCH*J.period; u=J.CROUCH+_clip(t/(J.period-tc))*(1-J.CROUCH)
    X0=jump_body(J.CROUCH,J)[0]
    X,Z=jump_pose(rig,0,J,u=u)
    return X-X0,Z

# ---------------------------------------------------------------- gait-to-gait morphs
def lerp_gait(a,b,k):
    ph={}
    for key in a.phases:
        pa,pb=a.phases[key],b.phases[key]
        if pb-pa>.5: pb-=1
        if pa-pb>.5: pb+=1
        ph[key]=pa+(pb-pa)*k
    g=Gait(a.name if k<.5 else b.name,a.period+(b.period-a.period)*k,a.stride+(b.stride-a.stride)*k,
           a.duty_f+(b.duty_f-a.duty_f)*k,a.duty_h+(b.duty_h-a.duty_h)*k,ph,
           a.lift_f+(b.lift_f-a.lift_f)*k,a.lift_h+(b.lift_h-a.lift_h)*k,a.fold_f+(b.fold_f-a.fold_f)*k,a.fold_h+(b.fold_h-a.fold_h)*k,
           **{n:a.body[n]+(b.body[n]-a.body[n])*k for n in a.body})
    acc={'Walk':.006,'Trot':.010,'Gallop':.014}; pant={'Walk':1.,'Trot':1.8,'Gallop':1.8}
    g.accent=acc[a.name]+(acc[b.name]-acc[a.name])*k; g.pant=pant[a.name]+(pant[b.name]-pant[a.name])*k
    return g
def morph_length(a,b,cycles=2,steps=2000):
    """Clip length so the phase advances exactly `cycles` while the period eases from a's to b's."""
    T=cycles*(a.period+b.period)/2
    for _ in range(30):
        ph=sum(1/(a.period+(b.period-a.period)*minjerk((i+.5)/steps))*(T/steps) for i in range(steps))
        T*=cycles/ph
    return T
def _phase(a,b,t,T,n=1200):
    if t<=0: return 0.
    return sum(1/(a.period+(b.period-a.period)*minjerk((i+.5)/n*t/T))*(t/n) for i in range(n))
def morph_pose(rig,a,b,t,T,cycles=2):
    t=min(t,T); k=minjerk(t/T)
    ph=_phase(a,b,t,T)*cycles/_phase(a,b,T,T)
    g=lerp_gait(a,b,k)
    pose(rig,g,(ph%1.)*g.period)

# ---------------------------------------------------------------- running leap off the gallop
class Leap:
    """Gallop_Leap: starts and ends on Gallop frame 0 (LH down), two strides of gallop clock long plus F of flight.
    The gallop clock pauses at RH toe-off / just before LF touchdown, while the body flies an arc."""
    F=.42            # extra flight (s); at gallop speed that's ~1.3 m more ground covered in the air
    H=.30            # arc height added to the gallop's own suspension (m)
    PITCH=16.        # nose up off the hinds, nose down onto the fores (deg)
    FLEX=.9          # spine: extend in the first half of flight, gather in the second
    PAUSE=1.41       # gallop clock (in periods) where the flight is inserted
LEAP=Leap()
def leap_length(): return 2*GALLOP.period+LEAP.F
def _leap_clock(t):
    P=GALLOP.period; tp=LEAP.PAUSE*P
    if t<tp: return t,None
    if t<tp+LEAP.F: return tp,(t-tp)/LEAP.F
    return t-LEAP.F,None
def _leap_gait(t):
    import copy
    P=GALLOP.period; tp=LEAP.PAUSE*P; T=leap_length()
    # bring the two hinds closer together for the push (RH 0.12 -> 0.095 of a stride), and back
    w=ss(.25*P,tp-.12,t)*(1-ss(tp+LEAP.F+.12,T-.08,t))
    g=copy.copy(GALLOP); g.phases=dict(GALLOP.phases); g.phases['hind_r']=.12-.025*w
    return g
def _leap_body(rig,sf):
    """Body offsets during flight (sf in 0..1), all zero at both ends."""
    if sf is None: return
    a=math.sin(math.pi*sf); pitch=LEAP.PITCH*math.sin(TAU*sf)*(1-.25*sf)   # up, then down onto the fores
    flex=-LEAP.FLEX*math.sin(TAU*sf)                                          # extend, then gather
    _addloc(rig,'pelvis',(0,0,LEAP.H*a))
    _add(rig,'pelvis',pitch+11*flex)
    for n,k in (('spine_01',-.25),('spine_02',-.45),('spine_03',-.45),('spine_04',-.25)): _add(rig,n,k*11*flex)
    _add(rig,'neck_01',-.5*pitch); _add(rig,'neck_02',-.2*pitch); _add(rig,'head',-.25*pitch-4*a)
    for s_ in 'lr': _add(rig,'ear_'+s_,-18*a)
    _add(rig,'tail_root',-.6*pitch+4*a)
    for s_ in 'lr':
        for tag in ('upper','lower'):
            for i in range(1,7):
                lagged=LEAP.PITCH*math.sin(TAU*max(0,sf-.04*i))
                _add(rig,f'plume_{tag}_{s_}_{i:02d}',-.35*(lagged-pitch)*(1+.12*i)-2*a)
def _heads(rig):
    bpy.context.view_layer.update(); pb=rig.pose.bones
    return {**{f'fore_{s}':pb['upperarm_'+s].head.copy() for s in 'lr'},**{f'hind_{s}':pb['thigh_'+s].head.copy() for s in 'lr'}}
def _win(x,a,b):
    return math.sin(math.pi*_clip((x-a)/(b-a)))**2 if b>a else 0.
def _leap_paws(tau,d):
    """Per-paw flight choreography on time since takeoff (tau, s). Every window closes before that paw's
    next gallop contact: LF at the end of flight, RF 0.066 s later, hinds before LH comes down at clip end."""
    F=LEAP.F; out={}
    for s_,land in (('l',F),('r',F+.066)):
        tuck=_win(tau,-.06,.78*land); reach=_win(tau,.45*land,land)
        out['fore_'+s_]=(d.get('fore_'+s_,Vec())+Vec((0,.10*tuck-.20*reach,.24*tuck+.05*reach)),
                         100*tuck*(1-ss(.55*land,.85*land,tau)),85*tuck*(1-ss(.5*land,.8*land,tau)))
    end=F+.12
    for s_ in 'lr':
        back=_win(tau,-.02,.40*F); fwd=_win(tau,.30*F,end)
        out['hind_'+s_]=(d.get('hind_'+s_,Vec())+Vec((0,.14*back-.26*fwd,.06*back+.13*fwd)),35*fwd+10*back,25*fwd+25*back)
    return out
def leap_pose(rig,t):
    clock,sf=_leap_clock(t); g=_leap_gait(t)
    tp=LEAP.PAUSE*GALLOP.period; tau=t-tp
    LEAP_OFF.clear()
    if tau<-.06 or tau>LEAP.F+.14:
        pose(rig,g,clock%g.period); return
    d={}
    if sf is not None:
        pose(rig,g,clock%g.period); h0=_heads(rig)
        _leap_body(rig,sf); h1=_heads(rig); d={k:h1[k]-h0[k] for k in h0}
    LEAP_OFF.update(_leap_paws(tau,d))
    pose(rig,g,clock%g.period); _leap_body(rig,sf); soft_reach(rig)
    LEAP_OFF.clear()
