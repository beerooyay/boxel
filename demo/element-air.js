// Two sparse projections on the ground, at 3 cells/m. Heat supplies buoyancy,
// condensed moisture supplies opacity. Parcels carry both out of the surface
// layer into the valley wind. A busy eruption replaces the oldest wisps.
export function atmosphere(boxel,wind,windAt){
  const heat=boxel.field({spread:.115,fade:.09,events:128});
  const vapor=boxel.field({spread:.084,fade:.055,events:128});
  const wisps=[];
  let debt=0,seed=413;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  function plume(x,y,z,strength,kind){
    const wet=kind!=='smoke',hot=kind!=='mist',low=kind==='evaporation';
    const i=Math.round(x*3),j=Math.round(z*3);
    if(hot)heat.deposit(i,j,1,.78*strength);
    if(wet)vapor.deposit(i,j,1,.92*strength);
    const count=Math.min(10,Math.ceil(strength*(low?2:hot&&wet?6:3)));
    for(let k=0;k<count;k++){
      const a=k*2.4+random(),r=.38*random()*strength;
      if(wisps.length>=136)wisps.shift();
      wisps.push({x:x+Math.sin(a)*r,y:y+.06,z:z+Math.cos(a)*r,
        vx:Math.sin(a)*r*2,vz:Math.cos(a)*r*2,vy:low?.45+.7*random():(hot?.64:.22)+random()*(hot&&wet?2.4:.57),
        age:0,life:(low?.79:hot&&wet?1.16:hot?1.45:.55)*(.76+random()*.67),
        size:(.21+.34*random())*Math.sqrt(strength),kind,steam:0,warm:0});
    }
  }
  function advance(dt,gusts=[]){
    debt+=dt;
    while(debt>=1/30){
      debt-=1/30;
      for(const field of [heat,vapor]){field.step();field.forgetFreed();}
      for(const p of wisps){
        const i=Math.round(p.x*3),j=Math.round(p.z*3);
        p.warm=Math.min(1,heat.sample(i,j));
        p.steam=Math.min(1,vapor.sample(i,j));
      }
    }
    for(let i=wisps.length-1;i>=0;i--){
      const p=wisps[i];
      p.age+=dt;
      if(p.age>p.life){wisps.splice(i,1);continue;}
      const flow=.26+.65*windAt(p.x,p.z),phase=5.8*p.size+4.3*p.age;
      const drag=-Math.expm1(-2.7*dt);
      p.vx+=(flow*wind[0]+.49*Math.sin(phase)-p.vx)*drag;
      p.vz+=(flow*wind[1]+.49*Math.cos(phase)-p.vz)*drag;
      for(const g of gusts){
        const x=(p.x-g.x)/g.r,z=(p.z-g.z)/g.r;
        const push=dt*18*g.force*Math.max(0,1-x*x-z*z);
        p.vx+=push*(x*(1-g.turn)-z*g.turn);
        p.vz+=push*(z*(1-g.turn)+x*g.turn);
        p.vy+=.29*Math.abs(push);
      }
      p.vy+=dt*(2.4*p.warm+.41*p.steam-.73*p.vy);
      p.x+=dt*p.vx;p.y+=dt*p.vy;p.z+=dt*p.vz;
    }
  }
  return {wisps,plume,advance,heat,vapor,free(){heat.free();vapor.free();}};
}

// Small material picked up by the same gusts that move the blades. Keep
// particles in world space so steering leaves a wake and release never
// teleports the suspended material to the destination.
export function windDebris(bed,level,tread,wind,windAt,limit=320){
  const motes=[];
  let seed=1769,credit=0;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  function lift(g){
    const phase=random()*6.283,arm=(.09+.72*Math.sqrt(random()))*g.r;
    const x=g.x+arm*Math.cos(phase),z=g.z+arm*Math.sin(phase);
    const ground=bed(x,z),water=level(x,z),wet=water>ground;
    const bare=!wet&&(ground-water<.19 || tread(x,z)>.17);
    const pick=random();
    const kind=wet?(pick<.22?'spindrift':'drop'):pick<(bare?.83:.17)?'dust':pick<.65?'blade':'leaf';
    const size=random(),light=kind==='dust'||kind==='spindrift',drop=kind==='drop';
    const radius=drop?.007+.014*size:wet?.072+.168*size:light?.062+.114*size:
      kind==='blade'?.033+.066*size:.028+.054*size;
    const spin=(random()-.5)*15,spinAngle=random()*6.283;
    const strength=Math.min(1,Math.abs(g.force));
    const loft=Math.min(4,.5+g.lift*.65+g.r*.19);
    motes.push({x,y:Math.max(ground,water)+.038,z,kind,radius,spin,spinAngle,
      age:0,life:(drop?.69:light?.91:1.48)*(.68+.62*random()),
      vx:0,vz:0,vy:(drop?1.38:wet?1.16:light?.68:1.55)*(.44+random())*strength*Math.sqrt(loft),
      drift:windAt(x,z),flutter:phase,light,drop});
  }
  function advance(dt,gusts){
    if(!gusts.length)credit=0;
    for(const g of gusts){
      credit+=dt*Math.abs(g.force)*Math.min(290,76+42*g.r);
      while(credit>=1){
        if(motes.length<limit)lift(g);
        credit--;
      }
    }
    for(let i=motes.length-1;i>=0;i--){
      const m=motes[i];
      m.age+=dt;
      let vx=wind[0]*m.drift,vz=wind[1]*m.drift,lift=0;
      for(const g of gusts){
        const x=(m.x-g.x)/g.r,z=(m.z-g.z)/g.r,d=x*x+z*z;
        if(d>=1)continue;
        // Neighbouring leaves roll together through moving eddies, then
        // peel out at different heights. Flutter only adds fine motion.
        const wave=6*(x+z)+g.age*4.3-(m.y-g.base)*1.7;
        const roll=Math.sin(wave+.7*Math.cos(8*z-g.age*3));
        const strength=(1-d)*g.force,swirl=(12+3*roll)*g.turn,radial=8*(1-g.turn)+3*roll;
        const forward=5*Math.max(0,1-2*g.turn);
        vx+=strength*(radial*x-swirl*z+forward*Math.sin(g.heading));
        vz+=strength*(radial*z+swirl*x-forward*Math.cos(g.heading));
        lift+=Math.abs(strength)*(1+.44*Math.cos(wave))*Math.min(4,g.lift+.28*g.r);
      }
      const phase=m.flutter+m.age*7;
      const drag=-Math.expm1(-dt*(m.drop?5:8));
      m.vx+=drag*(vx+.55*Math.cos(phase)-m.vx);
      m.vz+=drag*(vz+.5*Math.sin(phase*1.3)-m.vz);
      m.vy+=dt*(m.drop?-8.6+lift*2.1:
        lift*(m.light?1.75:3.3)+Math.sin(phase)*1.34-(m.light?1.5:3.45)-m.vy*2.1);
      m.spinAngle+=dt*(m.spin+2*lift);
      m.x+=dt*m.vx;m.z+=dt*m.vz;m.y+=dt*m.vy;
      if(m.age>=m.life || m.y<Math.max(level(m.x,m.z),bed(m.x,m.z))){
        motes[i]=motes[motes.length-1];motes.pop();
      }
    }
  }
  return {motes,advance};
}
