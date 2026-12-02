"""Paw roll, load and joint motion for the four-beat walk."""
import math
import numpy as np
from scipy.spatial.transform import Rotation
import rig
from tuning import BALANCED_PHASES, PHASES, STANCE, WALK_DURATION, WALK_STRIDE

class RollingPaw:
    def __init__(self, name, vertices):
        self.fore = name.startswith('Fore')
        self.index = rig.indices[name]
        self.rest = rig.rest[self.index]
        self.pitch, _ = rig.PAW_PLANT[name]
        left = 1 if name.endswith('L') else -1
        belongs = (vertices[:,0]*left>0) & (vertices[:,1]<-.89)
        belongs &= vertices[:,2]*(1 if self.fore else -1)>.15
        self.sole = vertices[belongs] - self.rest
        planted = self.heights(self.pitch)
        supported = self.sole[planted<planted.min()+.014]
        order = supported[np.argsort(supported[:,2])]
        count = max(3,len(order)//8)
        self.heel = order[:count].mean(0)
        self.toe = order[-count:].mean(0)

    def heights(self, pitch):
        angle=math.radians(pitch)
        return math.cos(angle)*self.sole[:,1]-math.sin(angle)*self.sole[:,2]

    def step(self, phase, balanced=False):
        # Follow one point in the world during stance. Only swing advances it.
        lead = WALK_STRIDE * (.5*STANCE-phase)
        heel_angle, push_angle = (-8.,16.) if self.fore else (-5.,21.)
        load = 0.
        lift = 0.
        tuck = 0.
        if phase < STANCE:
            p = phase/STANCE
            heel = 1.-rig.smooth(0.,.19,p)
            push = rig.smooth(.71,1.,p)
            pitch = heel_angle*heel + push_angle*push
            load = rig.smooth(.15,.31,p)*(1.-rig.smooth(.63,.79,p))
        else:
            u = (phase-STANCE)/(1.-STANCE)
            advance = u**3*(10.+u*(-15.+6.*u))
            lead += WALK_STRIDE*advance
            lift = .061*math.sin(math.pi*u)**2
            pitch = push_angle*(1.-rig.smooth(0.,.51,u))+heel_angle*rig.smooth(.60,1.,u)
            if balanced and not self.fore:
                tuck = math.sin(math.pi*u)**2
        rotation = rig.axis_rot('x',self.pitch+pitch)
        pivot = self.heel if pitch<0. else self.toe
        roll = rig.axis_rot('x',self.pitch).apply(pivot)-rotation.apply(pivot)
        lowest = self.heights(self.pitch+pitch).min()
        # Set the lowest mesh point above the floor and keep its landing or
        # push-off point from sliding as the paw turns.
        anchor=self.rest.copy()
        anchor[1]=rig.GROUND-lowest+lift
        anchor[2]+=lead+roll[2]+(.023 if self.fore else .116 if balanced else .086)
        anchor[0]-=math.copysign(.010,self.rest[0])*tuck
        return anchor,rotation,float(load),float(lead),tuck


class Pose:
    def __init__(self):
        self.translations=rig.local.copy()
        self.local_rotation=[Rotation.identity() for _ in rig.rest]
        self.positions=np.zeros_like(rig.rest)
        self.rotations=[Rotation.identity() for _ in rig.rest]

    def sync(self, joint):
        parent=rig.parents[joint]
        offset=self.translations[joint]
        rotation=self.local_rotation[joint]
        if parent>=0:
            offset=self.positions[parent]+self.rotations[parent].apply(offset)
            rotation=self.rotations[parent]*rotation
        self.positions[joint]=offset
        self.rotations[joint]=rotation

    def rotate(self, joint, rotation):
        self.local_rotation[joint]=self.rotations[rig.parents[joint]].inv()*rotation
        self.sync(joint)

    def move(self, joint, delta):
        self.translations[joint]+=self.rotations[rig.parents[joint]].inv().apply(delta)
        self.sync(joint)


def walking_pose(time, paws, balanced=False, refined=False, *,
                 torso_drop=0., shoulder_rotation=0., rib_cage_motion=False):
    phase=time/WALK_DURATION
    turn=2*math.pi*phase
    p=Pose()
    ids=rig.indices
    p.sync(ids['Root'])
    phases=BALANCED_PHASES if balanced else PHASES
    shoulder_rock=math.sin(turn-.48)
    roll={'Pelvis':-1.9*shoulder_rock,'Spine':1.7*shoulder_rock,
          'Chest':(5.1+shoulder_rotation)*shoulder_rock,
          'Neck':-3.6*shoulder_rock,'Head':0.}
    for name,angle,yaw in [
        ('Pelvis',1.6*math.cos(2*turn),2.8*math.sin(turn)),
        ('Spine',3.+2.*math.sin(2*turn-.5),-3.9*math.sin(turn-.38)),
        ('Chest',2.5*math.cos(2*turn-.53),-1.5*math.sin(turn)),
        ('Neck',5.+1.6*math.sin(2*turn-1.1),.5*math.sin(turn)),
        ('Head',-2.5*math.sin(2*turn-.55),1.2*math.sin(turn-.48))
    ]:
        i=ids[name]
        if rib_cage_motion and name == 'Spine':
            roll[name] += 1.05*math.sin(turn-.26)
            yaw -= .70*math.sin(turn-.43)
        elif rib_cage_motion and name == 'Chest':
            # Let the motion travel through the upper back as each front paw loads.
            roll[name] += 1.70*math.sin(turn-.72)
            yaw -= 1.35*math.sin(turn-.66)
        if name=='Pelvis':
            vertical=.0035 if balanced else .011
            p.translations[i]+=[.021*math.sin(turn),.008+vertical*math.cos(2*turn-.51),-.023]
        if balanced:
            angle*=.55 if name in ('Pelvis','Spine','Chest') else .75
            p.local_rotation[i]=rig.axis_rot('y',yaw)*rig.axis_rot('x',angle)*rig.axis_rot('z',roll[name])
        else:
            p.local_rotation[i]=rig.axis_rot('y',yaw)*rig.axis_rot('x',angle)
        p.sync(i)
        if refined and name in ('Pelvis','Neck'):
            p.move(i,[0.,-.019-torso_drop,0.] if name=='Pelvis' else [0.,0.,.024])
    if balanced:
        # The neck follows the shoulder roll. Counter it at the skull so the
        # gaze stays close to a fixed point above the moving rib cage.
        head=ids['Head']
        focus=np.array([.006*math.sin(turn-.5),.126+.0045*math.cos(2*turn-.52),
                        .480+.005*math.sin(2*turn-.24)])
        if refined:
            focus+=[0.,-.020,.028]
        p.move(head,focus-p.positions[head])
        p.rotate(head,rig.axis_rot('y',.9*math.sin(turn-.51))*
                 rig.axis_rot('x',.75*math.sin(2*turn-.65))*
                 rig.axis_rot('z',.65*shoulder_rock))
    for name in ['TailBase',*(f'Tail{height}{side}{tip}' for side in 'LR' for height in ('Upper','Lower') for tip in ('','Tip'))]:
        i=ids[name]
        level=0 if name=='TailBase' else 2 if name.endswith('Tip') else 1
        side=0 if level==0 else 1 if name.removesuffix('Tip').endswith('L') else -1
        p.local_rotation[i]=rig.plume_rotation(time,level,side,'Lower' in name)
        p.sync(i)

    for name,paw in paws.items():
        side=name[-1]
        sign=1 if side=='L' else -1
        front=paw.fore
        foot_phase=(phase+phases[name])%1
        target,paw_rotation,pressure,lead,tuck=paw.step(foot_phase,balanced)
        q=lead/(WALK_STRIDE*.5*STANCE)
        if front:
            blade=ids['Scapula_'+side]
            p.local_rotation[blade]=rig.axis_rot('x',-(5.5+shoulder_rotation)*q)
            p.sync(blade)
        names=('UpperFore','LowerFore','ForePaw') if front else ('Thigh','Shin','Hock','HindPaw')
        limb=[ids[stem+'_'+side] for stem in names]
        upper=limb[0]
        p.sync(upper)
        segments=np.diff(rig.rest[limb],axis=0)
        lengths=np.linalg.norm(segments,axis=1)
        bend=math.radians((37. if front else 52.)-9.*min(1.,q*q)+3.*pressure+9.*tuck)
        reach=rig.stride_reach(lengths[0] if front else lengths[0]+lengths[2],lengths[1],bend)
        stride_glide=(.033 if front else .024)*q
        width=sign*(.015 if front else .022)
        delta=p.positions[upper]+[width,0.,stride_glide]-target
        height=math.sqrt(max(.01,reach*reach-delta[0]*delta[0]-delta[2]*delta[2]))
        if balanced and front:
            # Leave a small amount of the rib-cage roll in the loaded shoulder.
            height+=sign*.010*shoulder_rock
        pivot=blade if front else upper
        p.move(pivot,[width,height-delta[1],stride_glide])
        if front:
            p.sync(upper)
            pole=rig.axis_rot('y',sign*(5. if refined else 2.5)).apply(segments[0])
            forearm=rig.solve_chain(p.positions[upper],target,*segments,pole)
            rotations=(*forearm,paw_rotation)
        else:
            pole=rig.axis_rot('y',-sign*(2.5+5.*tuck)).apply([0.,0.,1.])
            rotations=(*rig.solve_hind_stride(p.positions[upper],target,segments,lengths,pole),paw_rotation)
        for i,rotation in zip(limb,rotations):
            p.rotate(i,rotation)
        assert np.linalg.norm(p.positions[paw.index]-target)<2e-6,(name,time)
        pad=ids[name+'Pad']
        p.sync(pad)
        p.move(pad,[0.,-rig.PAD_TRAVEL[name]*pressure,0.])
        if refined and front:
            paw.pose_knuckle(p,foot_phase)
            paw.follow_through(p, limb, foot_phase)
    return p
