import test from 'node:test';
import assert from 'node:assert/strict';
import {explorerMotion} from '../demo/explorer.js';
import {readFileSync} from 'node:fs';
import {readGolem,appearance} from '../demo/sojourn.js';
import {playableById,playableAnimals} from '../demo/animal-catalog.js';

const basis=[1,0,0,0,1,0,0,0,1];
const body=readFileSync(new URL('../demo/sojourn/body.bin',import.meta.url));
const golem=readGolem(body.buffer.slice(body.byteOffset,body.byteOffset+body.byteLength));
test('Sojourn has an authored skinned mesh with valid palette indices',()=>{
  assert.ok(playableById('Human').human);
  assert.equal(playableById('Human'),playableById('Sojourn'));
  assert.equal(playableAnimals.length,4);
  const {arrays:[pos,n,weights,joints,,,uv,offset],indices,bind}=golem;
  assert.equal(indices.length,9040*3);
  assert.equal(bind.length,20);
  assert.ok(bind.every(m=>m.every(Number.isFinite)));
  assert.ok(uv.every(t=>t>=0 && t<=1));
  assert.ok(offset.some(v=>v>.03) && offset.every(v=>Math.abs(v)<.1));
  assert.ok(pos.length/3<65536 && pos.every(Number.isFinite));
  assert.ok(indices.every(i=>i<pos.length/3));
  assert.ok(n.every(Number.isFinite));
  const count=explorerMotion().m.length;
  assert.ok(joints.every(j=>j<count));
  const spans=new Set();
  for(let i=0;i<weights.length;i+=4){
    assert.ok(Math.abs(weights[i]+weights[i+1]+weights[i+2]+weights[i+3]-1)<1e-6);
    if(weights[i] && weights[i+1])spans.add(joints[i]+'-'+joints[i+1]);
  }
  assert.ok(spans.has('15-16') && spans.has('16-18') && spans.has('17-2'));
  assert.equal(weights.length,pos.length/3*4);
});

test('both golem feet fit the terrain and toe-roll contacts',()=>{
  const {bind,arrays:[pos,,,joints]}=golem;
  for(const index of [5,11]){
    const b=bind[index], y=[], z=[];
    for(let i=0;i<pos.length/3;i++)if(joints[i*4]===index){
      const at=k=>pos[i*3]*b[k]+pos[i*3+1]*b[k+4]+pos[i*3+2]*b[k+8]+b[k+12];
      y.push(at(1));z.push(at(2));
    }
    assert.ok(Math.abs(Math.min(...y)+.091)<.001);
    assert.ok(Math.abs(Math.min(...z)+.09)<.005);
    assert.ok(Math.abs(Math.max(...z)-.19)<.005);
  }
});

test('appearance is bounded, round trips and recovers from stale saves',()=>{
  const setting={stone:5,colour:'#C8aE42',growth:175,glow:0};
  assert.deepEqual(appearance(JSON.parse(JSON.stringify(setting))),setting);
  assert.deepEqual(appearance(null),appearance());
  assert.deepEqual(appearance({stone:'../file',colour:'red',growth:-10,glow:NaN}),{...appearance(),growth:40});
  for(const name of ['relief',...Array.from({length:5},(_,i)=>'stone-'+(i+1))]){
    const bytes=readFileSync(new URL('../demo/sojourn/'+name+'.webp',import.meta.url));
    assert.equal(bytes.toString('ascii',8,12),'WEBP');
  }
});

for(const speed of [1.68,4.45])test('explorer stance at '+speed+' m/s holds both boots in turn',()=>{
  const a=explorerMotion(),dt=1/60,contacts=[0,0];
  let prev;
  for(let i=0;i<260;i++){
    const z=i*dt*speed;
    a.advance(dt,speed*dt,speed>2,0,-1,false,false,0,0,0,0,-1,null,speed,{x:0,z:-z,yaw:0});
    const pads=a.sampleGroundShadow(0,0,z,basis).paws.slice();
    for(const k of [0,4])if(i>100 && pads[k+2]<.002 && prev[k+2]<.002){
      assert.ok(Math.abs(pads[k+1]-prev[k+1])<.012);
      contacts[k/4]++;
    }
    assert.ok(pads[3]>0 && pads[7]>0 && !pads[11] && !pads[15]);
    prev=pads;
  }
  assert.ok(contacts.every(n=>n>18));
});

