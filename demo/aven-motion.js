// Fallback for older staged profiles that don't carry their spring markers.
const launches = {
  Jump_Launch: { takeoff: .182, land: .572, heightRatio: 1 },
  Jump_Launch_Far: { takeoff: .21, land: .66, heightRatio: .50/.38 },
  Gallop_Leap: { takeoff: .7755, land: 1.1955, heightRatio: 1 }
};

export const avenClips = ['Walk_Start','Walk_Stop',
  'Jump_Start','Jump_Hold',...Object.keys(launches)];
export const brackenClips = ['Jump_Start','Jump_Hold','Jump_Launch','Running_Leap'];

export function avenJump(clips, timings=launches) {
  // Enter before the forepaw brace, even when the current stride is late.
  return authoredJump(clips, timings, 'Gallop_Leap', phase=>.55+.04*phase,
    'Jump_Launch_Far', timings.Jump_Launch_Far.heightRatio);
}

export function brackenJump(clips, {takeoff,land,chargedHeight}) {
  const timing={takeoff,land,heightRatio:1};
  const run=clips.Running_Leap ? 'Running_Leap' : 'Jump_Launch';
  return authoredJump(clips,{Jump_Launch:timing,[run]:timing},run,()=>.065,
    'Jump_Launch',chargedHeight,.105);
}

// Input owns anticipation. Collision owns travel and the instant the first
// forepaw lands. After contact, the rest of the recorded landing plays out.
function authoredJump(clips, timings, boundClip, approachTime, chargedClip, chargedHeight, runningCatch = 0) {
  let stage = '', heldTime = 0, inStride = false, charged = false;
  const pose = { clip: '', time: 0 };
  function begin(bounding, stridePhase) {
    if (stage && stage !== 'land') return;
    heldTime = 0;
    inStride = bounding;
    charged = false;
    stage = bounding ? 'push' : 'crouch';
    pose.clip = bounding ? boundClip : 'Jump_Start';
    pose.time = bounding ? approachTime(stridePhase) : 0;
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
      charged = heldTime >= .6 - 1e-6;
      pose.clip = charged ? chargedClip : 'Jump_Launch';
      pose.time = 0;
      return 0;
    }
    pose.time += dt * (stage === 'push' && pose.clip === 'Jump_Launch' && !charged ? 1.6 : 1);
    if (stage === 'push' && pose.time >= timings[pose.clip].takeoff) {
      pose.time = timings[pose.clip].takeoff;
      stage = 'flight';
      return charged ? chargedHeight : timings[pose.clip].heightRatio;
    }
    // At running speed the first forepaw catch flows back into the bound.
    // Standing jumps play the rest of the compression and recovery.
    const recoveryEnd = inStride && runningCatch ? timings[pose.clip].land+runningCatch : clips[pose.clip].duration;
    if (stage === 'land' && pose.time >= recoveryEnd) stage = '';
    return 0;
  }
  function sample(grounded, flight) {
    if (stage === 'flight') {
      const {takeoff, land} = timings[pose.clip];
      if (grounded) {
        stage = 'land';
        pose.time = land;
      } else {
        // The airborne clip is much shorter than the ballistic arc. Gather
        // promptly and stretch the float around the apex, preserving contacts.
        const t=Math.max(0,Math.min(1,flight));
        const progress=t+.32*t*(1-t)*(1-2*t);
        pose.time=takeoff+(land-takeoff)*progress;
      }
    }
    return stage ? pose : null;
  }
  return {begin,step,sample,reset(){stage='';},get pending(){return !!stage && stage !== 'land';},
    get crouching(){return stage === 'crouch' || stage === 'hold' || (stage === 'push' && !inStride);}};
}
