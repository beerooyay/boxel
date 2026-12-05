import { interpolate, loadAnimal } from './animal-rig.js';
import { gestures } from './tarnid-gestures.js';
import { createLife } from './tarnid-life.js';
import { sampleWaterline, waterlineEdges } from './swim-wake.js';

const clips = ['Idle','Walk','Trot','Canter','Bound','Swim','Upright','UprightIdle','TurnLeft','TurnRight','Leap'];
const rigURL = name => new URL('./tarnid-rigs/'+name,import.meta.url);
const clamp = (v,min=0,max=1) => Math.max(min,Math.min(max,v));
const smooth = v => v*v*(3-2*v);
const mix = (a,b,t) => a+(b-a)*t;
let profiles;

async function loadProfile(id){
  if(!profiles) profiles=fetch(rigURL('profiles.json')).then(r=>{
    if(!r.ok) throw Error('Could not load Tarnid movement profiles');
    return r.json();
  }).catch(error=>{profiles=null;throw error;});
  return (await profiles)[id];
}

function decodePads(bytes, names){
  const input=new DataView(bytes), chars=new TextDecoder();
  if(input.getUint32(0,true)!==0x31444150) throw Error('Invalid Tarnid paw probes');
  let at=4;
  const u32=()=>{const value=input.getUint32(at,true);at+=4;return value;};
  const f32=()=>{const value=input.getFloat32(at,true);at+=4;return value;};
  return Array.from({length:4},()=>{
    const count=u32();
    return Array.from({length:count},()=>Array.from({length:u32()},()=>{
      const name=chars.decode(new Uint8Array(bytes,at,32)).split('\0')[0];
      at+=32;
      const x=f32()/100,z=f32()/100,y=f32()/100,w=f32(), bone=names.indexOf(name);
      if(bone<0) throw Error('Paw probe cannot find '+name);
      return [bone,x,y,z,w];
    }));
  });
}

// Rotate a joint and everything below it around the joint's current pivot.
function tilt(matrix, a, b, angle){
  const c=Math.cos(angle), s=Math.sin(angle);
  for(let i=0;i<12;i+=4){
    const u=matrix[i+a], v=matrix[i+b];
    matrix[i+a]=c*u-s*v;matrix[i+b]=s*u+c*v;
  }
}

const boneAliases={Pelvis:'pelvis',Chest:'spine_04',Neck:'neck_01',Head:'head',TailBase:'tail_root'};
for(const [side,s] of [['L','l'],['R','r']]) Object.assign(boneAliases,{
  ['Scapula_'+side]:'scapula_'+s,['UpperFore_'+side]:'upperarm_'+s,['LowerFore_'+side]:'lowerarm_'+s,
  ['ForePaw_'+side]:'hand_'+s,['Thigh_'+side]:'thigh_'+s,['Shin_'+side]:'calf_'+s,['HindPaw_'+side]:'toes_'+s});

// Where each paw is within its own step: 0..0.5 through stance, 0.5..1
// through swing, so gaits with different duty factors line up paw for paw.
function stepOf(phase, offset, duty){
  const p=(phase+offset)%1;
  return p<duty ? .5*p/duty : .5+.5*(p-duty)/(1-duty);
}
// The phase of a new gait that keeps every paw closest to where it already
// is in its step (circular mean of the per-paw solutions).
function alignPhase(phase, from, to){
  let x=0, y=0;
  for(let i=0;i<4;i++){
    const q=stepOf(phase,from.phase[i],from.duty[i]), d=to.duty[i];
    const p=q<.5 ? 2*q*d : d+(2*q-1)*(1-d);
    const a=2*Math.PI*(p-to.phase[i]);
    x+=Math.cos(a); y+=Math.sin(a);
  }
  return ((Math.atan2(y,x)/(2*Math.PI))%1+1)%1;
}
const LADDER=['Walk','Trot','Canter','Bound'];

const octahedron=[0,2,3, 0,3,4, 0,4,5, 0,5,2, 1,3,2, 1,4,3, 1,5,4, 1,2,5];

export async function loadAuthoredTarnid(gl, shader, species, seed){
  const [profile, padBytes] = await Promise.all([
    loadProfile(species.id),
    fetch(rigURL(species.id+'.pads')).then(r=>{
      if(!r.ok) throw Error('Could not load Tarnid paw probes');
      return r.arrayBuffer();
    })
  ]);
  const rig=await loadAnimal(gl,shader,species.url,profile.clips.Jump_Hold?[...clips,'Jump_Hold']:clips,false,null,true);
  try { return poseController(rig,shader,species,seed,profile,padBytes); }
  catch(error){rig.dispose();throw error;}
}

