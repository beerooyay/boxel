"""Bake Aven's longer ground stride into the web skin. All distances are metres."""
import numpy as np
from scipy.spatial.transform import Rotation, Slerp

# Original metre-per-cycle values, and the retargeted values used by the game clock.
STRIDES = {'Walk': (.79, 1.04), 'Trot': (1.16, 1.44),
           'Canter': (1.43639, 1.65), 'Bound': (1.67, 1.96)}


def smooth(t):
    t = np.clip(t, 0, 1)
    return t**3 * (10 + t * (-15 + 6*t))


def extra_reach(clip, phase, duration):
    def gain(name):
        original, longer = STRIDES[name]
        return longer / original - 1

    if clip in STRIDES:
        return np.full_like(phase, gain(clip))
    # The ramp's existing paw displacement already rises/dies with the step.
    if clip in ('Walk_Start', 'Walk_Stop'):
        return np.full_like(phase, gain('Walk'))
    if clip in ('Walk_To_Trot', 'Trot_To_Walk'):
        start, end = clip.split('_To_')
        return gain(start) + (gain(end) - gain(start)) * smooth(phase)
    if clip == 'Gallop_Leap':
        t = phase * duration
        return gain('Bound') * (1 - smooth((t-.47)/.30) + smooth((t-1.20)/.24))
    return np.zeros_like(phase)


def transpose(r):
    return r.swapaxes(-1, -2)


def transform(r, v):
    return (r @ v[..., None])[..., 0]


def lengths(v):
    return np.linalg.norm(v, axis=-1, keepdims=True)


def unit(v):
    return v / np.maximum(1e-12, lengths(v))


def swing(a, b):
    """Shortest world rotation carrying a onto b; the authored bone twist survives."""
    a, b = unit(a), unit(b)
    q = np.column_stack((np.cross(a, b), 1 + np.sum(a*b, axis=-1)))
    return Rotation.from_quat(q).as_matrix()


def hierarchy(nodes):
    parents = {child: i for i, node in enumerate(nodes) for child in node.get('children', [])}
    order = []
    def visit(node):
        order.append(node)
        for child in nodes[node].get('children', []):
            visit(child)
    for i in range(len(nodes)):
        if i not in parents:
            visit(i)
    return order, parents


def world_pose(local_p, local_r, order, parents):
    p, r = local_p.copy(), local_r.copy()
    for i in order:
        if i in parents:
            parent = parents[i]
            p[:, i] = p[:, parent] + transform(r[:, parent], local_p[:, i])
            r[:, i] = r[:, parent] @ local_r[:, i]
    return p, r


def hind_recovery(target, toe, toe_rotation, time, loop):
    """Round the free hock's recovery arc while leaving each load-bearing sole in place."""
    # The outer part of the toe remains in contact after the hock starts to
    # rise. Measure the end of the digit rather than using hock height as lift.
    tip_height = toe[:, 1] + .09 * toe_rotation[:, 1, 1]
    # Keep the first 2 cm of toe clearance intact, including the light
    # grazing contact where the bound joins its running leap.
    airborne = smooth((tip_height - .060) / .065)
    if not np.any(airborne):
        return
    # Average at time offsets, not adjacent keys: carried clips have uneven
    # sample intervals. Symmetric weights keep the apex and touchdown on time.
    delta = np.zeros_like(target[:, 1:])
    for offset, weight in ((1/30, .24), (2/30, .125), (3/30, .035)):
        for direction in (-1, 1):
            t = time + direction * offset
            if loop:
                t %= time[-1]
            for col in (1, 2):
                delta[:, col-1] += weight * (np.interp(t, time, target[:, col]) - target[:, col])
    target[:, 1:] += airborne[:, None] * delta


