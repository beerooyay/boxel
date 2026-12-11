const clamp01 = x => Math.max(0,Math.min(1,x));
const smooth = x => {const t=clamp01(x);return t*t*(3-2*t);};

export function tarnidSlide(){
  const ride={active:false,water:false,dig:0,lean:0,speed:0};
  let dx=0,dz=-1,brace=0,wantsBound=false;

  function reset(){
    ride.active=ride.water=wantsBound=false;
    ride.dig=ride.lean=ride.speed=brace=0;
  }
  function step(player,{dt,held,enabled,forward,steer,depth,yaw=0,runSpeed=4.2}){
    if(!ride.active){
      if(!enabled || !held || !(player.grounded || player.swimming))return '';
      ride.speed=Math.hypot(player.vx,player.vz);
      dx=ride.speed>.25 ? player.vx/ride.speed : Math.sin(yaw);
      dz=ride.speed>.25 ? player.vz/ride.speed : -Math.cos(yaw);
      ride.active=true;
      ride.water=player.swimming;
      brace=ride.dig=ride.lean=0;
    }
    if(depth<.075)ride.water=false;
    else if(depth>.24)ride.water=true;
    if(ride.water && !held){
      ride.active=ride.water=false;
      return 'swim';
    }
    if(held)brace=0;
    else{
      if(brace===0)wantsBound=forward>.15 && ride.speed>1.3;
      brace+=dt;
      wantsBound=wantsBound && forward>.15;
    }
    ride.dig=smooth(brace/.25);
    ride.lean+=(steer*(1-ride.dig)-ride.lean)*-Math.expm1(-10*dt);
    if(held)ride.speed+=(1.392*runSpeed-ride.speed)*-Math.expm1(-4.5*dt);
    else ride.speed=Math.max(0,ride.speed-(wantsBound?5:15)*dt);
    const r=ride.lean*dt*2.05, c=Math.cos(r), s=Math.sin(r);
    const nextX=dx*c-dz*s;
    dz=dx*s+dz*c;
    dx=nextX;
    player.vx=ride.speed*dx;player.vz=ride.speed*dz;
    if(brace>=.29 && wantsBound && ride.speed>.73){ride.active=false;return 'bound';}
    if(!held && ride.speed===0){ride.active=false;return 'stop';}
    return '';
  }
  return {ride,reset,step,get yaw(){return Math.atan2(dx,-dz);}};
}
