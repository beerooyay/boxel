// Pale guard hairs only grow along the dorsal part of Rivergale's plume.
// Each strip curves along the existing skin and uses the shared fibre atlas
// for the fine strands between its tapered edges.
import { PLUME_HAIR } from './tarnid-coat.js';

export function addPlumeGuardHairs(rings, side, tail, dna, vertex, indices, groom) {
  let state=(dna.seed ^ Math.imul(tail+1,0x45d9f3b))>>>0;
  function random() {
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    return state/4294967296;
  }
  const lerp=(a,b,t)=>a+(b-a)*t;
  const mirror=Math.sign(side);
  function surface(ring,offset) {
    const frame=rings[ring], angle=frame.angle+mirror*offset;
    const c=Math.cos(angle), s=Math.sin(angle);
    const r=frame.radius*(1+.06*Math.cos(3*angle+4*ring/(rings.length-1)));
    const normal=frame.radial.map((v,k)=>v*c+frame.up[k]*s);
    const across=frame.radial.map((v,k)=>mirror*(-v*s+frame.up[k]*c));
    return {point:frame.center.map((v,k)=>v+r*normal[k]),normal,across};
  }
  for(let hair=0;hair<20;hair++) {
    const blue=hair%5<2;
    const flank=hair%2?1:-1;
    const root=.29+.30*random();
    const end=root+.17+.15*random();
    // The blue stems part into small locks; a few warm shafts follow either
    // edge of the part. No shaft runs around the belly of a plume.
    const lane=blue?.05+.075*(hair%3):.35+.15*(hair%3);
    const startAngle=flank*(lane+random()*.15);
    const sweep=flank*(.13+.33*random());
    const width=.08+.075*random();
    const lift=.18+.27*random(), strength=(blue?.25:.36)+.26*random();
    const phase=Math.floor(random()*256);
    const pigment=blue?dna.lumen.map((v,k)=>lerp(v,dna.bib[k],.22)):dna.bib;
    const base=vertexPair(0);
    for(let step=1;step<=6;step++) {
      const next=vertexPair(step/6);
      const prev=base+2*(step-1);
      indices.push(prev,prev+1,next,next,prev+1,next+1);
    }

    function vertexPair(u) {
      const t=lerp(root,end,u), scaled=t*(rings.length-1);
      const ring=Math.floor(scaled), frac=scaled-ring;
      const angle=startAngle+sweep*Math.sin(Math.PI*u*.86);
      const a=surface(ring,angle), b=surface(ring+1,angle);
      const w=t*t*(3-2*t), profile=Math.sin(Math.PI*u)**.68;
      const height=.04+lift*(.34*u+.66*profile);
      const half=width*(.07+.93*profile);
      const color=dna.coat.map((c,k)=>lerp(c,pigment[k],strength*profile));
      const normal=a.normal.map((v,k)=>lerp(v,b.normal[k],frac));
      const mid=normal.map((v,k)=>lerp(a.point[k],b.point[k],frac)+v*height);
      let id;
      for(const edge of [-1,1]) {
        const point=mid.map((v,k)=>v+edge*half*lerp(a.across[k],b.across[k],frac));
        id=vertex(point,normal,[1-w,w,0,0],[31,32+tail,0,0],color,PLUME_HAIR);
        groom[3*id]=edge<0?0:255;
        groom[3*id+1]=Math.round(239*u);
        groom[3*id+2]=phase;
      }
      return id-1;
    }
  }
}
