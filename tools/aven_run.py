"""Build Aven's running clips around continuous sole paths."""
import struct
import numpy as np
from scipy.spatial.transform import Rotation
from aven_stride import hierarchy, sample_animation, smooth, swing, transform, transpose, unit, world_pose

# LH, LF, RH, RF. The pose and the controller use the same events.
RUN = {
    'Trot': ((0., .5, .5, 0.), (.48, .52, .48, .52), .126),
    'Canter': ((0., .31, .25, .69), (.35, .38, .36, .33), .12),
    'Bound': ((0., .49, .13, .64), (.30, .30, .30, .27), .15),
}

def probe_rows(blob, names):
    cursor=4
    def number():
        nonlocal cursor
        value,=struct.unpack_from('<I',blob,cursor)
        cursor+=4
        return value
    rows=[]
    for _ in range(4):
        influences=[]
        for sample in range(number()):
            for _ in range(number()):
                name=blob[cursor:cursor+32].split(b'\0',1)[0].decode()
                cursor+=32
                x,z,y,w=struct.unpack_from('<4f',blob,cursor)
                cursor+=16
                influences.append((sample,names.index(name),np.array([x,y,z,100.])/100,w))
        rows.append(influences)
    return rows

def path(phase, contact, duty, stride, lift, fore, side):
    phase=(phase-contact)%1
    u=np.clip((phase-duty)/(1-duty),0,1)
    advance=np.where(phase<duty,0,smooth(u))
    depth=stride*(duty/2-phase+advance)
    swing_height=np.sin(np.pi*u)**2
    return np.column_stack((np.full_like(phase,side*(.206 if fore else .21)),
                            .004+lift*swing_height, (.46 if fore else -.33)+depth)), (.42 if fore else .24)*swing_height

