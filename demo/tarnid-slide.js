const EPSILON = 1e-6;
const LAND_LIMIT = 4.85;
const clamp01 = x => Math.max(0,Math.min(1,x));
const smooth = x => {const t=clamp01(x);return t*t*(3-2*t);};

export function tarnidSlide(){
  const ride={active:false,water:false,dig:0,lean:0,speed:0};
  let dx=0,dz=-1,brace=0,wantsBound=false,latched=false;

  function reset(){
    ride.active=ride.water=latched=false;
    ride.dig=ride.lean=ride.speed=brace=0;
  }
  function step(player,{dt,held,enabled,forward,steer,slopeX,slopeZ,depth}){
    const speed=Math.hypot(player.vx,player.vz);
    if(!held)latched=false;
    if(!ride.active){
      if(!enabled||!held||latched||!player.grounded||player.swimming||depth>.06||speed<2.12)return '';
      dx=player.vx/speed; dz=player.vz/speed;
      if(slopeX*dx+slopeZ*dz>.012)return '';
      latched=ride.active=true;
      brace=ride.dig=ride.lean=0;
      ride.speed=Math.min(LAND_LIMIT,speed*1.092);
    }
    if(ride.water && depth<.075)ride.water=false;
    if(!ride.water && depth>.24){ride.water=true;brace=0;}
    if(ride.water && !held){
      ride.active=ride.water=false;
      return 'swim';
    }
    if(!ride.water && !held && brace===0)wantsBound=forward>.15&&ride.speed>1.3;
    if(!ride.water && (!held||brace>0)){
      brace+=dt; wantsBound=wantsBound&&forward>.15;
    }
    ride.dig=smooth(brace/.25);
    const steerScale=smooth((ride.speed-.08)/.90);
    ride.lean+=(steer*steerScale*(1-ride.dig)-ride.lean)*-Math.expm1(-5*dt);
    if(ride.water){
      ride.speed+=(2.15*clamp01(forward)-ride.speed)*-Math.expm1(-.68*dt);
    }else{
      const gravity=-9.81*(slopeX*dx+slopeZ*dz)/(1+slopeX*slopeX+slopeZ*slopeZ);
      const drag=.33+(wantsBound?4.1:7.9)*ride.dig+1.2*smooth(depth/.24)*ride.speed;
      ride.speed=Math.min(LAND_LIMIT,Math.max(0,ride.speed+(gravity*(1-.85*ride.dig)-drag)*dt));
    }
    const r=ride.lean*dt*(ride.water?.86:1.03), c=Math.cos(r),s=Math.sin(r);
    const nextX=dx*c-dz*s;
    dz=dx*s+dz*c;
    dx=nextX;
    player.vx=ride.speed*dx;player.vz=ride.speed*dz;
    if(brace>=.29 && wantsBound && ride.speed>.73){
      ride.active=false;
      return 'bound';
    }
    if(brace>=.34&&ride.speed<EPSILON){
      ride.active=false;
      return 'stop';
    }
    return '';
  }
  return { ride, reset, step, get yaw(){return Math.atan2(dx,-dz);} };
}