def change_limb(p, r, src_p, src_r, rest_p, names, side, fore, gain, time=None, loop=False, settle=None):
    """Solve the two long bones, preserving the authored hinge plane and distal pose."""
    socket, hinge, ankle, toe = [names.index(f'{bone}_{side}') for bone in
        (('upperarm','lowerarm','hand','fingers') if fore else ('thigh','calf','foot','toes'))]
    # Lengthen fore/aft travel around the standing toe. The gain is a ratio
    # of metres per cycle; the grounded paw now stays down for longer.
    dz = (src_p[:, toe, 2] - rest_p[toe, 2]) * gain
    target = src_p[:, ankle].copy()
    target[:, 2] += dz
    if settle is not None:
        target[:, 1] -= settle
    if fore:
        # Let the original blade rotation carry the arm; do not translate the
        # socket forward as a substitute for reach.
        blade = names.index('scapula_'+side)
    else:
        # Move the complete planted track forward, including the stance a
        # jump departs from and returns to. A constant offset does not slide
        # a loaded sole or shorten the distance covered by a walking cycle.
        target[:, 2] += .043
        hind_recovery(target, src_p[:, toe], src_r[:, toe], time, loop)

    base = p[:, socket]
    upper = src_p[:, hinge] - src_p[:, socket]
    lower = src_p[:, ankle] - src_p[:, hinge]
    a, b = lengths(upper), lengths(lower)
    if fore:
        # The shoulder blade settles at long reach so the loaded elbow keeps
        # a soft bend. Let the blade yield instead of lifting the planted sole.
        lateral = (base[:, 0:1]-target[:, 0:1])**2
        forward = (base[:, 2:3]-target[:, 2:3])**2
        reach_squared = a*a + b*b - 2*a*b*np.cos(np.deg2rad(155))
        highest = target[:, 1:2] + np.sqrt(np.maximum(0, reach_squared-lateral-forward))
        settle = .018*np.logaddexp(0., (base[:, 1:2]-highest)/.018)
        p[:, blade, 1:2] -= settle
        base[:, 1:2] -= settle
    else:
        # A fully extended hind leg can only afford part of the extra sweep.
        # Ease off its horizontal reach before the leg would lift the planted toe.
        dx, dy = target[:, 0:1]-base[:, 0:1], target[:, 1:2]-base[:, 1:2]
        limit = np.sqrt(np.maximum(0, (a+b-.001)**2 - dx*dx - dy*dy))
        depth = target[:, 2:3]-base[:, 2:3]
        target[:, 2:3] -= np.sign(depth)*.004*np.logaddexp(0., (abs(depth)-limit)/.004)
    axis = unit(target - base)
    dist = lengths(target - base)
    # Keep a small bend at maximum extension; do not stretch the skeleton.
    reach = np.clip(dist, abs(a-b)+.0001, a+b-.00018)
    along = (a*a-b*b+reach*reach)/(2*reach)
    pole = unit(upper - axis * np.sum(upper*axis, axis=-1, keepdims=True))
    p[:, hinge] = base + axis*along + pole*np.sqrt(np.maximum(0, a*a-along*along))
    p[:, ankle] = base + axis*reach
    r[:, socket] = swing(upper, p[:, hinge]-base) @ src_r[:, socket]
    r[:, hinge] = swing(lower, p[:, ankle]-p[:, hinge]) @ src_r[:, hinge]
    # Move the entire foot rigidly; the wrist/hock and knuckle helpers are
    # re-interpolated from their siblings after conversion back into local space.
    r[:, ankle], r[:, toe] = src_r[:, ankle], src_r[:, toe]
    p[:, toe] = p[:, ankle] + (src_p[:, toe]-src_p[:, ankle])


def sample_animation(rig, animation, rest_p, rest_r, rate=30):
    channels = animation['channels']
    original = animation['samplers']
    times_by_sampler = [np.ravel(rig.read(s['input'])) for s in original]
    duration = max(t[-1] for t in times_by_sampler)
    # Preserve every original key; add intermediate samples only to sparse
    # authored clips. Float32 ensures coincident key times share one row.
    sample_times = np.unique(np.concatenate(times_by_sampler +
        [np.linspace(0, duration, round(duration*rate)+1, dtype=np.float32)]).astype(np.float32))
    frames = len(sample_times)
    local_p = np.broadcast_to(rest_p, (frames, *rest_p.shape)).copy()
    local_r = np.broadcast_to(rest_r, (frames, *rest_r.shape)).copy()
    lookup = {}
    for channel in channels:
        sid = channel['sampler']
        index, path = channel['target']['node'], channel['target']['path']
        lookup[index, path] = sid
        t, values = times_by_sampler[sid], np.array(rig.read(original[sid]['output']))
        clamped = np.clip(sample_times, t[0], t[-1])
        if path=='rotation':
            rotations = Rotation.from_quat(values)
            local_r[:,index] = (Slerp(t, rotations)(clamped) if len(t)>1 else rotations).as_matrix()
        elif path=='translation':
            local_p[:,index] = np.column_stack([np.interp(clamped,t,v) for v in values.T])
    return local_p, local_r, sample_times, lookup


def fore_swing_clearance(clip, phase, side):
    def clearance(cycle, trot):
        offset = .33 if trot else .10
        if side == 'r':
            offset += .48 if trot else .5
        cycle = ((cycle-offset+.5)%1)-.5
        if trot:
            return .055*smooth((cycle+.10)/.065)*(1-smooth((cycle+.005)/.065))
        return .056*smooth((cycle+.145)/.12)*(1-smooth((cycle-.030)/.17))

    if clip in ('Walk_To_Trot','Trot_To_Walk'):
        # These authored morphs advance two cycles, with a changing period.
        # Integrate their phase the same way as the source clip.
        start, end = (1.45,.84) if clip == 'Walk_To_Trot' else (.84,1.45)
        steps = np.linspace(0, 1, 1201)
        rate = 1/(start+(end-start)*smooth(steps))
        integral = np.r_[0,np.cumsum((rate[:-1]+rate[1:])/2)]
        cycle = 2*np.interp(phase, steps, integral)/integral[-1]
        trot = smooth(phase if clip == 'Walk_To_Trot' else 1-phase)
        return (1-trot)*clearance(cycle,False) + trot*clearance(cycle,True)
    lift = clearance(phase, clip == 'Trot')
    if clip in ('Walk_Start','Walk_Stop'):
        lift *= smooth(phase if clip == 'Walk_Start' else 1-phase)
    return lift


