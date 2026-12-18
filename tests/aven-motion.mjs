import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {primaryAnimal} from '../demo/animal-catalog.js';
import {loadPlayerAnimal} from '../demo/fox.js';
import {advanceFlight, followFlightHeight, requestJump, JUMP_HEIGHT} from '../demo/fox-motion.js';

const basis=[1,0,0,0,1,0,0,0,1];
async function actor(t) {
  t.mock.method(globalThis,'fetch', async url=>new Response(await readFile(url)));
  const animal=await loadPlayerAnimal(new Proxy({},{get:()=>()=>{}}),{},primaryAnimal);
  t.after(()=>animal.dispose());
  return animal;
}

test('Aven drives the start and stop steps from the same speed ramp as ground travel',async t=>{
  const a=await actor(t), dt=1/60;
  let speed=0;
  function stride(target) {
    speed=a.walk.speed(dt,target,true,speed);
    a.advance(dt,speed*dt,false,0,-1,false,false,0);
    return speed*dt;
  }
  for(const [target,clip,finish] of [[a.walkSpeed,'Walk_Start','Walk'],[0,'Walk_Stop','Idle']]){
    let travel=stride(target), frames=1;
    assert.equal(a.clip,clip);
    while(a.clip===clip && frames<150){travel+=stride(target);frames++;}
    assert.ok(frames>12 && frames<28,clip+' responds in under half a second');
    if(target)assert.ok(Math.abs(travel-.52*a.bodyScale)<.03,'the first step carries half the scaled walk stride');
    else assert.ok(travel>.18 && travel<.27,'braking shortens the closing step');
    for(let i=0;i<40;i++)stride(target);
    assert.equal(a.clip,finish);
  }
});

test('Aven responds in the first tenth of a second and can brake a tapped step',async t=>{
  const a=await actor(t),dt=1/60;
  let speed=0;
  for(let i=0;i<6;i++)speed=a.walk.speed(dt,a.walkSpeed,true,speed);
  assert.ok(speed>=a.walkSpeed*.6);
  const release=a.walk.speed(dt,0,true,speed,false);
  assert.ok(release<=speed && speed-release<.16);
});

test('Aven accelerates as steering restores the forward target during the first step',async t=>{
  const a=await actor(t), dt=1/60;
  let speed=a.walk.speed(dt,.12,true,0,true);
  assert.equal(a.walk.ramp.clip,'Walk_Start');
  for(let i=0;i<9;i++)speed=a.walk.speed(dt,a.walkSpeed,true,speed,true);
  assert.ok(speed>=a.walkSpeed*.9,speed);
});

test('Aven reaches farther and rolls through a stable support interval at walk and trot', async t=>{
  const a=await actor(t), frames=120;
  for(const [clip,speed,cycle,minForeSweep] of [['Walk', a.walkSpeed,1.04,.74],['Trot',2.06,1.44,.80]]){
    const dt=cycle*a.bodyScale/(speed*frames), distance=speed*dt;
    // Advance through the start or gait morph before measuring two full cycles.
    for(let i=0;i<5*frames;i++) a.advance(dt,distance,true,0,-1,false,false,0);
    const track=[[],[]];
    for(let i=0;i<=2*frames;i++){
      a.advance(dt,distance,true,0,-1,false,false,0);
      assert.equal(a.clip,clip);
      const {paws}=a.sampleGroundShadow(0,0,0,basis);
      for(const [index,paw] of [1,3].entries()) track[index].push({z:paws[paw*4+1], y:paws[paw*4+2]});
    }
    for(const paw of track){
      const z=paw.map(sample=>sample.z);
      assert(Math.max(...z)-Math.min(...z)>minForeSweep*a.bodyScale,clip+' forepaw sweep');
      let stable=0, longest=0, planted=0, longestPlant=0;
      for(let i=0;i<frames;i++){
        assert(Math.abs(z[i]-z[i+frames])<.0001,clip+' repeats at the requested distance');
      }
      for(let i=1;i<z.length;i++){
        const worldSpeed=Math.abs(distance+z[i]-z[i-1])/dt;
        stable=worldSpeed<.04 ? stable+1 : 0;
        planted=stable && Math.abs(paw[i].y)<.006 ? planted+1 : 0;
        longestPlant=Math.max(longestPlant,planted);
        longest=Math.max(longest,stable);
      }
      assert(longest>=frames*.23,clip+' matches the ground speed through stance');
      assert(longestPlant>=frames*.10,clip+' holds the sampled sole within 6 mm of ground');
    }
  }
});

