// A held gesture belongs to the actor. Once released the field keeps its own
// position and clock, even if a different slot takes over on the next tick.
const {sin,cos,hypot,PI}=Math;
const ease=t=>t<=0?0:t>=1?1:t*t*(3-2*t);
export const AIRBLADE=6, SKYBREAK=7, TEMPEST=8, CINDER=9, FLASH=10, CALDERA=11,
  FAULT=12, STONE=13, UPHEAVAL=14;
import {rules} from './power-rules.js';
export const SLIP=15,CROSS=16,EYE=17,LANCE=18,KILN=19,WHEEL=20,BASTION=21,SKIP=22,PATH=23;
export const targeted=id=>[CALDERA,UPHEAVAL,EYE,KILN,BASTION].includes(id);
export function aimAt(p,power,floor){
  const reach=targeted(power)?Math.max(2,Math.min(12,6+9*p.pitch)):1.25;
  const x=p.x+reach*sin(p.yaw),z=p.z-reach*cos(p.yaw);
  return [x,floor(x,z),z];
}
// The hot tip trails the guided base, then catches up at rest. Keep
// the offset in metres and transfer it unchanged into the released cast.
function trailFlame(state,previous,next,dt){
  const drag=Math.exp(-8*dt),limit=.78*state.scale;
  const x=drag*(state.lagX+previous[0]-next[0]),z=drag*(state.lagZ+previous[2]-next[2]);
  const weight=limit/Math.max(limit,hypot(x,z));
  state.lagX=x*weight;state.lagZ=z*weight;
  // A second, slower layer trails the waist even after a direction change.
  // Limit vertical strain so looking up never turns the plume inside out.
  const follow=-Math.expm1(-9*dt);
  state.curlX+=follow*(state.lagX-state.curlX);
  state.curlZ+=follow*(state.lagZ-state.curlZ);
  state.lagY=Math.max(-.27*state.scale,Math.min(.36*state.scale,
    drag*(state.lagY+previous[1]-next[1])));
}
export function gesture(s,dt,p,held,power,floor,release,reset,scale=null,reach=3.2){
  if(!s.source){
    s.generated=true;s.power=power;
    s.free=scale!=null;
    if(s.free){s.scale=scale;s.reach=reach;s.lagX=s.lagY=s.lagZ=s.curlX=s.curlZ=0;}
  }
  if(!s.fall){
    s.pending||=!held;
    s.age+=dt;s.pose=ease(s.age/.29);s.yaw=p.yaw;
    if(s.free){
      const follow=-Math.expm1(-15*dt);
      s.scale+=((scale??s.scale)-s.scale)*follow;
      s.reach+=(reach-s.reach)*follow;
      s.lift=sin(p.pitch);
      const d=Math.max(s.reach,1.12+s.scale*.64);
      const x=p.x+d*sin(p.yaw),z=p.z-d*cos(p.yaw);
      const y=Math.max(floor(x,z)+.46*s.scale,p.y+1.28+s.lift*d);
      const h=s.source?follow:1;
      const next=[x,y,z].map((v,i)=>s.source?s.source[i]+h*(v-s.source[i]):v);
      if(power===LANCE && s.source)trailFlame(s,s.source,next,dt);
      s.source=next;
      const distance=d+Math.max(.16,3.4+s.lift*6);
      const tx=p.x+distance*sin(p.yaw),tz=p.z-distance*cos(p.yaw);
      s.aim=[tx,floor(tx,tz),tz];
    }else{
      s.aim=aimAt(p,s.power,floor);
      const x=p.x+2.36*sin(s.yaw),z=p.z-2.36*cos(s.yaw);
      s.source=[x,Math.max(p.y+1.16,floor(x,z)+.86),z];
    }
    if(s.pending && s.age>=(s.free?.26:rules[s.power].gather)){
      s.target=s.aim.slice();s.fall=dt/1.05;
      release(s,p);
    }
  }else{
    s.fall+=dt/1.05;
    s.pose=ease((s.age+s.fall*1.05)/.29)*(1-ease((s.fall*1.05-.19)/.37));
    if(!s.pose)reset();
  }
}

