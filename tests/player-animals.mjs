import { sculpt } from '../demo/tarnid-anatomy.js';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { animalById, playableAnimals, playableById, primaryAnimal, individualSeed } from '../demo/animal-catalog.js';
import { createWildlife } from '../demo/wildlife.js';
import { individual, tarnids } from '../demo/tarnids.js';
import { CORNEA, PLUME_HAIR, PLUME_SKIN } from '../demo/tarnid-coat.js';
import { loadPlayerAnimal } from '../demo/fox.js';

const procedural = species => ({...species,authored:false,url:new URL('../demo/fox.glb',import.meta.url)});

const baseSkeleton = { id:'Fox', scale:.32, url:new URL('../demo/fox.glb',import.meta.url) };

test('only the four authored families appear, and legacy saves and links resolve to their original anatomy', () => {
  const ids = ['Aven','Bracken','Basko','Selka'];
  assert.deepEqual(playableAnimals.map(a=>a.id),ids);
  assert.equal(primaryAnimal.id,'Aven');
  for(const [i,old] of ['Rivergale','Bracken','Pandan','Ajax'].entries()){
    assert.equal(playableById(old).id,ids[i]);
    assert.equal(playableById(ids[i].toLowerCase()).id,ids[i]);
    assert.equal(individualSeed(playableById(old),key=>key==='individual.'+old?'42':null),42);
  }
  const selka=playableById('Reedwake');
  assert.equal(selka.rigId,'Ajax');
  assert.equal(individualSeed(selka,key=>key==='individual.Reedwake'?'23':null),23);
  assert.equal(individualSeed(selka,key=>key==='individual.Selka'?'0':'23'),0);
  for(const retired of ['Fox','Horse_White','Deer','Wolf','Lirren','Sivik','Orrum','Rime','Pikelark','Flicker','Tumbra','Snowcap']) assert.equal(playableById(retired),undefined);
  assert.deepEqual(playableAnimals.filter(a=>a.authored).map(a=>[a.id,a.rigId]),
    [['Aven','Rivergale'],['Bracken','Bracken'],['Basko','Pandan'],['Selka','Ajax']]);
});

test('the selected individual never also appears among free-roaming Tarnids', () => {
  const wildlife=createWildlife(null,null,()=>3,()=>false,false);
  const distant=[5000,4,5000];
  for(const species of playableAnimals){
    wildlife.update(0,distant,species.id);
    const names=wildlife.state().map(a=>a.name);
    const residents=['Bracken','Aven','Basko','Selka'].filter(name=>name!==species.id);
    assert.deepEqual(names,residents);
  }
});

test("Aven's moving plume fan reaches the water behind both flanks", async t => {
  t.mock.method(globalThis,'fetch',async url=>new Response(await readFile(url)));
  const actor=await loadPlayerAnimal(new Proxy({}, {get:()=>()=>{}}),{},primaryAnimal);
  const bounds=new Float32Array(24), basis=[1,0,0,0,1,0,0,0,1];
  const widths=[];
  for(let i=0;i<120;i++){
    actor.advance(1/60,.8/60,false,0,-1,true,false,i/120);
    actor.waterContacts([0,-actor.draft,0],basis,0,0,0,bounds);
    if(i<45) continue;
    assert.ok(bounds[22]>.8,'the submerged plume hull extends aft of the dock');
    widths.push(bounds[20]+bounds[21]);
  }
  assert.ok(Math.max(...widths)>1.0,'water intersects both lower plumes across the fan');
  assert.ok(Math.max(...widths)-Math.min(...widths)>.025,'the waterline follows their animated pose');
  actor.dispose();
});

