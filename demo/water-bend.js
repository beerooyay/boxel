import {rules,iceLife} from './power-rules.js';
import {gesture} from './elements.js';
import {parcelSurface} from './current-mesh.js';
const ease=t=>t<=0?0:t>=1?1:t*t*(3-2*t);
const mix=(a,b,t)=>a+(b-a)*t;
// Keep the water solver primed while aiming. Only free bending exposes
// that moving surface and its intake to the world before release.
export function visibleCurrent(s){
  return !!s.source && s.power<6 && (s.free || s.fall>0);
}
export function chargeLight(s){
  if(!s.source || s.free)return 0;
  const elapsed=s.fall*(s.power===3||s.power===4?iceLife(s.power):1.05);
  const ready=ease(s.age/rules[s.power].gather);
  return (.44*ease(s.age/.12)+.56*ready)*(1-ease(elapsed/.21))*(.95+.05*Math.sin(s.age*5));
}
export function createBend(level,bed,impact,connected=()=>true,generate=false,fields=null){
  const state={free:false,scale:1,source:null,aim:[0,0,0],target:null,age:0,fall:0,pose:0,dry:false,
    field:new Float32Array(4)};
  let retry=0, yaw=0, returning=false, strength=0;
  function reset(){
    state.source=state.target=state.guide=null;state.free=false;state.scale=1;state.reach=state.carry=state.lift=0;
    state.generated=state.wetEnd=false;state.power=null;
    state.pose=state.age=state.fall=retry=0;
    returning=state.dry=state.pending=false;
    state.field.fill(0);
  }
  function wet(x,z){
    const y=level(x,z);
    return y-bed(x,z)>.11 && connected(x,z)?[x,y,z]:null;
  }
  function find(p){
    // Keep the intake in the forward cone so it never crosses the caster.
    for(let r=2;r<=8;r+=1.5)for(let k=0;k<5;k++){
      const a=p.yaw+(k%2?1:-1)*Math.ceil(k/2)*Math.PI/8;
      const point=wet(p.x+r*Math.sin(a),p.z-r*Math.cos(a));
      if(point)return point;
    }
    return null;
  }
  function update(dt,p,held,power=0,freeScale=null,reachSetting=3.2){
    const s=state;
    if(fields && (s.source?s.power>=6:held&&power>=6)){
      gesture(s,dt,p,held,power,fields.floor,fields.release,reset,freeScale,reachSetting);
      return;
    }
    if(!s.source){
      if(!held){s.dry=false;retry=0;return;}
      retry-=dt;
      if(retry>0)return;
      s.source=find(p);
      s.power=power;
      s.free=freeScale!=null;
      if(s.free){s.scale=freeScale;s.reach=reachSetting;}
      s.generated=!s.source && generate;
      if(s.generated)s.source=[p.x+2*Math.sin(p.yaw),p.y+1,p.z-2*Math.cos(p.yaw)];
      s.dry=!s.source;
      if(s.dry){retry=.18;return;}
      yaw=p.yaw;
      s.aim.splice(0,3,...s.source);
      s.yaw=yaw;
      if(s.free && !s.generated)impact(...s.source,.38);
    }
    const [x,y,z]=s.source;
    if(!held && !returning)s.pending=true;
    // A tap completes the gather before release. Ice must have time to
    // crystallize before the platform can carry the traveler.
    const minimum=rules[s.power].gather;
    if(!returning && s.pending && s.age>=minimum){
      returning=true;s.pending=false;
      if(!s.free && !s.generated && s.carry<1)impact(...s.source,.38*(1-s.carry));
      strength=ease(s.age/.44);
      const reach=s.free?Math.max(2.4,Math.min(11,s.reach+3.4+p.pitch*6)):s.power===2?2.45:s.power===5?4:7;
      // Lead the landing by the forward travel during release and flight.
      const speed=Math.max(0,(p.vx||0)*Math.sin(yaw)-(p.vz||0)*Math.cos(yaw));
      const range=reach+Math.min(5,speed*.61);
      const tx=p.x+range*Math.sin(yaw),tz=p.z-range*Math.cos(yaw);
      const point=wet(tx,tz);
      s.target=point||[tx,bed(tx,tz),tz];
      s.wetEnd=!!point;
      if(s.power===3||s.power===4){
        s.target=s.aim.slice();s.wetEnd=false;
      }
    }
    if(!returning){
      s.age+=dt;
      if(s.free && freeScale!=null)s.scale=mix(s.scale,freeScale,-Math.expm1(-9*dt));
      const follow=-Math.expm1(-(s.free?16:10)*dt);
      yaw+=Math.atan2(Math.sin(p.yaw-yaw),Math.cos(p.yaw-yaw))*follow;
      if(s.free)s.reach=mix(s.reach,reachSetting,-Math.expm1(-9*dt));
      const fx=Math.sin(yaw),fz=-Math.cos(yaw);
      const speed=Math.hypot(p.vx||0,p.vz||0);
      const reach=(s.free?Math.max(1.95,s.reach+.54*(s.scale-1)):2.82+.19*Math.sin(s.age*2))
        +Math.min(1.4,.17*speed);
      const dx=x-p.x,dz=z-p.z;
      // Cut the supply smoothly as we pass the lake intake. Detached
      // parcels continue with the actor until an actual input release.
      const intake=dx*fx+dz*fz;
      s.carry=s.generated?1:Math.max(s.carry||0,1-ease((intake-1.32)/.62),ease((Math.hypot(dx,dz)-6)/3));
      const lead=2+Math.min(.9,.12*speed);
      const gx=p.x+lead*fx,gz=p.z+lead*fz;
      s.guide=[gx,Math.max(p.y+1.06,level(gx,gz)+.38,bed(gx,gz)+.4),gz];
      if(s.generated)s.source=s.guide.slice();
      if(s.free)s.lift=Math.sin(p.pitch);
      const ax=p.x+fx*reach,az=p.z+fz*reach;
      const height=s.free?p.y+1.35+Math.sin(p.pitch)*reach:
        Math.max(p.y+1.52,level(ax,az)+1.12)+Math.max(-.6,Math.min(1.2,p.pitch*1.8));
      s.aim[0]=ax;s.aim[2]=az;
      s.aim[1]=Math.max(mix(s.aim[1],height,follow),level(ax,az)+.15,bed(ax,az)+.2);
      s.yaw=yaw;s.pose=ease(s.age/.35);
      s.field.set([x,z,.86*s.scale,s.free?-.18*s.pose*(1-s.carry):0]);
    }else{
      const before=s.fall;
      const frozen=s.power===3||s.power===4;
      s.fall+=dt/(frozen?iceLife(s.power):generate?1.05:.82);
      // Keep the arms engaged through follow-through before easing into
      // locomotion. The ice may persist long after the gesture ends.
      const elapsed=s.fall*(frozen?iceLife(s.power):generate?1.05:.82);
      s.pose=ease(s.age/.40)*(1-ease((elapsed-(s.power===5?.27:.16))/.46));
      if(s.fall<.35)s.field[3]=s.generated?0:-.18*strength*(1-s.carry)*(1-ease(s.fall/(frozen?.08:.35)));
      else {
        const [tx,ty,tz]=s.target;
        const pulse=ease((s.fall-.42)/.28)*(1-ease((s.fall-.7)/.30));
        s.field.set([tx,tz,.58+s.fall*.66,s.wetEnd?.31*strength*pulse:0]);
        if(!generate && before<.68 && s.fall>=.68)impact(tx,ty,tz,1.6*strength);
      }
      if(s.fall>=1)reset();
    }
  }
  return {state,update,reset};
}