function poseController(rig,shader,species,seed,profile,padBytes){
  const { floor }=profile;
  // The Unreal-era rigs use capitalised bone names; Rivergale rig 2 uses the
  // lower-case Blender/UE5 skeleton names. Ask for either.
  const node=name=>{
    const found=rig.nodeIndex(name);
    return found>=0||!boneAliases[name]?found:rig.nodeIndex(boneAliases[name]);
  };
  const bones=rig.world, root=node('Root')>=0?node('Root'):node('Pelvis');
  const pelvis=node('Pelvis'), chest=node('Chest'), head=node('Head'), neck=node('Neck');
  const spine=['Spine','spine_01','spine_02','spine_03'].map(node).filter(i=>i>=0);
  const scapula=[node('Scapula_L'),node('Scapula_R')];
  const tail=['TailBase','Tail1','UpperTail1','LowerTail1','plume_upper_l_01','plume_upper_r_01'].map(node).filter(i=>i>=0);
  // Gait changes and procedural step sway can be tuned per creature.
  const gaitSpeed={trot:1.38,canter:2.42,bound:3.55,...profile.gaits};
  const sway=profile.sway??1;
  // Reactive head, spine and plume springs for creatures whose clips are
  // authored to carry them (see tarnid-life.js).
  const life=profile.life?createLife(node,tilt,seed):null;
  // A braced crouch for surfing: the slide leans into the held jump crouch.
  const brace=rig.clips.Jump_Hold?rig.rest.map(v=>v.slice()):null;
  let braceClock=0, frameDt=1/60, landing=false;
  // The outgoing gait keeps stepping while it fades out, instead of freezing.
  let outgoing=null, outgoingPhase=0;
  const maxCadence=profile.maxCadence??2.1;
  const voice=gestures(species.form);
  const pads=decodePads(padBytes,rig.boneNames);
  const padCentres=Array.from({length:4},()=>new Float32Array(3));
  const padHeights=pads.map(samples=>new Float32Array(samples.length));
  const radius=new Float32Array(4);
  const pose=rig.rest.map(v=>v.slice()), live=rig.rest.map(v=>v.slice()), from=rig.rest.map(v=>v.slice());
  rig.sample(pose,rig.clips.Idle,0);
  live.forEach((value,i)=>value.set(pose[i]));
  rig.apply(live);
  const shoulderHeight=Math.max(.38,bones[chest][13]-floor);
  const eyeHeight=Math.max(shoulderHeight+.10,bones[head][13]-floor+.04);
  const draft=Math.max(.26,Math.min(eyeHeight-.088,-floor+profile.waterline));
  const silhouette={front:0,rear:0,width:0};
  for(const bone of rig.skinMatrices.keys()){
    const transform=bones[node(rig.boneNames[bone])];
    silhouette.front=Math.max(silhouette.front,transform[14]+.13);
    silhouette.rear=Math.max(silhouette.rear,-transform[14]+.13);
    silhouette.width=Math.max(silhouette.width,Math.abs(transform[12])+.10);
  }
  const contactScale=Math.max(1,eyeHeight/1.02,silhouette.front/.95,silhouette.rear/1.14,silhouette.width/.45);
  const waterline={centre:(bones[chest][14]+bones[pelvis][14])*.5,halfLength:.53*shoulderHeight,
    halfWidth:.32*shoulderHeight,draft};
  for(let i=0;i<4;i++) radius[i]=clamp(.108*shoulderHeight,.044,.113)*(i%2?.99:1.06);
  const supports=[
    [pelvis,chest,.27,0],[chest,neck,.24,0],[neck,head,.19,0],
    ...tail.slice(0,3).map(index=>[pelvis,index,.11,5])
  ];
  for(let i=0;i<4;i++){
    const side=i<2?'L':'R', fore=i%2===1, group=fore?(i<2?1:2):(i<2?3:4);
    const upper=node((fore?'UpperFore':'Thigh')+'_'+side), lower=node((fore?'LowerFore':'Shin')+'_'+side);
    const paw=node((fore?'ForePaw':'HindPaw')+'_'+side);
    supports.push([upper,lower,.12,group],[lower,paw,.083,group],[paw,~i,.074,group]);
  }
  const segments=supports.filter(([a])=>a>=0);
  const positions=new Float32Array(segments.length*18), originalIndices=[], groups=[];
  const proxyJoints=new Uint8Array(segments.length*24), proxyWeights=new Float32Array(proxyJoints.length);
  segments.forEach(([, , , group],i)=>{
    groups.push(group);
    originalIndices.push(...octahedron.map(vertex=>6*i+vertex));
    for(let k=0;k<6;k++){proxyJoints[(i*6+k)*4]=i;proxyWeights[(i*6+k)*4]=1;}
  });
  const surfaces=[{positions,indices:Uint16Array.from(originalIndices),joints:proxyJoints,weights:proxyWeights}];
  const wetEdges=waterlineEdges(surfaces,groups);
  const worldPads={paws:new Float32Array(16),x:0,z:0,length:0,width:0};
  let gait='Idle', active='Idle', phase=0, fade=1, pace=0, flexCycle=0, turn=0, lean=0, skim=0, load=0;
  let stepAmount=0, bodyLift=0, isSliding=false, submerged=false, grounded=true;
  let poseDirty=true, meshDirty=true;
  function probeFeet(){
    for(let i=0;i<4;i++){
      let x=0,z=0;
      for(let j=0;j<pads[i].length;j++){
        let y=0;
        for(const [joint,px,py,pz,w] of pads[i][j]){
          const m=rig.skinMatrices[joint];
          x+=w*(m[0]*px+m[4]*py+m[8]*pz+m[12]);
          y+=w*(m[1]*px+m[5]*py+m[9]*pz+m[13]-floor);
          z+=w*(m[2]*px+m[6]*py+m[10]*pz+m[14]);
        }
        padHeights[i][j]=y;
      }
      padHeights[i].sort();
      const n=pads[i].length;
      padCentres[i].set([x/n,padHeights[i][Math.floor(.17*n)],z/n]);
    }
  }
  function palette(){
    if(!poseDirty) return;
    rig.sample(pose,rig.clips[active],clamp(phase)*rig.clips[active].duration);
    if(active==='Leap'){
      // Kinematic travel comes from the input controller. Use the pose for the
      // compression, push and landing while collision supplies the higher arc.
      pose[root][0]=rig.rest[root][0];
      pose[root][2]=rig.rest[root][2];
      if(!grounded) pose[root][1]=rig.rest[root][1]+.24*(pose[root][1]-rig.rest[root][1]);
    }
    if(brace&&gait==='Slide'){
      const hold=rig.clips.Jump_Hold, depth=.28+.5*load;
      rig.sample(brace,hold,braceClock*hold.duration);
      for(let i=0;i<pose.length;i++){
        interpolate(pose[i],pose[i],0,brace[i],0,3,depth,0);
        interpolate(pose[i],pose[i],3,brace[i],3,4,depth,3);
      }
    }
    const weight=smooth(fade);
    if(outgoing&&fade<1) rig.sample(from,rig.clips[outgoing],outgoingPhase*rig.clips[outgoing].duration);
    for(let i=0;i<pose.length;i++){
      if(fade>=1) live[i].set(pose[i]);
      else {
        interpolate(live[i],from[i],0,pose[i],0,3,weight,0);
        interpolate(live[i],from[i],3,pose[i],3,4,weight,3);
      }
    }
    const wave=Math.sin(phase*2*Math.PI), lag=Math.sin(phase*2*Math.PI-.9);
    const swell=Math.sin(flexCycle*2*Math.PI);
    const axial=species.id==='Bracken'?1.28:species.id==='Rivergale'?.73:1;
    const step=sway*stepAmount;
    const rearRoll=axial*(-.048*step*lag+.06*lean-.054*skim*swell);
    const frontRoll=axial*(.073*step*wave+.12*lean+.072*skim*swell);
    rig.apply(live,(i,world)=>{
      const m=world[i];
      if(i===pelvis){tilt(m,0,1,rearRoll);tilt(m,1,2,.025*skim*swell);}
      if(spine.includes(i)) {
        tilt(m,2,0,(.052*step*wave+.075*turn)*axial/spine.length);
        tilt(m,1,2,(.030*step*lag-.041*load)*axial/spine.length);
      }
      if(i===chest){tilt(m,0,1,frontRoll);tilt(m,2,0,-.051*axial*turn);}
      if(i===neck){
        tilt(m,0,1,-.44*frontRoll);
        tilt(m,1,2,.047*step*lag+.063*load+voice.nod);
      }
      if(scapula.includes(i)){
        const side=i===scapula[0]?1:-1;
        tilt(m,1,2,side*(.026*step*wave+.064*skim*swell));
      }
      if(tail.includes(i))tilt(m,2,0,(-.065*turn+voice.voice.swing*voice.wagWeight*Math.sin(voice.wagPhase))/Math.sqrt(tail.length));
      life?.adjust(i,world,frameDt);
    });
    probeFeet();
    poseDirty=false;
    meshDirty=true;
  }

  function advance(dt,distance,running,turning,jumpPhase,swimming,scrambling,stroke,grade=0,diagonal=0,settle=0,push=-1,ride=null){
    palette();
    voice.advance(dt);
    const speed=Math.abs(distance)/dt;
    pace=mix(pace,speed,-Math.expm1(-12*dt));
    turn=mix(turn,turning,-Math.expm1(-10*dt));
    isSliding=!!ride?.active;
    submerged=!!ride?.water;
    grounded=jumpPhase<0 && !swimming;
    lean=mix(lean,isSliding?ride.lean:0,-Math.expm1(-7*dt));
    skim=mix(skim,submerged?clamp(ride.speed/2.4):0,-Math.expm1(-7*dt));
    load=mix(load,isSliding?mix(.61,1.0,ride.dig):0,-Math.expm1(-9*dt));
    flexCycle=(flexCycle+dt*(.7+.65*skim))%1;
    stepAmount=mix(stepAmount,grounded&&!isSliding?clamp(speed/1.6):0,-Math.expm1(-8*dt));
    // The game only reports running above 2 m/s; with a tuned speed ladder the
    // gait follows the actual pace so the walk never has to skate.
    // Change gait a little past each threshold so a pace near one cannot
    // flip the gait back and forth.
    const rank=Math.max(0,LADDER.indexOf(gait)), band=profile.gaits?.06:0;
    const above=(t,r)=>pace>t*(r<rank?1-band:1+band);
    const gaitOnLand=pace<.11?'Idle':!running&&!profile.gaits?'Walk':above(gaitSpeed.bound,3)?'Bound':
      above(gaitSpeed.canter,2)?'Canter':above(gaitSpeed.trot,1)?'Trot':'Walk';
    let next=isSliding?'Slide':swimming?'Swim':push>=0||jumpPhase>=0?'Leap':scrambling?'Scramble':gaitOnLand;
    // Let the authored landing absorb play out after touchdown unless the
    // creature is already running away from it.
    if(push>=0||jumpPhase>=0) landing=false;
    else if(gait==='Leap'&&next!=='Swim'&&next!=='Slide'&&(landing||phase>=profile.touchdown-.02)&&
      phase<.96&&pace<gaitSpeed.canter){ next='Leap'; landing=true; }
    else landing=false;
    if(next!==gait){
      from.forEach((value,i)=>value.set(live[i]));
      const stepping=['Walk','Trot','Canter','Bound','Scramble'];
      const was=active, clipOf=g=>g==='Scramble'?'Walk':g;
      if(!stepping.includes(next)||!stepping.includes(gait)){ phase=0; outgoing=null; }
      else if(fade>=1&&clipOf(next)!==was){
        // Hand over paw for paw and keep the old gait moving under the fade.
        outgoing=was; outgoingPhase=phase;
        phase=alignPhase(phase,profile.clips[was],profile.clips[clipOf(next)]);
      }
      else outgoing=null;  // changed again mid-fade: blend from the live pose
      fade=0;
      gait=next;
    }
    active=gait==='Slide'?'Idle':gait==='Scramble'?'Walk':gait;
    const moveProfile=profile.clips[active], period=moveProfile.duration;
    if(gait==='Slide') phase=0;
    else if(gait==='Swim')phase=stroke;
    else if(gait==='Leap'&&landing)phase=Math.min(1,phase+dt/period);
    else if(gait==='Leap')phase=push>=0?mix(profile.crouch,profile.takeoff,smooth(push)):
      mix(profile.takeoff,profile.touchdown,clamp((jumpPhase-.24)/.70));
    else if(gait==='Idle')phase=(phase+dt/period)%1;
    else phase=(phase+1+Math.sign(distance)*Math.min(maxCadence*dt,Math.abs(distance)/moveProfile.stride))%1;
    if(outgoing){
      const old=profile.clips[outgoing];
      outgoingPhase=(outgoingPhase+1+Math.sign(distance)*Math.min(maxCadence*dt,Math.abs(distance)/old.stride))%1;
    }
    fade=clamp(fade+dt/(gait==='Slide'?.29:gait==='Swim'?.47:gait==='Leap'?.13:outgoing?.30:.24));
    if(fade>=1) outgoing=null;
    frameDt=dt;
    if(brace) braceClock=(braceClock+dt/rig.clips.Jump_Hold.duration)%1;
    if(life){
      const flight=clamp((jumpPhase-.24)/.70);
      life.advance({dt,pace,turn,gait,lean,load,
        airborne:jumpPhase>=.24&&!swimming, rise:Math.cos(Math.PI*flight),
        crouch:push>=0?1:0});
    }
    poseDirty=true;
    palette();
    // Keep the supporting paws near the ground without muffling the lift of
    // the other pair. On water they yield against the surface as their load shifts.
    const bearings=padCentres.filter((_,i)=>
      (phase+moveProfile.phase[i])%1<moveProfile.duty[i] || gait==='Slide');
    const sole=bearings.length?Math.min(...bearings.map(p=>p[1])):0;
    const skimmingSink=.045+.020*Math.sin(flexCycle*4*Math.PI);
    const support=isSliding ? (submerged?-skimmingSink:0)-sole :
      grounded?clamp(-sole,-.12,.14)-.035*settle:0;
    bodyLift=mix(bodyLift,support,-Math.expm1(-(grounded||isSliding?19:10)*dt));
  }

  // An animated contact hull lets the shore react to the current surface
  // without CPU skinning the entire textured coat on every frame.
  function contactSurfaces(){
    palette();
    if(!meshDirty)return surfaces;
    const up=1/contactScale;
    segments.forEach(([start,finish,width],i)=>{
      const a=bones[start], b=finish<0?padCentres[~finish]:bones[finish];
      const ax=a[12],ay=a[13]-floor,az=a[14];
      const bx=finish<0?b[0]:b[12],by=finish<0?b[1]:b[13]-floor,bz=finish<0?b[2]:b[14];
      const r=width*shoulderHeight, mx=(ax+bx)/2,my=(ay+by)/2,mz=(az+bz)/2;
      const dx=bx-ax,dy=by-ay,dz=bz-az, length=Math.hypot(dx,dy,dz)||1;
      const ux=dx/length,uy=dy/length,uz=dz/length;
      const horizontal=Math.hypot(ux,uz);
      const px=horizontal>.001?uz/horizontal:1,pz=horizontal>.001?-ux/horizontal:0;
      const qx=uy*pz,qy=uz*px-ux*pz,qz=-uy*px;
      const values=[ax-ux*r*.45,ay-uy*r*.45,az-uz*r*.45,bx+ux*r*.45,by+uy*r*.45,bz+uz*r*.45,
        mx+px*r,my,mz+pz*r,mx+qx*r,my+qy*r,mz+qz*r,mx-px*r,my,mz-pz*r,mx-qx*r,my-qy*r,mz-qz*r];
      for(let j=0;j<18;j++)positions[i*18+j]=(values[j]+(j%3===1?bodyLift:0))*up;
    });
    meshDirty=false;
    return surfaces;
  }
  function draw(origin,basis,wet,target){
    palette();
    const offset=bodyLift-floor;
    rig.draw([origin[0]+basis[3]*offset,origin[1]+basis[4]*offset,origin[2]+basis[5]*offset],basis,1,wet,target);
  }
  function sampleGroundShadow(x,y,z,basis){
    palette();
    let left=Infinity,right=-Infinity,aft=Infinity,front=-Infinity;
    for(let i=0;i<4;i++){
      const [px,py,pz]=padCentres[i], vertical=py+bodyLift, r=radius[i], j=4*i;
      worldPads.paws[j]=x+basis[0]*px+basis[3]*vertical+basis[6]*pz;
      worldPads.paws[j+1]=z+basis[2]*px+basis[5]*vertical+basis[8]*pz;
      worldPads.paws[j+2]=y+basis[1]*px+basis[4]*vertical+basis[7]*pz;
      worldPads.paws[j+3]=r;
      left=Math.min(left,px-r);right=Math.max(right,px+r);
      aft=Math.min(aft,pz-r);front=Math.max(front,pz+r);
    }
    const cx=(left+right)/2,cz=(aft+front)/2;
    worldPads.x=x+basis[0]*cx+basis[6]*cz;
    worldPads.z=z+basis[2]*cx+basis[8]*cz;
    worldPads.length=(front-aft)/2+.20*shoulderHeight;
    worldPads.width=(right-left)/2+.23*shoulderHeight;
    return worldPads;
  }
  function waterContacts(origin,basis,height,slopeX,slopeZ,bounds){
    contactSurfaces();
    sampleWaterline(wetEdges,contactScale,origin,basis,height,slopeX,slopeZ,bounds);
  }
  return {shader,species,seed,eyeHeight,shoulderHeight,silhouette,sampleGroundShadow,draft,
    swimPitch:.032,waterline,contactScale,emote:action=>voice.trigger(action),advance,draw,contactSurfaces,waterContacts,
    dispose:rig.dispose,get gait(){return gait;},
    // The posed skin palette, for offline renders and tests.
    get skinPalette(){palette();return rig.skinMatrices;}};
}
