"""Fit the two-tailed Bracken sculpt and author an alert idle and ground walk."""
from pathlib import Path
import argparse
import json
import math
import struct
import numpy as np
from scipy.spatial.transform import Rotation

from gltf import Glb, clip
from scapula import blend_forequarters
from walk import Pose
from axial_motion import stride_yaw
import rig

TAU = 2 * math.pi
PERIOD = 1.50
STRIDE = .70
STANCE = .63
FLOOR = -.557733
PAW_PHASES = {'HindPaw_L': 0., 'ForePaw_L': .78, 'HindPaw_R': .5, 'ForePaw_R': .28}
TAILS = {
    'UpperTail': [(0., .137, -.073), (0., .294, -.169), (0., .436, -.292), (0., .492, -.485),
                  (0., .451, -.698), (0., .365, -.800), (0., .245, -.941)],
    'LowerTail': [(0., .088, -.093), (0., .119, -.217), (0., .192, -.386), (0., .184, -.548),
                  (0., .104, -.663), (0., -.046, -.725), (0., -.203, -.663)],
}


def read_sculpt(path):
    with path.open('rb') as stream:
        magic, version, length, json_size, kind = struct.unpack('<4sIIII', stream.read(20))
        assert (magic, version, kind) == (b'glTF', 2, 0x4e4f534a)
        model = Glb.__new__(Glb)
        model.doc = json.loads(stream.read(json_size))
        size, kind = struct.unpack('<II', stream.read(8))
        assert kind == 0x004e4942
        model.buf = bytearray(stream.read(size))
        assert stream.tell() == length
    assert len(model.doc['nodes']) == 1 and not model.doc.get('skins')
    return model


def attach_skeleton(model):
    names = []
    parents = []
    points = []
    def joint(name, parent, position):
        parents.append(names.index(parent) if parent else -1)
        names.append(name)
        points.append(position)

    joint('Root', None, (0., 0., 0.))
    joint('Pelvis', 'Root', (0., .077, .069))
    joint('Spine', 'Pelvis', (0., .091, .303))
    joint('Chest', 'Spine', (0., .080, .524))
    joint('Neck', 'Chest', (0., .157, .649))
    joint('Head', 'Neck', (0., .295, .742))
    joint('TailBase', 'Pelvis', (0., .120, -.022))
    for tail, centers in TAILS.items():
        parent = 'TailBase'
        for i, position in enumerate(centers[:-1]):
            name = f'{tail}{i + 1}'
            joint(name, parent, position)
            parent = name
    for side, sign in [('L', 1.), ('R', -1.)]:
        joint('Ear_'+side, 'Head', (sign*.085, .364, .734))
        parent = 'Chest'
        for name, point in (
            ('Scapula', (.082, .105, .466)), ('UpperFore', (.098, .018, .544)),
            ('LowerFore', (.085, -.142, .495)), ('Carpus', (.088, -.386, .536)),
            ('ForePaw', (.082, -.500, .580)),
        ):
            full = name+'_'+side
            joint(full, parent, (sign*point[0], point[1], point[2]))
            parent = full
        parent = 'Pelvis'
        for name, point in (
            ('Thigh', (.109, .027, .056)), ('Shin', (.096, -.142, .044)),
            ('Hock', (.096, -.312, -.096)), ('HindPaw', (.100, -.498, -.060)),
        ):
            full = name+'_'+side
            joint(full, parent, (sign*point[0], point[1], point[2]))
            parent = full

    rig.rest = np.asarray(points)
    rig.local = np.array([v - rig.rest[p] if p >= 0 else v for p, v in zip(parents, rig.rest)])
    rig.joint_names = names
    rig.parents = parents
    rig.indices = {name: i for i, name in enumerate(names)}
    nodes = model.doc['nodes']
    if 'matrix' in nodes[0]:
        assert np.array_equal(nodes[0].pop('matrix'), np.eye(4).ravel())
    nodes[0].update(name='Bracken', skin=0)
    for i, name in enumerate(names):
        node = {'name': name, 'translation': list(rig.local[i])}
        desc = [k+1 for k,p in enumerate(parents) if p == i]
        if desc: node['children'] = desc
        nodes.append(node)
    model.doc['scenes'][0]['nodes'].append(1)
    inv = np.tile(np.eye(4,dtype='f4'), (len(names), 1, 1))
    inv[:,3,:3] = -rig.rest
    index = model.attr(inv, 'MAT4', 5126)
    model.doc['skins'] = [{
        'name': 'BrackenSkeleton', 'inverseBindMatrices': index, 'skeleton': 1,
        'joints': list(range(1,len(nodes))),
    }]


