// Turn contacts live in ground coordinates. Each leg holds its own last
// landing while the free boot or opposite diagonal steps to the new heading.
export function pivotSteps(rest, scale) {
  let previous=null, feet=null, phase=0, weight=0, cadence=1.9;
  const boots=rest.length===2;
  // Left/right boots, or hind left, fore left, hind right, fore right.
  const offsets=boots ? [0,.5] : [0,.59,.50,.09];
  const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
  const smooth=t=>t*t*(3-2*t);
  function world(p,x,z,yaw){
    const c=Math.cos(yaw),s=Math.sin(yaw);
    return {x:x+scale*(-c*p[0]+s*p[2]),z:z+scale*(-s*p[0]-c*p[2]),yaw};
  }
  return function step(dt,frame,pads,eligible){
    if(!frame || !dt){previous=feet=null;weight=0;return null;}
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
      // Open on the inside boot or the inside forepaw. Mirror the
      // diagonal sequence, including the little delay between paws.
      const openRight=angle>0;
      phase=boots ? (openRight?.5:0) : (openRight?0:.5);
      cadence=boots?2.35:Math.max(2.6,Math.min(3.25,rate/1.04));
      feet=pads.map(p=>({plant:world(p,last.x,last.z,last.yaw),swing:null}));
    }
    weight=Math.min(1,Math.max(0,weight+(turning ? dt/.055 : -dt/(speed>1?.15:.21))));
    if(weight===0){feet=null;return null;}
    const stepRate=boots ? Math.min(2.65,Math.max(2.05,rate/1.56)) : Math.min(3.25,Math.max(1.9,rate/.94));
    cadence+=(stepRate-cadence)*-Math.expm1(-16*dt);
    phase+=cadence*dt;
    return feet.map((foot,i)=>{
      const t=(phase+offsets[i])%1;
      let target=foot.plant,lift=0;
      if(t<.42){
        if(!foot.swing){
          const look=(boots?.68:.69)/cadence;
          foot.swing=world(rest[i],x+dx/dt*look,z+dz/dt*look,yaw+Math.max(-.88,Math.min(.88,angle/dt*look)));
        }
        const u=t/.42,h=smooth(smooth(u)),end=foot.swing;
        target={x:target.x+(end.x-target.x)*h,z:target.z+(end.z-target.z)*h,yaw:target.yaw+wrap(end.yaw-target.yaw)*h};
        lift=(boots?.073:i%2?.105:.13)*smooth(4*u*(1-u));
      }else if(foot.swing){target=foot.plant=foot.swing;foot.swing=null;}
      const c=Math.cos(yaw),s=Math.sin(yaw),rx=(target.x-x)/scale,rz=(target.z-z)/scale;
      // Release the loaded diagonal last. A large gap to the incoming
      // stride needs a recovery step, otherwise the sole scrapes sideways.
      const w=boots || turning ? weight : weight+(t<.42?-.5:.5)*weight*(1-weight);
      return {x:-c*rx-s*rz,z:s*rx-c*rz,lift,twist:wrap(yaw-target.yaw),weight:smooth(w)};
    });
  };
}

// Keep the authored footfall clock at speed. Capture each sole as it loads
// and let it travel with the clip again as it peels off.
export function movingTurnSteps(scale,minimumGrip=0) {
  const plants=Array(4).fill(null);
  const tracks=Array.from({length:4},()=>({x:0,z:0,valid:false,clearance:0}));
  let previous=null, grip=0, corner=0;
  return function step(dt,frame,pads,bodyLift){
    const last=previous;previous=frame;
    if(!last || !frame || Math.hypot(frame.x-last.x,frame.z-last.z)>.75){
      for(const t of tracks){t.valid=false;t.clearance=0;}
      plants.fill(null);grip=corner=0;
      return null;
    }
    const delta=frame.yaw-last.yaw;
    const rate=Math.abs(Math.atan2(Math.sin(delta),Math.cos(delta)))/dt;
    corner=Math.max(Math.min(1,rate/2.4),corner*Math.exp(-6*dt));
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
      // A blended stride can sweep a low paw across its new heading
      // before the source clip lifts it. Let that paw unload, then
      // settle it again as its ground speed matches the terrain.
      const sweep=Number.isFinite(speed) ? Math.min(1,Math.max(0,(speed-captureSpeed)/3)) : 0;
      const clear=.083*corner*sweep*sweep*(3-2*sweep);
      t.clearance+=(clear-t.clearance)*-Math.expm1(-(clear>t.clearance?45:26)*dt);
      if(grip<.015 || height>.10){plants[i]=null;return null;}
      if(t.clearance>.004 && t.clearance>height){
        plants[i]=null;
        return {x:p[0],z:p[2],lift:t.clearance,twist:0,weight:1};
      }
      if(height>.058){plants[i]=null;return null;}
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
