import {parcelSurface} from './current-mesh.js';

const {sin,cos,PI}=Math;

// Rising fuel paths in a local frame. Neighbouring kernels merge around a
// common base, curl out into tongues, then thin and shed their tips. A fixed
// grid in this frame keeps steering and resizing independent of resolution.
export function flameSurface(){
  // Advect a common centreline through the fuel. Each cross-section
  // narrows on the way up and opens into a sheet as the plume rolls.
  const spine=Array.from({length:15},()=>({}));
  const points=Array.from({length:9*15},()=>({x:0,y:0,z:0}));
  return t=>{
    for(let i=0;i<15;i++){
      const u=i/14,travel=4.35*t-5.6*u;
      const turn=travel+.61*sin(2.8*t-4.2*u);
      const ring=spine[i];
      ring.x=(.077+.19*u)*sin(turn);
      ring.z=(.055+.16*u)*cos(turn*.81-.44);
      ring.width=1+.24*sin(travel+.7);
      ring.y=.063*cos(turn-.9);
    }
    for(let k=0;k<9;k++){
      const phase=k*2.39996;
      const rise=1.03+.24*sin(phase*4+t*4)+.15*cos(phase*2-t*6);
      for(let i=0;i<15;i++){
        const p=points[k*15+i],u=i/14,ring=spine[i];
        // Delay successive layers of uplift so the heat rolls through the
        // body and out of the tips. Keep the roots in one pool of fuel.
        const pulse=t*5.4-7*u,drift=u*u;
        const theta=phase+.95*u+.55*sin(pulse+phase);
        const spread=k===0?.018:.052+.22*sin(PI*u)+.22*drift+.09*sin(phase*3+pulse);
        p.taper=1-.31*drift*drift;
        p.x=ring.x+cos(theta)*spread*ring.width+drift*(.08+.13*sin(phase-pulse));
        p.z=ring.z+sin(theta)*spread/ring.width+drift*.12*cos(pulse*.85+phase);
        p.y=ring.y-.34+u*rise+.063*sin(phase+pulse);
      }
    }
    // The same compact kernel and iso-density as liquid water.
    return parcelSurface(points,0,.85);
  };
}