def skin_points(points):
    x, y, z = points.T
    ix = rig.indices
    s = rig.smooth
    weight = np.zeros((len(points),len(ix)))
    tail_distances = []
    tail_amounts = []
    for centers in TAILS.values():
        centers = np.asarray(centers)
        start, step = centers[:-1], np.diff(centers,axis=0)
        delta = points[:,None,:] - start
        t = np.clip(np.einsum('nki,ki->nk',delta,step)/np.sum(step*step,axis=1),0.,1.)
        nearest = start + t[:,:,None]*step
        distance = np.sum((points[:,None,:]-nearest)**2,axis=2)
        nearest_segment = distance.argmin(axis=1)
        n = np.arange(len(points))
        arc = nearest_segment + t[n,nearest_segment]
        tail_distances.append(distance[n,nearest_segment])
        tail_amounts.append(arc)
    upper_dist, lower_dist = tail_distances
    upper = s(-.007,.007,lower_dist-upper_dist)
    tail_mask = s(.028,.160,-z+.37*(y-.09))*s(-.254,-.150,y)
    # The low armored tip still belongs entirely to its chain.
    tail_mask = np.maximum(tail_mask,s(.29,.49,-z))
    shared = tail_mask*(1.-s(.055,.185,-z))
    weight[:,ix['TailBase']] = shared
    for tail, branch, arc in zip(TAILS, (upper,1-upper), tail_amounts):
        share = (tail_mask-shared)*branch
        portion = np.ones(len(points))
        for i in range(1,7):
            onward = 1.-s(i-.24,i+.40,arc) if i<6 else np.ones(len(points))
            if i<6:
                weight[:,ix[f'{tail}{i}']] = share*portion*onward
                portion *= 1.-onward
            else:
                weight[:,ix[f'{tail}{i}']] = share*portion

    residual = 1.-tail_mask
    fore = s(.25,.38,z)
    x_side = s(-.028,.028,x)
    outer = s(.018,.093,abs(x))
    fore_leg = residual*fore*(1.-s(-.198,-.011,y+.072*(1.-outer)))
    hind_leg = residual*(1.-fore)*(1.-s(-.218,.012,y+.065*(1.-outer)))
    for side, side_amount in [('L',x_side),('R',1.-x_side)]:
        f = fore_leg*side_amount
        h = hind_leg*side_amount
        for share, links, heights in [
            (f, ('UpperFore','LowerFore','Carpus','ForePaw'),
                ((-.222,-.097),(-.436,-.351),(-.518,-.466))),
            (h, ('Thigh','Shin','Hock','HindPaw'),
                ((-.209,-.115),(-.362,-.263),(-.522,-.472))),
        ]:
            lower = np.ones(len(points))
            for link,(low,high) in zip(links,heights):
                above = s(low,high,y)
                weight[:,ix[link+'_'+side]] = share*lower*above
                lower *= 1.-above
            weight[:,ix[links[-1]+'_'+side]] = share*lower

    axial = np.maximum(0., residual-fore_leg-hind_leg)
    head = np.maximum(s(.233,.343,y)*s(.635,.705,z), s(.753,.82,z)*s(.164,.245,y))
    neck = s(.025,.200,y)*s(.490,.615,z)
    front = s(.29,.53,z)
    rear = 1.-s(.125,.365,z)
    earn = head * s(.356,.444,y)* s(.057,.118,abs(x)) * s(.650,.716,z)
    weight[:,ix['Ear_L']] = axial*earn*x_side
    weight[:,ix['Ear_R']] = axial*earn*(1.-x_side)
    weight[:,ix['Head']] = axial*(head-earn)
    left = axial*(1.-head)
    weight[:,ix['Neck']] = left*neck
    left *= 1.-neck
    weight[:,ix['Pelvis']] = left*rear
    weight[:,ix['Spine']] = left*(1.-rear)*(1.-front)
    weight[:,ix['Chest']] = left*(1.-rear)*front
    blend_forequarters(points, weight)
    joints = np.argsort(-weight, axis=1, kind='stable')[:,:4]
    vals = np.take_along_axis(weight,joints,axis=1)
    vals = np.rint(255*vals/vals.sum(axis=1,keepdims=True)).astype(np.int16)
    vals[:,0] += 255-vals.sum(1)
    assert np.all(vals.sum(1) == 255) and (vals>=0).all()
    return joints.astype('u1'), vals.astype('u1')