test('takeoff, landing, surf and stroke preserve leg lengths and flex under load',()=>{
  const a=explorerMotion(),standing=a.m[0][13],dt=1/60;
  const step=(phase,ride,swim,load=0)=>{
    a.advance(dt,.04,true,.18,phase,swim,false,0,0,0,load,-1,ride);
    assert.ok(a.matrices.every(Number.isFinite));
    for(const i of [3,4,9,10]){
      const length=Math.hypot(...[12,13,14].map(k=>a.m[i][k]-a.m[i+1][k]));
      assert.ok(Math.abs(length-.411)<1e-5);
    }
  };
  for(let i=0;i<55;i++)step(.24+.7*i/55,null,false);
  for(let i=0;i<5;i++)step(-1,null,false,1);
  assert.ok(a.m[0][13]<standing-.10);
  for(let i=0;i<55;i++)step(-1,{active:true,lean:.5,water:true},false);
  assert.ok(a.m[0][13]<standing-.19);
  assert.ok(Math.abs(a.m[5][14]-a.m[11][14])>.48);
  for(let i=0;i<55;i++)step(-1,null,true);
  assert.equal(a.gait,'Swim');
});

test('low recovery follows the water and the helmet turns to breathe at different frame rates',()=>{
  for(const hz of [30,60,120]){
    const a=explorerMotion();
    const yaw=[],neck=[],elbows=[],wrists=[];
    for(let i=0;i<5*hz;i++){
      a.advance(1/hz,1.3/hz,false,0,-1,true,false,0);
      if(i<hz)continue;
      yaw.push(Math.atan2(a.m[2][8],a.m[2][10]));
      neck.push(a.m[2][13]);
      for(const j of [7,13]){
        elbows.push(a.m[j][13]-1.09);
        wrists.push(a.m[j+1][13]-1.09);
      }
    }
    assert.ok(Math.max(...yaw)-Math.min(...yaw)>.30);
    assert.ok(Math.max(...neck)-Math.min(...neck)>.04);
    assert.ok(Math.max(...elbows)<.14 && Math.max(...elbows)>.06);
    assert.ok(Math.max(...wrists)<.05 && Math.min(...wrists)<-.20);
  }
});

test('walking retains the original stride and sprinting absorbs the stride',()=>{
  for(const speed of [1.68,4.45]){
    const a=explorerMotion(),dt=1/120,walking=speed<2;
    let maxRise=0,maxArm=-Infinity,total=0,count=0;
    for(let i=0;i<480;i++){
      const height=a.m[0][13],z=i*speed*dt;
      a.advance(dt,speed*dt,!walking,0,-1,false,false,0,0,0,0,-1,null,speed,{x:0,z:-z,yaw:0});
      if(i<120)continue;
      maxRise=Math.max(maxRise,Math.abs(a.m[0][13]-height));
      const pads=a.sampleGroundShadow(0,0,z,basis).paws;
      for(const j of [3,9]){
        const arm=a.m[j+3];
        maxArm=Math.max(maxArm,Math.atan2(arm[6],-arm[5]));
        if(pads[j===3?2:6]>.002)continue;
        const thigh=a.m[j],shin=a.m[j+1];
        total+=Math.acos(thigh[4]*shin[4]+thigh[5]*shin[5]+thigh[6]*shin[6]);
        count++;
      }
    }
    const flex=total/count*180/Math.PI;
    assert.ok(walking ? flex>28 && flex<33 : flex>32 && flex<52);
    assert.ok(maxRise<(walking ? .008 : .011));
    if(walking)assert.ok(maxArm>.50 && maxArm<.56);
  }
});

