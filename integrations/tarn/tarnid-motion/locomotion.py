"""Phase-based whole-body motion in metres, Y up. Solve paws after posing the trunk."""
import math
import json
from pathlib import Path
from dataclasses import dataclass
import numpy as np
from scipy.spatial.transform import Rotation
from scipy.ndimage import gaussian_filter1d, maximum_filter1d
import rig
from walk import Pose
from plantar import PadSupport
from axial_motion import stride_yaw

TAU=2*math.pi
# seconds per cycle, duty factor, stride as a fraction of standing leg height
GAITS = {
    'Idle': (3.2, 1., 0.), 'Walk': (1.24, .60, 1.19), 'Trot': (.78, .46, 1.76),
    'Canter': (.71, .39, 1.94), 'Bound': (.60, .31, 2.18), 'Swim': (1.15, .50, .85), 'Upright': (1.04, .62, .88), 'UprightIdle': (2.6, 1., 0.),
    'TurnLeft': (1.24, .60, .91), 'TurnRight': (1.24, .60, .91), 'Leap': (1.02, 1., 0.)
}
PAIRS = {'Walk': (0, .80, .50, .30), 'Trot': (0, .48, .50, .98),
         'Canter': (0, .68, .68, .34), 'Bound': (0, .49, .12, .60)}


def leap_window(fore, left):
    release, land = (.16, .71) if fore else (.29, .83)
    stagger = (.012 if fore else .018) * (1 if left else -1)
    return release + stagger, land + stagger


def contact_timing(mode, species):
    if mode in ('Upright', 'UprightIdle'):
        return [0., 0., .5, .5], [GAITS[mode][1], 0., GAITS[mode][1], 0.]
    if mode == 'Leap':
        windows = [leap_window(fore, left) for left in (True, False) for fore in (False, True)]
        return [1-land for _, land in windows], [1-land+release for release, land in windows]
    offsets = list(PAIRS.get(mode, PAIRS['Walk']))
    duty = GAITS[mode][1]
    if mode in ('Walk', 'TurnLeft', 'TurnRight'):
        lag = {'Rivergale': .01, 'Bracken': .025, 'Pandan': -.035, 'Ajax': .035}[species]
        offsets[1] += lag
        offsets[3] += lag
    difference = {'Walk': .027, 'TurnLeft': .027, 'TurnRight': .027,
                  'Trot': .016, 'Canter': .011, 'Bound': -.022}.get(mode, 0.)
    duties = [duty - difference, duty + difference] * 2
    return offsets, duties


# Contact-aligned tracks derived from measured, 120 Hz dog BVH data.
# donors/README.md records the captures, license and extraction method.
DONORS = json.loads((Path(__file__).parent / 'donors' / 'foreleg.json').read_text())


def foreleg_reference(mode, phase, duty, side):
    if mode == 'Leap':
        clip = DONORS['jump']
        release, land = leap_window(True, side == 'L')
        time = np.interp(phase, [0., release, land, 1.], [0., clip['fore_release'], clip['fore_land'], 1.])
    else:
        clip = DONORS['trot' if mode in ('Trot', 'Canter', 'Bound') else 'walk']
        time = np.interp(phase, [0., duty, 1.], [0., clip['duty'], 1.])
    keys = ('lift', 'elbow_deg', 'distal_deg', 'pad_forward_over_arm_length' if mode == 'Leap' else 'advance')
    return {k: np.interp(time, clip['phase'], clip[k]) for k in keys}


def ground_step(phase, duty, fore):
    if duty == 1:
        return 0., 0., 0., 0.
    swing = max(0., (phase - duty) / (1 - duty))
    advance = swing**3 * (10 - 15*swing + 6*swing**2)
    # The hind paw gathers quickly under the belly. Forepaw reach peaks later.
    swing_clock = swing + (.20 if not fore else .09) * math.sin(math.pi*swing)
    lift = math.sin(math.pi*swing_clock)**2
    roll_off, catch = (22., -11.) if fore else (27., -7.)
    if phase < duty:
        stance = phase / duty
        pitch = catch * (1 - rig.smooth(0, .14, stance)) + roll_off * rig.smooth(.76, 1, stance)
        fold = rig.smooth(.69, 1., stance) * .32
    else:
        pitch = roll_off * (1 - rig.smooth(0, .52, swing)) + catch * rig.smooth(.50, .92, swing)
        fold = .32 * (1 - rig.smooth(0, .6, swing)) + .78 * lift
    return .5*duty - phase + advance, lift, pitch, fold