test('Aven changes footfall sequence, bounds at full speed and keeps ground penetration within a pad',async t=>{
  const a=await actor(t);
  for(const [speed,final] of [[.7,'Walk'],[2.06,'Trot'],[.8,'Walk'],[2.58,'Canter'],[4.2,'Bound']]){
    const high=[0,0,0,0], low=[1,1,1,1];
    for(let i=0;i<280;i++){
      a.advance(1/60,speed/60,true,0,-1,false,false,0);
      if(i>170){
        const {paws}=a.sampleGroundShadow(0,0,0,basis);
        for(let j=0;j<4;j++){
          high[j]=Math.max(high[j],paws[j*4+2]);
          low[j]=Math.min(low[j],paws[j*4+2]);
        }
      }
    }
    assert.equal(a.clip,final);
    for(let i=0;i<4;i++){
      assert.ok(low[i]>=-.0041 && low[i]<.015,final+' sole contacts');
      assert.ok(high[i]>.075,final+' clears each swinging paw');
    }
  }
  a.advance(1/60,.02,true,0,-1,false,false,0,0,0,0,-1,{active:true,lean:0,dig:0,water:true,speed:3});
  assert.equal(a.gait,'Slide');
  a.advance(1/60,.02,true,0,-1,true,false,.25);
  assert.equal(a.clip,'Swim');
});

test('both forepaws reach the ground in canter without losing their swing',async t=>{
  const a=await actor(t), dt=1/120, speed=2.58;
  const min=[Infinity,Infinity], max=[-Infinity,-Infinity];
  for(let i=0;i<720;i++){
    a.advance(dt,dt*speed,true,0,-1,false,false,0);
    if(i<360)continue;
    assert.equal(a.clip,'Canter');
    const {paws}=a.sampleGroundShadow(0,0,0,basis);
    for(const [side,index] of [1,3].entries()){
      min[side]=Math.min(min[side],paws[index*4+2]);
      max[side]=Math.max(max[side],paws[index*4+2]);
    }
  }
  for(let side=0;side<2;side++){
    assert.ok(min[side]<.006 && min[side]>=-.0041,'forepaw reaches support: '+min[side]);
    assert.ok(max[side]>.075,'forepaw clears during swing: '+max[side]);
  }
});

test('Aven keeps his bound cycle matched to full sprint travel',async t=>{
  const a=await actor(t), speed=4.2, stride=1.96*a.bodyScale, frames=150;
  const dt=stride/(speed*frames), distance=speed*dt;
  for(let i=0;i<frames*5;i++)a.advance(dt,distance,true,0,-1,false,false,0);
  const first=[];
  for(let i=0;i<frames*2;i++){
    a.advance(dt,distance,true,0,-1,false,false,0);
    assert.equal(a.clip,'Bound');
    const {paws}=a.sampleGroundShadow(0,0,0,basis);
    const heights=[0,1,2,3].map(paw=>paws[paw*4+2]);
    if(i<frames)first.push(heights);
    else for(let paw=0;paw<4;paw++)
      assert.ok(Math.abs(heights[paw]-first[i-frames][paw])<.001,'bound repeats over one stride');
  }
});