test('sprint rolls through a stationary toe and counter-rotates the jacket',()=>{
  for(const hz of [30,60,120]){
    const a=explorerMotion(),dt=1/hz,v=4.45;
    const prev=[null,null],roll=[0,0],twist=[0,0];
    for(let i=0;i<4*hz;i++){
      const z=v*i*dt;
      a.advance(dt,v*dt,true,0,-1,false,false,0,0,0,0,-1,null,v,{x:0,z:-z,yaw:0});
      a.fitTerrain(0,0,z,basis,()=>0,dt);
      if(i<hz)continue;
      const [hips,chest]=a.m;
      if(Math.abs(hips[2])>.14 && chest[2]*hips[2]<0){
        const direction=Math.sign(hips[2]);
        if(direction*a.m[15][2]>direction*a.m[16][2] &&
           direction*a.m[16][2]>direction*chest[2])twist[direction>0?0:1]++;
      }
      for(let k=0;k<2;k++){
        const boot=a.m[5+k*6];
        const height=boot[13]-.091*boot[5]+.19*boot[9];
        const toe=z+boot[14]-.091*boot[6]+.19*boot[10];
        if(Math.abs(height)<.001){
          if(prev[k]!==null)assert.ok(Math.abs(toe-prev[k])<.004);
          if(boot[13]>.13)roll[k]++;
          prev[k]=toe;
        }else prev[k]=null;
      }
    }
    assert.ok(roll.every(n=>n>hz*.09));
    assert.ok(twist.every(n=>n>hz*.3));
  }
});

test('the 20-joint Sojourn blends walk, analog run, sprint and both jump leads',()=>{
  for(const hz of [30,60,120]){
    const a=explorerMotion();
    assert.equal(a.m.length,20);
    const tick=(v,phase=-1)=>a.advance(1/hz,v/hz,v>2,0,phase,false,false,0,0,0,0,-1,null,v);
    for(const [speed,name] of [[1.68,'Walk'],[2.89,'Run'],[4.45,'Sprint']]){
      for(let i=0;i<hz;i++)tick(speed);
      assert.equal(a.gait,name);
    }
    for(const lead of [-1,1]){
      for(let i=0;i<hz && lead*(a.m[4][14]-a.m[10][14])<.15;i++)tick(4.45);
      for(let i=0;i<=hz;i++){
        tick(4.45,.24+.7*i/hz);
        assert.equal(a.gait,'Leap');
        assert.ok(a.matrices.every(Number.isFinite));
        if(i===Math.floor(hz/2))assert.ok(lead*(a.m[5][14]-a.m[11][14])>.45);
      }
      for(let i=0;i<hz;i++)tick(4.45);
      assert.equal(a.gait,'Sprint');
    }
  }
});

test('both boot soles settle on a cross slope with independent heel and toe heights',()=>{
  const a=explorerMotion(),height=(x,z)=>.25*x+.18*z;
  for(let i=0;i<60;i++){
    a.advance(1/60,0,false,0,-1,false,false,0);
    a.fitTerrain(0,0,0,basis,height,1/60);
  }
  for(const j of [5,11])for(const reach of [-.09,.19]){
    const boot=a.m[j];
    const [x,y,z]=[0,1,2].map(i=>boot[12+i]-.091*boot[4+i]+reach*boot[8+i]);
    assert.ok(Math.abs(height(x,z)-y)<.002);
  }
});

test('Sojourn plants through walk and jog without a hip snap or sole penetration',()=>{
  const dt=1/120;
  for(const speed of [1.68,2.4,2.89,3.2]){
    const actor=explorerMotion();
    let prev,plants=0;
    for(let i=0;i<480;i++){
      const z=i*dt*speed;
      actor.advance(dt,speed*dt,speed>2,0,-1,false,false,0,0,0,0,-1,null,speed,{x:0,z:-z,yaw:0});
      actor.fitTerrain(0,0,z,basis,()=>0,dt);
      const hip=actor.m[0][13];
      if(i>120){
        assert.ok(Math.abs(hip-prev)<.012,'pelvis step at '+speed);
        for(const j of [5,11]){
          const boot=actor.m[j];
          const sole=boot[13]-.091*boot[5]+.19*boot[9];
          assert.ok(sole>-.003,'toe penetration at '+speed);
          if(sole<.003)plants++;
        }
      }
      prev=hip;
    }
    assert.ok(plants>70);
  }
});