def leap_step(phase, fore, left):
    release, land = leap_window(fore, left)
    u = np.clip((phase - release) / (land - release), 0., 1.)
    gather = math.sin(math.pi*u)**2
    # The hind feet finish pushing as the forelegs fold. The forefeet reach
    # ahead for impact while the hind feet are still recovering underneath.
    lead = (-.20 if fore else -.32) * math.sin(2*math.pi*u) * gather
    reach = (.32 if fore else .19) * rig.smooth(.48, .88, u)
    reach *= 1 - rig.smooth(land, .99, phase)
    roll = (22 if fore else 32) * math.sin(math.pi*min(1., 2*u))**2
    catch = (-12 if fore else -7) * rig.smooth(.52, .9, u) * (1-rig.smooth(land, .96, phase))
    return lead + reach, gather, roll + catch, gather


@dataclass
class LimbTarget:
    chain: list
    front: bool
    tip: Rotation
    foot: Rotation
    ankle: np.ndarray
    target: np.ndarray
    airborne: bool
    upright: bool
    phase: float
    blade_fit: tuple = None


def apply_forequarter(pose, chain, target, tip, blade_angle, wrist_angle, toe_fit, distal_vector):
    upper = chain[0]
    blade = rig.parents[upper]
    pose.local_rotation[blade] = rig.axis_rot('x', blade_angle)
    pose.sync(blade)
    pose.sync(upper)
    tip = rig.axis_rot('x', wrist_angle) * tip
    if toe_fit is not None:
        sole, weights, knuckle_height, contact_height = toe_fit
        wrist_height = sole @ tip.as_matrix()[1]
        target[1] = contact_height - ((1. - weights)*wrist_height + weights*knuckle_height).min()
    return tip, target - tip.apply(distal_vector)


def fit_shoulder(pose, chain, target, tip, desired_elbow, preferred, toe_fit, max_tilt, support=None, posture_weight=1., finalized=False):
    """Fit the blade and metacarpus together, keeping the paw on its footfall."""
    upper, _, _, digit = chain
    blade = rig.parents[upper]
    parent = rig.parents[blade]
    humerus, radius = np.linalg.norm(np.diff(rig.rest[chain[:3]], axis=0), axis=1)
    blade_angles = np.arange(-45., 36., 3.)
    wrist_angles = np.arange(-48., 49., 6.)
    blade_offset = Rotation.from_euler('x', blade_angles, degrees=True).apply(rig.local[upper])
    shoulders = pose.positions[blade] + pose.rotations[parent].apply(blade_offset)
    tips = Rotation.from_euler('x', wrist_angles, degrees=True) * tip
    feet = np.tile(target, (len(tips), 1))
    if toe_fit is not None:
        sole, weights, knuckle_height, contact_height = toe_fit
        wrist_height = np.einsum('vi,ai->va', sole, tips.as_matrix()[:, 1, :])
        pad_height = (1. - weights[:, None])*wrist_height + weights[:, None]*knuckle_height[:, None]
        feet[:, 1] = contact_height - pad_height.min(axis=0)

    # Solve the humerus and radius at each candidate socket/wrist pair.
    ankles = feet - tips.apply(rig.local[digit])
    delta = ankles[None, :, :] - shoulders[:, None, :]
    raw = np.linalg.norm(delta, axis=2)
    direction = delta / raw[:, :, None]
    pole = np.stack((np.zeros_like(raw), -delta[:, :, 2], delta[:, :, 1]), axis=2)
    pole /= np.linalg.norm(pole, axis=2)[:, :, None]
    distance = np.clip(raw, abs(humerus-radius) + 1e-6, humerus + radius - 1e-6)
    along = (humerus**2 - radius**2 + distance**2) / (2*distance)
    across = np.sqrt(np.maximum(0., humerus**2 - along**2))
    arm = direction*along[:, :, None] + pole*across[:, :, None]
    local = np.einsum('ij,abj->abi', pose.rotations[parent].as_matrix().T, arm)
    rake = np.degrees(np.arctan2(-local[:, :, 2], -local[:, :, 1]))
    cosine = (humerus**2 + radius**2 - distance**2) / (2*humerus*radius)
    opening = np.degrees(np.arccos(np.clip(cosine, -1., 1.)))

    # Keep the elbow below the shoulder, with room to open under load.
    # Once the common chest height is settled, exact reach takes precedence.
    reach = (.984 if finalized else .991) * (humerus + radius)
    overreach = np.maximum(0., raw/reach - 1.)
    cost = (np.maximum(0., rake-max_tilt)/7.)**2 + ((opening-desired_elbow)/40.)**2
    posture = ((blade_angles[:, None]-preferred)/24.)**2 + (wrist_angles[None, :]/25.)**2
    cost += posture + (overreach/(.002 if finalized else .015))**2
    if support is not None:
        # Load passes through the radius and metacarpus while the pad is planted.
        # Relax this alignment on release so the wrist can fold in recovery.
        forearm = direction*distance[:, :, None] - arm
        distal = tips.apply(rig.local[digit])
        dot = np.einsum('bai,ai->ba', forearm, distal) / (radius*np.linalg.norm(distal, axis=1))
        bend = np.degrees(np.arccos(np.clip(dot, -1., 1.)))
        rest_radius, rest_cannon = np.diff(rig.rest[chain[1:]],axis=0)
        natural = np.degrees(np.arccos(np.clip(np.dot(rest_radius,rest_cannon)
                              /(np.linalg.norm(rest_radius)*np.linalg.norm(rest_cannon)), -1., 1.)))
        cost += support*((bend-.35*natural*posture_weight)/12.)**2 + .7*(blade_angles[:, None]/25.)**2
        cost += posture_weight*(np.maximum(0., bend-(natural+22.))/13.)**2
        cost += posture_weight*(((opening-desired_elbow)/17.)**2 + (np.maximum(0., rake-31.)/8.)**2)
    likelihood = np.exp(-(cost-cost.min())/.50)
    blade_angle = np.average(blade_angles, weights=likelihood.sum(1))
    wrist_angle = np.average(wrist_angles, weights=likelihood.sum(0))
    return apply_forequarter(pose, chain, target, tip, blade_angle, wrist_angle, toe_fit, rig.local[digit])


