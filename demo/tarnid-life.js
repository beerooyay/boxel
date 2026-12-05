// Reactive secondary motion over the baked authored clips.
//
// The clips own the gait. This layer owns what a clip cannot know: where the
// creature is turning, how hard it just accelerated, how long it was in the
// air, how it leans into a slide. Small damped springs turn those signals
// into head lead and gaze stabilisation, landing give through the spine and
// neck, and follow-through down every plume, each plume tuned slightly
// differently from a seed so the tails ripple instead of moving as one.
const TAU = Math.PI*2;
const clamp = (v,min=0,max=1) => Math.max(min,Math.min(max,v));
const ease = (rate,dt) => -Math.expm1(-rate*dt);

function spring(hz, damping){ return {x:0, v:0, w:TAU*hz, z:damping}; }
function drive(s, target, dt){
  for(let left=dt; left>1e-6; left-=1/240){
    const h=Math.min(left,1/240);
    s.v+=(s.w*s.w*(target-s.x)-2*s.z*s.w*s.v)*h;
    s.x+=s.v*h;
  }
  return s.x;
}
function random(seed){
  let a=(Math.imul(seed|0,2654435761)^0x9e3779b9)>>>0||1;
  return ()=>{a^=a<<13;a^=a>>>17;a^=a<<5;return (a>>>0)/4294967296;};
}
const wrap = a => Math.atan2(Math.sin(a),Math.cos(a));
// Signs: a positive turn is to the right; model +X is the creature's left, and
// tilt(m,2,0,+a) swings the nose toward +X. The head leads into a turn and the
// plumes, lagging in the world, end up on the inside of it.
// How strongly the head holds still against the chest bob, per gait.
const GAZE={Idle:.15,Walk:.35,Scramble:.3,Trot:.5,Canter:.6,Bound:.68,Leap:.4,Slide:.55,Swim:.3};

