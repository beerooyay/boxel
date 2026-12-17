// Casts are authored in the traveler's local frame (+X left, +Z forward).
// Each arm gives the upper arm and forearm direction. Segment lengths and
// the terrain-aware leg solve stay in explorerMotion.
const smooth=t=>t<0?0:t>1?1:t*t*(3-2*t);
const {sin,cos}=Math;
const blend=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
// Interpolating the chord between near-opposed limbs can collapse it to
// almost zero, causing a sudden wrist flip when the rig normalizes it.
export function turnLimb(a,b,t){
  const unit=v=>{const r=Math.hypot(...v)||1;return v.map(x=>x/r);};
  const u=unit(a),v=unit(b);
  const dot=Math.max(-1,Math.min(1,u[0]*v[0]+u[1]*v[1]+u[2]*v[2]));
  if(dot>.999)return blend(u,v,t);
  let tangent=v.map((x,i)=>x-dot*u[i]);
  if(Math.hypot(...tangent)<1e-6){
    const axis=Math.abs(u[2])<.9?2:1;
    tangent=u.map((x,i)=>Number(i===axis)-u[axis]*x);
  }
  tangent=unit(tangent);
  const theta=t*Math.acos(dot);
  return u.map((x,i)=>x*cos(theta)+tangent[i]*sin(theta));
}
const stances=[
  // stepping side, outward distance, stride, toe angle
  [ 1,.11,.23,.18],[-1,.16,.29,.25],[ 1,.19,.11,.35],
  [-1,.09,.31,.12],[ 1,.21,.06,.39],[-1,.13,-.22,.26],
  [1,.14,.26,.22],[-1,.12,.18,.25],[1,.18,-.08,.35],
  [-1,.13,.28,.24],[1,.19,.08,.32],[-1,.14,-.13,.22],
  [1,.16,.18,.21],[-1,.12,.31,.17],[1,.2,.03,.39]
];