def attach_skin(model, points):
    joints = np.empty((len(points),4),dtype='u1')
    weights = np.empty_like(joints)
    for i in range(0,len(points),16384):
        sl = slice(i,i+16384)
        joints[sl], weights[sl] = skin_points(points[sl])
    attrs = model.doc['meshes'][0]['primitives'][0]['attributes']
    attrs['JOINTS_0'] = model.attr(joints,'VEC4',5121,target=34962)
    attrs['WEIGHTS_0'] = model.attr(weights,'VEC4',5121,True,34962)


class Paw:
    def __init__(self, name, points):
        self.name = name
        self.front = name.startswith('Fore')
        self.side = name[-1]
        self.sign = 1 if self.side=='L' else -1
        part = ('UpperFore','LowerFore','Carpus','ForePaw') if self.front else ('Thigh','Shin','Hock','HindPaw')
        self.chain = [rig.indices[n+'_'+self.side] for n in part]
        self.rest = rig.rest[self.chain[-1]]
        self.segments = np.diff(rig.rest[self.chain],axis=0)
        q = points[(points[:,0]*self.sign>0)&(points[:,1]<FLOOR+.039)&
                   ((points[:,2]>.33) if self.front else (points[:,2]<.20))]
        assert len(q) > 50
        self.sole = q-self.rest
        bottom = q[np.argsort(q[:,1])[:max(40,len(q)//4)]]
        bottom = bottom[np.argsort(bottom[:,2])]
        width = max(4,len(bottom)//8)
        self.heel = bottom[:width].mean(0)-self.rest
        self.toe = bottom[-width:].mean(0)-self.rest

    def target(self, phase, strength):
        f = (phase + PAW_PHASES[self.name]) % 1.
        lead = STRIDE * (.5*STANCE-f)
        height, pitch = 0., 0.
        if f < STANCE:
            q = f/STANCE
            pitch = 10.*rig.smooth(.68,1.,q)-5.*(1.-rig.smooth(0,.24,q))
        else:
            u = (f-STANCE)/(1-STANCE)
            lead += STRIDE*u**3*(10.+u*(-15.+6.*u))
            height = (.052 if self.front else .069)*math.sin(math.pi*u)**2
            pitch = 10.*(1.-rig.smooth(0,.67,u))-5.*rig.smooth(.60,1.,u)
            if self.front: pitch += 8.*math.sin(math.pi*u)**2
        rot = rig.axis_rot('x',pitch*strength)
        pivot = self.toe if pitch>0 else self.heel
        roll = pivot-rot.apply(pivot)
        sole = rot.as_matrix()[1]
        result = self.rest.copy()
        result[1] = FLOOR - np.einsum('i,ni->n',sole,self.sole).min() + strength*height
        result[2] += strength*lead + roll[2]
        return result, rot, f

    def fit(self, pose, phase, strength):
        upper, lower, hock, paw = self.chain
        attachment = rig.parents[upper]
        target, rotation, f = self.target(phase,strength)
        if self.front:
            forward = target[2] - self.rest[2]
            swing = 0. if f < STANCE else math.sin(math.pi*(f-STANCE)/(1.-STANCE))**2
            load = math.sin(math.pi*f/STANCE)**2 if f < STANCE else 0.
            pose.local_rotation[attachment] = (rig.axis_rot('x', -48.*forward - 5.*strength*swing) *
                                                rig.axis_rot('z', self.sign*3.*strength*load))
            pose.translations[attachment] += [0., strength*(.020*swing-.006*load), .21*forward]
            pose.sync(attachment)
        pose.sync(upper)
        extra = rig.axis_rot('x',(-9. if self.front else 5.)*strength*math.sin(TAU*(f-STANCE)) )
        third = extra.apply(self.segments[2])
        middle_target = target - third
        start = pose.positions[upper]
        if self.front:
            # Lift the shoulder as the paw folds, so the elbow can stay clear
            # of the brisket while the wrist keeps its existing ground path.
            a, b = np.linalg.norm(self.segments[:2],axis=1)
            reach = rig.stride_reach(a, b, math.radians(58.))
            lateral = np.linalg.norm((middle_target-start)[[0,2]])
            rise = middle_target[1]-start[1] + math.sqrt(max(0.,reach**2-lateral**2))
            pose.move(attachment, [0., .038*strength*rig.smooth(-.015,.047,rise), 0.])
            pose.sync(upper)
            start = pose.positions[upper]
        delta = middle_target-start
        a,b = np.linalg.norm(self.segments[:2],axis=1)
        length = np.linalg.norm(delta)
        limit = rig.stride_reach(a,b,math.radians(12.))
        if length>limit-.011:
            excess=length-limit
            push=excess if excess>=.011 else (excess+.011)**2/.044
            # The scapula and the top of the thigh can glide while the two linked bones remain fixed.
            pose.move(attachment if self.front else upper, delta*push/length)
            pose.sync(upper)
            start = pose.positions[upper]
        pole = np.array([self.sign*.06,-.08,-1. if self.front else 1.])
        first,second = rig.solve_chain(start,middle_target,*self.segments[:2],pole)
        pose.rotate(upper,first)
        pose.rotate(lower,second)
        pose.rotate(hock,extra)
        pose.rotate(paw,rotation)
        assert np.linalg.norm(pose.positions[paw]-target)<1e-5


def bracken_pose(time, phase, stride, paws, alert=0.):
    p = Pose()
    ids = rig.indices
    cycle = TAU*phase
    breath = (1.-stride)*math.sin(time*2.1)+stride*math.sin(cycle)
    sway = math.sin(cycle-.4)
    p.translations[ids['Pelvis']] += [stride*.010*sway,-.021-stride*(.023+.010*math.sin(2*cycle+.5)),0.]
    idle = 1.-stride
    wake = alert * math.sin(min(1., alert)*math.pi*.65)
    angles = {
        'Pelvis': (stride*(2.4*math.sin(cycle-.6)),stride*1.9*sway),
        'Spine': (stride*(1.+1.7*math.sin(cycle+.3)),stride*-1.4*sway),
        'Chest': (.8*breath-stride*1.5*math.sin(cycle),stride*2.1*sway),
        'Neck': (-1.6*breath + wake*-4.2,wake*8.0+stride*1.3*sway),
        'Head': (idle*(1.1*breath) + stride*1.5*math.sin(cycle+.3),wake*8.+stride*1.7*math.sin(cycle-.52)),
    }
    gait_yaw=stride_yaw(cycle,stride)
    for name in ('Root','Pelvis','Spine','Chest','Neck','Head','TailBase'):
        i=ids[name]
        pitch,yaw=angles.get(name,(0.,0.))
        if name in gait_yaw:
            yaw=gait_yaw[name]+(8.*wake if name in ('Head','Neck') else 0.)
        p.local_rotation[i]=rig.axis_rot('y',yaw)*rig.axis_rot('x',pitch)
        p.sync(i)
    for side, sign in [('L',1.),('R',-1.)]:
        ear=ids['Ear_'+side]
        twitch=idle*math.sin(TAU*time/2.8+.65*sign)+stride*math.sin(cycle+.65*sign)
        p.local_rotation[ear]=rig.axis_rot('z',sign*(4.*wake+2.2*twitch))*rig.axis_rot('y',sign*(2.*twitch+4.*wake))
        p.sync(ear)
    for tail, bottom in [('UpperTail',False),('LowerTail',True)]:
        for n in range(1,7):
            i=ids[f'{tail}{n}']
            lag=n*.36+(.46 if bottom else 0.)
            wave=cycle-lag
            idle_wave=.57*time-.58*n+(1.6 if bottom else 0.)
            wx=idle*1.10*math.sin(idle_wave)+stride*(2.1 if bottom else 1.5)*math.sin(wave)
            wy=idle*1.25*math.cos(idle_wave)+stride*(2.8 if bottom else 2.)*math.cos(wave)
            w=.58 if n>=5 else 1.
            p.local_rotation[i]=rig.axis_rot('y',wy*w)*rig.axis_rot('x',wx*w)
            p.sync(i)
    for paw in paws:
        paw.fit(p,phase,stride)
    return p


def run(source, target):
    model = read_sculpt(source)
    points = model.read(model.doc['meshes'][0]['primitives'][0]['attributes']['POSITION'])
    attach_skeleton(model)
    attach_skin(model,points)
    paws=[Paw(name,points) for name in PAW_PHASES]
    model.doc['animations']=[]
    at=np.linspace(0.,4.,241)
    idle= [bracken_pose(t,0.,0.,paws,rig.smooth(.64,1.28,t)*(1.-rig.smooth(2.83,3.50,t))) for t in at]
    clip(model,'Listen',at.astype('f4'),idle,rig.local)
    at=np.linspace(0.,PERIOD,91)
    walk=[bracken_pose(t,t/PERIOD,1.,paws) for t in at]
    clip(model,'MeasuredWalk',at.astype('f4'),walk,rig.local)
    # A scripted take for checking the transition, posture, and weighted tail motion.
    at=np.linspace(0.,9.,541)
    strength=rig.smooth(.98,2.00,at)*(1.-rig.smooth(6.78,7.96,at))
    distance=np.r_[0.,np.cumsum((strength[:-1]+strength[1:])*.5)*(STRIDE/PERIOD)/60.]
    phases=distance/STRIDE
    poses=[bracken_pose(t,f,float(v),paws,float(rig.smooth(.45,.96,t)*(1.-rig.smooth(1.44,2.,t))+
          rig.smooth(7.67,8.22,t))) for t,f,v in zip(at,phases,strength)]
    clip(model,'FirstSteps',at.astype('f4'),poses,rig.local)
    for name, d in [('Listen',4.),('MeasuredWalk',PERIOD),('FirstSteps',9.)]:
        a=next(x for x in model.doc['animations'] if x['name']==name)
        a['extras']={'cycle_s':d,'ground_offset_m':-FLOOR}
        if name=='MeasuredWalk':
            a['extras'].update(stride_m=STRIDE,stance_fraction=STANCE,paw_phases=PAW_PHASES)
    model.save(target)
    target.with_name('BrackenFirstSteps.json').write_text(json.dumps({'distance_m':distance.tolist(),'fps':60},separators=(',',':')))
    print(f'{target}: {len(points):,} vertices, {len(rig.rest)} joints, 3 motions, first steps {distance[-1]:.3f} m')


if __name__=='__main__':
    arg=argparse.ArgumentParser(description=__doc__)
    arg.add_argument('source',type=Path)
    arg.add_argument('target',type=Path)
    opt=arg.parse_args()
    run(opt.source,opt.target)
