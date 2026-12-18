import { chargeSeconds, chargedRatio, pushSeconds } from './fox-motion.js';
// Fallback for older staged profiles that don't carry their spring markers.
const launches = {
  Jump_Launch: { takeoff: .182, land: .572 },
  Jump_Launch_Far: { takeoff: .21, land: .66 },
  Gallop_Leap: { takeoff: .7755, land: 1.1955 }
};

export const avenClips = ['Walk_Start','Walk_Stop',
  'Jump_Start','Jump_Hold',...Object.keys(launches)];
export const brackenClips = ['Jump_Start','Jump_Hold','Jump_Launch','Running_Leap'];

export function avenJump(clips, timings=launches) {
  // Enter before the forepaw brace, even when the current stride is late.
  return authoredJump(clips, timings, 'Gallop_Leap', phase=>.55+.04*phase,
    'Jump_Launch_Far');
}

export function brackenJump(clips, {takeoff,land}) {
  const timing={takeoff,land};
  const run=clips.Running_Leap ? 'Running_Leap' : 'Jump_Launch';
  return authoredJump(clips,{Jump_Launch:timing,[run]:timing},run,()=>.065,
    'Jump_Launch',.105);
}

// All five actors share the button clock. A moving charge leaves the gait
// in control until release, so takeoff samples the current lead and footing.
// Actors without separate push clips use the same normalised anticipation.
export function jumpDrive(){
  return authoredJump();
}
function authoredJump(clips,timings,boundClip,approachTime,chargedClip,runningCatch=0){
  let stage='',heldTime=0,elapsed=0,inStride=false,entry=0,brace=0;
  const pose={clip:'',time:0};
  let leadPhase=0, onPush=null;
  function begin(moving=false,phase=0,prepare=null){
    if(stage && stage!=='land')return;
    heldTime=elapsed=0;
    inStride=moving;
    leadPhase=phase;
    onPush=prepare;
    stage='gather';
  }
  function crouch(seconds){
    if(!clips)return;
    const start=clips.Jump_Start.duration;
    pose.clip=seconds<start?'Jump_Start':'Jump_Hold';
    pose.time=seconds<start?seconds:(seconds-start)%clips.Jump_Hold.duration;
  }
  function step(dt,held,moving=inStride,phase=leadPhase){
    if(!stage || stage==='flight')return 0;
    if(stage==='land'){
      const end=inStride && runningCatch ? timings[pose.clip].land+runningCatch : clips[pose.clip].duration;
      pose.time+=dt;
      if(pose.time>=end)stage='';
      return 0;
    }
    if(stage==='gather'){
      inStride=moving;
      if(held){
        heldTime+=dt;
        if(!moving)crouch(heldTime);
        return 0;
      }
      stage='push';
      brace=clips && !moving ? .075*Math.max(0,1-heldTime/clips.Jump_Start.duration):0;
      if(clips){
        entry=moving?approachTime(phase):0;
        if(moving)onPush?.(entry,pushSeconds);
      }
    }
    elapsed+=dt;
    if(elapsed+1e-8<brace){
      crouch(heldTime+(clips.Jump_Start.duration-heldTime)*elapsed/brace);
      return 0;
    }
    const charged=heldTime>=chargeSeconds-1e-6;
    if(clips){
      pose.clip=inStride?boundClip:charged?chargedClip:'Jump_Launch';
      pose.time=entry+(timings[pose.clip].takeoff-entry)*Math.min(1,(elapsed-brace)/(pushSeconds-brace));
    }
    if(elapsed+1e-8<pushSeconds)return 0;
    stage=clips?'flight':'';
    return charged?chargedRatio:1;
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
    return clips && stage && !(stage==='gather' && inStride) ? pose : null;
  }
  return {begin,step,sample,reset(){stage='';onPush=null;},
    get pending(){return !!stage && stage!=='land';},
    get crouching(){return !inStride && (stage==='gather'||stage==='push');},
    get tension(){return stage==='gather'||stage==='push'?Math.min(1,heldTime/chargeSeconds):0;},
    get push(){
      if(stage==='gather' && !inStride)return .5*Math.min(1,heldTime/.22);
      if(stage!=='push')return -1;
      const start=inStride?0:.5*Math.min(1,heldTime/.22);
      return start+(1-start)*Math.min(1,elapsed/pushSeconds);
    }};
}