test('the bound has distinct hind and fore landings without an extra forepaw tap',async t=>{
  const a=await actor(t), speed=4.2, frames=240, dt=1.96*a.bodyScale/(speed*frames);
  for(let i=0;i<frames*6;i++)a.advance(dt,dt*speed,true,0,-1,false,false,0);
  const heights=[];
  for(let i=0;i<frames;i++){
    a.advance(dt,dt*speed,true,0,-1,false,false,0);
    const {paws}=a.sampleGroundShadow(0,0,0,basis);
    heights.push([0,1,2,3].map(paw=>paws[4*paw+2]));
  }
  const lands=[0,1,2,3].map(paw=>{
    const events=[];
    for(let i=0;i<frames;i++){
      if(heights[i][paw]<.025 && heights[(i+frames-1)%frames][paw]>=.025)events.push(i);
    }
    assert.equal(events.length,1,'one landing per paw: '+paw);
    return events[0];
  });
  const lag=paw=>((lands[paw]-lands[0]+frames)%frames)/frames;
  assert.ok(lag(2)>.05 && lag(2)<lag(1),'right hind follows left hind');
  assert.ok(lag(1)<lag(3),'left fore follows the hind pair and leads the right fore');
  assert.ok(lag(3)-lag(1)>.05 && lag(3)-lag(1)<.20,'forepaw touchdowns are staggered');
});

test('each paw takes one supporting step per fast gait cycle without a ground scrape',async t=>{
  const a=await actor(t), frames=240;
  for(const [clip,speed,stride] of [['Trot',2.06,1.44],['Canter',2.58,1.65],['Bound',4.2,1.96]]){
    const dt=stride*a.bodyScale/speed/frames, distance=speed*dt;
    for(let i=0;i<frames*6;i++)a.advance(dt,distance,true,0,-1,false,false,0);
    const track=[];
    for(let i=0;i<=frames;i++){
      a.advance(dt,distance,true,0,-1,false,false,0);
      assert.equal(a.clip,clip);
      track.push(a.sampleGroundShadow(0,0,i*distance,basis).paws.slice());
    }
    for(let paw=0;paw<4;paw++){
      let touches=0;
      for(let i=1;i<track.length;i++){
        const z=paw*4+1, y=z+1;
        const before=track[i-1][y]<.022, near=track[i][y]<.022;
        if(near && !before)touches++;
        if(near && before){
          const motion=Math.abs(track[i][z]-track[i-1][z])/dt;
          assert.ok(motion<3,`${clip} paw ${paw} sweeps near ground at ${motion} m/s`);
        }
      }
      assert.equal(touches,1,`${clip} paw ${paw} has one contact interval`);
    }
  }
});

test('Aven leaves idle, changes speed and brakes through moving gaits',async t=>{
  const a=await actor(t),dt=1/60;
  let speed=0;
  const run=(target,seconds,turning=0)=>{
    const gaits=new Set();
    for(let i=0;i<seconds/dt;i++){
      const next=a.walk.speed(dt,target,true,speed);
      // Start/stop curves and running acceleration all keep the movement speed continuous.
      assert.ok(Math.abs(next-speed)<=13*dt+1e-6,`speed changed from ${speed} to ${next}`);
      speed=next;
      a.advance(dt,dt*speed,target>2,turning,-1,false,false,0);
      gaits.add(a.clip);
    }
    return [...gaits];
  };
  assert.deepEqual(run(4.2,2),['Walk_Start','Trot','Canter','Bound']);
  assert.deepEqual(run(4.2,1,.3),['Bound']);
  assert.deepEqual(run(a.walkSpeed,1.5),['Bound','Canter','Trot','Walk']);
  assert.deepEqual(run(a.walkSpeed,1,-.32),['Walk']);
  assert.deepEqual(run(4.2,1.3),['Walk','Trot','Canter','Bound']);
  const stop=run(0,2);
  assert.equal(stop[0],'Bound');
  assert.ok(stop.includes('Walk_Stop'));
  assert.equal(stop.at(-1),'Idle');
});