def bake_running_soles(rig, probes, profiles):
    nodes,names=rig.json['nodes'],rig.names
    rest=np.array([n.get('translation',[0,0,0]) for n in nodes])
    rest_r=Rotation.from_quat([n.get('rotation',[0,0,0,1]) for n in nodes]).as_matrix()
    order,parents=hierarchy(nodes)
    idx=names.index
    skin=rig.json['skins'][0]
    inverses=np.array(rig.raw(skin['inverseBindMatrices'],'f',16)).reshape(-1,4,4).transpose(0,2,1)
    probes=probe_rows(probes,names)
    transformed=[[(sample,joint,(inverses[skin['joints'].index(joint)]@point)[:3],w)
                  for sample,joint,point,w in paw] for paw in probes]
    idle=next(a for a in rig.json['animations'] if a['name']=='Idle')
    ip,ir,_,_=sample_animation(rig,idle,rest,rest_r)
    stand_p,stand_r=world_pose(ip[:1],ir[:1],order,parents)
    for anim in rig.json['animations']:
        name=anim['name']
        if name not in RUN:
            continue
        lp,lr,t,lookup=sample_animation(rig,anim,rest,rest_r,rate=90)
        positions,rotations=world_pose(lp,lr,order,parents)
        contact,duty,lift=RUN[name]
        keys=rig.add(t[:,None].tolist(),'SCALAR',True)
        for paw,(side,fore) in enumerate((('l',False),('l',True),('r',False),('r',True))):
            sockets=('scapula','upperarm','lowerarm','hand','fingers','wrist','knuckle') if fore else (
                'pelvis','thigh','calf','foot','toes','hock','toejoint')
            blade,socket,hinge,ankle,toe,helper,toe_helper=[idx(n if n=='pelvis' else n+'_'+side) for n in sockets]
            target,pitch=path(t/t[-1],contact[paw],duty[paw],profiles[name]['stride'],lift,fore,1 if side=='l' else -1)
            rotate=Rotation.from_rotvec(np.column_stack((pitch,pitch*0,pitch*0))).as_matrix()
            ribs=positions[:,socket].copy()
            old_elbow=positions[:,hinge].copy()
            old_ankle=positions[:,ankle].copy()
            old_upper=old_elbow-ribs
            old_lower=old_ankle-old_elbow
            a=np.linalg.norm(old_upper,axis=1)
            b=np.linalg.norm(old_lower,axis=1)
            for bone in [ankle,toe,helper,toe_helper]:
                positions[:,bone]=old_ankle+transform(rotate,stand_p[0,bone]-stand_p[0,ankle])
                rotations[:,bone]=rotate@stand_r[0,bone]
            samples=transformed[paw]
            points=np.zeros((len(t),samples[-1][0]+1,3))
            for point,bone,bind,w in samples:
                points[:,point]+=w*(positions[:,bone]+transform(rotations[:,bone],bind))
            sole=np.mean(points,axis=1)
            sole[:,1]=np.sort(points[:,:,1],axis=1)[:,int(.17*points.shape[1])]
            desired=old_ankle+target-sole
            if fore:
                # Allow a little scapular yield at full reach so the upper arm
                # doesn't shear forward or lock straight against the ribs.
                max_reach=np.sqrt(a*a+b*b-2*a*b*np.cos(np.radians(153)))
                xz=(desired-ribs)[:,[0,2]]
                max_y=desired[:,1]+np.sqrt(np.maximum(0,max_reach**2-np.sum(xz*xz,axis=1)))
                offset = ribs[:,1]-max_y
                lower = .008*(np.logaddexp(0.,offset/.008)-np.logaddexp(0.,(offset-.041)/.008))
                ribs[:,1]-=lower
                positions[:,blade,1]-=lower
                positions[:,socket]=ribs
            axis=unit(desired-ribs)
            distance=np.linalg.norm(desired-ribs,axis=1)
            limit=max_reach if fore else a+b-.005
            reach=limit-.003*np.logaddexp(0.,(limit-distance)/.003)
            reach=np.maximum(abs(a-b)+.002,reach)
            along=(a*a-b*b+reach**2)/(2*reach)
            radius=np.sqrt(np.maximum(0,a*a-along**2))
            # Prefer the natural backward elbow and forward stifle even where
            # the source clip crosses the hinge plane during recovery.
            pole=np.broadcast_to([.22 if side=='l' else -.22,0.,-1. if fore else 1.],old_upper.shape).copy()
            pole=unit(pole-axis*np.sum(pole*axis,axis=1,keepdims=True))
            knee=ribs+axis*along[:,None]+pole*radius[:,None]
            goal=ribs+axis*reach[:,None]
            upper_swing=swing(old_upper,knee-ribs)
            lower_swing=swing(old_lower,goal-knee)
            rotations[:,socket]=upper_swing@rotations[:,socket]
            rotations[:,hinge]=lower_swing@rotations[:,hinge]
            positions[:,hinge]=knee
            for bone in [ankle,toe,helper,toe_helper]:
                positions[:,bone]+=goal-old_ankle
            # Helpers blend around the same distal pivot, as on the rig.
            for bone,distal in [(helper,ankle),(toe_helper,toe)]:
                parent=parents[bone]
                delta=transpose(rest_r[bone]) @ transpose(rotations[:,parent]) @ rotations[:,distal]
                half=Rotation.from_rotvec(.5*Rotation.from_matrix(delta).as_rotvec()).as_matrix()
                rotations[:,bone]=rotations[:,parent]@rest_r[bone]@half
            for bone in (blade,socket,hinge,ankle,toe,helper,toe_helper) if fore else (socket,hinge,ankle,toe,helper,toe_helper):
                parent=parents[bone]
                value=transform(transpose(rotations[:,parent]),positions[:,bone]-positions[:,parent])
                rotation=Rotation.from_matrix(transpose(rotations[:,parent])@rotations[:,bone]).as_quat()
                signs=np.where(np.sum(rotation[:-1]*rotation[1:],axis=1)<0,-1,1)
                rotation[1:]*=np.cumprod(signs)[:,None]
                for prop,data,kind in [('rotation',rotation,'VEC4'),('translation',value,'VEC3')]:
                    output=rig.add(data.tolist(),kind)
                    sampler={'input':keys,'output':output,'interpolation':'LINEAR'}
                    if (bone,prop) in lookup:
                        anim['samplers'][lookup[bone,prop]]=sampler
                    else:
                        anim['channels'].append({'sampler':len(anim['samplers']),'target':{'node':bone,'path':prop}})
                        anim['samplers'].append(sampler)