test('authored pigment corrections and tail emission masks reach the draw call', async t => {
  t.mock.method(globalThis,'fetch',async url=>new Response(await readFile(url)));
  for(const species of playableAnimals.filter(a=>a.authored)){
    const uploads=[];
    let balance;
    const gl=new Proxy({
      bufferData:(_target,data)=>uploads.push(data),
      uniform3fv:(name,value)=>{ if(name==='uCoatBalance') balance=value; }
    },{get:(o,k)=>o[k]??(()=>{})});
    const actor=await loadPlayerAnimal(gl,{u:name=>name},species);
    const mask=uploads[4];
    assert.ok(mask instanceof Uint16Array);
    const counts=[0,0,0];
    for(let i=0;i<mask.length;i+=4){
      if(mask[i]) counts[0]++;
      if(mask[i+1]) counts[1]++;
      if(mask[i+2]) counts[2]++;
      assert.equal(mask[i+3],species.id==='Basko'?65535:0);
    }
    assert.deepEqual(counts.map(Boolean),[species.id==='Aven',species.id==='Bracken',['Selka','Basko'].includes(species.id)]);
    const bytes=await readFile(species.url);
    const model=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)));
    const head=model.skins[0].joints.findIndex(index=>model.nodes[index].name.toLowerCase()==='head');
    const weights=uploads[2],joints=uploads[3];
    let faceVertices=0;
    for(let i=0;i<mask.length;i+=4) for(let j=i;j<i+4;j++) {
      if(joints[j]===head && weights[j]>.99){
        assert.equal(mask[i]+mask[i+1],0,'the face has no tail lumen mask');
        faceVertices++;
      }
    }
    assert.ok(faceVertices>0);
    actor.draw([0,0,0],[1,0,0,0,1,0,0,0,1],0);
    assert.equal(balance.length,3);
    assert.ok(balance.every(value=>Number.isFinite(value) && value>0));
    actor.dispose();
  }
});

test('Aven gathers the plume hull by input and at a full sprint',async t=>{
  t.mock.method(globalThis,'fetch',async url=>new Response(await readFile(url)));
  const actor=await loadPlayerAnimal(new Proxy({}, {get:()=>()=>{}}),{},primaryAnimal);
  t.after(()=>actor.dispose());
  const profile=()=>{
    const {positions}=actor.contactSurfaces()[0];
    // After the three torso hull segments are two per plume. Average the
    // opposite hull corners on each distal segment to get its centerline.
    const points=Array.from({length:4},(_,i)=>{
      const base=(4+2*i)*18;
      return [0,1].map(axis=>(positions[base+6+axis]+positions[base+12+axis])*.5);
    });
    const x=points.map(p=>p[0]);
    return {width:Math.max(...x)-Math.min(...x),top:Math.max(...points.map(p=>p[1]))};
  };
  const play=speed=>{
    for(let i=0;i<125;i++)actor.advance(1/60,speed/60,speed>2,0,-1,false,false,0);
    return profile();
  };
  const fan=play(0);
  assert.equal(actor.toggleTail(),true);
  const gathered=play(0);
  assert.ok(gathered.width<.67*fan.width,'the plumes can gather while standing');
  assert.ok(gathered.top<fan.top-.12,'the fan lowers as the plumes settle together');
  assert.equal(actor.toggleTail(),false);
  assert.ok(play(0).width>.80*fan.width,'the fan opens again');
  assert.ok(play(4.2).width<.70*fan.width,'a sprint gathers the plumes automatically');
  assert.equal(actor.clip,'Bound');
});