test('Aven carries his forepaws into a sprint from across the walk cycle',async t=>{
  const a=await actor(t), dt=1/120;
  const strideResponse=-Math.expm1(-10*dt);
  for(let offset=0;offset<24;offset++){
    a.walk.reset();
    // Settle at idle before asking for a fresh walk at each offset.
    for(let i=0;i<120;i++)a.advance(dt,0,false,0,-1,false,false,0);
    let speed=0, travel=0;
    function step(target){
      const goal=a.walk.speed(dt,target,true,speed,true);
      const distance=goal*dt+(speed-goal)*strideResponse/10;
      speed+=(goal-speed)*strideResponse;
      travel+=distance;
      a.advance(dt,distance,target>2,0,-1,false,false,0,0,0,0,-1,null,speed);
      const {paws}=a.sampleGroundShadow(0,0,travel,basis);
      return [paws[5],paws[6],paws[13],paws[14]];
    }
    let prior;
    for(let i=0;i<360+offset*4;i++)prior=step(a.walkSpeed);
    assert.equal(a.clip,'Walk');
    const switches=[];
    let clip=a.clip, drift=null, frames=0;
    for(let i=0;i<120;i++){
      const feet=step(4.2);
      if(a.clip!==clip){
        clip=a.clip;
        switches.push(clip);
        drift=[0,0];
        frames=0;
      }
      if(drift && frames++<21){
        for(let paw=0;paw<2;paw++){
          const z=2*paw, y=z+1;
          if(feet[y]<.03 && feet[y]>-.01)drift[paw]+=Math.max(0,prior[z]-feet[z]);
          assert.ok(drift[paw]<.065,`forepaw ${paw} slid back ${drift[paw]} m into ${clip} at walk offset ${offset}`);
        }
      }
      prior=feet;
    }
    assert.deepEqual(switches,['Trot','Canter','Bound']);
  }
});

test('release launches the collision body once, and landing owns the end of the airborne pose',async t=>{
  const a=await actor(t);
  for(const [mode,fps] of [['tap',30],['hold',120],['bound',60],['boundHold',60]]){
    const dt=1/fps,p={grounded:true,y:0,vy:0,flight:0},seen=new Set();
    const running=mode.startsWith('bound'), charge=mode==='hold'||mode==='boundHold';
    const speed=running?3.1:0;
    for(let i=0;i<2*fps;i++)a.advance(dt,dt*speed,true,0,-1,false,false,0);
    a.beginJump();
    let launches=0,peak=0;
    for(let i=0;i<5*fps;i++){
      const held=charge && i/fps<1.05;
      const ratio=a.jump.step(dt,held);
      if(ratio){assert.ok(!held);assert.ok(requestJump(p,ratio));launches++;}
      if(!p.grounded)advanceFlight(p,0,dt);
      peak=Math.max(peak,p.y);
      a.advance(dt,dt*speed,true,0,p.grounded?-1:.24+.7*p.flight/p.flightDuration,false,false,0);
      seen.add(a.clip);
      if(held)assert.ok(p.grounded);
    }
    assert.equal(launches,1);
    assert.ok(Math.abs(peak-JUMP_HEIGHT*(charge?.50/.38:1))<.01);
    assert.ok(seen.has(running?'Gallop_Leap':charge?'Jump_Launch_Far':'Jump_Launch'));
    if(!running)assert.ok(seen.has('Jump_Start'));
    if(charge && !running)assert.ok(seen.has('Jump_Hold'));
    assert.equal(a.clip,running?'Bound':'Idle');
  }
  a.beginJump();
  a.jump.step(.05,true);
  a.advance(.05,0,false,0,-1,true,false,.5);
  assert.equal(a.clip,'Swim');
  assert.equal(a.jump.pending,false);
});


