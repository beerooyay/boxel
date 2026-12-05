// Seconds in the staged GLB, measured from the Rig 2 contact markers.
const launches = {
  Jump_Launch: { takeoff: .182, land: .572, heightRatio: 1 },
  Jump_Launch_Far: { takeoff: .21, land: .66, heightRatio: .50/.38 },
  Gallop_Leap: { takeoff: .7755, land: 1.1955, heightRatio: 1 }
};

export const avenClips = ['Walk_Start','Walk_Stop',
  'Jump_Start','Jump_Hold',...Object.keys(launches)];

// Input owns anticipation. Collision owns travel and the instant the first
// forepaw lands. After contact, the rest of the recorded landing plays out.
export function avenJump(clips) {
  let stage = '', heldTime = 0;
  const pose = { clip: '', time: 0 };
  function begin(bounding, stridePhase) {
    if (stage && stage !== 'land') return;
    heldTime = 0;
    stage = bounding ? 'push' : 'crouch';
    pose.clip = bounding ? 'Gallop_Leap' : 'Jump_Start';
    // Join the current gallop stride close to the two-hind push. Waiting
    // through the full recorded approach would delay the jump by up to .78 s.
    pose.time = bounding ? .55 + Math.min(.19, stridePhase * clips.Bound.duration) : 0;
  }
  function step(dt, held) {
    if (!stage || stage === 'flight') return 0;
    if (held) heldTime += dt;
    if (stage === 'crouch' || stage === 'hold') {
      pose.time += dt * (held ? 1 : 2.5);
      if (stage === 'crouch' && pose.time < clips.Jump_Start.duration) return 0;
      if (held) {
        if (stage === 'crouch') pose.time -= clips.Jump_Start.duration;
        stage = 'hold';
        pose.clip = 'Jump_Hold';
        pose.time %= clips.Jump_Hold.duration;
        return 0;
      }
      stage = 'push';
      pose.clip = heldTime >= .6 - 1e-6 ? 'Jump_Launch_Far' : 'Jump_Launch';
      pose.time = 0;
      return 0;
    }
    pose.time += dt * (stage === 'push' && pose.clip === 'Jump_Launch' ? 1.6 : 1);
    if (stage === 'push' && pose.time >= launches[pose.clip].takeoff) {
      pose.time = launches[pose.clip].takeoff;
      stage = 'flight';
      return launches[pose.clip].heightRatio;
    }
    if (stage === 'land' && pose.time >= clips[pose.clip].duration) stage = '';
    return 0;
  }
  function sample(grounded, flight) {
    if (stage === 'flight') {
      const {takeoff, land} = launches[pose.clip];
      if (grounded) {
        stage = 'land';
        pose.time = land;
      } else pose.time = takeoff + (land - takeoff) * Math.max(0, Math.min(1, flight));
    }
    return stage ? pose : null;
  }
  return {begin,step,sample,reset(){stage='';},get pending(){return !!stage && stage !== 'land';},
    get crouching(){return stage === 'crouch' || stage === 'hold' || (stage === 'push' && pose.clip !== 'Gallop_Leap');}};
}
