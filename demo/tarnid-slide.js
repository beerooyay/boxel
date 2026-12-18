import { surfSpeed } from './fox-motion.js';
const clamp01 = x => Math.max(0,Math.min(1,x));
const smooth = x => {const t=clamp01(x);return t*t*(3-2*t);};

export const surfRiseSeconds=.54;

export function tarnidSlide(){
  const ride={active:false,water:false,dig:0,lean:0,speed:0,rise:1};
  let dx=0,dz=-1,brace=0,riseTime=surfRiseSeconds,initialDepth=0;

  function reset(){
    ride.active=ride.water=false;
    ride.rise=1;
    ride.dig=ride.lean=ride.speed=brace=0;
  }
  function step(player,{dt,held,enabled,forward,steer,depth,immersion=0,yaw=0}){
    if(!ride.active){
      if(!enabled || !held || !(player.grounded || player.swimming))return '';
      ride.speed=Math.hypot(player.vx,player.vz);
      dx=ride.speed>.25 ? player.vx/ride.speed : Math.sin(yaw);
      dz=ride.speed>.25 ? player.vz/ride.speed : -Math.cos(yaw);
      ride.active=true;
      ride.water=player.swimming;
      riseTime=player.swimming ? 0 : surfRiseSeconds;
      initialDepth=immersion;
      brace=ride.dig=ride.lean=0;
    }
    riseTime=Math.min(surfRiseSeconds,riseTime+dt);
    ride.rise=smooth(riseTime/surfRiseSeconds);
    if(depth<.075)ride.water=false;
    else if(depth>.24)ride.water=true;
    if(ride.water && !held){
      ride.active=ride.water=false;
      return 'swim';
    }
    // Forward input hands the current velocity back to ground locomotion.
    if(!held && forward>.15){
      ride.active=false;
      return 'travel';
    }
    brace=held ? 0 : brace+dt;
    ride.dig=smooth(brace/.25);
    ride.lean+=(steer*(1-ride.dig)-ride.lean)*-Math.expm1(-10*dt);
    if(held)ride.speed+=(surfSpeed-ride.speed)*-Math.expm1(-4.5*dt);
    else ride.speed=Math.max(0,ride.speed-15*dt);
    const r=ride.lean*dt*2.05, c=Math.cos(r), s=Math.sin(r);
    const nextX=dx*c-dz*s;
    dz=dx*s+dz*c;
    dx=nextX;
    player.vx=ride.speed*dx;player.vz=ride.speed*dz;
    if(!held && ride.speed===0){ride.active=false;return 'stop';}
    return '';
  }
  return {ride,reset,step,get immersion(){return initialDepth*(1-ride.rise);},get yaw(){return Math.atan2(dx,-dz);}};
}
