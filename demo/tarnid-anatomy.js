// Region profiles are independent of the caudal organ. Dimensions are in the
// fox rig's millimetre bind frame (x across, y toward the tail, z upward).
const trunks = {
  runner:    { shoulder:.08, haunch:.16, withers:.45, belly:.18, tuck:.95 },
  digger:    { shoulder:.38, haunch:.13, withers:.85, belly:1.25, tuck:.08 },
  burrower:  { shoulder:.30, haunch:.42, withers:.6, belly:1.65, tuck:.03, rump:3.8, neckSet:1.8 },
  furnace:   { shoulder:.51, haunch:.22, withers:2.4, belly:2.25, tuck:.12, stance:1.35 },
  glider:    { shoulder:.02, haunch:.19, withers:.05, belly:.52, tuck:.35 },
  swimmer:   { shoulder:.03, haunch:.04, withers:-.65, belly:.72, tuck:.12 },
};
const skulls = {
  wedge: { cheek:.11, bridge:.04, crown:.35, drop:.1 },
  blunt: { cheek:.45, bridge:.72, crown:1.45, drop:.55 },
  spade: { cheek:.26, bridge:.49, crown:.16, drop:1.45 },
  tapered: { cheek:.08, bridge:.16, crown:.12, drop:.6 },
};
const feet = { track:.08, rake:.72, pad:.53, paddle:.38 };
export function anatomyFor(parts, roll) {
  const [trunk,skull,earChoices,foot]=parts;
  const choices=earChoices.split('/');
  const ears=choices[Math.floor(roll()*choices.length)];
  return {trunk:trunks[trunk],skull:skulls[skull],ears,foot:feet[foot],
    shoulderScale:.84+.32*roll(), hipScale:.82+.36*roll(), headScale:.86+.28*roll(),
    earScale:.88+.24*roll(), pawScale:.87+.26*roll()};
}
function smooth(x) {
  const t=Math.max(0,Math.min(1,x));
  return t*t*(3-2*t);
}
const band=(x,center,range)=>smooth(1-Math.abs(x-center)/range);

// Move pigment seams, muzzle, eyes and attachment roots through the same
// continuous field. The ground plane stays fixed under all four soles.
export function sculpt(p,bind,shape) {
  const [x,y,z]=bind, side=Math.sign(x);
  const chest=band(y,-8.4,7.6)*smooth((z-4)/10);
  const rear=band(y,5.2,6.2)*smooth((z-6)/9);
  const belly=band(y,-1.7,10)*band(z,13,5.3);
  const waist=band(y,1.4,5.4)*band(z,14,5);
  const head=smooth((-y-14)/5), neck=band(y,-13.4,5)*band(z,18.4,6);
  const cheek=head*band(y,-19.9,5.3), nose=smooth((-y-20)/5.5);
  const {trunk,skull}=shape;
  p[0]*=1+chest*trunk.shoulder*shape.shoulderScale+rear*trunk.haunch*shape.hipScale
    +shape.headScale*(cheek*skull.cheek+nose*skull.bridge+neck*skull.cheek*.46);
  p[2]+=chest*trunk.withers*smooth((z-16)/4)*shape.shoulderScale
    -belly*trunk.belly+waist*trunk.tuck+cheek*skull.crown*smooth((z-18)/4)-nose*skull.drop;
  if(trunk.rump) {
    p[2]+=trunk.rump*band(y,3,9)*smooth((z-14)/7)-.5*head;
    p[1]+=trunk.neckSet*head;
  }
  // Widen the toes around each local foot axis, not around the spine.
  const sole=smooth((4.4-z)/3.5), spread=sole*shape.foot*shape.pawScale;
  const forearm=band(y,-9.4,4.5)*band(z,8,7);
  p[0]+=(x-side*3.35)*(spread+forearm*trunk.shoulder*1.8);
  if(trunk.stance) p[0]+=side*trunk.stance*smooth((14-z)/10);
  p[1]+=(y+9.4)*forearm*trunk.shoulder*1.2;
  p[1]-=spread*.7;
  return p;
}
