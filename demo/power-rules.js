// Stable inventory ids. Times are seconds of simulation, distances in metres.
// Sustain starts on release. Recovery runs in parallel with the effect.
export const rules=[
 ['water','Strike','Bolt','7 m',.42,1.05,.75],
 ['water','Sweep','Wave','7 m',.42,1.05,1.6],
 ['water','Area','Collapse','2.45 m',.42,1.05,1.4],
 ['water','Traversal','Platform','2.3 m wide',.86,10,2],
 ['water','Barrier','Guard','3.5 m wide',.88,8,2.4],
 ['water','Strike','Volley','4 m',.68,1.05,1.75],
 ['air','Sweep','Arc','10 m',.19,.72,.65],
 ['air','Sweep','Lift','5.4 m',.26,1.12,1.35],
 ['air','Area','Aura','2 m radius',.32,2.35,3.2],
 ['fire','Sweep','Wave','8 m',.25,1.47,1.9],
 ['fire','Area','Burst','7.3 m radius',.21,.93,2.8],
 ['fire','Area','Eruption','2–12 m',.35,2.44,3.6],
 ['earth','Barrier','Ridge','7.2 m',.31,8,3.5],
 ['earth','Traversal','Charge','4.4 m',.23,1.36,2],
 ['earth','Area','Pillars','2–12 m',.36,7,4],
 ['air','Traversal','Dash','5.6 m',.15,.72,1.65],
 ['air','Sweep','Fork','9 m',.22,1,1.2],
 ['air','Area','Vacuum','2–12 m',.34,2,2.7],
 ['fire','Strike','Lance','12 m',.18,.94,1],
 ['fire','Area','Zone','2–12 m',.38,5,5.5],
 ['fire','Sweep','Spiral','4 m radius',.28,1.9,2.6],
 ['earth','Barrier','Enclosure','2–12 m',.39,9,5],
 ['earth','Strike','Ricochet','12 m',.23,1.45,1.5],
 ['earth','Traversal','Causeway','8 m',.32,10,4]
].map(([element,category,role,range,gather,duration,recovery])=>({element,category,role,range,gather,duration,recovery}));
export const iceLife=id=>rules[id].duration/.91;
export const describe=id=>{
 const r=rules[id];
 return [r.category.toUpperCase()+' / '+r.role,r.range,r.gather+' s gather',r.duration+' s active',r.recovery+' s recovery'].join('  ·  ');
};