export function createLife(node, tilt, seed=0){
  const r=random(seed+0x51ed);
  const neck=['Neck','neck_02','neck_03'].map(node).filter(i=>i>=0), head=node('Head');
  const spine=['spine_01','spine_02','spine_03','Chest'].map(node).filter(i=>i>=0);
  const chest=node('Chest'), pelvis=node('Pelvis'), tailRoot=node('TailBase');
  // Limb carriage: open the elbows and stifles a little and keep the pads
  // flat. tilt(m,0,1,+a) swings a hanging bone toward +X (the left side).
  // Degrees: upper bone out, lower bone back in, paw flattened.
  const splay=new Map();
  for(const [side,s,sign] of [['L','l',1],['R','r',-1]]){
    const set=(names,deg)=>{const i=names.map(node).find(j=>j>=0)??-1;if(i>=0)splay.set(i,sign*deg*Math.PI/180);};
    set(['UpperFore_'+side],6.5); set(['LowerFore_'+side],-2.5); set(['wrist_'+s],-2); set(['ForePaw_'+side],-4);
    // Hinds stood bowed (hocks out, paws in): angle the metatarsus back out
    // under the hock and bring the shin in.
    set(['Thigh_'+side],2); set(['Shin_'+side],-2.5); set(['foot_'+s],5); set(['hock_'+s],2.5);
    set(['toejoint_'+s],-2.25); set(['HindPaw_'+side],-4.5);
  }
  const plumeOf=new Map();
  const plumes=['upper_l','upper_r','lower_l','lower_r'].map(name=>{
    const bones=[1,2,3,4,5,6].map(k=>node(`plume_${name}_0${k}`));
    if(bones.some(i=>i<0)) return null;
    const hz=1.9+.5*r(), damping=.28+.12*r();
    const plume={gain:.85+.3*r(), lag:.8+.4*r(),
      yaw:bones.map((_,k)=>spring(hz*(1-.07*k),damping)),
      pitch:bones.map((_,k)=>spring(hz*1.1*(1-.07*k),damping+.05))};
    bones.forEach((bone,k)=>plumeOf.set(bone,[plume,k]));
    return plume;
  }).filter(Boolean);
  const phase=Array.from({length:6},()=>r()*TAU);
  const look={yaw:spring(1.5,.55),pitch:spring(1.7,.5)}, surge=spring(1.4,.45);
  const impact=spring(3.1,.32), gather=spring(2.4,.7), flex=spring(1.2,.8);
  let time=r()*100, lastPace=0, accel=0, air=0, wasAirborne=false;
  let pelvisYaw=null, yawRate=0, chestPitch=0, chestRoll=0, chestAvg=null, rollAvg=0, gaze=.3;
  let tailYaw=0, tailPitch=0;

  // Low, never-repeating drift for idle attention and lazy tails.
  const drift=(k,rate)=>(Math.sin(rate*time+phase[k])+.6*Math.sin(rate*2.71*time+phase[k+1])
    +.35*Math.sin(rate*6.13*time+phase[(k+2)%6]))/1.95;

  function advance(s){
    const {dt}=s;
    if(dt<=0) return;
    time+=dt;
    accel=accel+(clamp((s.pace-lastPace)/dt,-8,8)-accel)*ease(9,dt);
    lastPace=s.pace;
    const idle=1-clamp(s.pace/.4), moving=clamp(s.pace/1.5);
    chestAvg=chestAvg===null?chestPitch:chestAvg+(chestPitch-chestAvg)*ease(2,dt);
    rollAvg+=(chestRoll-rollAvg)*ease(2,dt);
    gaze+=((GAZE[s.gait]??.3)-gaze)*ease(4,dt);
    // Airtime gathers into the landing; a long flight lands harder.
    if(s.airborne) air+=dt;
    else if(wasAirborne){ impact.v-=2.2+5*clamp(air/.6); air=0; }
    wasAirborne=s.airborne;
    const up=s.airborne?s.rise:0;
    const n0=drift(0,.29), n1=drift(1,.37), n2=drift(2,.21), n3=drift(3,.45);
    drive(look.yaw, -.30*s.turn + idle*.24*n0 - .16*s.lean, dt);
    drive(look.pitch, .022*accel*moving + idle*.07*n1 + (s.airborne?.20*clamp(-up):0) - .10*s.load, dt);
    drive(surge, .03*accel, dt);
    drive(impact, 0, dt);
    drive(gather, s.crouch, dt);
    drive(flex, s.turn*moving, dt);
    // Plumes trail the body: they lag body yaw, stream below a rising leap,
    // flick up as the spine compresses, and steer against a slide.
    tailYaw=.5*s.turn - .10*yawRate + idle*.22*n2 + .45*s.lean;
    tailPitch=-.30*up - 1.3*impact.x + .10*s.load - .25*gather.x - .5*surge.x + idle*.07*n3;
    for(const plume of plumes){
      let yaw=tailYaw*plume.gain, pitch=tailPitch*plume.gain;
      for(let k=0;k<plume.yaw.length;k++){
        yaw=drive(plume.yaw[k], yaw, dt*plume.lag);
        pitch=drive(plume.pitch[k], pitch, dt*plume.lag);
      }
    }
  }

  // Called for every bone as its world matrix is finished, before its children.
  function adjust(i, world, dt=1/60){
    const m=world[i];
    const open=splay.get(i);
    if(open) tilt(m,0,1,open);
    if(i===pelvis){
      const yaw=Math.atan2(m[4],m[6]);
      if(pelvisYaw!==null) yawRate+=(clamp(wrap(yaw-pelvisYaw)/dt,-6,6)-yawRate)*.25;
      pelvisYaw=yaw;
    }
    if(spine.includes(i)){
      const n=spine.length;
      tilt(m,1,2,(-.07*impact.x + .5*surge.x + .05*gather.x)/n);
      tilt(m,2,0,-.06*flex.x/n);
    }
    if(i===neck[0]){
      const c=world[chest];
      chestPitch=Math.atan2(c[5],Math.hypot(c[4],c[6]));
      chestRoll=Math.asin(clamp(c[1],-1,1));
    }
    const share=i===neck[0]?.45:i===neck[neck.length-1]&&neck.length>1?.25:i===head?.3:0;
    if(share){
      const hold=i===head?.4:i===neck[0]?.6:0;
      tilt(m,2,0,share*look.yaw.x);
      tilt(m,1,2,share*(look.pitch.x - .14*impact.x) + hold*gaze*(chestPitch-chestAvg));
      tilt(m,0,1,-hold*gaze*(chestRoll-rollAvg));
    }
    if(i===tailRoot){ tilt(m,2,0,.25*tailYaw); }
    const segment=plumeOf.get(i);
    if(segment){
      const [plume,k]=segment;
      tilt(m,2,0,.32*plume.yaw[k].x);
      tilt(m,1,2,.30*plume.pitch[k].x);
    }
  }

  return {advance, adjust, get compression(){ return impact.x; }};
}
