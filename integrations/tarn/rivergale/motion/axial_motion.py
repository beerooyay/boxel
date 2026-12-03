"""Local gait yaw, in degrees, from a shared hind-foot phase in radians."""
from math import sin

def stride_yaw(phase, drive=1.):
    return {bone:drive*amplitude*sin(phase-lag) for bone,amplitude,lag in (
        ('Pelvis',5.7,0.),('Spine',-6.3,.49),('Chest',-4.2,.93),
        ('Neck',3.5,1.30),('UpperNeck',1.9,1.65),('Head',1.8,1.80))}
