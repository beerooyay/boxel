"""Web jump choreography. Keep the soles loaded until the spring releases."""
import numpy as np
from scipy.spatial.transform import Rotation
from aven_run import probe_rows
from aven_stride import hierarchy, sample_animation, smooth, swing, transform, transpose, unit, world_pose

# The game takes off on the last hind toe and lands on the first forepaw.
JUMPS = {
    'Jump_Launch': {'takeoff': .182, 'land': .572, 'heightRatio': 1},
    'Jump_Launch_Far': {'takeoff': .210, 'land': .660, 'heightRatio': .50/.38},
    'Gallop_Leap': {'takeoff': .7755, 'land': 1.1955, 'heightRatio': 1},
}


def blend_rotation(source, target, weight):
    start = Rotation.from_matrix(source)
    end = Rotation.from_matrix(target)
    delta = (start.inv() * end).as_rotvec() * weight[:, None]
    return (start * Rotation.from_rotvec(delta)).as_matrix()


def pitch_rotation(pitch):
    return Rotation.from_rotvec(np.column_stack((pitch, pitch*0, pitch*0))).as_matrix()


def sole_samples(rig, probes):
    skin = rig.json['skins'][0]
    matrices = np.array(rig.raw(skin['inverseBindMatrices'], 'f', 16)).reshape(-1,4,4).transpose(0,2,1)
    bind = dict(zip(skin['joints'], matrices))
    return [[(sample, joint, (bind[joint] @ point)[:3], weight)
             for sample, joint, point, weight in paw] for paw in probe_rows(probes, rig.names)]


def sole(positions, rotations, samples):
    points = np.zeros((len(positions), samples[-1][0]+1, 3))
    for point, joint, bind, weight in samples:
        points[:,point] += weight*(positions[:,joint]+transform(rotations[:,joint],bind))
    centre = points.mean(axis=1)
    centre[:,1] = np.sort(points[:,:,1], axis=1)[:,int(.17*points.shape[1])]
    return centre


def publish(rig, animation, times, lookup, nodes, positions, rotations, parents):
    time_accessor = rig.add(times[:,None].tolist(),'SCALAR',True)
    for node in sorted(nodes):
        parent = parents[node]
        inverse = transpose(rotations[:,parent])
        pos = transform(inverse, positions[:,node]-positions[:,parent])
        rot = Rotation.from_matrix(inverse @ rotations[:,node]).as_quat()
        signs = np.where(np.sum(rot[:-1]*rot[1:],axis=1)<0,-1,1)
        rot[1:] *= np.cumprod(signs)[:,None]
        for path, value, kind in [('rotation',rot,'VEC4'),('translation',pos,'VEC3')]:
            sampler = {'input':time_accessor,'output':rig.add(value.tolist(),kind),'interpolation':'LINEAR'}
            key = (node,path)
            if key in lookup:
                animation['samplers'][lookup[key]] = sampler
            else:
                animation['channels'].append({'sampler':len(animation['samplers']), 'target':{'node':node,'path':path}})
                animation['samplers'].append(sampler)


def solve_hinge(origin, axis, reach, upper_len, lower_len, pole):
    reach = np.clip(reach, abs(upper_len-lower_len)+.0001, upper_len+lower_len-.00001)
    along = (upper_len**2-lower_len**2+reach**2)/(2*reach)
    radius = np.sqrt(np.maximum(0,upper_len**2-along**2))
    return origin+axis*along[:,None]+pole*radius[:,None], origin+axis*reach[:,None]


def match_helper(p, r, rest_r, parents, helper, distal, active):
    parent = parents[helper]
    relative = transpose(rest_r[helper]) @ transpose(r[:,parent]) @ r[:,distal]
    half = Rotation.from_rotvec(.5*Rotation.from_matrix(relative).as_rotvec()).as_matrix()
    resolved = r[:,parent] @ rest_r[helper] @ half
    r[active,helper] = resolved[active]
    p[active,helper] = p[active,distal]


