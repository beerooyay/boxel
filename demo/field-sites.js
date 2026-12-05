// These are ground locations, so the terrain, the player and the map share coordinates.
import { metres, locationOf, caveCenter, spring, summit, trailDistance, lakeOutlets, outletPoint } from './valley-layout.js';

const rings = { id:'rings', name:'Drumcap Hollow', point:locationOf([15,43]), radius:12, cue:'Throw at the three drumcaps' };
const lanterns = { id:'lanterns', name:'Lantern Grove', point:locationOf([-35,54]), radius:13, cue:'Gather three blue lantern caps' };
export const fieldSites = [rings, lanterns,
  { id:'spring', name:'Glass Spring', point:[spring.x,spring.z], radius:12, cue:'Swim in the headwater pool' },
  { id:'willow', name:lakeOutlets[0].name, point:outletPoint(lakeOutlets[0],metres(36)), radius:3, cue:'Wade the western gravel run' },
  { id:'reedwater', name:lakeOutlets[1].name, point:outletPoint(lakeOutlets[1],lakeOutlets[1].length-2), radius:5, cue:'Swim to the reed pool' },
  { id:'summit', name:'Summit Lookout', point:summit, radius:4, cue:'Climb to the open summit' },
];
// Keep distances within each field activity playable with the same throws and touch radii.
const localTo = ([cx,cz], [dx,dz]) => [cx+dx,cz+dz];
export const amberStones = [[-4.3,3.0],[.9,5.2],[5.6,1.9]].map(p=>localTo(rings.point,p));
const caps = [[-5.3,-2.8],[-.8,5.3],[5.3,-1.2]].map(p=>localTo(lanterns.point,p));
export function clearingAt(x,z,padding=0) {
  if (Math.abs(x-rings.point[0])<9+padding && Math.abs(z-rings.point[1])<8+padding &&
      ((x-rings.point[0])/(8.4+padding))**2+((z-rings.point[1])/(7.2+padding))**2<1) return true;
  return caps.some(([cx,cz])=>Math.hypot(x-cx,z-cz)<1.55+padding);
}