// Run the real GLB decoder, skinning and pose evaluation. Only buffer uploads
// and draw submission need a graphics stub for this check.
test('every selectable animal has a usable eye, flotation depth and moving limbs in both traversal gaits', async t => {
  t.mock.method(globalThis, 'fetch', async url => new Response(await readFile(url)));
  const noop = () => {};
  const gl = new Proxy({}, {get: () => noop});
  for (const species of playableAnimals) {
    assert.equal(animalById(species.id), species);
    const animal = await loadPlayerAnimal(gl, {}, species);
    const eyeClearance = animal.eyeHeight - animal.draft;
    if (species.authored) assert.ok(eyeClearance > 0.075 && eyeClearance < 0.45, species.id);
    else assert.ok(eyeClearance > 0.10, species.id);
    assert.ok(animal.draft > 0.20, species.id);
    function pose(phase,swim,climb) {
      for(let i=0;i<12;i++) animal.advance(1/60,0.018,false,0,-1,swim,climb,phase);
      const coordinates = animal.contactSurfaces()[0].positions.slice();
      assert(coordinates.every(Number.isFinite),species.id);
      return coordinates;
    }
    const left=pose(0.17,true,false), right=pose(0.68,true,false);
    assert.equal(animal.gait,'Swim');
    assert(left.some((v,i)=>Math.abs(v-right[i])>0.035),species.id+' paddle');
    const uphill=pose(0,false,true);
    assert.equal(animal.gait,'Scramble');
    assert(uphill.some((v,i)=>Math.abs(v-right[i])>0.035),species.id+' scramble');
    for(let i=0;i<24;i++) animal.advance(1/60,0.07,true,0,-1,false,false,0);
    assert.equal(animal.gait,species.authored?'Bound':'Gallop');
    animal.advance(1/60,0,false,0,0.53,false,false,0);
    assert.equal(animal.gait,species.authored?'Leap':'Gallop_Jump');
    if(species.authored){
      for(let i=0;i<40;i++) animal.advance(1/60,.055,true,.2,-1,false,false,0,0,0,0,-1,
        {active:true,water:true,speed:3.3,dig:0,lean:.35});
      const {paws}=animal.sampleGroundShadow(0,0,0,[1,0,0,0,1,0,0,0,1]);
      assert.equal(animal.gait,'Slide');
      assert.ok(Math.min(paws[2],paws[6],paws[10],paws[14])<-.028,species.id+' paws compress the waterline');
    }
    assert(animal.contactSurfaces()[0].positions.every(Number.isFinite));
    animal.dispose();
  }
});

test('the fox releases its forepaws while the hind paws still support the launch', async t => {
  t.mock.method(globalThis, 'fetch', async url => new Response(await readFile(url)));
  const fox = await loadPlayerAnimal(new Proxy({}, {get: () => () => {}}), {}, baseSkeleton);
  function soles() {
    let fore = Infinity, hind = Infinity;
    for (const {positions} of fox.contactSurfaces()) {
      for (let i = 0; i < positions.length; i += 3) {
        const y = positions[i+1], z = positions[i+2];
        if (z > 0.17) fore = Math.min(fore,y);
        if (z < -0.12 && z > -0.50) hind = Math.min(hind,y);
      }
    }
    return {fore,hind};
  }
  const rest = soles();
  for (let i = 0; i < 6; i++) {
    fox.advance(1/60,0,false,0,-1,false,false,0,0,0,0,i/6);
    const {fore,hind} = soles();
    assert(Math.abs(hind-rest.hind) < 0.025,'hind paw stays within reach of the ground');
    if (i === 5) assert(fore-hind > 0.045,'forepaws release before the hind push');
  }
  fox.dispose();
});

test('the walking fox bends its waist to both sides over a straight stride', async t => {
  t.mock.method(globalThis, 'fetch', async url => new Response(await readFile(url)));
  const fox = await loadPlayerAnimal(new Proxy({}, {get: () => () => {}}), {}, baseSkeleton);
  const positions = fox.contactSurfaces()[0].positions;
  // Track the same flank vertices through the stride. A rigid sideways shift
  // of the whole animal cancels when comparing the waist with the two ends.
  const bands = [-0.32, 0, 0.25].map(z => {
    const indices = [];
    for (let i = 0; i < positions.length; i += 3) {
      if (Math.abs(positions[i+2]-z)<0.09 && positions[i+1]>0.39 && positions[i+1]<0.67) indices.push(i);
    }
    assert(indices.length > 0);
    return indices;
  });
  const bends = [];
  for (let i = 0; i < 96; i++) {
    fox.advance(1/60, 0.94/48, false, 0, -1, false, false, 0);
    if (i < 48) continue;
    fox.contactSurfaces();
    const [hip, waist, chest] = bands.map(band => band.reduce((sum, j) => sum+positions[j], 0)/band.length);
    bends.push(waist-(hip+chest)/2);
  }
  assert(Math.min(...bends)<-0.01 && Math.max(...bends)>0.01);
  fox.dispose();
});


