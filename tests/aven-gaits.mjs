import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {primaryAnimal} from '../demo/animal-catalog.js';
import {loadAnimal} from '../demo/animal-rig.js';

async function sampleAven(t, clips) {
  t.mock.method(globalThis,'fetch',async url=>new Response(await readFile(url)));
  const gl=new Proxy({},{get:()=>()=>{}});
  const rig=await loadAnimal(gl,{},primaryAnimal.url,clips,false,null,primaryAnimal.form);
  t.after(()=>rig.dispose());
  const pose=rig.rest.map(joint=>joint.slice());
  const bone=name=>rig.world[rig.nodeIndex(name)];
  return (clip,phase)=>{
    rig.sample(pose,rig.clips[clip],phase*rig.clips[clip].duration);
    rig.apply(pose);
    return bone;
  };
}

test("Aven flexes through the back and neck while the skull stays level through each step",async t=>{
  const sample=await sampleAven(t,['Walk','Trot']);
  const slope=(a,b)=>Math.atan2(b[13]-a[13],b[14]-a[14])*180/Math.PI;
  const span=a=>Math.max(...a)-Math.min(...a);
  for(const clip of ['Walk','Trot']){
    const back=[],neck=[],skull=[];
    for(let frame=0;frame<120;frame++){
      const bone=sample(clip,frame/120);
      const lo=bone('spine_01'),mid=bone('spine_03'),base=bone('neck_01'),head=bone('head');
      back.push(slope(mid,base)-slope(lo,mid)); // Relative bend removes whole-torso pitch.
      neck.push(slope(base,head));
      skull.push(Math.atan2(head[5],head[6])*180/Math.PI);
    }
    assert.ok(span(back)>6 && span(back)<13,clip+' back flexion');
    assert.ok(span(neck)>11 && span(neck)<17,clip+' neck excursion');
    assert.ok(span(skull)<9,clip+' gaze stability');
  }
});

test("Aven's back and neck join the authored walk and trot transitions without a pose jump",async t=>{
  const seams=[
    ['Walk_Start','Walk'],['Walk','Walk_Stop'],['Walk','Walk_To_Trot'],['Walk_To_Trot','Trot'],
    ['Trot','Trot_To_Walk'],['Trot_To_Walk','Walk'],['Gallop_Leap','Bound'],
  ];
  const joints=['spine_01','spine_02','spine_03','spine_04','neck_01','neck_02','neck_03','head'];
  const sample=await sampleAven(t,[...new Set(seams.flat())]);
  for(const [outgoing,incoming] of seams){
    const end=sample(outgoing,1);
    const expected=joints.map(name=>end(name).slice());
    const start=sample(incoming,0);
    joints.forEach((name,i)=>{
      const m=start(name);
      const difference=Math.max(...expected[i].map((v,j)=>Math.abs(v-m[j])));
      assert.ok(difference<.001,outgoing+' to '+incoming+' at '+name+' '+difference);
    });
  }
});

test('Aven carries the elbows clear of the torso and loads each forepaw facing forward',async t=>{
  const sample=await sampleAven(t,['Walk','Trot']);
  const profiles=JSON.parse(await readFile(new URL('../demo/tarnid-rigs/profiles.json',import.meta.url))).Rivergale;
  for(const clip of ['Walk','Trot']){
    const {phase,duty}=profiles.clips[clip];
    for(const [side,sign,paw] of [['l',1,1],['r',-1,3]]){
      let elbowClearance=0, wristClearance=0;
      for(const loaded of [.25,.40,.55,.70]){
        const bone=sample(clip,(1-phase[paw]+loaded*duty[paw])%1);
        const hand=bone('hand_'+side), elbow=bone('lowerarm_'+side), toe=bone('fingers_'+side);
        const outward=sign*Math.atan2(toe[4],toe[6])*180/Math.PI;
        assert.ok(outward>3.3 && outward<6.5,clip+' loaded digit yaw '+outward);
        elbowClearance+=sign*elbow[12]/4;
        wristClearance+=sign*hand[12]/4;
      }
      assert.ok(elbowClearance>.164 && wristClearance>.134,clip+' '+side+' foreleg clearance');
    }
  }
});
