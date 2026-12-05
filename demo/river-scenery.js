// Distances are metres along each outlet and signed distances across its bank.
// The west pool sits in a bedding plane. The southern backwater has only a
// few low stones above water, with colonies of tidecups on its shallower bar.
import { metres, lakeOutlets, outletPoint, outletAt, falls, riverX } from './valley-layout.js';

const willowBeds=[
  [9,-.86,1.55,.62,.93,.16], [12,-1.00,2.02,.83,.96,.19],
  [17,-.90,1.18,.44,.63,.10], [19.3,-1.10,1.86,.61,.92,.23],
  [43,-.87,1.75,.61,.97,.07], [46.7,-.89,2.57,1.13,1.33,.17],
  [50,-.86,2.02,1.26,1.48,.26], [53,-.91,2.31,1.45,1.26,.20],
  [55.4,-.65,2.02,.88,1.06,.14], [57.7,-.18,1.72,.62,.98,.11],
  [57.9,.40,1.09,.48,.83,.22], [47,.94,1.18,.46,.78,.16]
];
const reedBeds=[
  [10,.85,1.00,.49,.84,.92], [15,1.04,1.61,.76,1.14,.68],
  [42,-.88,1.58,.64,.93,.89], [47,-.98,2.03,.83,1.13,.78],
  [51,-.88,1.67,.63,.98,.88], [54,-.53,1.25,.45,.84,.76]
];
function bankPoint(reach,s,fraction) {
  const [x,z]=outletPoint(reach,metres(s));
  const surface=outletAt(x,z),w=surface.width,offset=w*fraction;
  return reach.west ? [x,z+offset] : [x+offset,z];
}

export function scenicBeds() {
  const beds=[];
  for(const [index,sections] of [willowBeds,reedBeds].entries()) {
    for(const [s,bank,sx,sy,sz,yaw] of sections) {
      const [x,z]=bankPoint(lakeOutlets[index],s,bank);
      beds.push([x,z,sx,sy,sz,yaw]);
    }
  }
  return beds;
}

export function riverPlants({height,level,clear,slope,random,small,draw}) {
  const patches=[];
  // Plant on one side at a time; gaps give a clear view through each bend.
  for(const [i,stations] of [[0,[[5,-1.12],[10,-1.30],[16,1.12],[33,-1.12],[40,1.08],[47,1.11],[53,.96]]],
                             [1,[[5,.98],[9,1.03],[13,-1.12],[19,-1.10],[38,.83],[42,.96],[46,.88],[49,.90],[51,-1.05]]]]) {
    for(const [s,b] of stations) patches.push([...bankPoint(lakeOutlets[i],s,b),i]);
  }
  for(const [run,side] of [[-1,-2.3],[.8,-4.1],[2.3,-3.0],[3.5,3.5],[7.2,-2.9]]) {
    const z=falls.lip+metres(run); patches.push([riverX(z)+metres(side),z,0]);
  }
  for(const [cx,cz,kind] of patches) {
    const n=kind===1 ? 16 : 12;
    for(let i=0;i<(small ? Math.ceil(n*.65):n);i++) {
      const a=random()*2*Math.PI,dist=2.05*Math.sqrt(random());
      const x=cx+dist*Math.cos(a),z=cz+.68*dist*Math.sin(a), y=height(x,z);
      const above=y-level(x,z);
      if(above<-.12 || above>2.40 || slope(x,z)<.67 || !clear(x,z)) continue;
      const size=(kind===1 ? .72 : .59)*(.52+.82*random()), turn=random()*2*Math.PI, tint=random();
      if(kind===1) {
        // Reedwater's mature cups open above the wet stones. Younger folded
        // cups fill the spaces between them and keep the waterline visible.
        const radius=.43+.12*random(),lobes=9;
        for(let j=0;j<lobes;j++) {
          const phi=turn+2*Math.PI*j/lobes;
          draw(x,y,z,1,phi,size,.55*size*radius,5,radius,.89+.09*Math.cos(3*phi),.045,tint);
        }
        for(let j=0;j<3;j++) draw(x,y,z,1,turn+j*2.4,size*1.17,.014,6,radius*.27,.85,0,tint);
      } else {
        // Copper lanterns rise through the fern fans in the damp crevices.
        for(let j=0;j<7;j++) draw(x,y,z,1,turn+j*.898,size*.89,.12,0,.71,.46,.34,.59);
        if(i%3===0) for(let j=0;j<2;j++) draw(x,y,z,1,turn+j*1.57,size*1.12,.061,4,.54,.95,0,0);
      }
    }
  }
}
