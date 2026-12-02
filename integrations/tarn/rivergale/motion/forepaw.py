"""Front knuckle flex and forearm-led recovery."""
import math
import numpy as np
import rig
from tuning import STANCE
from walk import RollingPaw

def toe_fraction(points, sign):
    return (rig.smooth(.478,.542,points[:,2]) *
            (1.-rig.smooth(-.885,-.840,points[:,1])) *
            rig.smooth(.045,.079,sign*points[:,0]))


class ArticulatedForepaw(RollingPaw):
    def __init__(self, name, vertices, toe_weights, pad_weights, pinky_roll=False):
        super().__init__(name,vertices)
        self.sign=1 if name.endswith('L') else -1
        self.paw_name=name
        self.knuckle=rig.indices['ForeKnuckle_'+name[-1]]
        self.hinge=rig.rest[self.knuckle]-self.rest
        mask=(vertices[:,0]*self.sign>0)&(vertices[:,1]<-.89)&(vertices[:,2]>.15)
        self.toe_weights=toe_weights[mask,None]
        self.pad_weights=pad_weights[mask]
        self.pinky_roll=pinky_roll
        self.yaw=rig.axis_rot('y',-self.sign*(9. if pinky_roll else 7.))
        self.neutral=self.yaw*rig.axis_rot('x',self.pitch)
        end=self.toe[None]+self.rest
        self.toe_point_weight=float(toe_fraction(end,self.sign)[0])

    def hinge_rotation(self, phase):
        if phase<STANCE:
            p=phase/STANCE
            z=3.5*(1.-rig.smooth(.09,.29,p))-12.*rig.smooth(.68,1.,p)
        else:
            u=(phase-STANCE)/(1.-STANCE)
            z=-12.+20.*rig.smooth(0.,.45,u)-4.5*rig.smooth(.55,1.,u)
        return rig.axis_rot('x',z)

    def pose_knuckle(self, pose, phase):
        pose.local_rotation[self.knuckle]=self.hinge_rotation(phase)
        pose.sync(self.knuckle)

    def follow_through(self, pose, limb, phase):
        """The contact-driven walk has no separate swing articulation."""

    def push_off_pitch(self, phase):
        return 0.

    def step(self, phase, balanced=False):
        anchor, base_rotation, _, lead, tuck=super().step(phase,balanced)
        base_rotation=base_rotation*rig.axis_rot('x',self.push_off_pitch(phase))
        push,heel=16.,-8.
        swing=0.
        pressure=0.
        if phase<STANCE:
            p=phase/STANCE
            pressure=rig.smooth(.12,.27,p)*(1.-rig.smooth(.67,.79,p))
        else:
            u=(phase-STANCE)/(1.-STANCE)
            swing=.061*math.sin(math.pi*u)**2
        toe_rotation=self.hinge_rotation(phase)
        rotation=self.yaw*base_rotation
        if self.pinky_roll:
            # Roll each paw around its forward axis. Ease down onto the palm
            # under load, and let the outer edge lift again during release.
            bank=self.sign*(4.-2.9*pressure)
            rotation=self.yaw*rig.axis_rot('z',bank)*base_rotation
        toe_offset=self.sole-self.hinge
        rotated_toe=np.einsum('ij,nj->ni',toe_rotation.as_matrix(),toe_offset)
        bent=self.sole+(rotated_toe-toe_offset)*self.toe_weights
        geometry=np.einsum('ij,nj->ni',rotation.as_matrix(),bent)
        geometry[:,1]-=rig.PAD_TRAVEL[self.paw_name]*self.pad_weights*pressure
        # Both the first heel touch and final toe release keep their contact
        # points fixed while the palm turns around them.
        roll_angle=base_rotation.as_euler('xyz',degrees=True)[0]-self.pitch
        toe_mix=rig.smooth(heel,push,roll_angle)
        toe=self.toe+self.toe_point_weight*(toe_rotation.apply(self.toe-self.hinge)-self.toe+self.hinge)
        heel_shift=self.neutral.apply(self.heel)-rotation.apply(self.heel)
        toe_shift=self.neutral.apply(self.toe)-rotation.apply(toe)
        slide=(1.-toe_mix)*heel_shift+toe_mix*toe_shift
        anchor[0]=self.rest[0]-self.sign*.016+slide[0]
        anchor[1]=rig.GROUND-float(geometry[:,1].min())+swing
        anchor[2]=self.rest[2]+.023+lead+slide[2]
        return anchor,rotation,float(pressure),lead,tuck


class ForearmLedPaw(ArticulatedForepaw):
    def follow_through(self, pose, limb, phase):
        if phase <= STANCE:
            return

        u=(phase-STANCE)/(1.-STANCE)
        shoulder_lead=rig.smooth(0.,.24,u)*(1.-rig.smooth(.34,.72,u))
        clearance=rig.smooth(.03,.24,u)*(1.-rig.smooth(.52,.83,u))
        elbow_fold=rig.smooth(.04,.31,u)*(1.-rig.smooth(.44,.88,u))
        wrist_drag=rig.smooth(.11,.38,u)*(1.-rig.smooth(.46,.79,u))
        upper, forearm, paw=limb
        blade=rig.parents[upper]
        upper_rotation=pose.rotations[upper]
        forearm_rotation=pose.rotations[forearm]
        paw_rotation=pose.rotations[paw]

        # Move the blade first. Sweep the forearm from the elbow, so the
        # wrist position comes from the bones and their fixed lengths.
        pose.move(blade,[0.,.043*clearance,.012*shoulder_lead])
        pose.rotate(upper,rig.axis_rot('x',6.*elbow_fold)*upper_rotation)
        lateral=rig.axis_rot('z',self.sign*2.*elbow_fold)
        pose.rotate(forearm,lateral*rig.axis_rot('x',-17.*elbow_fold)*forearm_rotation)

        # Let the paw turn down and back after the forearm has begun
        # moving. Unfold before touchdown and hand back to the planted paw.
        pose.rotate(paw,paw_rotation*rig.axis_rot('x',62.*wrist_drag))
        pose.sync(rig.indices[self.paw_name+'Pad'])
        pose.sync(self.knuckle)
