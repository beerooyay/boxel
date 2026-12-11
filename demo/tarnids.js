import { addTarnidCoat, softenCoatNormals, UNDERCOAT, LONG_HAIR, CORNEA, NOSE_LEATHER, GUARD_HAIR, PLUME_SKIN } from './tarnid-coat.js';
import { addPlumeGuardHairs } from './rivergale-plumes.js';
import { addPaw, sculptLeg, toeBoxes } from './tarnid-limbs.js';
import { buildPandanBody } from './pandan-body.js';
import { anatomyFor, sculpt } from './tarnid-anatomy.js';

// Dimensions are ratios to the shared quadruped bind pose. Tail numbers and
// adaptations belong to the family. Seeds vary individuals inside that envelope.
const families = [
  // Birth order, original rig key, affinity, scale, build, coat, bib, lumen, tail form, count, anatomy.
  ['Aven', 'Rivergale', 'Air / Pressure', .34, [1,.96,1.03,1], '383633','bda27d','a3d8d4','plume',4,['runner','wedge','point','track']],
  ['Bracken', 'Bracken', 'Earth / Stone', .41, [1.09,1.07,1.42,1.18], '998576','d9c9ba','ffaf51','mineral',2,['runner','wedge','lance/swept','rake']],
  ['Basko', 'Pandan', 'Fire / Combustion', .37, [1.43,.81,.60,1.38], 'a47446','dac2a1','cd9463','heavy',1,['furnace','blunt','cup/shell','pad']],
  ['Lirren', null, 'Air / Sound', .24, [.95,.66,.77,1.05], 'dfd8ca','f2ede3','dac6aa','sail',2,['glider','tapered','cup/shell','track']],
  ['Sivik', null, 'Fire / Electricity', .25, [.79,.79,1.47,.86], '383b49','797b88','f28a44','filament',9,['runner','wedge','lance/swept','track']],
  ['Rime', null, 'Water / Ice', .26, [1.16,.77,.79,1.23], 'e1dfd9','f5f2e9','b9dde6','brush',1,['digger','wedge','point','pad']],
  ['Orrum', null, 'Earth / Gravity', .24, [1.38,.54,.55,1.45], '796d60','afa08c','c0a98a','brace',6,['burrower','spade','button/shell','rake']],
  ['Selka', 'Ajax', 'Water / Flow', .43, [.94,.66,1.32,1.20], '66635f','b9afa4','91b8c3','streamer',8,['stalker','tapered','swept','track']],
];
const revision = new URL(import.meta.url).searchParams.get('v');
export function rigURL(file) {
  const url = new URL('./tarnid-rigs/' + file, import.meta.url);
  if (revision) url.searchParams.set('v', revision);
  return url;
}
export const tarnids = families.map(([id,rigId,affinity,scale,build,coat,bib,lumen,form,tails,parts]) => {
  const modelId=id==='Aven' ? 'Aven1' : rigId;
  return {
    id,label:id,rigId,affinity,scale,build,coat,bib,lumen,form,tails,parts,tarnid:true,authored:Boolean(rigId),
    modelId,url:modelId ? rigURL(modelId+'.glb') : new URL('./fox.glb', import.meta.url)
  };
});
function linear(hex) {
  return hex.match(/../g).map(pair=>((parseInt(pair,16)/255+.055)/1.055)**2.4);
}
export function individual(family,seed=0) {
  let state=seed>>>0;
  function roll() {
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    return state/4294967296;
  }
  const tint=.86+.28*roll(), warmth=.92+.16*roll();
  const colour=hex=>linear(hex).map((v,k)=>Math.min(1,v*tint*warmth**(1-k)));
  return {...family, height:surfaces[family.form].height, seed:seed>>>0, build:family.build.map(r=>r*(.95+.1*roll())),
    coat:colour(family.coat),bib:colour(family.bib),lumen:colour(family.lumen),
    spread:.91+.18*roll(),phase:roll()*2*Math.PI, markings:.12+.28*roll(),
    anatomy:anatomyFor(family.parts,roll)};
}

const surfaces = {
  plume: {ruff:1,claw:.72,height:1.03}, mineral:{ruff:.8,claw:.85,height:1.10}, heavy:{ruff:.65,claw:1.25,height:1.00},
  sail:{ruff:.36,claw:.56,height:.88}, filament:{ruff:.24,claw:.64,height:1.04}, brush:{ruff:1.12,claw:.72,height:.89},
  brace:{ruff:.28,claw:1.32,height:.76}, streamer:{ruff:0,claw:.82,height:1.06}
};
const ajaxDockHeight=22.1;
const clamp=x=>Math.max(0,Math.min(1,x));
const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
const dark=[.018,.014,.013];
function typed([positions,normals,weights,joints,colours]) {
  return [Float32Array.from(positions),Float32Array.from(normals),Float32Array.from(weights),
    Uint8Array.from(joints),Uint16Array.from(colours)];
}

