// These are ground locations, so the terrain, the player and the map share coordinates.
import { spring, summit } from './landmarks.js';
import { lakeOutlets, outletPoint } from './lake-outlets.js';

const rings = { id:'rings', name:'Amber Ring', point:[15,43], radius:12, cue:'Throw at the three amber stones' };
const lanterns = { id:'lanterns', name:'Lantern Grove', point:[-35,54], radius:13, cue:'Gather three blue lantern caps' };
export const fieldSites = [rings, lanterns,
  { id:'spring', name:'Glass Spring', point:[spring.x,spring.z], radius:12, cue:'Swim in the headwater pool' },
  { id:'willow', name:lakeOutlets[0].name, point:outletPoint(lakeOutlets[0],36), radius:3, cue:'Wade the western gravel run' },
  { id:'reedwater', name:lakeOutlets[1].name, point:outletPoint(lakeOutlets[1],lakeOutlets[1].length-2), radius:5, cue:'Swim to the reed pool' },
  { id:'summit', name:'Summit Lookout', point:summit, radius:4, cue:'Climb to the open summit' },
];
export const amberStones = [[10.7,46.0],[15.9,48.2],[20.6,44.9]];
const caps = [[-40.3,51.2],[-35.8,59.3],[-29.7,52.8]];
export function clearingAt(x,z,padding=0) {
  if (Math.abs(x-15)<9+padding && Math.abs(z-43)<8+padding &&
      ((x-15)/(8.4+padding))**2+((z-43)/(7.2+padding))**2<1) return true;
  return x < -25+padding && z>48-padding && caps.some(([cx,cz])=>Math.hypot(x-cx,z-cz)<1.55+padding);
}

export function fieldActivities(heightAt, gathered, save) {
  const capsMask = 7;
  let picked = (Number(gathered) || 0) & capsMask, hits = 0;
  let wave=null, response=0;
  const items=[...amberStones,...caps].map(([x,z],i)=>({x,z,y:heightAt(x,z),index:i,cap:i>=amberStones.length}));
  const colonies=items.filter(item=>item.cap);
  const count=mask=>(mask&1)+((mask>>1)&1)+((mask>>2)&1);
  function visit(x,y,z) {
    if (Math.hypot(x-15,z-43) <= rings.radius) {
      let cue=`Throw at amber stones · ${count(hits)}/3`;
      if (response>0) cue='Caught by the pulse · try again';
      else if (hits===7) cue='All three hit · leave to reset';
      else if (wave) cue=`Jump the amber pulse · ${count(hits)}/3`;
      return {...rings,cue};
    }
    hits=0; wave=null; response=0;
    if (Math.hypot(x+35,z-54)>lanterns.radius) return null;
    for (const item of colonies) {
      const bit=1<<(item.index-3);
      if (!(picked&bit) && Math.hypot(x-item.x,z-item.z)<1.25 && Math.abs(y-item.y)<1.7) {
        picked|=bit; save(picked);
      }
    }
    return {...lanterns,cue:picked===capsMask?'All three caps gathered':`Walk to blue caps · ${count(picked)}/3`};
  }
  function hit(x,y,z,dx,dy,dz) {
    const length2=dx*dx+dy*dy+dz*dz;
    if (!length2 || Math.abs(x-15)>10 || Math.abs(z-43)>9) return false;
    for (let i=0;i<amberStones.length;i++) {
      const item=items[i], sx=item.x-x, sy=item.y+1.33-y, sz=item.z-z;
      const t=Math.max(0,Math.min(1,(sx*dx+sy*dy+sz*dz)/length2));
      if (Math.hypot(sx-dx*t,sy-dy*t,sz-dz*t)<=.63) {
        const bit=1<<i;
        if(!(hits&bit)) {
          hits|=bit; response=0;
          if(hits===7) wave=null;
          else if(!wave) wave={x:item.x,z:item.z,age:0,radius:0};
        }
        return true;
      }
    }
    return false;
  }
  function advance(dt,player) {
    response=Math.max(0,response-dt);
    if(!wave) return;
    const previous=wave.radius;
    wave.age+=dt;
    wave.radius=Math.max(0,(wave.age-.8)*3.5);
    const distance=Math.hypot(player.x-wave.x,player.z-wave.z);
    if(wave.age>.8 && distance>=previous-.20 && distance<=wave.radius+.20 &&
        player.y-heightAt(player.x,player.z)<.32) {
      hits=0; wave=null; response=1.5;
    } else if(wave.radius>7.2) wave=null;
  }
  return {items,visit,hit,advance,get wave(){return wave},get hits(){return hits},get picked(){return picked}};
}

// Build each landmark in place. Stone targets have a basalt foot and a split
// amber crown. Each forage item is a colony of three fluted, gilled caps.
export function fieldSpecimens(items) {
  const pos=[], material=[];
  function stack(item,offsetX,offsetZ,steps,profile,angle) {
    let previous, previousTissue;
    for(const [h,r,lean,tissue] of profile) {
      const ring=Array.from({length:steps},(_,i)=>{
        const a=i*2*Math.PI/steps+angle;
        const w=r*(1+.09*Math.sin(3*a+item.index));
        return [item.x+offsetX+lean+Math.cos(a)*w,item.y+h,item.z+offsetZ+Math.sin(a)*w*.82];
      });
      if(previous) for(let i=0;i<steps;i++){
        const next=(i+1)%steps;
        for(const [vertex,value] of [[previous[i],previousTissue],[ring[i],tissue],[previous[next],previousTissue],
          [previous[next],previousTissue],[ring[i],tissue],[ring[next],tissue]]){
          pos.push(...vertex);material.push(item.index,value);
        }
      }
      previous=ring; previousTissue=tissue;
    }
  }
  for(const item of items){
    if(item.cap){
      for(const [ox,oz,k] of [[0,0,1],[-.32,.16,.7],[.28,.19,.54]]){
        const form=[[-.14,.11,0,0],[.15,.055,.025,0],[.51,.064,.08,.2],[.50,.12,.08,.66],
          [.46,.34,.08,.85],[.55,.33,.08,1],[.67,.22,.08,.85],[.72,.008,.08,.9]];
        stack(item,ox,oz,14,form.map(([h,r,l,c])=>[h*k,r*k,l*k,c]),.24*item.index);
      }
    }else{
      stack(item,0,0,8,[[-.28,.71,0,0],[.2,.65,.04,0],[.83,.39,.08,.08],
        [1.16,.36,.11,.28],[1.55,.31,.16,1],[1.86,0,.23,.7]],item.index*.81);
      stack(item,-.36,.12,6,[[-.22,.31,0,0],[.42,.24,-.06,.1],[.85,.17,-.12,.72],[1.07,0,-.15,1]],.51);
    }
  }
  return {pos:new Float32Array(pos),material:new Float32Array(material)};
}
