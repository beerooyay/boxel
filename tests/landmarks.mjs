import test from 'node:test';
import assert from 'node:assert/strict';
import { approachWalks, archCrestOffset, archPoint, crestWalk, groundTrails, hollowArch, meadowDistance, inRestArea, overlooks, rangeWalks, riverFlow, riverX, shoreWalk, spring, terrainHeight, trail, trailCover, trailDistance, valleyWalks, waterLevel } from '../demo/landmarks.js';
import { createRidgeArch } from '../demo/ridge-landmark.js';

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
  const ground = (px,pz) => terrainHeight(px,pz,1.2);
  const arch = createRidgeArch(ground);
  const [cx,cz] = hollowArch;
  for (let offset=-2; offset<=2; offset+=.5) {
    const span = arch.spanAt(cx,cz+offset);
    assert.ok(span.bottom > ground(cx,cz+offset)+4);
    assert.ok(span.top > span.bottom);
  }
});

test('the arch leaves the falls channel and both gravel banks clear', () => {
  const arch = createRidgeArch((x,z) => terrainHeight(x,z,6));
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

test('the eastern switchbacks meet a continuous paw-width tread on the actual arch roof', () => {
  const ground = (x,z) => terrainHeight(x,z,8), arch = createRidgeArch(ground);
  assert.deepEqual(valleyWalks.archAscent[0],rangeWalks.east[2]);
  assert.deepEqual(valleyWalks.archAscent.at(-1).slice(0,2),crestWalk[0]);
  const walk=[...valleyWalks.archAscent,...crestWalk.slice(1)];
  for (let i=1; i<walk.length; i++) {
    const [x,z]=walk[i-1], dx=walk[i][0]-x, dz=walk[i][1]-z;
    const length=Math.hypot(dx,dz), steps=Math.ceil(length*10);
    for (const side of [-0.55,0,0.55]) {
      let last;
      for (let j=0; j<=steps; j++) {
        const px=x+dx*j/steps-side*dz/length, pz=z+dz*j/steps+side*dx/length;
        const y=Math.max(ground(px,pz),arch.spanAt(px,pz)?.top ?? -Infinity);
        if (j) assert.ok(Math.abs(y-last)*steps/length < 0.7, `excessive grade along arch segment ${i}`);
        last=y;
      }
    }
  }
  // The tunnel needs headroom under its span. The new lookout is farther
  // west, on the solid abutment where the bottom meets the terrain.
  const [x,z]=hollowArch, span=arch.spanAt(x,z);
  assert.ok(span.top > ground(x,z)+17 && span.bottom > ground(x,z)+7);
  const [lx,lz]=crestWalk.at(-1), lookout=arch.spanAt(lx,lz);
  assert.ok(lookout.top>ground(lx,lz)+17);
  for(const dx of [-1,0,1]) for(const dz of [-1,0,1]) {
    assert.ok(Math.abs(arch.spanAt(lx+dx,lz+dz).top-lookout.top)<.45);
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
