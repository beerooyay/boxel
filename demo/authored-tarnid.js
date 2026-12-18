import {walkSpeed,runSpeed} from './fox-motion.js';
import { surfRiseSeconds } from './tarnid-slide.js';
import { quadrupedCapture } from './tarnid-mocap.js';
import { pivotSteps, movingTurnSteps } from './aven-pivot.js';
import { interpolate, loadAnimal } from './animal-rig.js';
import { rigURL } from './tarnids.js';
import { avenClips, avenJump, jumpDrive, brackenClips, brackenJump } from './aven-motion.js';
import { groundTravel, matchFootfalls } from './tarnid-locomotion.js';
import { loadFlex, loadPawPlacement, strideCarriage } from './tarnid-flex.js';
import { tarnidExpressions } from './tarnid-expressions.js';
import { gestures } from './tarnid-gestures.js';
import { sampleWaterline, waterlineEdges } from './swim-wake.js';

const clips = ['Idle','Walk','Trot','Canter','Bound','Swim','Upright','UprightIdle','TurnLeft','TurnRight','Leap'];
const clamp = (v,min=0,max=1) => Math.max(min,Math.min(max,v));
const smooth = v => v*v*(3-2*v);
const mix = (a,b,t) => a+(b-a)*t;
const groundGaits=['Walk','Trot','Canter','Bound'];
const travelGait = name => groundGaits.includes(name);
const rollPhase = (phase,distance,stride) => ((phase+distance/stride)%1+1)%1;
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

const octahedron=[0,2,3, 0,3,4, 0,4,5, 0,5,2, 1,3,2, 1,4,3, 1,5,4, 1,2,5];

