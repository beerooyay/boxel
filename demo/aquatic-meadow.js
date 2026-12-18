// Submerged rosettes grow in small colonies on the shelves. Each blade is a
// seven-triangle opaque ribbon. Only its free end bends in the local current.
import { metres, locationOf, lakeOutlets, outletPoint, riverX, riverCurrent, spring, waterLevel } from './valley-layout.js';

export function aquaticMeadow(groundAt, random, sparse) {
  const roots=[], leaves=[], current=[0,0];
  const sites=[
    [14.5,20.5], [.1,20.3], [-9.4,28], [-27.8,21.2], [-22.9,3.5], [-16.5,-12.8], [12.1,-1.4]
  ].map(locationOf);
  sites.push([spring.x-metres(9),spring.z], [spring.x+metres(7),spring.z+metres(4)]);
  for (const z of [-82,-70,-58,-51,-40,-34,-18].map(metres)) sites.push([riverX(z)+.72*Math.sin(z),z]);
  for (const reach of lakeOutlets) {
    for (let s=9; s<reach.length+1; s+=7) sites.push(outletPoint(reach,s));
  }
  for (const [cx,cz] of sites) {
    const patchTint=random(), aColony=random()*6.283;
    const dx=1.32*Math.cos(aColony), dz=.96*Math.sin(aColony);
    for (let tuft=0; tuft<(sparse?11:18); tuft++) {
      const r=Math.sqrt(random()), a=random()*Math.PI*2;
      const satellite=tuft%3===0 ? -1 : 1;
      const x=cx+satellite*dx+1.72*r*Math.cos(a), z=cz+satellite*dz+1.34*r*Math.sin(a);
      const family=tuft%4===0 ? .77+.23*patchTint : .14+.52*patchTint;
      const y=groundAt(x,z), water=waterLevel(x,z), depth=water-y;
      if (depth<.26 || depth>2.85) continue;
      const height=Math.min(depth-.14,(.37+.65*random())*(.8+.35*family));
      riverCurrent(x,z,water,current);
      const count=4+Math.floor(random()*4), start=random()*Math.PI*2;
      for (let j=0;j<count;j++) {
        const angle=start+(j+.32*random())*Math.PI*2/count;
        const length=height*(.63+.37*random());
        // The last component packs relative width and pigment into one seed.
        roots.push(x,y-.025,z,length);
        leaves.push(angle, current[0],current[1],family*.68+random()*.32);
      }
    }
  }
  return { aRoot:Float32Array.from(roots), aLeaf:Float32Array.from(leaves) };
}

export const aquaticVertex = `
in vec4 aRoot, aLeaf;
out vec3 vLeaf, vWP; out float vLit;
uniform vec3 uSunDir;
void main(){
  int id=gl_VertexID;
  float u=float(id/2)*.25, side=id==8?0.:float(id%2)*2.-1.;
  vec2 radial=vec2(cos(aLeaf.x),sin(aLeaf.x)), across=vec2(-radial.y,radial.x);
  float hue=aLeaf.w, L=aRoot.w, flex=u*u, speed=length(aLeaf.yz);
  float swell=dot(aRoot.xz,vec2(.53,.31))-uTime*(.83+.48*speed);
  vec2 oscillation=vec2(sin(swell-1.65*u),cos(swell+.8-1.65*u));
  vec2 lean=radial*(.12*u+(.21+.21*hue)*flex)+aLeaf.yz*flex*.68;
  lean+=oscillation*(.13+.075*speed)*flex;
  lean+=.26*localWind(aRoot.xz).zw*flex;
  float broad=smoothstep(.54,.91,hue);
  // Spoon-shaped leaves open above a narrow stalk among the ribbon grass.
  float ribbon=.021*(.61+.39*sin(3.14159*u))*(1.-.67*u);
  float spoon=.006+.064*sin(3.14159*clamp((u-.25)/.75,0.,1.));
  float width=mix(ribbon,spoon,broad);
  vec3 p=aRoot.xyz;
  p.xz+=L*(lean+across*width*side*uLodW);
  p.y+=L*u*(1.-(.16+.15*speed)*u);
  vLeaf=vec3(u,side,hue); vWP=p;
  vLit=.59+.25*dot(radial,uSunDir.xz)+.16*u;
  gl_Position=project(p);
}`;
export const aquaticFragment = `
in vec3 vLeaf, vWP; in float vLit; out vec4 o;
void main(){
  float u=vLeaf.x;
  vec3 pigment=mix(vec3(.06,.155,.059),vec3(.23,.28,.083),vLeaf.z);
  float crease=1.-smoothstep(.025,.16+fwidth(vLeaf.y),abs(vLeaf.y));
  pigment*=.56+.48*u+.20*(1.-abs(vLeaf.y))+.10*vLeaf.y+.15*crease;
  vec3 light=ambient(vec3(0.,1.,0.))*2.7+uSunCol*(.75*max(uSunDir.y,0.)*vLit*directLight(vWP));
  o=vec4(tonemap(pigment*light),0.);
}`;
