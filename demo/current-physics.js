// Water parcels move in world space. Two sparse Boxel projections retain
// pressure over time without paying for a dense 3D field across the valley.
const clamp=x=>Math.min(1,Math.max(0,x));
const ramp=x=>clamp(x)**2*(3-2*clamp(x));
const {sin,cos}=Math;
export function currentPhysics(boxel,floor,impact){
  const parcels=[],fields=[];
  const path=new Float32Array(24*3);
  let cursor=0;
  let clock=0,emitted=0,remainder=0,release=false,landed=false;
  function reset(){
    for(const f of fields)f.free();
    fields.length=parcels.length=0;
    clock=emitted=remainder=0;release=landed=false;
  }
  // Keep pressure in a translating frame so holding a cast across the
  // whole lake doesn't leave a trail of awake cells behind the surfer.
  function pressure([ox,oy,oz]){
    if(!fields.length)for(let i=0;i<2;i++)
      fields.push(boxel.field({spread:.11,fade:.25,events:512}));
    for(const p of parcels){
      p.i=Math.round((p.x-ox)*7);p.j=Math.round((p.y-oy)*7);p.k=Math.round((p.z-oz)*7);
      fields[0].deposit(p.i,p.k,0,.047);
      fields[1].deposit(p.i,p.j,0,.047);
    }
    for(const field of fields){field.step();field.forgetFreed();}
    const [a,b]=fields;
    for(const p of parcels){
      const {i,j,k}=p;
      p.px=12*(a.sample(i-1,k)-a.sample(i+1,k)+b.sample(i-1,j)-b.sample(i+1,j));
      p.py=20*(b.sample(i,j-1)-b.sample(i,j+1));
      p.pz=20*(a.sample(i,k-1)-a.sample(i,k+1));
    }
  }
  // Pairwise cohesion and viscosity in 3D complement Boxel's projected
  // pressure. Equal and opposite impulses preserve the centre of mass.
  function cohere(dt){
    for(let i=0;i<parcels.length;i++){
      const p=parcels[i];
      if(p.hit)continue;
      for(let j=0;j<i;j++){
        const q=parcels[j],x=q.x-p.x,y=q.y-p.y,z=q.z-p.z;
        const d2=x*x+y*y+z*z;
        if(q.hit || d2>=.36*.36 || d2<1e-10)continue;
        const d=Math.sqrt(d2),w=1-d/.36;
        const spring=dt*28*w*(d-.108)/d;
        const viscosity=dt*2.1*w*w;
        const dx=x*spring+(q.vx-p.vx)*viscosity;
        const dy=y*spring+(q.vy-p.vy)*viscosity;
        const dz=z*spring+(q.vz-p.vz)*viscosity;
        p.vx+=dx;p.vy+=dy;p.vz+=dz;
        q.vx-=dx;q.vy-=dy;q.vz-=dz;
      }
    }
  }
  function step(s,dt){
    clock+=dt;
    const {power,source,generated,yaw,aim,fall,carry=0,guide=aim}=s;
    const inlet=carry===1?guide:source.map((x,i)=>x+carry*(guide[i]-x));
    const fx=sin(yaw),fz=-cos(yaw),rx=-fz,rz=fx;
    const ice=power>=3, size=s.scale??1;
    if(s.free && !fall){
      // History in fixed simulation steps, independent of display cadence.
      if(!emitted)for(let i=0;i<path.length;i+=3)path.set(aim,i);
      cursor=(cursor+3)%path.length;
      path.set(aim,cursor);
    }
    if(!fall){
      const count=Math.min(168,Math.ceil(clock*(ice?340:210)));
      while(emitted<count){
        const n=emitted++,side=n%2,angle=n*2.39996;
        const [x,y,z]=inlet;
        const r=(generated?.15:.23)*Math.sqrt((n*.617)%1);
        parcels.push({x:x+r*cos(angle),y:y+.03,z:z+r*sin(angle),vx:0,vy:1.4,vz:0,
          age:0,side,n,u:(n*.618034)%1,v:(n*.41421)%1,px:0,py:0,pz:0});
      }
    }
    // Synchronize the field with the follow-through, including Hail’s staggered volley.
    const throwing=fall>(power===5?.14:ice?0:.078);
    const first=throwing&&!release;
    if(first)release=true;
    // Pressure diffuses at 30 Hz. Hold its gradient across the two
    // integration substeps. Fully frozen parcels no longer need a solve.
    if(!release && (!ice || clock<2.1) && Math.round(clock*60)%2===1)pressure(guide);
    if(!ice && !first)cohere(dt);
    if((power===3||power===4)&&fall>=.12){
      if(fall>=.91)shatter();
      return;
    }
    for(const p of parcels){
      p.age+=dt;
      const {u,v,side}=p;
      // Keep neighbouring water on a common streamline. The inlet
      // recirculates a contiguous section instead of plucking random drops.
      const cycle=(clock*.48+u)%1;
      let feed=0;
      if(power===1){
        feed=ramp((p.age-.55)/.5)*ramp((.16-u)/.16)*(.9+.1*sin(clock*3));
      }else if(!ice){
        feed=ramp((p.age-.55)/.52)*ramp((cycle-.68)/.16)*(1-ramp((cycle-.84)/.16));
      }
      feed*=s.free?0:1-carry;
      const pull=ramp((p.age-(generated?0:.19))/.43)*(1-feed);
      const a=clock*2.55+u*6.283, width=v-.5;
      const wave=clock*2.25, arc=cycle*6.283;
      let lateral=.92*sin(arc)+.21*sin(2*arc+wave)+.14*sin(wave);
      let up=.39*cos(arc)+.19*sin(arc+wave)+width*.34+.13*sin(arc*2-wave);
      let forward=.31*sin(2*arc-wave)+.14*width;
      let centreX=aim[0],centreY=aim[1],centreZ=aim[2];
      if(s.free){
        // The lip tracks the aim while the tail traces the last sweep.
        const delay=(1-u)*22, frame=Math.floor(delay);
        const j=(cursor+path.length-3*frame)%path.length,k=(j+path.length-3)%path.length;
        const lag=delay-frame;
        centreX=path[j]+lag*(path[k]-path[j]);
        centreY=path[j+1]+lag*(path[k+1]-path[j+1]);
        centreZ=path[j+2]+lag*(path[k+2]-path[j+2]);
        // A travelling crest rolls the cross-section of a sheet. The
        // outer edge folds back towards the body as the crest passes.
        const crest=5.7*u-wave, belly=Math.sqrt(4*u*(1-u));
        const roll=.65*sin(crest+.9)+.36*cos(arc)+width*1.74;
        const sheet=width*1.14*belly;
        const lip=ramp((u-.68)/.32);
        lateral=size*(1.61*(u-.5)-.19*lip*lip+.12*cos(crest)+.25*sheet*sin(crest));
        up=size*(.19*sin(crest)+.25*lip-.04+.092*cos(arc)+sheet*cos(roll));
        forward=size*(.19*cos(crest)+sheet*sin(roll)+.094*sin(arc)+.12*lip);
      }
      if(power===1){
        lateral=(u-.5)*2.94;
        const lip=ramp(v);
        up=.24*cos(3.2*u+wave)+width*.94-.24+.12*sin(u*10+wave);
        forward+=.3*lip*lip;
        forward=.31*cos(lateral*1.8)+.09*sin(wave+u*6.28);
      }
      if(power===2){
        const r=.27+.67*v+.07*sin(3*a+wave);
        lateral=r*sin(a);forward=r*cos(a);up=1.46*width-.22+.13*cos(2*a);
      }
      if(power===3){
        const r=1.03*Math.sqrt((p.n+.5)/168);
        lateral=r*sin(u*6.283);forward=r*cos(u*6.283);up=0;
      }
      if(power===4){
        // Overlapping rows, a roughly hewn crest and a thicker foot.
        const column=p.n%14, height=Math.floor(p.n/14)/11;
        lateral=(column-6.5)*.214;
        forward=-.12*lateral*lateral+.046*sin(column*2.1)+(.26-.14*height)*width;
        up=height*(1.56+.34*cos(lateral*4.8)**4+.13*sin(column*4)+.18*height**4*cos(column*3));
      }
      if(power===5){
        const orbit=a+.83*sin(v*24)+clock*(v-.5);
        lateral=(.63+v)*cos(orbit);
        forward=(.42+.53*v)*sin(orbit);
        up=.51+width*1.6+.26*sin(orbit*2+clock);
      }
      if(p.broken)continue;
      if(p.hit && (p.splashAge+=dt)>.075){p.broken=true;continue;}
      // Break the volley into successive sweeps of the casting hand.
      const delay=power===5?.14+.27*v:0;
      if(!release || fall<delay){
        const tx=centreX+rx*lateral+fx*forward;
        const tz=centreZ+rz*lateral+fz*forward;
        const ty=power===3||power===4 ? floor(tx,tz)+.06+up : centreY+up;
        const draw=(1-ramp(p.age/.235))*(generated?0:1)+feed;
        const curl=.13*sin(5*p.age+side*Math.PI);
        const hx=guide[0]+rx*curl,hy=guide[1]+.27*sin(p.age*5),hz=guide[2]+rz*curl;
        const gx=hx+(tx-hx)*pull, gy=hy+(ty-hy)*pull, gz=hz+(tz-hz)*pull;
        const stiff=ice?ramp((p.age-.26)/.48):0;
        const force=s.free?85+100*u:105+stiff*90, drag=s.free?14+4*u:13+stiff*11;
        p.vx+=dt*(force*(gx+(inlet[0]-gx)*draw-p.x)-drag*p.vx+p.px*(1-stiff));
        p.vy+=dt*(force*(gy+(inlet[1]-gy)*draw-p.y)-drag*p.vy+p.py*(1-stiff)-3*(1-stiff));
        p.vz+=dt*(force*(gz+(inlet[2]-gz)*draw-p.z)-drag*p.vz+p.pz*(1-stiff));
        p.ice=stiff;
      }else if(power===3||power===4){
        // Settle the last particles onto the fixed support after the
        // camera stops steering. The collider and the visible slab agree.
        // Frost kicks out along the contact patch as the mass locks.
        if(first && (power===4?p.n<14:p.n>=154))
          impact(p.x,floor(p.x,p.z),p.z,.13,'freeze',power,yaw);
        {
          const snap=-Math.expm1(-18*dt);
          const x=aim[0]+rx*lateral+fx*forward,z=aim[2]+rz*lateral+fz*forward;
          p.x+=(x-p.x)*snap;p.z+=(z-p.z)*snap;
          p.y+=(floor(x,z)+.06+up-p.y)*snap;
          p.ice=1;
        }
        continue;
      }else{
        if(!p.sent){
          p.sent=true;
          const flight=ice?.35+.18*u:s.free?.39+.15*(1-u):.43+.083*u;
          const fan=s.free?lateral*1.12:power===1?lateral*1.24:power===5?lateral*.94:power===2?lateral*.26:lateral*.52;
          const depth=s.free?size*(.62*width+.43*sin(Math.PI*u)):ice?1.65*width:power===1?.34*cos(lateral*2):0;
          p.vx=(s.target[0]+rx*fan+fx*depth-p.x)/flight+.12*p.vx;
          p.vz=(s.target[2]+rz*fan+fz*depth-p.z)/flight+.12*p.vz;
          p.vy=(s.target[1]-p.y)/flight+4.905*flight+.12*p.vy;
        }
        p.vy-=9.81*dt;
      }
      p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt;
      // A fast surf or a sharp camera turn can overtake trailing parcels.
      // Keep the held surface ahead of the muzzle, including free-bend history.
      if(!fall && s.guide){
        const back=(guide[0]-p.x)*fx+(guide[2]-p.z)*fz;
        if(back>.59){p.x+=fx*(back-.59);p.z+=fz*(back-.59);}
      }
      const bed=floor(p.x,p.z);
      if(p.y<bed+.02){
        p.y=bed+.02;
        if(p.sent && ice){
          p.broken=true;
          if(p.n%4===0)impact(p.x,bed,p.z,.28,'hail',power,yaw);
          continue;
        }
        if(p.sent && !p.hit){
          if(!landed){
            landed=true;impact(p.x,bed,p.z,power===1?1.8:1.2*size,null,power,yaw,size);
          }
          if(p.n%8===0)impact(p.x,bed,p.z,.15*size,'splash',power,yaw,size);
          // Divert momentum along the bed, then lift the rim of the splash.
          const theta=6.283*u, speed=1.1+v*2.4;
          p.vx=fx*.9+cos(theta)*speed;
          p.vz=fz*.9+sin(theta)*speed;
          p.vy=1.4+2.6*v;
          p.hit=true;p.splashAge=0;
          continue;
        }
        p.vy=0;
        p.vx*=.72;p.vz*=.72;
      }
    }
  }
  function fracture(p){
    if(!p.broken && p.n%11===0)impact(p.x,p.y,p.z,.19,'shatter');
    p.broken=true;
  }
  function shatter(){for(const p of parcels)fracture(p);}
  function advance(s,dt){
    if(!s.source){if(fields.length||parcels.length)reset();return;}
    remainder+=Math.min(dt,.1);
    while(remainder>=1/60-1e-9){remainder-=1/60;step(s,1/60);}
  }
  return {advance,reset,shatter,parcels,fields};
}