export async function loadAuthoredTarnid(gl, shader, species, seed, textureSize){
  const [profile, padBytes] = await Promise.all([
    loadProfile(species.rigId),
    fetch(rigURL((species.modelId ?? species.rigId)+'.pads')).then(r=>{
      if(!r.ok) throw Error('Could not load Tarnid paw probes');
      return r.arrayBuffer();
    })
  ]);
  const additions=species.rigId==='Rivergale'?avenClips:profile.jump?brackenClips:[];
  const keep=[...clips,...additions];
  const rig=await loadAnimal(gl,shader,species.url,keep,false,null,species.form,textureSize);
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
  const upperNeck=node('neck_02'), nape=node('neck_03'), jaw=node('jaw');
  const scapula=[node('Scapula_L'),node('Scapula_R')];
  // The scanned plume fan lies almost entirely across the rump. Sweep its
  // branches aft at their sockets. The six animated joints still shape each plume.
  const plumes=new Map();
  if(species.rigId==='Rivergale'){
    for(const level of ['upper','lower']) for(const side of ['l','r']){
      const prefix='plume_'+level+'_'+side+'_', sign=side==='l'?1:-1;
      plumes.set(node(prefix+'01'),{
        middle:node(prefix+'03'), tip:node(prefix+'06'),
        spread:level==='upper'?-.22*sign:0, pitch:level==='upper'?-.36:-.05,
        sweep:level==='upper'?0:-.61*sign
      });
    }
  }
  function carryPlume(index,world){
    const plume=plumes.get(index);
    if(!plume) return;
    const m=world[index];
    tilt(m,0,1,plume.spread);
    tilt(m,1,2,plume.pitch);
    tilt(m,0,2,plume.sweep);
  }
  const tail=plumes.size ? [node('TailBase'),...plumes.keys()] :
    ['TailBase','Tail1','UpperTail1','LowerTail1'].map(node).filter(i=>i>=0);
  // Gait changes and procedural step sway can be tuned per creature.
  // Leave room for each stride to finish between changes of gait.
  const gaitSpeed={trot:1.89,canter:2.32,bound:2.85};
  const sway=profile.sway??1;
  const bracken=rig.clips.Jump_Start && profile.jump;
  const aven=plumes.size>0;
  // Claude's wider elbows and straighter rear columns are a world-space
  // adjustment, applied before each joint's children so the whole limb follows.
  const splay=new Map();
  if(aven) for(const [side,sign] of [['l',1],['r',-1]]){
    for(const [name,degrees] of [['upperarm',6.5],['lowerarm',-2.5],['wrist',-2],['hand',-4],
      ['thigh',2],['calf',-2.5],['foot',5],['hock',2.5],['toejoint',-2.25],['toes',-4.5]]){
      const joint=node(name+'_'+side);
      if(joint>=0)splay.set(joint,sign*degrees*Math.PI/180);
    }
  }
  const proportions={
    Rivergale:{scale:.81}, Bracken:{scale:1.50,hind:1.05,flare:.34},
    Ajax:{scale:1.05,front:.95}, Pandan:{scale:1.10}
  }[species.rigId];
  const absorb=loadFlex(node,aven,proportions);
  const expressions=(bracken || aven) && tarnidExpressions(aven,node,tilt);
  const authored=!!rig.clips.Jump_Start;
  const jump=authored ? (bracken ? brackenJump(rig.clips,bracken) : avenJump(rig.clips,profile.launches)) : jumpDrive();
  const bodyScale=proportions.scale;
  const walk=groundTravel(walkSpeed,bodyScale*profile.clips.Walk.stride,!!rig.clips.Walk_Start);
  // Bracken's diagonal and rotary gaits can have the same loaded foot but
  // opposite knee folds. Score the limb pose as well as its contact clock.
  const matchJoints=!aven ? ['L','R'].flatMap(side=>
    ['UpperFore','LowerFore','Carpus','Thigh','Shin','Hock'].map(name=>node(name+'_'+side))) : [];
  const voice=gestures(species.form);
  const pads=decodePads(padBytes,rig.boneNames);
  const padCentres=Array.from({length:4},()=>new Float32Array(3));
  const padHeights=pads.map(samples=>new Float32Array(samples.length));
  const radius=new Float32Array(4);
  const pose=rig.rest.map(v=>v.slice()), live=rig.rest.map(v=>v.slice()), from=rig.rest.map(v=>v.slice());
  const carriage=strideCarriage(rig,node,aven,groundGaits);
  rig.sample(pose,rig.clips.Idle,0);
  live.forEach((value,i)=>value.set(pose[i]));
  rig.apply(live,carryPlume,0,world=>absorb(world,0,0,0));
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
  for(const extent of Object.keys(silhouette))silhouette[extent]*=bodyScale;
  const waterline={centre:(bones[chest][14]+bones[pelvis][14])*.5*bodyScale,halfLength:.53*shoulderHeight*bodyScale,
    halfWidth:.32*shoulderHeight*bodyScale,draft:draft*bodyScale};
  for(let i=0;i<4;i++) radius[i]=clamp(.108*shoulderHeight,.044,.113)*(i%2?.99:1.06);
  const supports=[
    [pelvis,chest,.27,0],[chest,neck,.24,0],[neck,head,.19,0]
  ];
  if(plumes.size){
    for(const [base,{middle,tip}] of plumes){
      supports.push([base,middle,.13,5],[middle,tip,.16,5]);
    }
  } else {
    supports.push(...tail.slice(0,3).map(index=>[pelvis,index,.11,5]));
  }
  const braceJoints=new Map();
  for(let i=0;i<4;i++){
    const side=i<2?'L':'R', fore=i%2===1, group=fore?(i<2?1:2):(i<2?3:4);
    const upper=node((fore?'UpperFore':'Thigh')+'_'+side), lower=node((fore?'LowerFore':'Shin')+'_'+side);
    const paw=node((fore?'ForePaw':'HindPaw')+'_'+side);
    braceJoints.set(upper,i);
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
  let gait='Idle', active='Idle', phase=0, fade=1, pace=0, flexCycle=0, turn=0, curve=0, lean=0, skim=0, load=0;
  let outgoing=null, selectedBlend=0;
  let stepAmount=0, bodyLift=0, isSliding=false, submerged=false, grounded=true;
  let paddle=0, strokeAngle=0, chestLead=0, hipFollow=0;
  let jumpTravel=0, ridePitch=0, rideLag=0, landingLag=0;
  // Local wind-up yaw, nose pitch, front load and tail counterweight.
  const accents=[
    [.13,.08,.024,.1],[-.16,.09,.037,.13],[.23,-.06,.022,.23],
    [-.09,.16,.04,.09],[.06,-.18,.051,.12],[-.14,-.21,.019,.14],
    [.22,.03,.018,.27],[-.06,.19,.038,.13],[-.21,-.04,.025,.26],
    [-.15,.13,.03,.15],[.04,.1,.046,.19],[.12,-.16,.031,.13],
    [.08,-.13,.049,.12],[-.11,.13,.047,.15],[.04,.17,.055,.1],
    [.08,.07,.024,.21],[-.19,.09,.019,.25],[.11,-.15,.046,.17],
    [.16,-.07,.021,.11],[-.08,.18,.043,.12],[.25,.06,.028,.28],
    [-.1,.12,.05,.14],[.18,.17,.033,.18],[.07,.14,.042,.12]
  ];
  let coil=0,nose=0,counter=0;
  let foreLoad=0, rearLoad=0, sideLoad=0, slipLoad=0, surfPosture=0;
  const priorPawDepth=new Float64Array(4), pawVelocity=new Float64Array(4);
  let priorDistance=0, priorDt=0;
  let rawHeadPitch=0, headHorizon=null, gazeBlend=0;
  const resolveLegs=world=>absorb(world,foreLoad,rearLoad,sideLoad,aven?0:(proportions.flare??.23)*surfPosture);
  const resolveBody=world=>{
    resolveLegs(world);
    carriage.apply(world);
    if(expressions)expressions.resolve(world);
    // Rotate the weighted trunk after FK so chest roll cannot drag a
    // planted carpus. Neck motion propagates normally to the skull.
    const [pitch,,bend,roll]=capture.body;
    for(let j=0;j<spine.length;j++){
      const m=world[spine[j]],w=(j+1)/spine.length;
      tilt(m,2,0,.8*bend);
      tilt(m,1,2,.36*pitch);
      tilt(m,0,1,.36*w*roll);
    }
    tilt(world[chest],0,1,.36*roll);
  };
  let poseDirty=true, meshDirty=true;
  const footChains=aven ? [['toes','toejoint'],['hand','wrist','fingers','knuckle']] :
    [['Hock','HindPaw'],['Carpus','ForePaw']];
  const turnFeet=(aven?['l','r']:['L','R']).flatMap(side=>
    footChains.map(chain=>chain.map(name=>node(name+'_'+side))));
  const surfFeet=turnFeet.map(joints=>({joints,roll:0,pitch:0,y:0}));
  function probeFeet(measureSurf=false){
    for(let i=0;i<4;i++){
      let x=0,z=0,sumY=0,xx=0,zz=0,xz=0,xy=0,zy=0;
      for(let j=0;j<pads[i].length;j++){
        let vx=0,y=0,vz=0;
        for(const [joint,px,py,pz,w] of pads[i][j]){
          const m=rig.skinMatrices[joint];
          vx+=w*(m[0]*px+m[4]*py+m[8]*pz+m[12]);
          y+=w*(m[1]*px+m[5]*py+m[9]*pz+m[13]-floor);
          vz+=w*(m[2]*px+m[6]*py+m[10]*pz+m[14]);
        }
        x+=vx; z+=vz;
        if(measureSurf){
          sumY+=y; xx+=vx*vx; zz+=vz*vz; xz+=vx*vz; xy+=vx*y; zy+=vz*y;
        }
        padHeights[i][j]=y;
      }
      padHeights[i].sort();
      const n=pads[i].length;
      const pad=padCentres[i];
      if(measureSurf){
        // Fit the loaded sole to the support plane in body coordinates.
        xx-=x*x/n; zz-=z*z/n; xz-=x*z/n; xy-=x*sumY/n; zy-=z*sumY/n;
        const det=xx*zz-xz*xz, foot=surfFeet[i];
        foot.roll=det>1e-10 ? clamp(-Math.atan((xy*zz-zy*xz)/det),-.45,.45) : 0;
        foot.pitch=det>1e-10 ? clamp(Math.atan((zy*xx-xy*xz)/det),-.45,.45) : 0;
        foot.y=sumY/n+floor;
      }
      pad[0]=x/n; pad[1]=padHeights[i][Math.floor(.17*n)]; pad[2]=z/n;
    }
  }
  probeFeet();
  const capture=quadrupedCapture(species,profile,shoulderHeight,padCentres);
  const pivot=pivotSteps(padCentres.map(p=>p.slice()),bodyScale);
  const stepThroughTurn=movingTurnSteps(bodyScale,aven ? 0 : .88);
  let pivotTargets=null, movingTurnFrame=null, movingTurnDt=0;
  // Keep the two last displayed poses, including interrupted blends. Velocity
  // is measured per joint, so a swinging hock can carry on while the hips settle.
  const previous=aven && live.map(joint=>joint.slice());
  const departure=aven && live.map(joint=>joint.slice());
  const momentumPose=aven && live.map(joint=>joint.slice());
  const placePaws=loadPawPlacement(node,aven);
  const terrainOffsets=Array.from({length:4},()=>new Float32Array(3));
  // Solve only the residual under the actual animated sole. The torso has
  // already followed the slope. Leave the authored swing and takeoff free.
  function fitTerrain(x,y,z,basis,heightAt,dt){
    const paws=sampleGroundShadow(x,y,z,basis).paws;
    let changed=false;
    for(let i=0;i<4;i++){
      const offset=terrainOffsets[i], j=i*4;
      const lift=padCentres[i][1]+bodyLift;
      const load=1-smooth(clamp((lift-.016)/.066));
      const gap=load>0 ? heightAt(paws[j],paws[j+1])-paws[j+2] : 0;
      const target=clamp(gap/(bodyScale*Math.max(.65,basis[4])),-.032,.059)*load;
      offset[1]=mix(offset[1],target,-Math.expm1(-38*dt));
      if(Math.abs(offset[1])>.001)changed=true;
    }
    if(!changed)return;
    placePaws(bones,terrainOffsets);
    rig.updateSkin();
    probeFeet();
    meshDirty=true;
  }
  let poseDt=0, elapsed=0, carryDt=0, carried=false, distanceSinceSwitch=0;
  let contacts=[];
  let launchSupport=null;
  let gazeTurn=0, shoulderTurn=0, hipLag=0;
  const applySplay=(i,world)=>{
    const angle=splay.get(i);
    if(angle!==undefined)tilt(world[i],0,1,angle);
  };
  function sampleLaunchPads(time){
    rig.sample(pose,rig.clips.Gallop_Leap,time);
    pose[root][0]=rig.rest[root][0];
    pose[root][2]=rig.rest[root][2];
    rig.apply(pose,applySplay,0,resolveLegs);
    probeFeet();
    const low=Math.min(...padCentres.map(p=>p[1]));
    return padCentres.map(p=>[p[1]-low,p[2]]);
  }
  function beginJump(){
    jump.begin(travelGait(gait) && pace>.25,phase,prepareLaunch);
  }
  function prepareLaunch(entry,duration){
    if(aven && priorDt>0){
      const start=padCentres.map(p=>[p[1]+bodyLift,p[2]]);
      const takeoff=profile.launches?.Gallop_Leap.takeoff ?? .7755;
      const foreTime=takeoff-.137;
      const fore=sampleLaunchPads(foreTime), rear=sampleLaunchPads(takeoff);
      const speed=priorDistance/priorDt;
      launchSupport=start.map((p,i)=>{
        const hind=i%2===0;
        const scale=duration/(takeoff-entry);
        const span=hind ? duration-.107 : (foreTime-entry)*scale;
        const target=(hind ? rear : fore)[i][1]+speed*((hind ? takeoff : foreTime)-entry)*scale;
        const dz=target-p[1], drift=clamp(pawVelocity[i],-3,7);
        const tangent=Math.sign(dz)*Math.min(Math.abs(dz),Math.max(0,Math.sign(dz)*drift)*span);
        const toeOff=dz<-.025 ? .28*(1-clamp(p[0]/.10)) : 0;
        return {start:p,dz,span,tangent,toeOff,height:Math.min(.17,.70*Math.abs(dz)),
          release:hind ? duration : span+.026};
      });
      poseDirty=true;
    }
  }
  function palette(){
    if(!poseDirty) return;
    rig.sample(pose,rig.clips[active],clamp(phase)*rig.clips[active].duration);
    if(outgoing)rig.sample(from,rig.clips[outgoing.clip],outgoing.phase*rig.clips[outgoing.clip].duration);
    if(gait==='Leap'){
      // Collision supplies travel and the flight arc. Ease the baked height
      // out in mid-flight so takeoff and touchdown keep their matching poses.
      pose[root][0]=rig.rest[root][0];
      pose[root][2]=rig.rest[root][2];
      if(!grounded){
        const trim=aven ? .76*smooth(clamp(jumpTravel/.16))*smooth(clamp((1-jumpTravel)/.16)) : .76;
        pose[root][1]=mix(pose[root][1],rig.rest[root][1],trim);
      }
    }
    const weight=smooth(fade);
    const extrapolation=carried ? .048*-Math.expm1(-elapsed/.048)/carryDt : 0;
    for(let i=0;i<pose.length;i++){
      if(fade>=1) live[i].set(pose[i]);
      else {
        let source=from[i];
        if(carried){
          // Extrapolate on the same quaternion hemisphere, damping velocity
          // continuously as the incoming pose gains influence.
          source=momentumPose[i];
          interpolate(source,from[i],0,departure[i],0,3,-extrapolation,0);
          interpolate(source,from[i],3,departure[i],3,4,-extrapolation,3);
        }
        interpolate(live[i],source,0,pose[i],0,3,weight,0);
        interpolate(live[i],source,3,pose[i],3,4,weight,3);
      }
    }
    const flight=gait==='Leap' && !grounded ? jumpTravel : null;
    carriage.sample(active,phase,outgoing,weight);
    capture.update(active,phase,outgoing,weight,flight);
    const neckTrack=capture.body[1];
    const wave=Math.sin(phase*2*Math.PI), lag=Math.sin(phase*2*Math.PI-.9);
    const swell=Math.sin(flexCycle*2*Math.PI);
    const axial=species.form==='mineral'?1.28:species.form==='plume'?.73:1;
    const step=.36*sway*stepAmount;
    // Keep the current footfall clock around a curve. The chest and head
    // lead the change in heading, and the hips bank less than the shoulders.
    const bank=walk ? curve*mix(.16,.30,clamp((pace-walkSpeed)/2.4)) : 0;
    const rearRoll=axial*(-.048*step*lag+.06*lean-.054*skim*swell)+.44*bank;
    // The companion rigs inherit chest roll all the way to the carpus.
    // Keep their inside paw on its own side of the body during a carve.
    const frontRoll=axial*(.073*step*wave+(.12*lean+.072*skim*swell)*(aven?1:1-.56*surfPosture))+bank;
    // The neck yields as the front legs load, then follows their recovery.
    // Keep a small counterrotation at the skull to steady the eye line.
    const nod=.095*landingLag+surfPosture*(.12*rideLag-.08*ridePitch);
    // A stroke rolls the shoulders first. The pelvis follows out of
    // phase and the nape compensates so the nose clears the water.
    const reach=paddle*Math.sin(strokeAngle), recover=paddle*Math.cos(strokeAngle);
    const bow=.044*reach+.058*(chestLead-hipFollow);
    const neckPitch=.036*recover-.045*paddle;
    const articulate=(i,world)=>{
      const m=world[i];
      applySplay(i,world);
      if(spine.includes(i))tilt(m,2,0,.37*coil/spine.length);
      if(i===neck){tilt(m,2,0,.63*coil);tilt(m,1,2,nose);}
      if(i===head)tilt(m,1,2,-.37*nose);
      if(tail.includes(i))tilt(m,2,0,counter/Math.sqrt(tail.length));
      if(i===pelvis)tilt(m,2,0,-.46*bow);
      if(spine.includes(i)){
        tilt(m,2,0,bow/spine.length);
        tilt(m,0,1,.046*reach/spine.length);
      }
      if(i===neck){
        tilt(m,1,2,neckPitch+.54*neckTrack);
        tilt(m,0,1,-.035*reach);
        tilt(m,2,0,-.35*bow);
      }
      if(i===head)tilt(m,1,2,-.66*neckPitch);
      // Local +X points left. In a right turn the hips trail toward +X
      // while the shoulders and gaze lead toward -X. Each child inherits
      // its parent’s yaw, so distribute only the difference down the chain.
      if(i===pelvis)tilt(m,2,0,hipLag);
      if(spine.includes(i))tilt(m,2,0,(-shoulderTurn-hipLag)/spine.length);
      if(!aven && i===neck)tilt(m,2,0,-.80*(gazeTurn-shoulderTurn));
      if(aven && (i===neck || i===upperNeck || i===nape)){
        tilt(m,2,0,-(i===nape ? .19 : .305)*(gazeTurn-shoulderTurn));
        tilt(m,1,2,surfPosture*(i===neck ? .15 : i===upperNeck ? .085 : .035));
      }
      if(aven && i===head)tilt(m,1,2,-.10*surfPosture);
      if(aven && i===jaw)tilt(m,1,2,.54*voice.jaw);
      if(i===head)tilt(m,2,0,-.20*(gazeTurn-shoulderTurn));
      if(i===pelvis){tilt(m,0,1,rearRoll);tilt(m,1,2,.025*skim*swell);}
      if(spine.includes(i)) {
        tilt(m,2,0,.052*step*wave*axial/spine.length);
        tilt(m,1,2,(.030*step*lag-.041*load)*axial/spine.length);
      }
      if(i===chest)tilt(m,0,1,frontRoll);
      if(i===head)tilt(m,1,2,-.64*nod);
      if(i===neck){
        tilt(m,1,2,nod);
        tilt(m,0,1,-.44*frontRoll);
        tilt(m,1,2,.047*step*lag+.063*load+voice.nod);
        if(!aven)tilt(m,2,0,-.12*lean);
      }
      if(load>.001 && braceJoints.has(i)){
        const leg=braceJoints.get(i);
        const offset=[.036,-.024,-.029,.040][leg];
        tilt(m,1,2,load*(offset+.014*Math.sin(flexCycle*2*Math.PI+leg*1.7)));
      }
      if(scapula.includes(i)){
        const side=i===scapula[0]?1:-1;
        tilt(m,1,2,side*(.026*step*wave+.064*skim*swell));
      }
      carryPlume(i,world);
      if(expressions)expressions.pose(i,m);
      if(aven && i===head){
        // Preserve the head's small authored looks, but let the neck counter
        // some of the stride's pitch and eye-line roll against the horizon.
        rawHeadPitch=Math.atan2(m[5],m[6]);
        if(headHorizon===null)headHorizon=rawHeadPitch;
        const pitch=Math.atan2(Math.sin(rawHeadPitch-headHorizon),Math.cos(rawHeadPitch-headHorizon));
        tilt(m,1,2,clamp(.58*pitch,-.20,.20)*gazeBlend);
        const bank=Math.atan2(m[1],Math.hypot(m[0],m[2]));
        tilt(m,0,1,clamp(-.35*bank*Math.sign(m[0]||1),-.08,.08)*gazeBlend);
      }
      if(tail.includes(i))tilt(m,2,0,(-.065*turn+voice.voice.swing*voice.wagWeight*Math.sin(voice.wagPhase))/Math.sqrt(tail.length));
    };
    rig.apply(live,articulate,0,resolveBody);
    const onStride=aven && grounded && travelGait(active) && !outgoing;
    const onPads=isSliding || onStride;
    probeFeet(onPads);
    if(onPads){
      const gaitProfile=profile.clips[active];
      const supportHeight=Math.min(...padCentres.map(p=>p[1]));
      const corrections=surfFeet.map((foot,i)=>{
        let weight=smooth(fade), clearance=0;
        if(onStride){
          const cycle=(phase+gaitProfile.phase[i])%1, stance=cycle/gaitProfile.duty[i];
          const gap=padCentres[i][1]+bodyLift;
          // The hind toe on the B mesh skims the ground well before
          // touchdown. Keep the hock folded through the end of the reach.
          if(active==='Walk' && i%2===0){
            const swing=clamp((cycle-.78)/.22);
            clearance=.049*Math.sin(Math.PI*swing)**2*weight;
          }else if(active==='Bound'){
            // At full extension, keep the toes clear until the leading
            // edge of the pad rolls down into the next contact.
            const swing=clamp((cycle-.79)/.21);
            clearance=(i%2===0 ? .021 : .033)*Math.sin(Math.PI*swing)**2*weight;
          }
          weight*=smooth(clamp(stance/.15))*(1-smooth(clamp((stance-.68)/.25)))
            *(1-smooth(clamp((gap-.024)/.035)));
        }
        const [x,,z]=padCentres[i], pivot=bones[foot.joints[0]];
        const rear=i%2===0, side=i<2?1:-1;
        // Keep the pads near their support plane. Small, offset fore/aft
        // corrections are taken up by each knee and hock independently.
        const wobble=2*Math.PI*flexCycle+i*1.81;
        const sway=surfPosture*weight;
        const lateral=sway*(side*(rear ? .014 : aven ? .009 : .046)+.014*Math.sin(wobble)-.018*lean);
        const reach=sway*((rear ? -.064 : .009)+.021*Math.sin(wobble-.72)+side*.038*lean);
        const give=isSliding ? sway/Math.max(1,bodyScale)*(.009+.009*Math.sin(wobble+.48+side*lean)) : 0;
        const rise=clamp(supportHeight-padCentres[i][1],-.055,0)*weight;
        const roll=foot.roll*weight,pitch=foot.pitch*weight;
        const cr=Math.cos(roll),sr=Math.sin(roll),cp=Math.cos(pitch),sp=Math.sin(pitch);
        const rotate=(dx,dy,dz)=>{
          const raised=dx*sr+dy*cr;
          return [dx*cr-dy*sr,raised*cp-dz*sp,raised*sp+dz*cp];
        };
        const dx=pivot[12]-x,dy=pivot[13]-foot.y,dz=pivot[14]-z;
        const [rx,ry,rz]=rotate(dx,dy,dz);
        return {rotate,roll,pitch,weight,give,offset:[rx-dx+lateral,ry-dy+rise+give+clearance,rz-dz+reach]};
      });
      // Move the ankle through the hinge solve first to keep the shin attached.
      placePaws(bones,corrections.map(c=>c.offset));
      surfFeet.forEach((foot,i)=>{
        const {rotate,roll,pitch}=corrections[i],pivot=bones[foot.joints[0]];
        const x=pivot[12],y=pivot[13],z=pivot[14];
        for(const joint of foot.joints){
          const m=bones[joint], [dx,dy,dz]=rotate(m[12]-x,m[13]-y,m[14]-z);
          tilt(m,0,1,roll); tilt(m,1,2,pitch);
          m[12]=x+dx; m[13]=y+dy; m[14]=z+dz;
        }
      });
      rig.updateSkin();
      probeFeet();
      const residual=padCentres.map((p,i)=>[0,clamp(supportHeight+corrections[i].give-p[1],-.045,.025)*corrections[i].weight,0]);
      if(residual.some(o=>Math.abs(o[1])>.002)){
        placePaws(bones,residual);
        rig.updateSkin();
        probeFeet();
      }
    }
    if((launchSupport && active==='Gallop_Leap') || (carried && contacts.length)){
      const offsets=padCentres.map((pad,i)=>{
        const anchor=contacts[i];
        if(launchSupport && active==='Gallop_Leap'){
          const foot=launchSupport[i], t=clamp(elapsed/foot.span);
          const grip=1-smooth(clamp((elapsed-foot.release)/(i%2 ? .045 : .05)));
          const u=clamp((t-foot.toeOff)/(1-foot.toeOff));
          const z=foot.start[1]+foot.dz*smooth(u)+foot.tangent*u*(1-u)**2;
          const y=mix(foot.start[0],.003,smooth(t))+foot.height*smooth(clamp(t/.23))*smooth(clamp((1-t)/.20));
          return [0,grip*(y-bodyLift-pad[1]),grip*(z-distanceSinceSwitch-pad[2])];
        }
        const grip=anchor ? (1-weight)*(1-smooth(clamp((pad[1]+bodyLift-anchor.y)/.055))) : 0;
        return [0,anchor ? grip*(anchor.y-bodyLift-pad[1]) : 0,
          anchor ? grip*(anchor.z-distanceSinceSwitch-pad[2]) : 0];
      });
      const targets=offsets.map((o,i)=>o.map((v,j)=>v+padCentres[i][j]));
      const resolveContacts=world=>{
        resolveBody(world);
        const yieldAt=(i,j)=>clamp(-Math.min(offsets[i][1],offsets[j][1]),0,.075);
        absorb(world,yieldAt(1,3),yieldAt(0,2),0);
        placePaws(world,offsets);
      };
      // Skin weights span the knee and ankle. Recheck the rendered sole
      // after the first solve before applying the residual correction.
      if(offsets.some(o=>Math.max(Math.abs(o[1]),Math.abs(o[2]))>.0005)){
        rig.apply(live,articulate,0,resolveContacts);
        probeFeet();
        let residual=0;
        offsets.forEach((o,i)=>{
          for(let j=1;j<3;j++){
            const error=targets[i][j]-padCentres[i][j];
            residual=Math.max(residual,Math.abs(error));
            o[j]+=error;
          }
        });
        if(residual>.001){
          rig.apply(live,articulate,0,resolveContacts);
          probeFeet();
        }
      }
    }
    if(capture.update(active,phase,outgoing,weight,flight,padCentres)){
      placePaws(bones,capture.offsets);
      rig.updateSkin();
      probeFeet();
    }
    const movingTargets=stepThroughTurn && movingTurnDt && stepThroughTurn(movingTurnDt,movingTurnFrame,padCentres,bodyLift);
    movingTurnDt=0;
    const turnTargets=pivotTargets || movingTargets;
    if(turnTargets){
      const targets=turnTargets.map((p,i)=>{
        const pad=padCentres[i];
        if(!p)return Array.from(pad);
        const w=p.weight;
        const angle=clamp(p.twist,-.9,.9)*w;
        const joints=turnFeet[i];
        const c=Math.cos(angle),s=Math.sin(angle);
        for(const j of joints){
          const m=bones[j],dx=m[12]-pad[0],dz=m[14]-pad[2];
          tilt(m,2,0,angle);
          m[12]=pad[0]+c*dx+s*dz;m[14]=pad[2]+c*dz-s*dx;
        }
        const gap=Math.hypot(pad[0]-p.x,pad[2]-p.z);
        const clear=pivotTargets ? .084*4*w*(1-w)*smooth(clamp(gap/.24)) : 0;
        return [mix(pad[0],p.x,w),mix(pad[1],p.lift-bodyLift,w)+clear,mix(pad[2],p.z,w)];
      });
      for(let pass=0;pass<2;pass++){
        const offsets=targets.map((p,i)=>p.map((v,j)=>v-padCentres[i][j]));
        placePaws(bones,offsets);
        rig.updateSkin();
        probeFeet();
      }
    }
    poseDirty=false;
    meshDirty=true;
  }

  function limbMismatch(clip, time) {
    rig.sample(pose,clip,time*clip.duration);
    let cost=0;
    for(const i of matchJoints) {
      const a=live[i], b=pose[i];
      const dot=a[3]*b[3]+a[4]*b[4]+a[5]*b[5]+a[6]*b[6];
      const separation=clamp(1-dot*dot);
      cost += 1.1*separation + 1.8*separation*separation;
    }
    return cost;
  }

  const movingBlendSeconds=.18;
  const locomotionBlend=(from,to)=>aven && ((from==='Walk' && to==='Trot') || (from==='Trot' && to==='Walk')) ? .24 : movingBlendSeconds;
  const forecastFrames=8, phaseCandidates=16;
  const newPose=()=>rig.rest.map(v=>v.slice());
  const forecastFrom=aven && Array.from({length:forecastFrames},newPose);
  const forecastTo=aven && newPose(), forecastPose=aven && newPose();

  // Score the actual skinned soles through the blend. Stance timing labels
  // alone can't distinguish a planted paw from a folded paw skimming the ground.
  function matchMeasured(sourceName, sourcePhase, targetName, speed, acceleration, reference, velocity, duration){
    const source=rig.clips[sourceName], target=rig.clips[targetName];
    const sourceStride=profile.clips[sourceName].stride, targetStride=profile.clips[targetName].stride;
    const interval=duration/forecastFrames, topSpeed=(runSpeed??4.2)/bodyScale;
    const speedAt=time=>clamp(speed+acceleration*time,0,topSpeed);
    const distances=new Float64Array(forecastFrames);
    let travel=0;
    for(let frame=0;frame<forecastFrames;frame++){
      travel+=(speedAt(frame*interval)+speedAt((frame+1)*interval))*interval/2;
      distances[frame]=travel;
      rig.sample(forecastFrom[frame],source,rollPhase(sourcePhase,travel,sourceStride)*source.duration);
    }
    let best=sourcePhase, least=Infinity;
    for(let i=0;i<phaseCandidates;i++){
      const start=i/phaseCandidates;
      const previousY=reference.map(p=>p[0]), previousZ=reference.map(p=>p[1]);
      const priorVelocity=velocity.slice(), backwards=[0,0,0,0];
      let cost=0, lift=bodyLift;
      for(let frame=0;frame<forecastFrames;frame++){
        const travel=distances[frame], fromPose=forecastFrom[frame];
        rig.sample(forecastTo,target,rollPhase(start,travel,targetStride)*target.duration);
        const weight=smooth((frame+1)/forecastFrames);
        for(let joint=0;joint<forecastPose.length;joint++){
          interpolate(forecastPose[joint],fromPose[joint],0,forecastTo[joint],0,3,weight,0);
          interpolate(forecastPose[joint],fromPose[joint],3,forecastTo[joint],3,4,weight,3);
        }
        rig.apply(forecastPose,applySplay,0,resolveLegs);
        probeFeet();
        const lowest=Math.min(...padCentres.map(p=>p[1]));
        lift=mix(lift,clamp(-lowest,-.12,.14),-Math.expm1(-19*interval));
        lift=Math.max(lift,-lowest-.004);
        for(let paw=0;paw<4;paw++){
          const y=padCentres[paw][1]+lift, z=padCentres[paw][2]+travel;
          const velocity=(z-previousZ[paw])/interval;
          const support=clamp((.055-Math.min(y,previousY[paw]))/.040);
          const slip=Math.max(0,Math.abs(velocity)-.25);
          backwards[paw]+=support*Math.max(0,-velocity-.2)*interval;
          cost+=support*slip**2*.015 + Math.min(100,(velocity-priorVelocity[paw])**2)*.003;
          previousY[paw]=y;
          previousZ[paw]=z;
          priorVelocity[paw]=velocity;
        }
        // Backward movement of a supporting forepaw is particularly visible at the handoff.
        const backwardCost=26*Math.max(...backwards)+7*backwards.reduce((sum,v)=>sum+v,0);
        if(frame===forecastFrames-1){cost+=backwardCost;}
        else if(cost+backwardCost>=least){cost=Infinity;break;}
      }
      if(cost<least){least=cost;best=start;}
    }
    return {phase:best,cost:least,duration};
  }

  function advance(dt,distance,running,turning,jumpPhase,swimming,scrambling,stroke,grade=0,diagonal=0,settle=0,push=-1,ride=null,travelSpeed=Math.abs(distance)/dt,groundFrame=null){
    palette();
    distance/=bodyScale; // The contact solver and clip stride lengths use rig metres.
    const speed=Math.abs(distance)/dt;
    const acceleration=priorDt>0 ? clamp((speed-Math.abs(priorDistance)/priorDt)/dt,-6,6) : 0;
    if(aven){
      for(let i=0;i<4;i++){
        const depth=padCentres[i][2];
        pawVelocity[i]=priorDt>0 ? (depth-priorPawDepth[i]+priorDistance)/priorDt : 0;
        priorPawDepth[i]=depth;
      }
      priorDistance=distance;
      priorDt=dt;
    }
    voice.advance(dt);
    const previousPace=pace;
    if(aven){
      if(headHorizon===null)headHorizon=rawHeadPitch;
      headHorizon+=Math.atan2(Math.sin(rawHeadPitch-headHorizon),Math.cos(rawHeadPitch-headHorizon))*-Math.expm1(-1.5*dt);
      gazeBlend=mix(gazeBlend,clamp(speed/.8),-Math.expm1(-5*dt));
    }
    pace=mix(pace,walk?travelSpeed:speed,-Math.expm1(-12*dt));
    turn=mix(turn,turning,-Math.expm1(-10*dt));
    isSliding=!!ride?.active;
    submerged=!!ride?.water;
    grounded=jumpPhase<0 && !swimming;
    if(!grounded || isSliding)for(const offset of terrainOffsets)offset[1]=0;
    jumpTravel=clamp((jumpPhase-.24)/.70);
    paddle=mix(paddle,swimming ? .38+.62*clamp(pace/1.4) : 0,-Math.expm1(-7*dt));
    strokeAngle=stroke*2*Math.PI;
    const helm=isSliding ? ride.lean : swimming ? turning*2 : 0;
    chestLead=mix(chestLead,helm,-Math.expm1(-12*dt));
    hipFollow=mix(hipFollow,chestLead,-Math.expm1(-4*dt));
    const steering=isSliding ? (aven ? .32*ride.lean : 0) : swimming ? (aven ? .78*turning : 0) :
      grounded && !scrambling ? turning*(aven?1:.82) : 0;
    gazeTurn=mix(gazeTurn,1.13*steering,-Math.expm1(-20*dt));
    shoulderTurn=mix(shoulderTurn,.46*steering,-Math.expm1(-11*dt));
    hipLag=mix(hipLag,.54*steering,-Math.expm1(-8*dt));
    if(expressions)expressions.advance(dt,pace,-turn,swimming,isSliding,grounded,lean,strokeAngle);
    landingLag=mix(landingLag,settle,-Math.expm1(-13*dt));
    // Let the nose respond to the slope before the hindquarters. On water
    // load the outside legs as the rider banks into a carve.
    ridePitch=mix(ridePitch,isSliding ? clamp(grade*4,-1,1) : 0,-Math.expm1(-19*dt));
    rideLag=mix(rideLag,ridePitch,-Math.expm1(-7*dt));
    {
      const acceleration=(pace-previousPace)/dt;
      const braking=grounded && !isSliding ? clamp(-acceleration/5.5) : 0;
      const driving=grounded && !isSliding ? clamp(acceleration/7.6) : 0;
      const corner=grounded ? turn*clamp(pace/1.6) : 0;
      const response=-Math.expm1(-17*dt);
      slipLoad=mix(slipLoad,isSliding?(ride.rise??1)*mix(.69,1,ride.dig):0,-Math.expm1(-11*dt));
      const scale=aven ? .86 : 1;
      const wave=2*Math.PI*flexCycle;
      const foreRide=(aven ? .070 : .091)+(aven ? .011 : .019)*Math.sin(wave)+.019*Math.abs(lean)+.024*ridePitch;
      const rearRide=(aven ? .055 : .061)+.014*Math.sin(wave-.8)+.024*Math.abs(lean)-.022*rideLag;
      const cast=groundFrame?.bend, weight=(cast?.pose||0)*(grounded?(isSliding?.62:1):.35);
      const [yaw,dip,brace,swing]=accents[cast?.power]||accents[0];
      const thrust=smooth(clamp((cast?.fall||0)*((cast?.power===3||cast?.power===4)?48:5)));
      const loadCast=weight*(1-1.68*thrust);
      const spring=jump.tension*(jump.crouching?0:1);
      coil=mix(coil,yaw*loadCast,response);
      nose=mix(nose,dip*loadCast,response);
      counter=mix(counter,-Math.sign(yaw)*swing*loadCast,-Math.expm1(-7*dt));
      foreLoad=mix(foreLoad,scale*(.026*spring+brace*weight*(.6+.4*thrust)+.057*settle+.028*braking+.020*Math.abs(corner)+foreRide*slipLoad),response);
      rearLoad=mix(rearLoad,scale*(.052*spring+brace*weight*(1-.7*thrust)+.036*settle+.030*driving+.012*braking+rearRide*slipLoad),response);
      sideLoad=mix(sideLoad,-.055*corner+(.075*slipLoad*lean),response);
    }
    lean=mix(lean,isSliding?ride.lean:0,-Math.expm1(-7*dt));
    skim=mix(skim,submerged?clamp(ride.speed/2.4):0,-Math.expm1(-7*dt));
    load=mix(load,isSliding?(ride.rise??1)*mix(.61,1.0,ride.dig):0,-Math.expm1(-9*dt));
    surfPosture=mix(surfPosture,isSliding ? (ride.rise??1) : 0,-Math.expm1(-8*dt));
    flexCycle=(flexCycle+dt*(.7+.65*skim))%1;
    stepAmount=mix(stepAmount,grounded&&!isSliding?clamp(speed/1.6):0,-Math.expm1(-8*dt));
    const ramp=walk?.ramp;
    // On deceleration the remaining speed still belongs to the running gait,
    // even if Shift has been released or the movement input is now zero.
    const walkingOnly=walk ? distance<0 : !running;
    // Crossing a lip at speed already carries the walk stride of Scramble.
    // Lead the filtered pace by one step to avoid replaying that walk.
    const exitPace=gait==='Scramble' ? mix(pace,travelSpeed,.25) : pace;
    const gaitOnLand=ramp?.clip==='Walk_Start'?'Walk':ramp?.clip==='Walk_Stop'?'Idle':
      pace<.11 && (!walk || speed<.16)?'Idle':walkingOnly?'Walk':exitPace>gaitSpeed.bound?'Bound':
      exitPace>gaitSpeed.canter?'Canter':exitPace>gaitSpeed.trot?'Trot':'Walk';
    if(swimming || isSliding)jump?.reset();
    const jumpPose=jump?.sample(grounded,(jumpPhase-.24)/.70);
    let next=isSliding?'Slide':swimming?'Swim':jumpPose||push>=0||jumpPhase>=0?'Leap':scrambling?'Scramble':gaitOnLand;
    if(travelGait(gait) && travelGait(next) && !ramp?.clip){
      if(outgoing && fade<1)next=gait;
      else if(aven){
        const current=groundGaits.indexOf(gait), wanted=groundGaits.indexOf(next);
        // A fast input or a long frame can cross two speed thresholds.
        // Enter the adjacent gait so a paw cannot skip its next support beat.
        next=groundGaits[current+clamp(wanted-current,-1,1)];
      }
    }
    pivotTargets=pivot(dt,groundFrame,padCentres,grounded && !isSliding && !scrambling && !jumpPose && push<0);
    movingTurnFrame=groundFrame && !pivotTargets && grounded && !isSliding && !scrambling &&
      push<0 && travelSpeed>.45 && travelGait(next) ? groundFrame : null;
    movingTurnDt=dt;
    const previousClip=active, previousPhase=phase, changedGait=next!==gait;
    const runningCatch=bracken && previousClip==='Running_Leap' && travelGait(next);
    const base=next==='Slide'?'Leap':next==='Scramble'?'Walk':next;
    const moveProfile=profile.clips[base];
    let joined=false;
    if(changedGait){
      selectedBlend=0;
      if(runningCatch || (walk && travelGait(previousClip) && travelGait(next) && !ramp?.clip)){
        const poseCost=matchJoints.length ? candidate=>limbMismatch(rig.clips[next],candidate) : undefined;
        const source=profile.clips[runningCatch ? 'Leap' : previousClip];
        const phaseInSource=runningCatch ? mix(profile.crouch,1,phase) : phase;
        if(aven && distance>0 && fade===1){
          const feet=padCentres.map(p=>[p[1]+bodyLift,p[2]]);
          const alreadyRunning=previousClip==='Walk' && next==='Trot' && travelSpeed>gaitSpeed.bound;
          const duration=bodyScale*(alreadyRunning ? .15 : locomotionBlend(previousClip,next));
          let best=matchMeasured(previousClip,phaseInSource,next,speed,acceleration,feet,pawVelocity,duration);
          if(duration>.18){
            for(const option of [.16*bodyScale,.20*bodyScale]){
              const alternate=matchMeasured(previousClip,phaseInSource,next,speed,acceleration,feet,pawVelocity,option);
              if(alternate.cost<best.cost)best=alternate;
            }
          }
          phase=best.phase;
          selectedBlend=best.duration;
        } else phase=matchFootfalls(source,phaseInSource,moveProfile,poseCost);
      } else if(!(travelGait(next) || next==='Scramble') || !(travelGait(gait) || gait==='Scramble'))phase=0;
      gait=next;
    }
    const direction=walk && travelGait(gait) ? turn*clamp(pace/1.45) : 0;
    curve=mix(curve,direction,-Math.expm1(-13*dt));
    const walkRamp=next===gaitOnLand && ramp?.clip;
    active=jumpPose?.clip || walkRamp || base;
    if(jumpPose)phase=jumpPose.time/rig.clips[active].duration;
    else if(walkRamp)phase=ramp.phase;
    else if(previousPhase>.95 && ((previousClip==='Walk_Start' && base==='Walk') || (previousClip==='Walk_Stop' && base==='Idle'))){
      phase=0;
      joined=true;
    }
    else if(gait==='Slide') phase=profile.crouch;
    else if(gait==='Swim')phase=stroke;
    else if(gait==='Leap')phase=push>=0?mix(profile.crouch,profile.takeoff,smooth(push)):
      mix(profile.takeoff,profile.touchdown,clamp((jumpPhase-.24)/.70));
    else if(gait==='Idle')phase=(phase+dt/moveProfile.duration)%1;
    else {
      phase=rollPhase(phase,distance,moveProfile.stride);
    }
    if(active!=='Gallop_Leap')launchSupport=null;
    if(active!==previousClip || changedGait){
      carriage.save();
      from.forEach((value,i)=>value.set(live[i]));
      carried=aven && poseDt>0 && (next==='Leap' || previousClip==='Gallop_Leap' ||
        previousClip==='Jump_Launch' || previousClip==='Jump_Launch_Far') && !joined;
      elapsed=distanceSinceSwitch=0;
      carryDt=poseDt;
      if(carried)departure.forEach((v,i)=>v.set(previous[i]));
      contacts=carried ? padCentres.map((p,i)=>p[1]+bodyLift<.028 && Math.abs(pawVelocity[i])<1.4 ?
        {y:p[1]+bodyLift,z:p[2]} : null) : [];
      const runningLeap=bracken && active==='Running_Leap';
      outgoing=walk && !joined && fade>=1 && travelGait(previousClip) &&
        (travelGait(active) || active==='Idle' || active==='Walk_Stop' || runningLeap) ? {clip:previousClip,phase:previousPhase} : null;
      fade=joined?1:0;
    }
    if(outgoing)outgoing.phase=rollPhase(outgoing.phase,distance,profile.clips[outgoing.clip].stride);
    const groundBlend=walk && gait!=='Idle' ? (outgoing && selectedBlend ? selectedBlend : movingBlendSeconds) : .24;
    const leapBlend=outgoing && bracken ? .15 : authored ? .08 : .13;
    const blendSeconds=gait==='Slide'?(ride.rise<1?surfRiseSeconds:.29):gait==='Swim'?.47:gait==='Leap'?leapBlend:groundBlend;
    elapsed+=dt;
    distanceSinceSwitch+=distance;
    if(launchSupport && elapsed>=launchSupport[0].release+.05)launchSupport=null;
    fade=clamp(fade+dt/(carried && active==='Gallop_Leap' ? .14 : blendSeconds));
    if(fade===1)carried=false;
    if(aven)previous.forEach((value,i)=>value.set(live[i]));
    poseDt=dt;
    if(fade===1)outgoing=null;
    poseDirty=true;
    palette();
    // Keep the supporting paws near the ground without muffling the lift of
    // the other pair. On water they yield against the surface as their load shifts.
    const bearings=padCentres.filter((_,i)=>
      pivotTargets || walkRamp || outgoing || jumpPose || (phase+moveProfile.phase[i])%1<moveProfile.duty[i] || gait==='Slide');
    const sole=bearings.length?Math.min(...bearings.map(p=>p[1])):0;
    const skimmingSink=.045+.020*Math.sin(flexCycle*4*Math.PI);
    const support=isSliding ? (ride.rise??1)*(-skim*skimmingSink-sole) :
      grounded?clamp(-sole,-.12,.14):0;
    bodyLift=mix(bodyLift,support,-Math.expm1(-(grounded||isSliding?19:10)*dt));
    if(grounded && !isSliding && (aven || travelGait(gait) || gait==='Leap')){
      // A downward landing can outrun the suspension filter. Allow 4 mm of
      // soft pad compression, then support the lowest sampled sole immediately.
      bodyLift=Math.max(bodyLift,-Math.min(...padCentres.map(p=>p[1]))-.004);
    }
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
    const offset=(bodyLift-floor)*bodyScale;
    rig.draw([origin[0]+basis[3]*offset,origin[1]+basis[4]*offset,origin[2]+basis[5]*offset],basis,bodyScale,wet,target);
  }
  function sampleGroundShadow(x,y,z,basis){
    palette();
    let left=Infinity,right=-Infinity,aft=Infinity,front=-Infinity;
    for(let i=0;i<4;i++){
      const pad=padCentres[i],px=pad[0]*bodyScale,pz=pad[2]*bodyScale;
      const vertical=(pad[1]+bodyLift)*bodyScale,r=radius[i]*bodyScale,j=4*i;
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
    worldPads.length=(front-aft)/2+.20*shoulderHeight*bodyScale;
    worldPads.width=(right-left)/2+.23*shoulderHeight*bodyScale;
    return worldPads;
  }
  function waterContacts(origin,basis,height,slopeX,slopeZ,bounds){
    contactSurfaces();
    sampleWaterline(wetEdges,contactScale*bodyScale,origin,basis,height,slopeX,slopeZ,bounds);
  }
  return {shader,species,seed,bodyScale,eyeHeight:eyeHeight*bodyScale,shoulderHeight:shoulderHeight*bodyScale,silhouette,sampleGroundShadow,fitTerrain,draft:draft*bodyScale,
    swimPitch:.032,waterline,contactScale:contactScale*bodyScale,emote:action=>voice.trigger(action),advance,draw,contactSurfaces,waterContacts,
    jump, walk, walkSpeed, runSpeed, get stridePhase(){return phase;},
    toggleTail:aven?expressions.toggle:undefined,
    beginJump,
    dispose:rig.dispose,get gait(){return gait;},get clip(){return active;}};
}
