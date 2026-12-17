import test from 'node:test';
import assert from 'node:assert/strict';
import { bakeMeadow } from '../demo/meadow.js';

test('crossing the valley evicts detail, then restores the same roots and contact indices', () => {
  const live = new Set();
  let bound;
  const gl = new Proxy({
    createVertexArray: () => ({}),
    createBuffer() {
      const buffer = {};
      live.add(buffer);
      return buffer;
    },
    bindBuffer(_,buffer) { bound=buffer; },
    bufferData(_,data) { bound.data=data.slice(); },
    deleteBuffer(buffer) { assert.ok(live.delete(buffer)); },
  }, {get:(obj,key) => obj[key] ?? (()=>{})});
  const grass = bakeMeadow({
    gl, shader:{u:()=>0}, half:64, density:2, heightRange:[0,2], heightAt:()=>1,
    contact:true, outsideView:()=>false, rng:seed=>()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296),
    habitatAt(x,z,data,i) { data[i]=1; data[i+1]=.5; }
  });
  const base = live.size;
  const visit = (x,z) => {
    const groups=grass.nearRoots(x,z,2.4);
    assert.ok(groups.length);
    return groups.map(({base,size})=>[base,size]);
  };
  const first = visit(-60,-60);
  const original = [...live].slice(-2);
  for(let z=-60;z<64;z+=8) for(let x=-60;x<64;x+=8) visit(x,z);
  assert.ok(original.every(buffer=>!live.has(buffer)));
  assert.ok(live.size<=base+2*128);
  assert.deepEqual(visit(-60,-60),first);
  assert.deepEqual([...live].slice(-2),original);
});

test('mobile turns and tile eviction reuse GPU resources and preserve contact data', () => {
  let objects=0, bound, lastUpload;
  const gl=new Proxy({
    createVertexArray(){objects++;return {};},
    createBuffer(){objects++;return {};},
    bindBuffer(_,buffer){bound=buffer;},
    bufferData(_,data){bound.bytes=data.byteLength??data;},
    bufferSubData(_,offset,data,start=0,size=data.length){
      assert.ok(offset+2*size<=bound.bytes);
      lastUpload=data.slice(start,start+size);
    },
  },{get:(obj,key)=>obj[key]??(()=>{})});
  const grass=bakeMeadow({
    gl,shader:{u:()=>0},half:64,density:2,heightRange:[0,2],heightAt:()=>1,
    contact:true,touch:true,outsideView:()=>false,
    rng:seed=>()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296),
    habitatAt(x,z,data,i){data[i]=1;data[i+1]=.5;}
  });
  const initial=objects;
  const visit=(x,z)=>grass.nearRoots(x,z,2.4).map(({base,size})=>[base,size]);
  const first=visit(-60,-60), indices=lastUpload;
  for(let z=-60;z<64;z+=8) for(let x=-60;x<64;x+=8) {
    visit(x,z);
    grass.draw(null,[x,2,z],1,()=>0);
  }
  assert.equal(objects,initial);
  assert.deepEqual(visit(-60,-60),first);
  assert.deepEqual(lastUpload,indices);
});
