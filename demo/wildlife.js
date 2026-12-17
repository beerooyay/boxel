import { animalById } from './animal-catalog.js';
import { loadPlayerAnimal } from './fox.js';
import { locationOf } from './valley-layout.js';

// Survey coordinates locate each clearing in the valley. Loop radii remain in
// physical metres so an individual covers the same distance in each gait cycle.
const homes = [
  ['Bracken',  16,    32.5, 2.30, 1.40], // meadow at the treeline
  ['Aven',  -30,    48,   2.70, 1.80], // woodland clearing
  ['Basko',   77.5, -32,   2.65, 1.75], // eastern rock shelf
  ['Selka',   -32,   -78,   2.15, 1.70], // northern uplands
];
const TAU = Math.PI * 2, SAMPLES = 48;
const smooth = x => { const u = Math.max(0, Math.min(1, x)); return u*u*(3-2*u); };

function makeRoute([name, x, z, rx, rz], i, ground) {
  const [cx,cz] = locationOf([x,z]);
  const species = animalById(name), scale = species.scale;
  const samples = new Float32Array(3 * (SAMPLES + 1));
  let y0 = Infinity, y1 = -Infinity;
  // Sample the rendered terrain during world construction. Use the support
  // under the whole body to pitch and roll the animal as it crosses the slope.
  for (let j = 0; j <= SAMPLES; j++) {
    const a = TAU * j / SAMPLES, x = cx + rx*Math.cos(a), z = cz + rz*Math.sin(a);
    const h = ground(x, z), span = 1.7 * scale;
    samples[3*j] = h;
    samples[3*j+1] = (ground(x+span,z)-ground(x-span,z))/(2*span);
    samples[3*j+2] = (ground(x,z+span)-ground(x,z-span))/(2*span);
    y0 = Math.min(h, y0); y1 = Math.max(h, y1);
  }
  const reach = 5.4*scale;
  return { species, cx, cz, rx, rz, samples, offset: i * 7.17 + 1.2,
    move: 4.5 + (i % 3)*0.85, rest: 4.8 + ((i*7) % 5)*0.92,
    origin: new Float32Array([cx + rx, samples[0], cz]), basis: new Float32Array(9),
    bounds: { x0: cx-rx, z0: cz-rz, y0: y0-reach, y1: y1+7*scale, pad: reach },
    sampledAt: -Infinity, retryAt: 0, actor: null, loading: false, selected: false };
}

function place(animal, t) {
  const { cx, cz, rx, rz, samples, move, rest, offset, origin, basis } = animal;
  const clock = t + offset, leg = Math.floor(clock/(move+rest)), elapsed = clock % (move+rest);
  const progress = leg + smooth(elapsed/move), angle = TAU * (progress/4 % 1);
  const c = Math.cos(angle), s = Math.sin(angle);
  const k = angle*SAMPLES/TAU, j = Math.min(SAMPLES-1, Math.floor(k)), f = k-j;
  const at = 3*j;
  const h = samples[at] + f*(samples[at+3]-samples[at]);
  const gx = samples[at+1] + f*(samples[at+4]-samples[at+1]);
  const gz = samples[at+2] + f*(samples[at+5]-samples[at+2]);
  origin[0] = cx + rx*c; origin[1] = h; origin[2] = cz + rz*s;
  const dx = -rx*s, dz = rz*c, dy = gx*dx + gz*dz;
  const forward = Math.hypot(dx, dy, dz), up = Math.hypot(gx, 1, gz);
  basis[3] = -gx/up; basis[4] = 1/up; basis[5] = -gz/up;
  basis[6] = dx/forward; basis[7] = dy/forward; basis[8] = dz/forward;
  basis[0] = basis[4]*basis[8] - basis[5]*basis[7];
  basis[1] = basis[5]*basis[6] - basis[3]*basis[8];
  basis[2] = basis[3]*basis[7] - basis[4]*basis[6];
  const u = Math.min(1, elapsed/move);
  animal.speed = forward * TAU/4 * 6*u*(1-u)/move;
}

export function createWildlife(gl, shader, ground, outsideView, coarse) {
  const animals = homes.map((home, i) => makeRoute(home, i, ground));
  const visible = coarse ? 38 : 52, preload = visible + 10;
  let pending = 0;
  async function request(animal) {
    pending++; animal.loading = true;
    try {
      animal.actor = await loadPlayerAnimal(gl, shader, animal.species, 0, coarse ? 768 : 0);
    } catch (error) {
      animal.retryAt = performance.now() + 15000;
      console.warn(error);
    } finally {
      animal.loading = false; pending--;
    }
  }
  function update(t, eye, selectedId) {
    for (const a of animals) {
      const dx = a.cx-eye[0], dz = a.cz-eye[2];
      a.selected = a.species.id === selectedId;
      const distance2 = dx*dx+dz*dz;
      a.nearby = !a.selected && distance2 <= preload*preload;
      // Keep a buffer around the preload boundary to avoid reloading on turns.
      if (a.actor && (a.selected || distance2 > (preload+16)**2)) {
        a.actor.dispose();
        a.actor=null;
        a.sampledAt=-Infinity;
      }
      if (!a.nearby) continue;
      if (!a.actor && !a.loading && pending < (coarse ? 1 : 2) && performance.now() >= a.retryAt) request(a);
      place(a, t);
    }
  }
  function draw(planes, eye, t, bind) {
    let bound = false;
    for (const a of animals) {
      if (!a.nearby || !a.actor || outsideView(planes, a.bounds, 2*a.rx, 2*a.rz)) continue;
      const dx = a.origin[0]-eye[0], dz = a.origin[2]-eye[2], d2 = dx*dx+dz*dz;
      if (d2 > visible*visible) continue;
      if (!bound) { bind(shader); bound = true; }
      // Reuse the same palette in the reflection. At range the legs occupy few pixels.
      if (t !== a.sampledAt && (d2 < 18*18 || t < a.sampledAt || t-a.sampledAt >= 1/24)) {
        // On return to view, start from the current walking speed rather than
        // feeding an entire absence into the locomotion controller.
        const dt = Math.min(.1, Math.max(1/120, t-a.sampledAt));
        a.actor.advance(dt, dt*a.speed, false, 0, -1, false, false, 0);
        a.sampledAt = t;
      }
      a.actor.draw(a.origin, a.basis, 0);
    }
  }
  return { update, draw, state: () => animals.filter(a => !a.selected).map(a => ({
    name: a.species.id, home: [a.cx,a.cz], loaded: Boolean(a.actor),
    position: a.nearby ? Array.from(a.origin) : null, gait: a.nearby ? a.actor?.gait ?? null : null
  })) };
}
