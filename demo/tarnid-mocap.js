// Dog end effectors in shoulder-height units. Keep each species' contact
// clock: a single source stride cannot span four different body lengths.
import {walk,trot,gallop,leap} from './tarnid-clips.js';

const tracks={Walk:walk,Trot:trot,Canter:gallop,Bound:gallop};
const sat=x=>Math.max(0,Math.min(1,x));
const ease=x=>sat(x)**2*(3-2*sat(x));
function read(track,t,col){
  const u=sat(t)*32,i=Math.min(31,Math.floor(u)),j=i*16+col;
  return (track[j]+(track[j+16]-track[j])*(u-i))*.0001;
}

export function quadrupedCapture(species,profile,height,rest){
  const reach=species.form==='heavy'?.68:species.form==='mineral'?.84:1;
  const home=rest.map(p=>p[2]);
  const body=new Float32Array(4);
  const offsets=rest.map(()=>new Float32Array(3));
  let active=false;
  function sample(name,phase,weight,pads){
    const jumping=name==='Leap',track=jumping?leap:tracks[name];
    if(!track || weight<=0)return;
    const gait=profile.clips[name];
    const sampleAt=(t,col)=>{
      const value=read(track,t,col);
      return name==='Canter' ? .55*value+.45*read(trot,t,col) : value;
    };
    // Close the body loop on the left hind strike. Each limb separately
    // traverses the captured swing from toe release to its next plant.
    const w=weight*reach;
    if(!pads){
      const blend=jumping ? ease(phase/.18)*ease((1-phase)/.18) : 1;
      for(let j=0;j<4;j++)body[j]+=blend*w*sampleAt(phase,j);
      return;
    }
    for(let i=0;i<4;i++){
      const clock=(phase+gait.phase[i])%1;
      const u=jumping ? phase : (clock-gait.duty[i])/(1-gait.duty[i]);
      if(u<=0 || u>=1)continue;
      const col=4+3*i,p=pads[i],o=offsets[i];
      const clearance=jumping ? 1 : ease((pads[i][1]-.025)/(.07*height));
      const motion=w*ease(u/.32)*ease((1-u)/.32)*clearance;
      const length=gait.stride*gait.duty[i];
      const z=home[i]+(jumping ? height*sampleAt(u,col+2) : length*(sampleAt(u,col+2)-.5));
      const y=height*sampleAt(u,col+1);
      // Scale the source clearance to the padded soles rather than
      // pulling the longer-legged rigs down to the dog's low trot.
      const rise=jumping ? y : Math.max(p[1]*.90,y*(name==='Walk'?1.55:name==='Trot'?2:1));
      // Work in the limb's reachable neighbourhood. Retain the sculpted
      // stance width and the authored bend plane, including Aven's helpers.
      const limit=height*(jumping?.23:.15);
      o[0]+=motion*.35*height*sampleAt(u,col);
      o[1]+=motion*.57*limit*Math.tanh((rise-p[1])/limit);
      const sweep=jumping ? 1 : ease(u/.5)*ease((1-u)/.5);
      o[2]+=motion*sweep*.75*limit*Math.tanh((z-p[2])/limit);
      active=true;
    }
  }
  function update(name,phase,outgoing,fade,flight,pads){
    active=false;
    if(!pads)body.fill(0);
    else for(const o of offsets)o.fill(0);
    if(outgoing)sample(outgoing.clip,outgoing.phase,1-fade,pads);
    if(flight!=null)sample('Leap',flight,fade,pads);
    else if(tracks[name])sample(name,phase,fade,pads);
    return active;
  }
  return {body,offsets,update};
}
