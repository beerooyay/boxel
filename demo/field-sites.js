// These are ground locations, so the terrain, the player and the map share coordinates.
import { metres, locationOf, caveCenter, spring, summit, trailDistance, lakeOutlets, outletPoint } from './valley-layout.js';

const rings = { id:'rings', name:'Drumcap Hollow', point:locationOf([15,43]), radius:12, cue:'Touch the three amber drumcaps' };
const lanterns = { id:'lanterns', name:'Lantern Grove', point:locationOf([-35,54]), radius:13, cue:'Gather three blue lantern caps' };
export const fieldSites = [rings, lanterns,
  { id:'spring', name:'Glass Spring', point:[spring.x,spring.z], radius:12, cue:'Swim in the headwater pool' },
  { id:'willow', name:lakeOutlets[0].name, point:outletPoint(lakeOutlets[0],metres(36)), radius:3, cue:'Wade the western gravel run' },
  { id:'reedwater', name:lakeOutlets[1].name, point:outletPoint(lakeOutlets[1],lakeOutlets[1].length-2), radius:5, cue:'Swim to the reed pool' },
  { id:'summit', name:'Summit Lookout', point:summit, radius:4, cue:'Climb to the open summit' },
];
// Keep distances within each field activity playable with the same touch radii.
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
const beds=[[rings.point[0]-3,rings.point[1],.4],[metres(29),metres(55),1.7]];
function plantCap(cx,cz,angle,r,scale,outer) {
  const x=cx+1.32*r*Math.cos(angle), z=cz+r*Math.sin(angle);
  if(trailDistance(x,z)<.75+.48*scale || amberStones.some(([a,b])=>Math.hypot(x-a,z-b)<.95+.38*scale)) return;
  if(outer && (clearingAt(x,z,.36*scale) ||
    drumcapBeds.some(b=>(x-b.x)**2+(z-b.z)**2<(.49*(b.scale+scale))**2))) return;
  drumcapBeds.push({x,z,scale,bed:cx});
}
for(const [cx,cz,phase] of beds) {
  for(let i=0;i<46;i++) {
    const outer=i>=32;
    const angle=outer ? phase+.31*(i-32)+.12*Math.sin(i*7) : i*2.39996+phase;
    const r=outer ? 7.6+1.25*Math.cos(i*3.4) : .97*Math.sqrt(i);
    const scale=outer ? 1.12+1.5*(.5+.5*Math.cos(i*5.06+phase)) : i===0?5.4+phase : i%9===0?1.5+.25*phase : .16+.62*(.5+.5*Math.sin(i*7.21+phase));
    plantCap(cx,cz,angle,r,scale,outer);
  }
}
// Append the outlying families last to preserve the original meadow pulse indices.
for(const [cx,cz,phase] of beds) {
  for(let family=0;family<12;family++) {
    const angle=phase+2.39996*family, r=12+2.25*Math.sin(4.1*family+phase);
    for(let child=0;child<3;child++) {
      const seed=46+3*family+child;
      const scale=child ? .52+.55*Math.sin(seed)**2 : 1.94+1.36*Math.cos(seed)**2;
      plantCap(cx,cz,angle+.135*child,r+.64*child,scale,true);
    }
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
      let cue=`Touch amber drumcaps · ${count(hits)}/3`;
      if (response>0) cue='Caught by the pulse · try again';
      else if (hits===7) cue='All three touched · leave to reset';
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
  function advance(dt,player) {
    clock+=dt;
    for(const item of items) {
      if(item.cap) continue;
      const scale=item.scale??1, radius=.36*scale+.55;
      const inside=Math.abs(player.x-item.x)<radius && Math.hypot(player.x-item.x,player.z-item.z)<radius &&
        player.y>item.y-.5 && player.y<item.y+1.5*scale+.45;
      if(inside && !touching.has(item.index)) {
        pulse(item,player);
        if(item.index<amberStones.length && !(hits & (1<<item.index))){
          hits|=1<<item.index;
          response=0;
          if(hits===7) wave=null;
          else if(!wave) wave={x:item.x,z:item.z,age:0,radius:0};
        }
      }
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
  return {items,light,fronts,visit,advance,get wave(){return wave},get hits(){return hits},get picked(){return picked}};
}

// Practice drumcaps have a broad rust-coloured dome above a fluted stalk.
// Satellites share the parent's pulse and never become extra targets.
export function drumcapColonies(items,heightAt) {
  const occupied=items.filter(i=>i.bed!=null);
  const shoots=[];
  for(const parent of occupied.slice()){
    const {x,z,scale,index}=parent;
    const large=scale>1;
    if(!large && scale<.37) continue;
    const count=large ? (scale>3 ? 22 : 10) : 5;
    for(let j=0;j<count;j++){
      const angle=index*3.81+j*2.39996;
      const size=(large ? .41 : .19)+(.5+.5*Math.sin(index*5.39+j*4.21))*(large ? .56 : .33);
      const radius=.36*scale+.48*size+Math.sqrt(j)*(large?.53:.31);
      const px=x+radius*Math.cos(angle), pz=z+radius*Math.sin(angle);
      if(trailDistance(px,pz)<.75+.48*size ||
         amberStones.some(([a,b])=>Math.hypot(px-a,pz-b)<.95+.38*size) ||
         occupied.some(b=>(b.x-px)**2+(b.z-pz)**2<(.39*(size+b.scale))**2)) continue;
      const shoot={x:px,z:pz,y:heightAt(px,pz),scale:size,index,bed:parent.bed};
      shoots.push(shoot);
      occupied.push(shoot);
    }
  }
  return shoots;
}

export function fieldSpecimens(items,heightAt) {
  const batches=[];
  let vertices=0, faces=0, distant=0;
  let pos,material,pattern,normals,roots,indices,farIndices;
  const shoots=drumcapColonies(items,heightAt);
  function stack(item,offsetX,offsetZ,steps,profile,angle) {
    const rows=item.cap?[0,2,4,6,7]:[0,2,3,4,6,8,10];
    const sides=Math.max(6,Math.ceil(steps/2));
    if (!pos) {
      vertices+=steps*profile.length;
      faces+=6*steps*(profile.length-1);
      distant+=6*sides*(rows.length-1);
      return;
    }
    const first=vertices;
    const heading=item.index*2.39996+offsetX*13+offsetZ*7;
    const dx=Math.cos(heading), dz=Math.sin(heading);
    const tilt=.055+.10*(.5+.5*Math.sin(heading*1.73));
    const scale=item.scale??1, height=profile.at(-1)[0];

    for(const [h,r,lean,tissue] of profile) {
      const tip=Math.max(0,h/height);
      const bend=.5*tilt*height*tip*tip+lean*.55;
      const ring=vertices;
      for(let i=0;i<steps;i++){
        const a=i*2*Math.PI/steps+angle;
        const w=r*(1+.09*Math.sin(3*a+item.index));
        const lip=item.cap?0:Math.min(1,r/scale)*Math.max(0,Math.min(1,(h/scale-.9)*6));
        const scallop=lip*(.036*Math.sin(a*5+item.index)+.016*Math.sin(a*9-.8*item.index));
        const x=Math.cos(a)*w, z=Math.sin(a)*w*.82;
        const y=h+scale*scallop;
        // Tip each ring with its stem. Keep pigment coordinates in the unbent tissue.
        pos.set([item.x+offsetX+x+dx*bend,item.y+y-tilt*tip*(x*dx+z*dz),item.z+offsetZ+z+dz*bend],3*vertices);
        roots.set([item.x+offsetX,item.y,item.z+offsetZ,scale],4*vertices);
        pattern.set([(x+lean)/scale,z/scale,y/scale],3*vertices);
        material.set([item.index,tissue],2*vertices);
        vertices++;
      }
      if(ring>first) for(let i=0;i<steps;i++){
        const a=ring+i,b=ring+(i+1)%steps;
        indices.set([a-steps,a,b-steps,b-steps,a,b],faces); faces+=6;
      }
    }
    // Reuse the same skin, normals and wind anchors at distance. Retain
    // the lip and stalk silhouette even for the smallest satellites.
    const vertex=(row,i)=>first+row*steps+Math.round(i*steps/sides)%steps;
    for(let j=1;j<rows.length;j++)for(let i=0;i<sides;i++){
      const a=vertex(rows[j-1],i),b=vertex(rows[j-1],i+1);
      const c=vertex(rows[j],i),d=vertex(rows[j],i+1);
      farIndices.set([a,c,b,b,c,d],distant); distant+=6;
    }
  }
  function grow(item){
    if(item.cap){
      for(const [ox,oz,k] of [[0,0,1],[-.32,.16,.7],[.28,.19,.54]]){
        const form=[[-.14,.11,0,0],[.15,.055,.025,0],[.51,.064,.08,.2],[.50,.12,.08,.66],
          [.46,.34,.08,.85],[.55,.33,.08,1],[.67,.22,.08,.85],[.72,.008,.08,.9]];
        stack(item,ox,oz,14,form.map(([h,r,l,c])=>[h*k,r*k,l*k,c]),.24*item.index);
      }
    }else{
      const scale=item.scale??1, breadth=item.index<6?1:.94+.23*Math.sin(item.index*2.4+scale);
      const juvenile=scale<.55;
      const lip=juvenile?.50:.68;
      stack(item,0,0,scale>3?56:scale>1?28:juvenile?10:16,[[-.18,.42,0,.12],[.13,.35,.01,.24],[.73,.20,.04,.32],
        [1.09,.24,.06,.24],[.99,lip*.79,.08,.45],[1.07,lip*.98,.08,.63],[1.14,lip,.08,.75],[1.28,lip*.91,.08,.92],
        [1.42,.42,.08,1],[1.47,.20,.08,.88],[1.48,0,.08,.8]].map(([h,r,l,t])=>[h*scale,r*breadth*scale,l*scale,t]),item.index*.81);
    }
  }
  // Count the exact topology before allocating. Growing seven JS arrays
  // alongside their upload copies spikes memory during mobile startup.
  for(const item of items) grow(item);
  for(const shoot of shoots) grow(shoot);
  pos=new Float64Array(3*vertices);
  normals=new Float64Array(3*vertices);
  roots=new Float32Array(4*vertices);
  material=new Float32Array(2*vertices);
  pattern=new Float32Array(3*vertices);
  indices=new Uint32Array(faces);
  farIndices=new Uint32Array(distant);
  vertices=faces=distant=0;
  // One indexed draw per visible colony. A shared ring vertex carries
  // one normal and one wind/contact lookup across all six incident faces.
  function batch(group,reach){
    const first=faces,farFirst=distant,start=3*vertices;
    if(!group.length)return;
    for(const item of group) grow(item);
    let x0=Infinity,z0=Infinity,y0=Infinity,x1=-Infinity,z1=-Infinity,y1=-Infinity;
    for(let i=start;i<3*vertices;i+=3){
      x0=Math.min(x0,pos[i]); x1=Math.max(x1,pos[i]);
      y0=Math.min(y0,pos[i+1]); y1=Math.max(y1,pos[i+1]);
      z0=Math.min(z0,pos[i+2]); z1=Math.max(z1,pos[i+2]);
    }
    batches.push({farFirst,farCount:distant-farFirst,first,count:faces-first,x:(x0+x1)/2,z:(z0+z1)/2,reach,
      x0,z0,y0:y0-1,y1:y1+1,width:x1-x0,depth:z1-z0,pad:1});
  }
  batch(items.slice(0,3),50);
  batch(items.slice(3,6),50);
  // Keep the hero caps detailed. Cull small families independently so
  // facing one edge of a field doesn't submit every shoot behind the camera.
  const groups=new Map();
  for(const item of [...items.filter(i=>i.bed!==undefined),...shoots]){
    const key=Math.floor(item.x/10)+4096*Math.floor(item.z/10);
    if(!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(item);
  }
  for(const group of groups.values()){
    batch(group.filter(i=>i.scale>=1),80);
    batch(group.filter(i=>i.scale<1),28);
  }
  batch(items.slice(-caveDrumcaps.length),47);
  for(let j=0;j<indices.length;j+=3){
    const a=3*indices[j], b=3*indices[j+1], c=3*indices[j+2];
    const x=pos[b]-pos[a], y=pos[b+1]-pos[a+1], z=pos[b+2]-pos[a+2];
    const u=pos[c]-pos[a], v=pos[c+1]-pos[a+1], w=pos[c+2]-pos[a+2];
    for(let k=j;k<j+3;k++){
      const i=indices[k]*3;
      normals[i]+=y*w-z*v; normals[i+1]+=z*u-x*w; normals[i+2]+=x*v-y*u;
    }
  }
  for(let i=0;i<normals.length;i+=3){
    const k=127/(Math.hypot(normals[i],normals[i+1],normals[i+2])||1);
    for(let j=i;j<i+3;j++)normals[j]=Math.round(normals[j]*k);
  }
  return {batches,farIndices,indices,roots,normals:new Int8Array(normals),
    pattern,pos:new Float32Array(pos),material};
}