class Body:
    def __init__(self, model,species):
        self.floor=float(model.rest[:,1].min())
        self.height=rig.rest[rig.indices['UpperFore_L'],1]-self.floor
        self.tempo={'Ajax':1.06,'Pandan':.94,'Bracken':1.,'Rivergale':1.04}[species]
        self.bend={'Ajax':1.05,'Pandan':.85,'Bracken':1.,'Rivergale':1.10}[species]
        self.species = species
        self.stride_scale = {'Rivergale': 1.02, 'Bracken': 1., 'Pandan': .91, 'Ajax': 1.03}[species]
        self.compression = {}
        self.fore_tracks = {}
        self.chest_ceiling = {}
        # Ajax has staggered rest feet and a particularly long radius. Let the
        # load-bearing wrist guide the fit on that rig.
        self.walk_posture_weight = 0. if species == 'Ajax' else 1.
        self.collecting = False
        self.legs=[]
        self.pads=[]
        for side in ('L','R'):
            for front in (False,True):
                links=['UpperFore','LowerFore','Carpus','ForePaw'] if front else ['Thigh','Shin','Hock','HindPaw']
                chain=[rig.indices[n+'_'+side] for n in links if n+'_'+side in rig.indices]
                paw=rig.rest[chain[-1]]
                mask=(model.rest[:,0]*paw[0]>0)&(abs(model.rest[:,2]-paw[2])<.18)&(model.rest[:,1]<self.floor+.044)
                sole=model.rest[mask]-paw
                pad_yaw = 0.
                if species == 'Rivergale' and len(sole):
                    center = np.median(sole, axis=0)
                    # Aim the ankle-to-pad line along the track with a small natural turnout.
                    toe_angle = math.degrees(math.atan2(center[0], center[2]))
                    pad_yaw = np.sign(toe_angle) * max(0., abs(toe_angle) - 6.)
                toe = rig.indices.get('ForeKnuckle_'+side) if front and len(chain) == 3 else None
                toe_weights = None
                if toe is not None and rig.parents[toe] == chain[-1]:
                    sole = model.rest[mask] - rig.rest[toe]
                    toe_weights = (model.weights[mask] * (model.joints[mask] == toe)).sum(1)
                    chain.append(toe)
                self.pads.append(PadSupport(model, chain, toe_weights is not None))
                self.legs.append((side, front, chain, sole, -pad_yaw, toe_weights))

        natural_reach = {side: rig.rest[chain[-1],2]-rig.rest[chain[0],2]
                         for side,front,chain,*_ in self.legs if front}
        lead_line = np.quantile(list(natural_reach.values()), .75)
        self.fore_bias = {side: lead_line-span for side,span in natural_reach.items()}

    def prepare_forequarters(self, mode, period):
        """Bake continuous blade and wrist trajectories against the shared chest height."""
        samples = np.arange(96)/96
        if mode == 'Leap':
            samples = np.append(samples, 1.)
        self.collecting = True
        try:
            values = np.array([self.pose(mode, phase*period*self.tempo).fore_controls for phase in samples])
        finally:
            self.collecting = False
        boundary = 'nearest' if mode == 'Leap' else 'wrap'
        smoothing = (.042, .027) if self.species == 'Rivergale' and mode == 'Trot' else (.064, .043)
        if mode == 'Walk' and self.species == 'Rivergale':
            smoothing = (.080, .079)
        for channel, seconds in enumerate(smoothing):
            width = seconds*96/(period*self.tempo)
            values[:, :, channel] = gaussian_filter1d(values[:, :, channel], sigma=width, axis=0, mode=boundary)
        self.fore_tracks[mode] = values if mode == 'Leap' else np.concatenate((values, values[:1]))

        if mode in ('Walk', 'TurnLeft', 'TurnRight'):
            # Measure the rib height with the planted pads and reserve the bottom
            # of the stride for leg reach. Ease off the rise between supports.
            chest = rig.indices['Chest']
            heights = [self.pose(mode, t*period*self.tempo).positions[chest,1] for t in samples[::3]]
            # Ajax's long radius needs more vertical travel to keep a loaded
            # wrist open. Rivergale trades some vertical travel for pad roll.
            travel = {"Ajax": .83, "Rivergale": .66}.get(self.species, .60)
            self.chest_ceiling[mode] = min(heights) + travel*np.ptp(heights)

    def pose(self,mode,t, measure_compression=False):
        period,duty,stride=GAITS[mode]
        if not self.collecting and mode not in self.fore_tracks:
            self.prepare_forequarters(mode, period)
        p = Pose()
        p.fore_controls = []
        stride *= self.stride_scale
        f=t/(period*self.tempo); a=TAU*f
        wave=lambda phase:math.sin(a-phase)
        idle=mode=='Idle';swim=mode=='Swim'; upright=mode in ('Upright', 'UprightIdle'); jump=mode=='Leap'; bound=mode=='Bound'
        turn={'TurnLeft':-1,'TurnRight':1}.get(mode,0)
        drive=.15 if idle else self.bend
        walking = mode in ("Walk", "TurnLeft", "TurnRight")
        if walking:
            drive *= .68
        # A single non-looping leap starts and ends at the neutral standing pose.
        j=math.sin(math.pi*f)**2 if jump else 0
        crouch=(math.sin(math.pi*min(1.,f/.23))**2+math.sin(math.pi*np.clip((f-.72)/.28,0,1))**2) if jump else 0.
        flight=math.sin(math.pi*np.clip((f-.27)/.46,0,1))**2 if jump else 0.
        if jump:drive*=j
        pitch=(10*wave(.8) if bound else 2.7*math.sin(2*a-.4))*drive
        if walking:
            pitch *= .38
        # Explicit local rotations. Relative pelvic and rib cage yaw reflects
        # the alternating support pairs, with arriving motion at the neck delayed.
        yaw=stride_yaw(a,.86*self.bend if walking else drive)
        axial={
          'Pelvis':(-50*upright+pitch-9*crouch,yaw['Pelvis'],3.3*drive*wave(.45)),
          'Spine':(14*upright+(.85 if bound else .48)*pitch+10*crouch-8*flight,yaw['Spine']+turn*5, -2.2*drive*wave(.2)),
          'Chest':(6*upright-.71*pitch+8*flight,yaw['Chest']+turn*6, -3.4*drive*wave(.74)),
          'Neck':(12*upright+2.8*drive*wave(1.28)-.28*pitch,yaw['Neck']+turn*4,1.9*drive*wave(1.05)),
          'UpperNeck':(5*upright+1.6*drive*wave(1.51),yaw['UpperNeck']+turn*2,.8*drive*wave(1.3)),
          'Head':(6*upright+1.5*drive*wave(1.85),yaw['Head']+turn*2,.9*drive*wave(1.7))}
        phases, duties = contact_timing(mode, self.species)
        if walking:
            # Transfer weight onto each forepaw. Spread the twist along the
            # spine and let the neck counter-roll as the rib cage tilts.
            load = TAU*(f + phases[1] - .27)
            # The pelvis starts transferring load with the trailing hind foot.
            hind_lead = .55*TAU*(1.+phases[0]-phases[1]-.01)
            for joint, lift_pitch, roll, lag in (
                ('Pelvis', 0., 2.5*self.bend, -.22), ('Spine', -2.6, -3.4, -.10),
                ('Chest', -1.1, -3.9, 0.), ('Neck', 1.9, 2.4, .18),
                ('UpperNeck', 1.1, 1.3, .29), ('Head', .7, .8, .36)
            ):
                if joint in rig.indices:
                    px, yaw_axis, _ = axial[joint]
                    joint_load = load + hind_lead if joint == 'Pelvis' else load
                    axial[joint] = (px+lift_pitch, yaw_axis, roll*math.cos(joint_load-lag))
        if mode in ('Walk', 'TurnLeft', 'TurnRight', 'Trot', 'Canter', 'Bound'):
            # The base nods as a forefoot takes weight. The skull settles later.
            beat = 2*TAU*(f + phases[1] - .09)
            amplitude = 2.7 if bound else 2.1 if mode == 'Trot' else 3.4
            for joint, nod in (('Neck', amplitude*math.sin(beat)),
                               ('UpperNeck', .28*amplitude*math.sin(beat-.35)),
                               ('Head', -.48*amplitude*math.sin(beat-.5))):
                pitch_axis, yaw_axis, roll_axis = axial[joint]
                axial[joint] = (pitch_axis + nod, yaw_axis, roll_axis)
        if mode in ('Canter', 'Bound'):
            # Hind extension drives the lumbar spine. The rib cage gathers a
            # little later and the neck steadies the head before fore contact.
            flex = 5.0 if bound else 3.2
            for joint, delta in (('Spine', flex*wave(.35)), ('Chest', .55*flex*wave(.80)),
                                 ('Neck', -.72*flex*wave(.90)), ('Head', -.35*flex*wave(1.05))):
                x,y,z = axial[joint]
                axial[joint] = x+delta,y,z
        if upright:
            stepping = mode == 'Upright'
            sway = math.sin(a) if stepping else 0.
            # Raise the rib cage above the hips and counter its pitch up the
            # cervical chain so the animal looks ahead during single support.
            rise = 62. if self.species == 'Pandan' else 66.
            axial['Pelvis'] = (-rise + 1.8*wave(.4), 4.*sway, -3.*sway)
            axial['Spine'] = (6.+1.6*wave(.75), -2.5*sway, 1.4*sway)
            axial['Chest'] = (4., -4.*sway, 2.*sway)
            axial['Neck'] = (rise*.45+1.4*wave(.8), 1.6*sway, -.8*sway)
            axial['UpperNeck'] = (.20*rise, 1.*sway, -.7*sway)
            axial['Head'] = (.18*rise-1.2*wave(1.05), .8*sway, 0.)
        if swim:
            if self.species in ('Rivergale', 'Pandan'):
                axial['Chest'] = ((-8 if self.species == 'Pandan' else -2) + 1.4*wave(.65), yaw['Chest'], -2.*wave(.74))
            axial['Spine']=(2*wave(.3),-9*wave(.5),3*wave(.6))
            reach = {'Rivergale': 25., 'Bracken': 24., 'Pandan': 8., 'Ajax': 26.}[self.species]
            axial['Neck'] = (reach + 4.2*wave(1.2), 5*wave(1.4), 1.5*wave(.8))
            axial['UpperNeck'] = (4 + 2.5*wave(1.6), 2*wave(1.65), .6*wave(1.1))
            axial['Head'] = (-reach - (10 if self.species == 'Pandan' else 3) + 1.7*wave(2.), 1.8*wave(1.9), .6*wave(1.2))
        pelvis_height = .005 + (.028*self.walk_posture_weight if walking else 0.)
        if walking or idle:
            pelvis_height -= .006
        for i,n in enumerate(rig.joint_names):
            if n in axial:
                p.local_rotation[i]=Rotation.from_euler('xyz',axial[n],degrees=True)
            if n == 'Neck' and swim:
                # Protract the neck base from the chest as the strokes alternate.
                p.translations[i] += self.height * np.array([0., .027 + .010*wave(1.25), (.075 if self.species == 'Pandan' else .038) + .014*wave(.9)])
            if n=='Pelvis':
                p.translations[i]+=[self.height*.014*wave(.33)*drive,
                    self.height*(pelvis_height+(.004 if walking else .012)*drive*math.cos(2*a)-.16*crouch+.38*flight),0]
                if upright:
                    p.translations[i] += self.height*np.array([
                        .057*math.cos(a-.30*math.pi) if stepping else 0.,
                        .045+(.014*math.cos(2*a) if stepping else 0.), -.04])
            if 'Tail' in n:
                lag=.3*max(0,i-rig.indices.get('TailBase',rig.indices.get('Tail1',i)))
                p.local_rotation[i]=Rotation.from_euler('xy',[(.55*rise if upright and n in ('TailBase','Tail1') and 'Tail' not in rig.joint_names[rig.parents[i]] else 0.)+drive*(2.8 if bound else 1.7)*wave(lag),drive*(5 if swim else 2.7)*wave(lag+.7)-turn*1.7],degrees=True)
            if n.startswith('Ear'):
                p.local_rotation[i]=rig.axis_rot('z',2*wave(i))
            p.sync(i)
        limbs = []
        lowering = 0.
        for k,(side,front,chain,sole,pad_yaw,toe_weights) in enumerate(self.legs):
            q=(f+phases[k])%1.; paw=chain[-1]; base=rig.rest[paw]; sign=1 if side=='L' else -1
            lead, lift, pitch, fold = ground_step(q, 1. if upright and front else duties[k], front)
            ref = None
            if front and mode in ('Walk', 'Trot', 'Canter', 'Bound', 'TurnLeft', 'TurnRight'):
                ref = foreleg_reference(mode, q, duties[k], side)
                if q >= duties[k]:
                    lead = .5*duties[k] - q + ref['advance']
                    lift = ref['lift']
            lead *= stride * self.height * (1 + turn*sign*.28)
            clearance = (.19 if front else .30) if bound else (.152 if front else .205)
            if  toe_weights is not None and mode == 'Trot':
                # Its long metacarpus already picks up the digits at toe-off.
                # Keep the pad low for the first part of recovery, then carry it
                # at full clearance once it has passed the shoulder.
                swing = np.clip((q-duties[k])/(1.-duties[k]), 0., 1.)
                pickup = math.sin(math.pi * min(1., swing/.43))**2
                lift *= 1. - .58*pickup
                lead += .028*self.height*pickup
            lift *= self.height * clearance
            if swim:
                paddle = q + .036 * (1.-math.cos(TAU*q)) if front else q
                lead = self.height * (.285 if front else .22) * math.cos(TAU*paddle)
                # The forepaw sweeps down and back in the first 43% of the
                # cycle, then folds and reaches forward for the next stroke.
                center, radius = (.12, -.075) if front else (.27, .13)
                lift = self.height * (center + radius*math.sin(TAU*(paddle-.13 if front else paddle)))
                pitch = (21 if front else 15) * math.sin(TAU*paddle - .45)
                fold = .45 + (-.4 if front else .4) * math.sin(TAU*paddle-.65)
            if jump:
                lead, lift, pitch, fold = leap_step(f, front, side == 'L')
                if front:
                    ref = foreleg_reference(mode, f, duties[k], side)
                    release, land = leap_window(True, side == 'L')
                    active = rig.smooth(release-.04, release+.045, f) * (1-rig.smooth(land, land+.14, f))
                    lead += active * (.56 * ref['pad_forward_over_arm_length'] - lead)
                    # Follow measured pad-height timing inside the forelimb flight interval.
                    u = np.clip((f-release)/(land-release), 0., 1.)
                    lift = ref['lift'] * rig.smooth(0., .11, u) * (1-rig.smooth(.85, 1., u))
                lead *= self.height
                lift *= self.height * (.48 if front else .70)
            if front:
                # Place the supporting forefoot under the travelling chest and
                # recover it forward while unloaded. Stance speed is unchanged.
                bias = .27 if swim else .035 if not jump else .09
                if walking:
                    # Centre the step around the load-bearing column. A paw
                    # sculpted ahead of its socket must not add a second reach.
                    center_weight = .15 if toe_weights is not None else .70
                    lead += center_weight*(rig.rest[chain[0],2] - base[2]) - .035*self.height
                else:
                    lead += self.height * bias
                if swim:
                    lead += self.fore_bias[side]
                if not (jump or swim or upright or idle):
                    swing = np.clip((q - duties[k])/(1.-duties[k]), 0., 1.)
                    lead += self.height * (.08 if walking else .15) * math.sin(math.pi*swing)**2
            if upright and front:
                limbs.append(LimbTarget(chain, True, None, None, None, None, False, True, 0. if side == 'L' else math.pi))
                continue
            foot = rig.axis_rot('y', pad_yaw) * rig.axis_rot('x', pitch)
            target=base.copy(); target[2]+=lead
            if upright:
                # Place each hind paw beneath the reared pelvis. The quadruped
                # rest feet lie at different distances aft on each sculpt.
                hip_center = rig.rest[rig.indices['Pelvis'],2]-.04*self.height
                target[2] += .8*(hip_center-base[2])+.045*self.height
                target[0] *= .82
            if self.species == 'Rivergale' and not front:
                target[0] -= sign * .022
            target[1]=self.floor-float(np.einsum('ij,j->i',sole,foot.as_matrix()[1]).min())+lift if len(sole) else base[1]+lift
            seg=np.diff(rig.rest[chain],axis=0)
            # Keep the long distal link oriented, then solve humerus/radius or femur/tibia.
            tip = rig.axis_rot('x', (36 if front else 32) * fold - (6 if front else 8)*max(0, lead/self.height))
            if ref is not None and len(seg) == 3:
                # Map the donor's world-space wrist→pad direction to this
                # metacarpal, preserving its own neutral stance angle.
                mapped = np.clip(.54*(32. - ref['distal_deg']), -29., 78.)
                if toe_weights is not None and not jump:
                    # Rivergale's long metacarpus folds around his own bind axis.
                    # Keep the pad planted into toe-off and open it for touch-down.
                    swing = np.clip((q-duties[k])/(1.-duties[k]), 0., 1.)
                    release_start, release_end = (.012, .50) if walking else (.025, .24)
                    free = rig.smooth(release_start, release_end, swing) * (1.-rig.smooth(.72, .97, swing))
                    neutral = math.degrees(math.atan2(seg[2,2], -seg[2,1]))
                    full_fold = np.clip(.73 * (neutral - ref['distal_deg']), -24., 105.)
                    mapped += free * (full_fold - mapped)
                    # The toes trail the wrist. Apply swing pitch in the aligned
                    # sagittal plane so the foot clears the opposing foreleg.
                    foot = rig.axis_rot('x', free * (0.3 if walking else .80) * mapped) * foot
                if jump:
                    mapped *= math.sin(math.pi*f)**2
                if walking:
                    mapped *= 1. - .36*self.walk_posture_weight
                tip = rig.axis_rot('x', mapped)
            toe_fit = None
            if toe_weights is not None:
                # On Rivergale ForePaw is the wrist and ForeKnuckle is the
                # digit hinge. Retarget the long wrist→knuckle link itself.
                yaw_correction = rig.axis_rot('y', pad_yaw)
                neutral = yaw_correction.apply(seg[2]) - seg[2]
                target[0] += neutral[0]
                target[2] += neutral[2]
                resting_tip = yaw_correction * tip
                if ref is not None and not jump:
                    aligned_tip = tip * yaw_correction
                    delta = (aligned_tip * resting_tip.inv()).as_rotvec()
                    tip = Rotation.from_rotvec(free * delta) * resting_tip
                else:
                    tip = resting_tip
                from_wrist = sole @ tip.as_matrix()[1]
                from_knuckle = sole @ foot.as_matrix()[1]
                pad_y = from_wrist + toe_weights * (from_knuckle - from_wrist)
                target[1] = self.floor - pad_y.min() + lift
                toe_fit = sole, toe_weights, from_knuckle, self.floor+lift
            middle=target-tip.apply(seg[2]) if len(seg)==3 else target
            blade_fit = None
            if front:
                desired_elbow = 147 - 42*fold + 9*lead/self.height
                if ref is not None:
                    desired_elbow = np.clip(ref['elbow_deg'] - 7., 75., 157.)
                max_tilt = 39. if swim else 30.
                if walking and toe_weights is not None:
                    # The elongated metacarpus supplies reach on this chain.
                    max_tilt = 10.
                if self.collecting:
                    support = None
                    if walking:
                        support = rig.smooth(0., .10, q) * (1.-rig.smooth(duties[k]-.15, duties[k], q))
                        desired_elbow = (1.-support)*desired_elbow + support*159.
                    blade_fit = (tip, desired_elbow, -25*lead/self.height, toe_fit, max_tilt, support, self.walk_posture_weight)
                    tip, middle = fit_shoulder(p, chain, target, *blade_fit)
                else:
                    controls = self.fore_tracks[mode][:, 0 if side == 'L' else 1]
                    sample = np.clip(f, 0., 1.) * (len(controls)-1)
                    index = min(int(sample), len(controls)-2)
                    blade_angle, distal_angle = controls[index] + (sample-index)*(controls[index+1]-controls[index])
                    if walking and toe_fit is not None:
                        # Return the blade with the long wrist during recovery.
                        # The pad stays locked through the loaded part of the stride.
                        blade_angle -= 18.0*math.sin(math.pi*swing)**2
                    direction = tip.apply(seg[2])
                    wrist_angle = math.degrees(math.atan2(direction[2], -direction[1])) - distal_angle
                    tip, middle = apply_forequarter(p, chain, target, tip, blade_angle, wrist_angle, toe_fit, seg[2])
            if (walking or idle) and len(seg) == 3 and not self.collecting:
                contact = 1. if idle else rig.smooth(0., .11, q/duties[k])*(1.-rig.smooth(.76, 1., q/duties[k]))
                if contact > 0.:
                    tip, foot, middle = self.pads[k].settle(tip, foot, target, seg[2], contact, self.floor+lift)
            distance = middle - p.positions[chain[0]]
            if front:
                lengths = np.linalg.norm(seg[:2], axis=1)
                reach = rig.stride_reach(*lengths, math.radians(15))
                horizontal_sq = distance[0]**2 + distance[2]**2
                down = -distance[1] - math.sqrt(max(.0001, reach*reach-horizontal_sq))
                # Ease into a common trunk correction. Every leg will be
                # solved against that same rib cage a few lines below.
                smoothing = .009*self.height
                lowering = smoothing*np.logaddexp(lowering/smoothing, down/smoothing)
            limbs.append(LimbTarget(chain, front, tip, foot, middle, target,
                                    jump and lift>0, False, q, blade_fit))

        if measure_compression:
            return lowering
        # Anticipate a long reach with the whole thorax. Waiting until the
        # supporting limb is nearly straight produces a sudden dip and elbow snap.
        if mode not in self.compression:
            phases = np.arange(64)/64
            if jump:
                phases = np.append(phases, 1.)
            required = [self.pose(mode, phase*period*self.tempo, True) for phase in phases]
            boundary = 'nearest' if jump else 'wrap'
            envelope = maximum_filter1d(required, size=7, mode=boundary)
            envelope = gaussian_filter1d(envelope, sigma=1.6, mode=boundary)
            if not jump:
                # Retain mid-stride support; the rib cage should not spring up
                # between two distant touchdown reaches.
                low = np.quantile(envelope,.40)
                softness = .015*self.height
                envelope = softness*np.logaddexp(envelope/softness, low/softness)
            self.compression[mode] = envelope if jump else np.r_[envelope, envelope[0]]
        lowering = max(lowering, np.interp(f, np.linspace(0., 1., len(self.compression[mode])), self.compression[mode]))
        if mode in self.chest_ceiling:
            over = p.positions[rig.indices['Chest'],1] - lowering - self.chest_ceiling[mode]
            softness = .004*self.height
            lowering += softness*np.logaddexp(0., over/softness)
        pelvis = rig.indices['Pelvis']
        p.move(pelvis, np.array([0., -lowering, 0.]))
        for i in range(len(rig.rest)):
            p.sync(i)
        for limb in limbs:
            chain, front, middle = limb.chain, limb.front, limb.ankle
            if limb.upright:
                swing = math.sin(a+limb.phase) if stepping else .09*wave(.65)
                # The humerus hangs back from the raised rib cage. The radius
                # reaches forward and the carpus drops under its own weight.
                # Solve these directions in the body travel plane so a change
                # in torso pitch cannot straighten both arms in front of it.
                carry = 5. if self.species == 'Pandan' else 0.
                angles = (-32.+11.*swing, 38.+carry+8.*swing,
                          12.+5.*math.sin(a+limb.phase-.35) if stepping else 12.)
                if self.species == 'Rivergale':
                    # The long metacarpus folds back underneath his radius.
                    angles = (-4.+5.*swing,63.+6.*swing,
                              -30.+(5.*math.sin(a+limb.phase-.35) if stepping else 0.))
                for bone, segment, desired in zip(chain, np.diff(rig.rest[chain],axis=0), angles):
                    neutral = math.degrees(math.atan2(segment[2],-segment[1]))
                    p.rotate(bone,rig.axis_rot('x',neutral-desired))
                p.rotate(chain[-1],rig.axis_rot('x',23.+4.*swing))
                p.fore_controls.append([0., 0.])
                continue
            tip, foot, target, paw = limb.tip, limb.foot, limb.target, chain[-1]
            seg = np.diff(rig.rest[chain],axis=0)
            if limb.blade_fit:
                tip, middle = fit_shoulder(p, chain, target, *limb.blade_fit, finalized=True)
                blade_angle = p.local_rotation[rig.parents[chain[0]]].as_rotvec()[0]
                vector = tip.apply(seg[2])
                p.fore_controls.append(np.degrees([blade_angle, math.atan2(vector[2], -vector[1])]))
            delta=middle-p.positions[chain[0]]; length=np.linalg.norm(delta)
            lo,hi=np.linalg.norm(seg[:2],axis=1)
            if limb.airborne:
                # Respect the folded limb's clearance under the chest. Limit upward
                # travel when the distal joint approaches the hip or shoulder.
                minimum = math.sqrt(lo*lo + hi*hi - 2*lo*hi*math.cos(math.radians(48)))
                horizontal_sq = delta[0]**2 + delta[2]**2
                below = -math.sqrt(max(0., minimum**2 - horizontal_sq))
                if horizontal_sq < minimum**2 and delta[1] > below:
                    drop = delta[1] - below
                    middle = middle.copy()
                    middle[1] -= drop
                    target[1] -= drop
                    delta = middle - p.positions[chain[0]]
                    length = np.linalg.norm(delta)
            travel=length-rig.stride_reach(lo,hi,math.radians(13))
            if not front and travel>0:
                p.move(chain[0],delta*travel/length)
            # Keep the hinge in the sagittal plane even when the trunk rolls.
            direction = middle - p.positions[chain[0]]
            pole = np.array([0., -direction[2], direction[1]]) * (1 if front else -1)
            rot=rig.solve_chain(p.positions[chain[0]],middle,*seg[:2],np.array(pole))
            for i,r in zip(chain, [*rot,tip,foot] if len(seg)==3 else [*rot,foot]):p.rotate(i,r)
            assert np.linalg.norm(p.positions[paw]-target)<.0001, (self.species, mode, f, side, front, length, lo, hi, p.positions[paw]-target)
        # Refresh any pads, knuckles and tips downstream of solved paws.
        for i in range(len(rig.rest)):p.sync(i)
        return p
