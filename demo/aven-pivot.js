// Turn contacts live in ground coordinates. Each leg holds its own last
// landing while its opposite diagonal steps to the new heading.
export function pivotSteps(rest, scale) {
  let previous=null, feet=null, phase=0, weight=0, cadence=1.9;
  const offsets=[0,.59,.50,.09]; // hind left, fore left, hind right, fore right
  const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
  const smooth=t=>t*t*(3-2*t);
  function world(p,x,z,yaw){
    const c=Math.cos(yaw),s=Math.sin(yaw);
    return {x:x+scale*(-c*p[0]+s*p[2]),z:z+scale*(-s*p[0]-c*p[2]),yaw};
  }
  return function step(dt,frame,pads,eligible){
    if(!frame){previous=feet=null;return null;}
    const last=previous;previous=frame;
    if(!last || !eligible || Math.hypot(frame.x-last.x,frame.z-last.z)>.75){
      feet=null;weight=0;return null;
    }
    const {x,z,yaw}=frame,dx=x-last.x,dz=z-last.z;
    const angle=wrap(yaw-last.yaw),rate=Math.abs(angle)/dt;
    const speed=Math.hypot(dx,dz)/dt;
    // Once travelling, the stride owns the contact sequence even in a tight turn.
    const turning=rate>(feet ? .45 : .85) && speed<(feet ? .90 : .65);
    if(!turning && !feet)return null;
    if(!feet){
      phase=0;
      cadence=1.9;
      feet=pads.map(p=>({plant:world(p,last.x,last.z,last.yaw),swing:null}));
    }
    weight=Math.min(1,Math.max(0,weight+(turning ? dt/.055 : -dt/.24)));
    if(weight===0){feet=null;return null;}
    const stepRate=Math.min(4.2,Math.max(1.9,rate/.84,speed/.56));
    cadence+=(stepRate-cadence)*-Math.expm1(-16*dt);
    phase+=cadence*dt;
    return feet.map((foot,i)=>{
      const t=(phase+offsets[i])%1;
      let target=foot.plant,lift=0;
      if(t<.42){
        if(!foot.swing){
          const look=.71/cadence;
          foot.swing=world(rest[i],x+dx/dt*look,z+dz/dt*look,yaw+angle/dt*look);
        }
        const u=t/.42,h=smooth(u),end=foot.swing;
        target={x:target.x+(end.x-target.x)*h,z:target.z+(end.z-target.z)*h,yaw:target.yaw+wrap(end.yaw-target.yaw)*h};
        lift=(i%2?.105:.13)*Math.sin(Math.PI*u)**2;
      }else if(foot.swing){target=foot.plant=foot.swing;foot.swing=null;}
      const c=Math.cos(yaw),s=Math.sin(yaw),rx=(target.x-x)/scale,rz=(target.z-z)/scale;
      return {x:-c*rx-s*rz,z:s*rx-c*rz,lift,twist:wrap(yaw-target.yaw),weight:smooth(weight)};
    });
  };
}

// Keep the authored footfall clock at speed. Capture each sole as it loads
// and let it travel with the clip again as it peels off.
export function movingTurnSteps(scale,minimumGrip=0) {
  const plants=Array(4).fill(null);
  const tracks=Array.from({length:4},()=>({x:0,z:0,valid:false}));
  let previous=null, grip=0;
  return function step(dt,frame,pads,bodyLift){
    const last=previous;previous=frame;
    if(!last || !frame || Math.hypot(frame.x-last.x,frame.z-last.z)>.75){
      for(const t of tracks)t.valid=false;
      plants.fill(null);grip=0;
      return null;
    }
    const delta=frame.yaw-last.yaw;
    const rate=Math.abs(Math.atan2(Math.sin(delta),Math.cos(delta)))/dt;
    const demand=Math.max(minimumGrip,Math.min(1,(rate-.08)/.65));
    grip+=(demand-grip)*-Math.expm1(-(demand>grip?20:7)*dt);

    const {x,z,yaw}=frame,c=Math.cos(yaw),s=Math.sin(yaw);
    // A galloping pad can still be rolling off its toes at walking speed.
    const pace=Math.hypot(x-last.x,z-last.z)/dt;
    const captureSpeed=Math.max(1.25,.65*pace);
    const targets=pads.map((p,i)=>{
      const height=p[1]+bodyLift;
      // Measure the uncorrected sole in world space. At late swing a low
      // toe can still be travelling several metres per second.
      const wx=x+scale*(-c*p[0]+s*p[2]), wz=z+scale*(-s*p[0]-c*p[2]);
      const t=tracks[i], speed=t.valid ? Math.hypot(wx-t.x,wz-t.z)/dt : Infinity;
      t.x=wx;t.z=wz;t.valid=true;
      if(grip<.015 || height>.058){plants[i]=null;return null;}
      if(!plants[i] && height<.024 && speed<captureSpeed)plants[i]={x:wx,z:wz,yaw};
      const plant=plants[i];
      if(!plant)return null;
      const dx=(plant.x-x)/scale,dz=(plant.z-z)/scale;
      const px=-c*dx-s*dz,pz=s*dx-c*dz;
      const reach=Math.hypot(px-p[0],pz-p[2]);
      const unload=Math.max(0,Math.min(1,(.058-height)/.038));
      // Retire a spent anchor so the next step can acquire its own.
      if(reach>=.24){plants[i]=null;return null;}
      const reachFade=Math.max(0,Math.min(1,(.24-reach)/.15));
      const yawChange=yaw-plant.yaw;
      return {x:px,z:pz,lift:height,twist:Math.max(-.24,Math.min(.24,Math.atan2(Math.sin(yawChange),Math.cos(yawChange)))),
        weight:grip*unload*unload*(3-2*unload)*reachFade*reachFade*(3-2*reachFade)};
    });
    return targets.some(Boolean) ? targets : null;
  };
}
