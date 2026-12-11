const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const cycle = t => (t % 1 + 1) % 1;

// Find the incoming pose with the closest supporting paws and stance progress.
// The same numerical phase can put opposite feet down in a walk and a bound.
export function matchFootfalls(from, phase, to, poseCost = () => 0) {
  let best = phase, least = Infinity;
  for(let step=0; step<48; step++) {
    const next = cycle(phase + step/48);
    let cost = .25 * Math.min(step, 48-step)/48 + poseCost(next);
    for(let paw=0; paw<4; paw++) {
      const a = cycle(phase + from.phase[paw]), b = cycle(next + to.phase[paw]);
      const da = from.duty[paw], db = to.duty[paw];
      // Allow a slightly early or late contact. Favour the paw deepest into
      // its stance when the gaits cannot have the same set of paws down.
      const load = a<da ? Math.sin(Math.PI*a/da) : 0;
      const loadNext = b<db ? Math.sin(Math.PI*b/db) : 0;
      cost += 2*load*(1-loadNext) + .55*loadNext*(1-load);
      if(a<da && b<db) cost += load * Math.abs(a/da - b/db);
    }
    if(cost<least) { least=cost; best=next; }
  }
  return best;
}

export function groundTravel(walkSpeed, stride, authoredSteps, startAcceleration=0) {
  const ramp = {clip:'', phase:0};
  let brakingStart = false;
  let driven = false, value = 0, rampSpeed = 0, active = false;

  function reset() {
    driven = active = brakingStart = false;
    value = rampSpeed = ramp.phase = 0;
    ramp.clip = '';
  }

  function speed(dt, target, eligible, actual, moving = target>.02) {
    if(!eligible) { reset(); return target; }
    if(!active) { active=true; value=actual; }
    if(target<-.02) {
      // The collision controller eases the reversal before the gait clock
      // starts to run backwards. The start/stop clips face forward.
      ramp.clip=''; driven=true; value=0;
      return target;
    }
    if(authoredSteps) {
      if(moving && !driven && (ramp.clip==='Walk_Stop' || (target>.09 && actual<.16))) {
        ramp.phase = ramp.clip ? 1-ramp.phase : 0;
        if(!ramp.clip) rampSpeed = Math.min(target,walkSpeed);
        brakingStart = false;
        ramp.clip = 'Walk_Start';
      } else if(!moving && ramp.clip!=='Walk_Stop' && (ramp.clip || (actual>.09 && actual<=walkSpeed+.13))) {
        brakingStart = startAcceleration>0 && ramp.clip==='Walk_Start';
        ramp.phase = ramp.clip ? 1-ramp.phase : 0;
        if(!ramp.clip) rampSpeed = Math.min(walkSpeed,Math.max(.18,value,actual));
        ramp.clip = 'Walk_Stop';
      }
    }
    driven = moving && (driven || target>.09 || !!ramp.clip);
    // Steering discounts the target while the body lines up. Refresh it
    // throughout the opening step so a low initial speed cannot linger.
    if(ramp.clip==='Walk_Start')rampSpeed=clamp(target,0,walkSpeed);
    if(startAcceleration && ramp.clip==='Walk_Start') {
      // Drive the authored pose by the distance of the first step. Its
      // integrated velocity curve runs from zero to half a stride.
      const next=value+clamp(rampSpeed-value,-startAcceleration*dt,startAcceleration*dt);
      const travel=t=>t**4*(2.5+t*(-3+t));
      const end=travel(ramp.phase)+next*dt/stride;
      value=next;
      if(end>=.5){ ramp.phase=1; ramp.clip=''; }
      else {
        let lo=ramp.phase,hi=1;
        for(let i=0;i<18;i++){
          const mid=(lo+hi)*.5;
          if(travel(mid)<end)lo=mid;else hi=mid;
        }
        ramp.phase=(lo+hi)*.5;
      }
      return value;
    }
    if(ramp.clip) {
      // Each authored ramp transports half a walk stride. Use its displacement
      // clock even on a sprint request, then continue through the running gaits.
      const starting=ramp.clip==='Walk_Start', previous=ramp.phase;
      ramp.phase = Math.min(1, previous + dt*Math.max(.65,rampSpeed/stride));
      const t=ramp.phase, ease=t*t*t*(10+t*(-15+6*t));
      const goal = rampSpeed*(starting ? ease : 1-ease);
      value = brakingStart ? Math.min(value,Math.max(goal,value-startAcceleration*dt)) : goal;
      if(t===1) ramp.clip='';
    } else {
      const change=(target-value)*-Math.expm1(-13*dt);
      value += clamp(change, -6.8*dt, 6.6*dt);
      if(value<.015 && target<.015) value=0;
    }
    return value;
  }
  return {ramp,speed,reset};
}
