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

// Shared acceleration. The authored opening/closing step is sampled from
// the distance covered, so the length of a rig's clip cannot slow the player.
export function groundTravel(walkSpeed, stride=0, authoredSteps=false) {
  const ramp={clip:'',phase:0};
  let value=0,active=false,driven=false,stopRate=0;
  function reset(){
    value=ramp.phase=0;
    active=driven=false;
    ramp.clip='';
  }
  function speed(dt,target,eligible,actual,moving=target>.02){
    if(!eligible){reset();return target;}
    if(!active){active=true;value=actual;}
    target=Math.max(0,target);
    if(authoredSteps){
      if(moving && !driven && (ramp.clip==='Walk_Stop'||(target>.09&&actual<.16))){
        ramp.phase=ramp.clip?1-ramp.phase:0;
        ramp.clip='Walk_Start';
      }else if(!moving && ramp.clip!=='Walk_Stop' && (ramp.clip || (actual>.09&&actual<=walkSpeed+.13))){
        ramp.phase=ramp.clip?1-ramp.phase:0;
        stopRate=(1-ramp.phase)/Math.max(.1,value);
        ramp.clip='Walk_Stop';
      }
    }
    driven=moving && (driven||target>.09||!!ramp.clip);
    // Respond quickly to first input and soften the last part of braking.
    const limit=value<walkSpeed && target>value ? 13 : 6.6;
    const change=(target-value)*-Math.expm1(-21*dt);
    // Opposing input asks for a plant and redirection. A normal release
    // still coasts through the closing stride.
    const brake=moving && target<.1 ? 12 : 7;
    value+=clamp(change,-brake*dt,limit*dt);
    if(value<.015 && target<.015)value=0;
    if(ramp.clip==='Walk_Stop'){
      // The stride shortens under braking. Unwind the remaining step
      // with the lost velocity, even when a tap ends midway through it.
      ramp.phase=1-stopRate*value;
      if(!value)ramp.clip='';
    }else if(ramp.clip==='Walk_Start'){
      const travel=t=>t**4*(2.5+t*(-3+t));
      const end=travel(ramp.phase)+value*dt/stride;
      if(end>=.5){
        ramp.phase=1;ramp.clip='';
      }else{
        let lo=0,hi=1;
        for(let i=0;i<16;i++){
          const mid=(lo+hi)*.5;
          if(travel(mid)<end)lo=mid;else hi=mid;
        }
        ramp.phase=hi;
      }
    }
    return value;
  }
  return {ramp,speed,reset};
}