test('land surf fits both angled boot soles to a banked hillside without stretching the legs',()=>{
  const grade=(x,z)=>.26*x-.21*z;
  for(const hz of [30,60,120]){
    const actor=explorerMotion(),dt=1/hz;
    const a=-.14,c=Math.cos(a),s=Math.sin(a);
    const b=[1,0,0,0,c,-s,0,s,c];
    for(let i=0;i<hz;i++){
      const z=5*i*dt;
      actor.advance(dt,5*dt,false,0,-1,false,false,0,0,0,0,-1,{active:true,lean:.18,water:false},5);
      actor.fitTerrain(0,grade(0,z),z,b,grade,dt);
      if(i<hz*.6)continue;
      for(const j of [5,11]){
        const boot=actor.m[j];
        for(const edge of [-.055,.055])for(const end of [-.09,.19]){
          const [x,y,w]=[0,1,2].map(k=>boot[12+k]+edge*boot[k]-.091*boot[4+k]+end*boot[8+k]);
          assert.ok(Math.abs(grade(x,z+c*w-s*y)-(grade(0,z)+c*y+s*w))<.002);
        }
        for(const part of [j-1,j-2]){
          const delta=[12,13,14].map(k=>actor.m[part+1][k]-actor.m[part][k]);
          assert.ok(Math.abs(Math.hypot(...delta)-.411)<.0001);
        }
      }
    }
  }
});

test('resting Sojourn stands tall with unlocked knees and both soles planted',()=>{
  const actor=explorerMotion(),dt=1/60;
  for(let i=0;i<300;i++){
    actor.advance(dt,0,false,0,-1,false,false,0);
    actor.fitTerrain(0,0,0,basis,()=>0,dt);
    for(const j of [3,9]){
      const [thigh,shin,boot]=actor.m.slice(j,j+3);
      const bend=Math.acos([4,5,6].reduce((v,k)=>v+thigh[k]*shin[k],0))*180/Math.PI;
      assert.ok(bend>6 && bend<18,'knee flexion '+bend);
      for(const end of [-.09,.19])assert.ok(Math.abs(boot[13]-.091*boot[5]+end*boot[9])<.002);
    }
  }
});

test('a planted boot can release into idle at any stride phase without snapping the pelvis up',()=>{
  const dt=1/60;
  for(const pace of [1.8,4.8])for(let offset=0;offset<48;offset+=2){
    const actor=explorerMotion();
    let speed=0,target=0,z=0;
    for(let i=0;i<190+offset;i++){
      const braking=i>=110+offset,hip=actor.m[0][13];
      target+=Math.min(.18,Math.max(-7*dt,(braking?0:pace)-target));
      speed+=(target-speed)*.3;
      z-=speed*dt;
      actor.advance(dt,speed*dt,pace>2,0,-1,false,false,0,0,0,0,-1,null,speed,{x:0,z,yaw:0});
      actor.fitTerrain(0,0,z,[-1,0,0,0,1,0,0,0,-1],()=>0,dt);
      if(i>85)assert.ok(Math.abs(actor.m[0][13]-hip)<(pace>2?.019:.010),pace+' m/s, phase offset '+offset);
    }
    assert.equal(actor.gait,'Idle');
  }
});

test('resting weight moves from side to side without pulling the feet along',()=>{
  const actor=explorerMotion(),hips=[],chest=[];
  for(let i=0;i<600;i++){
    actor.advance(1/60,0,false,0,-1,false,false,0);
    hips.push(actor.m[0][12]);chest.push(actor.m[1][2]);
    for(const j of [5,11]){
      assert.ok(Math.abs(Math.abs(actor.m[j][12])-.106)<.001);
      assert.ok(Math.abs(Math.abs(actor.m[j][14])-.036)<.001);
    }
  }
  assert.ok(Math.max(...hips)-Math.min(...hips)>.035);
  assert.ok(Math.max(...chest)-Math.min(...chest)>.06);
});
