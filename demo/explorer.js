import { pivotSteps } from './aven-pivot.js';
import { jumpDrive } from './aven-motion.js';
import { walkSpeed,runSpeed } from './fox-motion.js';
import { groundTravel } from './tarnid-locomotion.js';
import {castPose,turnLimb} from './explorer-cast.js';
import { motionClips, inertialChannels } from './explorer-motion.js';
import { loadGolem } from './sojourn.js';
import { sampleWaterline,waterlineEdges } from './swim-wake.js';

const {sin,cos,PI,hypot}=Math, tau=2*PI;
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(v,b));
const mix=(a,b,t)=>a+(b-a)*t;
const smooth=v=>clamp(v)**2*(3-2*clamp(v));
const unit=v=>{const k=1/(hypot(...v)||1);return v.map(x=>x*k);};
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const at=(m,x=0,y=0,z=0)=>[0,1,2].map(i=>m[12+i]+x*m[i]+y*m[i+4]+z*m[i+8]);
function frame(m,p,y,x,flex=1){
  const z=unit(cross(x,y)),right=cross(y,z);
  for(let i=0;i<3;i++){
    m[i]=right[i]*flex;m[i+4]=y[i];m[i+8]=z[i];m[i+12]=p[i];
  }
  m[15]=1;
}
function torso(m,p,yaw,pitch,bank=0){
  frame(m,p,unit([-sin(yaw)*sin(pitch)-bank,cos(pitch),cos(yaw)*sin(pitch)]),[cos(yaw),0,sin(yaw)]);
}
function segment(m,a,b,yaw,flex){
  frame(m,a,unit(b.map((v,i)=>v-a[i])),[cos(yaw),0,sin(yaw)],flex);
}

// Match the authored bind distances in stage-sojourn.py. Keep the extra
// bend margin at full reach so the knee never locks on a downhill plant.
const legLength=.411, span=2*legLength, hipDrop=.86-span;
const reachFloor=(span-.16)**2;
// Round off the knee's approach to extension. A hard minimum turns
// small ankle errors into a sharp reversal of knee velocity.
function softLimit(value,limit,range){
  const overlap=Math.max(0,range-Math.abs(value-limit));
  return Math.min(value,limit)-overlap*overlap/(4*range);
}
// Intersect the two spheres of reach in the knee's bending plane.
// Shortening the hip-to-boot distance bends the knee without scaling the bones.
function leg(m,j,hip,target,yaw,kneeYaw){
  const diff=target.map((v,i)=>v-hip[i]),axis=unit(diff),reach=softLimit(Math.max(.09,hypot(...diff)),span-.004,.005);
  const pole=unit(cross(axis,[cos(kneeYaw),0,sin(kneeYaw)]));
  const bend=Math.sqrt(legLength**2-.25*reach**2);
  const knee=hip.map((h,i)=>h+axis[i]*reach*.5+pole[i]*bend);
  const ankle=hip.map((h,i)=>h+axis[i]*reach);
  segment(m[j],hip,knee,yaw,1+.21*bend);
  segment(m[j+1],knee,ankle,yaw,1+.10*bend);
  return ankle;
}

// Local elbow and wrist directions through entry, catch, pull, exit and
// low recovery. Smooth cyclic tangents avoid a pause at the stroke seam.
const strokeGuides=[
  [.10,-.14,.99, -.14,-.15,.99],
  [.38,-.29,.82, -.22,-.83,.43],
  [.62,-.46,.13, -.31,-.83,-.42],
  [.42,-.40,-.84, -.22,-.50,-.84],
  [.24,-.13,-.96, -.04,-.14,-.98],
  [.61,.21,-.75, .36,-.48,-.37],
  [.95,.35,-.22, -.08,-.48,.86],
  [.54,.14,.83, -.31,-.15,.94]
];
function strokeGuide(phase){
  const u=phase*8,i=Math.floor(u),t=u-i;
  const a=strokeGuides[(i+7)%8],b=strokeGuides[i%8],c=strokeGuides[(i+1)%8],d=strokeGuides[(i+2)%8];
  return b.map((v,k)=>v+.5*t*(c[k]-a[k]+t*(2*a[k]-5*v+4*c[k]-d[k]+t*(3*(v-c[k])+d[k]-a[k]))));
}