test('a seed reproduces the individual while preserving the codex family traits', () => {
  assert.equal(tarnids.length,4);
  for(const family of tarnids) {
    const first=individual(family,73421), second=individual(family,3781);
    assert.deepEqual(first,individual(family,73421));
    assert.notDeepEqual(first.build,second.build);
    assert.notDeepEqual(first.coat,second.coat);
    assert.equal(first.tails,second.tails);
    assert.equal(first.form,second.form);
  }
  assert.equal(animalById('Aven').tails,4);
  assert.equal(animalById('Bracken').tails,2);
});

test('family part rolls stay symmetric and sole shaping keeps its ground height', () => {
  for(const family of tarnids) {
    const ears=new Set();
    for(let seed=0;seed<64;seed++) {
      const {anatomy}=individual(family,seed);
      ears.add(anatomy.ears);
      for(const [x,y,z] of [[3.35,-12,0],[3.35,9,0],[3,-8,17],[2.5,-21,21]]) {
        const left=sculpt([x,y,z],[x,y,z],anatomy);
        const right=sculpt([-x,y,z],[-x,y,z],anatomy);
        assert.ok(left.every(Number.isFinite));
        assert.deepEqual(right,[-left[0],left[1],left[2]]);
        if(z===0) assert.equal(left[2],0);
      }
    }
    assert.deepEqual(ears,new Set(family.parts[2].split('/')));
  }
});

// Inspect the colours submitted to the renderer. A second stripe on the bottom
// used to show up especially clearly when the four plumes streamed back to swim.
function checkRivergalePlumes(normals, joints, colours) {
  const hair = Math.round(PLUME_HAIR * 65535), skin = Math.round(PLUME_SKIN * 65535);
  const blue = new Set(), khaki = new Set();
  for (let i = 0; i < normals.length / 3; i++) {
    const k = 4 * i, material = colours[k + 3];
    if (material !== hair && material !== skin) continue;
    const r = colours[k], g = colours[k + 1], b = colours[k + 2];
    const aqua = Math.min(g, b) - r > .05 * 65535;
    const fawn = r - b > .08 * 65535 && g > b;
    if (!aqua && !fawn) continue;
    assert.equal(material, hair, 'tail highlights belong to guard hairs');
    assert.ok(normals[3 * i + 2] > 0, 'highlight faces the upper side of the tail');
    const tail = joints.subarray(k, k + 4).find(j => j >= 32 && j <= 35);
    assert.ok(tail !== undefined, 'highlight follows its plume joint');
    (aqua ? blue : khaki).add(tail);
  }
  assert.equal(blue.size, 4, 'blue fibres on every plume');
  assert.equal(khaki.size, 4, 'khaki fibres on every plume');
}

test('the four groomed families fit the draw and carry distinct claws on every toe joint', async t => {
  t.mock.method(globalThis,'fetch',async url=>new Response(await readFile(url)));
  for(const [id,toes] of [['Aven',4],['Bracken',4],['Basko',5],['Selka',4]]) {
    for(const seed of [0,73421]) {
      const buffers=[];
      const gl=new Proxy({bufferData:(_target,data)=>buffers.push(data)},{get:(o,k)=>o[k]??(()=>{})});
      const actor=await loadPlayerAnimal(gl,{},procedural(animalById(id)),seed);
      const [pos,normals,weights,joints,colours,,indices]=buffers;
      if (id === 'Aven') checkRivergalePlumes(normals, joints, colours);
      assert.ok(pos.length/3<=65535 && indices.every(i=>i<pos.length/3),id+' vertex range');
      const surface=actor.contactSurfaces()[0];
      if(id==='Basko') {
        // A failed cheek projection once pulled a lid corner onto the nasal
        // bridge. Check the actual generated rims on both sides of the skull.
        const eyes=[[],[]];
        for(let i=0;i<pos.length/3;i++) if(colours[4*i+3]===Math.round(CORNEA*65535)) {
          const x=pos[3*i];
          eyes[Number(x>0)].push(Math.abs(x));
        }
        for(const eye of eyes) assert.ok(eye.length>0 && Math.min(...eye)>.0018,'separate Panda eye rims');
        assert.ok(Math.abs(Math.min(...eyes[0])-Math.min(...eyes[1]))<1e-7,'mirrored Panda eye rims');
      }
      for(const joint of [44,46,48,50]) {
        // Find the gaps between the keratin tips across each skinned foot.
        const xs=[];
        let clawFront=Infinity, soleFront=Infinity;
        for(let i=0;i<pos.length/3;i++) {
          if(weights[4*i]!==1 || joints[4*i]!==joint || colours[4*i+3]!==0) continue;
          xs.push(pos[3*i]);
          clawFront=Math.min(clawFront,pos[3*i+1]);
        }
        for(let i=0;i<surface.bind.length/3;i++) {
          if(surface.joints[4*i]===joint && surface.weights[4*i]>.5) {
            soleFront=Math.min(soleFront,surface.bind[3*i+1]);
          }
        }
        xs.sort((a,b)=>a-b);
        assert.ok(xs.length>0 && Number.isFinite(soleFront),id+' missing paw');
        const gap=(xs.at(-1)-xs[0])/(toes-1)*.28;
        assert.equal(1+xs.filter((x,i)=>i>0 && x-xs[i-1]>gap).length,toes,id+' digit count');
        assert.ok(clawFront<soleFront && soleFront-clawFront<.001,id+' claw seated in toe');
      }
      actor.dispose();
    }
  }
});