// Author additions in millimetres of bind space, then skin them in exactly
// the same draw and contact surface as the source body.
export function tarnidMesh(model,parts,read,dna,jawJoint) {
  if(dna.tails<1 || dna.tails>11) throw Error('Tarnid fan exceeds the available tail joints');
  const groom=[], values=[[],[],[],[],[]], indices=[], contactIndices=[];
  function vertex(p,n,w,j,color,finish=1) {
    const i=values[0].length/3;
    groom.push(0,0,0);
    values[0].push(...p.map(x=>x*.001)); values[1].push(...n);
    values[2].push(...w); values[3].push(...j);
    values[4].push(...[...color,finish].map(x=>Math.round(clamp(x)*65535)));
    return i;
  }
  const [girth,muzzle,ear,paw]=dna.build;
  const traits=surfaces[dna.form], shape=dna.anatomy;
  const broadHead=dna.form==='brace'||dna.form==='heavy';
  const roundEars=['cup','button','shell'].includes(shape.ears);
  // A small tapered loft makes an opaque lock of fur or a curved horn claw.
  // Ring normals keep it soft at grazing light without alpha-sorted cards.
  function lock(start,end,width,depth,joint,color,finish=1,tailStart,tailEnd) {
    const base=values[0].length/3, sides=5;
    const d=end.map((v,i)=>v-start[i]), len=Math.hypot(...d);
    const axis=d.map(v=>v/len);
    const uLength=Math.hypot(axis[1],axis[2])||1;
    const u=[0,axis[2]/uLength,-axis[1]/uLength];
    const v=[axis[1]*u[2]-axis[2]*u[1],-axis[0]*u[2],axis[0]*u[1]];
    for(const [ring,t,radius] of [[0,0,.42],[1,.28,1],[2,.66,.7],[3,1,.015]]) {
      for(let i=0;i<sides;i++) {
        const a=i*2*Math.PI/sides, c=Math.cos(a), s=Math.sin(a);
        const normal=u.map((n,k)=>n*c+v[k]*s);
        const point=start.map((n,k)=>n+d[k]*t+radius*(u[k]*depth*c+v[k]*width*s));
        if(tailStart!==undefined) {
          const u=tailStart+t*(tailEnd-tailStart), w=u*u*(3-2*u);
          vertex(point,normal,[1-w,w,0,0],[31,joint,0,0],color,finish);
        } else vertex(point,normal,[1,0,0,0],[joint,0,0,0],color,finish);
        if(ring) {
          const b=base+ring*sides+i,next=base+ring*sides+(i+1)%sides;
          indices.push(b-sides,next-sides,b,next-sides,next,b);
        }
      }
    }
  }
  const rivergale=dna.form==='plume', bracken=dna.form==='mineral';
  const pandan=dna.form==='heavy';
  const ajax=dna.form==='streamer';
  const furred=rivergale||bracken||pandan||ajax;
  const skinFinish=furred?UNDERCOAT:1;
  const browGold=[.81,.65,.43];
  const lightFur=rivergale?mix(dna.bib,browGold,.44):dna.bib;
  const pandaEyeRow=7.20, pandaEyeAngle=.33;
  let pandaSkullAt;
  const pandanFawn=pandan?mix(dna.coat,dna.bib,.22):null;
  function pandanBackColor(x,y,z) {
    const ends=clamp((y+16)/4)*clamp((12-y)/4);
    const band=Math.exp(-((x/(1.2+.9*ends))**4));
    const flank=clamp((z-9)/11);
    const undercoat=mix(pandanFawn,dna.coat,.50*flank);
    return mix(undercoat,dark,.86*ends*band*clamp((z-18)/3));
  }
  const neckRim=new Map();
  if(pandan) buildPandanBody(vertex,indices,neckRim,dna,pandanBackColor,skinFinish);
  for(const {primitive} of pandan?[]:parts) {
    const a=primitive.attributes, P=read(a.POSITION), N=read(a.NORMAL), W=read(a.WEIGHTS_0), J=read(a.JOINTS_0);
    const tri=read(primitive.indices), remap=new Map();
    const material=model.materials[primitive.material].name;
    // Retain the original socket faces as skin under the fitted eyelids.
    function source(i) {
      if(remap.has(i)) return remap.get(i);
      const x=P[i*3]*1000, y=P[i*3+1]*1000, z=P[i*3+2]*1000;
      const head=clamp((-y-13)/6), earTip=clamp((z-22)/3)*head;
      const barrel=clamp((z-5)/9), foot=clamp((5-z)/3);
      const p=[x*(1+(girth-1)*barrel)+foot*(x-Math.sign(x)*3.3)*(paw-1),
        y+Math.min(0,y+20)*(muzzle-1)+(y<0?Math.min(0,y+10):Math.min(0,y-10))*foot*(paw-1),
        z+earTip*(z-22)*(ear-1)+(girth-1)*barrel*(z-16)*.48];
      // Lift the original chin into the upper muzzle where the articulated
      // mandible begins. The closed mouth retains its tapered silhouette.
      p[2]+=clamp((-y-21)/3)*Math.max(0,19.15-z)*.76;
      sculpt(p,[x,y,z],shape);
      // The pad and adjacent lip share this narrowing at the bottom seam.
      const lip=clamp((-y-25.84)/.46)*clamp((19.65-z)/.87);
      p[0]*=1-.21*lip;
      p[2]+=.09*lip;
      if(ajax) {
        const waist=Math.exp(-((y+.7)**2)/41)*clamp((z-6)/7);
        p[0]*=1-.12*waist;
        p[2]+=.65*waist*clamp((19-z)/5);
        const pad=Math.exp(-((y+24.7)**2)/2.1-((z-19.4)**2)/1.1);
        p[0]+=Math.sign(x)*.46*pad;
        // Round the thigh and the forearm about their local leg axes.
        const limb=Math.exp(-((z-8)**2)/19)*Math.exp(-((y-(y<0?-10:9))**2)/12);
        p[0]+=(x-3.3*Math.sign(x))*.44*limb;
        if(shape.ears==='swept') p[1]+=.68*earTip*(z-22);
      }
      if(furred && z>2 && z<16) {
        let limbWeight=0;
        for(let k=4*i;k<4*i+4;k++) if(J[k]>=17 && J[k]<=30) limbWeight+=W[k];
        sculptLeg(p,x,y,z,limbWeight,dna.form);
      }
      if(rivergale && earTip>0) {
        p[1]+=earTip*(.48+.32*(z-22));
        p[2]-=.12*earTip*(z-22);
      }
      if(roundEars && z>22 && head>.9) {
        // Fold the pointed source pinna into the crown under its new auricle.
        const fold=clamp((z-22)/2.5);
        p[2]-=(z-22)*fold*.96;
        p[0]-=Math.sign(x)*fold*.78;
      } else if(shape.ears==='lance'||shape.ears==='swept') {
        p[1]+=earTip*(z-22)*(shape.ears==='swept'?.72:.37)*shape.earScale;
        p[0]+=Math.sign(x)*earTip*.42;
      }
      let color=dna.coat, finish=1;
      const stripe=(.5+.5*Math.cos(y*.66+Math.abs(x)*.8+z*.22+dna.phase))**3;
      if(material==='Main') color=mix(dna.coat,dark,dna.markings*stripe+(rivergale?.17*(1-head):0));
      if(material==='Main_Light') color=mix(dna.bib,dna.coat,.2+.25*stripe);
      if(head>0 && material!=='Black') {
        const cheek=clamp((21.25-z+.10*(y+22))/2.85);
        const brow=Math.exp(-((z-22.15-.10*(y+22))**2)/.46-((y+21.6)**2)/9);
        const mantle=mix(dna.coat,dna.bib,.1+.63*cheek+.23*brow);
        color=mix(color,mantle,head*.94);
      }
      if(furred && (material==='Main'||material==='Main_Light')) {
        const bib=Math.exp(-x*x/11-((y+15.5)**2)/27-((z-14)**2)/38);
        color=mix(color,lightFur,.88*bib);
      }
      if(dna.form==='brace' && z>6 && y>-16 && y<9) {
        const mantle=Math.exp(-((y+5)**2)/100)*clamp((z-7)/8);
        color=mix(color,dna.bib,.32*mantle);
      }
      if(material==='Grey') color=mix(dna.coat,dark,.64);
      if(material==='Black') {
        finish=y<-24?NOSE_LEATHER:0;
        color=finish===NOSE_LEATHER?mix(dark,dna.bib,.065):dark;
      }
      if(furred && !roundEars && material==='Main_Light' && head>.8 && z>22.45) {
        const cup=mix(dna.coat,lightFur,.47).map((v,k)=>v*[1,.64,.49][k]);
        color=mix(color,cup,clamp((z-22.45)/1.2));
      }
      if(ajax && y>-17) {
        const saddle=clamp((z-9)/11);
        color=mix(dna.coat,dna.bib,.36*(1-saddle));
        color=mix(color,dark,.27*saddle+.14*clamp((4-z)/4));
        finish=1;
      }
      if(dna.form==='brush' && z<1.35) {color=mix(dna.bib,dna.lumen,.67);finish=.5;}
      if(bracken && y>-18) {
        const mantle=clamp((z-13)/8);
        const throat=clamp((-y-7)/9)*clamp((20-z)/6);
        const fawn=mix(dna.coat,dna.bib,.24*(1-mantle)+.43*throat);
        color=mix(fawn,dark,.39*mantle*mantle+.10*clamp((5-z)/4));
      }
      if((rivergale || bracken) && head>.5 && material!=='Black') {
        const mask=Math.exp(-((y+21.7)**2)/4.8-((z-21.0)**2)/.72);
        color=mix(color,dark,(rivergale?.71:.47)*mask);
      }
      const tailRoot=y>10 && z>14 && J.subarray(i*4,i*4+4).some((b,s)=>b>=31&&b<=38&&W[4*i+s]>.1);
      if(tailRoot) {
        const taper=1-clamp((y-10)/17);
        p[0]*=taper; p[1]=10+(y-10)*.1; p[2]=p[2]*taper+(ajax?ajaxDockHeight:19.5)*(1-taper);
      }
      const result=vertex(p,N.subarray(i*3,i*3+3),tailRoot?[1,0,0,0]:W.subarray(i*4,i*4+4),
        tailRoot?[31,0,0,0]:J.subarray(i*4,i*4+4),color,finish===1?skinFinish:finish);
      if(finish===NOSE_LEATHER) {
        groom[3*result]=Math.round(255*clamp(.5+x/1.46));
        groom[3*result+1]=Math.round(255*clamp(.5+(z-19.33)/1.30));
      }
      remap.set(i,result);return result;
    }
    const cut=-.0164;
    // Clip the old neck at one plane. Skin and pigment on its cut edges
    // become the actual rear boundary of the new skull, even in a head turn.
    function cutEdge(a,b) {
      const t=(cut-P[3*a+1])/(P[3*b+1]-P[3*a+1]), ia=source(a),ib=source(b);
      const sample=(slot,size,k)=>values[slot][ia*size+k]*(1-t)+values[slot][ib*size+k]*t;
      const point=[0,1,2].map(k=>1000*sample(0,3,k));
      const key=point.map(v=>Math.round(v*1e5)).join(',');
      if(neckRim.has(key)) return neckRim.get(key);
      const influence=new Map();
      for(const [v,w] of [[ia,1-t],[ib,t]]) for(let k=0;k<4;k++) {
        const bone=values[3][v*4+k];
        influence.set(bone,(influence.get(bone)||0)+w*values[2][v*4+k]);
      }
      const pairs=[...influence].sort((a,b)=>b[1]-a[1]).slice(0,4);
      while(pairs.length<4) pairs.push([0,0]);
      const total=pairs.reduce((sum,pair)=>sum+pair[1],0);
      const i=vertex(point,[0,1,2].map(k=>sample(1,3,k)),pairs.map(p=>p[1]/total),
        pairs.map(p=>p[0]),[0,1,2].map(k=>sample(4,4,k)/65535),skinFinish);
      neckRim.set(key,i); return i;
    }
    const noseRim=new Map();
    for(let k=0;k<tri.length;k+=3) {
      const a=tri[k],b=tri[k+1],c=tri[k+2];
      if(!broadHead && material==='Black' && P[3*a+1]<-.024) {
        // The source pad ends in three coplanar tip vertices. Retain the
        // ten positions shared with the muzzle as the watertight rear seam.
        for(const i of [a,b,c]) if(P[3*i+1]>-.0267) {
          const x=P[3*i]*1000,z=P[3*i+2]*1000,key=x+','+z;
          if(!noseRim.has(key)) noseRim.set(key,{angle:Math.atan2(z-19.34,x),id:source(i)});
        }
        continue;
      }
      if(!broadHead || Math.min(P[a*3+1],P[b*3+1],P[c*3+1])>=cut) {
        indices.push(source(a),source(b),source(c)); continue;
      }
      if(Math.max(P[a*3+1],P[b*3+1],P[c*3+1])<cut) continue;
      const poly=[];
      for(const [i,j] of [[a,b],[b,c],[c,a]]) {
        const inside=P[3*i+1]>=cut;
        if(inside) poly.push(source(i));
        if(inside!==(P[3*j+1]>=cut)) poly.push(cutEdge(i,j));
      }
      for(let i=2;i<poly.length;i++) indices.push(poly[0],poly[i-1],poly[i]);
    }
    if(noseRim.size) {
      // Curve forward from the old seam into soft alar wings. The lower
      // half narrows into the upper lip while the nostrils face forwards.
      const rim=[...noseRim.values()].sort((a,b)=>a.angle-b.angle).map(v=>v.id);
      const point=i=>values[0].slice(3*i,3*i+3).map(v=>1000*v);
      const centre=[0,1,2].map(k=>rim.reduce((a,i)=>a+point(i)[k],0)/rim.length);
      const id0=rim[0],weights=values[2].slice(4*id0,4*id0+4),bones=values[3].slice(4*id0,4*id0+4);
      const width=Math.max(...rim.map(i=>Math.abs(point(i)[0])));
      const height=Math.max(...rim.map(i=>Math.abs(point(i)[2]-centre[2])));
      function padVertex(x,y,z,depth) {
        const id=vertex([x,y,z],[0,-1,0],weights,bones,dark,NOSE_LEATHER);
        groom[3*id]=Math.round(255*clamp(.5+.5*x/width));
        groom[3*id+1]=Math.round(255*clamp(.5+.5*(z-centre[2])/height));
        groom[3*id+2]=depth;
        return id;
      }
      const crown=[];
      for(let i=0;i<rim.length;i++) {
        const a=point(rim[i]),b=point(rim[(i+1)%rim.length]);
        for(const t of [0,.5]) {
          const q=mix(a,b,t),u=q[0]/width,v=(q[2]-centre[2])/height;
          const len=Math.hypot(u,v);
          const px=width*u/len*(.72+.11*v),pz=height*v/len*.72;
          crown.push(padVertex(px,.34*q[1]+.66*centre[1]-.37*(.86+.15*v),centre[2]+pz+.04,205));
        }
      }
      const tip=padVertex(0,centre[1]-.50,centre[2]+.055,255);
      for(let i=0;i<rim.length;i++) {
        const j=(i+1)%rim.length,l=crown[2*i],m=crown[2*i+1],r=crown[2*j];
        indices.push(rim[i],rim[j],m,rim[j],r,m,rim[i],m,l,l,m,tip,m,r,tip);
      }
    }
  }
  if(broadHead) {
    // Loft one continuous nasal bridge, cheek and crown back into the neck.
    // The muzzle is shallow at the lip so the separate lower jaw can open.
    const rows=pandan?[
      [-26.35,19.77,.25,.25],[-26.23,19.78,.65,.54],[-25.99,19.76,.79,.66],
      [-25.74,19.56,.84,.62],[-25.26,19.52,1.18,.79],[-24.66,19.72,1.43,.99],
      [-24.05,20.04,1.52,1.28],[-23.38,20.38,1.79,1.71],[-22.74,20.62,2.07,2.12],
      [-22.13,20.74,2.32,2.49],[-21.38,20.77,2.65,2.76],[-20.55,20.69,2.82,2.86],
      [-19.55,20.53,2.92,2.78],[-18.62,20.34,2.81,2.57],[-17.8,20.26,2.83,2.56]
    ]:[
      [-26.9,19.38,.16,.22],[-26.7,19.42,.65,.53],[-26.1,19.47,.91,.67],
      [-25.4,19.52,1.12,.80],[-24.4,19.74,1.58,1.06],[-23.3,20,2.02,1.53],
      [-22.2,20.35,2.50,1.96],[-20.9,20.62,2.91,2.49],[-19.35,20.58,3.02,2.69],
      [-17.8,20.26,2.83,2.56]];
    const base=values[0].length/3, sides=pandan?40:20;
    for(let r=0;r<rows.length;r++) {
      const [y,height,width,depth]=rows[r];
      for(let i=0;i<sides;i++) {
        const a=2*Math.PI*i/sides, lateral=Math.cos(a),up=Math.sin(a);
        const x=lateral*width,z=height+up*depth;
        const p=sculpt([x*girth,y+Math.min(0,y+20)*(muzzle-1),z+(girth-1)*(z-16)*.48],[x,y,z],shape);
        const nasal=pandan?r<3:r<3 && up>-.8;
        if(pandan) {
          const lowCheek=Math.exp(-((y+21.4)**2)/4)*clamp(.5-up);
          p[0]*=.81+.10*clamp((y+25)/5)+.13*lowCheek;
          p[2]-=.37*lowCheek;
          if(nasal) {
            p[0]*=.81+.14*up;
            p[2]-=.24*clamp(-up)*(1-lateral*lateral);
          }
        }
        const cheek=clamp(.5-.85*up);
        let tint=mix(dna.coat,lightFur,.10+.45*cheek);
        if(pandan) {
          // A pale nasal bridge divides two sloping, charcoal eye patches.
          // The outer cheek rolls into the warm shoulder under the ear.
          const bridge=Math.exp(-((x/1.32)**2)-((y+22.7)**2)/9)*clamp(.35+up);
          const bib=clamp(.15+.57*cheek+.33*bridge+.25*clamp((-y-21)/4));
          const lateral=Math.abs(p[0]);
          const behind=(r-pandaEyeRow)*.64;
          const drop=(up-Math.sin(pandaEyeAngle))*depth+.50*behind+.16*(lateral-3.0);
          const maskRadius=Math.hypot((behind-.48)/1.95,drop/1.28);
          const mask=clamp((1.38-maskRadius)/.50)*clamp((lateral-1.16)/.85);
          tint=mix(mix(dna.coat,lightFur,bib),dark,.94*mask);
          if(nasal) {
            const nostril=Math.exp(-((Math.abs(lateral)-.83)**2)/.065-((up-.09)**2)/.17);
            tint=mix([.048,.040,.036],[.004,.003,.002],clamp(.30+.67*nostril-.18*up));
          }
        }
        const neckWeight=.9*clamp((y+18)/3.5);
        vertex(p,[lateral,0,up],[1-neckWeight,neckWeight,0,0],[8,7,0,0],nasal&&!pandan?mix(dark,[.004,.003,.003],.66):tint,nasal?(pandan?.22:0):skinFinish);
        if(r) {
          const j=base+r*sides+i,k=base+r*sides+(i+1)%sides;
          indices.push(j-sides,j,k-sides,k-sides,j,k);
        }
      }
    }
    if(pandan) {
      for(let i=1;i<sides-1;i++) indices.push(base,base+i,base+i+1);
      // Interpolate on the actual cheek rings. Even the narrowest seeded
      // skull has a surface at every lid corner as the brow turns away.
      pandaSkullAt=(row,angle)=>{
        const arc=angle*sides/(2*Math.PI)+sides, ring=Math.floor(row), sector=Math.floor(arc);
        const at=(r,s)=>{
          const i=(base+r*sides+s%sides)*3;
          return values[0].slice(i,i+3).map(v=>1000*v);
        };
        const lo=mix(at(ring,sector),at(ring,sector+1),arc-sector);
        const hi=mix(at(ring+1,sector),at(ring+1,sector+1),arc-sector);
        return mix(lo,hi,row-ring);
      };
    }
    const rim=[...neckRim.values()], coords=values[0];
    const cz=rim.reduce((sum,i)=>sum+coords[i*3+2],0)/rim.length;
    const turn=2*Math.PI;
    const angle=i=>(Math.atan2(coords[3*i+2]-cz,coords[3*i])+turn)%turn;
    rim.sort((a,b)=>angle(a)-angle(b));
    const ring=base+(rows.length-1)*sides;
    let i=0,j=0;
    while(i<sides || j<rim.length) {
      const a=ring+i%sides,b=rim[j%rim.length];
      const nextHead=(i+1)*turn/sides;
      const nextNeck=j+1<rim.length?angle(rim[j+1]):turn+angle(rim[0]);
      if(i<sides && (j===rim.length || nextHead<=nextNeck)) {
        i++; indices.push(a,b,ring+i%sides);
      } else {
        j++; indices.push(a,b,rim[j%rim.length]);
      }
    }
  }
  const pos=values[0], normalSums=new Float32Array(pos.length);
  for(let t=0;t<indices.length;t+=3) {
    const a=3*indices[t],b=3*indices[t+1],c=3*indices[t+2];
    const ux=pos[b]-pos[a],uy=pos[b+1]-pos[a+1],uz=pos[b+2]-pos[a+2];
    const vx=pos[c]-pos[a],vy=pos[c+1]-pos[a+1],vz=pos[c+2]-pos[a+2];
    for(const i of [a,b,c]) {
      normalSums[i]+=uy*vz-uz*vy;
      normalSums[i+1]+=uz*vx-ux*vz;
      normalSums[i+2]+=ux*vy-uy*vx;
    }
  }
  for(let i=0;i<pos.length;i+=3) {
    const len=Math.hypot(normalSums[i],normalSums[i+1],normalSums[i+2]);
    if(len>1e-12) for(let axis=0;axis<3;axis++) values[1][i+axis]=normalSums[i+axis]/len;
  }
  const socketFaces=[];
  for(let i=0;i<indices.length;i+=3) {
    const face=indices.slice(i,i+3);
    if(face.some(v=>pos[v*3]>0 && pos[v*3+1]<-.015 && pos[v*3+2]>.016)) socketFaces.push(...face);
  }
  const paws=furred?toeBoxes(values):null;
  const skinVertices=pos.length/3;
  const coatPatches=[{start:0,end:indices.length,tail:false}];
  contactIndices.push(...indices);
  const skinEnd=indices.length;
  function sampleBack(y) {
    let height=-Infinity, surface, bary;
    for(let i=0;i<skinEnd;i+=3) {
      const ids=indices.slice(i,i+3);
      const [[ax,ay,az],[bx,by,bz],[cx,cy,cz]]=ids.map(id=>pos.slice(3*id,3*id+3).map(v=>v*1000));
      const det=(bx-ax)*(cy-ay)-(cx-ax)*(by-ay);
      if(Math.abs(det)<1e-7) continue;
      const u=(-ax*(cy-ay)-(cx-ax)*(y-ay))/det, v=((bx-ax)*(y-ay)+ax*(by-ay))/det;
      if(u<0 || v<0 || u+v>1) continue;
      const z=az+u*(bz-az)+v*(cz-az);
      if(z>height) {
        height=z;
        surface=ids; bary=[1-u-v,u,v];
      }
    }
    return {height,surface,bary};
  }
  const dock=ajax?sampleBack(6.8):null;
  const dockBone=dock?.surface ? values[3][4*dock.surface[dock.bary.indexOf(Math.max(...dock.bary))]] : 31;
  if(pandan) {
    for(let y=-13;y<=8;y+=1.65) {
      const {height,surface,bary}=sampleBack(y);
      if(!surface) continue;
      const weights=new Map();
      surface.forEach((id,k)=>{
        for(let a=id*4;a<id*4+4;a++) {
          const bone=values[3][a], weight=values[2][a]*bary[k];
          if(weight) weights.set(bone,(weights.get(bone)||0)+weight);
        }
      });
      const influences=[...weights].sort((a,b)=>b[1]-a[1]).slice(0,4);
      const total=influences.reduce((s,b)=>s+b[1],0);
      while(influences.length<4) influences.push([0,0]);
      const w=influences.map(b=>b[1]/total), j=influences.map(b=>b[0]);
      const width=1.52+.39*Math.cos(y*.28);
      const baseTint=pandanBackColor(0,y,height), tint=mix(baseTint,dna.coat,.30);
      const point=(x,dy,dz,n,c)=>vertex([x,y+dy,height+dz],n,w,j,c,.18);
      const root=point(0,-1,-.36,[0,-.45,.89],baseTint);
      const left=point(-width,.48,-.23,[-.52,0,.85],baseTint);
      const right=point(width,.48,-.23,[.52,0,.85],baseTint);
      const ridge=point(0,1.05,.66,[0,-.23,.97],tint);
      const tip=point(0,2.58,.89,[0,.25,.97],mix(tint,dna.coat,.20));
      indices.push(root,ridge,left,root,right,ridge,left,ridge,tip,ridge,right,tip);
    }
  }
  // Four solid cross-sections carry the chin and the darker inside lip.
  const jawStart=values[0].length/3, sidesOfJaw=8;
  const hinge=sculpt([0,-20.4,19.25+(girth-1)*1.56],[0,-20.4,19.25],shape);
  for(const [ring,y,z,width,depth] of [[0,-20.4,18.9,1.25,.6],[1,-22.4,18.45,1.45,.72],
    [2,-25.1,18.45,.87,.52],[3,-26.35,18.65,.29,.27],[4,-26.50,18.66,.035,.05]]) {
    for(let a=0;a<sidesOfJaw;a++) {
      const angle=a*2*Math.PI/sidesOfJaw,x=Math.cos(angle)*width*(rivergale?1.10:1),up=Math.sin(angle);
      const bz=z+depth*up*(rivergale && up<0?1.12:1)+(broadHead?.30:0);
      const p=sculpt([x*girth,y+Math.min(0,y+20)*(muzzle-1),bz+(girth-1)*(bz-16)*.48],[x,y,bz],shape);
      if(pandan) {
        p[0]*=.83;
        p[1]+=.51*clamp((-y-23)/3.5);
        p[2]+=.22*clamp((-y-22)/3);
      }
      if(ajax) {
        const chin=clamp((-y-22)/4);
        p[0]*=.97+.19*chin;
        p[1]+=.41*chin;
        p[2]+=.18*chin-.07*depth*up;
      }
      vertex(p,[Math.cos(angle),-.1,up],[1,0,0,0],[jawJoint,0,0,0],up>.3?dark:mix(lightFur,dna.coat,rivergale?.18+.12*(1+up):.42),up>.3?0:skinFinish);
      if(ring) {
        const j=jawStart+ring*sidesOfJaw+a,k=jawStart+ring*sidesOfJaw+(a+1)%sidesOfJaw;
        indices.push(j-sidesOfJaw,k-sidesOfJaw,j,k-sidesOfJaw,k,j);
      }
    }
  }
  const shapes={
    // length, lateral fan, lift, thickness
    plume:[20.9,16.6,9,3.35],mineral:[29.5,20,19.4,2.1],heavy:[19.0,0,3,2.88],
    sail:[21,5,4,2.4],filament:[21,12,17,.57],brush:[20,0,3,4.1],
    brace:[17,12,6,2.1],streamer:[39,0,-14,1.9]
  };
  const [length,fan,lift,thickness]=shapes[dna.form];
  for(let tail=0;tail<dna.tails;tail++) {
    const side=dna.tails===1?0:2*tail/(dna.tails-1)-1;
    const rings=bracken?32:20,sides=ajax?8:furred?16:8,base=values[0].length/3;
    const coatStart=indices.length, tangents=[], dorsalRings=rivergale?[]:null;
    const center=t=>{
      const across=side*(1.35+fan*dna.spread*t**1.15), arch=Math.sin(Math.PI*t);
      if(dna.form==='brace'||dna.form==='filament') {
        // The crown turns back over the haunches, exposing the tips from the side.
        const crown=dna.form==='brace', phase=Math.PI*t*(crown?1.08:.88);
        const stagger=Math.sin((tail+1)*2.4+dna.phase);
        return [across,8+(crown?12:10)*Math.sin(phase)+
          (Math.cos(phase)-1)*(crown?5.7:2.9)+stagger*2*t,
          19.5+(crown?22:21)*Math.sin((crown?.82:.72)*Math.PI*t)*(1-.41*side*side)
          +t*(2.3*side+1.5*stagger)];
      }
      const reach=8+(length-3*Math.abs(side))*t;
      if(dna.form==='plume') {
        const spread=t*t*(3-2*t);
        const outer=Math.abs(side)>.7;
        const width=outer?fan*.97:fan*.43;
        const crown=clamp((t-.5)*2);
        const flare=(outer?2.0:1.25)*crown*crown*(3-2*crown);
        return [Math.sign(side)*(1.35+(width*spread+flare)*dna.spread),
          reach+(outer?0:-3)*spread,19.5+(outer?7.1:8.0)*arch+(outer?12.2:17.5)*spread];
      }
      if(ajax) {
        const fan=t*t*(3-2*t);
        const root=dock.surface?dock.height-.48:ajaxDockHeight;
        return [side*(.88+4.55*fan),5.3+(length+3-3.8*side*side)*t,
          root-.66*side*side*(1-fan)+(5.25-root)*fan+1.0*Math.sin(tail*2.4)*t];
      }
      if(pandan) return [0,reach,18.20-3.15*arch+4.85*t*t];
      if(bracken) {
        const sweep=Math.sin(.5*Math.PI*t);
        return [side*(1.15+fan*dna.spread*sweep),8+length*sweep,
          19.5+(lift+side*1.8)*arch+(2.8+side*1.1)*t];
      }
      return [across,reach,19.5+lift*t+3.2*arch*(1-.6*Math.abs(side))+1.6*Math.sin(t*3+tail)*t];
    };
    for(let r=0;r<=rings;r++) {
      const t=r/rings,p=center(t), ahead=center(t+.001);
      const dx=ahead[0]-p[0],dy=ahead[1]-p[1],dz=ahead[2]-p[2];
      const yz=Math.hypot(dy,dz), length3=Math.hypot(dx,yz);
      const tangent=[dx/length3,dy/length3,dz/length3];
      tangents.push(tangent);
      const radial=[yz/length3,-dx*dy/(yz*length3),-dx*dz/(yz*length3)];
      const upAxis=[0,-dz/yz,dy/yz];
      const plume=dna.form==='plume'||dna.form==='brush';
      const profile=u=>{
        if(ajax) return .45*(1-u)**1.65;
        if(dna.form==='brace') return thickness*(.92-.78*u)*Math.min(1,Math.sqrt((1-u)*24));
        let radius=thickness*(.58*(1-u)+Math.sin(Math.PI*u)**.85);
        if(rivergale) radius*=1+.34*clamp((u-.52)/.34);
        if(pandan) radius*=1+.12*Math.sin(Math.PI*u)**2+.32*u*u;
        if(bracken) radius+=2.1*Math.exp(-((u-.84)**2)/.009)*Math.min(1,(1-u)*14);
        return radius;
      };
      const radius=profile(t),nextT=Math.min(1,t+.001),prevT=Math.max(0,t-.001);
      const slope=(profile(nextT)-profile(prevT))/((nextT-prevT)*length3*1000);
      const joint=32+tail,w=t*t*(3-2*t);
      const anchored=ajax?(1-w)*clamp(1-t/.24):0;
      if(rivergale) {
        // Project the back's upward direction onto each local cross-section.
        // This frame stays attached to the tail as it streams back in water.
        const angle=Math.atan2(upAxis[2]-.22*upAxis[1],radial[2]-.22*radial[1]);
        dorsalRings.push({center:p,radial,up:upAxis,radius,angle});
      }
      for(let a=0;a<sides;a++) {
        const angle=2*Math.PI*a/sides,x=Math.cos(angle),up=Math.sin(angle);
        const axis=radial.map((v,k)=>v*x+upAxis[k]*up);
        const n=axis.map((v,k)=>(v-slope*tangent[k])/Math.hypot(1,slope));
        const streak=ajax||rivergale?0:bracken ? clamp(1-Math.abs(t-.885)*10)*Math.abs(up)**3
          : clamp(1-Math.abs(t-.77)*6.2)*(dna.form==='filament'?1:Math.max(0,x*side+.38*up)**3);
        const tip=rivergale?dna.coat:mix(dna.coat,dna.bib,.10+.25*(.5+.5*up)*t);
        const pigment=pandan?mix(tip,dark,.96*clamp((t-.59)/.22)):mix(tip,dna.lumen,clamp(streak)*(dna.form==='brace'?.12:.72));
        const depth=pandan && up<0 ? 1-.39*up*up*Math.sin(Math.PI*t)**.5 : 1;
        vertex(p.map((v,k)=>v+axis[k]*radius*depth*(plume?1+.06*Math.cos(3*angle+t*4):1)),n,
          [1-w-anchored,w,anchored,0],[31,joint,dockBone,0],ajax?dna.coat:pigment,rivergale?PLUME_SKIN:streak>.6 && dna.form!=='brace'?.5:1);
        const uv=groom.length-3;
        groom[uv]=Math.round(127+126*x); groom[uv+1]=Math.round(127+126*up);
        groom[uv+2]=Math.round(255*t);
        if(r) {
          const i=base+r*sides+a,j=base+r*sides+(a+1)%sides;
          indices.push(i-sides,i,j-sides,j-sides,i,j);
        }
      }
    }
    // Bracken's soft shaft ends where the first scales cover the skin.
    if(furred && !ajax) coatPatches.push({
      start:coatStart,end:bracken?coatStart+21*sides*6:indices.length,tail:true,tangents,sides,dorsalRings
    });
    if(ajax) {
      // Overlapping tapered locks share one dock and its skin weights.
      // Length and curvature vary around the bundle to break up the hem.
      for(let lock=0;lock<26;lock++) {
        const angle=lock*2.39996+dna.phase+tail*.58, offset=.5+.5*Math.sin(lock*4.17);
        const silver=.5+.5*Math.cos(lock*1.76);
        const start=values[0].length/3, segments=15;
        for(let k=0;k<=segments;k++) {
          const t=k/segments, sweep=Math.sin(Math.PI*t);
          const lane=.5+.5*Math.sin(2.4*tail+dna.phase);
          const u=t*(.66+.34*offset)*(.91+.09*lane), axis=center(u);
          // The locks twist around a fine core and open into sweeping
          // points. Turn each ribbon with the bundle so it reads in profile.
          const twist=angle+.36*Math.sin(4.2*t)+(.34+.21*offset)*t;
          const nx=Math.sin(twist), nz=Math.cos(twist);
          const spread=(.36+1.42*sweep+.28*t)*(.76+.48*offset);
          const x=axis[0]+nx*spread;
          const y=axis[1]+t*t*(1.8+6.2*offset)+1.8*lane*sweep;
          // An inner layer falls from the dock like a horse's tail skirt.
          // Outer guard hair streams past it in longer, shallow S-curves.
          const fall=(1-offset)*(3.8*sweep+5.2*t)+(1-lane)*2.10*sweep;
          const z=axis[2]+nz*(spread+.55*sweep)-t*(1.1+2.1*offset)-fall
            +(.55+1.28*offset)*Math.sin(4.9*t+angle)*t+1.1*Math.sin(6.4*t+.90*tail)*sweep;
          const width=(.105+.27*sweep+.12*t)*(1-t*t);
          const w=u*u*(3-2*u), anchored=(1-w)*clamp(1-u/.24);
          for(const edge of [-1,0,1]) {
            const keel=(1-Math.abs(edge))*width*.31;
            const marked=lock%7===0 && k>=9 && k<=12;
            const glow=marked && k===10+tail%2 && edge===0;
            const ridge=.5+.5*nz;
            const fiber=mix(dna.coat,dna.bib,(.025+.43*silver*ridge*lane+.085*(1-Math.abs(edge)))*(.3+.7*t));
            const c=marked?mix(fiber,dna.lumen,glow?.96:.46):fiber;
            const id=vertex([x+edge*width*nz+keel*nx,y,z-edge*width*nx+keel*nz],
              [nx+.38*edge*nz,-.12,nz-.38*edge*nx],[1-w-anchored,w,anchored,0],[31,32+tail,dockBone,0],c,glow?.5:LONG_HAIR);
            groom[3*id]=Math.round(127.5*(edge+1));
            groom[3*id+1]=Math.round(255*t);
            groom[3*id+2]=(lock*71+tail*37)%256;
          }
          if(k) for(let e=0;e<2;e++) {
            const i=start+3*k+e;
            indices.push(i-3,i,i-2,i-2,i,i+1);
          }
        }
      }
    }
    if(bracken) {
      // Build staggered shields on the curved pod itself. Each point borrows
      // the underlying ring's skin weights, including through a tail beat.
      const platePoint=(r,a,lift,color,finish=.18)=>{
        const at=base+r*sides+(a+sides)%sides, n=values[1].slice(3*at,3*at+3);
        const point=n.map((v,k)=>values[0][3*at+k]*1000+v*lift);
        const w=values[2][4*at+1];
        return vertex(point,n,[1-w,w,0,0],[31,32+tail,0,0],color,finish);
      };
      for(let row=0;row<5;row++) for(let col=0;col<8;col++) {
        const r=20+row*2, a=col*2+row%2;
        const copper=mix(dna.coat,dark,.34+.10*Math.cos(a+row));
        const underlap=mix(copper,dark,.48);
        const rim=mix(copper,dna.bib,.29);
        const root=platePoint(r,a,.04,underlap), left=platePoint(r+1,a-1,.17,underlap);
        const keel=platePoint(r+2,a,.67,rim), right=platePoint(r+1,a+1,.19,copper);
        const tip=platePoint(r+3,a,.41,rim);
        indices.push(root,left,keel,root,keel,right,left,tip,keel,keel,tip,right);
      }
      // Narrow amber windows open between the last rows of overlapping
      // keratin. Lift their facets above the rim and skin them with the pod.
      const ember=mix(dna.lumen,[.68,.095,.015],.73);
      const centre=mix(dna.lumen,[1,.91,.51],.56);
      for(let a=0;a<sides;a+=4) {
        const top=platePoint(26,a,.81,ember,.56), left=platePoint(28,a-1,.81,ember,.56);
        const mid=platePoint(28,a,.98,centre,.56), right=platePoint(28,a+1,.81,ember,.56);
        const end=platePoint(31,a,.61,dna.lumen,.56);
        indices.push(top,left,mid,top,mid,right,left,end,mid,mid,end,right);
      }
    }
    // The wake sees a four-sided envelope sampled along the same animated
    // tail. Individual guard hairs and claw tips need no waterline tests.
    for(let r=3;r<rings+3;r+=3) {
      const last=Math.min(r,rings);
      for(let a=0;a<sides;a+=sides/4) {
        const j=(a+sides/4)%sides;
        const prev=base+(r-3)*sides,next=base+last*sides;
        contactIndices.push(prev+a,next+a,prev+j,prev+j,next+a,next+j);
      }
    }
    if(rivergale) addPlumeGuardHairs(dorsalRings,side,tail,dna,vertex,indices,groom);
    if(dna.form==='brush') {
      // Overlapping locks break up the outer edge and carry the grain toward
      // each tip. Positions past the root follow the individual tail joint.
      for(let layer=0;layer<5;layer++) for(const edge of [-1,1]) {
        const t=.45+.095*layer, p=center(t), end=center(t+.14);
        const r=thickness*(.58*(1-t)+Math.sin(Math.PI*t)**.85);
        p[0]+=edge*r*.68;
        end[0]+=edge*r*(1.09-.05*layer);
        end[2]+=r*(.53-.16*layer);
        // Locks share the bend of their parent at the root and tip.
        lock(p,end,.58,.68,32+tail,mix(dna.coat,dna.bib,.13+.046*layer),1,t,t+.14);
      }
    }
  }
  // Project the eyelids onto the finished skull. Scaling a generic socket
  // from the spine leaves the eye floating on wide-cheeked individuals.
  function skullSurface(y,z) {
    let outer=0;
    for(let i=0;i<socketFaces.length;i+=3) {
      const a=3*socketFaces[i],b=3*socketFaces[i+1],c=3*socketFaces[i+2];
      const ay=pos[a+1]*1000,az=pos[a+2]*1000;
      const by=pos[b+1]*1000-ay,bz=pos[b+2]*1000-az;
      const cy=pos[c+1]*1000-ay,cz=pos[c+2]*1000-az;
      const det=by*cz-bz*cy;
      if(Math.abs(det)<1e-7) continue;
      const u=((y-ay)*cz-(z-az)*cy)/det,v=(by*(z-az)-bz*(y-ay))/det;
      if(u>=0 && v>=0 && u+v<=1) outer=Math.max(outer,1000*((1-u-v)*pos[a]+u*pos[b]+v*pos[c]));
    }
    return outer;
  }
  const pandaEye=pandan?pandaSkullAt(pandaEyeRow,pandaEyeAngle):null;
  for(const side of [-1,1]) {
    if(ajax) {
      // Rounded whisker pads merge into the cheek just behind the nose.
      const y=-20-4.85*muzzle, z=19.46+(girth-1)*1.66;
      const padStart=values[0].length/3, facets=16;
      for(let ring=0;ring<4;ring++) for(let i=0;i<facets;i++) {
        const radius=1-ring/3, a=i*2*Math.PI/facets;
        const py=y+.87*radius*Math.cos(a), pz=z+.49*radius*Math.sin(a);
        const lift=.33*(1-radius*radius)-.025;
        const flank=skullSurface(py,pz);
        vertex([side*(flank+lift),py,pz],[side,-.24+.25*Math.cos(a)*radius,.46*Math.sin(a)*radius],
          [1,0,0,0],[8,0,0,0],mix(dna.coat,dna.bib,.38+.32*(1-radius)),1);
        if(ring) {
          const j=padStart+ring*facets+i,k=padStart+ring*facets+(i+1)%facets;
          indices.push(j-facets,k-facets,j);
          if(radius) indices.push(k-facets,k,j);
        }
      }
    }
    if(furred) {
      // Three fine whiskers grow from each muzzle pad and sweep back into the ruff.
      const tint=mix(dna.coat,lightFur,.56);
      for(let row=0;row<3;row++) {
        const y=-20-(4.85-.28*row)*muzzle, z=19.52+(girth-1)*1.66+.17*row;
        const flank=skullSurface(y,z);
        if(!flank) continue;
        const root=flank+(ajax?.30:0), base=values[0].length/3;
        const reach=(pandan?2.65:ajax?3.75:3.1)-.24*row;
        for(const t of [0,.46,1]) {
          const radius=.054*(1-.96*t);
          for(let k=0;k<3;k++) {
            const a=k*2*Math.PI/3, ny=Math.cos(a), nz=Math.sin(a);
            vertex([side*(root+reach*t),y+(.3+.29*row)*t+.64*t*t+ny*radius,
              z+(.35*row-.24)*t-.48*t*t+nz*radius],[0,ny,nz],[1,0,0,0],[8,0,0,0],tint,0);
          }
        }
        for(let ring=0;ring<2;ring++) for(let k=0;k<3;k++) {
          const j=base+ring*3+k,next=base+ring*3+(k+1)%3;
          indices.push(...(side>0?[j,next,j+3,next,next+3,j+3]:[j,j+3,next,next,j+3,next+3]));
        }
      }
    }
    // A low corneal dome sits proud of the cheek. The narrow luminous iris
    // surrounds a dark pupil so the face still has a gaze in full daylight.
    const eye=[side*2.77*girth,-22.22+(muzzle-1)*-2.22,21.58+(girth-1)*2.68];
    sculpt(eye,[side*2.77,-22.22,21.58],shape);
    // The broad cheek turns sharply into the bridge. Sample its centre
    // once and orient the whole cornea there so its upper rim cannot fold
    // across the forehead when a projection misses the curved brow.
    const orbitY=ajax?eye[1]-.28:pandaEye?.[1];
    const orbitZ=ajax?eye[2]-.68:pandaEye?.[2];
    const orbit=ajax?skullSurface(orbitY,orbitZ):0;
    if(furred && side===1) {
      const family=rivergale?.18:bracken?.38:pandan?.60:.84;
      const centerY=pandan||ajax?orbitY:eye[1]-.48;
      const centerZ=pandan||ajax?orbitZ:eye[2]-.52;
      for(let i=0;i<skinVertices;i++) {
        if(values[4][4*i+3]===Math.round(65535*NOSE_LEATHER)) continue;
        groom[3*i]=Math.round(255*clamp(.5+(1000*pos[3*i+1]-centerY)/12));
        groom[3*i+1]=Math.round(255*clamp(.5+(1000*pos[3*i+2]-centerZ)/12));
        groom[3*i+2]=Math.round(255*family);
      }
    }
    const eyeBase=values[0].length/3, facets=14;
    if(furred) eye[1]-=.48;
    const iris=ajax?[.52,.27,.048]:furred?dna.lumen:mix(dna.bib,dna.lumen,.34);
    const layers=[[1,.012],[.82,.12],[.47,.21],[0,.23]];
    for(let layer=0;layer<layers.length;layer++) {
      const [radius,rise]=layers[layer];
      for(let a=0;a<(radius?facets:1);a++) {
        const angle=a*Math.PI*2/facets, along=Math.cos(angle)*radius, up=Math.sin(angle)*radius;
        // Pinch the corners of the lids and let the upper lid shade the iris.
        const span=furred && layer===2?.64:1;
        const opening=furred?.58*(1-.32*Math.abs(Math.cos(angle))):.54;
        const y=eye[1]+(broadHead?.35:0)+.91*along*span;
        const z=eye[2]-(broadHead?1.26:.52)+opening*up+(furred?.22:.1)*along*span;
        // The crown rises steeply toward the ears. Cross the cheek diagonally
        // in its own coordinates so the eye sits level when viewed head-on.
        const cheek=pandan?pandaSkullAt(pandaEyeRow+along,pandaEyeAngle+.29*up-.245*along):null;
        const p=ajax
          ? [side*(orbit+.47*along+.12+.92*rise),orbitY+.69*along-.57*rise,orbitZ+.51*up+.105*along]
          : pandan
          ? [side*(cheek[0]+.058+.86*rise),cheek[1]-.05-.64*rise,cheek[2]+.12*rise]
          : [side*(skullSurface(y,z)+rise*(furred?.57:1)+.035),y,z];
        // The clear dome bulges towards the viewer, independently of the
        // pigment plane below. U runs from the nose towards the outer corner.
        // These four portraits carry the soft pupil boundary in the dome's rings.
        const portraitColor=layer===0?mix(dna.coat,dark,.66):
          layer===1?mix(iris,dark,.18+.72*clamp(up/.82)):dark;
        const id=vertex(p,[side*(.86+.39*along),-.62+.64*along,.09+1.06*up],
          [1,0,0,0],[8,0,0,0],furred?portraitColor:iris,CORNEA);
        groom[3*id]=Math.round(127.5*(1+along*span));
        groom[3*id+1]=Math.round(127.5*(1+up));
        groom[3*id+2]=furred?0:217;
        if(!radius) {
          const rim=id-facets;
          for(let a=0;a<facets;a++) indices.push(rim+a,rim+(a+1)%facets,id);
        } else if(layer) {
          const j=eyeBase+facets*layer+a,k=eyeBase+facets*layer+(a+1)%facets;
          indices.push(j-facets,k-facets,j,k-facets,k,j);
        }
      }
    }
    if(ajax) {
      for(let i=0;i<5;i++) {
        const t=i/4, y=eye[1]-.15+2.15*t;
        const z=eye[2]+.10+.40*t+.38*Math.sin(Math.PI*t);
        const x=side*(skullSurface(y,z)+.10);
        lock([x,y,z],[x+side*.07,y+.21,z+.06],.10,.12,8,dna.lumen,.5);
      }
    }
    if(furred && !pandan && !ajax) {
      // A tapered sweep of guard hairs follows the skull above each lid.
      for(let i=0;i<11;i++) {
        const t=i/10, y=eye[1]-.79+1.55*t;
        const z=eye[2]-.20+.48*Math.sin(t*Math.PI*.85)+.38*t;
        const width=.042+.078*Math.sin(Math.PI*t);
        const endY=y+.45, endZ=z+.23+.10*Math.sin(3*i);
        const start=values[0].length/3;
        for(const [py,pz,lift] of [[y,z-width,.044],[y,z+width,.05],[endY,endZ,.092]]) {
          const flank=skullSurface(py,pz);
          const id=vertex([side*(flank+lift),py,pz],[side,-.55,.62],[1,0,0,0],[8,0,0,0],
            mix(dna.coat,browGold,.46+.17*Math.sin(i*2)),GUARD_HAIR);
          const corner=id-start;
          groom[3*id]=[0,255,126][corner];
          groom[3*id+1]=corner===2?242:0;
          groom[3*id+2]=i*71%256;
        }
        if(side>0) indices.push(start,start+2,start+1);
        else indices.push(start,start+1,start+2);
      }
    }
    if(roundEars) {
      // A continuous rolled rim and recessed inner bowl. The tip follows
      // the animated pinna and the base follows the skull as the head turns.
      const base=values[0].length/3, sides=12, button=shape.ears==='button';
      const anchor=[side*2.65*girth,-19.25,23+(girth-1)*3.2];
      sculpt(anchor,[side*2.65,-19.25,23],shape);
      if(pandan) {anchor[0]*=.84;anchor[2]+=.50;}
      const size=(button?.82:shape.ears==='shell'?1.03:1.25)*shape.earScale*(pandan?1.22:1);
      const earJoint=side>0?10:14;
      const rings=pandan?[[.05,.61],[.73,.42],[1,0],[.88,-.34],[.64,-.22],[.30,.14],[.015,.18]]
        :[[.04,.55],[.80,.36],[1,0],[.82,-.36],[.04,.06]];
      const auricleStart=indices.length;
      for(let ring=0;ring<rings.length;ring++) {
        const [radius,depth]=rings[ring];
        for(let i=0;i<sides;i++) {
          const a=2*Math.PI*i/sides, dx=radius*Math.cos(a), dz=radius*Math.sin(a);
          const swivel=pandan?.38:shape.ears==='shell'?.83:.70;
          const rim=pandan?dx*(1.31-.16*dz)+.16*dz:dx*1.45+.28*dz;
          const p=[anchor[0]+side*size*(rim*Math.cos(swivel)-depth*Math.sin(swivel)),
            anchor[1]+size*(rim*Math.sin(swivel)+depth*Math.cos(swivel)),anchor[2]+size*(dz*(pandan?1.18:1.36)+.32)];
          const w=.35+.28*dz;
          const color=pandan?(ring===3?mix(dna.coat,lightFur,.39):mix(dna.coat,dark,ring>=5?.89:ring===4?.36:.62))
            :ring===4?mix(dna.coat,dark,.65):ring===3?mix(dna.bib,dna.coat,.56):dna.coat;
          const inward=pandan && ring>=4?-.72:1;
          vertex(p,[side*dx*inward,ring<2?.8:-.8,dz*inward],[1-w,w,0,0],[8,earJoint,0,0],color,skinFinish);
          if(ring) {
            const j=base+ring*sides+i,k=base+ring*sides+(i+1)%sides;
            indices.push(j-sides,k-sides,j,k-sides,k,j);
          }
        }
      }
      if(pandan) coatPatches.push({start:auricleStart+sides*6,end:auricleStart+sides*18,ear:true});
    }
    // A layered cheek and throat ruff follows the neck when turning. Keep
    // the otter-like family smooth, and give the cold-weather family bulk.
    for(let i=0;i<6 && traits.ruff>.3 && !furred;i++) {
      const y=-19+i*1.18, z=20.35-i*.53, x=side*(2.28+.18*i)*girth;
      const root=sculpt([x,y,z],[x/girth,y,z],shape);
      lock(root,[root[0]+side*traits.ruff*1.4,root[1]+2.5*traits.ruff,root[2]-2.65*traits.ruff],
        1.04,.67,i<2?8:6,mix(lightFur,dna.coat,.32+.09*i));
    }
    for(const front of [false,true]) {
      const joint=front?(side>0?46:50):(side>0?44:48);
      const y=front?-12.45:8.05;
      if(furred) {
        addPaw(paws.get(joint),joint,dna.form,dna.bib,vertex,indices,contactIndices);
        continue;
      }
      for(const toe of [-1,0,1]) {
        const x=side*3.4+toe*.54*paw;
        const root=sculpt([x,y,.56],[x,y,.56],shape);
        lock(root,[root[0],root[1]-traits.claw*(1.1-.15*Math.abs(toe)),.15],
          .20*paw,.21,joint,mix(dark,dna.bib,.17),0);
      }
    }
  }
  if(dna.form==='sail') {
    const start=indices.length;
    // When folded, the free hem lifts between the wrist and ankle. Give
    // each rib a little camber and interpolate its attachments across the sail.
    for(const side of [-1,1]) {
      const front=side>0?45:49,hind=side>0?43:47;
      const base=values[0].length/3, ribs=6, bands=3;
      for(let r=0;r<=ribs;r++) for(let b=0;b<=bands;b++) {
        const t=r/ribs, outer=b/bands, bow=Math.sin(t*Math.PI);
        const x=3.4+bow*(2.7*outer+1.15*Math.sin(outer*Math.PI));
        const z=15.1+outer*(3.9+5.7*bow-15.1)+.4*Math.sin(r*1.7)*outer;
        const p=[x*side,-9.5+18*t,z];
        const glow=outer===1 && r>1 && r<ribs-1;
        const tint=glow?mix(dna.bib,dna.lumen,.55):mix(dna.coat,dna.bib,.16+.25*outer);
        vertex(p,[side,.1,.26],[(1-t)*(1-outer),t*(1-outer),(1-t)*outer,t*outer],
          [4,1,front,hind],tint,glow?.5:.18);
        if(r && b) {
          const i=base+r*(bands+1)+b,j=i-bands-1;
          indices.push(...(side>0?[j-1,j,i,j-1,i,i-1]:[j-1,i,j,j-1,i-1,i]));
        }
      }
    }
    contactIndices.push(...indices.slice(start));
  }
  // Smooth the undercoat before planting hairs so they follow the same
  // light and lay on both sides of a triangle or a pigment seam.
  softenCoatNormals(values[0],values[1],values[4]);
  if(furred) addTarnidCoat(values,indices,coatPatches,dna,vertex,groom,
    pandan?{backColor:pandanBackColor,orbitY:pandaEye[1],orbitZ:pandaEye[2]}:null);
  if(pandan) {
    // Set the skull close to the shoulder. The jaw, ears and guard hairs
    // follow exactly the same neck compression as their underlying skin.
    function tuckHead(y) {
      const t=clamp((-y-12)/7);
      return t*t*(3-2*t);
    }
    for(let i=0;i<pos.length;i+=3) {
      const t=tuckHead(pos[i+1]*1000);
      pos[i+1]+=.00144*t;
      pos[i+2]-=.00108*t;
    }
    const t=tuckHead(hinge[1]);
    hinge[1]+=1.44*t;hinge[2]-=1.08*t;
  }
  if(ajax) {
    // Add length between the girdles. Carry the entire hindquarter, groom
    // and tail with the pelvis, keeping the head and jaw hinge together.
    for(let i=1;i<pos.length;i+=3) {
      const t=clamp((pos[i]+.009)/.016);
      pos[i]+=.00175*t*t*(3-2*t);
    }
  }
  return {arrays:[...typed(values),Uint8Array.from(groom)],indices,contactIndices,jawHinge:hinge.map(v=>v*.001)};
}