def retarget(rig, apply_spine, apply_foreleg):
    """Resample each authored clip and bake the coordinated body, reach and paw changes."""
    nodes, names = rig.json['nodes'], rig.names
    order, parents = hierarchy(nodes)
    rest_p = np.array([n.get('translation', [0,0,0]) for n in nodes], dtype=float)
    rest_q = np.array([n.get('rotation', [0,0,0,1]) for n in nodes])
    rest_r = Rotation.from_quat(rest_q).as_matrix()
    world_rest, _ = world_pose(rest_p[None], rest_r[None], order, parents)
    for animation in rig.json['animations']:
        clip = animation['name']
        channels = animation['channels']
        local_p, local_r, sample_times, lookup = sample_animation(rig, animation, rest_p, rest_r)
        duration = sample_times[-1]
        before_p, before_r = world_pose(local_p, local_r, order, parents)
        phase = sample_times.astype(float)/duration
        gain = extra_reach(clip, phase, duration)
        adjusted = local_r.copy()
        moving = np.any(gain)
        if moving:
            apply_spine(clip, phase, adjusted, names, rest_r, before_r)
        p, r = world_pose(local_p, adjusted, order, parents)
        for side in 'lr':
            if clip not in ('Swim', 'Upright', 'UprightIdle'):
                change_limb(p, r, before_p, before_r, world_rest[0], names, side, False,
                            gain, sample_times, loop=clip in STRIDES)
            if moving:
                # The carried canter's left forepaw hovers through its support
                # interval. Ease it down around the original contact, then let
                # it recover before lift-off; keep the rotary timing intact.
                settle = None
                if clip == 'Canter' and side == 'l':
                    settle = .018 * smooth((phase-.22)/.10) * (1-smooth((phase-.66)/.09))
                fore_p, fore_r = before_p, before_r
                if clip in ('Walk','Walk_Start','Walk_Stop','Trot','Walk_To_Trot','Trot_To_Walk'):
                    # The skin's sole probe dips through the ground in the
                    # middle of swing, before the intended footfall. Lift the
                    # paw as one piece through that dip on both sides.
                    lift = fore_swing_clearance(clip, phase, side)
                    fore_p = before_p.copy()
                    for bone in ('hand_'+side,'fingers_'+side):
                        fore_p[:,names.index(bone),1] += lift
                if clip == 'Bound' and side == 'l':
                    # Avoid the premature toe dip in the free swing; it reads
                    # as a second, aborted step before the real plant.
                    fore_p = before_p.copy()
                    lift = .035*smooth((phase-.06)/.045)*(1-smooth((phase-.16)/.07))
                    for bone in ('hand_l','fingers_l'):
                        fore_p[:,names.index(bone),1] += lift
                if clip == 'Bound' and side == 'r':
                    # Retime the entire trailing paw path in world space,
                    # then solve the arm from its current attached shoulder.
                    delayed = (sample_times - .08*duration) % duration
                    fore_p, fore_r = before_p.copy(), before_r.copy()
                    for bone in ('hand_r','fingers_r'):
                        i=names.index(bone)
                        for col in range(3):
                            fore_p[:,i,col] = np.interp(delayed, sample_times, before_p[:,i,col])
                        fore_r[:,i] = Slerp(sample_times, Rotation.from_matrix(before_r[:,i]))(delayed).as_matrix()
                    lift = .045*smooth((phase-.27)/.08)*(1-smooth((phase-.45)/.09))
                    for bone in ('hand_r','fingers_r'):
                        fore_p[:,names.index(bone),1] += lift
                change_limb(p, r, fore_p, fore_r, world_rest[0], names, side, True, gain, settle=settle)
        apply_foreleg(clip, phase, p, r, names)
        if np.array_equal(p,before_p) and np.array_equal(r,before_r):
            continue
        # Helpers share their distal sibling's rest pivot; their half rotation
        # keeps the fold continuous across the wrist, knuckle, hock and toe.
        helper_pairs = [(names.index(f'{h}_{s}'),names.index(f'{d}_{s}')) for s in 'lr'
                        for h,d in [('wrist','hand'),('knuckle','fingers'),('hock','foot'),('toejoint','toes')]]
        for helper, distal in helper_pairs:
            parent = parents[distal]
            delta = transpose(rest_r[helper]) @ transpose(r[:,parent]) @ r[:,distal]
            half = Rotation.from_rotvec(.5*Rotation.from_matrix(delta).as_rotvec()).as_matrix()
            p[:,helper] = p[:,distal]
            r[:,helper] = r[:,parent] @ rest_r[helper] @ half
        original = animation['samplers']
        # The next staging run may use this very GLB for the six carried clips.
        # Keep their original sampler/channel references so edits never stack.
        if clip in ('Canter','Swim','Upright','UprightIdle','TurnLeft','TurnRight'):
            animation.setdefault('extras', {})['sourceMotion'] = {'samplers': original,
                'channels': [dict(c) for c in channels]}
        animation['samplers'] = [dict(s) for s in original]
        key_times = rig.add(sample_times[:,None].tolist(),'SCALAR',True)
        for i in order:
            parent = parents.get(i)
            rot = transpose(r[:, parent]) @ r[:, i] if parent is not None else r[:, i]
            pos = transform(transpose(r[:, parent]), p[:,i]-p[:,parent]) if parent is not None else p[:,i]
            for path, value, previous in [('rotation',rot,local_r[:,i]),('translation',pos,local_p[:,i])]:
                if np.max(abs(value-previous)) < 2e-5:
                    continue
                if path=='rotation':
                    value = Rotation.from_matrix(value).as_quat()
                    # Keep consecutive quaternion keys on the same hemisphere.
                    signs = np.where(np.sum(value[:-1]*value[1:], axis=1)<0, -1., 1.)
                    value[1:] *= np.cumprod(signs)[:,None]
                accessor = rig.add(value.tolist(), 'VEC4' if path=='rotation' else 'VEC3')
                sid = lookup.get((i,path))
                sampler = {'input':key_times, 'output':accessor, 'interpolation':'LINEAR'}
                if sid is None:
                    channels.append({'sampler':len(animation['samplers']), 'target':{'node':i,'path':path}})
                    animation['samplers'].append(sampler)
                else:
                    animation['samplers'][sid] = sampler