export function castPose(water,heading){
  const {power,age,fall}=water;
  const seconds=fall*(power===3||power===4?5:1.05);
  const [lead,out,stride,toe]=stances[power];
  const aim=Math.max(-.84,Math.min(.84,Math.atan2(sin(water.yaw-heading),cos(water.yaw-heading))));
  const rise=smooth((age-.13)/.52),hit=smooth(seconds/(power===5?.32:.235));
  const t=age+seconds;
  let body,left,right,finish,sendL,sendR;
  // Pelvis x, compression, pelvis z, hip yaw, chest yaw, lean, roll,
  // head pitch and gaze. The head tracks the crest ahead of the ribcage.
  if(power>=6){
    // Local vectors through shoulder, elbow and palm. Each line pairs
    // anticipation with follow-through, timed to the outgoing field.
    const [twist,drive,depth,lean,L,R,A,B]=gestures[power-6];
    const breath=.04*sin(4*t);
    body=[-.06*lead,depth+breath*.35,-.055,twist*.45,twist,lean,twist*.14,lean*.3,twist*.26];
    finish=[.075*lead,depth*.65,.09,drive*.42,drive,.18+lean*.55,-drive*.1,.04,drive*.13];
    left=L.slice();right=R.slice();left[1]+=breath;right[1]-=breath;
    sendL=A;sendR=B;
  }else switch(power){
    case 0:{ // Current — scoop with the right, pass across to a left reach.
      const a=2.8*t,reach=sin(a),lift=cos(a);
      if(water.free){
        const span=.18+.26*water.scale;
        const tilt=Math.max(-.7,Math.min(.8,water.lift));
        body=[.05*reach,.09+.04*water.scale,.02,.1*reach,.22*reach,.14-.17*tilt,.08*reach,-.32*tilt,.12*reach];
        left=[span,-.35+tilt+.18*lift,.78,-.33,.26+tilt,.94];
        right=[-span,-.35+tilt-.18*lift,.78,.33,.26+tilt,.94];
        finish=[.03,.16,.12,.14,.31,.26,-.06,0,.1];
        sendL=[.28,tilt,.93,-.21,.07,1];sendR=[-.28,tilt,.93,.21,.07,1];
        break;
      }
      body=[.074*reach,.11-.046*lift,.025*lift,.18*reach,.42*sin(a+.42),.12-.1*lift,.12*reach,-.14*lift,.26*sin(a+.68)];
      left=[.38-.25*reach,-.52+.43*lift,.71+.27*reach, -.32-.4*reach,.34+.38*lift,.83];
      right=[-.39-.26*reach,-.53-.42*lift,.71-.27*reach, .32-.38*reach,.34-.39*lift,.83];
      finish=[.08,.13,.1,.27,.56,.29,-.09,.04,.07];
      sendL=[.1,-.12,1,-.13,.08,1];sendR=[-.62,-.57,-.31,.16,.54,.8];
      break;
    }
    case 1:{ // Surge — brace low, open the chest, drive both palms forward.
      const open=rise*(.9+.1*sin(3*t));
      body=[.04,.18+.037*open,-.09,.18,.1,.25-.16*open,.025,.03,0];
      left=[.35+.64*open,-.63+.43*open,.59-.79*open, -.43+.69*open,.43,.78];
      right=[-left[0],left[1],left[2],-left[3],left[4],left[5]];
      finish=[-.074,.14,.15,-.19,-.21,.39,.04,.08,0];
      sendL=[.34,-.26,.93,-.18,.24,1];sendR=[-.34,-.26,.93,.18,.24,1];
      break;
    }
    case 2:{ // Vortex — circle the hands in opposition over a wide stance.
      const a=t*3.1,x=sin(a),y=cos(a);
      body=[.095*x,.155+.042*y,.06*y,.27*x,.56*sin(a+.39),.18+.12*y,.16*x,.07+.08*y,.34*sin(a+.59)];
      left=[.58+.37*x,-.25+.65*y,.78,.61*x-.3,.34+.68*y,.72];
      right=[-.58+.37*x,-.25-.65*y,.78,.61*x+.3,.34-.68*y,.72];
      finish=[-.06,.22,.069,-.27,-.57,.33,-.11,.21,-.22];
      sendL=[.32,-.58,.86,-.59,-.29,.86];sendR=[-.57,-.51,.69,.54,-.33,.84];
      break;
    }
    case 3:{ // Floe — step out, lower onto the front knee and press down.
      const press=smooth((age-.24)/.68);
      body=[-.09*press,.08+.17*press,.106*press,-.2,-.39,.17+.26*press,.075,.19+.17*press,-.15];
      left=[.85,-.42,-.26,.3,-.48,.61];
      right=[-.2,-.13-.49*press,.87,.05,.79-1.1*press,.88];
      finish=[-.09,.28,.135,-.25,-.47,.51,.095,.39,-.1];
      sendL=[.88,-.21,-.32,.58,-.54,.54];sendR=[-.21,-.76,.62,.1,-.63,.79];
      break;
    }
    case 4:{ // Barricade — lift from the knees and brace both palms.
      const heave=smooth((age-.29)/.49);
      body=[0,.24-.2*heave,-.035,.03,.04,.38-.48*heave,0,.27-.51*heave,0];
      left=[.31+.36*heave,-.93+1.31*heave,.41,-.46+.62*heave,.09+.84*heave,.83-.44*heave];
      right=[-left[0],left[1],left[2],-left[3],left[4],left[5]];
      finish=[0,.12,.052,0,0,.13,0,-.03,0];
      sendL=[.6,.02,.86,-.18,.36,1];sendR=[-.6,.02,.86,.18,.36,1];
      break;
    }
    case 5:{ // Hail — draw overhead on the back foot and cast overhand.
      const high=rise*(.93+.07*sin(t*3));
      body=[-.07,.11-.055*high,-.12*high,.31,.57,.14-.34*high,-.12,-.38*high,.16];
      left=[.19,-.23,.94,-.1,.52,1];
      right=[-.58,-.31+1.08*high,.46-.95*high,.21,.87,.45-.7*high];
      finish=[.072,.17,.082,-.36,-.69,.37,.13,.12,-.21];
      sendL=[.72,-.51,-.37,.13,-.36,.85];sendR=[-.18,.25,.97,.05,-.23,1];
      break;
    }
  }
  const [x,drop,z,hips,chest,pitch,roll,nod,gaze]=blend(body,finish,hit);
  // The stepping boot lands before the main gesture and lifts on recovery.
  const plant=smooth((age-.04)/.36)*(1-smooth((seconds-.19)/.31));
  const send=(from,to)=>power<6?blend(from,to,hit):[
    ...turnLimb(from.slice(0,3),to.slice(0,3),hit),
    ...turnLimb(from.slice(3),to.slice(3),hit)];
  const arms=[send(left,sendL),send(right,sendR)];
  if(power===5 && seconds>0){
    // Take the elbow over the shoulder before the wrist unfolds. A direct
    // blend from cocked to extended crosses the chest and snaps the wrist.
    const elbow=smooth(seconds/.28),wrist=smooth((seconds-.052)/.285);
    const arc=(a,b,t,offset)=>a+(b-a)*t+4*t*(1-t)*offset;
    for(let i=0;i<6;i++)arms[1][i]=arc(right[i],sendR[i],i<3?elbow:wrist,[0,.42,.1,0,.34,.3][i]);
  }
  return {x,drop,z,hips,chest:chest+.31*aim,pitch,roll,nod,gaze:gaze+.78*aim,
    lead,out,stride,toe,plant,aim,arms};
}