// A heavy pod settles after the stride. The horsehair locks follow one
// another closely, while the shorter plumes can move more independently.
const tailMotion = {
  plume:    { sway:.085, speed:2.15, lag:1.15, flex:.038 },
  mineral:  { sway:.078, speed:1.65, lag:1.35, flex:.083 },
  heavy:    { sway:.115, speed:1.75, lag:0,    flex:.060 },
  streamer: { sway:.077, speed:1.85, lag:.22,  flex:.082 }
};
const defaultMotion={sway:.105,speed:2.3,lag:1.7,flex:0};
export function poseFan(matrices,dna,time,base,gesture,swim,cycle,stride) {
  base.set(matrices[31]);
  const motion=tailMotion[dna.form]??defaultMotion;
  const stream=dna.form==='plume'?swim:0;
  const afloat=dna.form==='streamer'?.30*swim:-.66*stream;
  for(let i=0;i<dna.tails;i++) {
    const wave=gesture.voice.swing*gesture.wagWeight*Math.sin(gesture.wagPhase-i*gesture.voice.lag);
    const phase=i*motion.lag;
    const drift=dna.form==='streamer'?.042*stride*Math.sin(cycle-1.3-phase)*(1-swim):0;
    const angle=motion.sway*Math.sin(time*motion.speed+phase+dna.phase)+wave+drift;
    const pitch=afloat+motion.flex*(1-swim)*stride*Math.sin(cycle-1.04-.48*phase);
    const c=Math.cos(angle),s=Math.sin(angle),cp=Math.cos(pitch),sp=Math.sin(pitch);
    const m=matrices[32+i];m.set(base);
    for(let row=0;row<3;row++) {
      m[row]=c*base[row]+s*base[4+row];
      m[4+row]=-s*base[row]+c*base[4+row];
      const y=m[4+row],z=base[8+row];
      m[row]*=1-.46*stream;
      m[4+row]=cp*y+sp*z;
      m[8+row]=cp*z-sp*y;
      m[12+row]+=(dna.form==='streamer'?.00975:.008)*(base[4+row]-m[4+row])+(dna.form==='streamer'?ajaxDockHeight*.001:.0195)*(base[8+row]-m[8+row]);
    }
  }
}
