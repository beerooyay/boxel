import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {primaryAnimal} from '../demo/animal-catalog.js';
import {loadAnimal} from '../demo/animal-rig.js';
import {loadFlex} from '../demo/tarnid-flex.js';

async function sampleAven(t, clips, inspectMesh) {
  t.mock.method(globalThis,'fetch',async url=>new Response(await readFile(url)));
  const uploads=[];
  const gl=new Proxy({bufferData:(_,data)=>uploads.push(data)},{get:(o,k)=>o[k]??(()=>{})});
  const rig=await loadAnimal(gl,{},primaryAnimal.url,clips,false,null,primaryAnimal.form);
  t.after(()=>rig.dispose());
  const pose=rig.rest.map(joint=>joint.slice());
  const bone=name=>rig.world[rig.nodeIndex(name)];
  inspectMesh?.(uploads,rig.skinMatrices,rig);
  return (clip,phase,resolve)=>{
    rig.sample(pose,rig.clips[clip],phase*rig.clips[clip].duration);
    rig.apply(pose,null,0,resolve);
    return bone;
  };
}

test("Aven flexes through the back and neck while the skull stays level through each step",async t=>{
  const sample=await sampleAven(t,['Idle','Walk','Trot']);
  const slope=(a,b)=>Math.atan2(b[13]-a[13],b[14]-a[14])*180/Math.PI;
  const span=a=>Math.max(...a)-Math.min(...a);
  for(const clip of ['Walk','Trot']){
    const back=[],neck=[],skull=[],skullRoll=[];
    for(let frame=0;frame<120;frame++){
      const bone=sample(clip,frame/120);
      const lo=bone('spine_01'),mid=bone('spine_03'),base=bone('neck_01'),head=bone('head');
      back.push(slope(mid,base)-slope(lo,mid)); // Relative bend removes whole-torso pitch.
      neck.push(slope(base,head));
      skull.push(Math.atan2(head[5],head[6])*180/Math.PI);
      // The local X basis crosses the eyes. Its slope is visible head-on.
      skullRoll.push(Math.abs(Math.atan2(head[1],Math.hypot(head[0],head[2]))*180/Math.PI));
    }
    // The updated trot intentionally has a larger neck and back range than
    // the walk, while retaining the relaxed average carriage and level gaze.
    assert.ok(span(back)>6 && span(back)<(clip==='Trot'?15:13),clip+' back flexion');
    assert.ok(span(neck)>11 && span(neck)<(clip==='Trot'?25:17),clip+' neck excursion');
    assert.ok(Math.max(...neck)<(clip==='Trot'?60:57),clip+' upper neck crest');
    assert.ok(neck.reduce((a,b)=>a+b)/neck.length<51,clip+' averages a forward reach');
    assert.ok(Math.max(...skullRoll)<4.25,clip+' head bank');
    assert.ok(span(skull)<(clip==='Trot'?13:10),clip+' gaze stability');
  }
  const stand=sample('Idle',0);
  assert.ok(slope(stand('neck_01'),stand('head'))>60,'upright standing carriage');
});

test('Aven can absorb a landing without dragging his planted forepaw',async t=>{
  let flex;
  const sample=await sampleAven(t,['Gallop_Leap'],(_mesh,_palette,rig)=>{
    const aliases={Pelvis:'pelvis',Chest:'spine_04'};
    flex=loadFlex(name=>rig.nodeIndex(aliases[name]??name),true);
  });
  const bone=sample('Gallop_Leap',.79);
  const point=name=>Array.from(bone(name).subarray(12,15));
  const before=point('hand_l'), head=point('head');
  const elbowAngle=()=>{
    const e=point('lowerarm_l'), a=point('upperarm_l').map((v,i)=>v-e[i]), b=point('hand_l').map((v,i)=>v-e[i]);
    return Math.acos(a.reduce((v,x,i)=>v+x*b[i],0)/(Math.hypot(...a)*Math.hypot(...b)));
  };
  const angle=elbowAngle();
  sample('Gallop_Leap',.79,world=>flex(world,.046,.027,0));
  assert.ok(head[1]-point('head')[1]>.041,'the chest and head yield over the contact');
  assert.ok(angle-elbowAngle()>.10,'the elbow carries the weight in flexion');
  assert.ok(Math.hypot(...point('hand_l').map((v,i)=>v-before[i]))<.002,'the planted hand stays in place');
  assert.ok(Math.hypot(...point('wrist_l').map((v,i)=>v-before[i]))<.002,'the skin helper follows the planted hand');
});

