"""Bind geometry and fixed-length joint solvers."""
import math
import numpy as np
from scipy.spatial.transform import Rotation as R

from tuning import WALK_DURATION

TAU = 2 * math.pi
GROUND = -.949865
PAW_PLANT = {'ForePaw_L': (-.20, -.00447), 'ForePaw_R': (-.86, -.00542),
             'HindPaw_L': (7., .00738), 'HindPaw_R': (6.65, .00348)}
PAD_TRAVEL = {'ForePaw_L': .025, 'ForePaw_R': .025, 'HindPaw_L': .018, 'HindPaw_R': .018}
def bind(asset):
    """Read a parent-first, translation-only glTF bind from the approved rig."""
    global joint_names, parents, rest, local, indices
    joint_nodes = asset.skin["joints"]
    if joint_nodes != list(range(1,len(asset.nodes))):
        raise ValueError("Rivergale requires one mesh followed by ordered skin joints")
    nodes = [asset.nodes[i] for i in joint_nodes]
    if any(any(key in node for key in ("matrix","rotation","scale")) for node in nodes):
        raise ValueError("The motion authoring rig requires translation-only bind joints")
    joint_names = [node["name"] for node in nodes]
    indices = {name: i for i,name in enumerate(joint_names)}
    if len(joint_names) != len(indices):
        raise ValueError("Duplicate joint names in Rivergale rig")
    parents = [asset.parents.get(i,0)-1 for i in joint_nodes]
    local = np.array([node["translation"] for node in nodes])
    rest = local.copy()
    for index, parent in enumerate(parents):
        if parent >= index:
            raise ValueError("The motion authoring rig must be parent-first")
        if parent >= 0:
            rest[index] += rest[parent]


def smooth(lo, hi, val):
    u = np.clip((val - lo) / (hi - lo),0,1)
    return u*u*(3 - 2*u)


def axis_rot(axis, degrees):
    return R.from_euler(axis,degrees,degrees=True)


def plume_rotation(time, segment, side=0, lower=False):
    """The rump leads; wider plumes take longer to change direction."""
    phase = TAU * time / WALK_DURATION - (.23, .72, 1.27)[segment]
    phase -= (.18 if lower else 0.) + side * .055
    roll = -(3.25, 2.35, 3.0)[segment] * math.sin(phase)
    pitch = (2.7, 2.1, 2.5)[segment] * math.cos(phase)
    yaw = (2.8, 2.3, 3.4)[segment] * math.sin(phase + .34)
    if segment:
        # Lower lobes swing aft and settle as weight leaves that side.
        yaw += side * (1.8 if lower else .7) * math.cos(2*phase - .22)
        roll += side * (1.4 if lower else .6) * math.cos(phase - .36)
    return axis_rot('y', yaw) * axis_rot('z', roll) * axis_rot('x', pitch)


def aim(rest_vector, target_vector):
    a=rest_vector/np.linalg.norm(rest_vector); b=target_vector/np.linalg.norm(target_vector)
    q=np.r_[np.cross(a,b),1+np.dot(a,b)]
    return R.from_quat(q)


def solve_chain(hip, target, first, second, pole):
    d=target-hip
    length=np.linalg.norm(d)
    direction=d/length
    l1=np.linalg.norm(first);l2=np.linalg.norm(second)
    length=np.clip(length,abs(l1-l2)+1e-6,l1+l2-1e-6)
    tangent=pole-direction*np.dot(pole,direction)
    tangent/=np.linalg.norm(tangent)
    along=(l1*l1-l2*l2+length*length)/(2*length)
    knee=hip+direction*along+tangent*math.sqrt(max(0,l1*l1-along*along))
    eff=hip+length*direction
    return aim(first,knee-hip), aim(second,eff-knee)


def stride_reach(first, second, bend):
    return math.sqrt(first**2 + second**2 + 2*first*second*math.cos(bend))


def solve_hind_stride(hip, target, segments, lengths, forward, hock_share=.11):
    """Keep more of the fold at the knee, leaving the hock open under load."""
    delta = target - hip
    distance = np.linalg.norm(delta)
    direction = delta / distance
    # The knee comes forward in the leg plane. The hock bends in the other sense.
    tangent = forward - direction * np.dot(forward, direction)
    tangent /= np.linalg.norm(tangent)
    thigh, shin, hock = lengths
    low, high = 0., math.pi*.8
    for _ in range(22):
        bend = (low+high)*.5
        hock_bend = hock_share*bend
        along = thigh+shin*math.cos(bend)+hock*math.cos(hock_bend)
        across = -shin*math.sin(bend)-hock*math.sin(hock_bend)
        if along*along+across*across > distance*distance:
            low = bend
        else:
            high = bend
    bearing = math.atan2(across,along)
    angles = np.array([-bearing,-bend-bearing,-hock_bend-bearing])
    next_segments = np.cos(angles)[:, None] * direction + np.sin(angles)[:, None] * tangent
    return [aim(rest_segment, next_segment) for rest_segment, next_segment in zip(segments, next_segments)]