// The neck and clavicles share the jacket bind space, so rotate each
// about its own socket while retaining the parent chest translation.
function socket(m,parent,x,y,yaw,pitch,roll){
  const anchor=at(parent,x,y);
  torso(m,anchor,yaw,pitch,roll);
  for(let i=0;i<3;i++)m[12+i]-=x*m[i]+y*m[i+4];
}

export function explorerMotion(){
  const matrices=new Float32Array(20*16);
  const m=Array.from({length:20},(_,i)=>matrices.subarray(i*16,i*16+16));
  const feet=[{},{}],clips=motionClips(),follow=inertialChannels();
  const {pose,leap}=clips;
  const pivotBoots=pivotSteps([[.118,0,.036],[-.118,0,-.036]],1);
  const ankles=[m[5].subarray(12,15),m[11].subarray(12,15)];
  let paddle=0,look=0,time=0,cycle=0,moving=0,run=0,turn=0,bank=0,load=0,surf=0,swim=0,air=0,speed=0,accel=0;
  let ribTurn=0,paceBlend=0,terrainDrop=0,extensionDrop=0;
  let gait='Idle',lastYaw=null,lead=1;
  function advance(dt,distance,running,steering,jump,swimming,scramble,stroke,grade=0,diagonal=0,
                   impact=0,push=-1,ride=null,pace=Math.abs(distance)/dt,world=null){
    const ease=(a,b,rate)=>mix(a,b,-Math.expm1(-rate*dt));
    const sliding=!!ride?.active, flying=jump>=0;
    if(flying || swimming || ride?.water)terrainDrop=0;
    const yaw=world?.yaw??0,dyaw=lastYaw===null?0:Math.atan2(sin(yaw-lastYaw),cos(yaw-lastYaw));
    lastYaw=yaw;
    const travel=world ? Math.sign(distance||1)*Math.max(Math.abs(distance),.20*Math.abs(dyaw)) : distance;
    const steps=pivotBoots(dt,world,ankles,!flying && !swimming && !sliding && !scramble && push<0);
    const pivotWeight=steps?.[0].weight??0;
    // Carry the forward knee into flight, including during leg recovery.
    const launch=flying && gait!=='Leap';
    if(launch)lead=m[4][14]>=m[10][14]?1:-1;
    const landing=!flying && gait==='Leap';
    if(landing && pace>.3)cycle=lead>0?0:.5;
    time+=dt;
    const previous=speed;
    speed=ease(speed,pace,14);
    accel=ease(accel,clamp((speed-previous)/dt,-6,6),9);
    turn=ease(turn,steering,16);
    bank=ease(bank,sliding?ride.lean:turn*clamp(speed/3),8);
    const rising=sliding && ride.water && ride.rise<1;
    surf=ease(surf,rising?ride.rise:Number(sliding),12);
    swim=ease(swim,rising?1-ride.rise:Number(swimming),rising?17:7);
    air=ease(air,Number(flying),flying?16:20);
    if(swimming || swim>.01)paddle=(paddle+dt*(.34+.31*clamp(speed/1.45)))%1;
    const beat=paddle*tau, roll=sin(beat-2.72), breath=smooth((cos(beat-4.36)+.32)/1.32);
    look=ease(look,steering,23);
    const gaitSpeed=speed*(4.45/runSpeed);
    const blend=smooth((gaitSpeed-1.68)/1.21)+smooth((gaitSpeed-2.89)/1.56);
    paceBlend=ease(paceBlend,blend,16);
    run=paceBlend*.5;
    const drive=smooth(Math.abs(travel)/(dt*.85));
    const stopping=drive<moving && !sliding && !swimming;
    if(!flying)moving=ease(moving,sliding||swimming?0:drive,stopping?10:16);
    const gather=push<0?.32*(world?.charge??0):sin(PI*push);
    load=ease(load,Math.max(gather,impact),26);
    // Interpolate the distance on the ground directly. Blending duty
    // and stride independently overextends both legs at jogging speed.
    // The jog capture has a shorter reach at contact than either
    // neighbour. Interpolate strike and stance together.
    const jog=1-Math.abs(1-paceBlend);
    const stride=mix(1.48,2.62,run),stance=mix(.686,.865,run)-.112*jog;
    const duty=stance/stride,strike=mix(.251,.295,run)-.061*jog;
    if(!landing && !flying && !sliding && !swimming)cycle=(cycle+travel/stride+1)%1;

    const flight=clamp((jump-.24)/.7);
    const land=smooth((flight-.58)/.42);
    gait=swimming?'Swim':sliding?'Slide':flying?'Leap':push>=0?'Crouch':moving<.07?'Idle':paceBlend>1.5?'Sprint':paceBlend>.5?'Run':'Walk';
    const ground=moving*(1-air);
    const airborne=air*(flying?1:0);
    const jumpWeight=airborne*(1-.55*land);
    clips.update(cycle,paceBlend,flight,lead,jumpWeight);
    const body=ground*(1-.68*pivotWeight)+jumpWeight;
    const compression=mix(.044,.085,run)-pose[0]*(1.25-.46*run)+.012*jog;
    // Share the landing load across both legs before the leading boot
    // plants. The window straddles the cyclic clip boundary.
    const contact=Math.min(cycle,Math.abs(cycle-.5),1-cycle);
    const transfer=1-smooth(contact/.14);
    const stanceY=.954-compression*(span/.86)-(.011+.007*jog-.01*run)*transfer;
    // Rest just below full reach (.091 boot plus the leg span). Keep the
    // deeper action poses as the character leaves the standing stance.
    const rest=(1-ground)*(1-surf)*(1-air)*(1-swim)*(1-load);
    // Shift load between the two planted legs. Upper body and arms
    // follow the breath on a delay, without disturbing either boot.
    const quiet=rest*(1-(world?.bend?.pose||0));
    const stanceShift=quiet*Math.tanh(1.5*sin(.81*time+.31*sin(.49*time)));
    const inhale=quiet*sin(1.72*time+.22*sin(.77*time));
    const hipY=-hipDrop+.051*rest+mix(.893,stanceY,ground)-.26*surf-(.19-.079*ground*run)*load
      +.022*surf*sin(time*5)+.0011*inhale-.002*quiet;
    const water=world?.bend;
    const draw=(water?.pose||0)*(1-.73*swim)*(1-.55*air);
    const cast=draw>0?castPose(water,yaw):null;
    const base=draw*(1-moving)*(1-surf)*(1-air)*(1-swim)*(1-load);
    const torsoWeight=draw*(1-.66*surf)*(1-.37*moving);
    const hip=[.025*stanceShift+1.6*ground*pose[1]-.066*bank,mix(hipY,.905+.012*sin(2*beat-.78),swim),-.065*(load+surf)];
    if(cast){
      hip[0]+=cast.x*base;hip[1]-=cast.drop*base;hip[2]+=cast.z*base;
    }
    // Transfer weight onto the supporting side before the free leg opens.
    if(steps){
      hip[0]=mix(hip[0],.37*(steps[1].lift-steps[0].lift),pivotWeight);
      hip[1]=mix(hip[1],.882+.09*(steps[0].lift+steps[1].lift)-.18*load,pivotWeight);
    }
    const pitch=.045-.028*rest-.017*inhale+body*(pose[5]+.14-.07*run)+.26*load+.27*surf+.012*accel+.12*grade;
    for(let k=0;k<2;k++){
      const sign=k?-1:1,foot=feet[k],phase=(cycle+.5*k)%1;
      const swing=clamp((phase-duty)/(1-duty)),track=8+12*k;
      const lift=smooth(swing/.3)*(1-smooth((swing-.65)/.35));
      const support=phase<duty && moving>.04 && !sliding && !flying && !swimming && (push<0 || moving>.35);
      // Match ground speed on both sides of the stance boundary.
      const recovery=stance*smooth(swing)-(stride-stance)*swing*(1-swing)*(1-2*swing);
      let z=(strike+(phase<duty ? -stride*phase : recovery-stance))*moving;
      // Preserve the measured forward reach through swing. At both
      // ends the contact trajectory wins to match ground velocity.
      z=mix(z,pose[track+2]*moving,lift*.82);
      // Roll around the front of the sole through terminal stance.
      // After toe-off the shin folds, then the boot reaches for contact.
      const rollOff=smooth((phase/duty-.6)/.4);
      const release=1-smooth((swing-.12)/.74);
      const toePitch=moving*(.37+.39*run)*rollOff*release;
      const sole=Math.max(0,stanceY+pose[track+1]-.091);
      let x=sign*mix(.106,clamp(sign*pose[track],.067,.14),.72*moving);
      let y=.091+moving*lift*(.021+.86*sole);
      // Reach the measured apex, then keep clearance until the actual
      // strike instead of letting an overlong target lift the knee again.
      // Zero vertical velocity at contact without a mid-swing plateau.
      const parabola=4*swing*(1-swing);
      // Keep the quicker clearance at sprint toe-off.
      const arc=mix(parabola*parabola*(2-parabola),parabola,smooth(paceBlend-1));
      y=Math.max(y,.091+moving*arc*(.085+.082*run));
      foot.pole=clamp((pose[track+4]-sign*.085)*3,-.18,.18)*body;
      // A planted sole retains its world position while the hips turn.
      const pathX=x,pathZ=z;
      let closingLift=0;
      if(world && support){
        const s=sin(yaw),c=cos(yaw);
        if(!foot.lock){
          foot.wx=world.x-c*x+s*z;foot.wz=world.z-s*x-c*z;
          foot.bearing=yaw+turn*.48;
        }
        const dx=foot.wx-world.x,dz=foot.wz-world.z;
        // A planted boot can be half a metre behind the body when
        // input ends. Unweight it and take a short closing step instead
        // of dropping the world anchor as the idle blend takes over.
        const lock=smooth((moving-.05)/.94);
        const plantedX=sign*clamp(sign*(-dx*c-dz*s),.064,.255);
        const plantedZ=clamp(dx*s-dz*c,-.57,.43);
        const spanZ=Math.abs(plantedZ-z),spanX=Math.abs(plantedX-x);
        x=mix(x,plantedX,lock);
        z=mix(z,plantedZ,lock);
        closingLift=.054*4*lock*(1-lock)*smooth((spanZ+spanX)/.16);
        foot.offsetX=x-pathX;foot.offsetZ=z-pathZ;foot.lift=closingLift;
      }else if(world && swing>0 && !sliding && !swimming && !flying){
        const release=1-smooth(swing/.32);
        closingLift=release*(foot.lift||0);
        x+=release*(foot.offsetX||0);z+=release*(foot.offsetZ||0);
      }else foot.offsetX=foot.offsetZ=foot.lift=0;
      foot.support=support;
      foot.lock=support&&!!world;
      const heelRoll=.74*clamp((-z-.36)/.21)*release;
      const pivot=Math.max(toePitch,heelRoll)*(1-surf)*(1-swim)*(1-air);
      const bootPitch=mix(pivot,clamp(pose[track+3]-.31,0,1.55),lift*moving*(1-surf)*(1-air));
      const toeHeight=.19*sin(bootPitch)+.091*cos(bootPitch);
      y=Math.max(y,toeHeight+.052*arc*moving)+closingLift;
      foot.toe=smooth(pivot/.045);

      z+=.19*(1-cos(pivot))+.091*sin(pivot);
      // The heel is free to rise after toe-off. Carry its momentum into
      // the recovering shin, overlapping the captured swing.
      y+=moving*(.018+.06*run)*Math.sin(PI*clamp(swing/.42))*(1-surf)*(1-air);
      // Project the next ankle plant back through terminal swing,
      // allowing the pelvis to settle before the leg reaches its limit.
      foot.approach=ground*Math.max(smooth((swing-.49)/.34),
        phase>=duty ? 1-smooth(swing/.23) : 0);
      x=mix(x,sign*.165-.045*bank,surf);
      z=mix(z,sign*.286,surf)+sign*.036*rest;
      y=mix(y,.091-.025*Number(!!ride?.water),surf);
      const leadFoot=sign===lead;
      const landingZ=moving*(leadFoot ? strike : mix(-.33,-.44,run));
      const landingY=leadFoot ? .091 : .091+.31*run;
      const jumpY=mix(.89+leap[track+1]*(span/.86),landingY,land);
      const jumpZ=mix(leap[track+2]*(.48+.52*moving),landingZ,land);
      const channel=16+k*4;
      const jumpPitch=mix(clamp(leap[track+3]-.32,-.22,1.55),leadFoot?0:1.2*run,land);
      const kick=sign*sin(beat*3);
      foot.target=[x,follow(channel,mix(mix(y,jumpY,airborne),.64+.12*kick,swim),dt,launch||landing),
        follow(channel+1,mix(mix(z,jumpZ,airborne),-.76*span/.86,swim),dt,launch||landing)];
      foot.yaw=-sign*.10*rest+mix(0,.88-.22*sign,surf)+turn*.48;
      // Keep the planted boot's bearing as well as its position. Let the
      // heel swivel into the next stride as it rolls off the toe.
      if(world && support){
        const delta=foot.bearing-yaw-foot.yaw;
        const twist=clamp(Math.atan2(sin(delta),cos(delta)),-.38,.38);
        foot.yaw+=twist*(1-rollOff)*smooth(moving)*(1-pivotWeight);
      }
      foot.pitch=follow(channel+2,mix(bootPitch,jumpPitch,airborne)+1.13*swim,dt,launch||landing);
      if(cast && sign===cast.lead){
        const step=cast.plant*(1-moving)*(1-surf)*(1-air)*(1-swim)*(1-load);
        foot.target[0]+=sign*cast.out*step;
        foot.target[1]+=.064*4*step*(1-step);
        foot.target[2]+=cast.stride*step;
        foot.yaw-=sign*cast.toe*step;
      }
      if(steps){
        const step=steps[k];
        const gap=hypot(foot.target[0]-step.x,foot.target[2]-step.z);
        const clear=.075*4*pivotWeight*(1-pivotWeight)*smooth(gap/.18);
        foot.target[0]=mix(foot.target[0],step.x,pivotWeight);
        foot.target[1]=mix(foot.target[1],.091+step.lift,pivotWeight)+clear;
        foot.target[2]=mix(foot.target[2],step.z,pivotWeight);
        foot.pitch*=1-pivotWeight;
        foot.toe*=1-pivotWeight;
        foot.yaw=mix(foot.yaw,-step.twist-sign*.10,pivotWeight);
        if(pivotWeight>.5){
          foot.lock=false;
          foot.support=step.lift<.006;
          foot.approach=1-smooth(step.lift/.06);
        }
      }
      foot.riding=sliding && !ride.water;
      foot.rest=rest;
      if(flying||swimming||ride?.water)foot.height=foot.slope=foot.bank=0;
    }
    const split=Math.tanh(1.46*(feet[0].target[2]-feet[1].target[2]))*1.21;
    const driveTwist=-split*ground*(1-surf)*(1-swim);
    const unloaded=hip[1];
    const hipTurn=.046*stanceShift+.87*surf+.31*turn+.76*body*pose[2]-.18*driveTwist+base*(cast?.hips??0);
    // Limit extension against the final rotated hip sockets.
    for(let k=0;k<2;k++){
      if(!feet[k].support && !feet[k].approach)continue;
      const [x,y,z]=feet[k].target,side=k ? -.097 : .097;
      const dx=x-hip[0]-side*cos(hipTurn),dz=z-hip[2]-side*sin(hipTurn);
      const limit=y+Math.sqrt(Math.max(reachFloor,(span-.008)**2-dx*dx-dz*dz));
      const weight=feet[k].support ? 1 : feet[k].approach;
      hip[1]=mix(hip[1],softLimit(hip[1],limit,.018),weight);
    }
    // Carry the compression while the recovering leg takes the load.
    const compressionLimit=hip[1]-unloaded;
    extensionDrop=Math.min(compressionLimit,ease(extensionDrop,compressionLimit,16));
    hip[1]=unloaded+extensionDrop;
    ribTurn=ease(ribTurn,driveTwist,13);
    const shoulderTurn=.85*body*pose[3]+.084*driveTwist+.103*ribTurn+torsoWeight*(cast?.chest??0);
    const chestYaw=shoulderTurn-.048*stanceShift+.012*inhale+.46*surf+.78*turn+.135*swim*roll;
    const lean=mix(pitch,1.135-.093*breath+.032*sin(2*beat),swim)+torsoWeight*(cast?.pitch??0);
    const tilt=.032*stanceShift+bank*.18+.32*swim*roll-.72*body*pose[6]+.032*(driveTwist-ribTurn)+torsoWeight*(cast?.roll??0);
    const weightShift=.82*body*pose[4];
    torso(m[0],hip,hipTurn,.08+swim);
    // Jacket bind coordinates share the pelvis origin. Fade the extra
    // twist out for the existing swim, flight and surf poses.
    const spine=Math.max(ground*(1-surf)*(1-swim),base);
    torso(m[15],hip,mix(chestYaw,hipTurn,spine),lean,tilt-weightShift);
    torso(m[16],hip,mix(chestYaw,turn*.54-.06*ribTurn+base*mix(cast?.hips??0,cast?.chest??0,.55),spine),lean,tilt);
    torso(m[1],hip,chestYaw,lean,tilt+weightShift);
    // Roll onto the recovering side to breathe, then look into the
    // water as the leading hand extends. The neck trails chest roll.
    const scan=.058*sin(1.47*time)*(.85-.5*moving)+quiet*.073*sin(.68*time-.38);
    const gaze=1.46*look+.04*driveTwist+.11*surf+scan+draw*(cast?.gaze??0);
    socket(m[17],m[1],0,.461,mix(chestYaw,gaze,.44),lean+body*pose[7]*.32,tilt*.64);
    torso(m[2],at(m[17],0,.514),gaze+swim*(-.48*breath+.07*roll),
      mix(.026*sin(time*2.6)+pitch*.27+body*pose[7]*.33,.30-.33*breath+.054*sin(2*beat-.47),swim)+draw*(cast?.nod??0),
      bank*.06+swim*(.13*sin(beat-2.95)+.12*breath));
    for(let k=0;k<2;k++){
      const sign=k?-1:1,j=3+6*k,foot=feet[k];
      foot.hip=at(m[0],sign*.097);
      poseLeg(j,foot);
      // Opposite arm drives the stride. Surf opens the arms for balance;
      // in flight one arm leads while the trailing elbow guards the ribs.
      const track=8+12*k;
      const protract=sign*pose[track+7]*body;
      socket(m[18+k],m[1],sign*.068,.413,chestYaw+.15*protract,lean,
        tilt+weightShift+sign*.095*(1+pose[track+6])*body);
      const shoulder=at(m[18+k],sign*.201,.405);
      const balance=sign*(.64+.10*sin(4*time))+.45*bank;
      const reach=rest*(-.11+.036*sign)+.032*quiet*sin(1.72*time-.57*sign)+balance*surf-.38*gather+.34*impact;
      const spread=.13+.030*rest+surf*(.69+.17*sign*bank+.11*sign)+.02*sin(time*2+sign);
      const elbowFlex=mix(.25+.29*load+.04*inhale,.31,surf);
      const upper=[sign*sin(spread),-cos(reach)*cos(spread),sin(reach)*cos(spread)];
      const fore=unit([sign*(.04-.135*rest+surf*.71),-cos(reach+elbowFlex),sin(reach+elbowFlex)]);
      const weight=(ground+air)*(1-surf)*(1-swim);
      // Restore arm drive relative to the wider suit shoulders.
      // The source is a theatrical leap. Bend the arms toward the ribs
      // while retaining the asymmetry of the recorded reach.
      const fold=jumpWeight*smooth(flight/.26);
      const drive=(1-jumpWeight)*sign*driveTwist*(.445-.15*run);
      for(let axis=0;axis<3;axis++){
        const slot=k*6+axis;
        const sleeve=axis===0 ? sign*.092 : axis===2 ? drive : 0;
        const humerus=pose[track+5+axis]+sleeve;
        const radius=pose[track+8+axis]+(axis===2 ? drive*.46 : 0);
        const liftArm=axis===0 ? humerus*.56 : axis===1 ? humerus-.49 : humerus;
        const tuckArm=axis===0 ? radius*.44 : axis===1 ? radius-.16 : radius+.32;
        upper[axis]=follow(slot,mix(upper[axis],mix(humerus,liftArm,fold),weight),dt,landing||launch);
        fore[axis]=follow(slot+3,mix(fore[axis],mix(radius,tuckArm,fold),weight),dt,landing||launch);
      }
      if(swim>.001){
        const guide=strokeGuide(paddle+k*.5);
        guide[0]*=sign;guide[3]*=sign;
        // Compensate for the shoulder emerging as the torso rolls.
        guide[1]-=clamp((shoulder[1]-1.085)*2.4,-.17,.27);
        for(let i=0;i<3;i++){
          upper[i]=mix(upper[i],guide[i],swim);
          fore[i]=mix(fore[i],guide[i+3],swim);
        }
      }
      if(cast){
        const guide=cast.arms[k];
        if(water.power>=6){
          const aim=cast.aim*.53;
          upper.splice(0,3,...turnLimb(upper,[guide[0]-aim,guide[1],guide[2]],draw));
          fore.splice(0,3,...turnLimb(fore,[guide[3]-aim,guide[4],guide[5]],draw));
        }else for(let i=0;i<3;i++){
          const trackAim=i===0?cast.aim*.53:0;
          upper[i]=mix(upper[i],guide[i]-trackAim,draw);
          fore[i]=mix(fore[i],guide[i+3]-trackAim,draw);
        }
      }
      const arm=unit(upper),lower=unit(fore);
      const elbow=shoulder.map((v,i)=>v+.301*arm[i]);
      const wrist=elbow.map((v,i)=>v+.255*lower[i]);
      segment(m[j+3],shoulder,elbow,0,1+.055*sin(elbowFlex));
      segment(m[j+4],elbow,wrist,0,1);
      const hand=unit([lower[0],lower[1],mix(lower[2],pose[track+11],weight*.31*(1-draw))]);
      frame(m[j+5],wrist,hand,[1,0,0]);
    }
  }
  function poseLeg(j,foot){
    const p=foot.target.slice();
    p[1]+=foot.height||0;
    const ankle=leg(m,j,foot.hip,p,foot.yaw,foot.yaw-foot.pole);
    // Bank about the boot's own heading, including the turned-out surf stance.
    const a=foot.pitch+(foot.slope||0),g=foot.bank||0;
    const c=cos(foot.yaw),s=sin(foot.yaw);
    frame(m[j+2],ankle,unit([-s*sin(a)-c*g*cos(a),cos(a),c*sin(a)-s*g*cos(a)]),[c,g,s]);
  }
  const shadow={heading:new Float32Array(2),paws:new Float32Array(16),length:.46,width:.29};
  function sampleGroundShadow(x,y,z,b){
    shadow.x=x;shadow.z=z;
    for(let k=0;k<2;k++){
      const p=at(m[5+6*k],0,-.091,.05);
      const j=k*4;
      const boot=m[5+6*k];
      shadow.heading[k]=Math.atan2(b[0]*boot[8]+b[3]*boot[9]+b[6]*boot[10],
                                  -b[2]*boot[8]-b[5]*boot[9]-b[8]*boot[10]);
      shadow.paws[j]=x+b[0]*p[0]+b[3]*p[1]+b[6]*p[2];
      shadow.paws[j+1]=z+b[2]*p[0]+b[5]*p[1]+b[8]*p[2];
      shadow.paws[j+2]=y+b[1]*p[0]+b[4]*p[1]+b[7]*p[2];
      shadow.paws[k*4+3]=.102;
    }
    return shadow;
  }
  function fitTerrain(x,y,z,b,ground,dt){
    const response=-Math.expm1(-32*dt);
    let drop=0;
    for(let i=0;i<2;i++){
      const f=feet[i],old=f.height||0;
      const stance=f.support ? 1 : Math.max(f.approach,1-smooth((f.target[1]-.095)/.19));
      // Sample both sole ends relative to the already banked player
      // basis. Only residual grade should reach the boot joint.
      const s=sin(f.yaw),c=cos(f.yaw);
      const gapAt=(reach,side=0)=>{
        const u=f.target[0]-s*reach+c*side,v=f.target[2]+c*reach+s*side;
        return ground(x+b[0]*u+b[6]*v,z+b[2]*u+b[8]*v)-(y+b[1]*u+b[7]*v);
      };
      const heel=gapAt(-.09),toe=gapAt(.19);
      const across=(gapAt(0,.065)-gapAt(0,-.065))/.13;
      // A vertical height error converts to local lift via the projection
      // of the terrain normal onto the player's tilted up vector.
      const along=(toe-heel)/.28;
      const projection=b[4]/Math.max(.65,1+b[1]*(c*across-s*along)+b[7]*(s*across+c*along));
      const flat=stance*(1-smooth(Math.abs(f.pitch)/.28));
      const rate=f.riding ? -Math.expm1(-64*dt) : response;
      f.slope=mix(f.slope||0,flat*clamp(-Math.atan(along*projection),-.46,.46),rate);
      f.bank=mix(f.bank||0,flat*clamp(across*projection,-.48,.48),rate);
      // Sample inside the footprint too. The surf trench curves across
      // the boot, so interpolating between its two edges leaves it floating.
      const center=f.riding ? (gapAt(.05)-along*.05)*projection : mix(heel,toe,.09/.28)*projection;
      const ankle=.091*(hypot(1,Math.tan(f.slope),f.bank)-1);
      const lift=mix(center+ankle,toe*projection+.19*sin(f.slope),f.toe);
      f.height=mix(old,clamp(lift,-.18,.24)*stance,rate);
      if(f.support || f.riding || f.rest>.01 || f.approach){
        const dx=f.target[0]-f.hip[0],dz=f.target[2]-f.hip[2];
        const limit=f.target[1]+f.height+Math.sqrt(Math.max(reachFloor,(span-.005)**2-dx*dx-dz*dz));
        drop=Math.min(drop,(limit-f.hip[1])*(f.support||f.riding ? 1 : Math.max(f.approach,f.rest)));
      }
    }
    // Lower the pelvis and all its descendants together for downhill
    // reach, then solve both chains from their adjusted sockets.
    // Keep the downhill reach through toe-off and unload gradually.
    drop=Math.max(-.12,drop);
    terrainDrop=Math.min(drop,mix(terrainDrop,drop,-Math.expm1(-16*dt)));
    drop=terrainDrop;
    if(drop)for(const joint of m)joint[13]+=drop;
    for(let k=0;k<2;k++){
      feet[k].hip[1]+=drop;
      poseLeg(3+6*k,feet[k]);
    }
  }
  advance(1/60,0,false,0,-1,false,false,0);
  return {matrices,m,advance,sampleGroundShadow,fitTerrain,get gait(){return gait;}};
}

