import test from 'node:test';
import assert from 'node:assert/strict';
import { approachWalks, caveCenter, caveMouth, archCrestOffset, archPoint, crestWalk, groundTrails, hollowArch, meadowDistance, inRestArea, overlooks, rangeWalks, riverFlow, riverX, shoreWalk, spring, terrainHeight, trail, trailCover, trailDistance, valleyWalks, waterLevel } from '../demo/landmarks.js';
import { createCaveHill, caveAxis } from '../demo/ridge-landmark.js';

test('the full tread of every valley walk survives spatial bin boundaries', () => {
  for (const route of groundTrails) {
    for (let i = 1; i < route.length; i++) {
      const [x, z] = route[i - 1], dx = route[i][0] - x, dz = route[i][1] - z;
      const length = Math.hypot(dx, dz), steps = Math.ceil(length / 0.25);
      for (let j = 0; j <= steps; j++) {
        const cx = x + dx * j / steps, cz = z + dz * j / steps;
        assert.ok(trailDistance(cx, cz) < 1e-8);
        for (const side of [-0.5, 0.5]) assert.equal(trailCover(cx - side * dz / length, cz + side * dx / length), 1);
      }
    }
  }
});

test('all marked walks connect to the shore at shared junctions', () => {
  const key=([x,z]) => [x,z].join(',');
  const walks=[...groundTrails,crestWalk], visited=new Set([key(shoreWalk[1])]);
  const pending=new Set(walks);
  for (let size=-1; pending.size && size!==pending.size;) {
    size=pending.size;
    for (const walk of pending) {
      if (!walk.some(p=>visited.has(key(p)))) continue;
      for (const p of walk) visited.add(key(p));
      pending.delete(walk);
    }
  }
  assert.equal(pending.size,0,'an inked trail is disconnected from the trail network');
  const ford=approachWalks.ford.find(([x,z])=>z===-25 && x===riverX(z));
  assert.ok(ford);
  assert.ok(waterLevel(...ford)-terrainHeight(...ford,2)<.4);
});

test('the shore track follows the bank and joins the shelf beneath the arch', () => {
  assert.deepEqual(shoreWalk.at(-1), valleyWalks.shelf[0].slice(0,2));
  const [x,z] = shoreWalk[1];
  assert.equal(terrainHeight(x,z,1.2),1.2);
  assert.equal(terrainHeight(x,z,2.6),2.6);
  assert.deepEqual(valleyWalks.cave.at(-1).slice(0,2),caveMouth);
});

test('the arch leaves the falls channel and both gravel banks clear', () => {
  const arch = createCaveHill((x,z) => terrainHeight(x,z,6));
  const oldSpur = archPoint(-20.7, archCrestOffset(-20.7)+5.6);
  assert.equal(arch.spanAt(...oldSpur), null, 'the isolated western fin should leave clear ground');
  // The shaped channel extends 5.45 m from its centre. Keep another metre
  // clear so an animal walking the bank cannot catch the toes of the arch.
  for (let z=-49; z<=-22; z+=0.25) {
    for (let lane=-6.5; lane<=6.5; lane+=0.25) {
      assert.equal(arch.spanAt(riverX(z)+lane,z),null,`rock in the river corridor at ${lane}, ${z}`);
    }
  }
});

test('both banks of the shallow ford stay below the uphill walking limit', () => {
  const z = -25, x = riverX(z);
  const height = offset => terrainHeight(x + offset, z, 4);
  assert.ok(Math.abs(waterLevel(x, z) - height(0) - 0.32) < 1e-8);
  let previous = height(-4);
  for (let i = 1; i <= 80; i++) {
    const next = height(-4 + i * 0.1);
    assert.ok(Math.abs(next - previous) / 0.1 < 0.65);
    previous = next;
  }
});

test('the hill cave has a continuous animal-width passage between two open ends', () => {
  const ground=(x,z)=>terrainHeight(x,z,4), hill=createCaveHill(ground);
  assert.deepEqual(valleyWalks.archAscent.at(-1).slice(0,2),crestWalk[0]);
  const [cx,cz]=caveCenter;
  for (const lane of [-.55,0,.55]) for(let depth=-17;depth<=7;depth+=.25){
    const x=cx+caveAxis(depth)+lane,z=cz+depth,span=hill.spanAt(x,z);
    assert.ok(span.bottom-ground(x,z)>2 && span.top>span.bottom+.25);
  }
  for (const depth of [-20,10]) assert.equal(hill.spanAt(cx,cz+depth),null);
  for(let x=cx-14;x<cx+14;x+=.5) for(let z=cz-19;z<cz+9;z+=.5){
    const span=hill.spanAt(x,z);
    if(span) assert.ok(span.top-ground(x,z)<7);
  }
});