// Keep the centre of the meadow open. Spores settle in two arcs around it.
export const drumcapBeds=[];
for(const [cx,cz,phase] of [[rings.point[0]-3,rings.point[1],.4],[metres(29),metres(55),1.7]]) {
  for(let i=0;i<32;i++) {
    const angle=i*2.39996+phase, r=.97*Math.sqrt(i);
    const x=cx+1.32*r*Math.cos(angle), z=cz+r*Math.sin(angle);
    const scale=i===0?5.4+phase : i%9===0?1.5+.25*phase : .16+.62*(.5+.5*Math.sin(i*7.21+phase));
    if(trailDistance(x,z)<.75+.48*scale || amberStones.some(([a,b])=>Math.hypot(x-a,z-b)<.95+.38*scale)) continue;
    drumcapBeds.push({x,z,scale});
  }
}
// Small shelves flank the cave floor. The deepest caps stay short as the vault narrows.
export const caveDrumcaps = [
  [-1.8,7.4,.72],[-2.3,7.8,.28],[-1.7,6.65,.39],
  [1.65,6.8,.85],[2.35,7.1,.32],[2.12,6.15,.25],
  [-1.58,5.1,.90],[-2.24,5.35,.35],[-1.93,4.55,.28],
  [1.6,3.95,.65],[2.05,4.45,.31],[1.58,3.28,.24],
  [-1.17,2.65,.39],[-1.64,2.95,.22],
  [-2.50,7.42,.13],[-2.22,8.04,.18],[-1.39,6.30,.16],
  [2.48,6.73,.16],[1.86,5.89,.12],[1.57,5.66,.19],
  [-2.38,5.02,.15],[-2.26,4.37,.17],[-1.63,4.20,.12],
  [1.90,3.65,.14],[1.27,3.07,.17],[-1.42,2.39,.13],
].map(([dx,dz,scale])=>({x:caveCenter[0]+metres(dx),z:caveCenter[1]+metres(dz),scale}));
export const specimenCount=amberStones.length+caps.length+drumcapBeds.length+caveDrumcaps.length;
export function fieldActivities(heightAt, gathered, save) {
  const capsMask = 7;
  let picked = (Number(gathered) || 0) & capsMask, hits = 0;
  let wave=null, response=0;
  const items=[...amberStones,...caps].map(([x,z],i)=>({x,z,y:heightAt(x,z),index:i,cap:i>=amberStones.length}));
  const colonies=items.filter(item=>item.cap);
  for(const site of [...drumcapBeds,...caveDrumcaps]) items.push({...site,index:items.length,y:heightAt(site.x,site.z)});
  const links=items.map(a=>items.filter(b=>b!==a && !a.cap && !b.cap && Math.hypot(b.x-a.x,b.z-a.z)<4.2));
  const light=new Float32Array(items.length), arrival=new Float64Array(items.length).fill(-Infinity);
  const fronts=new Float32Array(4*light.length);
  for(const item of items) fronts[4*item.index]=-1;
  const touching=new Set();
  let clock=0;
  function pulse(root,player) {
    if(clock-arrival[root.index]<2.4) return;
    // Earliest arrival along neighbouring stems. Each cap flashes once per wave.
    const pending=[{node:root,time:clock,from:player}], seen=new Set();
    while(pending.length) {
      pending.sort((a,b)=>b.time-a.time);
      const {node,time,from}=pending.pop();
      if(seen.has(node.index)) continue;
      seen.add(node.index);
      arrival[node.index]=time;
      const dx=node.x-from.x, dz=node.z-from.z, distance=Math.hypot(dx,dz);
      const offset=4*node.index;
      fronts[offset+1]=distance>.001 ? dx/distance : 1;
      fronts[offset+2]=distance>.001 ? dz/distance : 0;
      fronts[offset+3]=Math.min(1.8,.65+.17*(node.scale??1));
      for(const peer of links[node.index]) if(!seen.has(peer.index))
        pending.push({node:peer,from:node,time:time+.07+.14*Math.hypot(node.x-peer.x,node.z-peer.z)});
    }
  }
  const count=mask=>(mask&1)+((mask>>1)&1)+((mask>>2)&1);
  function visit(x,y,z) {
    if (Math.hypot(x-rings.point[0],z-rings.point[1]) <= rings.radius) {
      let cue=`Throw at drumcaps · ${count(hits)}/3`;
      if (response>0) cue='Caught by the pulse · try again';
      else if (hits===7) cue='All three hit · leave to reset';
      else if (wave) cue=`Jump the spore pulse · ${count(hits)}/3`;
      return {...rings,cue};
    }
    hits=0; wave=null; response=0;
    if (Math.hypot(x-lanterns.point[0],z-lanterns.point[1])>lanterns.radius) return null;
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
    if (!length2 || Math.abs(x-rings.point[0])>10 || Math.abs(z-rings.point[1])>9) return false;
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
    clock+=dt;
    for(const item of items) {
      if(item.cap) continue;
      const scale=item.scale??1, radius=.36*scale+.55;
      const inside=Math.abs(player.x-item.x)<radius && Math.hypot(player.x-item.x,player.z-item.z)<radius &&
        player.y>item.y-.5 && player.y<item.y+1.5*scale+.45;
      if(inside && !touching.has(item.index)) pulse(item,player);
      if(inside) touching.add(item.index); else touching.delete(item.index);
      const age=clock-arrival[item.index];
      fronts[4*item.index]=age>=0 && age<2.4 ? age : -1;
      light[item.index]=age>=0 && age<1.8 ? Math.min(1,age/.14)*Math.exp(-1.8*age)*(1-age/1.8) : 0;
    }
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
  return {items,light,fronts,visit,hit,advance,get wave(){return wave},get hits(){return hits},get picked(){return picked}};
}

// Practice drumcaps have a broad rust-coloured dome above a fluted stalk.
export function fieldSpecimens(items) {
  const pos=[], material=[], pattern=[], normals=[];
  function stack(item,offsetX,offsetZ,steps,profile,angle) {
    const shared=new Map(), corners=[];
    const heading=item.index*2.39996+offsetX*13+offsetZ*7;
    const dx=Math.cos(heading), dz=Math.sin(heading);
    const tilt=.055+.10*(.5+.5*Math.sin(heading*1.73));
    const scale=item.scale??1, height=profile.at(-1)[0];
    let previous, previousTissue;
    for(const [h,r,lean,tissue] of profile) {
      const tip=Math.max(0,h/height);
      const bend=.5*tilt*height*tip*tip+lean*.55;
      const ring=Array.from({length:steps},(_,i)=>{
        const a=i*2*Math.PI/steps+angle;
        const w=r*(1+.09*Math.sin(3*a+item.index));
        const lip=item.cap?0:Math.min(1,r/scale)*Math.max(0,Math.min(1,(h/scale-.9)*6));
        const scallop=lip*(.036*Math.sin(a*5+item.index)+.016*Math.sin(a*9-.8*item.index));
        const x=Math.cos(a)*w, z=Math.sin(a)*w*.82;
        const y=h+scale*scallop;
        // Tip each ring with its stem. Keep pigment coordinates in the unbent tissue.
        return [item.x+offsetX+x+dx*bend,item.y+y-tilt*tip*(x*dx+z*dz),item.z+offsetZ+z+dz*bend,
          (x+lean)/scale,z/scale,y/scale];
      });
      if(previous) for(let i=0;i<steps;i++){
        const next=(i+1)%steps;
        for(const [vertex,value] of [[previous[i],previousTissue],[ring[i],tissue],[previous[next],previousTissue],
          [previous[next],previousTissue],[ring[i],tissue],[ring[next],tissue]]){
          pattern.push(vertex[3],vertex[4],vertex[5]);
          corners.push(vertex);
          pos.push(vertex[0],vertex[1],vertex[2]);material.push(item.index,value);
        }
      }
      previous=ring; previousTissue=tissue;
    }
    // Share area-weighted normals across each ring and its wraparound seam.
    for(let j=0;j<corners.length;j+=3) {
      const [a,b,c]=corners.slice(j,j+3);
      const x=b[0]-a[0], y=b[1]-a[1], z=b[2]-a[2];
      const u=c[0]-a[0], v=c[1]-a[1], w=c[2]-a[2];
      for(const corner of [a,b,c]) {
        const sum=shared.get(corner)??[0,0,0];
        sum[0]+=y*w-z*v; sum[1]+=z*u-x*w; sum[2]+=x*v-y*u;
        shared.set(corner,sum);
      }
    }
    for(const corner of corners) {
      const [x,y,z]=shared.get(corner), k=127/(Math.hypot(x,y,z)||1);
      normals.push(Math.round(x*k),Math.round(y*k),Math.round(z*k));
    }
  }
  let caveFirst=0;
  for(const item of items){
    if(item.index===specimenCount-caveDrumcaps.length) caveFirst=pos.length/3;
    if(item.cap){
      for(const [ox,oz,k] of [[0,0,1],[-.32,.16,.7],[.28,.19,.54]]){
        const form=[[-.14,.11,0,0],[.15,.055,.025,0],[.51,.064,.08,.2],[.50,.12,.08,.66],
          [.46,.34,.08,.85],[.55,.33,.08,1],[.67,.22,.08,.85],[.72,.008,.08,.9]];
        stack(item,ox,oz,14,form.map(([h,r,l,c])=>[h*k,r*k,l*k,c]),.24*item.index);
      }
    }else{
      const scale=item.scale??1, breadth=item.index<6?1:.87+.28*Math.sin(item.index*2.4);
      stack(item,0,0,scale>3?48:scale<.21?12:24,[[-.18,.42,0,.12],[.13,.35,.01,.24],[.73,.20,.04,.32],
        [1.09,.24,.06,.24],[1.02,.54,.08,.45],[1.12,.68,.08,.58],[1.28,.62,.08,.92],
        [1.42,.42,.08,1],[1.47,.20,.08,.88],[1.48,0,.08,.8]].map(([h,r,l,t])=>[h*scale,r*breadth*scale,l*scale,t]),item.index*.81);
    }
  }
  return {caveFirst,normals:new Int8Array(normals),pattern:new Float32Array(pattern),pos:new Float32Array(pos),material:new Float32Array(material)};
}