// Compact, differentiable depression at the intake and a widening bulge
// at re-entry. Use the same height and slope in both water passes.
export const bendField=`
uniform vec4 uIntake;
vec3 bentSurface(vec2 p){
  if(uIntake.w==0.)return vec3(0.);
  vec2 d=(p-uIntake.xy)/uIntake.z;
  float f=max(0.,1.-dot(d,d));
  return uIntake.w*vec3(f*f,-4.*d*f/uIntake.z);
}`;

export function createCurrent(gl,program,world,waterFragment){
  const shader=program(world+`
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
uniform vec3 uRoot;
uniform vec2 uPhase;
out vec3 vWP,vSkin;
out vec4 vLake;
out float vDepth,vWave,vGust,vOpacity;
out vec2 vCurrent,vBedSlope;
void main(){
  vWP=position; vSkin=normal/max(length(normal),.001);
  vGust=max(0.,windWave(vWP.xz)*uWind);
  vWave=(waterWave(vWP.xz,uTime).x+surfaceAt(vWP.xz).x)*(1.-uPhase.y);
  vWP.y+=vWave;
  vOpacity=uPhase.x;
  vDepth=.19+.1*min(1.,length(normal));
  vCurrent=vec2(0.); vBedSlope=vec2(0.);
  vLake=project(uRoot+vec3(.24*vSkin.x,vWave,.24*vSkin.z));
  gl_Position=project(vWP);
}`,'#define LIFTED_WATER\n'+waterFragment);
  function buffers(){
    const mesh=gl.createVertexArray(),vbo=gl.createBuffer(),ibo=gl.createBuffer();
    gl.bindVertexArray(mesh);
    gl.bindBuffer(gl.ARRAY_BUFFER,vbo);
    for(let i=0;i<2;i++){
      gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,3,gl.FLOAT,false,24,i*12);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ibo);
    gl.bindVertexArray(null);
    return {mesh,vbo,ibo};
  }
  const stream=buffers(),ice=[buffers(),buffers()];
  function draw(s,particles){
    if(!particles.length)return;
    // Settled ice only changes optically. Keep one surface per construct
    // while other powers continue streaming their own geometry.
    const stable=(s.power===3||s.power===4)&&s.fall>=.12;
    if(stable&&s.fall>=.91)return;
    const slot=stable?ice[s.power-3]:stream;
    gl.bindVertexArray(slot.mesh);
    if(!stable || slot.owner!==particles[0]){
      const {vertices,indices}=parcelSurface(particles,s.power,s.scale);
      gl.bindBuffer(gl.ARRAY_BUFFER,slot.vbo);
      gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.STREAM_DRAW);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STREAM_DRAW);
      slot.count=indices.length;
      slot.owner=particles[0];
    }
    const frozen=particles.reduce((v,p)=>v+(p.ice||0),0)/particles.length;
    gl.uniform3fv(shader.u('uRoot'),s.source);
    const onset=s.free?1:ease(s.fall*(s.power===3||s.power===4?iceLife(s.power):1.05)/.095);
    gl.uniform2f(shader.u('uPhase'),onset*(s.power>=3?1:1-ease((s.fall-.78)/.22)),frozen);
    gl.uniform1f(shader.u('uGenerated'),s.carry);
    gl.uniform1f(shader.u('uFracture'),s.power===4||s.power===3?ease((s.fall-.48)/.43):0);
    if(slot.count)gl.drawElements(gl.TRIANGLES,slot.count,gl.UNSIGNED_SHORT,0);
    gl.bindVertexArray(null);
  }
  return {shader,draw};
}

// Clip only the inward component so motion slides along either face.
export function barricadeMove(s,p,dx,dz,bed){
  if(s.power!==4 || !s.target || !s.fall || s.fall>=.91)return [dx,dz];
  const x=p.x-s.target[0],z=p.z-s.target[2],fx=Math.sin(s.yaw),fz=-Math.cos(s.yaw);
  const side=-(x+dx)*fz+(z+dz)*fx;
  if(Math.abs(side)>1.73 || p.y>bed(s.target[0]-fz*side,s.target[2]+fx*side)+1.8)return [dx,dz];
  const d=x*fx+z*fz, sign=d<0?-1:1;
  const oldSide=-x*fz+z*fx;
  if(Math.abs(oldSide)>=1.73 && Math.abs(d)<.46){
    const correction=Math.sign(oldSide)*1.73-side;
    return [dx-fz*correction,dz+fx*correction];
  }
  const inward=-sign*(dx*fx+dz*fz);
  const stop=Math.max(0,inward-Math.max(0,Math.abs(d)-.46))*sign;
  return [dx+fx*stop,dz+fz*stop];
}