test('talk opens the jaw independently of the nose and wag leaves the head alone', async t => {
  t.mock.method(globalThis,'fetch',async url=>new Response(await readFile(url)));
  for(const family of tarnids) {
    const palettes=[];
    const gl=new Proxy({bufferSubData:(_target,_offset,p)=>palettes.push(p.slice())},
      {get:(obj,key)=>obj[key]??(()=>{})});
    const shader={u:name=>name};
    const actors=await Promise.all([0,1,2].map(()=>loadPlayerAnimal(gl,shader,procedural(family))));
    actors[1].emote('talk');
    actors[2].emote('wag');
    let jawMoved=false, tailMoved=false;
    for(let step=0;step<75;step++) {
      palettes.length=0;
      for(const animal of actors) {
        animal.advance(1/30,.035,false,0,-1,false,false,0);
        animal.draw([0,0,0],[1,0,0,0,1,0,0,0,1],0);
      }
      const [idle,talk,wag]=palettes, head=8*16, jaw=talk.length-16;
      assert.deepEqual(idle.slice(head,head+16),wag.slice(head,head+16));
      jawMoved ||= talk.slice(jaw).some((v,i)=>Math.abs(v-talk[head+i])>.01);
      tailMoved ||= wag.slice(32*16,33*16).some((v,i)=>Math.abs(v-idle[32*16+i])>.01);
    }
    assert.ok(jawMoved && tailMoved,family.id);
    assert.deepEqual(palettes[0],palettes[1]);
    assert.deepEqual(palettes[0],palettes[2]);
    for(const actor of actors) actor.dispose();
  }
});

test('the resting Tarnid foreankles support the shoulders through the idle cycle', async t=>{
  t.mock.method(globalThis,'fetch',async url=>new Response(await readFile(url)));
  let palette;
  const gl=new Proxy({bufferSubData:(_loc,_offset,m)=>palette=m},{get:(o,k)=>o[k]??(()=>{})});
  for(const id of ['Basko','Aven']) {
    const species=procedural(animalById(id)), animal=await loadPlayerAnimal(gl,{u:name=>name},species);
    for(let frame=0;frame<120;frame++) {
      animal.advance(1/60,0,false,0,-1,false,false,0);
      animal.draw([0,0,0],[1,0,0,0,1,0,0,0,1],0);
      // Project the bind-space joint centres onto the forward axis in metres.
      const forward=(joint,x,y,z)=>{
        const i=joint*16;
        return species.scale*(palette[i+2]*x+palette[i+6]*y+palette[i+10]*z+palette[i+14]);
      };
      for(const [side,leg,foot] of [[1,18,45],[-1,21,49]]) {
        const shoulder=forward(leg,side*.0033,-.0094,.0146);
        const ankle=forward(foot,side*.0033,-.0105,.0022);
        assert.ok(Math.abs(ankle-shoulder)<.018,id+' supporting foreankle');
      }
    }
    animal.dispose();
  }
});