test('both shoulders of the shelf bypass clear the cave roof and exit boulder', () => {
  const hill=createCaveHill(()=>0);
  for(const route of [valleyWalks.shelf,valleyWalks.springSpur,rangeWalks.east]){
    for(let i=1;i<route.length;i++){
      const [a,b]=route[i-1],[c,d]=route[i],length=Math.hypot(c-a,d-b);
      for(let step=0;step<=Math.ceil(length*4);step++){
        const t=step/Math.ceil(length*4);
        for(const side of [-1.1,0,1.1]){
          const x=a+(c-a)*t+side*(d-b)/length,z=b+(d-b)*t-side*(c-a)/length;
          assert.equal(hill.spanAt(x,z),null);
          assert.ok(Math.hypot(x-45.05,z+37.15)>4.26);
        }
      }
    }
  }
});

test('outer treads stay below walking grade and meet at the same elevation', () => {
  for (const [name, route] of Object.entries(rangeWalks)) {
    for (let i = 1; i < route.length; i++) {
      const [x, z, y] = route[i - 1], [tx, tz, ty] = route[i], length = Math.hypot(tx - x, tz - z);
      assert.ok(Math.abs(ty - y) / length < 0.80, name);
      const steps = Math.ceil(length * 4);
      for (let j = 0; j <= steps; j++) {
        const u = j / steps, px = x + (tx - x) * u, pz = z + (tz - z) * u;
        if (Math.max(Math.abs(px), Math.abs(pz)) < 65) continue;
        const h = terrainHeight(px, pz, 24);
        assert.ok(h > waterLevel(px, pz) - 1.25, name);
        // The spring shore cuts into the tread where it approaches the water.
        if (Math.hypot(px - spring.x, pz - spring.z) > 33) assert.ok(Math.abs(h - (y + u * (ty - y))) < 0.01, name);
      }
    }
  }
  assert.deepEqual(rangeWalks.west.at(-1), rangeWalks.headwaters.at(-1));
  assert.deepEqual(rangeWalks.south.at(-1), rangeWalks.west[3]);
  assert.deepEqual(rangeWalks.east.at(-1), rangeWalks.south[3]);
});

test('the spring has a still surface and drains continuously to the original river', () => {
  assert.equal(waterLevel(spring.x, spring.z), spring.level);
  assert.ok(terrainHeight(spring.x, spring.z, 15) < spring.level - 1.25);
  assert.equal(riverFlow(spring.z, spring.level), 0);
  let last = spring.level;
  for (let z = spring.z; z <= -60; z += 0.1) {
    const x = riverX(z), level = waterLevel(x, z);
    assert.ok(level <= last + 1e-8 && last - level < 0.015);
    assert.ok(terrainHeight(x, z, 22) < level);
    last = level;
  }
  assert.equal(riverFlow(-60, last), 1);
  assert.equal(riverFlow(0, 0), 0);
});

test('inner switchbacks allow a continuous climb in either direction', () => {
  for (const route of [trail, ...Object.values(valleyWalks)]) {
    for (let i = 1; i < route.length; i++) {
      const [x, z] = route[i - 1], dx = route[i][0] - x, dz = route[i][1] - z;
      const length = Math.hypot(dx, dz), steps = Math.ceil(length * 6);
      let previous = terrainHeight(x, z, 8);
      for (let j = 1; j <= steps; j++) {
        const height = terrainHeight(x + dx * j / steps, z + dz * j / steps, 8);
        assert.ok(Math.abs(height - previous) * steps / length < 0.40);
        previous = height;
      }
    }
  }
});

test('the level centre of each inner overlook stays clear of trees and boulders', () => {
  for (const [x, z, y, rx, rz] of overlooks) {
    if (Math.max(Math.abs(x), Math.abs(z)) > 56) continue;
    for (let i = 0; i < 16; i++) {
      const angle = 2 * Math.PI * i / 16;
      const px = x + rx * 0.55 * Math.cos(angle), pz = z + rz * 0.55 * Math.sin(angle);
      assert.ok(Math.abs(terrainHeight(px, pz, 8) - y) < 0.01);
      assert.ok(inRestArea(px, pz));
    }
  }
});

test('the west arm carries swimming depth across the join and the south meadow reaches both walks', () => {
  for (let x=-51; x<=-21; x+=.25)
    assert.ok(waterLevel(x,15)-terrainHeight(x,15,5)>1.5);
  const route=approachWalks.meadow;
  assert.deepEqual(route[0],shoreWalk[0]);
  assert.deepEqual(route.at(-1),valleyWalks.terrace[1].slice(0,2));
  assert.ok(route.some(([x,z])=>meadowDistance(x,z)<.25));
  for (let i=1; i<route.length; i++) {
    const [x,z]=route[i-1], [tx,tz]=route[i];
    for (let j=0;j<=24;j++) {
      const px=x+(tx-x)*j/24,pz=z+(tz-z)*j/24;
      assert.ok(terrainHeight(px,pz,5)-waterLevel(px,pz)>.5);
      assert.ok(trailDistance(px,pz)<1e-6);
    }
  }
});