export const stoneLife=18;
export function createFields(floor,impact,bed=floor){
  const active=[],light=new Float32Array(4),gusts=[];
  function release(s,p){
    const id=s.power,yaw=s.yaw, dx=sin(yaw),dz=-cos(yaw);
    const aimed=targeted(id);
    const x=aimed?s.aim[0]:p.x,z=aimed?s.aim[2]:p.z;
    const f={id,x,z,originX:x,originZ:z,dx,dz,t:0,end:rules[id].duration,sites:[],boost:1};
    if(id===FLASH)for(const a of active){
      if((!a.free||a.t>=a.travel)&&(rules[a.id].element==='fire'&&a.id!==FLASH)&&hypot(a.x-x,a.z-z)<8 && a.t<a.end-.2){
        f.boost=1.55;a.end=a.t+.16;
      }
    }
    // Place each vent or fracture once. Rendering and interaction use the
    // same terrain sample and onset, regardless of display frame rate.
    function site(u,v,start,size){
      const X=x+dx*u-dz*v,Z=z+dz*u+dx*v;
      f.sites.push({x:X,z:Z,y:floor(X,Z),start,size});
    }
    if(s.free){
      const [X,Y,Z]=s.target;
      const travel=.21+Math.hypot(X-s.source[0],Z-s.source[2])*.034+(id===SKIP?.12:0);
      Object.assign(f,{free:true,lagX:s.lagX??0,lagY:s.lagY??0,lagZ:s.lagZ??0,
        curlX:s.curlX??0,curlZ:s.curlZ??0,phase:s.age,from:s.source.slice(),x:X,y:Y,z:Z,scale:s.scale,travel,
        end:travel+(id===LANCE?1.25:id===TEMPEST?.81:stoneLife)});
      if(id===SKIP)f.bed=bed(X,Z);
      f.sites.push({x:X,y:Y,z:Z,start:travel,size:s.scale*(id===SKIP?1.94:1.32)});
      active.push(f);return;
    }
    if(id===SLIP||id===LANCE||id===PATH){
      const step=id===PATH?.76:id===SLIP?.49:.93;
      for(let i=0;i<12;i++)site((id===PATH?.64:1)+step*i,0,.03+i*(id===PATH?.065:id===SLIP?.026:.054),id===PATH?1:.66);
    }else if(id===CROSS){
      for(let i=0;i<12;i++)for(const sign of [-1,1])site(1.5+i*.71,sign*(i-5)*.44,.05+i*.057,.86);
    }else if(id===EYE||id===KILN||id===WHEEL||id===BASTION){
      const count=id===BASTION?14:id===WHEEL?30:18;
      for(let i=0;i<count;i++){
        const u=i/(count-1),angle=id===BASTION?(u-.5)*4.95:id===WHEEL?u*7.1+(i%2)*PI:i*2.4;
        const r=id===BASTION?2.1:id===EYE?2.8*(1-u):id===WHEEL?1+3*u:1.65*Math.sqrt(u);
        site(r*cos(angle),r*sin(angle),.05+u*(id===KILN?.91:id===BASTION?.39:1.26),id===EYE?.7+u:id===KILN?1.1:1);
      }
      if(id===EYE)site(0,0,1.49,2.3);
    }else if(id===SKIP){
      for(let i=1;i<=3;i++)site(i*4,0,i*.39,.7+.44*i);
    }else if(aimed){
      for(let i=0;i<9;i++){
        const r=.59*Math.sqrt(i),a=i*2.4;
        site(r*cos(a),r*sin(a),.12+.153*i,1.1+.34*cos(i*4));
      }
    }else if(id===FLASH||id===TEMPEST){
      const count=id===FLASH?42:16;
      for(let i=0;i<count;i++){
        const start=id===FLASH?.08+.018*i:.12+i*.115;
        const a=id===FLASH?i*2.4:i*PI/8,r=id===FLASH?(1.45+6.3*start)*f.boost:1.65;
        site(r*cos(a),r*sin(a),start,id===FLASH?1.22:.72);
      }
    }else if(id!==STONE){
      for(let i=0;i<12;i++){
        const d=(id===FAULT?.97:1.85)+i*(id===SKYBREAK?.32:.57);
        site(d,id===FAULT?.19*sin(i*4):0,.08+i*(id===CINDER?.068:.039),.8+.23*sin(i*2));
      }
    }
    active.push(f);
  }
  // Resolve at the front that was actually touched, including an advancing
  // wave whose origin may now be several metres behind the contact.
  function react(x,z,element){
    let changed=false;
    for(const a of active){
      if(a.free && a.t<a.travel)continue;
      if(rules[a.id].element!=='fire'||a.end-a.t<=.23)continue;
      const near=a.id===FLASH?Math.abs(hypot(x-a.x,z-a.z)-(1.45+6.3*a.t)*a.boost)<1.5:
        a.sites.some(b=>a.t>=b.start && (a.id===KILN||a.t-b.start<.85) &&
          (x-b.x)**2+(z-b.z)**2<3.24);
      if(!near)continue;
      if(element==='water'){
        a.end=a.t+.22;
        changed=true;
      }else if(element==='air'&&!a.fanned){
        a.fanned=true;
        a.boost*=1.35;
        changed=true;
      }
    }
    return changed;
  }
  // One footprint drives blade flex, airborne material and water pressure.
  // Arc and travel distances stay independent of the wider influence radius.
  function gust(id,x,z,r,turn,force,heading,age,lift){
    gusts.push({id,x,z,r:r*1.16,turn,force,heading,age,lift,base:floor(x,z)});
  }
  function tick(dt,p,held){
    light.fill(0);gusts.length=0;
    // An aimed breeze moves loose material without spending the attack or
    // triggering its impact, dash or fire interaction before release.
    if(held?.source && !held.free && !held.fall && rules[held.power].element==='air'){
      const [x,y,z]=held.power===EYE?held.aim:held.source;
      const turn=held.power===TEMPEST?.91:held.power===CROSS?.65:.53;
      const force=(held.power===EYE?-.77:.84)*held.pose;
      gust(held.power,x,z,1.36+held.pose*.87,turn,force,held.yaw,held.age,Math.max(2.35,y-floor(x,z)));
    }
    if(held?.free && !held.fall && held.source){
      const [x,y,z]=held.source;
      if(held.power===TEMPEST)gust(TEMPEST,x,z,2.25*held.scale,.83,1.07*held.pose,held.yaw,held.age,y-floor(x,z));
      if(held.power===LANCE)light.set([x,z,0,held.scale*held.pose*.84]);
    }
    for(let i=active.length-1;i>=0;i--){
      const a=active[i],old=a.t;
      a.t+=dt;
      if(a.t>=a.end){active.splice(i,1);continue;}
      if(!a.free&&(a.id===TEMPEST||a.id===STONE&&old<.5)){
        a.x=p.x;a.z=p.z;
        if(a.id===STONE && a.t>=.5){
          const x=a.x+a.dx*1.3,z=a.z+a.dz*1.3;
          impact(x,floor(x,z),z,2,a.id);
        }
      }
      for(const b of a.sites)if(old<b.start&&a.t>=b.start ||
        a.id===KILN && a.t<4.45 && old>=b.start && Math.floor((old-b.start)/1.12)!==Math.floor((a.t-b.start)/1.12)){
        if(a.id===TEMPEST&&!a.free){
          b.x+=p.x-a.originX;b.z+=p.z-a.originZ;b.y=floor(b.x,b.z);
        }
        const element=rules[a.id].element;
        if(element==='air')react(b.x,b.z,element);
        impact(b.x,b.y,b.z,b.size*(a.fanned?1.35:1),a.id,Math.atan2(a.dx,-a.dz));
      }
      if(a.free){
        if(a.id===SKIP && old>=a.travel)continue;
        const previous=a.centre||a.from;
        a.centre=flightPoint(a);
        if(a.id===LANCE)trailFlame(a,previous,a.centre,dt);
        if(a.id===LANCE&&light[3]<a.scale)light.set([a.centre[0],a.centre[2],0,a.scale*ease((a.end-a.t)/.68)]);
        if(a.id===TEMPEST)gust(a.id,a.centre[0],a.centre[2],2.25*a.scale,
          .84*(1-ease((a.t-a.travel)/.31)),(1.07+.14*ease((.27-a.t)/.27))*ease((a.end-a.t)/.47),Math.atan2(a.dx,-a.dz),
          a.phase+a.t,Math.max(0,a.centre[1]-floor(a.centre[0],a.centre[2])));
        continue;
      }
      if(rules[a.id].element==='air'){
        const front=(u,v,r,turn,force)=>gust(a.id,a.x+a.dx*u-a.dz*v,a.z+a.dz*u+a.dx*v,
          r,turn,force,Math.atan2(a.dx,-a.dz),a.t,a.id===SKYBREAK?3.6:1.5);
        const force=(1.06+.13*ease((.34-a.t)/.23))*ease(a.t/.07)*ease((a.end-a.t)/.27);
        if(a.id===EYE)front(0,0,3.4,.22,a.t<1.48?-force*ease((1.48-a.t)/.23):1.7*force);
        else if(a.id===CROSS){
          const t=Math.min(1,a.t/.74);
          for(const side of [-1,1])front(1.5+7.8*t,side*(4.84*t-2.2),1.73,.36,force);
        }else if(a.id===SLIP)front(5.6*ease(a.t/.36),0,2.1,.21,force);
        else front(a.id===TEMPEST?0:a.id===AIRBLADE?1.56+12*a.t:1+4*a.t,0,3.2,a.id===TEMPEST?1:.14,force);
      }
      if(rules[a.id].element==='fire'){
        const reach=a.id===LANCE?Math.min(11.3,1+16*a.t):a.id===CINDER?Math.min(8.1,1.2+a.t*8.38):0;
        const power=ease(a.t/.13)*ease((a.end-a.t)/.42)*a.boost;
        if(power>light[3])light.set([a.x+a.dx*reach,a.z+a.dz*reach,a.id===FLASH?(1.45+a.t*6.3)*a.boost:0,power]);
      }
    }
  }
  function movement(p,dt,dx,dz){
    for(const f of active){
      if(f.id===SLIP&&f.t<.36){
        const d=5.6*(ease((f.t+dt)/.36)-ease(f.t/.36));
        dx+=d*f.dx;dz+=d*f.dz;
      }
      if(f.id===STONE&&f.t<.5){
        // Integrate the dash exactly, then let the ordinary terrain and
        // obstacle solver constrain the requested displacement.
        const d=4.4*(ease((f.t+dt)/.5)-ease(f.t/.5));
        dx+=d*f.dx;dz+=d*f.dz;
      }
      if(f.id===FAULT||f.id===BASTION||f.id===UPHEAVAL)for(const b of f.sites){
        const h=columnHeight(f,b);
        if(h<.2||p.y>b.y+h)continue;
        const x=p.x-b.x,z=p.z-b.z,r=hypot(x,z);
        if(r>.001&&hypot(x+dx,z+dz)<.52&&x*dx+z*dz<0){
          const v=(x*dx+z*dz)/(r*r);
          dx-=v*x;dz-=v*z;
        }
      }
    }
    return [dx,dz];
  }
  return {floor,active,release,react,tick,movement,light,gusts,reset(){active.length=gusts.length=0;light.fill(0);}};
}
export function columnHeight(f,b){
  const age=f.t-b.start;
  return b.size*ease(age/.19)*ease((f.end-f.t)/.57)*
    (f.id===FAULT?.76:f.id===PATH?.22:f.id===BASTION?1.54:1.53+.92*ease((1.28-age)/.51));
}

// Both the visible mass and its influence follow the same arc.
export function flightPoint(f){
  const u=Math.min(1,f.t/f.travel),v=1-u;
  return [v*f.from[0]+u*f.x,v*f.from[1]+u*f.y+u*v*(f.id===SKIP?3.4:1.18),v*f.from[2]+u*f.z];
}

// Keep one worn boulder. Its mass compresses on contact, rolls to a stop
// and sinks at the end. Footing and the visible crown use the same clock.
export function settledStone(f){
  const age=Math.max(0,f.t-f.travel),settle=ease(age/.32);
  const sink=ease((f.end-f.t)/1.6);
  const k=f.scale,press=.085*sin(PI*settle);
  const width=k*(.59+.016*settle+press);
  const height=k*(.79-.22*settle-press);
  const spin=.86*(f.phase+Math.min(f.t,f.travel)+.16*(1-(1-Math.min(1,age/.32))**2));
  const landing=ease((f.t/f.travel-.55)/.45);
  const y=(f.centre??f.from)[1]+(f.bed-f.y)*ease(age/.56)
    +k*(-.26+.39*landing-.19*settle-.36*press-.64*(1-sink));
  return {y,width,height,spin,settle};
}
