"""Clip clocks, stride, contacts and reusable posture settings."""
from dataclasses import dataclass

WALK_DURATION = 1.45
WALK_STRIDE = .465/.59
STANCE = .59
PHASES = {'ForePaw_L': .75, 'ForePaw_R': .25, 'HindPaw_L': 0., 'HindPaw_R': .5}
BALANCED_PHASES = {'ForePaw_L': .78, 'ForePaw_R': .28, 'HindPaw_L': 0., 'HindPaw_R': .5}
FREQUENCY = 60


RISE_TIME = 1.08
STANCE_CHANGE_PERIOD = 1.12
UPRIGHT_TIME = 1.06
UPRIGHT_STRIDE = .46
UPRIGHT_STANCE = .69
UPRIGHT_HEEL_ANGLE = 24.
RISE_PITCH = {'Pelvis':-57.,'Spine':-9.,'Neck':24.,'Head':38.}
JUMP_TIME = .99
JUMP_CROUCH = .132
HOP_RISE = .30
FULL_JUMP_RISE = 3.5
TAKEOFF = .285
TOUCHDOWN = .72

@dataclass(frozen=True)
class QuadrupedGait:
    period: float
    stride: float
    fore_stance: float
    hind_stance: float
    phases: dict
    drive: float

    def extras(self):
        stance={name:self.fore_stance if name.startswith('Fore') else self.hind_stance
                for name in self.phases}
        return {'stride_m':self.stride,'stance_by_paw':stance,'paw_phases':self.phases}


# Diagonal trot and rotary gallop. Pair timing follows Maes et al.
# https://doi.org/10.1242/jeb.008243
JOG = QuadrupedGait(.84,1.16,.515,.50,
                   {'ForePaw_L':.51,'ForePaw_R':.01,'HindPaw_L':0.,'HindPaw_R':.5},.50)
# A slightly shorter, quicker cycle leaves room for a clean limb fold at the same speed.
SPRINT = QuadrupedGait(.51,1.55,.235,.255,
                      {'ForePaw_L':.35,'ForePaw_R':.53,'HindPaw_L':0.,'HindPaw_R':.85},1.)
