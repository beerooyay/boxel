// A held gesture belongs to the actor. Once released the field keeps its own
// position and clock, even if a different slot takes over on the next tick.
const {sin,cos,hypot,PI}=Math;
const ease=t=>t<=0?0:t>=1?1:t*t*(3-2*t);
export const AIRBLADE=6, SKYBREAK=7, TEMPEST=8, CINDER=9, FLASH=10, CALDERA=11,
  FAULT=12, STONE=13, UPHEAVAL=14;
const lifetime=[.72,1.12,2.35,1.47,.93,2.44,3.2,1.36,2.72];
export function aimAt(p,power,floor){
  const reach=power===CALDERA||power===UPHEAVAL?Math.max(2,Math.min(12,6+9*p.pitch)):1.25;
  const x=p.x+reach*sin(p.yaw),z=p.z-reach*cos(p.yaw);
  return [x,floor(x,z),z];
}
export function gesture(s,dt,p,held,power,floor,release,reset){
  if(!s.source){
    s.generated=true;s.power=power;
  }
  if(!s.fall){
    s.pending||=!held;
    s.age+=dt;s.pose=ease(s.age/.29);s.yaw=p.yaw;
    s.aim=aimAt(p,s.power,floor);
    const x=p.x+2.36*sin(s.yaw),z=p.z-2.36*cos(s.yaw);
    s.source=[x,Math.max(p.y+1.16,floor(x,z)+.86),z];
    if(s.pending && s.age>=.29){
      s.target=s.aim.slice();s.fall=dt/1.05;
      release(s,p);
    }
  }else{
    s.fall+=dt/1.05;
    s.pose=1-ease((s.fall*1.05-.19)/.37);
    if(!s.pose)reset();
  }
}

export function createFields(floor,impact){
  const active=[],light=new Float32Array(4),wind=new Float32Array(4);
  function release(s,p){
    const id=s.power,yaw=s.yaw, dx=sin(yaw),dz=-cos(yaw);
    const aimed=id===CALDERA||id===UPHEAVAL;
    const x=aimed?s.aim[0]:p.x,z=aimed?s.aim[2]:p.z;
    const f={id,x,z,originX:x,originZ:z,dx,dz,t:0,end:lifetime[id-6],sites:[],boost:1};
    if(id===FLASH)for(const a of active){
      if((a.id===CINDER||a.id===CALDERA)&&hypot(a.x-x,a.z-z)<8 && a.t<a.end-.2){
        f.boost=1.55;a.end=a.t+.16;
      }
    }
    // Place each vent or fracture once. Rendering and interaction use the
    // same terrain sample and onset, regardless of display frame rate.
    function site(u,v,start,size){
      const X=x+dx*u-dz*v,Z=z+dz*u+dx*v;
      f.sites.push({x:X,z:Z,y:floor(X,Z),start,size});
    }
    if(aimed){
      for(let i=0;i<9;i++){
        const r=.59*Math.sqrt(i),a=i*2.4;
        site(r*cos(a),r*sin(a),.12+.153*i,1.1+.34*cos(i*4));
      }
    }else if(id===FLASH||id===TEMPEST){
      for(let i=0;i<16;i++){
        const a=i*PI/8,r=id===FLASH?3.4*f.boost:1.65;
        site(r*cos(a),r*sin(a),id===FLASH?.31:.12+i*.115,.72);
      }
    }else if(id!==STONE){
      for(let i=0;i<12;i++){
        const d=(id===FAULT?.97:1.85)+i*(id===SKYBREAK?.32:.57);
        site(d,id===FAULT?.19*sin(i*4):0,.08+i*(id===CINDER?.068:.039),.8+.23*sin(i*2));
      }
    }
    active.push(f);
  }
  function tick(dt,p){
    light.fill(0);wind.fill(0);
    for(let i=active.length-1;i>=0;i--){
      const a=active[i],old=a.t;
      a.t+=dt;
      if(a.t>=a.end){active.splice(i,1);continue;}
      if(a.id===TEMPEST||a.id===STONE&&old<.5){
        a.x=p.x;a.z=p.z;
        if(a.id===STONE && a.t>=.5){
          const x=a.x+a.dx*1.3,z=a.z+a.dz*1.3;
          impact(x,floor(x,z),z,2,a.id);
        }
      }
      for(const b of a.sites)if(old<b.start&&a.t>=b.start){
        if(a.id===TEMPEST){
          b.x+=p.x-a.originX;b.z+=p.z-a.originZ;b.y=floor(b.x,b.z);
        }
        impact(b.x,b.y,b.z,b.size,a.id,Math.atan2(a.dx,-a.dz));
      }
      if(a.id<=TEMPEST&&!wind[3]){
        const reach=a.id===TEMPEST?0:a.id===AIRBLADE?1.56+12*a.t:1+4*a.t;
        const force=ease(a.t/.09)*ease((a.end-a.t)/.27);
        wind.set([a.x+a.dx*reach,a.z+a.dz*reach,a.id===TEMPEST?1:0,force]);
      }
      if(a.id>=CINDER&&a.id<=CALDERA){
        const reach=a.id===CINDER?Math.min(8.1,1.2+a.t*8.38):0;
        const power=ease(a.t/.13)*ease((a.end-a.t)/.42)*a.boost;
        if(power>light[3])light.set([a.x+a.dx*reach,a.z+a.dz*reach,a.id===FLASH?(1.45+a.t*6.3)*a.boost:0,power]);
      }
    }
  }
  function movement(p,dt,dx,dz){
    for(const f of active){
      if(f.id===STONE&&f.t<.5){
        // Integrate the dash exactly, then let the ordinary terrain and
        // obstacle solver constrain the requested displacement.
        const d=4.4*(ease((f.t+dt)/.5)-ease(f.t/.5));
        dx+=d*f.dx;dz+=d*f.dz;
      }
      if(f.id===FAULT)for(const b of f.sites){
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
  return {floor,active,release,tick,movement,light,wind,reset(){active.length=0;light.fill(0);wind.fill(0);}};
}
export function columnHeight(f,b){
  const age=f.t-b.start;
  return b.size*ease(age/.19)*ease((f.end-f.t)/.57)*
    (f.id===FAULT?.76:2.45*ease((1.28-age)/.51));
}