test('Aven folds both rear knees and hocks before driving out of the crouch',async t=>{
  const clips=['Jump_Start','Jump_Hold','Jump_Launch','Jump_Launch_Far','Gallop_Leap'];
  const profile=JSON.parse(await readFile(new URL('../demo/tarnid-rigs/profiles.json',import.meta.url))).Rivergale;
  let rig;
  const sample=await sampleAven(t,clips,(_mesh,_palette,loaded)=>{rig=loaded;});
  function angles(clip,phase,side){
    const bone=sample(clip,phase);
    const [hip,knee,hock,toes]=['thigh','calf','foot','toes'].map(name=>bone(name+'_'+side));
    function bend(a,b,c){
      const u=[12,13,14].map(i=>a[i]-b[i]),v=[12,13,14].map(i=>c[i]-b[i]);
      return Math.acos(u.reduce((sum,x,i)=>sum+x*v[i],0)/(Math.hypot(...u)*Math.hypot(...v)))*180/Math.PI;
    }
    return [bend(hip,knee,hock),bend(knee,hock,toes)];
  }
  for(const side of ['l','r']){
    const stand=angles('Jump_Start',0,side), ready=angles('Jump_Start',1,side);
    assert.ok(stand[0]-ready[0]>35,side+' knee folds in the crouch');
    assert.ok(stand[1]-ready[1]>40,side+' hock folds in the crouch');
    for(const clip of ['Jump_Hold','Jump_Launch','Jump_Launch_Far']){
      const seam=angles(clip,0,side);
      seam.forEach((angle,i)=>assert.ok(Math.abs(angle-ready[i])<.5,clip+' carries the loaded pose'));
    }
    assert.ok(angles('Jump_Hold',.5,side)[1]<76,side+' hock stays loaded when held');
    const {duration}=rig.clips.Gallop_Leap, {takeoff}=profile.launches.Gallop_Leap;
    const approach=angles('Gallop_Leap',.615/duration,side), compression=angles('Gallop_Leap',.675/duration,side);
    const release=angles('Gallop_Leap',(takeoff-.045)/duration,side), extend=angles('Gallop_Leap',takeoff/duration,side);
    assert.ok(approach[0]-compression[0]>7,side+' knee flexes on the running load');
    assert.ok(approach[1]-compression[1]>22,side+' hock flexes on the running load');
    assert.ok(extend[0]-release[0]>13 && extend[1]-release[1]>14,side+' stays loaded into the rear push');
  }
});