def flex_crouch(p, r, names, rest_r, parents, samples, load, running):
    # Rock the hindquarters below the upper chest without moving the front
    # paws or changing any of the spine's segment lengths.
    chest = names.index('spine_03')
    pelvis = names.index('pelvis')
    together = [pelvis]
    for joint in together:
        together.extend(i for i,parent in parents.items() if parent==joint and i!=chest)
    before_p, before_r = p.copy(), r.copy()
    rock = pitch_rotation(-(.205 if running else .19)*load)
    pivot = p[:,chest:chest+1].copy()
    p[:,together] = pivot + transform(rock[:,None],p[:,together]-pivot)
    r[:,together] = rock[:,None] @ r[:,together]
    changed = {chest,pelvis}
    metatarsal = pitch_rotation(-(.31 if running else .22)*load)
    active = load > 1e-6

    for i,side in ((0,'l'),(2,'r')):
        hip,knee,ankle,toes,hock,knuckle = [
            names.index(f'{joint}_{side}') for joint in ('thigh','calf','foot','toes','hock','toejoint')
        ]
        foot = [ankle,toes,hock,knuckle]
        # Fold the metatarsus about the toe hinge. The distal digits keep
        # their supporting orientation as the ankle moves down and back.
        pivot = before_p[:,toes:toes+1]
        p[:,foot] = pivot + transform(metatarsal[:,None],before_p[:,foot]-pivot)
        r[:,foot] = before_r[:,foot]
        r[:,ankle] = metatarsal @ r[:,ankle]
        target = sole(before_p,before_r,samples[i])
        # The controller strips baked horizontal root travel. Match the
        # incoming pad in that same space when the pelvis rocks backward.
        target[:,2] += p[:,pelvis,2]-before_p[:,pelvis,2]
        upper = p[:,knee]-p[:,hip]
        lower = transform(rock,before_p[:,ankle]-before_p[:,knee])
        # Limb lengths come from the unposed clip. Only the hinge directions
        # change when the lowering hips follow the fixed pad.
        upper_len = np.linalg.norm(upper,axis=1)
        lower_len = np.linalg.norm(lower,axis=1)
        # Recompute the small contribution of the helper weights after IK.
        for _ in range(2):
            offset = target-sole(p,r,samples[i])
            desired = p[:,ankle]+offset
            axis = unit(desired-p[:,hip])
            reach = np.linalg.norm(desired-p[:,hip],axis=1)
            pole = unit(upper-axis*np.sum(upper*axis,axis=1,keepdims=True))
            new_knee,new_ankle = solve_hinge(p[:,hip],axis,reach,upper_len,lower_len,pole)
            r[:,hip] = swing(upper,new_knee-p[:,hip]) @ (rock @ before_r[:,hip])
            r[:,knee] = swing(lower,new_ankle-new_knee) @ (rock @ before_r[:,knee])
            p[:,knee] = new_knee
            p[:,foot] += (new_ankle-p[:,ankle])[:,None]
            for helper,distal in ((hock,ankle),(knuckle,toes)):
                match_helper(p,r,rest_r,parents,helper,distal,active)
        changed.update((hip,knee,*foot))
    p[~active],r[~active] = before_p[~active],before_r[~active]
    return changed


def crouch_load(name, t):
    if name=='Jump_Start':
        return smooth((t/t[-1]-.24)/.76)
    if name=='Jump_Hold':
        return np.ones_like(t)
    if name=='Gallop_Leap':
        # Keep the rear loaded into fore release and unwind by the toe-off key.
        return smooth((t-.615)/.045)*(1-smooth((t-.699)/(JUMPS[name]['takeoff']-.699)))
    return 1-smooth((t/JUMPS[name]['takeoff']-.56)/.40)


