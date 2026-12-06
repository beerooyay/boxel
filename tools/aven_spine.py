"""Bake Aven's back and neck response from the authored weight transfer."""
import numpy as np
from scipy.spatial.transform import Rotation


def neck_reach_weight(clip, phase):
    # These are the same stride envelopes used by the authored start/stop.
    if clip in ('Walk_Start', 'Walk_Stop'):
        t = phase if clip == 'Walk_Start' else 1 - phase
        return t**3 * (10 + t * (-15 + 6*t))
    if clip == 'Gallop_Leap':
        # Return to the bounding carriage at the two seam poses. The leap
        # owns the poll, gaze and chest from the push through the catch.
        t = np.maximum((.51 - phase) / .12, (phase - .79) / .12).clip(0., 1.)
        return t*t*(3 - 2*t)
    return 1.


def apply_spine(clip, phase, rotations, names, rest_rotations, authored_world):
    """Adjust local rotations before the legs are re-solved against their paw targets."""
    def relative_rotation(name):
        index = names.index(name)
        return rest_rotations[index].T @ rotations[:, index]

    def pitch(name):
        relative = relative_rotation(name)
        return np.arctan2(relative[:, 2, 1], relative[:, 1, 1])

    # The two neck joints already react at different times after a forepaw lands.
    # Using their sampled motion also follows partial start/stop and morph strides.
    neck = pitch('neck_01')
    upper_neck = pitch('neck_02')
    limit = np.radians(4)
    gain = .8 if clip in ('Canter', 'Bound', 'Gallop_Leap') else 1.35
    bend = gain * limit * np.tanh((.70 * neck + .65 * pitch('spine_04')) / limit)
    lumbar = relative_rotation('spine_01')
    twist = np.arctan2(-lumbar[:, 0, 1], lumbar[:, 1, 1])
    side = gain * np.radians(2.1) * np.tanh(twist / np.radians(1.5))
    reach = limit * np.tanh(neck / limit)
    follow = limit * np.tanh((.65 * neck + upper_neck) / limit)

    # Lumbar flex and extension feed into the ribcage. The reverse bend at the
    # withers leaves the shoulders free to bear weight. At the poll the skull
    # counter-rotates as the neck reaches, keeping the gaze steady.
    offsets = {
        'spine_01': (-1.2 * bend, -.70 * side), 'spine_02': (1.6 * bend, .95 * side),
        'spine_03': (1.1 * bend, .65 * side), 'spine_04': (-1.5 * bend, -.90 * side),
        'neck_01': (.9 * reach, 0.), 'neck_02': (.5 * follow, 0.),
        'neck_03': (-.45 * reach, 0.), 'head': (-.45 * reach - .5 * follow, 0.),
    }
    walking = clip in ('Walk', 'Walk_Start', 'Walk_Stop', 'Trot', 'Walk_To_Trot', 'Trot_To_Walk')
    if walking:
        # Ease only the crest as the forepaw takes weight. Spread it along the
        # upper back and neck; counter at the poll to retain the authored gaze.
        rise = np.maximum(bend, 0.)
        crest = rise * np.tanh(rise / np.radians(2))
        for name, amount in (('spine_02', -.26), ('spine_03', -.18), ('neck_01', -.10), ('head', .54)):
            sagittal, lateral = offsets[name]
            offsets[name] = (sagittal + amount * crest, lateral)
    weight = neck_reach_weight(clip, phase)
    # The authored walk oscillates around the upright bind/idle position.
    # Pitch down at the base and through the middle; release at the poll so
    # the muzzle still looks down the trail. The two responses to foreleg
    # loading stay out of phase and carry through to the upper neck.
    for name, reach_angle, lag in (('neck_01', -11., .35 * reach),
                                   ('neck_02', -5., .40 * follow),
                                   ('neck_03', 2., -.28 * reach),
                                   ('head', 10., -.22 * follow)):
        sagittal, lateral = offsets[name]
        offsets[name] = (sagittal + np.radians(reach_angle) + lag, lateral)
    for name, (sagittal, lateral) in offsets.items():
        index = names.index(name)
        angles = np.zeros((len(phase), 3))
        angles[:, 0] = weight * sagittal
        angles[:, 2] = weight * lateral
        rotations[:, index] = rotations[:, index] @ Rotation.from_rotvec(angles).as_matrix()
    if walking:
        # Chest bank appears as a sideways head tip from the front. Let the
        # base of the neck absorb a fraction of it around model-forward (+Z).
        chest, neck_base = names.index('spine_04'), names.index('neck_01')
        bank = np.arcsin(np.clip(authored_world[:, chest, 1, 0], -1., 1.))
        forward_local = authored_world[:, neck_base, 2, :]
        counter = Rotation.from_rotvec(forward_local * (.18 * bank * weight)[:, None])
        rotations[:, neck_base] = rotations[:, neck_base] @ counter.as_matrix()