test('Aven extends the hind legs under load while the hocks and toes retain their length',async t=>{
  const profile=JSON.parse(await readFile(new URL('../demo/tarnid-rigs/profiles.json',import.meta.url))).Rivergale;
  const clips=Object.keys(profile.launches);
  let rig;
  const sample=await sampleAven(t,clips,(_mesh,_palette,loaded)=>{rig=loaded;});
  const vector=(m,n)=>[12,13,14].map(i=>m[i]-n[i]);
  for(const clip of clips){
    const {takeoff,land}=profile.launches[clip];
    const duration=rig.clips[clip].duration;
    const peak=[0,0], lengths=[[],[]];
    for(let time=takeoff-.09;time<=land;time+=1/120){
      const bone=sample(clip,time/duration);
      for(const [i,side] of ['l','r'].entries()){
        const knee=bone('calf_'+side), hip=bone('thigh_'+side), ankle=bone('foot_'+side);
        const a=vector(hip,knee), b=vector(ankle,knee);
        const cos=a.reduce((sum,v,j)=>sum+v*b[j],0)/(Math.hypot(...a)*Math.hypot(...b));
        const angle=Math.acos(Math.max(-1,Math.min(1,cos)))*180/Math.PI;
        if(time<=takeoff)peak[i]=Math.max(peak[i],angle);
        lengths[i].push(Math.hypot(...vector(ankle,bone('toes_'+side))));
      }
    }
    for(const [i,values] of lengths.entries()){
      assert.ok(peak[i]>115 && peak[i]<160,`${clip} hind knee extends without locking: ${peak[i]}°`);
      assert.ok(Math.max(...values)-Math.min(...values)<.002,`${clip} metatarsus retains its length`);
    }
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

test('the retimed legs join the running leap at both ends',async t=>{
  const joints=['scapula_l','upperarm_l','lowerarm_l','hand_l','fingers_l',
    'scapula_r','upperarm_r','lowerarm_r','hand_r','fingers_r',
    'thigh_l','calf_l','foot_l','toes_l','thigh_r','calf_r','foot_r','toes_r'];
  const sample=await sampleAven(t,['Bound','Gallop_Leap']);
  const ground=sample('Bound',0), expected=joints.map(name=>ground(name).slice());
  for(const end of [0,1]){
    const leap=sample('Gallop_Leap',end);
    joints.forEach((name,i)=>{
      const difference=Math.max(...expected[i].map((v,j)=>Math.abs(v-leap(name)[j])));
      assert.ok(difference<.001,'running leap '+end+' '+name+' difference '+difference);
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
        assert.ok(outward>0 && outward<3.5,clip+' loaded forepaw yaw '+outward);
        elbowClearance+=sign*elbow[12]/4;
        wristClearance+=sign*hand[12]/4;
      }
      assert.ok(elbowClearance>.164 && wristClearance>.134,clip+' '+side+' foreleg clearance');
    }
  }
});


// Locate the outside outline where a plane cuts the pinky's shaft. Interpolate
// the two skinned vertices so we check the visible toe, including its fur.
function outsidePawEdge(buffers,palette,side,depth) {
  const [positions,,weights,joints]=buffers, triangles=buffers.at(-1);
  let max=-Infinity, edge;
  for(let i=0;i<triangles.length;i+=3) for(let k=0;k<3;k++){
    const a=triangles[i+k], b=triangles[i+(k+1)%3];
    const za=positions[a*3+2], zb=positions[b*3+2];
    if ((za>depth)===(zb>depth) || Math.max(positions[a*3+1],positions[b*3+1])>.115)continue;
    const t=(depth-za)/(zb-za);
    const x=side*((1-t)*positions[a*3]+t*positions[b*3]);
    if(x>max){max=x;edge=[a,b,t];}
  }
  assert.ok(edge && max>.15,'outside of toe intersects the sample plane');
  const [a,b,t]=edge;
  return ()=>{
    const point=[0,0];
    for(const [id,portion] of [[a,1-t],[b,t]]){
      const [x,y,z]=positions.subarray(id*3,id*3+3);
      for(let j=0;j<4;j++){
        const m=palette[joints[4*id+j]], weight=portion*weights[4*id+j];
        point[0]+=weight*(m[0]*x+m[4]*y+m[8]*z+m[12]);
        point[1]+=weight*(m[2]*x+m[6]*y+m[10]*z+m[14]);
      }
    }
    return point;
  };
}

test("Aven's outer digits track forward on all four loaded paws",async t=>{
  const profiles=JSON.parse(await readFile(new URL('../demo/tarnid-rigs/profiles.json',import.meta.url))).Rivergale;
  const paws=[
    {id:0,side:'l',sign:1,depths:[-.504,-.455]}, {id:1,side:'l',sign:1,depths:[.429,.475]},
    {id:2,side:'r',sign:-1,depths:[-.494,-.446]}, {id:3,side:'r',sign:-1,depths:[.427,.474]},
  ];
  const sample=await sampleAven(t,['Walk','Trot'],(mesh,palette)=>{
    for(const paw of paws) paw.edge=paw.depths.map(z=>outsidePawEdge(mesh,palette,paw.sign,z));
  });
  for(const clip of ['Walk','Trot']){
    const foreAngles=[];
    for(const paw of paws){
      const gait=profiles.clips[clip], angles=[];
      for(const contact of [.25,.40,.55,.70]){
        const bone=sample(clip,(1-gait.phase[paw.id]+contact*gait.duty[paw.id])%1);
        const [a,b]=paw.edge.map(point=>point());
        angles.push(paw.sign*Math.atan2(b[0]-a[0],b[1]-a[1])*180/Math.PI);
        // The metatarsus rolls onto the toes during the last part of stance.
        if(paw.id%2===0 && contact<=.55){
          const hock=bone('foot_'+paw.side),toe=bone('toes_'+paw.side);
          const track=paw.sign*Math.atan2(toe[12]-hock[12],toe[14]-hock[14])*180/Math.PI;
          assert.ok(Math.abs(track)<9,clip+' hock-to-toe heading '+track);
        }
      }
      const average=angles.reduce((a,b)=>a+b,0)/angles.length;
      if(paw.id%2===1)foreAngles.push(average);
      assert.ok(Math.abs(average)<9,clip+' outside edge, paw '+paw.id+' angle '+average);
    }
    assert.ok(Math.abs(foreAngles[0]-foreAngles[1])<1.5,clip+' left and right outer front digits '+foreAngles);
  }
});

test("Aven's hind pads align from heel to the middle of the toe row",async t=>{
  const axes=[];
  const sample=await sampleAven(t,['Idle','Walk','Bound'],([positions,,weights,joints],palette)=>{
    for(const side of [1,-1]) {
      const bands=[[],[]];
      for(let i=0;i<positions.length/3;i++) {
        const [x,y,z]=positions.subarray(3*i,3*i+3);
        if(x*side<.1)continue;
        if(y<.12 && z>=-.56 && z<-.525)bands[0].push(i);
        if(y<.08 && z>=-.43 && z<-.39)bands[1].push(i);
      }
      const centre=band=>{
        assert.ok(band.length>20);
        let x=0,z=0;
        for(const i of band) {
          const [vx,vy,vz]=positions.subarray(3*i,3*i+3);
          for(let j=4*i;j<4*i+4;j++) {
            const m=palette[joints[j]], w=weights[j];
            x+=w*(m[0]*vx+m[4]*vy+m[8]*vz+m[12]);
            z+=w*(m[2]*vx+m[6]*vy+m[10]*vz+m[14]);
          }
        }
        return [x/band.length,z/band.length];
      };
      axes.push(()=>{
        const [heel,digits]=bands.map(centre);
        return side*Math.atan2(digits[0]-heel[0],digits[1]-heel[1])*180/Math.PI;
      });
    }
  });
  for(const [clip,phases] of [['Idle',[0,0]],['Walk',[.2,.7]],['Bound',[.08,.2]]]) {
    for(const [side,phase] of phases.entries()) {
      sample(clip,phase);
      const heading=axes[side]();
      assert.ok(Math.abs(heading)<8,clip+' hind pad heading '+heading);
    }
  }
});

test('Aven keeps a soft elbow at maximum walking and running reach',async t=>{
  const clips=['Walk','Trot','Canter','Bound'];
  const sample=await sampleAven(t,clips);
  for(const clip of clips){
    const peak={l:0,r:0};
    for(let frame=0;frame<120;frame++){
      const bone=sample(clip,frame/120);
      for(const side of ['l','r']){
        const shoulder=bone('upperarm_'+side), elbow=bone('lowerarm_'+side), wrist=bone('hand_'+side);
        const upper=[12,13,14].map(i=>shoulder[i]-elbow[i]);
        const lower=[12,13,14].map(i=>wrist[i]-elbow[i]);
        const cosine=upper.reduce((sum,v,i)=>sum+v*lower[i],0)/(Math.hypot(...upper)*Math.hypot(...lower));
        const angle=Math.acos(Math.max(-1,Math.min(1,cosine)))*180/Math.PI;
        peak[side]=Math.max(peak[side],angle);
        const axis=[12,13,14].map(i=>wrist[i]-shoulder[i]);
        const length=Math.hypot(...axis);
        const direction=axis.map(v=>v/length);
        const joint=[12,13,14].map(i=>elbow[i]-shoulder[i]);
        const projection=joint.reduce((sum,v,i)=>sum+v*direction[i],0);
        assert.ok(joint[2]-projection*direction[2]<-.015,clip+' '+side+' elbow bends backward');
      }
    }
    for(const [side,angle] of Object.entries(peak)){
      assert.ok(angle>145 && angle<157,clip+' '+side+' peak elbow extension '+angle);
    }
  }
});

test('the walking shoulder stays attached and the elbow eases through extension',async t=>{
  const sample=await sampleAven(t,['Walk','Trot']);
  for(const clip of ['Walk','Trot']) for(const side of ['l','r']){
    const shoulder=[],elbow=[];
    for(let i=0;i<240;i++){
      const bone=sample(clip,i/240);
      shoulder.push(bone('upperarm_'+side)[14]-bone('spine_04')[14]);
      elbow.push(Array.from(bone('lowerarm_'+side).subarray(12,15)));
    }
    assert.ok(Math.max(...shoulder)-Math.min(...shoulder)<.19,clip+' shoulder remains close to the chest');
    for(let i=0;i<elbow.length;i++){
      const a=elbow[(i+239)%240],b=elbow[i],c=elbow[(i+1)%240];
      assert.ok(Math.hypot(...c.map((v,j)=>v-2*b[j]+a[j]))<.0076,clip+' elbow path has no sharp reversal');
    }
  }
});

test('the inner forearm follows the leg clear of the pale chest fur',async t=>{
  t.mock.method(globalThis,'fetch',async url=>new Response(await readFile(url)));
  const buffers=[];
  const gl=new Proxy({bufferData:(_target,data)=>buffers.push(data)},{get:(o,k)=>o[k]??(()=>{})});
  const rig=await loadAnimal(gl,{},primaryAnimal.url,['Walk'],false,null,primaryAnimal.form);
  t.after(()=>rig.dispose());
  const [position,,weights,joints]=buffers;
  const ribs=rig.boneNames.map(name=>name.startsWith('spine_'));
  const samples=[0,0];
  const chestShare=i=>{
    let share=0;
    for(let j=4*i;j<4*i+4;j++)if(ribs[joints[j]])share+=weights[j];
    return share;
  };
  function inspect(x,y,z,share){
    if(y<.37 || y>.43 || z<.23 || z>.42 || Math.abs(x)<.026 || Math.abs(x)>.14)return;
    assert.ok(share<.05,'the free inner forearm is tethered to the ribcage');
    samples[Number(x>0)]++;
  }
  for(let i=0;i<position.length/3;i++)inspect(position[3*i],position[3*i+1],position[3*i+2],chestShare(i));
  // The lighter Aven mesh has fewer vertices in the inner elbow. Check the
  // interpolated skin inside each triangle as well as its three corners.
  const indices=buffers.at(-1);
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i],b=indices[i+1],c=indices[i+2];
    if(Math.min(position[3*a+1],position[3*b+1],position[3*c+1])>.43 ||
       Math.max(position[3*a+1],position[3*b+1],position[3*c+1])<.37)continue;
    const sum=j=>position[3*a+j]+position[3*b+j]+position[3*c+j];
    const share=chestShare(a)+chestShare(b)+chestShare(c);
    for(const vertex of [a,b,c]){
      const axis=j=>(sum(j)+3*position[3*vertex+j])/6;
      inspect(axis(0),axis(1),axis(2),(share+3*chestShare(vertex))/6);
    }
  }
  assert.ok(samples.every(count=>count>100),'both elbows were sampled');
});


test('Aven brings the hind hocks forward at touchdown and tracks the spine through flight',async t=>{
  // Each leg has its own touchdown on the galloping lead. Jump timings are
  // the hind contacts, following the first forepaw landing.
  const cases=[
    ['Walk',[0,.5],.117], ['Bound',[0,.12],.060],
    ['Leap',[.8,.8],-.16], ['Jump_Launch',[.73,.73],-.16],
    ['Jump_Launch_Far',[.73,.73],-.14], ['Gallop_Leap',[1],.074]
  ];
  const sample=await sampleAven(t,cases.map(([clip])=>clip));
  for(const [clip,contacts,minReach] of cases){
    for(const [index,contact] of contacts.entries()){
      const side=index===0?'l':'r', bone=sample(clip,contact);
      const reach=bone('foot_'+side)[14]-bone('thigh_'+side)[14];
      assert.ok(reach>minReach,clip+' '+side+' hind hock reach '+reach);
    }
    for(let frame=0;frame<=90;frame++){
      const bone=sample(clip,frame/90),back=bone('spine_01'),chest=bone('spine_04');
      const heading=Math.atan2(chest[12]-back[12],chest[14]-back[14]);
      for(const side of ['l','r']){
        const hock=bone('foot_'+side),knuckle=bone('toes_'+side);
        // A tucked foot can point behind him or downward. The distance out of
        // the travel plane stays meaningful even as its horizontal reach vanishes.
        const across=(knuckle[12]-hock[12])*Math.cos(heading)-(knuckle[14]-hock[14])*Math.sin(heading);
        assert.ok(Math.abs(across)<.025,clip+' '+side+' hock-to-knuckle lateral excursion '+across);
      }
    }
  }
});