test('Aven braces on the forepaws and leaves the hind toes down through the spring',async t=>{
  for(const mode of ['tap','hold','running']){
    await t.test(mode,async sub=>{
      const a=await actor(sub), dt=1/120, speed=mode==='running'?4.2:0;
      const p={grounded:true,y:0,vy:0,flight:0};
      for(let i=0;i<253;i++)a.advance(dt,speed*dt,true,0,-1,false,false,0);
      a.beginJump();
      const frames=[];
      for(let i=0;i<180;i++){
        const launch=a.jump.step(dt,mode==='hold' && i*dt<.85);
        if(launch){
          assert.ok(requestJump(p,launch));
          advanceFlight(p,0,dt);
        }
        const flight=launch ? .24+.7*p.flight/p.flightDuration : -1;
        a.advance(dt,speed*dt,true,0,flight,false,false,0);
        const {paws}=a.sampleGroundShadow(0,p.y,i*dt*speed,basis);
        frames.push({paws:paws.slice(),y:p.y});
        if(launch)break;
      }
      assert.ok(p.y>0,'launch occurs');
      const airborne=frames.at(-1);
      const grounded=frames.slice(0,-1), push=grounded.slice(-5);
      assert.ok(grounded.slice(-30,-5).some(({paws})=>paws[6]<.04 && paws[14]<.04),
        'both front soles brace during the approach');
      // The previous .90-scale rig cleared 7 cm. Preserve the same
      // angular separation while checking rear contact in world metres.
      const clearance=.07*a.bodyScale/.90;
      assert.ok(push.every(({paws})=>paws[6]>clearance && paws[14]>clearance),
        'the front paws lift before the rear release');
      for(const paw of [0,2]){
        const heights=push.map(({paws})=>paws[4*paw+2]);
        const positions=push.map(({paws})=>paws[4*paw+1]);
        assert.ok(Math.max(...heights)<.021,'each rear sole stays down through the push');
        assert.ok(Math.max(...positions)-Math.min(...positions)<.008,'the planted hind paw holds its spot');
        assert.ok(Math.abs((airborne.paws[4*paw+2]-airborne.y)-heights.at(-1))<.035,
          'the rear sole follows the collision body off the ground without a pose pop');
      }
    });
  }
});

test('Aven carries each sprint footfall into the jump with a stable rear plant',async t=>{
  const a=await actor(t), dt=1/120;
  for(const [speed,samples] of [[4.2,24],[3.15,12]]){
    const distance=speed*dt;
    for(let offset=0;offset<samples;offset++){
      a.jump.reset();
      // Cover the stride from both hind and fore contacts, including suspension.
      const frames=360+Math.round(offset/samples*1.96/distance);
      for(let i=0;i<frames;i++)a.advance(dt,distance,true,0,-1,false,false,0);
      assert.equal(a.clip,'Bound');
      let launch=0,i=0;
      const track=[a.sampleGroundShadow(0,0,0,basis).paws.slice()];
      a.beginJump();
      assert.ok(a.jump.pending && !a.jump.crouching,'running input keeps momentum');
      for(;i<54;i++){
        launch=a.jump.step(dt,false);
        if(launch)break;
        a.advance(dt,distance,true,0,-1,false,false,0);
        assert.equal(a.clip,'Gallop_Leap','the leap starts reacting on the first update');
        track.push(a.sampleGroundShadow(0,0,(i+1)*distance,basis).paws.slice());
      }
      const context=`${speed} m/s from stride offset ${offset}`;
      assert.equal(launch,1,'takes off '+context);
      assert.ok(i*dt<(speed===4.2?.35:.42),'bounded anticipation '+context);
      assert.ok(track.slice(1,-5).some(p=>p[6]<.045 && p[14]<.045),'forepaw brace '+context);
      for(let paw=0;paw<4;paw++){
        const y=4*paw+2, z=y-1;
        let backward=0;
        for(let j=1;j<track.length;j++){
          const prev=track[j-1], next=track[j];
          if(Math.min(prev[y],next[y])<.025)backward+=Math.max(0,prev[z]-next[z]);
        }
        assert.ok(backward<.06,`paw ${paw} slides back ${backward} m at ${context}`);
        if(paw%2===0){
          const support=track.slice(-12);
          const depths=support.map(sole=>sole[z]);
          assert.ok(support.every(sole=>sole[y]<.022),'rear support '+context);
          assert.ok(Math.max(...depths)-Math.min(...depths)<.045,'rear plant holds during drive '+context);
        }
      }
    }
  }
});

test('the chase camera follows charged flight from takeoff through a level or elevated landing',()=>{
  for (const fps of [30,60,120]) for(const landing of [0,1.7]){
    const dt=1/fps, p={grounded:true,y:0,vy:0,flight:0};
    let height=0;
    requestJump(p,.50/.38);
    while(!p.grounded){
      advanceFlight(p,landing && p.vy<0?landing:0,dt);
      if(p.grounded)break;
      const previous=height;
      height=followFlightHeight(previous,p.y,p.vy,dt);
      assert.ok(Math.abs(height-p.y)<.23,'keeps the silhouette in the chase frame');
      assert.ok(Math.abs(height-previous)<12*dt,'camera moves continuously');
    }
    assert.ok(Math.abs(height-landing)<.55,'the camera reaches the landing with the body');
  }
});