def bake_jump_springs(rig, probes):
    nodes, names = rig.json['nodes'], rig.names
    rest_p = np.array([n.get('translation',[0,0,0]) for n in nodes])
    rest_r = Rotation.from_quat([n.get('rotation',[0,0,0,1]) for n in nodes]).as_matrix()
    order, parents = hierarchy(nodes)
    idx = names.index
    pelvis = idx('pelvis')
    def subtree(joint):
        return [joint] + [descendant for child in nodes[joint].get('children', [])
                          for descendant in subtree(child)]
    descendants = subtree(pelvis)
    withers = idx('spine_01')
    upper_body = subtree(withers)
    samples = sole_samples(rig, probes)
    idle = next(a for a in rig.json['animations'] if a['name']=='Idle')
    ip, ir, _, _ = sample_animation(rig,idle,rest_p,rest_r)
    stand_p, stand_r = world_pose(ip[:1],ir[:1],order,parents)
    for animation in rig.json['animations']:
        name = animation['name']
        if name not in JUMPS and name not in ('Jump_Start','Jump_Hold'):
            continue
        lp, lr, t, lookup = sample_animation(rig,animation,rest_p,rest_r,rate=120)
        p,r = world_pose(lp,lr,order,parents)
        if name in ('Jump_Start','Jump_Hold'):
            changed = flex_crouch(p,r,names,rest_r,parents,samples,crouch_load(name,t),False)
            publish(rig,animation,t,lookup,changed,p,r,parents)
            continue
        before_p,before_r = p.copy(),r.copy()
        takeoff, landing = [JUMPS[name][k] for k in ('takeoff','land')]
        run = name=='Gallop_Leap'
        start = .595 if run else 0.
        cycle = (t-start)/(takeoff-start)
        # Forelegs straighten and release before the hips drive upward. The
        # pelvis is kept below the rear legs' straight-line reach at release.
        push = smooth(cycle/.18)*(1-smooth((t-takeoff)/.09))
        crouch_height = np.interp(start,t,before_p[:,pelvis,1])
        pelvis_height = (crouch_height-.032*smooth(cycle/.43)
                         + (.115 if run else .305)*smooth((cycle-.45)/.55))
        delta = (pelvis_height-before_p[:,pelvis,1])*push
        p[:,descendants,1] += delta[:,None]
        # Bring the shoulder girdle down over the forepaws on the running
        # approach. Rotate a spine joint so the chest skin moves with it.
        brace = (.44 if run else .035)*smooth(cycle/.16)*(1-smooth((cycle-.46)/.30))
        bend = pitch_rotation(brace)
        pivot = p[:,withers:withers+1].copy()
        p[:,upper_body] = pivot+transform(bend[:,None],p[:,upper_body]-pivot)
        r[:,upper_body] = bend[:,None] @ r[:,upper_body]
        changed = {pelvis,withers}
        # These paths use the same model space as the browser after it removes
        # the standing jump clips' baked horizontal root travel.
        root_depth = before_p[:,pelvis,2]-rest_p[pelvis,2]
        for i,(side,fore) in enumerate((('l',False),('l',True),('r',False),('r',True))):
            group = ('upperarm','lowerarm','hand','fingers','wrist','knuckle') if fore else (
                'thigh','calf','foot','toes','hock','toejoint')
            upper,hinge,ankle,toe,ankle_helper,toe_helper = [idx(bone+'_'+side) for bone in group]
            source = sole(before_p,before_r,samples[i])
            anchor = np.array([np.interp(start,t,source[:,k]-(root_depth if k==2 else 0))
                               for k in range(3)])
            target = source.copy()
            target[:,0] = anchor[0]
            # Hind pads stay in place through the final toe roll. The forefeet
            # stay down during the brace and clear before the full rear push.
            if fore:
                release = .52 + (.025 if side=='l' else -.025)
                ground_height = .004 if run else anchor[1]
                target[:,1] = ground_height + (.30 if run else .42)*smooth((cycle-release)/(.98-release))
                travel = .065*smooth((cycle-release)/(.98-release))-.085*smooth((cycle-.71)/.29)
                if run:
                    travel -= .24*smooth(cycle/.6)
            else:
                target[:,1] = min(.008,anchor[1]) + .021*smooth((cycle-.96)/.11)
                if run:
                    # Ease into the final contact at sprint speed so the pad
                    # doesn't start sliding forward while the hock extends.
                    seconds = np.clip(t-(takeoff-.085),0,.085)
                    swept = seconds-.012*(1-np.exp(-seconds/.012))
                    travel = -.05*smooth(cycle/.6)-4.2*swept
                else:
                    travel = -.018*smooth(cycle)
            target[:,2] = anchor[2] + travel + root_depth
            old_ankle = p[:,ankle].copy()
            ankle_pitch = (np.radians(52)*smooth((cycle-.66)/.34) if fore else
                           np.radians(31)*smooth((cycle-.48)/.52))
            toe_pitch = (np.radians(32)*smooth((cycle-.66)/.34) if fore else
                         np.radians(17)*smooth((cycle-.57)/.43))
            air = (smooth((t-takeoff)/.06)*(1-smooth((t-(landing-.01))/.07))) if not fore else np.zeros_like(t)
            # Reduce twist on the curled hind paws during flight. Releasing
            # this layer at the catch keeps the recorded landing poses.
            weight = np.maximum(push,.83*air)
            if not fore:
                airborne_pitch = np.radians(33+21*smooth((t-takeoff)/.16)-32*smooth((t-takeoff-.16)/.17))
                ankle_pitch = ankle_pitch*(1-air)+airborne_pitch*air
                toe_pitch = toe_pitch*(1-air)+airborne_pitch*.67*air
            turn = pitch_rotation(ankle_pitch)
            toe_turn = pitch_rotation(toe_pitch)
            for bone in (ankle,toe,ankle_helper,toe_helper):
                rotation = toe_turn if bone in (toe,toe_helper) else turn
                reference = rotation @ stand_r[0,bone]
                r[:,bone] = blend_rotation(before_r[:,bone],reference,weight)
                planted_offset = transform(turn,stand_p[0,bone]-stand_p[0,ankle])
                old_offset = before_p[:,bone]-before_p[:,ankle]
                if bone in (toe,toe_helper):
                    # Reorient the metatarsus itself and keep the knuckle
                    # attached at its own pivot, so the fur cannot shear off it.
                    rest_axis = transpose(stand_r[0,ankle]) @ (stand_p[0,bone]-stand_p[0,ankle])
                    attached = transform(r[:,ankle],rest_axis)
                    axis = unit(old_offset*(1-weight[:,None])+attached*weight[:,None])
                    length = np.linalg.norm(old_offset,axis=1,keepdims=True)
                    p[:,bone] = old_ankle + axis*length
                else:
                    p[:,bone] = old_ankle + old_offset*(1-weight[:,None])+planted_offset*weight[:,None]
            # During the flight keep the authored depth/height of each rear
            # ankle. Only the shape of its foot and the reachable knee bend change.
            correction = (target-sole(p,r,samples[i]))*push[:,None]
            desired = old_ankle+correction
            hip,knee = p[:,upper],p[:,hinge].copy()
            upper_vec, lower_vec = knee-hip,old_ankle-knee
            upper_len,lower_len = np.linalg.norm(upper_vec,axis=1),np.linalg.norm(lower_vec,axis=1)
            axis = unit(desired-hip)
            distance = np.linalg.norm(desired-hip,axis=1)
            limiting_angle = np.radians(155 if fore else 150)
            limb_limit = np.sqrt(upper_len**2+lower_len**2-2*upper_len*lower_len*np.cos(limiting_angle))
            softened = limb_limit-.006*np.logaddexp(0.,(limb_limit-distance)/.006)
            reach = distance+(softened-distance)*weight
            prefer = np.array([.22 if side=='l' else -.22,0.,-1. if fore else 1.])
            pole = unit(upper_vec-axis*np.sum(upper_vec*axis,axis=1,keepdims=True))
            natural = unit(prefer-axis*np.sum(prefer*axis,axis=1,keepdims=True))
            pole = unit(pole*(1-weight[:,None])+natural*weight[:,None])
            new_knee,new_ankle = solve_hinge(hip,axis,reach,upper_len,lower_len,pole)
            active = weight>1e-6
            new_knee[~active] = knee[~active]
            new_ankle[~active] = old_ankle[~active]
            p[:,hinge] = new_knee
            r[:,upper] = swing(upper_vec,new_knee-hip) @ r[:,upper]
            r[:,hinge] = swing(lower_vec,new_ankle-new_knee) @ r[:,hinge]
            for bone in (ankle,toe,ankle_helper,toe_helper):
                p[:,bone] += new_ankle-old_ankle
            for helper,distal in [(ankle_helper,ankle),(toe_helper,toe)]:
                match_helper(p,r,rest_r,parents,helper,distal,active)
            changed.update((upper,hinge,ankle,toe,ankle_helper,toe_helper))
        changed.update(flex_crouch(p,r,names,rest_r,parents,samples,crouch_load(name,t),run))
        publish(rig,animation,t,lookup,changed,p,r,parents)
