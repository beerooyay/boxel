"""Author a moving rise and descent on the hind-paw clock of both gaits."""
from functools import lru_cache
import math
import numpy as np
from scipy.spatial.transform import Rotation

import rig
from tuning import (BALANCED_PHASES, STANCE, STANCE_CHANGE_PERIOD, UPRIGHT_STANCE,
                    UPRIGHT_STRIDE, UPRIGHT_TIME, WALK_DURATION, WALK_STRIDE)
from walk import Pose


def ease(t):
    t = np.clip(t, 0., 1.)
    return t**3 * (10. + t * (-15. + 6. * t))


def travel(progress, rising):
    """Integrate the changing stride so the root travels with the planted paws."""
    first, last = (WALK_STRIDE, UPRIGHT_STRIDE) if rising else (UPRIGHT_STRIDE, WALK_STRIDE)
    integral = progress**4 * (2.5 + progress * (-3. + progress))
    return first * progress + (last - first) * integral


def mix_rotation(a, b, amount):
    return a * Rotation.from_rotvec((a.inv() * b).as_rotvec() * amount)


def fit_limb(pose, chain, target, orientation, flex):
    """Move a paw without changing limb lengths or discarding the source joint twist."""
    slots = list(chain)
    limb = pose.positions[slots].copy()
    offsets = np.diff(limb, axis=0)
    hip = limb[0]
    joint_target = target - offsets[-1] if len(chain) == 4 else target
    vector = joint_target - hip
    first_length, second_length = np.linalg.norm(offsets[:2], axis=1)
    maximum = rig.stride_reach(first_length, second_length, flex) - 1e-5
    distance = np.linalg.norm(vector)
    ramp = .018 * min(1., flex * 5.)
    excess = distance - maximum
    if excess > -ramp:
        # Keep some elbow bend as the animal unloads its foreleg. The
        # short ramp keeps the shoulder glide continuous near full reach.
        shift = excess if excess >= ramp else (excess + ramp)**2 / (4. * ramp)
        pivot = chain[0] if len(chain) == 4 else rig.parents[chain[0]]
        pose.move(pivot, vector * (shift / distance))
        pose.sync(chain[0])
        hip = pose.positions[chain[0]]
    first, second = rig.solve_chain(hip, joint_target, offsets[0], offsets[1], offsets[0])
    rotations = [pose.rotations[i] for i in chain]
    pose.rotate(chain[0], first * rotations[0])
    pose.rotate(chain[1], second * rotations[1])
    if len(chain) == 4:
        pose.rotate(chain[2], rotations[2])
    pose.rotate(chain[-1], orientation)


def author_transition(walk_pose, upright_pose, soles, rising, start_phase):
    @lru_cache(maxsize=None)
    def sources(progress):
        phase = (progress + start_phase) % 1.
        return walk_pose(phase * WALK_DURATION), upright_pose(phase * UPRIGHT_TIME)

    def position(progress, index):
        a, b = sources(progress)
        amount = ease(progress) if rising else 1. - ease(progress)
        return a.positions[index] * (1. - amount) + b.positions[index] * amount

    def sample(seconds):
        progress = np.clip(seconds / STANCE_CHANGE_PERIOD, 0., 1.)
        phase = progress + start_phase
        flat, upright = sources(progress)
        amount = ease(progress) if rising else 1. - ease(progress)
        if progress == 0. or progress == 1.:
            return flat if amount == 0. else upright

        pose = Pose()
        pose.translations = flat.translations + amount * (upright.translations - flat.translations)
        for i, (a, b) in enumerate(zip(flat.local_rotation, upright.local_rotation)):
            pose.local_rotation[i] = mix_rotation(a, b, amount)
            pose.sync(i)

        for name, (joints, weights, rest_offsets) in soles.items():
            side = name[-1]
            fore = name.startswith('Fore')
            prefix = ('UpperFore', 'LowerFore', 'ForePaw') if fore else ('Thigh', 'Shin', 'Hock', 'HindPaw')
            chain = tuple(rig.indices[n+'_'+side] for n in prefix)
            i = chain[-1]
            target = position(progress, i)
            planted_phase = (phase + BALANCED_PHASES[name]) % 1.
            if fore:
                support_phase = (start_phase + BALANCED_PHASES[name]) % 1.
                fore_amount = amount
                if support_phase < STANCE:
                    if rising:
                        release = STANCE - support_phase
                        fore_amount *= ease((progress - release + .12) / .28)
                    else:
                        touchdown = 1. - support_phase
                        fore_amount *= 1. - ease((progress - touchdown + .04) / .18)
                target = flat.positions[i] * (1. - fore_amount) + upright.positions[i] * fore_amount
                orientation = mix_rotation(flat.rotations[i], upright.rotations[i], fore_amount)
            else:
                # Keep the weight-bearing hind paw at a stable world
                # position. Ease over the existing heel and toe rolls.
                plant = progress - planted_phase
                stance = STANCE + amount * (UPRIGHT_STANCE - STANCE)
                center = np.clip(plant + .29, 0., 1.)
                lock = ease(planted_phase / .14) * ease((stance - planted_phase) / .14)
                lock *= ease(progress / .12) * ease((1. - progress) / .12)
                fixed = position(center, i)
                fixed[2] += travel(center, rising) - travel(progress, rising)
                target[[0, 2]] += lock * (fixed[[0, 2]] - target[[0, 2]])
                orientation = mix_rotation(flat.rotations[i], upright.rotations[i], amount)

            pad = rig.indices[name+'Pad']
            children = (pad, rig.indices['ForeKnuckle_'+side]) if fore else (pad,)
            flex = math.radians(28.) * ease(progress / .14) * ease((1. - progress) / .14) if fore else 0.
            fit_limb(pose, chain, target, orientation, flex)
            for joint in children:
                pose.sync(joint)
            # Check the skinned sole after mixing the pad and knuckle poses.
            vertical = Rotation.concatenate(pose.rotations).as_matrix()[:, 1]
            heights = pose.positions[joints, 1] + np.einsum('nki,nki->nk', vertical[joints], rest_offsets)
            lift = rig.GROUND - np.sum(weights * heights, axis=1).min()
            if lift > 1e-5:
                target[1] += lift
                fit_limb(pose, chain, target, orientation, flex)
                for joint in children:
                    pose.sync(joint)
        return pose

    return sample