test('both hind paws alternate ground support through a left or right pivot',async t=>{
  const dt=1/60;
  for(const sign of [-1,1]){
    const a=await actor(t);
    let yaw=0;
    function sample(rate){
      yaw+=rate*dt;
      const c=Math.cos(yaw),s=Math.sin(yaw);
      a.advance(dt,Math.abs(rate)*dt*.33,false,sign*.36,-1,false,false,0,0,0,0,-1,null,0,{x:0,z:0,yaw});
      return Array.from(a.sampleGroundShadow(0,0,0,[-c,0,-s,0,1,0,s,0,-c]).paws);
    }
    for(let i=0;i<30;i++)sample(0);
    const frames=Array.from({length:72},()=>sample(sign*2.65));
    for(const j of [0,8]){
      let plants=0,wasLifted=false,still=0;
      for(let i=1;i<frames.length;i++){
        const p=frames[i],last=frames[i-1];
        if(p[j+2]>.065)wasLifted=true;
        if(p[j+2]<.018 && last[j+2]<.018){
          if(wasLifted){plants++;wasLifted=false;}
          if(Math.hypot(p[j]-last[j],p[j+1]-last[j+1])<.002)still++;
        }
      }
      assert.ok(plants>=2 && still>18,`hind paw ${j/4}, turn ${sign}: ${plants} replants, ${still} stable frames`);
    }
    assert.ok(frames.some(p=>p[2]>.06 && p[10]<.018));
    assert.ok(frames.some(p=>p[10]>.06 && p[2]<.018));
  }
});

test('a curved walk keeps the hind toes clear through the forward swing',async t=>{
  const a=await actor(t), dt=1/60;
  let yaw=0,x=0,z=0,speed=0;
  const step=rate=>{
    yaw+=rate*dt;
    const c=Math.cos(yaw),s=Math.sin(yaw);
    speed=a.walk.speed(dt,a.walkSpeed,true,speed);
    x+=s*speed*dt;z-=c*speed*dt;
    a.advance(dt,speed*dt,false,rate*.1,-1,false,false,0,0,0,0,-1,null,speed,{x,z,yaw});
    return Array.from(a.sampleGroundShadow(x,0,z,[-c,0,-s,0,1,0,s,0,-c]).paws);
  };
  for(let i=0;i<90;i++)step(0);
  for(const sign of [-1,1]){
    const frames=Array.from({length:120},(_,i)=>step(sign*(i%4===0?.95:.62)));
    for(const j of [0,8]){
      const travel=[];
      for(let i=1;i<frames.length;i++){
        const p=frames[i],q=frames[i-1];
        if(Math.max(p[j+2],q[j+2])<.024)travel.push(Math.hypot(p[j]-q[j],p[j+1]-q[j+1]));
      }
      assert.ok(travel.length>50,'hind paw bears weight for at least half a stride');
      assert.ok(Math.max(...travel)<.055,'low hind toe swept '+Math.max(...travel)+' metres in one frame');
    }
  }
});

test('uneven support raises the loaded paw independently and releases into swimming',async t=>{
  const a=await actor(t),dt=1/60;
  for(let i=0;i<45;i++)a.advance(dt,0,false,0,-1,false,false,0);
  const pads=()=>a.sampleGroundShadow(0,0,0,basis).paws.slice();
  const start=pads();
  a.fitTerrain(0,0,0,basis,(x,z)=>Math.hypot(x-start[4],z-start[5])<.04?.045:0,dt);
  const after=pads();
  assert.ok(after[6]>start[6]+.006);
  assert.ok(Math.abs(after[14]-start[14])<.003);
  for(let i=0;i<30;i++)a.advance(dt,.02,false,0,-1,true,false,i/30);
  assert.ok(pads().every(Number.isFinite));
  assert.equal(a.gait,'Swim');
});