// Chest wind-up, release, knee load, lean, two held arms and two released arms.
const gestures=[
  // Airblade, Skybreak, Tempest
  [-.72,.74,.11,.09,[.6,-.4,.3,-.6,.5,.7],[-.7,.1,-.5,-.6,.1,.6],[.8,-.6,-.4,-.2,.3,.9],[.52,.08,.9,.74,.12,.6]],
  [.14,-.22,.22,.29,[.5,-.8,.4,-.2,-.2,1],[-.6,-.8,.4,.2,-.3,1],[.5,.6,.7,.2,1,.3],[-.45,.7,.6,-.2,1,.3]],
  [.61,-.67,.14,.04,[1,.05,.2,.6,.4,.5],[-.7,-.5,.5,.7,.2,.6],[.8,.4,-.4,1,.1,.4],[-1,.2,.3,-.7,.3,.6]],
  // Cinderwake, Flashpoint, Caldera
  [.51,-.52,.16,.17,[.6,-.7,-.2,-.3,.6,.7],[-.2,-.4,.8,.52,.36,.7],[.1,-.14,1,-.13,.18,1],[-.8,-.7,-.3,.4,.22,.8]],
  [-.24,.14,.19,.26,[.55,-.5,.6,-.8,.6,.2],[-.55,-.5,.6,.8,.5,.2],[1,.16,.1,.9,.45,.1],[-1,.16,.1,-.9,.45,.1]],
  [-.39,.47,.096,-.09,[.62,.6,.25,-.36,.91,.2],[-.4,-.56,.73,.37,.37,.9],[.5,-.5,.8,-.3,-.6,.8],[-.1,-.15,1,.1,-.6,.9]],
  // Faultline, Stonewake, Upheaval
  [.24,-.31,.1,-.1,[.4,.65,.59,-.5,.83,.2],[-.4,.65,.59,.5,.83,.2],[.34,-.93,.24,-.27,-.7,.7],[-.34,-.93,.24,.27,-.7,.7]],
  [-.55,.32,.21,.31,[.43,-.6,.68,-.6,.7,.4],[-.8,-.4,-.4,.1,.8,.6],[.4,-.5,-.6,.4,-.5,.9],[-.2,-.24,.9,.1,.2,1]],
  [.37,-.23,.24,.34,[.82,-.6,0,-.4,-.15,1],[-.82,-.6,0,.4,-.15,1],[.6,.4,.7,-.22,.86,.6],[-.6,.4,.7,.22,.86,.6]]
];
