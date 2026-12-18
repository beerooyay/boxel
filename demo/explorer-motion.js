// Retarget CMU world-space landmarks to the suit. Metres, radians and
// unit vectors, stored in thousandths. Left strike is phase zero.
import {walk as walking,run as jogging,sprint as running,jump} from './explorer-clips.js';

const width=32;
const mix=(a,b,t)=>a+(b-a)*t;
// Smooth the cyclic root channel across the strike, with equal weight
// on either side. This adds no playback lag or change to the foot clock.
function softenRoot(data){
  const out=Float32Array.from(data);
  const window=[1,4,6,4,1];
  for(let i=0;i<48;i++){
    out[i*width]=window.reduce((v,w,j)=>v+w*data[((i+j+46)%48)*width],0)/16;
  }
  return out;
}
const walk=softenRoot(walking),run=softenRoot(jogging),sprint=softenRoot(running);
function sample(data,u,out){
  const t=u*48,i=Math.floor(t),k=i*width;
  const next=data===jump ? Math.min(k+width,width*48) : (k+width)%(width*48);
  for(let j=0;j<width;j++)out[j]=mix(data[k+j],data[next+j],t-i)*.001;
}

// One shared phase for all gait clips. Mirroring a leap swaps the limbs
// AND reflects the lateral components, preserving the current lead.
export function motionClips(){
  const pose=new Float32Array(width),other=new Float32Array(width),leap=new Float32Array(width);
  function update(cycle,pace,flight,lead,amount){
    const low=pace<=1;
    sample(low?walk:run,cycle,pose);
    sample(low?run:sprint,cycle,other);
    const t=low?pace:pace-1;
    for(let i=0;i<width;i++)pose[i]=mix(pose[i],other[i],t);
    if(amount>0){
      // CMU 49_05 leaves the ground at frame 46 and lands at 109.
      sample(jump,(17+63*flight)/94,leap);
      if(lead<0){
        for(let j=8;j<20;j++){
          const a=leap[j];leap[j]=leap[j+12];leap[j+12]=a;
        }
        for(const j of [1,2,3,4,6,8,12,13,16,20,24,25,28])leap[j]*=-1;
      }
      // Root height comes from collision physics. Only blend the
      // angles and directions here, keeping both sets of foot goals.
      for(let j=2;j<width;j++){
        if(j>=8 && (j-8)%12<4)continue;
        pose[j]=mix(pose[j],leap[j],amount);
      }
    }
  }
  return {pose,leap,update};
}

// Preserve pose and incoming velocity across discontinuous target changes.
// The residual decays critically without delaying steady-state sampling.
export function inertialChannels(){
  const last=new Float64Array(32),velocity=last.slice(),offset=last.slice(),rate=last.slice();
  let ready=false;
  return function follow(i,target,dt,reset){
    if(!dt)return target;
    if(reset && ready){
      offset[i]=last[i]-target;
      rate[i]=Math.max(-4,Math.min(4,velocity[i]));
    }
    const omega=34,e=Math.exp(-omega*dt),v=(rate[i]+omega*offset[i])*dt;
    offset[i]=(offset[i]+v)*e;
    rate[i]=(rate[i]-omega*v)*e;
    const value=target+offset[i];
    velocity[i]=(value-last[i])/dt;
    last[i]=value;ready=true;
    return value;
  };
}