def join_running_leap(rig):
    """Blend the corrected bounding legs into the running leap's endpoints."""
    nodes, names = rig.json['nodes'], rig.names
    rest_p = np.array([n.get('translation', [0,0,0]) for n in nodes], dtype=float)
    rest_r = Rotation.from_quat(np.array([n.get('rotation', [0,0,0,1]) for n in nodes])).as_matrix()
    bound = next(a for a in rig.json['animations'] if a['name'] == 'Bound')
    leap = next(a for a in rig.json['animations'] if a['name'] == 'Gallop_Leap')
    bp, br, bt, _ = sample_animation(rig, bound, rest_p, rest_r)
    lp, lr, lt, lookup = sample_animation(rig, leap, rest_p, rest_r)
    duration, period = lt[-1], bt[-1]
    # The approach starts on bound phase zero and the recovery ends there.
    begin = 1-smooth(lt/.14)
    end = smooth((lt-(duration-.14))/.14)
    weight = np.maximum(begin, end)
    query = np.where(begin >= end, lt, lt-duration) % period
    # Exact endpoints use exactly the same bound sample, including helper bones.
    query[0] = query[-1] = 0
    times = rig.add(lt[:,None].tolist(), 'SCALAR', True)
    for side in 'lr':
        for name in ('scapula','upperarm','lowerarm','hand','wrist','fingers','knuckle','thigh','calf','foot','hock','toes','toejoint'):
            index = names.index(name+'_'+side)
            target_p = np.column_stack([np.interp(query, bt, bp[:,index,k]) for k in range(3)])
            current = Rotation.from_matrix(lr[:,index])
            target = Slerp(bt, Rotation.from_matrix(br[:,index]))(query)
            blend = current * Rotation.from_rotvec((current.inv()*target).as_rotvec()*weight[:,None])
            q = blend.as_quat()
            signs = np.where(np.sum(q[:-1]*q[1:],axis=1)<0,-1.,1.)
            q[1:] *= np.cumprod(signs)[:,None]
            position = lp[:,index]*(1-weight[:,None]) + target_p*weight[:,None]
            for path, values, width in (('rotation',q,'VEC4'),('translation',position,'VEC3')):
                accessor=rig.add(values.tolist(),width)
                sampler={'input':times,'output':accessor,'interpolation':'LINEAR'}
                sid=lookup.get((index,path))
                if sid is None:
                    leap['channels'].append({'sampler':len(leap['samplers']), 'target':{'node':index,'path':path}})
                    leap['samplers'].append(sampler)
                else:
                    leap['samplers'][sid]=sampler