// Lower-resolution closed volumes follow the same palette for brush and water.
export async function loadExplorer(gl,shader,species,seed,size){
  const motion=explorerMotion();
  const skin=await loadGolem(gl,shader,motion.m,size);
  const shapes=[[0,.18,.14,.14,0],[1,.19,.28,.15,.26],[2,.13,.15,.15,.12]];
  for(let i=0;i<2;i++)shapes.push([3+i*6,.098,.225,.105,.19],[4+i*6,.075,.215,.078,.195],
    [5+i*6,.068,.081,.14,0],[6+i*6,.078,.20,.076,.12],[7+i*6,.06,.16,.063,.12],[8+i*6,.042,.081,.053,.068]);
  const verts=[],indices=[],joints=[],weights=[];
  for(const [joint,w,h,d,cy] of shapes){
    const start=verts.length;
    for(let k=0;k<=5;k++)for(let i=0;i<8;i++){
      const a=i*PI/4,r=sin(k*PI/5);
      verts.push([joint,w*r*cos(a),cy-h*cos(k*PI/5),d*r*sin(a)]);
      joints.push(joint,0,0,0);weights.push(1,0,0,0);
      const u=start+k*8+i,v=start+k*8+(i+1)%8;
      if(k)indices.push(u-8,u,v-8,v-8,u,v);
    }
  }
  const positions=new Float32Array(verts.length*3),contactScale=1.5;
  const surfaces=[{positions,indices:Uint16Array.from(indices),joints,weights}];
  const edges=waterlineEdges(surfaces,[0,0,0,3,3,3,1,1,1,4,4,4,2,2,2]);
  function contactSurfaces(){
    for(let i=0;i<verts.length;i++){
      const [j,x,y,z]=verts[i],m=motion.m[j];
      for(let k=0;k<3;k++)positions[i*3+k]=(m[12+k]+x*m[k]+y*m[4+k]+z*m[8+k])/contactScale;
    }
    return surfaces;
  }
  const jump=jumpDrive();
  return {shader,species,seed,jump,beginJump:()=>jump.begin(),walk:groundTravel(walkSpeed),eyeHeight:1.54-hipDrop,shoulderHeight:1.295-hipDrop,contactScale,
    silhouette:{front:.62,rear:.58,width:.46},walkSpeed,runSpeed,
    draft:1.09,swimPitch:0,waterline:{centre:0,halfWidth:.20,halfLength:.38,draft:.48},
    advance:motion.advance,sampleGroundShadow:motion.sampleGroundShadow,fitTerrain:motion.fitTerrain,
    get gait(){return motion.gait;},get clip(){return motion.gait;},
    contactSurfaces,waterContacts(origin,basis,height,sx,sz,bounds){
      contactSurfaces();sampleWaterline(edges,contactScale,origin,basis,height,sx,sz,bounds);
    },
    customize:skin.customize,preview:skin.preview,
    draw:(origin,basis,wet,target)=>skin.draw(origin,basis,1,wet,target),dispose:skin.dispose};
}
