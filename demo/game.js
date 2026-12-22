import { mobileCamera, mobileSession } from './mobile-camera.js';
import {rules} from './power-rules.js';
import {atmosphere,windDebris} from './element-air.js';
import {elementContacts,contactMap} from './element-contact.js';
import {createFields,PATH,TEMPEST,LANCE,SKIP,settledStone} from './elements.js';
import {elementRenderer} from './element-renderer.js';
import {bindFieldMenu} from './field-menu.js';
import {powerMenu,powerKeys,FREE_BEND} from './powers.js';
import {currentPhysics} from './current-physics.js';
import { chargeLight, visibleCurrent, barricadeMove, createBend, createCurrent, bendField } from './water-bend.js';
import { aquaticMeadow, aquaticVertex, aquaticFragment } from './aquatic-meadow.js';
import { createWaterfall, crestGLSL, fallsBounds, landingAt, lipZ, plungeGLSL, swimmerWaterlineGLSL } from './waterfall.js';
import { basinGrid, mobileBasin, createWaterSurface, waterTexture, waterSurfaceGLSL } from './water-surface.js';
import { bootPivots, createPawContacts, createPawTracks, pawImpulse, skidGLSL, setSkid } from './paw-tracks.js';
import { pawToeCount } from './tarnid-limbs.js';
import { createWaterSpray } from './water-spray.js?bursts=2';
import { createSwimWake, swimmerWakeGLSL } from './swim-wake.js';
import { walkSpeed, runSpeed, surfSpeed, advanceFlight, followFlightHeight, jumpDuration, requestJump, steerFox } from './fox-motion.js';
import { tarnidSlide } from './tarnid-slide.js';
import { foxController } from './gamepad.js';
import { specimenCount, caveDrumcaps, drumcapBeds, amberStones, clearingAt, fieldActivities, fieldSpecimens } from './field-sites.js';
import { createFieldHud } from './field-hud.js';
import { bladeStateGLSL, solveGLSL, stampGLSL, knotsFragment, stampFragment, createBladeContact } from './blade-contact.js';
import { contactVolume, contactGLSL } from './fox-contact.js';
import { createWildlife } from './wildlife.js';
import { animalProgram } from './animal-rig.js';
import { loadPlayerAnimal } from './fox.js';
import { explorer, playableAnimals, playableById, primaryAnimal, individualSeed } from './animal-catalog.js';
import { DAY_RATE, TIMELAPSE_SECONDS, timelapseTravel } from './sky-clock.js';
import { bindCapture } from './capture.js';
import { floraPalette, understoryPigment, writeMeadowColour } from './flora-palette.js';
import { createWind, windDirection, windShader, canopyWind, canopyWindShader } from './wind.js';
import { bakeTrailMaterial } from './trail-material.js';
import { loadLeafSprays, uploadLeafSprays, sprayGLSL, STRAP_ASPECT } from './leaf-spray.js';
import { barkTile, loadSurface, uploadSurface } from './surface-texture.js';
import { galaxyFragment } from './galaxy.js';
import { FieldTexture } from './field-texture.js';
import { bakeMeadow, MEADOW_TILE, BLADE_HEIGHT_RANGE, CLUMP, clumpGLSL, meadowLodGLSL, SISTER_ONE, SISTER_TWO, GrassPulses, grassPulseGLSL } from './meadow.js';
import { BrushField } from './brush.js';
import { waterBounds, mirrorRegion, mirrorTurnLimit } from './water-view.js';
import { walkingCorridor, walkingClearance, lowCanopyRadii } from './trail-clearance.js';
import { stoneBed, stoneDrop, stoneSpacing } from './stone-bed.js';
import { mountainPatches, visibleMountainRuns } from './mountain-patches.js';
import { coarsePatch } from './terrain-lod.js';
import { matureHeight, matureTrunkScale, forestStands, highCanopySites, treeFieldMask, treeFieldTiles } from './high-canopy.js';
import { createSailwings } from './fauna.js';
import { cloudSky, createClouds } from './clouds.js?tablet=2';
import { bakeCanopy, valleyAir, canopyShelter } from './atmosphere.js';
import { createAudio } from './audio.js';
import { bakeGroundLight, groundLight, localAirReach, mistFragment, viewRay } from './valley-light.js';
import { cameraJitter, depthRange, historyColor, temporalFragment } from './temporal.js';
import { animalShade, createAnimalShadow, createShadows } from './shadows.js';
// Tarn: sixty-five acres of lake shore and highlands on Tarn, under a ringed giant.
//
// The world remembers you through three boxel fields on the unbounded plane of 25 cm cells:
//   glow      bioluminescence in the moss and the water   D 0.046875 m²/s, k 0.45/s, 60 steps/s
//   moisture  wet feet, splashes, spore rain               D 0.046875 m²/s, k 0.04/s, 15 steps/s
//   wear      trails packed into the soil                  no spread, k 0.008/s, 15 steps/s
// Each is certified to stay within 1/255 of computing every cell, and only the 16 × 16 blocks
// that can still matter exist. The renderer sees the map through one R8 texture per field and
// re-uploads exactly the blocks the engine holds, clearing the ones it lets go.

import { scenicBeds, riverPlants } from './river-scenery.js';
import * as survey from './landmarks.js';
import { LAYOUT_SCALE, metres, surveyed, locationOf, lakeOutlets, outletAt, outletPoint, WORLD_HALF, VALLEY_HALF, meadowDistance, caveCenter, archStrike, hollowArch, spring, falls, riverLevel, inRestArea, overlooks, rangeWalks, summit, trail, valleyWalks, trailCover, trailDistance, riverX, riverCurrent, waterLevel } from './valley-layout.js';
import { createCaveHill, caveAxis } from './ridge-landmark.js';
import { companionWorlds, oceanAtlasFragment, skyBodies } from './worlds.js';
import { load } from '../ffi/boxel.js';

const EXTENT = 2 * WORLD_HALF, N = 2048, CELL = EXTENT / N;
// Keep the finite reference grid within its original memory budget. Diffusivity
// is in m²/s, so a wider cell uses a smaller neighbour weight per fixed step.
const FIELD_SPREAD = 3 * 0.125 ** 2 / CELL ** 2;
const LAKE = locationOf([-6, 8]);                                     // lake centre (x, z)
const WATER = 0;                                          // water level
const BOXEL = 0, DENSE = 1;
const MODE_NAME = { 0: 'boxel', 1: 'dense' };
const qs = new URLSearchParams(location.search);
const TEST = qs.has('test');
const preferReconstruction = !TEST && qs.has('reconstruct');
let reconstruct = preferReconstruction;
const GRASS_LAB = !TEST && qs.has('grass-lab');
const PLOT = { x: metres(15), z: metres(42), half: 5 };
const plotDistance = (x, z) => Math.max(Math.abs(x-PLOT.x), Math.abs(z-PLOT.z));
const touch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1;
const phone = touch && !TEST;
const session = phone ? mobileSession(window) : null;
const recovering = session?.recovery;
const lightMode = qs.has('light') || Boolean(recovering);
const lowMemoryPhone = phone && lightMode;
const mobileReconstruction = phone && !lightMode;
const lensEffects = !TEST && !GRASS_LAB && !lightMode;
session?.arm();
const bootStatus = message => { document.getElementById('status').textContent = message; };
bootStatus('Starting the graphics engine…');
const surfacesReady = Promise.all(['boulder-surface.jpg', 'bark-color.jpg', 'bark-normal.jpg',
  lightMode ? 'forest-floor-small.webp' : 'forest-floor.webp'].map(loadSurface));
const leafSpraysReady = loadLeafSprays(touch, lightMode);
if (touch) document.body.classList.add('touch');

// ---------------------------------------------------------------- noise + terrain (CPU)
function hash2(x, y) { let h = (x * 374761393 + y * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
function fbm(x, y, o = 4) { let s = 0, a = 0.5; for (let i = 0; i < o; i++) { s += a * vnoise(x, y); x = x * 2.03 + 17; y = y * 2.03 + 5; a *= 0.5; } return s; }
function ridged(x, y, footprint = 0, rounding = 0) {
  let height = 0, weight = 0.55;
  for (let i = 0; i < 5; i++) {
    // The far mesh cannot resolve every mineral ridge. Fade each octave to
    // its mean energy as the vertex spacing approaches its wavelength.
    const detail = footprint ? 1 - sm(0.22, 0.72, footprint) : 1;
    const slope = detail ? Math.abs(vnoise(x, y) * 2 - 1) : 1;
    // Round the cusp at the crest before sampling it on the mesh.
    const crest = slope < rounding ? 0.5 * (rounding + slope * slope / rounding) : slope;
    const ridge = 1 - crest;
    height += weight * (detail * ridge * ridge + (1 - detail) * 0.48);
    x = x * 2.1 + 3; y = y * 2.1 + 9; footprint *= 2.1; weight *= 0.5;
  }
  return height;
}
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// the lake's outline: an ellipse pushed around by lobes, coves and noise, so no stretch of shore is a circle. Measured
// in half-size coordinates, so the lake is twice the size the noise was drawn for and keeps its shape.
function lakeD(x, z) {
  x = surveyed(x) * 0.5; z = surveyed(z) * 0.5;
  const east = x - surveyed(LAKE[0]) * 0.5, north = z - surveyed(LAKE[1]) * 0.5;
  // Spread the basin widest away from the south entrance and the east trail.
  const dx = east / (east < 0 ? 1.40 : 1.32);
  const dz = north / (north < 0 ? 1.12 : 1.015);
  const th = Math.atan2(dz, dx);
  const wob = 1 + 0.17 * Math.sin(3 * th + 1.1) + 0.09 * Math.sin(5 * th - 0.4) + 0.05 * Math.sin(8 * th + 2.0)
    + 0.24 * (fbm(x * 0.07 + 31, z * 0.07 - 12, 3) - 0.5);
  return Math.hypot(dx, dz) / wob / 1.1;
}
const ISLET = [LAKE[0] + metres(6.8), LAKE[1] - metres(5.2)], ISLET_WIDTH = metres(8.05), ISLET_DEPTH = metres(5.95);
const OUTCROP = locationOf([34, -30]);                                // a rocky rise north-east of the lake
function outcrop(x, z) { return 1 - sm(metres(9), metres(27), Math.hypot(x - OUTCROP[0], (z - OUTCROP[1]) * 1.25)); }
function H(worldX, worldZ, footprint = 0, shapedBanks=true) {
  const x = surveyed(worldX), z = surveyed(worldZ);
  footprint = surveyed(footprint);
  const plot = GRASS_LAB ? plotDistance(worldX, worldZ) : Infinity;
  if (plot <= 5.6) return 1.8;
  // meadow: small undulation on rolling swells
  const meadow = 0.7 + 1.1 * fbm(x * 0.045 + 3, z * 0.045 - 1) + 0.25 * fbm(x * 0.22, z * 0.22, 3) + 3.2 * (fbm(x * 0.017 - 7, z * 0.017 + 5, 3) - 0.4);
  // Beyond this box even the longest possible lobe lies outside the bank.
  const d = Math.abs(x - surveyed(LAKE[0])) < 54 && Math.abs(z - surveyed(LAKE[1])) < 43 ? lakeD(worldX, worldZ) : 15;
  // a wadeable shelf all round the shore, then a drop into the basin
  const bowl = shapedBanks ? -0.42*(1-sm(7.5,10.4,d))-6.55*(1-sm(1,8.2,d))-0.23
                           : -0.6*(1-sm(8.5,10.8,d))-4.4*(1-sm(1,8.5,d))-0.35;
  const t = shapedBanks ? sm(9.0,14.2,d) : sm(9.6,14,d);
  let h = bowl * (1 - t) + meadow * t;
  const ix = x - surveyed(ISLET[0]), iz = z - surveyed(ISLET[1]);
  if (Math.abs(ix) < 15 && Math.abs(iz) < 12) {
    // A bedding shelf with a low landing to the east and a scalloped western scarp.
    const a = Math.atan2(iz, ix), lip = 1 + 0.14*Math.sin(3*a+0.7) + 0.085*Math.sin(5*a-1.1);
    const weathering = vnoise(x*0.60+3.8, z*0.48-9) - 0.5;
    const r = Math.hypot((ix+iz*0.21)/surveyed(ISLET_WIDTH), iz/surveyed(ISLET_DEPTH)) / (lip + 0.105*weathering);
    const apron = sm(-0.55,0.9,Math.cos(a-0.38));
    const crown = 2.05 - 0.035*ix + 0.13*(vnoise(x*0.65,z*0.65)-0.5);
    const shelf = crown - (0.32+0.85*apron)*sm(0.53,0.88+0.09*weathering,r)
      - (1.48-0.80*apron)*sm(0.72-0.14*weathering,1.05+0.16*apron,r);
    h += (shelf-h)*(1-sm(0.91,1.40,r));
  }
  // A continuous stone shoulder carries the trail. Fractured rock emerges on its flanks.
  const o = outcrop(worldX, worldZ);
  if (o > 0) {
    const shoulder = 4.3 + 1.35 * vnoise(x * 0.065 + 4, z * 0.065 - 2);
    const rough = sm(0.9, 4, survey.trailDistance(x, z));
    h += o * (shoulder + rough * 3.8 * (ridged(x * 0.05 + 4, z * 0.05 - 2) - 0.44)) * t;
  }
  const e = Math.hypot(x, z * 1.05);
  h += sm(40, 76, e) * (4 + 8 * fbm(x * 0.04 + 9, z * 0.04 + 2));
  // Keep the mountain skyline anchored to the original valley as the walks extend up its lower slopes.
  const edgeDistance = Math.max(Math.abs(x), Math.abs(z));
  const scale = edgeDistance > survey.VALLEY_HALF ? 2 - survey.VALLEY_HALF / edgeDistance : 1;
  const range = e * scale, m = sm(84, 520, range);
  if (m > 0) {
    const mx = x * scale, mz = z * scale;
    const drainage = Math.abs(2 * fbm(mx * 0.011 + 8, mz * 0.006 - 3, 3) - 0.85);
    h -= 9 * m * m * (1 - sm(0.02, 0.16, drainage));
    // broad ridges, and on their crests a second, sharper set: crags, horns and notches
    const rg = ridged(mx * 0.0035 + 2, mz * 0.0035 - 4, footprint * 0.009, 0.15);
    const crag = ridged(mx * 0.010 + 7, mz * 0.010 - 3, footprint * 0.032, 0.26);
    const foothills = sm(84, 170, range) * 5 * fbm(mx * 0.017, mz * 0.017, 3);
    const massif = vnoise(mx * 0.0027 - 2.1, mz * 0.0027 + 4.7);
    // Give each outer massif its own prominence and narrow its summit. The
    // lower saddles reveal the next ridge through the gap between peaks.
    const prominence = sm(145,270,edgeDistance)*rg*((massif-0.44)*76 + (rg-0.60)*55);
    h += m * m * (23 + 12*massif + 106 * rg + 11 * crag * crag * rg + prominence) + foothills;
  }
  const height = survey.terrainHeight(x, z, h, shapedBanks);
  return plot < 8.0 ? height + (1.8-height)*(1-sm(5.6, 8.0, plot)) : height;
}
function normalAt(x, z, e = 0.15) {
  const hx = H(x + e, z) - H(x - e, z), hz = H(x, z + e) - H(x, z - e);
  const l = Math.hypot(hx, 2 * e, hz);
  return [-hx / l, 2 * e / l, -hz / l];
}
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

// ---------------------------------------------------------------- the field engine: boxel, Rust compiled to wasm
// Surface events share a location. Each material response retains its own clock
// and diffusion tolerance, and renderers can read just the channels they use.
class TerrainState {
  constructor(glow, moisture, wear) {
    Object.assign(this, { glow, moisture, wear, layers: [glow, moisture, wear] });
  }
  contact(x, z, { glow = 0, moisture = 0, wear = 0 }) {
    if (glow > 0) this.glow.contact(x, z, glow);
    if (moisture > 0) this.moisture.contact(x, z, moisture);
    if (wear > 0) this.wear.deposit(x, z, 0, wear);
  }
}
const TOLERANCE = 1 / 255;
const SPECS = {
  glow: { spread: FIELD_SPREAD / 60, fade: 0.45 / 60, hz: 60, events: 1024 },
  moist: { spread: FIELD_SPREAD / 15, fade: 0.04 / 15, hz: 15, events: 64 },
  wear: { spread: 0, fade: 0.008 / 15, hz: 15, events: 1024 },
};
const cellOf = (m) => Math.floor(m / CELL);

/** The sparse field covers the whole plane. Its display uploads changed R8 regions inside the map.
 *  The dense reference steps the finite map and uploads its full image. */
class Layer {
  constructor(boxel, spec, tex) { Object.assign(this, { boxel, spec, tex, acc: 0, textureCache: new FieldTexture(N,MEADOW_TILE/CELL) }); }
  set(mode) {
    this.f?.free(); this.g?.free(); this.f = this.g = null; this.acc = 0; this.steps = 0; this.lastStepped = 0; this.lastSteps = 0;
    if (mode === BOXEL) this.f = this.boxel.field({ spread: this.spec.spread, fade: this.spec.fade, tolerance: TOLERANCE, events: this.spec.events });
    else this.g = this.boxel.grid(this.spec, -N / 2, -N / 2, N);
    this.textureCache.reset();
    clearTexture(this.tex);
    this.changed = false;
  }
  deposit(x, z, r, a) { (this.f || this.g).deposit(cellOf(x), cellOf(z), r, a); this.changed = true; }
  contact(x,z,energy) {
    const fx=x/CELL-0.5, fz=z/CELL-0.5, i=Math.floor(fx), j=Math.floor(fz);
    const u=fx-i, v=fz-j, field=this.f || this.g;
    field.deposit(i,j,0,energy*(1-u)*(1-v)); field.deposit(i+1,j,0,energy*u*(1-v));
    field.deposit(i,j+1,0,energy*(1-u)*v); field.deposit(i+1,j+1,0,energy*u*v);
    this.changed=true;
  }
  rain(a) { (this.f || this.g).rain(a); }
  get sheet() { return this.f ? this.f.sheet : this.g.sheet; }
  /** Take the steps owed for `dt` seconds at this field's own rate, a few at most. */
  advance(dt) {
    this.acc = Math.min(this.acc + dt * this.spec.hz, 4);
    const n = Math.floor(this.acc);
    if (n === 0) return;
    this.acc -= n;
    this.steps += n;
    (this.f || this.g).step(n);
    this.changed = true;
  }
  /** Send what changed to the texture. Returns bytes uploaded. */
  upload() {
    if (!this.changed) return 0;
    this.changed = false;
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    return this.g ? this.textureCache.uploadDense(gl, this.g, denseUpload) : this.textureCache.uploadSparse(gl, this.f);
  }
  stats() { return this.f ? this.f.stats() : { stepped: this.steps * N * N, blocks: N * N / 256, bytes: N * N * 8, live: 0, violations: 0, bound: 0 }; }
}

async function loadEngine() {
  let boxel;
  try {
    boxel = await load(fetch(new URL('./boxel.wasm', import.meta.url)));
  } catch (error) {
    if (!(error instanceof WebAssembly.CompileError)) throw error;
    boxel = await load(fetch(new URL('./boxel-basic.wasm', import.meta.url)));
  }
  return { kind: 'boxel · Rust → wasm', boxel };
}

// ---------------------------------------------------------------- GL helpers
const canvas = document.getElementById('gl');
const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: TEST, powerPreference: 'high-performance' });
if (!gl) fail('WebGL2 is not available in this browser.');
const cameraQueue = session && mobileCamera(gl,window,session);
if (phone && lightMode) {
  document.getElementById('lightStart').hidden = true;
  const notice = document.createElement('div');
  notice.className = 'status';
  notice.textContent = recovering ? 'Previous session interrupted · lighter graphics enabled' : 'Lighter graphics enabled';
  document.getElementById('status').after(notice);
}
function fail(msg) { const el = document.getElementById('err'); el.hidden = false; el.textContent = msg; throw new Error(msg); }

// Shaders compile in the GPU process, on worker threads where the driver allows it. Every program is queued here
// without waiting on it, so the compiles run while the valley is built, and the results are read once, in boot.
gl.getExtension('KHR_parallel_shader_compile');
const queuedPrograms = [];
function shader(type, src) {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  return s;
}
function program(vs, fs) {
  const p = gl.createProgram(), stages = [shader(gl.VERTEX_SHADER, HEAD + vs), shader(gl.FRAGMENT_SHADER, HEAD + COMMON + fs)];
  for (const s of stages) gl.attachShader(p, s);
  gl.linkProgram(p);
  queuedPrograms.push([p, stages]);
  const cache = {};
  p.u = (n) => (n in cache ? cache[n] : (cache[n] = gl.getUniformLocation(p, n)));
  return p;
}
/** Stop at the first program that failed to compile or link, with its numbered source. */
function checkPrograms() {
  for (const [p, stages] of queuedPrograms.splice(0)) {
    // a one-shot bake may already have used and deleted its program
    const live = gl.isProgram(p);
    if (live && !gl.getProgramParameter(p, gl.LINK_STATUS)) {
      for (const s of stages) {
        if (gl.getShaderParameter(s, gl.COMPILE_STATUS)) continue;
        console.error(gl.getShaderSource(s).split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n'));
        fail('shader: ' + gl.getShaderInfoLog(s));
      }
      fail('link: ' + gl.getProgramInfoLog(p));
    }
    // The linked executable survives releasing its compiler inputs.
    for (const s of stages) {
      if (live) gl.detachShader(p, s);
      gl.deleteShader(s);
    }
  }
}
function uploadBuffer(target, data, usage = gl.STATIC_DRAW) {
  const buffer = gl.createBuffer();
  gl.bindBuffer(target, buffer);
  gl.bufferData(target, data, usage);
  return buffer;
}

// Shared attributes and index buffers can be reused by static instance batches.
function vao(attribs, index, firstInstance = 0) {
  const v = gl.createVertexArray(); gl.bindVertexArray(v);
  for (const a of attribs) {
    if (a.buffer) gl.bindBuffer(gl.ARRAY_BUFFER, a.buffer);
    else a.buffer = uploadBuffer(gl.ARRAY_BUFFER, a.data, a.usage);
    gl.enableVertexAttribArray(a.loc);
    const stride = a.stride || 0, elementBytes = a.data?.BYTES_PER_ELEMENT ?? 4;
    const offset = (a.offset || 0) + (a.div ? firstInstance * (stride || a.size * elementBytes) : 0);
    gl.vertexAttribPointer(a.loc, a.size, a.type ?? gl.FLOAT, a.normalized ?? false, stride, offset);
    if (a.div) gl.vertexAttribDivisor(a.loc, a.div);
  }
  if (ArrayBuffer.isView(index)) uploadBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
  else if (index) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
  gl.bindVertexArray(null);
  return v;
}

// HDR when the device can render to float (Corey's pipeline); otherwise the same passes in 8 bits
const HDR = !lightMode && !!(gl && gl.getExtension('EXT_color_buffer_float'));
const CFMT = HDR ? gl.RGBA16F : gl.RGBA8, CTYPE = HDR ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
// The HDR colour and depth formats must both support the chosen sample count.
const colorSamples = gl.getInternalformatParameter(gl.RENDERBUFFER, CFMT, gl.SAMPLES);
const depthSamples = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, gl.SAMPLES);
const commonSamples = colorSamples.filter(n => n > 1 && n <= 4 && depthSamples.includes(n));
const lightSamples = touch ? 0 : Math.max(0, ...commonSamples.filter(n => n <= 2));
const preferredSamples = touch ? 0 : GRASS_LAB && lightSamples ? lightSamples : Math.max(0, ...commonSamples);
// Two coverage samples preserve thin leaf edges while reconstruction handles
// the output pixels. Keep the preferred supported count if 2x is unavailable.
const reconstructionSamples = lightSamples || preferredSamples;
let sceneSamples = preferReconstruction ? reconstructionSamples : preferredSamples;

// ---------------------------------------------------------------- shaders
const HEAD = `#version 300 es
precision highp float;
precision highp int;
`;
// a triangle that covers the screen
const FSQ = `out vec2 vUv; void main(){ vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); vUv = p; gl_Position = vec4(p * 2. - 1., 0., 1.); }`;
// the lake's surface: a slow swell under two wind-driven wavetrains, a few centimetres high. x is the height, yz its gradient
const WAVES = waterSurfaceGLSL + crestGLSL + `
float planktonLight(float charge){
  return (charge/(0.045+charge)) * (charge/(0.65+charge));
}
// Shared by surface geometry, the wet line on the animal and the waterfall.
// The fourth component is the steepening shoulder of a storm crest.
uniform float uWaveStorm;
vec4 windSwell(vec2 p,float t){
  vec2 k=vec2(1.34,.61), side=vec2(-.37,.83);
  float crossPhase=dot(p,side)+1.3*t;
  float a=dot(p,k)-3.73*t+1.26*sin(crossPhase);
  float h=sin(a), slope=cos(a);
  vec2 grad=k+1.26*cos(crossPhase)*side;
  float amplitude=.105*uWaveStorm;
  return vec4(amplitude*(h+.21*(h*h-.5)),amplitude*(1.+.42*h)*slope*grad,h);
}
vec3 waterWave(vec2 p, float t){
  vec2 k1 = vec2(0.21, 0.13), k2 = vec2(-0.27, 0.46), k3 = vec2(1.38, -0.8);
  vec2 curlK=vec2(-0.23,0.29);
  float curl=dot(p,curlK)-0.27*t;
  float a1=dot(p,k1)+t*0.7+0.57*sin(curl), a2=dot(p,k2)+t*1.1-0.83*cos(curl);
  float crossPhase=dot(p,vec2(0.41,0.26))+0.45*t;
  float a3=dot(p,k3)+t*1.9+1.17*sin(crossPhase);
  k1+=0.57*cos(curl)*curlK; k2+=0.83*sin(curl)*curlK; k3+=1.17*cos(crossPhase)*vec2(0.41,0.26);
  vec3 wave=vec3(0.035 * sin(a1) + 0.02 * sin(a2) + 0.008 * sin(a3), 0.035 * cos(a1) * k1 + 0.02 * cos(a2) * k2 + 0.008 * cos(a3) * k3);
  if(uWaveStorm>.001)wave+=windSwell(p,t).xyz;
  return wave;
}

`;
const valueNoiseGLSL = `
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y); }
`;
const COMMON = WAVES + valleyAir + valueNoiseGLSL + `
uniform vec4 uPracticeWave,uEmbers;
vec3 practiceLight(vec2 point){
  vec3 hot=vec3(0.);
  if(uEmbers.w>0.){
    float r=abs(length(point-uEmbers.xy)-uEmbers.z);
    hot=vec3(1.6,.36,.045)*uEmbers.w/(1.+2.*r*r);
  }
  if(uPracticeWave.w<=0.) return hot;
  float delta=abs(length(point-uPracticeWave.xy)-uPracticeWave.z);
  return hot+vec3(1.8,.58,.12)*(1.-smoothstep(.05,.31,delta))*uPracticeWave.w;
}
uniform vec3 uSunDir, uSunCol, uCloudTint;
uniform mat3 uSky;
uniform samplerCube uMilky;
uniform float uTime, uExposure, uExtent, uSheet, uWind, uHDR;
uniform sampler2D uGlow, uGround, uWear;
#define PI 3.14159265
// The value and both partial derivatives come from the same four corners.
vec3 noiseSlope(vec2 p){
  vec2 cell = floor(p), f = fract(p), u = f * f * (3. - 2. * f);
  float a = hash12(cell), b = hash12(cell + vec2(1., 0.));
  float c = hash12(cell + vec2(0., 1.)), d = hash12(cell + 1.);
  float crossTerm = a - b - c + d;
  return vec3(a + dot(vec2(b-a, c-a), u) + crossTerm * u.x * u.y,
              6. * f * (1. - f) * (vec2(b-a, c-a) + crossTerm * u.yx));
}
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
// cobbles: x = distance to the stone's centre, y = distance to its edge (F2 - F1), z = the stone's own hash
vec3 cobble(vec2 p){
  vec2 ip = floor(p), fp = fract(p); float d1 = 8., d2 = 8.; vec2 id1 = vec2(0.);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 o = vec2(float(i), float(j)); vec2 c = o + hash22(ip + o) * 0.8 + 0.1 - fp; float d = dot(c, c);
    if (d < d1) { d2 = d1; d1 = d; id1 = ip + o; } else if (d < d2) d2 = d;
  }
  return vec3(sqrt(d1), sqrt(d2) - sqrt(d1), hash12(id1));
}
float fbm3(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = p * 2.03 + 17.; a *= .5; } return s; }
${floraPalette}
// Ease in across the lowest R8 levels so a one-level field change stays subtle in the dark.
float glowI(float g){ return (1. - exp(-g * 5.)) * smoothstep(0., 0.045, g); }
vec2 fieldUV(vec2 xz){ return xz / uExtent + 0.5; }
${windShader}
float inField(vec2 uv){ return step(0., uv.x) * step(0., uv.y) * step(uv.x, 1.) * step(uv.y, 1.); }

${groundLight}
${companionWorlds}
${cloudSky}
vec3 skyColor(vec3 d){
  vec3 c = skyBase(d);
  gBehind = c;
  starTransmission = 1.;
  nearestMoonDepth = -100.;
  if (uNight > 0. && d.y > -0.02) {
    // the galaxy's band, baked once into a cube map in the sky's own frame, which turns about the pole
    vec3 mw = texture(uMilky, uSky * d).rgb;
    c += mw * mw * uNight * smoothstep(-0.02, 0.22, d.y) * 0.72;
  }
  c += STAR_COL * uStarTint * (1. - uNight) * (1. - uStorm) * 3. * smoothstep(0.99935, 0.99965, dot(d, uStarDir));
  vec3 P = uPlanetDir; vec3 T = normalize(cross(P, vec3(0., 1., 0.))); vec3 B = cross(T, P);
  float dp = dot(d, P);
  if (dp > 0.7) {
    vec2 q = vec2(dot(d, T), dot(d, B)) / dp;
    c = amberMoons(d, c, P, T, B, true);
    float R = 0.17, tilt = 0.38;
    vec2 rq = vec2(q.x * cos(tilt) + q.y * sin(tilt), -q.x * sin(tilt) + q.y * cos(tilt));
    float rr = length(vec2(rq.x, rq.y / 0.2));
    float band = amberRingDensity(rr / R);
    float aa = clamp(1. - fwidth(rr) * 90., 0., 1.);
    float ringDepth = -rq.y * sqrt(1. - 0.2 * 0.2) / 0.2;
    vec3 ring = vec3(0.70, 0.75, 0.84) * mix(0.60, 0.60 + 0.24 * sin(rr * 395.) + 0.10 * sin(rr * 613.), aa);
    ring *= ringSun((q.x * T + q.y * B - ringDepth * P) / R);
    ring += gBehind * 0.42;
    float pr = length(q);
    if (pr < R) {
      vec3 nw = normalize(q.x / R * T + q.y / R * B - sqrt(max(0., 1. - pr * pr / (R * R))) * P);
      vec3 axis = normalize(B * cos(tilt) - T * sin(tilt));
      vec3 pole = axis * sqrt(1. - 0.2 * 0.2) - 0.2 * P;
      float lat = dot(nw, pole);
      // a storm eye: the bands swirl round an oval vortex in the southern belt
      vec2 dv = (rq - vec2(0.05, -0.045)) * vec2(0.62, 1.); float rs = length(dv), sw = exp(-rs * rs / 0.0011);
      float ang = sw * 5.5; vec2 dvr = vec2(dv.x * cos(ang) - dv.y * sin(ang), dv.x * sin(ang) + dv.y * cos(ang));
      lat += (dvr.y - dv.y) * 2.2 * sw;
      vec2 weatherUV = vec2(lat*37.,dot(nw,T)*5.+dot(nw,P)*3.);
      float filaments = fbm3(weatherUV + 2.8*vnoise(weatherUV*0.47));
      float bands = sin(2.9*(filaments-0.45) + lat * 19. + sin(lat * 6. + q.x * 8.) * 1.6 + vnoise(q * 30. + dvr * 40. * sw) * 0.8);
      // an amber giant: cream and ochre bands, rust belts, a red storm; nothing like the world under it
      vec3 pc = mix(vec3(0.74, 0.47, 0.26), vec3(0.95, 0.84, 0.66), 0.5 + 0.5 * bands);
      pc = mix(pc, vec3(0.50, 0.22, 0.14), smoothstep(0.75, 0.95, abs(sin(lat * 7. + 1.3))) * 0.45);
      pc = mix(pc, vec3(0.92, 0.42, 0.28), (1. - smoothstep(0.012, 0.03, rs)) * 0.6);
      pc = mix(pc, vec3(0.34, 0.1, 0.06), (1. - smoothstep(0., 0.009, rs)) * 0.6);
      float ribbons = sin(lat*112.+filaments*8.);
      float fine = 1. - smoothstep(0.12,0.45,fwidth(lat*38.));
      vec2 clouds = vec2(lat * 64., dot(nw, T) * 18.) + filaments * 6.;
      pc *= 0.72 + 0.40 * filaments + 0.10 * ribbons + 0.20 * fine * vnoise(clouds + 11.);
      pc = mix(pc, vec3(0.94,0.85,0.75), fine * 0.19 * smoothstep(0.62,0.85, vnoise(clouds)));
      float viewCos = max(0., -dot(nw, P));
      starTransmission = 0.;
      // Intersect the surface-to-sun ray with the same tilted ring plane.
      float cosSun = dot(uStarDir, pole), shade = 0.;
      if (abs(cosSun) > 0.0001) {
        float travel = -dot(nw, pole) / cosSun;
        if (travel > 0.) shade = 0.74 * amberRingDensity(length(nw + travel * uStarDir));
      }
      c = mix(bodyLight(pc, nw, viewCos, 0.12), pc * nightFill + gBehind * 0.42, shade);
      band *= step(R * viewCos, ringDepth);
    } else {
      c += vec3(0.6, 0.42, 0.28) * exp(-(pr - R) * 95.) * 0.065 * max(dot(normalize(q.x * T + q.y * B), uStarDir), 0.);
    }
    c = mix(c, ring, band * 0.74);
    starTransmission *= 1. - band * 0.74;
    c = amberMoons(d, c, P, T, B, false);
  }
  // a small ice world, like Europa: frost plains crossed by long rust-brown cracks, mottled chaos terrain and a
  // blue-white cap, turning slowly
  vec3 S = ICE_DIR, ST = normalize(cross(S, vec3(0., 1., 0.))), SB = cross(ST, S);
  float ds = dot(d, S);
  if (ds > 0.99) {
    vec2 sq = vec2(dot(d, ST), dot(d, SB)) / ds; float Rs = 0.046, sr = length(sq), cov = 1. - smoothstep(Rs * 0.95, Rs, sr);
    if (cov > 0.) {
      vec2 u = sq / Rs; float z = sqrt(max(0., 1. - dot(u, u)));
      vec3 ns = normalize(u.x * ST + u.y * SB - z * S), ax = normalize(vec3(0.25, 0.95, 0.15));
      vec3 sp = spin(vec3(u, z), ax, uTime * 0.01);
      float m1 = vnoise(sp.xy * 3.2 + 4.) * 0.6 + vnoise(sp.yz * 6.5) * 0.4;
      vec3 ic = mix(vec3(0.78, 0.8, 0.82), vec3(0.88, 0.87, 0.83), m1);
      ic = mix(ic, vec3(0.6, 0.44, 0.32), smoothstep(0.6, 0.8, vnoise(sp.zx * 4. - 1.)) * 0.55);
      float cracks = 0.;
      for (int i = 0; i < 5; i++) {
        float fi = float(i);
        vec3 k = normalize(vec3(sin(fi * 2.4 + 0.3), cos(fi * 1.7), sin(fi * 3.1 + 1.)));
        float a = abs(dot(sp, k) + 0.05 * sin(dot(sp, k.yzx) * 9. + fi));
        cracks = max(cracks, (1. - smoothstep(0.015, 0.05, a)) * (0.5 + 0.5 * vnoise(sp.xy * 5. + fi)));
      }
      float chaos = fbm3(vec2(sp.x + sp.z * 0.77, sp.y - sp.z * 0.35) * 14. + 8.);
      float ridges = 1. - abs(2. * vnoise(vec2(sp.y - sp.z * 0.42, sp.x + sp.z * 0.24) * 24.) - 1.);
      float crust = (0.76 + 0.38 * chaos) * (0.82 + 0.21 * ridges);
      ic *= crust;
      ic = mix(ic, vec3(0.39, 0.19, 0.11), cracks * (0.45 + 0.52 * chaos));
      ic += vec3(0.13,0.20,0.26) * smoothstep(0.55,0.82,ridges) * cracks * 0.48;
      ic = mix(ic, vec3(0.72, 0.84, 1.0), smoothstep(0.65, 0.88, dot(sp, ax) + 0.054 * ridges) * 0.7);
      c = mix(c, bodyLight(ic, ns, z, 0.06), cov);
      starTransmission *= 1. - cov;
    }
  }
  c = companions(d, c);
  if (d.y > 0.) {
    vec4 cloud = cloudColumn(uCam, d);
    c = cloudLight(c, gBehind, d, cloud);
    starTransmission *= 1. - cloud.a;
  }
  return c;
}
${canopyShelter}
uniform mat3 uAmbientLight;
vec3 ambient(vec3 n){
  // Ground bounce, open sky and a broad sunward fill. The baked canopy and
  // contact maps attenuate this incident light at the receiving surface.
  return uAmbientLight[0] + n.y * uAmbientLight[1] + dot(n.xz, uStarDir.xz) * uAmbientLight[2];
}
// A ground-space irradiance map transfers a little of each colony's pigment onto
// nearby diffuse surfaces. Height falloff keeps the crowns above it dark.
uniform sampler2D uFloraSpill;
vec3 floraSpill(vec3 wp){
  if (uNight < 0.01) return vec3(0.);
  vec2 uv = fieldUV(wp.xz);
  if (inField(uv) < 0.5) return vec3(0.);
  vec4 sampleLight = texture(uFloraSpill, uv);
  // Height is stored as a light-weighted moment; empty texels carry no height.
  float weight = dot(sampleLight.rgb, vec3(1. / 3.));
  float height = 32. * sampleLight.a / max(weight, 0.004) - 4.;
  return sampleLight.rgb * (1. - smoothstep(0.25, 2.4, abs(wp.y - height))) * uNight * uNight;
}
uniform highp sampler2DArrayShadow uShadows;
uniform mat4 uLightVP[3];
// While the day runs, the star's shadow fades from the layer baked for where it was to the one for where it will be.
uniform ivec2 uSunLayers; uniform float uSunBlend;
float shadowAt(vec3 wp, int layer){
  vec3 uv = (uLightVP[layer] * vec4(wp, 1.)).xyz * 0.5 + 0.5;
  if (any(lessThan(uv, vec3(0.))) || any(greaterThan(uv, vec3(1.)))) return 1.;
  vec2 edge = min(uv.xy, 1. - uv.xy);
  vec2 px = 1.25 / vec2(textureSize(uShadows, 0).xy);
  vec4 q = vec4(uv.xy, float(layer), uv.z - 0.00046);
  float light = 0.25 * (texture(uShadows, q + vec4(px.x, px.y * 0.35, 0., 0.)) +
                         texture(uShadows, q - vec4(px.x, px.y * 0.35, 0., 0.)) +
                         texture(uShadows, q + vec4(-px.x * 0.35, px.y, 0., 0.)) +
                         texture(uShadows, q - vec4(-px.x * 0.35, px.y, 0., 0.)));
  return mix(1., light, smoothstep(0., 0.025, min(edge.x, edge.y)));
}
float directLight(vec3 wp){
  float day = 1., moon = 1.;
  if (uNight < 0.999) {
    float lit = shadowAt(wp, uSunLayers.x);
    if (uSunBlend > 0.) lit = mix(lit, shadowAt(wp, uSunLayers.y), uSunBlend);
    day = mix(0.13, 1., lit);
  }
  if (uNight > 0.001) moon = mix(0.32, 1., shadowAt(wp, 1));
  float light = mix(day, moon, uNight) * (1. - 0.82 * uStorm);
  float cloudFloor = uCloudEye.y + uCloudEye.w - 165.;
  if (wp.y >= cloudFloor + 180.) return light;
  float cloud = cloudColumn(wp, uSunDir).a;
  return light * (1. - cloud * (0.62 - 0.33 * uNight) * (1. - smoothstep(cloudFloor, cloudFloor + 180., wp.y)));
}
vec3 pbr(vec3 albedo, float rough, float metal, vec3 N, vec3 V, vec3 wp, float sun, float cover){
  vec3 L = uSunDir; vec3 Hh = normalize(L + V);
  float NdL = max(dot(N, L), 0.), NdV = max(dot(N, V), 1e-3), NdH = max(dot(N, Hh), 0.), VdH = max(dot(V, Hh), 0.);
  float a = max(rough * rough, 0.002), a2 = a * a; float dd = NdH * NdH * (a2 - 1.) + 1.;
  float D = a2 / (PI * dd * dd);
  float k = (rough + 1.) * (rough + 1.) / 8.;
  float G = NdV / (NdV * (1. - k) + k) * NdL / (NdL * (1. - k) + k);
  vec3 F0 = mix(vec3(0.04), albedo, metal);
  vec3 F = F0 + (1. - F0) * pow(1. - VdH, 5.);
  vec3 spec = D * G * F / (4. * NdV * NdL + 1e-4);
  vec3 kd = (1. - F) * (1. - metal);
  vec3 col = (kd * albedo / PI + spec) * uSunCol * NdL * sun;
  vec3 R = reflect(-V, N);
  vec3 skyLight = contactLight(wp) * ambient(N) * mix(vec3(1.), vec3(0.40, 0.53, 0.55), cover);
  vec3 env = mix(skyBase(R), skyLight * 1.4, rough);
  vec3 Fa = F0 + (max(vec3(1. - rough), F0) - F0) * pow(1. - NdV, 5.);
  return col + kd * albedo * (skyLight * 2.4 + floraSpill(wp)) + env * Fa * (1. - rough * 0.6);
}
vec3 pbr(vec3 albedo, float rough, float metal, vec3 N, vec3 V, vec3 wp){
  float sun = dot(N, uSunDir) > 0. ? directLight(wp) : 0.;
  return pbr(albedo, rough, metal, N, V, wp, sun, canopyCover(wp));
}
vec3 fogged(vec3 col, vec3 wp){
  vec4 air = airAt(wp);
  return col * air.a + air.rgb;
}
vec3 tonemap(vec3 c){ c *= uExposure; if (uHDR > 0.5) return min(c, vec3(48.)); c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14); return pow(clamp(c, 0., 1.), vec3(1. / 2.2)); }

// Common parent stone for loose shingle, buried flecks and wet gravel.
vec3 shale(float tone) {
  return mix(vec3(0.104,0.083,0.068),vec3(0.298,0.257,0.211),tone);
}
vec3 floraRamp(vec3 tip, float u){
  vec3 root = tip * 0.04 + vec3(0.008, 0.012, 0.02), body = tip * vec3(0.30, 0.31, 0.36);
  return u < 0.5 ? mix(root, body, u * 2.) : mix(body, tip * 0.9, (u - 0.5) * 2.);
}
// The midrib forks outward toward the tip. Fade the finest veins as a leaf becomes subpixel.
float leafVeins(float u, float side, float seed){
  float v = abs(side);
  float rib = 1. - smoothstep(0.018, 0.068 + fwidth(side), v);
  float row = u * (6. + seed * 2.) - v * (0.36 + 0.65 * v);
  row += sign(side) * 0.17 + 0.075 * sin(17. * u + 3. * v + 6. * seed);
  float footprint = max(fwidth(row), 0.012);
  float veins = 1. - smoothstep(0.022, 0.065 + footprint, abs(fract(row + 0.5) - 0.5));
  veins *= (1. - smoothstep(0.12, 0.50, footprint)) * (1. - v * v);
  return max(rib * (1. - smoothstep(0.35, 1.1, fwidth(side))), veins * 0.64) * smoothstep(0.05, 0.23, u);
}
vec3 floraLight(vec3 gc, vec3 wp, vec3 N, vec3 V, float u, float self, vec3 sunlight){
  // Both sides share diffuse light from the upper surface as the camera passes a leaf.
  if (N.y < 0.) N = -N;
  float ndl = max(dot(N, uSunDir), 0.) * 0.72 + 0.28;
  float cover = canopyCover(wp);
  vec3 skyLight = contactLight(wp) * ambient(N) * mix(vec3(1.), vec3(0.38, 0.54, 0.54), cover);
  vec3 lit = gc * (skyLight * 2.35 + sunlight * ndl * 0.3 + floraSpill(wp));
  lit += sunlight * gc * pow(clamp(dot(-V, uSunDir), 0., 1.), 3.) * u * 0.4;
  // Pigment also supplies the emission hue. Sunlit leaves read by diffuse light alone.
  lit += gc * smoothstep(0.1, 0.94, uNight) * self * u * u;
  return lit;
}
// Ripples leave irregular flecks of froth. The same noise breaks up the swash on rocks and open water.
float shoreFroth(vec2 p){
  vec2 drift = vec2(0.16, -0.09) * uTime;
  float crest = vnoise(p * vec2(2.4, 4.) + drift + vnoise(p * 1.1 - drift));
  return smoothstep(0.54, 0.84, crest) * smoothstep(0.23, 0.66, vnoise(p * 1.7 - drift));
}
vec3 waterline(vec3 alb, vec3 wp, float level, out float wet){
  wet = 0.;
  if (wp.y - level > 0.42) return alb;
  if (wp.y - level < -0.46) return alb * vec3(0.62, 0.78, 0.8);
  vec4 front = waterCrests(wp.xz, level-wp.y, vec2(0.), uTime, max(0.,windWave(wp.xz)*uWind));
  float wl = wp.y - (level + waterWave(wp.xz, uTime).x + front.x + surfaceAt(wp.xz).x);
  wet = smoothstep(-0.06, 0.0, wl) * (1. - smoothstep(0.0, 0.22, wl));
  alb = mix(alb * (1. - 0.45 * wet), alb * vec3(0.62, 0.78, 0.8), 1. - smoothstep(-0.25, 0., wl));
  float swash = 1. - smoothstep(0.015, 0.085, abs(wl));
  return mix(alb, vec3(0.63, 0.74, 0.78), (0.08+0.43*front.w) * swash * shoreFroth(wp.xz));
}
`;

const WORLD_VS = WAVES + `
uniform mat4 uVP; uniform float uMirror, uLodW;
uniform float uTime, uExtent, uSheet, uWind; uniform sampler2D uGlow, uGround, uWear;
vec2 fieldUV(vec2 xz){ return xz / uExtent + 0.5; }
${windShader}
vec4 project(vec3 w){ return uVP * vec4(w.x, w.y * uMirror, w.z, 1.); }
`;

const SKY = program(`
uniform vec3 uR, uU, uF; uniform vec2 uTan, uJitter; uniform float uMirror;
out vec3 vDir;
void main(){ vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2. - 1.;
  vec3 d = uF + (p.x - uJitter.x) * uTan.x * uR + (p.y - uJitter.y) * uTan.y * uU; d.y *= uMirror; vDir = d; gl_Position = vec4(p, 1., 1.); }`,
`in vec3 vDir; out vec4 o; void main(){ vec3 sky = skyColor(normalize(vDir)); o = vec4(tonemap(sky), starTransmission); }`);

const WATER_GRASS = GRASS_LAB ? null : program(WORLD_VS + canopyWindShader + aquaticVertex, aquaticFragment);
const OCEAN_ATLAS = lightMode ? null : program(FSQ,oceanAtlasFragment);
const BRUSH_VS = `
uniform sampler2D uBendTex;
uniform vec3 uBrush; // player xz, enabled
vec3 brushBend(vec3 wp) {
  vec2 d = abs(wp.xz - uBrush.xy);
  if (uBrush.z == 0. || max(d.x, d.y) >= 3.75) return vec3(0.);
  vec4 cell = textureLod(uBendTex, wp.xz / 8., 0.);
  float aboveFeet = wp.y - (48. * cell.b / max(cell.a, 0.001) - 8.);
  float reach = smoothstep(-0.55, -0.12, aboveFeet) * (1. - smoothstep(1.35, 1.88, aboveFeet));
  vec2 bend = (cell.rg * 255. - 128.) / 127.;
  float press = max(0., (cell.a * 255. - 64.) / 191.);
  return vec3(bend.x, -max(0.42 * length(bend), 0.68 * press), bend.y) * reach;
}
`;
// Distant conifer crowns share one opaque silhouette and never enter the
// valley interaction fields. Air and daylight still match the terrain.
const RIDGE_TREES = program(WORLD_VS + valleyAir + `
in vec3 aCrown; in vec4 aSite;
out vec4 vAir; out float vLight;
void main(){
  // Each cohort shares its silhouette. Turn the boughs around the trunk
  // so the same lit face does not repeat in rows along a ridge.
  float azimuth=fract(dot(aSite.xz,vec2(.713,.392)))*6.283185;
  vec2 axis=vec2(cos(azimuth),sin(azimuth));
  vec3 crown=aCrown;
  crown.xz=mat2(axis,vec2(-axis.y,axis.x))*aCrown.xz;
  vec3 wp=aSite.xyz+crown*aSite.w;
  vAir=airAt(wp);
  vLight=.15+.59*crown.y+.58*dot(crown.xz,uStarDir.xz);
  gl_Position=project(wp);
}`, `in vec4 vAir; in float vLight; out vec4 o;
void main(){
  vec3 leaf=mix(vec3(0.036,0.067,0.057),vec3(0.11,0.16,0.083),vLight);
  vec3 lit=leaf*(ambient(vec3(0.,1.,0.))*2.2+uSunCol*(0.13+0.42*vLight)*max(uSunDir.y,0.));
  o=vec4(tonemap(lit*vAir.a+vAir.rgb),0.);
}`);
const CANOPY = program(WORLD_VS + canopyWindShader + BRUSH_VS + valleyAir + canopyShelter + `
uniform int uTreeFields; uniform bool uNearLeaves;
in vec3 aPos, aNor, aStalk, aBlade; in float aTissue; in vec4 aSite, aHabit; in float aGraft; in vec2 aSlope;
centroid out vec2 vBlade; centroid out vec3 vWP, vNormal, vAcross;
centroid out vec4 vBarkSpace;
flat out float vTissue, vHue; out float vCrown; out vec3 vField; out vec4 vAir;
vec2 barkUV(vec3 ring) {
  float repeats=max(1.,floor(ring.z*aSite.w*aHabit.z/0.74+0.5));
  return vec2(ring.x*repeats,ring.y*aSite.w/0.74)+fract(aSite.xz*vec2(0.75488,0.56984)+ring.z*13.3);
}
void main(){
  mat2 rot=mat2(aHabit.x,aHabit.y,-aHabit.y,aHabit.x);
  vec3 p=aPos, stalk=aStalk;
  // Vary the footprint in the tree's own frame. The compression eases to
  // zero below the first fork, leaving the crown and its bounds in place.
  float h=clamp(1.-p.y/0.18,0.,1.);
  float rib=0.23*fract(dot(aSite.xz,vec2(0.75488,0.56984)));
  float footWidth=1.-rib*h*h;
  vec3 n=aNor;
  n.x/=footWidth;
  n.y-=n.x*p.x*(2.*rib*h/0.18);
  p.x*=footWidth;
  // Negative wood tissue carries the trunk share across the fork. Scaling
  // instance space preserves the separate silhouettes of saplings and crowns.
  float bole=1.-step(${matureHeight.toFixed(1)},aSite.w)*${(1-matureTrunkScale).toFixed(2)}*max(0.,-1.-aTissue);
  p.xz*=bole;
  n.xz/=bole;
  p.xz = rot*p.xz*aHabit.z;
  stalk.xz = rot*stalk.xz*aHabit.z;
  vNormal=n; vNormal.xz=rot*n.xz/aHabit.z;
  vBlade=aBlade.xy;
  vBarkSpace=vec4(0.);
  float load=uWind>0. ? crownLoad(aSite.xz)*uWind : 0.;
  if (aTissue>=0.) {
    vec2 across=rot*vec2(-sin(aBlade.z),cos(aBlade.z));
    vAcross=vec3(across.x,0.,across.y);
    if (uWind>0.) {
      vec2 root=aSite.xz+stalk.xz*aSite.w;
      vec2 delta=root-uCam.xz;
      float local=1.-smoothstep(225.,1225.,dot(delta,delta));
      float gust=load, flutter=0.;
      if (local>0.) {
        gust=mix(load,windWave(root)*uWind,local);
        flutter=0.08*local*tipFlutter(root,uWindFrame.x,aTissue)*min(gust,1.);
      }
      vec2 rush=ruffle(localWind(root).xy,root,aTissue);
      vec2 flow=WIND_DIR*gust+1.85*rush;
      float power=length(flow);
      vec3 hinge=power>.001?vec3(flow.y,0.,-flow.x)/power:vec3(1.,0.,0.);
      float a=leafBend(power*(0.30+0.26*aTissue))+flutter
             +.18*length(rush)*sin(19.*uTime+dot(root,vec2(3.7,5.1))+aTissue*4.);
      vec2 swivel=vec2(cos(a),sin(a));
      p=stalk+rotateFoliage(p-stalk,hinge,swivel);
      vNormal=rotateFoliage(vNormal,hinge,swivel);
      vAcross=rotateFoliage(vAcross,hinge,swivel);
    }
    p+=brushBend(aSite.xyz+stalk*aSite.w)*(aBlade.x*aBlade.x*0.15);
    // Contract a whole spray around its shared stalk as the lens enters
    // the crown. All vertices agree, including triangles crossing the near plane.
    if(uNearLeaves) {
      vec3 delta=aSite.xyz+stalk*aSite.w-uCam;
      float inner=.48+.28*aSite.w, outer=inner+.95;
      p=mix(stalk,p,smoothstep(inner*inner,outer*outer,dot(delta,delta)));
    }
  } else {
    // Wood shares the attribute layout. Its stalk is the longitudinal tangent,
    // and the third blade channel carries this limb's reference circumference.
    vAcross=stalk;
    stalk=p;
    vBlade=barkUV(aBlade);
    vBarkSpace=vec4(aSite.xyz+p*aSite.w,aGraft);
  }
  p+=boughOffset(load,stalk.y,1.)*min(1.,length(stalk.xz)*3.4);
  // Evaluate the same displacement at each branch and its leaf anchor.
  // Roots stay planted. The crown takes the larger part of the load.
  if(uBranchCentre.z>.5){
    vec2 trunk=localWind(aSite.xz).zw;
    vec2 limb=localWind(aSite.xz+stalk.xz*aSite.w).zw;
    float flex=smoothstep(.05,1.,stalk.y);
    vec2 bow=(.067*trunk+.087*limb*flex)*flex;
    p.xz+=bow;
    p.y-=.58*dot(bow,bow);
    vNormal.y-=dot(vNormal.xz,bow)*1.7;
  }
  float foot=1.-smoothstep(0.,0.18,aPos.y);
  p.y += dot(p.xz,aSlope)*foot;
  vNormal.xz -= aSlope*(vNormal.y*foot);
  vWP=aSite.xyz+p*aSite.w;
  vTissue=aTissue; vHue=aHabit.w;
  vCrown=clamp((aPos.y-0.25)*0.64+1.04*length(aPos.xz),0.,1.);
  vec2 uv=fieldUV(aSite.xz);
  vAir=airAt(vWP);
  vField=vec3(0.,uSheet,aTissue>=0. ? canopyCover(vWP) : max(0.,p.y*aSite.w));
  if (uTreeFields!=0 && all(lessThanEqual(abs(uv-0.5),vec2(0.5)))) {
    if ((uTreeFields&1)!=0) vField.x=textureLod(uGlow,uv,0.).r;
    float localWet=(uTreeFields&2)!=0 ? textureLod(uGround,uv,0.).r : 0.;
    vField.y=min(1.,localWet+uSheet);
  }
  gl_Position=project(vWP);
}`, sprayGLSL + `uniform float uClip; uniform bool uCoverage;
centroid in vec2 vBlade; centroid in vec3 vWP, vNormal, vAcross;
centroid in vec4 vBarkSpace;
flat in float vTissue, vHue; in float vCrown; in vec3 vField; in vec4 vAir; out vec4 o;
uniform sampler2D uBarkColor, uBarkNormal;
void main(){
  if (vWP.y < uClip) discard;
  vec3 n=normalize(vNormal), view=normalize(uCam-vWP), colour;
  float cover=1.;
  if(vTissue>=0.){
    vec4 spray=texture(uLeafSprays,sprayUV(vBlade.x,vBlade.y,0.,vTissue));
    cover=clamp((spray.a-0.5)/max(fwidth(spray.a),0.001)+0.5,0.,1.);
    if(uCoverage ? cover<0.02 : spray.a<0.5) discard;
    vec3 across=normalize(vAcross-n*dot(n,vAcross)), along=cross(n,across);
    n=normalize(n+across*(spray.r-0.5)*1.60+along*(spray.g-0.5)*1.60);
    float underside=1.-smoothstep(-0.22,0.22,dot(n,view));
    float tone=spray.b, wood=1.-smoothstep(0.02,0.08,tone);
    vec3 pigment=crownPigment(vHue);
    float newLeaf=smoothstep(0.32,0.96,0.51*vCrown+0.32*tone+0.17*vBlade.x);
    if(vHue>1.) {
      float flush=clamp(0.62*vCrown+0.26*vTissue+0.19*vBlade.x+vHue-1.24,0.,1.);
      pigment=mix(mix(MAPLE_WINE,MAPLE_COPPER,smoothstep(0.12,0.59,flush)),
                  mix(MAPLE_CORAL,MAPLE_ROSE,newLeaf),smoothstep(0.45,0.89,flush));
    } else if(vHue>=0.95) pigment=mix(pigment,mix(APRICOT,GOLD,newLeaf),0.52);
    else if(vHue>=0.91) pigment=mix(pigment,mix(PETAL_PINK,BLOSSOM_TIP,newLeaf),0.39);
    else if(vHue<0.78) pigment=mix(pigment,NEW_GROWTH,0.21*newLeaf*newLeaf);
    // Group sun-facing sprays into crowns. Leaves inside a branch are
    // cooler and darker than fresh growth at its outer edge.
    float crownEdge=smoothstep(.13,.94,vCrown+.21*(tone-.5));
    float lightness=.31+.60*crownEdge+.18*vTissue;
    pigment*=mix(vec3(.68,.86,.85),vec3(1.12,1.04,.83),crownEdge);
    vec3 leaf=mix(pigment*(0.48+0.64*tone)*lightness,vec3(0.14,0.095,0.058),wood)*(1.-0.16*vField.y);
    vec3 sun=uSunCol*directLight(vWP);
    float facing=dot(n,uSunDir);
    vec3 sky=mix(ambient(n),ambient(-n),0.55*underside)*contactLight(vWP)*(1.-0.43*vField.z);
    colour=leaf*(sky*2.25+floraSpill(vWP)+sun*(0.10+0.78*mix(max(0.,facing),max(0.,-facing),underside)));
    // The thinner outside leaves transmit warm sunlight when the viewer faces the star.
    float transmission=mix(max(-facing,0.),max(facing,0.),underside)*(0.40+0.29*newLeaf)+
      0.52*pow(max(0.,-dot(view,uSunDir)),4.)*newLeaf;
    colour+=leaf*sun*vec3(1.42,1.14,0.72)*transmission*(1.-wood);
    colour+=sun*pow(max(0.,dot(n,normalize(view+uSunDir))),18.)*(0.045+0.09*vField.y)*(1.-wood);
    float veins=smoothstep(0.78,0.98,tone);
    if(uNight>0.){
      float colony=smoothstep(.31,.81,vnoise(vWP.xz*.41+vWP.y*.23));
      vec3 sap=mix(vec3(.035,.73,.67),vec3(.75,.17,.59),smoothstep(.35,.75,vHue));
      colour+=sap*uNight*(1.-wood)*(.12+.88*colony)*(.052+.64*veins+.52*glowI(vField.x)*veins);
    }
  }else{
    vec3 along=normalize(vAcross-n*dot(n,vAcross));
    vec3 across=cross(along,n);
    vec3 bark=vec3(0.), relief=vec3(0.);
    if(vBarkSpace.w<1.) {
      vec3 grain=texture(uBarkNormal,vBlade).xyz*2.-1.;
      bark=texture(uBarkColor,vBlade).rgb;
      relief=across*grain.x+along*grain.y;
    }
    // The trunk and collar share a metre-scaled solid projection. Even across
    // their intersection a pixel at the same position sees the same bark.
    vec3 p=vBarkSpace.xyz/0.74, dx=dFdx(p), dy=dFdy(p);
    if(vBarkSpace.w>0.001) {
      vec3 w=n*n;
      w=max(w*w-0.012,vec3(0.));
      w/=w.x+w.y+w.z;
      // Upright bark rarely exposes end grain. Only fetch projections that
      // contribute, with explicit footprints at the transitions between axes.
      vec3 detail=vec3(0.),projected=vec3(0.);
      if(w.x>0.) {
        vec2 g=textureGrad(uBarkNormal,p.zy,dx.zy,dy.zy).rg*2.-1.;
        detail+=w.x*vec3(0.,g.y,g.x);
        projected+=w.x*textureGrad(uBarkColor,p.zy,dx.zy,dy.zy).rgb;
      }
      if(w.y>0.) {
        vec2 g=textureGrad(uBarkNormal,p.xz,dx.xz,dy.xz).rg*2.-1.;
        detail+=w.y*vec3(g.x,0.,g.y);
        projected+=w.y*textureGrad(uBarkColor,p.xz,dx.xz,dy.xz).rgb;
      }
      if(w.z>0.) {
        vec2 g=textureGrad(uBarkNormal,p.xy,dx.xy,dy.xy).rg*2.-1.;
        detail+=w.z*vec3(g.x,g.y,0.);
        projected+=w.z*textureGrad(uBarkColor,p.xy,dx.xy,dy.xy).rgb;
      }
      relief=mix(relief,detail-n*dot(n,detail),vBarkSpace.w);
      bark=mix(bark,projected,vBarkSpace.w);
    }
    // Resolve bark plates in the scan before applying the individual tree's
    // pigment. A dark maple still picks up skylight on its raised lips.
    float plate=smoothstep(.045,.24,dot(bark,vec3(.28,.55,.17)));
    float foot=1.-smoothstep(.12,1.5,vField.z);
    float patina=vnoise(vBarkSpace.xz*1.8+vec2(.32,.91)*vBarkSpace.y);
    float crust=smoothstep(.54,.75,patina+.12*n.y)*plate*(.18+.55*foot);
    if(vHue>1.) bark*=vec3(.46,.385,.38);
    bark=mix(bark,vec3(.132,.146,.108)*(.74+.39*plate),crust);
    n=normalize(n+relief*mix(1.30,.94,crust));
    float damp=vField.y;
    bark*=1.-damp*(.26+.15*(1.-plate));
    vec3 sun=uSunCol*directLight(vWP), sky=ambient(n)*contactLight(vWP);
    colour=bark*(sky*(1.49+.40*plate)+floraSpill(vWP)+sun*(0.066+1.03*max(0.,dot(n,uSunDir))));
    colour+=sun*(.006+.029*plate+.051*damp)*pow(max(0.,dot(n,normalize(view+uSunDir))),mix(13.,29.,damp));
    float fissure=1.-smoothstep(0.045,0.16,dot(bark,vec3(0.3,0.6,0.1)));
    colour+=crownPigment(vHue)*fissure*uNight*(0.048+0.09*glowI(vField.x));
  }
  o=vec4(tonemap(colour*vAir.a+vAir.rgb),uCoverage ? cover : 0.);
}`);

// Air and overhead shelter change slowly across the terrain mesh. Keep the
// fine shadow comparisons, material normals and field filaments at each pixel.
const ANIMAL = TEST ? null : animalProgram(program, WORLD_VS + swimmerWaterlineGLSL);
const ANIMAL_DEPTH = TEST || lowMemoryPhone ? null : animalProgram(program, WORLD_VS + swimmerWaterlineGLSL, true);
// Both sides of the mesh boundary sample the same ground in world space.
const archGround = `
vec3 archMeadow(sampler2D scan, vec3 p, vec3 geom, vec3 dx, vec3 dy, float tread, out vec3 normal){
  vec3 w=geom*geom; w*=w; w/=dot(w,vec3(1.));
  vec3 q=p*.42;
  vec3 a=textureGrad(scan,q.zy,dx.zy*.42,dy.zy*.42).rgb;
  vec3 b=textureGrad(scan,q.xz,dx.xz*.42,dy.xz*.42).rgb;
  vec3 c=textureGrad(scan,q.xy,dx.xy*.42,dy.xy*.42).rgb;
  float grain=dot(w,vec3(a.b,b.b,c.b));
  vec3 bump=w.x*vec3(0.,a.g-.5,a.r-.5)+w.y*vec3(b.r-.5,0.,b.g-.5)+w.z*vec3(c.r-.5,c.g-.5,0.);
  normal=normalize(geom+.85*(bump-geom*dot(geom,bump)));
  // Two oblique planes keep patches irregular even on an end-on cliff.
  vec2 uv=vec2(dot(p,vec3(.79,.41,-.33)),dot(p,vec3(-.19,.63,.74)));
  float clump=.55*fbm3(uv*.64)+.45*fbm3(p.yz*.83+p.x*vec2(.37,-.22));
  // Distant turf picks up the pigment of the same tufts visible up close.
  vec3 stand=meadowStand(p.xz).rgb;
  float rose=smoothstep(.015,.36,stand.r-stand.g)*smoothstep(.08,.60,geom.y);
  vec3 turf=mix(vec3(.055,.11,.029),vec3(.25,.37,.096),smoothstep(.22,.66,clump));
  turf=mix(turf,stand*(.70+.40*clump),.77*rose);
  vec3 earth=mix(vec3(.13,.085,.05),vec3(.36,.25,.15),grain);
  return mix(turf,earth,max(tread,.18*(1.-smoothstep(.22,.48,clump))))*(.55+.90*grain);
}`;
const impactGLSL=`
uniform sampler2D uScars;
uniform vec3 uScarCentre;
vec4 contactAtRoot(vec2 p){
  vec2 delta=(p-uScarCentre.xy)/40.;
  if(uScarCentre.z<.5||max(abs(delta.x),abs(delta.y))>.495)return vec4(0.);
  vec4 v=textureLod(uScars,delta+.5,0.);
  return vec4((v.xy-128./255.)*2.,v.a,(v.b-128./255.)*.51);
}`;
const TERRAIN = program(WORLD_VS + valleyAir + canopyShelter + skidGLSL + impactGLSL + `
in vec3 aPos; in vec4 aNor; in vec2 aGround; out vec4 vAir; out float vCover; out vec3 vGround; out vec3 vWP; out vec3 vN;
void main(){
  vCover = canopyCover(aPos); vAir = airAt(aPos);
  vGround = vec3(aGround,aNor.w); vWP = skidGround(aPos); vN = aNor.xyz;
  float rut=contactAtRoot(aPos.xz).w;
  if(abs(rut)>.0001){
    vec2 slope=vec2(contactAtRoot(aPos.xz+vec2(.13,0.)).w,contactAtRoot(aPos.xz+vec2(0.,.13)).w)-rut;
    vN=normalize(vN-vec3(slope.x,0.,slope.y)*vN.y/.13);
  }
  // Light the newly exposed sides of the furrow in both the main and mirror passes.
  if(uSkidShape.z>0. && distance(aPos.xz,uSkidAxis.xy)<3.*uSkidShape.x){
    vec2 gradient=vec2(skidGround(aPos+vec3(.025,0.,0.)).y-vWP.y,
                       skidGround(aPos+vec3(0.,0.,.025)).y-vWP.y)/.025;
    vN=normalize(vN-vec3(gradient.x,0.,gradient.y)*vN.y);
  }
  vWP.y+=rut;
  gl_Position = project(vWP);
}`,
animalShade + impactGLSL + `uniform sampler2D uTrailMaterial, uRockSurface, uFloorScan; uniform vec4 uFoxShadow, uPawShadow[4]; uniform vec2 uShadowSize; uniform float uClip; in vec4 vAir; in float vCover; in vec3 vGround; in vec3 vWP; in vec3 vN; out vec4 o;
${archGround}
// Project the same mineral grain onto the bank, floor and sidewalls.
vec3 bankWeights(vec3 n){
  vec3 w = abs(n); w *= w; w *= w; return w / (w.x + w.y + w.z);
}
// Exposed rock, talus and snow on the distant range. One oblique scan carries
// the bedrock onto vertical walls. A second tile supplies individual angular
// blocks and their relief on scree fans, then fades into open, low shrub cover.
vec4 mountainSurface(vec3 dx, vec3 dy, float crag, float seam, float chute, inout vec3 normal, out float snow){
  vec3 geom = normalize(vN);
  const vec3 strike = vec3(0.038,0.017,-0.025), dip = vec3(0.012,0.067,0.029);
  vec2 scanUV = vec2(dot(vWP,strike),dot(vWP,dip)) + vec2(0.16*seam,0.27*crag);
  vec3 scan = textureGrad(uRockSurface,scanUV,vec2(dot(dx,strike),dot(dx,dip)),vec2(dot(dy,strike),dot(dy,dip))).rgb;
  vec3 bedding = (scan.r-0.5)*normalize(strike) + (scan.g-0.5)*normalize(dip);
  vec3 face = normalize(normal + 1.04 * (bedding - normal * dot(bedding,normal)));
  float bowl = vGround.z, altitude = vWP.y;
  // Long-lived snow tongues follow the hollows below a cirque. Convex ribs
  // stay exposed well above the first snow in a neighbouring gully.
  float lee = dot(geom.xz,WIND_DIR);
  float catchment = clamp(2.7*bowl+0.44*lee,-1.,1.);
  float snowHeight = altitude+17.*catchment+11.*(0.5-crag)+4.*(0.5-seam);
  float shelter = 0.28*(0.5-crag)+0.18*(0.5-seam)+0.08*(0.5-chute)+0.14*catchment;
  float mantle = mix(geom.y,normal.y,0.26)-0.63+clamp((altitude-72.)*0.0016,-0.045,0.085)+shelter;
  float footprint = max(length(dx),length(dy));
  float snowLine = smoothstep(44.,70.,snowHeight);
  snow = snowLine*smoothstep(-0.040,0.040+min(0.040,0.018*footprint),mantle);

  float bedPhase = dot(vWP,vec3(0.026,0.098,-0.038)) + 0.49*seam + 0.78*crag;
  float bands = 0.5 + 0.5*cos(6.28318*bedPhase)*(1.-smoothstep(0.6,3.,footprint));
  float fracture = smoothstep(0.08,0.33,abs(seam-0.48)+0.24*chute);
  float spall = smoothstep(0.34,0.72,scan.b+0.22*chute-0.09);
  vec3 schist = mix(vec3(0.039,0.057,0.084),vec3(0.36,0.34,0.31),0.31*crag+0.49*chute+0.20*bands);
  schist *= (0.60+0.71*fracture)*(0.57+0.94*spall);
  // Broken bedding planes run across the face. Scree and snow bury them at
  // the toe of the wall; fine seams disappear with the projected footprint.
  schist *= 1.-0.48*smoothstep(0.66,0.96,bands)*fracture;
  float apron = smoothstep(0.48,0.83,geom.y)*smoothstep(-0.13,0.37,0.30*bowl+0.63*chute-0.21);
  vec2 fanUV = vWP.xz*0.010 + vec2(0.18*crag,0.13*seam);
  vec4 blocks = textureGrad(uTrailMaterial,fanUV,0.010*dx.xz,0.010*dy.xz);
  float stone = smoothstep(0.42,0.80,blocks.b);
  vec3 talus = mix(vec3(0.13,0.111,0.096),vec3(0.28,0.257,0.226),stone)*(0.66+0.54*blocks.a);
  schist = mix(schist,talus,0.76*apron);
  vec3 relief = vec3(blocks.r-0.5,0.,blocks.g-0.5);
  face = normalize(face+apron*(0.34+1.25*stone)*(relief-face*dot(face,relief)));
  // Dark mats of scrub thin into separate colonies and end at the scree.
  float heath = (1.-smoothstep(34.,61.,altitude+9.*crag-6.*catchment))*smoothstep(0.56,0.84,geom.y);
  float colony = smoothstep(0.26,0.69,0.40*seam+0.36*chute+0.24*blocks.a+0.16*bowl);
  schist = mix(schist,mix(vec3(0.080,0.098,0.051),vec3(0.031,0.067,0.045),colony),heath*(0.43+0.57*colony)*(1.-0.65*stone));
  // Coarse blocks break the edge of thin snow. Deeper drifts bury the blocks
  // and soften their normals while keeping the shape of the underlying bowl.
  float powder = smoothstep(-0.025,0.24,mantle+0.07*(chute-0.5));
  snow *= 1.-0.29*stone*apron*(1.-powder);
  float openSnow = smoothstep(-0.13,0.54,dot(geom,uStarDir)-0.23*max(catchment,0.));
  vec3 frost = mix(vec3(0.32,0.55,0.70),vec3(0.94,0.95,0.96),powder);
  frost *= mix(vec3(1.),vec3(0.71,0.85,1.),(1.-openSnow)*clearAfternoon());
  // Wind exposes blue ice between deposits, even high on the shoulders.
  frost *= mix(0.76+0.31*scan.b+0.12*spall,1.,powder*(0.52+0.48*chute));
  normal = normalize(mix(face,mix(normal,geom,0.64*powder),snow));
  return vec4(mix(schist,frost,snow),mix(0.78,mix(0.44,0.86,powder),snow));
}
vec3 lastAlpineLight(float snow,float nl,float sun){
  float low = (1.-smoothstep(0.07,0.40,uStarDir.y))*smoothstep(-0.07,0.08,uStarDir.y);
  return vec3(1.,0.43,0.28)*(0.19*low*snow*smoothstep(40.,110.,vWP.y)*max(0.,nl)*sun*(1.-uNight));
}
void main(){
  if (vWP.y < uClip) discard;
  vec2 p = vWP.xz; vec2 uv = fieldUV(p); float inf = inField(uv);
  vec2 gr = vec2(0.);
  if (inf > 0.) gr = vec2(texture(uGround, uv).r, texture(uWear, uv).r);
  float moist = min(1., gr.r + uSheet * inf), wear = gr.g;
  // the strip the lake keeps wet, breathing with the lapping
  float lap = 0.05 * sin(uTime * 0.9 + dot(vWP.xz, vec2(0.7, 0.4)) * 0.8) + 0.035 * sin(uTime * 1.7 + vWP.x * 1.3);
  float bank = vWP.y - vGround.y;
  float wetBand = (1. - smoothstep(0.04, 0.25 + lap, bank)) * smoothstep(-0.16, -0.035, bank);
  moist = max(moist, wetBand * 0.85);
  float dist = length(vWP - uCam);
  vec3 N = normalize(vN);
  float dn = 1. - smoothstep(8., 45., dist);
  float steep = smoothstep(0.19, 0.53, 1. - N.y);
  float fine = 1. - smoothstep(30., 90., dist);
  vec3 terrainDx=dFdx(vWP), terrainDy=dFdy(vWP);
  vec2 sill=p-vec2(${riverX(falls.lip).toFixed(3)},${falls.lip});
  bool atSill=abs(sill.y)<4.2 && abs(sill.x)<5.5;
  float mineral=0.5;
  if ((fine > 0. && steep > 0.) || atSill) {
    // The same metre-scale scan supplies cavities, colour and the shape that
    // catches side light, including vertical faces and the lip of the falls.
    vec3 w=bankWeights(N), sp=vWP*0.63, dx=terrainDx*0.63, dy=terrainDy*0.63;
    vec3 sx=textureGrad(uRockSurface,sp.zy,dx.zy,dy.zy).rgb;
    vec3 sy=textureGrad(uRockSurface,sp.xz,dx.xz,dy.xz).rgb;
    vec3 sz=textureGrad(uRockSurface,sp.xy,dx.xy,dy.xy).rgb;
    mineral=dot(w,vec3(sx.b,sy.b,sz.b));
    vec3 relief=w.x*vec3(0.,sx.g-.5,sx.r-.5)+w.y*vec3(sy.r-.5,0.,sy.g-.5)+w.z*vec3(sz.rg-.5,0.);
    N=normalize(N+dn*steep*(1.-0.6*moist)*1.28*(relief-N*dot(N,relief)));
  }
  if (dn > 0. && steep < 1.) {
    // Broad hollows only. The mipmapped earth tile supplies the close relief.
    vec2 grad = noiseSlope(p * 2.6).yz;
    N = normalize(N - dn * (1. - steep) * (1. - 0.7 * wear) * (1. - 0.6 * moist) * vec3(grad.x, 0., grad.y) * 0.19);
  }
  // Split the distant cliffs along two intersecting families of joints. Stretched
  // folds produce long rock ribs with snow chutes between them, even on the phone mesh.
  float far = smoothstep(55., 130., dist), slopeG = 1. - normalize(vN).y;
  float crag = 0.5, seam = 0.5, chute = 0.5;
  // Include elevation in both projections so steep faces keep their texture.
  const vec3 strike = vec3(0.092, 0.014, -0.071), dip = vec3(0.018, 0.064, 0.025);
  const vec3 crossJoint = vec3(0.084, -0.029, 0.174), slip = vec3(-0.016, 0.093, 0.034);
  const vec3 cleft = vec3(0.47, 0.035, -0.31), plunge = vec3(0.055, 0.13, 0.05);
  vec2 narrow = vec2(dot(vWP, crossJoint), dot(vWP, slip));
  float foldFilter = 1. - smoothstep(0.16, 0.64, max(fwidth(narrow.x), fwidth(narrow.y)));
  vec2 fissure = vec2(dot(vWP, cleft), dot(vWP, plunge));
  float chuteFilter = 1. - smoothstep(0.25, 0.85, max(fwidth(fissure.x), fwidth(fissure.y)));
  if (far > 0.) {
    vec3 broad = noiseSlope(vec2(dot(vWP, strike), dot(vWP, dip)));
    vec3 joint = noiseSlope(narrow + vec2(1.2 * broad.x, 5.7));
    crag = broad.x;
    seam = mix(0.5, joint.x, foldFilter);
    vec3 broadSlope = broad.y * strike + broad.z * dip;
    vec3 jointSlope = joint.y * (crossJoint + 1.2 * broadSlope) + joint.z * slip;
    vec3 grad = 6.2 * broadSlope + 3.1 * foldFilter * jointSlope;
    vec3 flute = noiseSlope(fissure + vec2(1.7 * seam, crag));
    chute = mix(0.5, flute.x, chuteFilter);
    grad += 0.95 * chuteFilter * (flute.y * (cleft + 1.7 * foldFilter * jointSlope) + flute.z * (plunge + broadSlope));
    N = normalize(N - far * (grad - N * dot(N, grad)));
  }
  float slope = 1. - N.y, y = vWP.y;
  float outerRange = smoothstep(122.,206.,max(abs(p.x),abs(p.y)));
  float alpine = smoothstep(30.-11.*outerRange,51.-15.*outerRange,y+(0.5-crag)*8.);
  float snow = 0.;
  vec4 ridge = vec4(0.);
  vec3 alpineNormal = N;
  if (alpine > 0.) ridge = mountainSurface(terrainDx,terrainDy,crag,seam,chute,alpineNormal,snow);
  // Beyond the playable basin a fully alpine pixel has no meadow, walking
  // track, shore or local fields. Finish it before those materials are read.
  if (alpine >= 1. && inf == 0.) {
    float nl = dot(alpineNormal,uSunDir);
    float sun = nl > 0. ? directLight(vWP) : 0.;
    vec3 lit = pbr(ridge.rgb,ridge.a,0.,alpineNormal,normalize(uCam-vWP),vWP,sun,0.);
    o = vec4(tonemap((lit+lastAlpineLight(snow,nl,sun))*vAir.a+vAir.rgb),0.);
    return;
  }
  // fine noise only where it can be seen; past that it just shimmers into grain
  float n1 = mix(crag, seam, 0.35);
  if (far < 1.) n1 = mix(fbm3(p * 0.3), n1, far);
  float n2 = 0.5, n3 = 0.45;
  if (fine > 0.) {
    vec2 grain = vec2(mineral, smoothstep(.13,.83,mineral));
    if (steep < 1.) grain = mix(vec2(vnoise(p * 2.7), vnoise(p * 9.)), grain, steep);
    n2 = mix(n2, grain.x, fine); n3 = mix(n3, grain.y, fine * fine);
  }
  float hummocks = smoothstep(0.24, 0.68, n1 + (n2 - 0.5) * 0.36);
  // Under the meadow lies its own litter: last season's blades flat in fine strokes over dark soil, the colour of the
  // stand above it, so distant grass cover carries the same pigment as nearby blades.
  vec3 stand = meadowStand(p).rgb;
  float clump = vnoise(p * 2.3 + 4.1);
  float thatch = mix(0.5, smoothstep(0.26, 0.76, 0.63 * clump + 0.37 * n3), fine);
  vec3 litter = stand * mix(0.16, 0.52, smoothstep(0.18, 0.85, thatch)) * (0.8 + 0.4 * clump) + vec3(0.012, 0.010, 0.009);
  vec3 moss = mix(litter * 0.78, litter * 1.12 + vec3(0.01, 0.02, 0.008), hummocks) * (0.82 + 0.36 * n3);
  vec3 sand = mix(vec3(0.16, 0.12, 0.083), vec3(0.41, 0.34, 0.22), n1) * (0.75 + 0.42 * n2);
  vec3 bed = mix(vec3(0.060, 0.096, 0.082), vec3(0.24, 0.23, 0.16), n2) * (0.74 + 0.48 * n3);
  vec3 rock = mix(vec3(0.095, 0.103, 0.117), vec3(0.33, 0.28, 0.25), n2 * 0.65 + n1 * 0.35);
  vec3 alb = moss; float rough = 0.88, metal = 0.;
  float wrack = vnoise(p * vec2(2.7, 1.4) + n1 * 2.);
  float shore = 1. - smoothstep(0.17, 0.52 + 0.33 * wrack, bank);
  float tide = smoothstep(-0.24, -0.04, bank) * (1. - smoothstep(0.04, 0.37 + 0.21 * wrack, bank));
  sand *= mix(vec3(1.), vec3(0.60, 0.67, 0.66), tide);
  alb = mix(alb, sand, shore); rough = mix(rough, 0.75 - 0.25 * tide, shore);
  float under = 1. - smoothstep(-0.35, -0.05, bank);
  alb = mix(alb, bed, under);
  float upland = smoothstep(54., 79., max(abs(p.x), abs(p.y)));
  vec3 heath = mix(vec3(0.045, 0.12, 0.095), vec3(0.15, 0.13, 0.083), smoothstep(-50., 70., p.x + p.y * 0.35));
  alb = mix(alb, mix(heath, litter, 0.5) * (0.68 + 0.55 * hummocks + 0.15 * n3), upland * (1. - shore) * 0.64);
  float rk = max(smoothstep(0.34, 0.58, mix(slopeG, slope, 0.22) + 0.13 * n2), smoothstep(6. + 11. * upland, 12. + 16. * upland, y) * 0.8);
  alb = mix(alb, rock, rk); rough = mix(rough, 0.62, rk);
  if (atSill) {
    float layer=vnoise(vec2(dot(p,vec2(0.88,-0.38))*0.65,vWP.y*2.4+0.30*vWP.x+1.6*n1));
    float face=smoothstep(0.08,0.39,slopeG)*(1.-smoothstep(1.9,4.2,abs(sill.y)))*(1.-smoothstep(3.5,5.5,abs(sill.x)));
    float drier=smoothstep(-0.03,0.84,bank+0.20*(n2-0.5));
    vec3 slate=shale(0.24+0.57*layer)*(0.54+0.90*mineral)*(0.69+0.31*drier);
    float cap=smoothstep(0.55,0.85,vN.y+0.17*(n2-0.5))*smoothstep(0.33,0.64,0.6*n1+0.4*mineral)*drier;
    slate=mix(slate,mix(vec3(0.067,0.106,0.039),vec3(0.17,0.21,0.078),n2)*(0.72+0.46*n3),cap);
    alb=mix(alb,slate,face); rough=mix(rough,mix(0.44,0.76,drier),face);
  }
  // Discontinuous beds and runoff flutes break up the exposed valley cliffs at the scale
  // visible across the lake. The height coordinate keeps detail on near-vertical faces.
  float cliff = smoothstep(0.10, 0.46, slopeG) * smoothstep(3., 11., y) * (1. - smoothstep(34., 55., y)) * (1. - vGround.x);
  if (cliff > 0.001) {
    float lateral = dot(p, vec2(0.78, 0.62));
    float bedHeight = y + dot(p, vec2(0.15, -0.09)) + 1.65 * n1;
    float lithology = fbm3(vec2(lateral * 0.16, bedHeight * 0.72));
    float flutes = vnoise(p * vec2(0.34, 0.23) + vec2(bedHeight * 0.10, n1));
    float ledge = smoothstep(0.31, 0.69, lithology + (n1 - 0.5) * 0.33);
    float runnel = smoothstep(0.44, 0.80, flutes) * (1. - 0.66 * ledge);
    vec3 face = mix(vec3(0.078, 0.092, 0.103), vec3(0.38, 0.29, 0.20), ledge);
    face = mix(face, vec3(0.050, 0.074, 0.065), runnel * 0.80);
    // Pale gneiss is exposed on the southeast face of the western switchbacks.
    // Its dipping bands cross the hiking benches and taper out at the hill's foot.
    vec2 spur = (p - vec2(-40., -26.)) / vec2(22., 15.);
    float exposure = 1. - smoothstep(0.38, 1., dot(spur,spur));
    if (exposure > 0.) {
      const vec3 strike = vec3(0.15,0.08,-0.10), dip = vec3(0.042,0.27,0.06);
      vec3 grain = textureGrad(uRockSurface, vec2(dot(vWP,strike),dot(vWP,dip)) + 0.17*flutes,
        vec2(dot(terrainDx,strike),dot(terrainDx,dip)), vec2(dot(terrainDy,strike),dot(terrainDy,dip))).rgb;
      vec3 bedding = (grain.r-0.5)*normalize(strike) + (grain.g-0.5)*normalize(dip);
      float fault = bedHeight * 0.31 + lateral * 0.16 + lithology * 0.43;
      float seam = (1. - smoothstep(0.035, 0.20, abs(fract(fault + 0.5) - 0.5))) * smoothstep(0.23, 0.63, flutes);
      float pale = smoothstep(0.30,0.70,0.33*ledge+0.67*grain.b);
      vec3 gneiss = mix(vec3(0.12,0.145,0.15),vec3(0.73,0.69,0.55),pale);
      gneiss = mix(gneiss,vec3(0.76,0.73,0.58),0.82 * seam);
      face = mix(face,gneiss*(1. - 0.27*runnel),exposure);
      N=normalize(N+exposure*cliff*2.4*(bedding-N*dot(N,bedding)));
    }
    // Water-dark runnels support cushions of moss on the shelves. Exposed ribs
    // stay bare and the hiking tread keeps its worn mineral surface.
    float shelf = smoothstep(0.21, 0.78, vN.y + 0.32 * flutes - 0.18 * ledge);
    float cushion = smoothstep(0.30, 0.68, 0.60 * flutes + 0.40 * n1 + 0.15 * (n2 - 0.5)) * shelf;
    vec3 lichen = mix(vec3(0.030, 0.081, 0.034), vec3(0.235, 0.295, 0.074), shelf * (0.23 + 0.60 * ledge + 0.17 * n2));
    face = mix(face, lichen * (0.65 + 0.66 * n3), cushion);
    alb = mix(alb, face * (0.73 + 0.46 * n1), cliff);
    N = normalize(N + cliff * (vec3(0., 1., 0.) - N * N.y) * (0.68 * ledge - 0.26 - runnel * 0.20));
  }
  vec2 hill=(p/${LAYOUT_SCALE}.-vec2(-41.,-35.))/vec2(32.,30.);
  float turf=(1.-smoothstep(.52,1.,dot(hill,hill)))*smoothstep(.27,.72,vN.y+.13*(n2-.5));
  alb=mix(alb,mix(vec3(.044,.116,.023),vec3(.19,.30,.059),n2)*(.70+.64*n3),turf);
  vec2 isle=p-vec2(${ISLET[0].toFixed(3)},${ISLET[1].toFixed(3)});
  float islandDist=length(vec2((isle.x+0.21*isle.y)/${ISLET_WIDTH},isle.y/${ISLET_DEPTH}));
  float islandStone=(1.-smoothstep(1.07,1.50,islandDist))*smoothstep(-0.35,0.28,y);
  float mantleSoil = islandStone * smoothstep(0.42,0.93,vN.y)*(1.-0.72*smoothstep(0.52,0.98,islandDist));
  if (islandStone>0.) {
    // Dipping stone beds surface along the shoulders. Moss catches the tops
    // of shelves while wave-washed seams break up their shaded faces.
    float drift = (n1-0.5)*1.35 + (n2-0.5)*0.21;
    float bed = 1.72*y + dot(isle,vec2(0.22,-0.13)) + drift;
    float lens = vnoise(vec2(dot(isle,vec2(0.67,-0.41))+n1,bed));
    float shale = smoothstep(0.27,0.76,lens+0.19*(n3-0.5));
    float joint = (1.-smoothstep(0.02,0.15,abs(fract(bed+0.5)-0.5)))*smoothstep(0.27,0.64,lens);
    vec3 face = mix(vec3(0.082,0.102,0.118),vec3(0.40,0.37,0.30),shale)*(1.-0.40*joint);
    float moss = smoothstep(0.41,0.75,vN.y+0.22*(lens-0.5))*smoothstep(0.29,0.63,n2+0.22*shale);
    face = mix(face,mix(vec3(0.083,0.114,0.044),vec3(0.26,0.30,0.10),n2),0.82*moss);
    alb = mix(alb,face*(0.76+0.48*n3),islandStone*(1.-0.7*mantleSoil));
  }
  // The smaller offset, rotated soil patch neither copies the chip pattern nor
  // inherits its slope direction. Use explicit derivatives across the verge.
  vec2 dx=terrainDx.xz, dy=terrainDy.xz;
  // The same tread that suppresses grass roots governs the material. Break
  // only the partially worn edge so the packed centre stays readable.
  float edge = 4. * vGround.x * (1. - vGround.x);
  float pathMask=smoothstep(0.09,0.91,vGround.x+edge*((n2-0.5)*0.43+(clump-0.5)*0.22));
  float soilCover = max(pathMask, mantleSoil);
  float compact = max(pathMask, smoothstep(0.025,0.60,wear));
  float pore = 0.50;
  // where the meadow's floor still shows through what has been laid over it
  float meadowFloor = fine * (1. - shore) * (1. - under) * (1. - rk) * (1. - cliff) * (1. - islandStone) * (1. - 0.6 * upland);
  if (vGround.x>0.01 || mantleSoil>0. || meadowFloor>0.01) {
    mat2 rot = mat2(0.80,0.60,-0.60,0.80);
    vec2 soilUV = p*0.38+vec2(0.12*n1,0.045*n2);
    vec4 coarse = textureGrad(uTrailMaterial,soilUV,0.38*dx,0.38*dy);
    float closeDetail=1.-smoothstep(28.,58.,dist);
    vec4 detail=vec4(.5,.5,.4,.5);
    if(closeDetail>0.) detail=mix(detail,textureGrad(uTrailMaterial,1.21*(rot*p)+vec2(.19,.61),1.21*(rot*dx),1.21*(rot*dy)),closeDetail);
    float grains = 0.56*coarse.a + 0.44*detail.a;
    // Signed inclusion around 102/255. Organics and shale filter smoothly
    // into the neutral earth value as the texture recedes.
    float grit = max(0.,max(coarse.b-0.4,0.57*(detail.b-0.4))) / 0.6;
    float scraps = max(0.,max(0.4-coarse.b,0.73*(0.4-detail.b))) / 0.4;
    vec3 clay=mix(vec3(0.102,0.069,0.051),vec3(0.38,0.239,0.151),0.19+0.48*n1+0.33*n2);
    float crumb = smoothstep(0.32,0.72,grains);
    float loose = 1.-compact;
    // Humus accumulates under crowns. On the verge the stand takes hold in
    // pockets in the loam, leaving mineral chips visible through the roots.
    float humus = loose*(0.20+0.66*vCover);
    clay *= mix(vec3(1.),vec3(0.52,0.64,0.58),humus);
    vec3 earth = clay*(0.50+0.96*crumb+0.06*compact);
    vec3 flakes = shale(0.15+0.75*coarse.a) * (0.83+0.45*detail.a);
    earth = mix(earth,flakes,grit);
    float margin = smoothstep(0.20,0.79,0.50*thatch+0.32*hummocks+0.18*(1.-crumb));
    float rootCover = loose*loose*margin*(1.-grit)*(1.-0.50*vCover);
    vec3 roots = mix(stand*0.36,earth,0.20)*(0.77+0.42*detail.a);
    vec3 floorCol = mix(earth,roots,rootCover);
    float litterCover = scraps*(0.24+loose*(0.54+0.22*vCover))*(1.-grit);
    vec3 leafMould = mix(vec3(0.118,0.054,0.021),vec3(0.45,0.248,0.088),crumb);
    floorCol = mix(floorCol,leafMould,litterCover);
    float soilWeight=max(soilCover,meadowFloor);
    vec2 relief=(2.*coarse.rg-1.)*0.65 + transpose(rot)*(2.*detail.rg-1.)*0.53;
    if (dn>0.) {
      // This two-metre scan keeps a leaf edge, its shadowed socket and the
      // change in normal together. Feet press loose litter into the trail.
      const mat2 bed=mat2(.96,-.28,.28,.96);
      vec2 bedUV=bed*p*.47+vec2(.24*n1,.16*n2);
      vec4 scan=textureGrad(uFloorScan,bedUV,.47*(bed*dx),.47*(bed*dy));
      float leaf=clamp((1.-scan.a)*1.65,0.,1.);
      float settled=leaf*dn*(.09+.77*loose+.12*vCover);
      vec3 leafHue=mix(vec3(.20,.088,.035),vec3(.46,.30,.093),scan.b);
      floorCol=mix(floorCol,leafHue,settled);
      floorCol*=1.+dn*(scan.b-.5)*mix(1.18,.80,leaf);
      relief+=transpose(bed)*(2.*scan.rg-1.)*dn*(.87-.32*compact);
    }
    alb=mix(alb,floorCol,soilWeight);
    // Dark pore edges anchor the small mineral inclusions in the tread.
    alb*=1.-.35*dn*soilWeight*(1.-crumb)*(1.-grit);
    float surfaceRelief = mix(1.25,0.79,compact*(1.-grit));
    vec3 soilSlope=vec3(relief.x,0.,relief.y);
    N=normalize(N+(soilSlope-N*dot(N,soilSlope))*soilWeight*surfaceRelief);
    rough=mix(rough,0.93-0.14*compact-0.16*grit,soilWeight);
    pore=mix(pore,0.16+0.78*(1.-crumb)*(1.-grit),soilWeight);
  }
  float vein = rk * smoothstep(0.74, 0.8, n3) * (1. - smoothstep(12., 28., dist));
  // Pale seams are silica in the bedrock, so they keep a broad dielectric highlight.
  rough = mix(rough, 0.48, vein);
  alb = mix(alb, vec3(0.33, 0.30, 0.29), vein * 0.44);
  // forest under the snow line on the far slopes, rock laid down in strata, and snow that settles on ledges and in
  // gullies while steep faces and the sharpest crests stay bare
  float treeline = far * smoothstep(9., 15., y) * (1. - smoothstep(24., 36., y + n1 * 8.)) * (1. - smoothstep(0.45, 0.7, slope));
  // Tree cover climbs the sheltered folds in small tongues. The joints
  // already sampled for relief give these patches a stable scale at range.
  float grove = smoothstep(0.25, 0.71, 0.66 * seam + 0.34 * chute);
  vec3 forestFloor = mix(vec3(0.066, 0.078, 0.061), vec3(0.026, 0.062, 0.066), grove);
  alb = mix(alb, forestFloor, treeline * (0.48 + 0.45 * grove));
  // Broad, tilted beds cut across the relief. Narrow benches weather to a lighter colour.
  float bench = smoothstep(0.30,0.72,0.64*crag+0.36*seam);
  alb *= mix(vec3(1.),mix(vec3(0.74,0.78,0.90),vec3(1.24,1.14,0.96),bench),rk*far);
  if (alpine > 0.) {
    alb = mix(alb,ridge.rgb,alpine);
    rough = mix(rough,ridge.a,alpine);
    N = normalize(mix(N,alpineNormal,alpine));
  }
  vec2 toeDelta=(p-vec2(${hollowArch[0]}.,${hollowArch[1]}.))/${LAYOUT_SCALE}.;
  vec2 toeStrike=vec2(${archStrike[0].toFixed(6)},${archStrike[1].toFixed(6)});
  vec2 toe=vec2(dot(toeDelta,toeStrike)-30.,dot(toeDelta,vec2(-toeStrike.y,toeStrike.x))-4.);
  float apron=1.-smoothstep(.74,1.,length(toe/vec2(33.,32.)));
  if(apron>.001){
    vec3 grassNormal;
    vec3 grass=archMeadow(uFloorScan,vWP,normalize(vN),terrainDx,terrainDy,pathMask,grassNormal);
    alb=mix(alb,grass,apron);
    N=normalize(mix(N,grassNormal,apron));
  }
  // Preserve clustered colour, relief and undergrowth shadows after
  // discrete shoots retire. Project both layers in metres, across tile edges.
  float sward=smoothstep(9.,39.,dist)*(1.-shore)*(1.-pathMask)*(1.-alpine)
             *(1.-cliff)*(1.-rk)*smoothstep(.58,.90,vN.y);
  if(sward>.001){
    vec3 bankTuft=noiseSlope(mat2(.68,.32,-.32,.68)*p+.83*seam);
    vec3 bedTuft=noiseSlope(p*.17+2.3*crag);
    float resolve=1.-smoothstep(.44,1.85,max(length(terrainDx),length(terrainDy)));
    float tufts=mix(.5,bankTuft.x,resolve);
    vec3 growth=stand*mix(vec3(.22,.32,.31),vec3(.93,.78,.51),
        smoothstep(.23,.84,.55*bedTuft.x+.45*tufts));
    growth*=1.-.52*vCover;
    alb=mix(alb,growth,sward*.76);
    vec2 rug=.15*bedTuft.yz+.23*resolve*bankTuft.yz;
    N=normalize(N-sward*vec3(rug.x,0.,rug.y));
  }
  // Sand sorts into pockets of shingle. Loose cobbles here are actual settled meshes.
  float cobZ = smoothstep(0.34, 0.72, normalize(vN).y) * (1. - smoothstep(0.30, 0.83, bank)) * smoothstep(-1.6, -0.9, bank) * (1. - smoothstep(14., 32., dist)) * (1. - 0.6 * rk);
  // Only exposed faces need surface light. Caustics also tint indirect light
  // in the shallows, so they share the same visibility sample here.
  float sun = 0.;
  if (dot(N, uSunDir) > 0. || (cobZ > 0.01 && under > 0. && uNight < 1.)) sun = directLight(vWP)*animalVisibility(vWP);
  if (cobZ > 0.01) {
    mat2 driftDir = mat2(0.89, 0.46, -0.46, 0.89);
    vec2 stretch = vec2(0.57, 1.12);
    vec2 bedUV = (driftDir*p)*stretch + vec2(n1,n2)*0.51;
    vec4 grit = textureGrad(uTrailMaterial, bedUV, (driftDir*dx)*stretch, (driftDir*dy)*stretch);
    float deposit = smoothstep(0.25,0.74, 0.57*n1 + 0.43*n2 + 0.23*(grit.a-0.5));
    float chip = max(0.,grit.b-0.4)/0.6;
    vec3 shingle = mix(alb * (0.73 + 0.52*grit.a), shale(0.29+0.69*grit.a), 0.15+0.69*chip);
    float wcob = cobZ * (0.40 + 0.60*deposit);
    alb = mix(alb, shingle, wcob);
    vec2 relief = transpose(driftDir)*((grit.rg*2.-1.)*stretch);
    N = normalize(N + vec3(relief.x,0.,relief.y)*wcob*0.50);
    rough = mix(rough, 0.65-0.12*under, wcob);
    pore=mix(pore,0.23+0.69*(1.-grit.a)*(1.-chip),wcob);
    // Soft moving caustic patches break across the sand and gravel in sunlit shallows.
    float drift = dot(p, vec2(1.6, 1.0)) + uTime * 0.70 + 4.0 * n1;
    float fold=sin(drift*2.6+sin(p.y*1.7-uTime*.43)*2.8);
    float lattice=cos(dot(p,vec2(-3.4,7.2))+uTime*1.23+4.*n2+fold);
    float focus=1.-smoothstep(.02,.34,abs(fold+.66*lattice));
    alb *= 1. + 1.4 * under * (1. - uNight) * sun * wcob * focus * (1. - 0.85*uStorm);
  }
  vec4 earthContact=contactAtRoot(p);
  float charred=earthContact.z;
  float cut=smoothstep(.004,.09,abs(earthContact.w));
  alb=mix(alb,vec3(.21,.112,.055)*(.53+.85*pore+earthContact.w),cut*.8);
  alb=mix(alb,vec3(.019,.012,.009)*(.6+.8*pore),smoothstep(.04,.86,charred));
  // Fresh pressure darkens the loose grains even where an old path is fully packed.
  float printWear = smoothstep(0.03,0.59,wear)*(1.-under)*(1.-rk);
  alb *= 1.-printWear*mix(0.25,0.15,pathMask);
  rough = mix(rough,0.66,printWear);
  // Water darkens porous earth before a continuous film covers its raised grit.
  float damp = clamp(moist*(0.68+0.64*pore),0.,1.);
  alb *= mix(vec3(1.),vec3(0.48,0.55,0.60),damp);
  rough = mix(rough,0.30,smoothstep(0.11,0.78,damp)*0.87);
  vec3 V = normalize(uCam - vWP);
  vec3 col = pbr(alb, rough, metal, N, V, vWP, sun, vCover);
  // The last warm light catches sun-facing peaks while the valleys cool.
  col += lastAlpineLight(snow*alpine,dot(N,uSunDir),sun);
  // Scuffed dirt keeps its wear and moisture. Living blades and leaves carry contact light.
  col += moss * uNight * 0.16 * (1. - rk) * (1. - shore) * (1. - pathMask);
  vec2 delta=p-uFoxShadow.xy;
  float reach=max(uShadowSize.x,uShadowSize.y);
  if (uFoxShadow.w>0. && dot(delta,delta)<1.65*reach*reach) {
    vec2 along=vec2(sin(uFoxShadow.z),-cos(uFoxShadow.z)),side=vec2(-along.y,along.x);
    vec2 body=vec2(dot(delta,along),dot(delta,side))/uShadowSize;
    float belly=.36*uFoxShadow.w*(1.-smoothstep(.02,1.,dot(body,body)));
    float contact=0.;
    for(int i=0;i<4;i++) {
      vec4 paw=uPawShadow[i];
      if(paw.w<=0.) continue;
      float gap=max(0.,paw.z-vWP.y), radius=max(.001,paw.w);
      vec2 foot=p-paw.xy;
      vec2 sole=vec2(.88*dot(foot,along),1.22*dot(foot,side))/(radius+.39*gap);
      float opacity=(1.-smoothstep(.03,1.,dot(sole,sole)))*(1.-smoothstep(.014,1.75*radius,gap));
      contact=max(contact,opacity);
    }
    col*=(1.-belly)*(1.-.63*contact*uFoxShadow.w);
  }
  o = vec4(tonemap((col+practiceLight(vWP.xz))*vAir.a + vAir.rgb), 0.);
}`);

const ROCK = program(WORLD_VS + `
uniform bool uBentRock;
in vec3 aPos, aPos1, aPos2, aNor, aNor1, aNor2; in vec4 aI, aS, aBed;
flat out vec4 vBed; flat out vec3 vAlong, vUp;
out vec3 vWP, vLoc, vNl; out float vH, vToe, vCurv;
void main(){
  // Moving stones carry a shape offset in the unused ground-cover
  // channel. Keep mineral UVs pinned to the original rock seed.
  float form = fract(aS.w + (uBentRock ? aBed.z : 0.)) * 3., w = fract(form);
  vec3 rp, rn;
  if (form < 1.) { rp = mix(aPos, aPos1, w); rn = mix(aNor, aNor1, w); }
  else if (form < 2.) { rp = mix(aPos1, aPos2, w); rn = mix(aNor1, aNor2, w); }
  else { rp = mix(aPos2, aPos, w); rn = mix(aNor2, aNor, w); }
  vCurv = (length(rn) - 1.) / 0.45;
  float c = cos(aI.w), s = sin(aI.w);
  vUp = normalize(vec3(-aBed.x, 1., -aBed.y));
  vAlong = normalize(vec3(c, dot(aBed.xy, vec2(c,s)), s));
  mat3 frame = mat3(vAlong, vUp, cross(vAlong,vUp));
  vLoc = rp * aS.xyz; vNl = normalize(rn / aS.xyz); vH = aS.w;
  vWP = aI.xyz + frame * vLoc;
  float cover=uBentRock?0.:aBed.z;
  vBed = vec4(max(0.,cover),aBed.w,max(aS.x,aS.z),max(0.,-cover)); vToe = rp.y;
  gl_Position = project(vWP);
}`,
animalShade + `uniform float uClip; uniform sampler2D uRockSurface, uFloorScan;
${archGround}
flat in vec4 vBed; flat in vec3 vAlong, vUp; in vec3 vWP, vLoc, vNl; in float vH, vToe, vCurv; out vec4 o;
void main(){
  vec3 archDx=dFdx(vWP), archDy=dFdy(vWP);
  if (vWP.y < uClip) discard;
  vec3 V = normalize(uCam - vWP);
  vec2 uv = fieldUV(vWP.xz); float inf = inField(uv);
  float dist = length(uCam - vWP);
  vec3 col;
  {
    vec3 lp = vLoc * 1.6 + vec3(vH * 17.);
    // A metre of mineral grain has the same scale on a pebble and a boulder.
    // Each piece exposes another cut through the bed.
    vec3 Nl = normalize(vNl), aw = Nl*Nl; aw *= aw; aw /= aw.x + aw.y + aw.z;
    // Individual fissures widen into visible bands at the far-side scale.
    float broadRock = smoothstep(16., 53., dist);
    vec3 sp = vLoc * (0.56 + 0.17*vH) + vec3(7.9, 15.1, 8.7)*vH;
    vec4 sx = texture(uRockSurface, sp.zy), sy = texture(uRockSurface, sp.xz), sz = texture(uRockSurface, sp.xy);
    vec4 surf = sx*aw.x + sy*aw.y + sz*aw.z;
    vec3 grad = aw.x*vec3(0., sx.g-0.5, sx.r-0.5) + aw.y*vec3(sy.r-0.5, 0., sy.g-0.5) + aw.z*vec3(sz.r-0.5, sz.g-0.5, 0.);
    vec3 N = normalize(mat3(vAlong, vUp, cross(vAlong, vUp)) * (Nl + 1.45*(grad - Nl*dot(grad,Nl))));
    float near = 1. - smoothstep(10., 30., dist);
    float mineral = surf.b, crack = 1. - smoothstep(0.14, 0.36, mineral);
    float n1 = vnoise(lp.xz * 0.9 + lp.y), n2 = vnoise(lp.xy * 4. + lp.z * 2.);
    float speck = mineral;
    // One stone, the valley's own: the shale the trails are worn from, warm where it weathers toward the trail's clay.
    // Each stone keeps its own tone within it, so they differ as pieces of one bed do.
    vec3 alb = shale(0.2 + 0.62 * n1 + 0.18 * (fract(vH * 3.71) - 0.5));
    alb = mix(alb, vec3(0.33, 0.215, 0.14), 0.25 + 0.35 * smoothstep(0.3, 0.8, n2));
    alb *= 0.48 + 1.02 * mineral;
    alb = mix(alb, vec3(0.42,0.36,0.30), near * 0.38 * smoothstep(0.63,0.89,mineral));
    alb *= mix(0.72, 1.12, smoothstep(-0.4, 0.8, N.y));      // weathered tops pale, overhangs shadowed
    float beds = smoothstep(0.28, 0.64, vnoise(lp.xy * vec2(0.8, 1.88) + n2 * 0.52));
    alb *= (1. - (0.38 + 0.20 * broadRock) * crack) * mix(1., 0.70 + 0.52 * beds, 0.72 * broadRock);
    // the baked curvature: edges worn pale, hollows dark where light and rain reach least
    float edgeWear = smoothstep(0.08, 0.5, -vCurv), hollow = smoothstep(0.05, 0.45, vCurv);
    alb *= (1. + 0.3 * edgeWear) * (1. - 0.42 * hollow);
    float colonised = (1.-smoothstep(0.03,0.55,vBed.x))*smoothstep(0.20,0.80,vBed.z);
    float rosette = mineral;
    float patches = smoothstep(0.5, 0.68, vnoise(lp.xz * 1.7 - lp.y * 2.3 + 5.));
    // only a pale grey crust of lichen here and there, close to the stone's own colour
    float lich = colonised * patches * smoothstep(0.58, 0.62, rosette) * smoothstep(0.05, 0.55, N.y + 0.15) * (1. - crack) * (1. - hollow);
    vec3 lichC = mix(alb, vec3(0.4, 0.39, 0.35), 0.6);
    alb = mix(alb, lichC * (0.85 + 0.25 * speck), lich * 0.35);
    float humus = vnoise(vWP.xz * 1.4 + vH * 5.);
    float moss = colonised * hollow * smoothstep(0.45, 0.85, N.y + 0.38 * (humus - 0.5)) * smoothstep(0.45, 0.7, humus + 0.15 * speck) * 0.5;
    vec3 mossTint = mix(vec3(0.027, 0.08, 0.052), vec3(0.12, 0.215, 0.103), n2);
    moss *= 0.28 + 0.52 * (1.-smoothstep(0.30,2.9,abs(vWP.y-vBed.y)));
    alb = mix(alb, mossTint * (0.68 + 0.6 * speck), moss);
    if(vBed.w>0.){
      // Beds continue across adjoining blocks. Moss takes the damp, sky-facing shelves.
      float layer=vWP.y*1.82+dot(vWP.xz,vec2(.33,-.17))+.41*vnoise(vWP.xz*1.1);
      float fracture=vnoise(vec2(dot(vWP.xz,vec2(.79,.44)),floor(layer)*1.17));
      float joint=(1.-smoothstep(.026,.105,abs(fract(layer)-.5)))*smoothstep(.27,.68,fracture);
      float ledge=smoothstep(.31,.76,N.y+.25*(humus-.5));
      float cap=ledge*(.38+.62*smoothstep(.27,.69,humus+.18*(mineral-.5)))*smoothstep(.03,.55,vWP.y-vBed.y);
      vec3 weathered=mix(alb,vec3(.23,.24,.205)*(.47+.82*mineral),.49);
      alb=mix(weathered*(1.-.33*joint),vec3(.085,.145,.047)*(.61+.85*n2),cap);
      if (vBed.w>1.5) {
        vec3 grassNormal;
        vec3 grass=archMeadow(uFloorScan,vWP,Nl,archDx,archDy,0.,grassNormal);
        // Keep soil on the rock shelf even where the rounded lighting normals wrap over its edge.
        float faceUp=abs(normalize(cross(archDx,archDy)).y);
        float sod=smoothstep(.28,.76,min(Nl.y,faceUp)+.24*(humus-.5)+.13*(mineral-.5));
        alb=mix(alb,grass,sod);
        N=normalize(mix(N,grassNormal,sod));
      }
    }
    float shoreWet;
    alb = waterline(alb, vWP, vBed.y, shoreWet);
    float wet = clamp(max(shoreWet, (texture(uGround, uv).r + uSheet) * inf), 0., 1.);
    // soil splashed up the foot, and the foot darker where the ground hides it from the sky
    alb = mix(alb, vec3(0.15, 0.115, 0.085) * (0.8 + 0.4 * n2), (1. - smoothstep(-0.39, -0.16, vToe + 0.05 * (speck - 0.5))) * 0.32);
    alb *= (1. - 0.3 * wet) * mix(0.64, 1., smoothstep(-0.39, 0.03, vToe));
    float sun = dot(N,uSunDir)>0. ? directLight(vWP)*animalVisibility(vWP) : 0.;
    col = pbr(alb, mix(0.8 - 0.15 * lich, 0.14, wet * 0.9), 0., N, V, vWP, sun, canopyCover(vWP));
    // light the sunlit soil around the stone throws back up onto its lower faces, warm as the trail it lies by
    float below = clamp(0.55 - 0.65 * N.y, 0., 1.);
    float bounce = below * smoothstep(-0.40,-0.08,vToe) * (1. - uNight);
    if (bounce > 0.) col += alb * vec3(0.95, 0.66, 0.42) * bounce * (0.12 + 0.3 * directLight(vWP + vec3(0., -0.3, 0.))) * (1. - 0.7 * wet);
    if (uNight > 0. && moss > 0.) {
      float glow = textureLod(uGlow,uv,0.).r * inf;
      col += mossTint * moss * uNight * (0.28 + glowI(glow));
    }
    col += lichC * lich * (0.03 * uNight) * (0.6 + 0.4 * sin(uTime * 0.8 + vH * 30.));
  }
  o = vec4(tonemap(fogged(col, vWP)), 0.);
}`);

// Interpolate at a covered sample on thin foliage. A pixel center can fall far outside a subpixel triangle.
const JLEAF = program(WORLD_VS + canopyWindShader + BRUSH_VS + `
uniform float uNight; uniform bool uSimpleLeaf; in vec4 aR; in vec4 aD; in vec4 aM; in vec4 aB;
centroid out vec3 vWP, vN;
centroid out vec2 vBlade; flat out vec4 vLeaf; flat out vec3 vAcross; centroid out vec3 vTan;
void main(){
  // Nearby leaves share a raised spine between two curved faces. The distant
  // strip and shadow caster use the same silhouette with three lengthwise spans.
  int id = gl_VertexID;
  float u = uSimpleLeaf ? float(id / 2) / 3. : float(id / 3) / 6.;
  float side = uSimpleLeaf ? (id == 6 ? 0. : float(id % 2) * 2. - 1.) : float(id % 3 - 1);
  float seed = aM.w, L = aD.w;
  vec3 up = vec3(0., 1., 0.), dir = normalize(aD.xyz);
  vec3 sd = cross(up, dir); sd = length(sd) < 1e-3 ? vec3(1., 0., 0.) : normalize(sd);
  float curve = sin(3.14159 * u), lift = aM.x, droop = aM.y;
  vec3 p = aR.xyz + L * (dir * u + up * (lift * curve - droop * u * u));
  vec3 bend = brushBend(aR.xyz + L * (dir * 0.67 + up * (0.86 * lift - 0.45 * droop)));
  p += bend * (0.78 * L * u * u);
  float gust = windWave(aR.xz) * uWind;
  float ripple = tipFlutter(aR.xz,uWindFrame.x,seed);
  // Swivel the whole spray at its stalk. The same angle drives both the
  // shape and normals so the leaf veins stay fixed to the leaf.
  vec2 push = normalize(WIND_DIR + sd.xz * ((seed - 0.5) * 0.61));
  vec2 rush=ruffle(localWind(aR.xz).xy,aR.xz,seed);
  vec2 air=push*gust+1.92*rush;
  gust=length(air);
  if(gust>.001) push=air/gust;
  vec3 hinge = vec3(push.y,0.,-push.x);
  float a = leafBend(gust * (0.38 + 0.40 * seed));
  a += 0.095 * ripple * min(gust, 1.25) * (0.55 + 0.45 * abs(dot(dir.xz, WIND_DIR)));
  vec2 swivel = vec2(cos(a), sin(a));
  vec3 tang = normalize(dir + up * (lift * 3.14159 * cos(u * 3.14159) - 2. * droop * u)
    + bend * (1.56 * u));
  vec3 upper = normalize(cross(tang, sd));
  vec3 across = normalize(sd + upper * ((seed - 0.5) * (0.40 + 1.65 * u)));
  upper = normalize(cross(tang, across));
  // The strap keeps its atlas proportions all the way to its tip.
  float width = L * ${STRAP_ASPECT} * (0.9 + 0.2 * seed) * uLodW;
  p += sd * (seed - 0.5) * L * u * u * 0.43;
  float fold = (0.46 + 0.10 * curve) * 0.6;
  p += across * side * width;
  if (!uSimpleLeaf) p += upper * (1. - abs(side)) * width * fold;
  p = aR.xyz + rotateFoliage(p - aR.xyz, hinge, swivel);
  vN = rotateFoliage(normalize(upper + across * side * fold * 1.65), hinge, swivel);
  vec2 uv = fieldUV(aB.xy);
  vLeaf = vec4(aB.w, aM.w, uNight > 0. ? textureLod(uGlow, uv, 0.).r : 0., clamp(textureLod(uGround, uv, 0.).r + uSheet, 0., 1.));
  vAcross = rotateFoliage(sd, hinge, swivel); vWP = p; vBlade = vec2(u, side); vTan = rotateFoliage(tang, hinge, swivel);
  gl_Position = project(p);
}`, sprayGLSL + `
uniform float uClip; uniform bool uCoverage;
centroid in vec3 vWP, vN, vTan; centroid in vec2 vBlade; flat in vec4 vLeaf; flat in vec3 vAcross; out vec4 o;
void main(){
  if (vWP.y < uClip) discard;
  float u = clamp(vBlade.x, 0., 1.), side = clamp(vBlade.y, -1., 1.);
  float seed = vLeaf.y, wet = vLeaf.w;
  vec4 spray = texture(uLeafSprays, sprayUV(u, side, 1., seed));
  // Coverage sharpened to about a pixel: crisp leaf edges up close, the mips keep far crowns full.
  float cover = clamp((spray.a - 0.5) / max(fwidth(spray.a), 1e-4) + 0.5, 0., 1.);
  if (uCoverage ? cover < 0.02 : spray.a < 0.5) discard;
  vec3 tint = crownPigment(vLeaf.x) * mix(vec3(0.83,0.92,0.87),vec3(1.12,1.02,0.92),seed);
  // Moist leaves deepen within the same pigment family as the dry tissue.
  tint *= mix(vec3(1.),vec3(0.91,0.95,0.94),wet);
  // the leaf's own surface from the atlas: cupped, creased at the midrib, veined
  vec3 Ng = normalize(vN), T = normalize(vTan - Ng * dot(vTan, Ng)), B = cross(Ng, T);
  B *= sign(dot(B, vAcross) + 1e-4);
  vec2 slope = (spray.rg * 2. - 1.) * 2.;
  vec3 N = normalize(Ng + 0.55 * (slope.x * B + slope.y * T)), V = normalize(uCam - vWP);
  float tone = spray.b, stem = 1. - smoothstep(0.02, 0.06, tone);
  float vein = smoothstep(0.82, 0.97, tone);
  vec3 albedo = tint * (0.3 + 0.62 * tone) * (1. - 0.19 * wet);
  albedo = mix(albedo, vec3(0.15, 0.1, 0.075), stem);
  float upper = smoothstep(-0.18, 0.18, dot(N, V));
  vec3 sun = uSunCol * directLight(vWP);
  vec3 sky = mix(ambient(-N), ambient(N), upper) * contactLight(vWP) * mix(vec3(1.), vec3(0.34, 0.48, 0.48), canopyCover(vWP));
  float facing = dot(N,uSunDir);
  vec2 sides = vec2(max(facing,0.),max(-facing,0.));
  float direct = mix(sides.y,sides.x,upper);
  vec3 light = albedo * (2.55 * sky + floraSpill(vWP) + sun * (0.06 + 0.55 * direct));
  // Green laminae transmit more amber and green light, most where they are thin.
  float green = smoothstep(0.01, 0.21, tint.g - tint.r);
  vec3 transmitted = albedo * mix(vec3(1.), vec3(1.58, 1.23, 0.58), green * 0.6);
  light += sun * transmitted * mix(sides.x,sides.y,upper) * 0.36 * (1. - stem) * (0.7 + 0.3 * u);
  float halfAngle = dot(N, normalize(V + uSunDir));
  float sheen = mix(max(-halfAngle,0.),max(halfAngle,0.),upper);
  float broad = sheen * sheen; broad *= broad; broad *= broad;
  float gloss = broad * broad; gloss *= gloss;
  light += sun * direct * (broad * 0.025 + gloss * (0.15 + 0.27 * wet)) * (1. - stem);
  // A waxy leaf also catches a broad strip of open sky between the boughs.
  float skyFacing = max(0., reflect(-V, N).y);
  float rim = 1. - abs(dot(N, V)); rim *= rim;
  light += sky * (skyFacing * skyFacing) * (0.10 + 0.64 * rim) * (0.60 + wet) * (1. - stem);
  float night = smoothstep(0.12, 0.95, uNight), response = glowI(vLeaf.z);
  float reached = smoothstep(0.01, 0.45 + 0.27 * u, response);
  float tips = smoothstep(0.64, 0.97, u) * (1. - stem);
  vec3 luminous = mix(tint, sqrt(tint), 0.45);
  light += luminous * night * (vein * (0.24 + 0.32 * seed + 0.72 * reached * response) + tips * (0.14 + 0.17 * response));
  o = vec4(tonemap(fogged(light, vWP)), uCoverage ? cover : 0.);
}`);

// grass: Corey's blade (ceeboozwah/grass), ported. Three rows plus a tip, quadratic bend, width taper,
// rounded normals, rolling gust waves, a root-mid-tip ramp with patch noise and root AO, sun backlight through
// the tips. Wired to the certified fields: wear tramples it flat, moisture droops and darkens it, glow lights
// the tips you stirred. Instances are shuffled, so drawing a prefix is an even thinning (adaptive density).
const grassDefines = (GRASS_LAB ? '#define GRASS_LAB\n' : '') + (!TEST ? '#define BLADE_CONTACT\n' : '');
const bladeVertex = impactGLSL + `

#ifdef GRASS_LAB
out float vContact;
#endif
layout(location=0) in vec4 aRoot;
layout(location=1) in vec4 aDetail;
#if defined(GRASS_LAB) && !defined(SOLVE_BLADE) && !defined(STAMP_BLADE)
layout(location=2) in float aBladeIndex;
#endif
#if defined(SOLVE_BLADE) || defined(STAMP_BLADE)
uniform vec3 uCam;
#endif
uniform vec2 uGrassHeight; uniform int uBladeRows;
#if defined(SOLVE_BLADE) || defined(STAMP_BLADE)
const int uGrassFields=7;
#else
uniform int uGrassFields;
${grassPulseGLSL}
#endif
centroid out vec3 vWP; centroid out vec4 vGA; centroid out float vGlow; centroid out float vWet; centroid out vec3 vN; centroid out float vPatch;
flat out vec4 vGrassColour; centroid out vec4 vAir; centroid out float vDry, vHusk;
void main(){
  vec4 aG = vec4((aRoot.xy - 0.5) * uExtent, uGrassHeight.x + aRoot.z * uGrassHeight.y, aDetail.w);
  int packed = int(aRoot.w*65535. + 0.5), cell = packed & 15;
  float edge = float((packed >> 4) & 7)/7.;
  vec4 aR = vec4(aDetail.xyz, float(packed >> 7)/511. * ${BLADE_HEIGHT_RANGE.toFixed(1)});
  float distanceToRoot = distance(vec3(aG.x,aG.z,aG.y),uCam);
  float widthScale = 1., coverage = 1.;
#if defined(SOLVE_BLADE) || defined(STAMP_BLADE)
  int sibling=gl_InstanceID%3;
  ivec2 site=bladeSite(aG.xy), page=site-uSiteBase;
  gl_Position=vec4(3,3,0,1); gl_PointSize=1.;
  if (!onPage(page)) return;
  if ((sibling==1 && aG.w<=${SISTER_ONE}) || (sibling==2 && aG.w<=${SISTER_TWO})) return;
#ifdef STAMP_BLADE
  int sampleIndex=gl_InstanceID/3;
  if(texelFetch(uBladeNow,ivec3(address(page,sibling),sampleIndex/2),0).a<0.5) return;
#endif
  int vid=0, rows=4;
#else
  int vid = gl_VertexID, rows = uBladeRows;
#ifdef GRASS_LAB
  int sibling=int(aBladeIndex);
#else
  int sibling = vid/16;
  vid %= 16;
  if (sibling != 0) rows=max(2,rows-1);
  float fraction = rootFraction(distanceToRoot);
  float rank = (float(gl_InstanceID)+0.5)*uPopulation.x;
  float feather = max(0.00001,min(0.16*fraction,0.40*(1.-fraction)));
  coverage = fraction >= 0.9999 ? 1. : smoothstep(0.,feather,fraction-rank);
  if(sibling>0) {
    float end = sibling==1 ? 18. : 14.;
    coverage *= 1.-smoothstep(end-6.,end,distanceToRoot);
    if(aG.w <= (sibling==1 ? ${SISTER_ONE} : ${SISTER_TWO})) coverage=0.;
  }
  if(coverage<0.001) { gl_Position=vec4(2.,2.,2.,1.); return; }
  widthScale = min(2.25,inversesqrt(max(0.01,fraction)));
#endif
#endif
  vec2 cq = aG.xy / ${CLUMP};
  ivec2 ci = ivec2(floor(cq)) + ivec2(cell % 3 - 1, cell / 3 - 1);
  uint th = clumpHash(ci);
  vec2 toTuft = vec2(ci) + clumpOffset(th) - cq;
  float tuftDist = length(toTuft), tuft = float((th * 747796405u) >> 8)/16777216.;
  bool sister = sibling != 0;
  vid = min(vid, 2*rows);
  float by = float(vid/2)/float(rows);
  float side = vid == 2*rows ? 0. : float(vid % 2) - 0.5;
  uint bh = clumpHash(ivec2(floor(aG.xy*613.)) + ivec2(sibling * 31, sibling * -17));
  float shape = float(bh & 0xffffu)/65536., deadRoll = float(bh >> 16)/65536.;
  float a = aR.x*6.2831853 + (float(sibling) * (1.53 + 1.18 * aG.w));
  vec2 ax = vec2(cos(a), sin(a)), fd = vec2(-ax.y, ax.x);
  vec2 uv=fieldUV(aG.xy);
  float glow=(uGrassFields&1)!=0 ? textureLod(uGlow,uv,0.).r : 0.;
  float moisture=(uGrassFields&2)!=0 ? textureLod(uGround,uv,0.).r : 0.;
  float wear=(uGrassFields&4)!=0 ? textureLod(uWear,uv,0.).r : 0.;
  float wet=min(1.,moisture+uSheet), trample=smoothstep(0.04,0.45,wear);
#ifdef GRASS_LAB
  trample = 0.;
#endif
  vec4 trace=contactAtRoot(aG.xy);
  float burn=smoothstep(.02,.96,trace.z)*(.78+.22*shape);
  float reed = step(1.6, aR.w);
  // Three blades: most are ordinary, many slender and tall, a few broad and short. The tuft sets the height
  // around them, highest in its middle; by the tread they splay and stand a little lower.
  float slender = step(shape, 0.43), broad = step(0.91, shape);
  float H = 0.52 * (0.62 + 0.76 * aR.y) * aR.w * (1. - 0.28 * trample) * mix(1., 1.14, slender) * mix(1., 0.78, broad)
          * mix(0.8, 1.2, tuft) * (1. - 0.28 * smoothstep(0.22, 0.68, tuftDist)) * (1. - 0.1 * edge);
  // Long, narrow seed heads rise in colonies among shorter folded blades.
  // The solver and the renderer use the same root hash and stem length.
  float seedHead=step(.72,tuft)*step(.77,shape)*(1.-reed)*(1.-edge*.67);
  H*=1.+seedHead*.47;
  // Sisters keep their arc length as detail retires. Only their screen
  // coverage fades, so a change in frame rate cannot push tips underground.
  if (sister) H *= sibling==2 ? 0.64+0.26*shape : 0.80+0.21*shape;
  // Corey's proportions (ceeboozwah/grass): a short blade is a broad one, and a blade holds its width most of the way
  // up, narrowing a little into its sheath at the foot.
  float W0 = (0.05 + 0.03*aR.z)*mix(1.12, 1., clamp(H / 0.2, 0., 1.))*mix(1.,0.48,reed)*widthScale
           * mix(1.,0.68,slender)*mix(1.,1.19,broad)
           * mix(0.76,1.,smoothstep(0.42,1.,aR.w));
  float wd = W0 * (0.43 + 0.57*smoothstep(0.,0.27,by)) * pow(1.-by,0.75);
  float husk=smoothstep(.64,.79,by);
  wd=mix(wd,W0*(.12+.72*husk)*smoothstep(.0,.14,1.-by),seedHead);
  wd *= coverage*(sister ? 0.80 : 1.);
  // Each blade answers the same moving front with its own spring angle and
  // phase. Short shoots inside a tuft shelter behind its taller outer blades.
  float soak = smoothstep(0.05, 0.75, wet) * (1. - trample);
  vec2 away = toTuft / max(tuftDist, 0.04) * -1.;
  float crowded = 1. - smoothstep(0.12, 0.52, tuftDist);
  float flexibility = (1.-.36*seedHead)*mix(0.63, 1.27, shape) * (sister ? 0.79 : 1.);
  float shelter = mix(0.68, 1., smoothstep(0.08, 0.66, H));
  float wake = 0.11 + 0.35 * shape + 0.15 * float(sister);
  float sweep=0., flutter=0.;
#ifdef GRASS_LAB
  if (!uStillGrass)
#endif
  {
    float load = windWave(aG.xy + WIND_DIR * wake) * uWind * (1. - 0.74 * trample);
    float force = load * flexibility * mix(0.62,1.,smoothstep(0.54,1.40,load));
    sweep = 1.27 * force * shelter / sqrt(0.84 + force * force);
    flutter = smoothstep(0.05,0.65,load)*tipFlutter(aG.xy, uWindFrame.x, (shape + tuft) * 1.6);
  }
  vec2 lateral = vec2(-WIND_DIR.y,WIND_DIR.x);
#ifdef BLADE_CONTACT
  vec3 brush = vec3(0.);
#else
  vec3 brush = brushBend(vec3(aG.x, aG.z + H * 0.5, aG.y));
#endif
  vec2 rest = mix(fd, away, (sister ? 0.30 : 0.55) * smoothstep(0.09, 0.45, tuftDist));
  vec2 steer = WIND_DIR * sweep + rest * (0.24 + 0.46 * aR.z + 0.68 * soak + 0.31 * trample + 0.17 * edge)
             + lateral * flutter * (0.07 + 0.18 * abs(sweep)) * (1. - 0.53 * crowded) + brush.xz * 1.12;
  if(dot(trace.xy,trace.xy)>.0001){
    float phase=dot(aG.xy,vec2(5.41,3.13))+tuft*2.+shape*1.73;
    float wave=sin(phase-uTime*17.)+.44*sin(phase*2.7-uTime*26.);
    vec2 crossFlow=vec2(-trace.y,trace.x);
    steer+=flexibility*(trace.xy*(1.13+.28*wave)+crossFlow*(.45*wave+.21*sin(phase+uTime*21.)));
  }
  // Treat the adjacent shoots as a compliant tuft. Inward bending presses
  // against its core and shares the windward lay, while the tips stay free.
  float inward = max(0., -dot(steer, away));
  steer += away * inward * crowded * 0.42;
  float magnitude = length(steer);
  vec2 lean = steer / max(magnitude, 0.0001);
  float curvature = 1.78 * magnitude * inversesqrt(0.48 + magnitude * magnitude);
  float angle = by * curvature;
  float bow = sin(angle), upright = cos(angle);
  // Integrate the circular arc along the blade so its centreline has the
  // same length in still air, in a gust, and while springing back.
  float arc = H * (1.-.75*burn) * (1. - 0.18 * soak) * (1. - 0.20 * trample) * (1. + 0.36 * min(0., brush.y));
  vec3 root=vec3(aG.x,aG.z+trace.w,aG.y);
#ifdef SOLVE_BLADE
  if (arc<0.01) return;
  solveBlade(root,vec3(ax.x,0.,ax.y)*0.5*W0*(sister ? 0.80 : 1.),lean,arc,curvature,site,sibling);
#elif defined(STAMP_BLADE)
  stamp(root,lean,arc,curvature,0.5*W0*(sister ? 0.80 : 1.),site,sibling,sampleIndex);
#else
  float horizontal = angle < 0.04 ? 0.5 * angle : (1. - upright) / angle;
  float vertical = angle < 0.04 ? 1. - angle * angle / 6. : bow / angle;
  vec3 tangent = vec3(lean.x * bow, upright, lean.y * bow);
  vec3 hinge = vec3(lean.y, 0., -lean.x);
  vec3 across = rotateFoliage(vec3(ax.x, 0., ax.y), hinge, vec2(upright, bow));
  vec3 centre = root + arc * by * vec3(lean.x * horizontal, vertical, lean.y * horizontal);
  vec3 p = centre + across * (side * wd);
  float contactLight = 0.;
#ifdef GRASS_LAB
  vContact=0.;
#endif
#ifdef BLADE_CONTACT
  // The contact solve already relays bends to touching stems on the next
  // tick. Their light follows the interpolated bend as those stems spring back.
  ivec2 site=bladeSite(aG.xy), slot=site-uSiteBase;
  if(uContactEnabled && by>0. && onPage(slot)) {
    float f=by*4.;
    int k=min(3,int(ceil(f))-1);
    ivec2 dest=address(slot,sibling);
    vec4 lo=knot(uBladeNow,dest,k-1), hi=knot(uBladeNow,dest,k);
    ivec2 old=site-uLastBase;
    if(onPage(old)) {
      ivec2 lastDest=address(old,sibling);
      lo.xyz=mix(knot(uBladeLast,lastDest,k-1).xyz,lo.xyz,uBladeMix);
      hi.xyz=mix(knot(uBladeLast,lastDest,k).xyz,hi.xyz,uBladeMix);
    }
    vec3 offset=mix(lo.xyz,hi.xyz,f-float(k));
    float flex2=dot(offset,offset);
    if(flex2>0.000001) {
      tangent=normalize(tangent+(hi.xyz-lo.xyz)*(4./max(arc,0.01)));
      across=normalize(across-tangent*dot(across,tangent)+vec3(0.000001,0.,0.));
      p=centre+offset+across*(side*wd);
      if (uNight>0.) contactLight=0.085*flex2/(0.0036+flex2);
    }
#ifdef GRASS_LAB
    if(uMarkContact) vContact=hi.w>0.9 ? 1. : hi.w>0.4 ? -1. : 0.;
#endif
  }
#endif
  contactLight = max(contactLight,grassPulseLight(uGrassFields>>3,aG.xy,tuft));
  vec3 face = cross(tangent, across);
  vN = normalize(-face + tangent * (0.48 + 0.41 * by) + across * (side * 0.88));
  vGA = vec4(by, aR.z, 2. * side, bow); vWP = p; vGlow = glow + contactLight; vWet = wet; vPatch = aR.y;
  // last season's blades still standing: a few everywhere, more in some tufts, many along the tread
  vDry = step(deadRoll, 0.05 + 0.3 * tuft * tuft * tuft + 0.24 * edge);
  // Pigment belongs to the whole blade. The folded normal and glints still resolve per pixel.
  vec4 stand = meadowStand(aG.xy);
  vec3 tip = stand.rgb * (0.86+0.20*tuft+0.08*aR.y);
  float young = smoothstep(0.83,0.98,tuft)*smoothstep(0.05,0.50,tip.r-tip.g);
  tip = mix(tip,mix(LEAF,NEW_GROWTH,0.63),young);
  tip = mix(tip, mix(NEW_GROWTH * vec3(0.98,0.78,0.67), tip*0.5+vec3(0.2,0.16,0.11),0.38), vDry);
  tip*=mix(vec3(.68,.85,.83),vec3(1.18,1.11,.88),tuft);
  tip=mix(tip,mix(vec3(.19,.073,.019),vec3(.016,.01,.008),burn),sqrt(burn));
  vGrassColour = vec4(tip,0.76*stand.a+0.24*tuft);
  vHusk=seedHead*husk;
  vAir = airAt(p);
  gl_Position = project(p);
#endif
}`;
const grassHeader = WORLD_VS + BRUSH_VS + clumpGLSL + grassDefines + (!TEST ? bladeStateGLSL : '');
const GRASS = program(grassHeader + meadowLodGLSL + valleyAir + floraPalette + bladeVertex,
(GRASS_LAB ? '#define GRASS_LAB\n' : '') + animalShade + `
#ifdef GRASS_LAB
in float vContact;
#endif
centroid in vec3 vWP; centroid in vec4 vGA; centroid in float vGlow; centroid in float vWet; centroid in vec3 vN; centroid in float vPatch;
centroid in float vDry, vHusk; flat in vec4 vGrassColour; centroid in vec4 vAir; out vec4 o;
void main(){
  // Grass is drawn only in the main opaque pass. Keeping this shader opaque
  // lets tiled GPUs reject overlapping blades before evaluating their light.
  float y = clamp(vGA.x, 0., 1.);
  vec3 tip = vGrassColour.rgb;
  float rose = smoothstep(0.04,0.40,tip.r-tip.g);
  // A little warm, papery tissue at the soil line grounds both pink and green clumps.
  vec3 sheath = vec3(0.113,0.084,0.045) + tip*mix(0.16,0.065,rose);
  tip += vec3(0.060,0.042,0.030)*rose*y*y;
  vec3 gc = mix(sheath, tip * (0.63 + 0.31*y), smoothstep(0.,0.76,y));
  float pn = vGrassColour.a;
  gc *= mix(0.8, 1.2, pn);
  gc = mix(gc, tip, smoothstep(0.55, 0.95, pn) * 0.2 * y);
  float rootShade = mix(0.40, 1., smoothstep(0.,0.68,y));
  gc *= (0.89 + 0.22*vGA.y) * rootShade * (1.-0.37*vWet);
  // The central fold stays visible up close and blends out across subpixel blades.
  float footprint = max(fwidth(vGA.z), 0.012);
  float rib = (1. - smoothstep(0.035, 0.12 + footprint, abs(vGA.z))) * (1. - smoothstep(0.17, 0.72, footprint));
  float margin = smoothstep(0.62, 1., abs(vGA.z))*(1.-smoothstep(0.30,0.90,footprint));
  gc *= 1. + (0.24*rib + 0.11*margin) * smoothstep(0.05, 0.36, y);
  gc=mix(gc,mix(vec3(.76,.49,.18),vec3(.95,.62,.54),rose),vHusk);
  vec3 sunlight=uSunCol*directLight(vWP)*animalVisibility(vWP);
  vec3 lit = floraLight(gc,vWP,normalize(vN),normalize(uCam-vWP),y,0.12*(1.-vDry),sunlight);
  float againstSun=max(0.,dot(normalize(vWP-uCam),uSunDir));
  float scatter=pow(againstSun,5.)*smoothstep(.20,.95,y);
  lit+=sunlight*vec3(1.12,.91,.56)*(.32*gc+.08*vHusk)*scatter;
  if (uNight > 0.) {
    // The root samples the field once for the bent shoot. Its sheath stays dark
    // while the soft blade and folded midrib briefly show their colony's pigment.
    float response = vGlow/(0.18+vGlow);
    float tissue = smoothstep(.38,.92,y) * (.045 + .26*rib + .13*y);
    vec3 sap = mix(vec3(0.13,0.67,0.42),vec3(0.75,0.27,0.48),rose);
    float glints=smoothstep(.56,.85,pn)*smoothstep(.47,.92,vPatch)*smoothstep(.72,.99,y);
    lit += sap*(tissue*response*(.7+.3*vPatch)+.42*glints)*uNight*(1.-vDry);
  }
  // a wet blade is a mirror: the sun glints along its fold and the sky shows in its face
  if (vWet > 0.03) {
    vec3 V = normalize(uCam - vWP), Nw = normalize(vN);
    if (dot(Nw, V) < 0.) Nw = -Nw;
    float fres = 0.04 + 0.96 * pow(1. - max(dot(Nw, V), 0.), 5.);
    float glint = pow(max(dot(Nw, normalize(uSunDir + V)), 0.), 80.);
    vec3 reflected = reflect(-V, Nw);
    float openSky = smoothstep(0.04,0.66,reflected.y);
    float film = smoothstep(0.03,0.60,vWet)*smoothstep(0.12,0.55,y)*(0.58+0.42*vPatch);
    lit += film * (sunlight * glint * 0.57
         + ambient(reflected) * openSky * (0.045 + 0.53*fres));
  }
  // Sky reflection on the exposed blade faces follows the crest across the stand.
  lit += tip * ambient(normalize(vN)) * (0.72 * max(vGA.w, 0.) * y * (1. - uNight));
  lit+=practiceLight(vWP.xz);
#ifdef GRASS_LAB
  lit = mix(lit, vec3(0.14, 0.92, 0.72), max(0.,vContact));
  lit = mix(lit, vec3(1., 0.55, 0.10), max(0.,-vContact));
#endif
  o = vec4(tonemap(lit*vAir.a + vAir.rgb), 0.);
}`);

const solveBlades = TEST ? null : program(grassHeader + '#define SOLVE_BLADE\n' + contactGLSL + solveGLSL + bladeVertex, knotsFragment);
const stampBlades = TEST ? null : program(grassHeader + '#define STAMP_BLADE\n' + contactGLSL + stampGLSL + bladeVertex, stampFragment);

// understory: one parametric strip shared by the meadow species. Rosettes (blush leaves with a living midrib), ferns (fronds cut into
// leaflets in the fragment shader), glow tubes (capsules whose tips are lamps), coilferns (stalks that roll their tips
// into spirals) and lantern bells (arching stems that nod a glowing bulb). Each blade follows a centreline in its own
// plane; veins brighten at night and when you stir the ground beside them.
const PLANT = GRASS_LAB ? null : program(WORLD_VS + canopyWindShader + BRUSH_VS + `
uniform float uNight;
in vec4 aP; in vec4 aF; in vec4 aS2;
centroid out vec3 vWP; centroid out float vU; centroid out float vSide; centroid out vec3 vN; centroid out float vType; centroid out float vStir; centroid out float vSeed; centroid out float vHue;
// the centreline at u in [0, 1]: x out along the ground, y up
vec2 path(float type, float u, float L, vec4 S){
  if (type < 2.5) return vec2(L * S.x * sin(u * 1.5708), L * (S.y * u + S.z * sin(u * 3.1416) - S.w * u * u));
  if (type < 3.5) {
    float c = 0.62;
    if (u < c) return vec2(L * S.x * u, L * S.y * u);
    float k = (u - c) / (1. - c), a = k * 5.2, rad = L * 0.15 * (1. - 0.72 * k);
    return vec2(L * S.x * c + L * 0.15, L * S.y * c) + rad * vec2(-cos(a), sin(a));
  }
  if (type < 4.5) return vec2(L * S.x * (1. - cos(u * 1.7)) * 1.25, L * S.y * sin(u * 2.5));
  // Radial lobes meet at a narrow throat, then flare into the scalloped rim of a waxy cup.
  float flare = smoothstep(0.31, 0.94, u);
  return L * vec2(S.x * (0.025 + 0.98 * flare), S.y * (u * 1.31 - 0.36 * flare) + S.z * sin(u * 3.1416));
}
void main(){
  int vid = gl_VertexID;
  float u = vid >= 24 ? 1. : float(vid / 2) / 12.;
  float side = vid >= 24 ? 0. : ((vid % 2 == 0) ? -1. : 1.);
  float sc = aP.w, phi = aF.x, L = aF.y * sc, W = aF.z * sc * uLodW, type = aF.w;
  float seed = fract(phi * 7.31 + aP.x * 0.13);
  vec3 up = vec3(0., 1., 0.), dir = vec3(cos(phi), 0., sin(phi)), sd = vec3(-sin(phi), 0., cos(phi));
  if (type > 5.5) {
    // Run one half-strip up to the pointed tip and the other back down.
    // The same 25 vertices now resolve the cupped midrib at every section.
    int row = (vid <= 12 ? vid : 24-vid) / 2;
    u = row == 0 ? 0. : 0.24+0.76*float(row-1)/5.;
    side = vid < 12 ? float(vid % 2)-1. : vid == 12 ? 0. : 1.-float(vid % 2);
    float blade = clamp((u-0.24)/0.76,0.,1.);
    float belly = pow(max(0.,sin(3.14159*pow(blade,0.77))),0.79);
    float width = W*(0.043*(1.-blade)+belly*(1.-0.22*blade));
    float fold = (0.36+0.24*seed)*belly;
    vec3 along = normalize(dir + sd*(seed-0.5)*blade*0.8);
    vec3 across = normalize(sd + up*(seed-0.48)*0.9*blade);
    vec3 tangent = along*(0.11 + (u >= 0.24 ? aS2.x/0.76 : 0.))
      + up*(aS2.y + 3.14159*aS2.z*cos(u*3.14159) - 1.12*blade/0.76);
    vec3 upper = normalize(cross(across,tangent));
    vec3 p = along*L*(0.11*u+aS2.x*blade) + up*L*(aS2.y*u+aS2.z*sin(u*3.14159)-0.56*blade*blade)
      + width*(across*side + upper*fold*abs(side));
    float gust = windWave(aP.xz+along.xz*blade*L)*uWind;
    vec2 rush=ruffle(localWind(aP.xz).xy,aP.xz,seed);
    vec2 windOffset=WIND_DIR*gust*.30+.58*rush;
    p.xz+=windOffset*L*u*u;
    p.y-=.19*dot(rush,rush)*L*u*u;
    upper.y-=dot(upper.xz,windOffset)*u;
    p += brushBend(aP.xyz+up*L*0.48)*L*0.57*u*u;
    vN = normalize(upper - across*side*fold);
    vWP=p+aP.xyz; vU=u; vSide=side; vType=type; vSeed=seed; vHue=aS2.w;
    vStir = uNight > 0. ? textureLod(uGlow,fieldUV(aP.xz),0.).r : 0.;
    gl_Position = project(vWP); return;
  }
  vec2 c = path(type, u, L, aS2), t2 = normalize(path(type, min(u + 0.01, 1.), L, aS2) - path(type, max(u - 0.01, 0.), L, aS2));
  vec3 p = dir * c.x + up * c.y;
  float flex = type > 1.5 && type < 2.5 ? 0.3 : 1.;
  vec3 bend = brushBend(aP.xyz + L * (up * 0.40 + dir * (type < 1.5 ? 0.48 : 0.))) * flex;
  p += bend * (0.62 * L * u * u);
  float flutter = type > 4.5 ? 0.12 : 1.;
  float load = windWave(aP.xz + dir.xz*c.x*flutter)*uWind;
  vec3 windBend = vec3(WIND_DIR.x,-0.16*abs(load),WIND_DIR.y) * (0.34*load)
                + sd * (0.046*load*flutter*tipFlutter(aP.xz,uWindFrame.x,seed));
  vec2 rush=ruffle(localWind(aP.xz).xy,aP.xz,seed);
  windBend+=vec3(rush.x,-.36*length(rush),rush.y)*.52;
  p += windBend * (u*u*L*flex);
  float w;
  if (type < 0.5) w = W * sin(min(1., u * 2.4) * 1.5708) * (1. - 0.6 * u * u);
  else if (type < 1.5) w = W * (1. - 0.72 * u) * sin(min(1., u * 4.) * 1.5708);
  else if (type < 2.5) w = W * (u < 0.85 ? 1. : sqrt(max(0., 1. - pow((u - 0.85) / 0.15, 2.))));
  else if (type < 3.5) w = W * (1. - 0.55 * u);
  else if (type < 4.5) w = W * (0.28 + 1.2 * sin(clamp((u - 0.72) / 0.28, 0., 1.) * 3.1416));
  else {
    w = W * (0.05 + smoothstep(0.30, 0.77, u)) * (1. - 0.84 * smoothstep(0.79, 1., u));
    // Each lobe curls back at the lip; the joined bases form the fluted throat.
    p += dir * L * (0.055 * sin(3.1416 * u) + 0.07 * smoothstep(0.83, 1., u));
    p.y -= L * (0.10 + 0.025 * sin(phi * 3.)) * smoothstep(0.8, 1., u);
  }
  float tw = (seed - 0.5) * 1.6 * u * step(type, 1.5);
  vec3 wdir = normalize(sd * cos(tw) + up * sin(tw));
  p += wdir * side * w * 0.5;
  vec3 tang = normalize(dir * t2.x + up * t2.y + (1.24*bend + 2.*flex*windBend) * u);
  vN = normalize(normalize(cross(wdir, tang)) + wdir * side * (type > 1.5 ? 1.6 : 0.7));
  vStir = uNight > 0. ? textureLod(uGlow,fieldUV(aP.xz),0.).r : 0.;
  vWP = p + aP.xyz; vU = u; vSide = side; vType = type; vSeed = seed; vHue = type > 4.5 ? aS2.w : fract(aP.x * 0.21 + aP.z * 0.17);
  gl_Position = project(vWP);
}`,
`uniform float uClip; centroid in vec3 vWP; centroid in float vU; centroid in float vSide; centroid in vec3 vN; centroid in float vType; centroid in float vStir; centroid in float vSeed; centroid in float vHue; out vec4 o;
void main(){
  if (vWP.y < uClip) discard;
  float u = clamp(vU, 0., 1.), s = clamp(vSide, -1., 1.);
  if (vType > 0.5 && vType < 1.5 && abs(s) > 0.16 + 0.84 * smoothstep(0.1, 0.65, abs(sin(u * 3.1416 * 15.)))) discard;
  // each species is a pigment and a vein; the ramp and the light are everyone's
  vec3 tip = understoryPigment(vType, vHue);
  vec3 gc = floraRamp(tip, pow(u, 1.1));
  float veins = leafVeins(u, s, vSeed);
  float tissue = veins * 0.52;
  if (vType > 1.5 && vType < 2.5) tissue = 0.65 * smoothstep(0.70, 0.97, u);
  if (vType > 2.5 && vType < 3.5) tissue = smoothstep(0.44, 0.78, u) * (1. - smoothstep(0.20, 0.67, abs(s)));
  if (vType > 3.5 && vType < 4.5) {
    float lobe = smoothstep(0.70, 0.88, u);
    float ribs = 0.5 + 0.5 * cos(9. * s + 1.7 * sin(u * 12. + vSeed));
    tissue = lobe * (0.17 + 0.34 * (1. - s * s) + 0.21 * ribs + 0.21 * veins);
    gc *= 1. - lobe * (0.15 + 0.23 * (1. - ribs));
  }
  if (vType > 5.5) {
    float feather=abs(sin(3.14159*(u*10.-0.52*abs(s)+vSeed)));
    if(abs(s)>0.20+0.80*smoothstep(0.16,0.71,feather)) discard;
    float blade = clamp((u-0.24)/0.76,0.,1.);
    float midrib = 1.-smoothstep(0.025,0.08+fwidth(s),abs(s));
    float arch = blade*6.5 - abs(s)*(0.52+0.29*blade) + 0.13*s*s;
    float fillet = abs(fract(arch+0.5)-0.5);
    float laterals = (1.-smoothstep(0.014,0.045+fwidth(arch),fillet))*(1.-abs(s));
    float ribs = max(midrib,laterals*0.83)*smoothstep(0.03,0.15,blade);
    gc = tip*(0.27+0.35*blade+0.14*s+0.22*ribs);
    gc = mix(gc,vec3(0.23,0.34,0.16),0.39*midrib);
    tissue = ribs * 0.69;
  } else if (vType > 4.5) {
    float rim = smoothstep(0.83, 0.97, u);
    float striae = 0.5 + 0.5 * cos(s * 16. + u * 7. + vSeed);
    float throat = smoothstep(0.24, 0.43, u) * (1. - smoothstep(0.54, 0.73, u));
    tissue = (0.11 + 0.68 * veins) * throat + veins * 0.50 + rim * 0.72;
    gc = tip * (0.24 + 0.38 * u + 0.13 * veins + 0.18 * rim);
    gc *= (0.70 + 0.30 * striae) * (0.75 + 0.25 * abs(s));
  } else if (vType < 0.5) {
    gc = mix(LEAF * 0.24, tip * (0.66 + 0.30 * u), smoothstep(0.02,0.46,u)) * (0.92 + veins * 0.18);
  } else gc *= 0.86 + veins * 0.25;
  vec3 lit = floraLight(gc, vWP, normalize(vN), normalize(uCam - vWP), u, 0.04, uSunCol*directLight(vWP));
  if (uNight > 0.10) {
    float night = smoothstep(0.10, 0.94, uNight);
    float breath = 0.92 + 0.08 * sin(uTime * 0.74 + vHue * 11. - 3.2 * u);
    float stir = vStir / (0.09 + vStir);
    vec3 sap = mix(tip,vec3(0.17,0.71,0.43),0.30);
    lit += night * tissue * (tip * breath * 0.86 + sap * (.14 + 1.04 * stir));
  }
  o = vec4(tonemap(fogged(lit, vWP)), 0.);
}`);

const cascade = createWaterfall(gl,program,WORLD_VS,vao);
const waterVertex = WORLD_VS + bendField + `
layout(location=0) in vec2 aXZ;
layout(location=1) in vec4 aWater;
layout(location=2) in vec2 aBedSlope; out vec3 vWP; out float vDepth, vWave, vGust; out vec2 vCurrent; out vec2 vBedSlope;
void main(){
  vGust=max(0.,windWave(aXZ)*uWind); vBedSlope=aBedSlope;
  vWave = waterWave(aXZ, uTime).x + waterCrests(aXZ, aWater.y, aBedSlope, uTime, vGust).x + surfaceAt(aXZ).x + bentSurface(aXZ).x;
  vWP = vec3(aXZ.x, aWater.x + vWave, aXZ.y); vDepth = aWater.y; vCurrent = aWater.zw; gl_Position = project(vWP);
}`;
const waterFragment = impactGLSL + bendField + plungeGLSL + `uniform sampler2D uRefl, uUnder; uniform vec2 uRes, uRightXZ; uniform float uMirrorLevel;
uniform mat4 uPreviousMirror;
uniform vec4 uMirrorBounds;
uniform float uMirrorScale;
uniform bool uReuseMirror;
in vec3 vWP; in float vDepth, vWave, vGust; in vec2 vCurrent; in vec2 vBedSlope; out vec4 o;
#ifdef LIFTED_WATER
in vec3 vSkin;
uniform vec2 uPhase; uniform float uFracture;
uniform float uGenerated;
in vec4 vLake;
in float vOpacity;
#endif
// A cell schedules impacts. A new event can land anywhere in it, and its wave
// crosses the boundary. The largest wave travels less than half a cell, so only
// the current cell and the three neighbours in the nearest quadrant can reach p.
vec2 rainSlope(vec2 p, float pixelMetres, vec2 chop){
  const float spacing = 0.44;
  vec2 q = p / spacing, cell = floor(q), f = fract(q);
  vec2 neighbour = step(vec2(0.5), f) * 2. - 1.;
  vec2 slope = vec2(0.);
  for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
    vec2 offset = vec2(i, j) * neighbour, id = cell + offset;
    vec2 clock = hash22(id + 17.13);
    float rate = mix(1.08, 1.91, clock.x);
    float tick = uTime * rate + clock.y;
    vec2 event = id + floor(tick) * vec2(19.73, -27.41);
    vec2 roll = hash22(event + 71.7);
    if (roll.x > uStorm * 0.93) continue;
    float age = (fract(tick) - 0.17 * roll.y) / rate;
    float life = 0.31 + 0.13 * roll.y;
    if (age <= 0. || age >= life) continue;
    vec2 delta = (f - offset - hash22(event + 0.351)) * spacing;
    // Young rings expand evenly. Older ones drift downwind and shear
    // across the local wave face, losing coherence as the surface roughens.
    delta -= age * (WIND_DIR * (.034*uStorm) + .094*chop);
    float radius = length(delta);
    float crest = age * (0.26 + 0.12 * roll.y);
    float width = 0.006 + 0.018 * age;
    float fromCrest = radius - crest;
    if (fromCrest > 3. * width || fromCrest < -6. * width) continue;
    // A short capillary wave packet. Broaden and attenuate it as a pixel
    // covers more of the crest. Overlapping rings add their signed slopes.
    float filtered = sqrt(width * width + 0.17 * pixelMetres * pixelMetres);
    float d = fromCrest / filtered;
    float pulse = d * exp(-0.65 * d*d);
    float tail = d + 2.75;
    pulse += 0.36 * tail * exp(-0.75 * tail*tail);
    float fade = smoothstep(0., 0.035, age) * (1. - smoothstep(0.25, 1., age/life));
    float shelter=clamp(.68-1.9*dot(chop,delta/max(.002,radius)),.20,1.);
    float strength = (0.16 + 0.14 * roll.y) * mix(1.,shelter,smoothstep(.03,.19,age)) * fade * width * width / (filtered * filtered);
    float envelope = smoothstep(-6., -4., fromCrest/width) * (1. - smoothstep(2.,3.,fromCrest/width));
    slope += delta / max(radius, 0.002) * (pulse * envelope * strength);
  }
  return slope;
}
vec2 waveGrad(vec2 p, float pixelMetres, float clearLake){
  vec2 g = waterWave(p, uTime).yz;
  // Advect independent bands in wind space. Each band samples a different
  // orientation and stretches across the wind. No crossing periodic trains.
  vec2 side=vec2(-WIND_DIR.y,WIND_DIR.x);
  vec2 uv=vec2(dot(p,WIND_DIR),dot(p,side));
  vec2 drift=uv-vec2(.47,.09)*uTime;
  vec2 shear=vec2(vnoise(drift*.46),vnoise(drift.yx*.73+37.))-.5;
  uv+=shear*.52;
  mat2 turn=mat2(.857,.515,-.515,.857);
  vec2 broad=noiseSlope(uv*vec2(1.32,.63)-vec2(.86,.07)*uTime).yz;
  vec2 chop=turn*noiseSlope((uv*turn)*vec2(3.73,1.69)-vec2(1.62,-.27)*uTime).yz;
  vec2 fine=noiseSlope((uv+.082*chop)*vec2(8.8,4.3)-vec2(2.53,.38)*uTime).yz;
  float breeze=.85+.46*shear.x+.34*smoothstep(.17,1.3,vGust);
  vec2 slope=.092*broad*vec2(1.,.54)*(1.-smoothstep(.17,.72,pixelMetres))
    +.079*chop*vec2(1.,.74)*(1.-smoothstep(.064,.26,pixelMetres))
    +.059*fine*vec2(1.,.53)*(1.-smoothstep(.021,.102,pixelMetres));
  return g+mat2(WIND_DIR,side)*slope*breeze*(.56+.44*clearLake+.74*uStorm);
}
void main(){
  vec2 p = vWP.xz;
  float level = vWP.y - vWave;
#ifdef LIFTED_WATER
  float depth = vDepth;
#else
  float depth = vDepth + vWave;
  if (depth <= -0.02) discard; // Dry beach has zero water coverage.
  if (p.y > ${falls.lip-0.5} && p.y < ${falls.lip+0.95}
      && level > ${(riverLevel(falls.lip+falls.reach)+0.03).toFixed(3)} && level < ${(riverLevel(falls.lip)-0.035).toFixed(3)}) discard;
#endif
  float stream = length(vCurrent);
  float pixelMetres = max(length(dFdx(p)), length(dFdy(p)));
  float clearLake = (1.-uNight)*(1.-uStorm)*(1.-stream);
  vec2 chop = waveGrad(p, pixelMetres, clearLake);
  vec2 rain = vec2(0.);
  if (uStorm > 0.005 && pixelMetres < 0.065)
    rain = rainSlope(p, pixelMetres, chop) * (1. - smoothstep(0.025, 0.065, pixelMetres));
  vec4 disturbance = surfaceAt(p);
#ifdef LIFTED_WATER
  vec4 front=vec4(0.);
#else
  vec4 front=waterCrests(p,vDepth,vBedSlope,uTime,vGust);
  // The pressure simulation moves the mass. Short, wind-aligned capillary
  // ripples break its reflection below the resolution of the wet grid.
  vec2 trace=contactAtRoot(p).xy;
  float speed=length(trace);
  if(speed>.01 && pixelMetres<.21){
    vec2 axis=trace/speed;
    vec2 grain=p*6.3+chop*.48;
    vec2 ripple=noiseSlope(grain-vec2(2.7,1.83)*uTime).yz
               +.45*noiseSlope(grain*1.65+vec2(-1.7,2.36)*uTime).yz;
    float load=smoothstep(.01,.87,speed)*(1.-smoothstep(.024,.21,pixelMetres));
    chop+=load*(.11*ripple+.16*axis*dot(axis,ripple));
    float slip=dot(trace,disturbance.yz)+.048*dot(axis,ripple);
    front.w+=load*.57*smoothstep(.027,.15,slip);
  }
#endif
  vec2 g = chop + rain + disturbance.yz + front.yz + bentSurface(p).yz;
  vec2 downstream = stream>0.0001 ? vCurrent/stream : vec2(0.,1.);
  float currentCap=0.;
  if (stream>0.) {
    // Both the southern channels and the west outlet advance along z-x.
    float flow=(p.y-p.x)*3.0-uTime*2.2+vnoise(p*1.3-downstream*uTime*0.78)*3.8;
    g+=stream*(downstream*0.028*cos(flow)+vec2(downstream.y,-downstream.x)*0.012*sin(flow*0.71));
    currentCap=0.065*stream*smoothstep(0.84,1.,sin(flow));
  }
  vec2 fineWake=vec2(0.);
  float aeration=0.;
#ifdef SWIM_WAKE
  vec2 eddy=vec2(vnoise(p*2.3-uTime*.48),vnoise(p.yx*3.4+uTime*.37))-.5;
  vec3 wake=swimmerWake(p+.061*eddy+chop*.09,
    downstream*stream*(.24+.64*smoothstep(.02,.57,depth))+WIND_DIR*.085*clamp(vGust,0.,1.7),level,pixelMetres);
  fineWake=wake.xy*smoothstep(.012,.075,depth);
  aeration=wake.z*smoothstep(.015,.11,depth);
#endif
  // A thin film on sand cannot support the same waves as open water.
  g*=mix(.23,1.,smoothstep(.0,.36,depth));
  g+=fineWake;
  vec3 N = normalize(vec3(-g.x, 1., -g.y));
  vec3 V = normalize(uCam - vWP);
#ifdef LIFTED_WATER
  vec3 crystal=normalize(cross(dFdx(vWP),dFdy(vWP)));
  if(dot(crystal,vSkin)<0.)crystal=-crystal;
  // Carry fine ripples up the sides of the lifted sheet too. Preserve
  // the lake's reflection/refraction and leave frozen faces untouched.
  vec2 film=noiseSlope(vWP.xz*4.7+vec2(2.9,-3.6)*vWP.y+chop*.54-vec2(2.2,1.4)*uTime).yz;
  vec3 corrugation=vec3(g.x,g.y*.35,g.y)+.093*(1.-uPhase.y)*vec3(film.x,film.x-film.y,film.y);
  N=normalize(mix(vSkin-corrugation,crystal,uPhase.y*.48));
  if(dot(N,V)<0.)discard;
  depth*=max(.12,dot(N,V));
#endif
  float NdV = clamp(dot(N, V), 0., 1.);
  float F = 0.022 + 0.978 * pow(1. - NdV, 5.);
  vec2 forward = vec2(uRightXZ.y, -uRightXZ.x);
  vec2 distortion = vec2(dot(N.xz, uRightXZ) * uRes.y / uRes.x, dot(N.xz, forward));
  // the waves bend the mirrored picture less toward the frame's edges, so nothing is ever read from outside it
  vec2 suv = gl_FragCoord.xy / uRes;
  float frame = smoothstep(0., 0.06, min(min(suv.x, suv.y), min(1. - suv.x, 1. - suv.y)));
  vec2 warped = suv + distortion * mix(0.095, 0.22, NdV) * frame;
  float planar = 1. - smoothstep(0.08, 0.85, abs(level - uMirrorLevel));
  // Only the view changes on a cache hit. The lake must not fade to sky
  // at the viewport edge every other frame. Keep both lookups inside the
  // texel centres actually drawn, including the border reserved for turns.
  if (uReuseMirror) {
    vec4 q = uPreviousMirror * vec4(vWP,1.);
    warped += q.xy / max(q.w,.001) * .5 + .5 - suv;
    if (q.w <= 0.) planar = 0.;
  }
  vec2 mirrorUV = .5 + (warped - .5) * uMirrorScale;
  vec3 refl = texture(uRefl, clamp(mirrorUV, uMirrorBounds.xy, uMirrorBounds.zw)).rgb;
  if (planar < 1.) {
    vec3 ray = reflect(-V, N), sky = skyBase(ray);
    if (ray.y > 0.) sky = cloudLight(sky, sky, ray, cloudColumn(vWP, ray));
    refl = mix(tonemap(sky), refl, planar);
  }

  // The ray bends toward the normal as it enters the lake (air/water index ratio 0.75).
  // Its vertical component gives the distance to the bed even when the eye skims the bank.
  float cosWater = sqrt(0.4375 + 0.5625 * NdV * NdV);
  float rayDown = 0.75 * V.y + (cosWater - 0.75 * NdV) * N.y;
#ifdef LIFTED_WATER
  // The lifted sheet has a second interface. Include the exit reflection
  // and the longer optical path through folded crests.
  float path = depth*(1.68+.52*abs(vSkin.y));
  F=2.*F/(1.+F);
#else
  float path = max(0., depth) / max(0.25, rayDown);
#endif
  float through = exp(-path * (mix(0.46, 0.55, stream) + 0.105*clearLake));
  float absorb = 1. - through;
  // Red light dies out fastest. T*(1-loss*(1-T)) blends one and two absorption
  // lengths per channel using one exponential. Scattering takes the complementary share.
  vec3 loss = vec3(0.78, 0., 0.16) + clearLake*vec3(.16,.14,.18);
  float scatter = (1. - F) * absorb;
  // The shoal returns more blue-green light from suspended minerals. The
  // shallower it gets, the more of the actual sand and stones show through.
  vec3 shoal = vec3(0.051, 0.281, 0.210) + clearLake*vec3(-0.026,-0.089,-0.051);
  vec3 basin = vec3(0.010, 0.068, 0.093) + clearLake*vec3(-0.004,-0.016,-0.023);
  vec3 body = mix(shoal, basin, absorb) * (1. + loss * through);
  float sun = directLight(vWP);
  body *= ambient(N) * 2.8 + uSunCol * sun * (0.12 + 0.14 * max(uSunDir.y, 0.));
  if (uNight > 0. && disturbance.a > 0.) {
    // Light within the stirred water shifts underneath the surface as the eye
    // moves. Sample halfway through the upper 32 cm, or the shallows above the bed.
    vec2 rayXZ = -0.75*V.xz - (cosWater - 0.75*NdV)*N.xz;
    float column = min(depth,0.32);
    float charge = surfaceAt(p + rayXZ*(0.5*column / max(0.25,rayDown))).a;
    float scatterLight = planktonLight(charge) * (disturbance.a/(0.025+disturbance.a));
    body += vec3(0.067,0.39,0.29)*scatterLight*uNight*uNight;
  }
  // The reflection is already lit. Keep its moving facets distinct from
  // the attenuated light returning from the lake bed.
  refl*=mix(vec3(1.),vec3(.42,.55,.62),clearLake);
  // Storm troughs pick up the dark water column between bright sky facets.
  refl*=mix(vec3(1.),vec3(.38,.52,.64),uStorm*(1.-uNight));
  body*=mix(vec3(1.),vec3(.11,.19,.26),uStorm*(1.-uNight));
  float alpha = F + scatter;
  vec3 col = (F * refl + scatter * tonemap(fogged(body, vWP))) / max(alpha, 0.022);
  vec3 Hh = normalize(uSunDir + V);
  // Unresolved ripples spread the same reflected sunlight across a wider lobe.
  float roughWater = clamp(vGust*0.38 + uStorm*0.46 + pixelMetres*2.4, 0., 1.);
  // Integrate the solar disc over the unresolved normal distribution.
  // A narrow core sits inside the broader glint from wind-ruffled facets.
  float nh=clamp(dot(N,Hh),0.,1.);
  float width=mix(.00024,.0075,roughWater*roughWater);
  float lobe=1.-nh*nh;
  float core=width/(PI*(width+lobe)*(width+lobe));
  float veil=.026/(PI*(.026+lobe)*(.026+lobe));
  float fresnel=.022+.978*pow(1.-max(0.,dot(V,Hh)),5.);
  float sparkle=(.42*core+.055*veil)*fresnel/(4.*max(.15,NdV));
  // Keep the reflected disc from bleaching an unbroken stripe to the far bank.
  float masking=smoothstep(.0,.17,NdV)*smoothstep(.0,.22,uSunDir.y);
  vec3 glitter=tonemap(uSunCol*sun*masking*sparkle)*(1.-.9*uNight)*(1.-.9*uStorm);

  // A tilted crest reflects a brighter or darker part of the overcast sky.
  if (uStorm > 0.005) {
    vec2 skyDirection = uSunDir.xz - 0.45*V.xz;
    float tilt = dot(rain, skyDirection);
    col += tilt * (0.70 + 0.45*NdV) * (0.39*refl + 0.71*ambient(vec3(0.,1.,0.)));
  }
  float steepness=length(disturbance.yz);
  // The two faces of a short ripple catch different parts of the sky. This
  // still reads at a steep chase-camera angle looking into dark water.
  vec2 skySlope=normalize(uSunDir.xz-0.56*V.xz+vec2(0.001,0.));
  // Reflections already respond to the combined normal. Add contrast
  // only where the incoming wave reinforces the displaced surface.
  // A uniform boost on the pressure field painted a halo around swimmers.
  float alignment=dot(chop,disturbance.yz)/max(.012,steepness);
  float reinforcement=smoothstep(-.035,.16,alignment);
  float contrast=mix(.42,.12,uStorm)+.34*reinforcement;
  float tilt=dot(contrast*disturbance.yz+fineWake,skySlope);
  float skylight=1.-0.91*uNight, face=max(0.,tilt);
  col*=1.-0.29*skylight*smoothstep(0.,0.20,-tilt);
  col+=(0.19*refl+0.23*col+vec3(0.037,0.054,0.057))*(face/(face+0.21))*skylight;
  float splashCap=smoothstep(0.015,0.073,disturbance.x)*smoothstep(0.067,0.30,steepness);
  float cap=min(1.,front.w+.93*splashCap);
  if(uStorm>.001){
    float crest=windSwell(p,uTime).w;
    // Cross chop frays a crest along its length. Only the advancing
    // shoulder folds over, leaving gaps on the sheltered face.
    float edge=dot(chop,WIND_DIR);
    float breaking=smoothstep(.66,.98,crest+.09*edge)*smoothstep(.14,.68,depth)
      *mix(.32,1.,smoothstep(-.12,.055,edge));
    cap=min(1.,cap+breaking*uStorm*smoothstep(.16,.72,vGust+.84*vnoise(.82*p-.39*uTime)));
  }
  // A high wave rolls over only when the face also steepens. This
  // keeps low ripples and the smooth centre of an impact free of foam.
  float spill=smoothstep(.04,.125,vWave)*smoothstep(.13,.33,length(g))*(.62+.38*smoothstep(-.08,.06,dot(g,WIND_DIR)));
  cap=max(cap,spill*smoothstep(.04,.30,depth));
  float swash=(1.-smoothstep(0.024,0.16,abs(depth-0.041)))*(0.045+0.61*front.w);
  float whitewater=plungeFoam(p,uTime)*smoothstep(0.,0.23,depth);
  // Residual bubbles follow the same advected contact field as the plankton.
  // They break up along wave faces and lose their white tips as the water settles.
  float churn=(1.-uNight)*smoothstep(0.028,0.38,disturbance.a)*(0.24+0.76*smoothstep(0.010,0.107,steepness));
  // Deep, undisturbed water has no foam. Only evaluate the noise bands
  // whose amplitude can contribute to this fragment.
  float breaker=0., foam=0., wash=0.;
  if (cap>0. || currentCap>0. || churn>0.001) {
    wash=vnoise(p*vec2(3.9,2.6)-downstream*uTime*(0.21+0.53*stream));
    if (cap>0.) breaker=cap*smoothstep(0.19,0.80,wash+0.23*(vnoise(15.*p-0.45*uTime)-0.5));
    if (churn>0.001) {
      float flecks=smoothstep(0.51,0.77,vnoise(p*21.+wash*1.6-downstream*uTime*(0.22+stream)));
      foam=churn*(0.13+0.61*flecks+0.16*smoothstep(.09,.24,steepness));
    }
  }
  // Air pockets catch skylight even when no facet reflects the sun.
  // Break the two wake arms into lacy streaks, fading out at subpixel scale.
  if(aeration>.008){
    vec2 field=p-downstream*stream*uTime*.36;
    float cells=vnoise(field*12.+disturbance.yz*1.8+.32*uTime);
    float fleck=mix(vnoise(field*53.+cells*2.3),.5,smoothstep(.01,.06,pixelMetres));
    float lace=smoothstep(.42,.78,cells*.57+fleck*.43+.075*aeration);
    foam+=min(1.,aeration)*(.035+1.08*lace)*(.8+.4*cells);
  }
  float bankFoam=swash+currentCap*smoothstep(0.44,0.74,wash);
  if (bankFoam>0.) foam+=bankFoam*shoreFroth(p);
#ifdef LIFTED_WATER
  // Tiny air pockets move up the torn edges of the sheet. Let the lake's
  // whitewater lighting pick them up, even against a shaded bank.
  vec2 drift=p+vec2(.57,-.82)*(vWP.y-.93*uTime);
  float beads=vnoise(drift*23.+chop*2.);
  // Broken edges and small droplets pick up the same sky as whitecaps.
  float edgeAir=(1.-smoothstep(.18,.78,NdV))*(1.-uPhase.y);
  float curl=vnoise(drift*5.+chop+.18*beads);
  foam+=edgeAir*(.09+.57*smoothstep(.31,.79,curl)*beads);
  foam+=smoothstep(.52,.88,beads)*(.075+.82*pow(1.-NdV,1.4))*(1.-uPhase.y);
#endif
  foam=min(1.,foam+breaker+whitewater);
  col = mix(col, tonemap(vec3(0.75, 0.82, 0.82) * (ambient(N) * 2.4 + uSunCol * sun * 0.16)), min(1.,foam*0.63+whitewater*0.38+breaker*0.31));
  alpha = min(1., alpha + foam * (0.2+.34*min(1.,aeration)));
  // the bed and whatever stands in the water, seen through the surface: bent by the same waves, more as it deepens,
  // and tinted by the water it passes through. At the very edge the true bed shows, unbent.
  vec2 bend = suv - distortion * clamp(depth * 0.25, 0., 0.09) * frame;
  vec3 transmission = (1. - loss * absorb)*exp(-clearLake*path*vec3(1.88,.365,.66));
  if (uHDR < 0.5) transmission = pow(transmission,vec3(1./2.2));
  vec3 under = texture(uUnder, clamp(bend, 0.002, 0.998)).rgb;
#ifdef LIFTED_WATER
  // This pass reads the already resolved lake, including its absorption.
  // Blend in the intake only while it is visible and avoid tinting it twice.
  vec2 inlet=.5+.5*vLake.xy/max(.001,vLake.w)+.012*chop;
  vec2 margin=min(inlet,1.-inlet);
  float seen=smoothstep(.01,.09,min(margin.x,margin.y))*step(.01,vLake.w);
  vec3 lake=texture(uUnder,clamp(inlet,.002,.998)).rgb;
  under=mix(under*mix(vec3(1.),transmission,.32),lake,(1.-uGenerated)*seen*.64*smoothstep(.01,.21,depth));
#else
  under*=transmission;
#endif
  // Specular radiance reflects at the interface, independent of how
  // much light makes it back through the water column.
  vec3 surface = mix(under,col,alpha)+glitter*(1.-foam*.84)*smoothstep(0.,.09,depth);
  if(uEmbers.w>0.){
    // The upper face of each wave catches a different slice of the flame.
    vec2 toHeat=uEmbers.xy-p;
    float r=abs(length(toHeat)-uEmbers.z);
    float facet=clamp(.42+dot(N.xz,toHeat)*1.6+.22*chop.x,0.,1.);
    float hot=uEmbers.w*facet/(1.+1.72*r*r);
    surface+=vec3(.78,.21,.029)*hot*(1.-.54*foam);
  }
  if (uNight > 0. && disturbance.a > 0.) {
    // Lit plankton remain visible in a trough. Their wave's signed height
    // (metres) and moon-facing slope change the colour and intensity smoothly.
    float charge = disturbance.a;
    // Fresh contact flashes inside the moving plankton patch. The short-lived
    // local field stays at the impact while the charged particles drift away.
    float contact=textureLod(uGlow,fieldUV(p),0.).r;
    float flash=contact/(.085+contact);
    float light = planktonLight(charge)*(1.+.90*flash);
    float lift = 9.*disturbance.x + 0.65*tilt;
    float ridge = 0.5 + 0.5*lift/(0.38+abs(lift));
    vec3 plankton = mix(vec3(0.065,0.30,0.21),vec3(0.20,0.59,0.35),ridge);
    vec3 emission = tonemap(plankton*light*(0.85+3.95*ridge)*uNight*uNight);
    // In the display-encoded fallback, keep headroom for reflected highlights.
    surface += uHDR > 0.5 ? emission : emission*(1.-clamp(surface,0.,1.));
  }
#ifdef LIFTED_WATER
  // Backscatter along the curled edge follows the same daylight as foam.
  float veilEdge=pow(1.-NdV,1.55);
  vec3 skyFill=tonemap(ambient(vec3(0.,1.,0.))*vec3(.75,.94,1.08)*2.15);
  float lip=smoothstep(.24,.88,N.y+.48*(curl-.5));
  float aerated=smoothstep(.35,.76,beads+.16*(curl-.5));
  surface=mix(surface,skyFill,(.26*veilEdge+.21*lip)*(.52+.48*aerated)*(1.-uPhase.y));
  surface+=glitter*.32*lip;
  if(uPhase.y>.001){
    // Offset internal fracture planes behind the surface. Their parallax
    // comes from the view direction, while the frost stays on the ice.
    vec2 slab=vWP.xz+vec2(.48,.92)*vWP.y;
    vec2 crossPlane=vec2(vWP.x-.73*vWP.z,vWP.y+.34*vWP.z);
    float grain=fbm3(slab*12.);
    vec2 plane=slab*2.35+.16*grain+.075*V.xz;
    vec3 cell=cobble(plane);
    float seam=(1.-smoothstep(.003,.018+fwidth(cell.y)*.45,cell.y))*smoothstep(.22,.62,grain);
    float fine=cobble(crossPlane*4.6+.23*grain-.14*V.xy).y;
    seam+=.54*(1.-smoothstep(.0,.033,fine))*smoothstep(.38,.61,grain);
    float split=smoothstep(.02,.43,uFracture-.37*grain);
    seam+=split*(1.-smoothstep(.002,.045+.05*uFracture,cell.y))*(.4+1.8*uFracture);
    seam+=uFracture*uFracture*(1.-smoothstep(.002,.052,fine));
    float frost=smoothstep(.52,.81,grain);
    float rim=pow(1.-NdV,2.);
    vec2 offset=.059*distortion+.013*(cell.z-.5)+.006*(grain-.5);
    vec3 through=texture(uUnder,clamp(suv-frame*offset,.002,.998)).rgb;
    vec3 ice=through*vec3(.38,.69,.96)*(.84+.26*cell.z);
    vec3 scatter=tonemap((ambient(N)*1.32+.12*uSunCol*max(0.,dot(N,uSunDir)))*vec3(.5,.86,1.));
    ice+=scatter*(.22+.49*frost+.8*seam+.6*rim);
    ice+=refl*(.14+.49*rim)+glitter*.85;
    ice+=vec3(.064,.098,.11)*smoothstep(.42,.8,grain)*rim;
    surface=mix(surface,ice,uPhase.y);
  }
  o = vec4(surface,vOpacity);
#else
  o = vec4(surface, smoothstep(-0.02, 0.035, depth));
#endif
}`;
const elements=elementRenderer(gl,program,windDirection,(x,z)=>wind.sample(x,z)*windStrength());
const current=createCurrent(gl,program,WORLD_VS,waterFragment);
const WATERP = program(waterVertex, waterFragment);
const WAKE_WATER = program(waterVertex, '#define SWIM_WAKE\n' + swimmerWakeGLSL + waterFragment);

const SPECIMEN = GRASS_LAB || TEST ? null : program(WORLD_VS + canopyWindShader + BRUSH_VS + `
in vec4 aRoot; in vec3 aPos; in vec2 aMaterial; in vec3 aPattern, aFleshNormal; out vec3 vFleshNormal; out vec3 vPattern; flat out vec4 vFront; uniform vec4 uFront[${specimenCount}]; uniform int uPicked;
out vec3 vWP; out float vTissue; flat out int vItem;
void main(){
  vWP=aPos; vFleshNormal=aFleshNormal; vPattern=aPattern; vItem=int(aMaterial.x); vFront=uFront[vItem]; vTissue=aMaterial.y;
  bool picked=vItem>=3 && vItem<6 && (uPicked & (1<<max(0,vItem-3)))!=0;
  if(vItem>=6 && aRoot.w<2.){
    float h=clamp(aPattern.z/1.48,0.,1.);
    vec3 bend=brushBend(aRoot.xyz+vec3(0.,.61*aRoot.w,0.))*.29;
    bend.xz+=WIND_DIR*windWave(aRoot.xz)*uWind*.047;
    bend.xz+=localWind(aRoot.xz).zw*.16;
    vWP+=bend*h*h*aRoot.w;
    vFleshNormal.y-=dot(bend.xz,vFleshNormal.xz)*1.35*h;
  }
  gl_Position=picked ? vec4(2.,2.,2.,1.) : project(vWP);
}`, `in vec3 vWP; in float vTissue; flat in int vItem; in vec3 vPattern, vFleshNormal; flat in vec4 vFront; uniform int uHits; uniform float uClip; out vec4 o;
void main(){
  if(vWP.y<uClip) discard;
  vec3 n=normalize(cross(dFdx(vWP),dFdy(vWP)));
  if(dot(n,uCam-vWP)<0.) n=-n;
  bool cap=vItem>=3 && vItem<6, spent=vItem<3 && (uHits & (1<<vItem))!=0;
  if(!cap && dot(vFleshNormal,vFleshNormal)>.001) {
    vec3 soft=normalize(vFleshNormal);
    if(dot(soft,n)<0.) soft=-soft;
    n=normalize(mix(n,soft,.85));
  }
  vec3 pigment=cap ? vec3(.13,.71,.78) : vec3(.46,.22,.085);
  if(vItem>=6) pigment=mix(vec3(.35,.088,.035),vec3(.78,.405,.095),.5+.5*sin(3.17*float(vItem)));
  if(spent) pigment=vec3(.19,.14,.095);
  vec2 grainUV=vec2(dot(vWP.xz,vec2(.78,.63)),vWP.y);
  float grain=vnoise(grainUV*8.)+.38*vnoise(grainUV*27.);
  float veins=smoothstep(.83,.98,sin(vWP.y*31.+vWP.z*4.+5.*grain));
  float colour=clamp(vTissue+.21*(grain-.69),0.,1.);
  vec3 albedo=mix(vec3(.16,.145,.13),pigment,colour)*(.72+.30*grain);
  albedo*=1.-(cap?.11:.28)*veins;
  float sunlit=directLight(vWP);
  vec3 c=albedo*(ambient(n)*1.8+uSunCol*sunlit*max(dot(n,uSunDir),0.));
  if(cap && !spent) c+=pigment*colour*(.12+.56*uNight)*(.60+.40*veins);
  if(!cap){
    vec2 q=vPattern.xy-vec2(.08,0.);
    float radius=length(q), seed=float(vItem);
    float capSkin=smoothstep(.92,1.09,vPattern.z);
    float fleck=vnoise(q*48.+seed);
    float grainBand=sin(28.*radius+3.*grain+seed);
    // A fine continuous fibre runs up the stem and fans out into the rim.
    float fibrePhase=15.*atan(q.y,q.x+.00001)+2.*grain+1.5*vPattern.z;
    float fibre=sin(fibrePhase)*(1.-smoothstep(.5,2.,fwidth(fibrePhase)));
    c*=1.+mix(.075,.025,capSkin)*fibre+capSkin*(.12*grainBand+.20*(fleck-.5));
    if(vItem>=6){
      float edge=smoothstep(.29,.57,radius)*capSkin;
      float scales=smoothstep(.71,.90,fleck+.12*grainBand);
      c+=vec3(.86,.55,.28)*(.34*scales*capSkin+.17*edge)*(ambient(n)+.4*uSunCol*max(0.,dot(n,uSunDir)));
      c+=vec3(.36,.125,.024)*edge*(.12+max(0.,dot(-n,uSunDir)))*uSunCol*sunlit;
    }
    // Carry the gill colour partway down the stem in fine filaments.
    float throat=smoothstep(.46,1.04,vPattern.z+.06*grain)*(1.-smoothstep(.19,.36,radius));
    c+=vec3(.03,.55,.50)*uNight*throat*(.09+.24*smoothstep(.42,.99,fibre));
    if(capSkin>.01){
      // Folds on the underside catch diffuse light even after the pulse fades.
      float phase=32.*atan(q.y,q.x)+.7*sin(12.*radius+seed)+.55*grain;
      float resolved=1.-smoothstep(.9,3.1,fwidth(phase));
      float fold=sin(phase)*resolved;
      float underside=smoothstep(.15,.75,-n.y)*smoothstep(.13,.33,radius);
      c*=1.-.26*underside*(.5+.5*fold)*(1.-smoothstep(.35,1.6,fwidth(fold)));
      // Trace a short distance beneath the opaque skin. The buried pattern
      // shifts relative to the stationary freckles as the viewer moves.
      vec3 view=normalize(uCam-vWP);
      float thickness=mix(.057,.016,smoothstep(.16,.57,radius));
      vec2 buried=q-thickness*view.xz/(.55+abs(dot(view,n)));
      float r=length(buried), angle=atan(buried.y,buried.x);
      float warp=.55*sin(3.*angle+7.*r+seed)+.38*sin(13.*r+seed);
      float axis=(4.+mod(seed,3.))*angle+warp;
      float depth=abs(sin(axis))*max(r,.09);
      float branch=abs(sin(2.*axis+6.*r))*max(r,.09);
      float tissue=exp(-depth*depth/.0011)+.43*exp(-branch*branch/.00038)*smoothstep(.23,.43,r);
      float rim=smoothstep(.07,.22,r)*(1.-smoothstep(.58,.72,r));
      float transmission=exp(-29.*thickness)*rim*capSkin;
      // A local front enters from the previous stem, sweeps across the cap,
      // then a weaker swell follows. A stationary animal lets the tissue rest.
      float delay=vFront.w*(.55+.67*dot(buried,vFront.yz))+.15*r;
      float t=vFront.x-delay;
      float crest=exp(-38.*t*t)+.30*exp(-42.*(t-.44)*(t-.44));
      float wave=vFront.x>=0. ? crest : 0.;
      float tip=smoothstep(.38,.62,r)*smoothstep(.49,.79,fleck);
      vec3 lumen=mix(mix(DUSK_ROSE,PRAIRIE_ROSE,.36)*vec3(1.,.52,.74),GOLD,tip*.8);
      // Fine lamellae merge into diffuse light in distant crowns.
      float ridge=smoothstep(.24,.98,fold)+.46*smoothstep(.32,.98,-fold)*smoothstep(.33,.56,radius);
      float lip=exp(-abs(vPattern.z-1.12)*26.)*smoothstep(.35,.56,radius);
      vec3 nacre=mix(vec3(.055,.93,.86),vec3(.58,.25,.96),smoothstep(.29,.60,radius+.09*grain));
      float gills=underside*(.29+.74*ridge+.19*(1.-resolved))*smoothstep(.93,1.07,vPattern.z);
      c+=uNight*.78*(nacre*(gills+capSkin*.19*tissue)+vec3(1.,.48,.24)*(lip*.66+tip*.55*capSkin));
      c+=lumen*tissue*transmission*((vItem>=${specimenCount-caveDrumcaps.length}?.32:.02)+.07*uNight+4.4*wave);
    }
  }
  c+=practiceLight(vWP.xz)*colour;
  o=vec4(tonemap(fogged(c,vWP)),1.);
}`);
const POINTS = program(WORLD_VS + `
in vec4 aP; uniform float uScale, uNight; uniform vec3 uCam; uniform int uRain; out float vA; out vec3 vC;
void main(){
  vec3 p = aP.xyz; float s = aP.w;
  if (uRain == 1) { float t = fract(uTime * (0.08 + 0.05 * s) + aP.y); vec2 c = uCam.xz + mod(aP.xz - uCam.xz + 34., 68.) - 34.; p = vec3(c.x, uCam.y + 16. - t * 27., c.y); p.x += sin(uTime + s * 50.) * 0.6; p.z += cos(uTime * 0.7 + s * 31.) * 0.4; vA = smoothstep(0., 0.1, t) * (1. - smoothstep(0.85, 1., t)); s = 0.5; }
  else if (uRain == 2) {
    p += vec3(sin(uTime * 0.31 + s * 20.), sin(uTime * 0.47 + s * 13.) * 0.45, cos(uTime * 0.27 + s * 7.)) * 1.3 + vec3(WIND_DIR.x, 0., WIND_DIR.y) * sin(uTime * 0.11 + s * 3.) * 2.;
    vA = 0.48 * uNight * (0.55 + 0.45 * sin(uTime * (1.1 + s * 2.) + s * 50.)); s = 0.18 + 0.2 * fract(s * 31.);
  }
  else if (uRain == 3) vA = 0.30 + 0.37 * uNight;
  else vA = 1.;
  vC = mix(vec3(0.3, 1.0, 0.9), vec3(0.7, 0.45, 1.), fract(s * 7.));
  vec4 c = project(p); gl_Position = c; gl_PointSize = clamp(uScale * (0.06 + s * 0.12) / c.w, 1., uRain == 2 ? 9. : 48.);
  if (uRain == 2) vA *= smoothstep(1.2, 3.5, c.w);
}`,
`in float vA; in vec3 vC; out vec4 o; void main(){ vec2 q = gl_PointCoord - .5; float a = (1. - smoothstep(0., 0.5, length(q))) * vA; o = vec4(tonemap(vC * 3.) * a, a); }`);

// rain: streaks falling past the camera in a box that travels with it, slanted by the wind, faint against the sky and
// bright in a flash. Where they land on water, the water itself draws the rings.
const RAIN_STREAKS = touch ? 1400 : 2600;
const RAINP = program(WORLD_VS + `
uniform vec3 uCam; uniform float uStorm;
in vec4 aDrop; in float aEnd; out float vA;
void main(){
  float t = fract(uTime * (0.32 + 0.12 * aDrop.w) + aDrop.z);
  vec2 c = uCam.xz + mod(aDrop.xy - uCam.xz + 26., 52.) - 26.;
  vec3 slant = vec3(WIND_DIR.x, 0., WIND_DIR.y) * uWind;
  vec3 head = vec3(c.x, uCam.y + 18. - t * 26., c.y) + slant * t * 2.5;
  vec3 p = head + (vec3(0., -1., 0.) + slant * 0.16) * aEnd * (0.5 + 0.4 * aDrop.w);
  vA = uStorm * smoothstep(0., 0.06, t) * (1. - smoothstep(0.92, 1., t)) * (0.35 + 0.65 * aEnd);
  gl_Position = project(p);
}`,
`in float vA; out vec4 o;
void main(){ vec3 c = vec3(0.6, 0.66, 0.76) * (ambient(vec3(0., 1., 0.)) * 3.5 + 0.9 * uFlash); o = vec4(tonemap(c) * vA * 0.42, 0.); }`);
// a lightning bolt: a jagged line from the storm deck to the ground, white-hot for a fraction of a second
const BOLTP = program(WORLD_VS + `in vec3 aPos; void main(){ gl_Position = project(aPos); }`,
`uniform float uBolt; out vec4 o; void main(){ o = vec4(tonemap(vec3(5.5, 6., 9.) * uBolt), 0.); }`);

// the night sky, after rawah's stars.js: thousands of point stars on the sphere of the sky's own frame, many faint and a
// few bright (counts rise as 10^0.45m), richer toward the galaxy's plane, in the colours of real stars; and the galaxy's
// band, painted once into a cube map. Both turn with the sky, and the bodies and the clouds hide the stars behind them.
const STARS = program(`
in vec4 aS; in vec4 aC;
uniform mat4 uVP; uniform mat3 uSky; uniform vec3 uCam; uniform float uMirror, uTime, uNight, uPx;
out vec3 vC; out float vI;
void main(){
  vec3 d = aS.xyz * uSky;
  vec4 c = uVP * vec4(uCam.x + d.x * 2000., (uCam.y + d.y * 2000.) * uMirror, uCam.z + d.z * 2000., 1.);
  gl_Position = vec4(c.xy, c.w, c.w);
  float bright = pow(10., -0.4 * (aS.w - 1.5));
  float tw = 1. - (0.12 + 0.3 * (1. - smoothstep(0., 0.5, d.y))) * (0.5 + 0.5 * sin(uTime * (2.5 + aC.w * 6.) + aC.w * 60.));
  vI = clamp(0.2 + 0.7 * pow(bright, 0.28), 0., 1.6) * tw * smoothstep(-0.03, 0.22, d.y) * (0.55 + 0.45 * smoothstep(0., 0.5, d.y)) * uNight * uNight;
  vC = aC.rgb;
  gl_PointSize = (2. + 2.6 * pow(min(bright, 8.), 0.3)) * uPx;
}`, `in vec3 vC; in float vI; out vec4 o;
void main(){
  vec2 q = gl_PointCoord - 0.5; float r2 = dot(q, q) * 4.;
  float a = (exp(-r2 * 7.) + exp(-r2 * 2.2) * 0.22) * vI;
  o = vec4(tonemap(vC * a * 1.5), 0.);
}`);
// the band in the galaxy's own coordinates (x toward the core, y its pole): a meandering disc, fatter toward the core,
// knotted with star clouds, split by a rift of dust, a gold bulge, blue-white arms, rose and teal nebulae. Stored as
// the square root of radiance, so eight bits are enough.
const MILKY = lightMode ? null : program(FSQ, galaxyFragment);

// ---------------------------------------------------------------- geometry
// Preserve the lake's original triangles. The surrounding highlands use wider
// intervals on each axis, meeting the inner grid at shared vertices.
const INNER_RADIUS = metres(80), INNER_STEPS = lightMode ? 96 : 192, INNER_STEP = INNER_RADIUS / INNER_STEPS;
const OUTER_STEP = 2 * INNER_STEP, outerSteps = Math.ceil((WORLD_HALF + metres(12) - INNER_RADIUS) / OUTER_STEP);
const NEAR = { S: 2 * (INNER_STEPS + outerSteps), half: INNER_RADIUS + outerSteps * OUTER_STEP };
function terrainCoord(m) {
  const a = Math.abs(m);
  return NEAR.S / 2 + Math.sign(m) * (Math.min(a, INNER_RADIUS) / INNER_STEP + Math.max(0, a - INNER_RADIUS) / OUTER_STEP);
}
// Keep each patch's indices adjacent so a row of visible patches takes one draw.
function terrainPatches(pos, cols, rows, radial, pinned) {
  const fullCount = cols * rows * 6, stride = cols + 1, patches = [];
  // Each split border edge adds at most three triangles over a regular coarse quad.
  const borderEdges = cols * Math.ceil(rows / 32) + rows * Math.ceil(cols / 32);
  const pinnedCount = pinned ? pinned.reduce((sum, cell) => sum + cell, 0) : 0;
  const coarseCapacity = Math.min(fullCount, fullCount / 4 + 9 * borderEdges + 54 * pinnedCount);
  const idx = new Uint32Array(fullCount + (radial ? 0 : coarseCapacity));
  let coarseCursor = fullCount;
  const corners = radial ? [0, 1, stride, 1, stride + 1, stride] : [0, stride, 1, 1, stride, stride + 1];
  let cursor = 0;
  for (let j0 = 0; j0 < rows; j0 += 32) for (let i0 = 0; i0 < cols; i0 += 32) {
    const j1 = Math.min(rows, j0 + 32), i1 = Math.min(cols, i0 + 32), first = cursor;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const a = j * stride + i, k = a * 3;
      x0 = Math.min(x0, pos[k]); y0 = Math.min(y0, pos[k + 1]); z0 = Math.min(z0, pos[k + 2]);
      x1 = Math.max(x1, pos[k]); y1 = Math.max(y1, pos[k + 1]); z1 = Math.max(z1, pos[k + 2]);
      if (i === i1 || j === j1) continue;
      for (const offset of corners) idx[cursor++] = a + offset;
    }
    const patch = { first, end: cursor, x0, y0, z0, y1, width: x1 - x0, depth: z1 - z0, pad: 0 };
    if (!radial) {
      const level = coarsePatch(idx, coarseCursor, pos, stride, i0, j0, i1, j1, pinned);
      patch.coarseFirst = coarseCursor; patch.coarseEnd = level.cursor; patch.error = level.error;
      coarseCursor = level.cursor;
    }
    patches.push(patch);
  }
  return { idx: idx.subarray(0, coarseCursor), fullCount, patches, drawCounts: new Int32Array(patches.length), byteOffsets: new Int32Array(patches.length) };
}
function terrainNear() {
  const { S } = NEAR, stride = S + 1, hs = new Float32Array(stride * stride);
  const ground = new Float32Array(hs.length * 2), pos = new Float32Array(hs.length * 3), nor = new Float32Array(pos.length);
  const axis = Float64Array.from({ length: stride }, (_, i) => {
    const t = i - S / 2, a = Math.abs(t);
    return Math.sign(t) * (Math.min(a, INNER_STEPS) * INNER_STEP + Math.max(0, a - INNER_STEPS) * OUTER_STEP);
  });
  let low = Infinity, high = -Infinity;
  for (let j = 0; j <= S; j++) for (let i = 0; i <= S; i++) {
    const h = H(axis[i], axis[j]);
    hs[j * stride + i] = h;
    low = Math.min(low, h); high = Math.max(high, h);
  }
  for (let j = 0; j <= S; j++) for (let i = 0; i <= S; i++) {
    const x = axis[i], z = axis[j], k = j * stride + i, vertex = 3 * k;
    ground[2 * k] = trailCover(x, z); ground[2 * k + 1] = waterLevel(x, z);
    pos[vertex] = x; pos[vertex + 1] = hs[k]; pos[vertex + 2] = z;
    const il = Math.max(0, i - 1), ir = Math.min(S, i + 1), jl = Math.max(0, j - 1), jr = Math.min(S, j + 1);
    const hx = (hs[j * stride + ir] - hs[j * stride + il]) / (axis[ir] - axis[il]);
    const hz = (hs[jr * stride + i] - hs[jl * stride + i]) / (axis[jr] - axis[jl]);
    const l = Math.hypot(hx, 1, hz);
    nor[vertex] = -hx / l; nor[vertex + 1] = 1 / l; nor[vertex + 2] = -hz / l;
  }
  return { ground, pos, nor, axis, heights: hs, heightRange: [low - 0.05, high - low + 0.1] };
}
function terrainFar() {
  const rings = lightMode ? 96 : touch ? 150 : 190, sectors = lightMode ? 192 : touch ? 320 : 512, stride = sectors + 1, edge = NEAR.half - 0.5;
  const pos = new Float32Array((rings + 1) * stride * 3), packedNormals = new Int16Array((rings + 1) * stride * 4);
  const innerRadius = NEAR.half - 10;
  const spacing = Math.max(2 * Math.PI / sectors, Math.expm1(Math.log(1500 / innerRadius) / rings));
  for (let j = 0; j <= rings; j++) {
    const r = innerRadius * Math.pow(1500 / innerRadius, j / rings);
    const footprint = r * spacing * sm(115, 240, r);
    for (let i = 0; i <= sectors; i++) {
      const a = (i % sectors) / sectors * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r;
      const inside = Math.abs(x) < edge && Math.abs(z) < edge;
      pos.set([x, H(x, z, footprint) - (inside ? 4 : 0), z], 3 * (j * stride + i));
    }
  }
  // Take tangents from the actual mesh, wrapping at its angular seam; the skyline and its lighting
  // then resolve the same ridges. Each vertex needs only one terrain sample.
  const ringRatio = (1500 / innerRadius) ** (1 / rings);
  const bowlRatio = ringRatio ** 3;
  for (let j = 0; j <= rings; j++) {
    const radius = innerRadius * ringRatio ** j;
    const bowlArc = 2 * radius * Math.sin(3 * Math.PI / sectors);
    const bowlRun = radius * (bowlRatio - 1);
    for (let i = 0; i <= sectors; i++) {
      const vertex = j * stride + i;
      const left = 3 * (j * stride + (i + sectors - 1) % sectors), right = 3 * (j * stride + (i + 1) % sectors);
      const inner = 3 * (Math.max(0, j - 1) * stride + i), outer = 3 * (Math.min(rings, j + 1) * stride + i);
      const ax = pos[right] - pos[left], ay = pos[right + 1] - pos[left + 1], az = pos[right + 2] - pos[left + 2];
      const bx = pos[outer] - pos[inner], by = pos[outer + 1] - pos[inner + 1], bz = pos[outer + 2] - pos[inner + 2];
      const nx = ay*bz-az*by, ny = az*bx-ax*bz, nz = ax*by-ay*bx;
      const scale = 32767 / Math.hypot(nx,ny,nz);
      const elevation = pos[vertex*3+1];
      // Sample the neighbouring shoulders for snow collection. A three-cell
      // span measures a gully even when its floor contains small bumps.
      let bowl = 0;
      if (j >= 3 && j <= rings-3) {
        const before = 3*(j*stride+(i+sectors-3)%sectors)+1, after = 3*(j*stride+(i+3)%sectors)+1;
        const along = (pos[before]+pos[after]-2*elevation)/bowlArc;
        const across = ((pos[3*(vertex+3*stride)+1]-elevation)-bowlRatio*(elevation-pos[3*(vertex-3*stride)+1]))/bowlRun;
        bowl = 0.5*(along+across);
      }
      const k = vertex*4;
      packedNormals[k] = Math.round(nx*scale);
      packedNormals[k+1] = Math.round(ny*scale);
      packedNormals[k+2] = Math.round(nz*scale);
      packedNormals[k+3] = Math.round(32767*Math.max(-1,Math.min(1,bowl)));
    }
  }
  return { pos, packedNormals, sectors, ...mountainPatches(pos, sectors, rings) };
}
function waterMesh(terrain) {
  const cols = 320, rows = 424, stride = cols + 1, tileCells = 16;
  const x0 = basinGrid.x0, z0 = basinGrid.z0, w = basinGrid.width*basinGrid.step, d = basinGrid.height*basinGrid.step;
  const levels = new Float32Array(stride * (rows + 1)), depths = new Float32Array(levels.length);
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const v = j * stride + i, x = x0 + i * w / cols, z = z0 + j * d / rows, level = waterLevel(x, z);
    levels[v] = level;
    depths[v] = level - nearH(terrain,x,z);
  }
  const idx = [], patches = [];
  for (let j0 = 0; j0 < rows; j0 += tileCells) for (let i0 = 0; i0 < cols; i0 += tileCells) {
    const first = idx.length, endX = Math.min(i0 + tileCells, cols), endZ = Math.min(j0 + tileCells, rows);
    let low = Infinity, high = -Infinity;
    for (let j = j0; j < endZ; j++) for (let i = i0; i < endX; i++) {
      const a = j * stride + i, b = a + 1, c = a + stride, e = c + 1;
      if (Math.max(depths[a], depths[b], depths[c], depths[e]) <= -0.4) continue;
      idx.push(a, c, b, b, c, e);
      low = Math.min(low, levels[a], levels[b], levels[c], levels[e]);
      high = Math.max(high, levels[a], levels[b], levels[c], levels[e]);
    }
    // Include wind swell and overlapping impacts at the edges of the view.
    if (first < idx.length) patches.push({ first, end: idx.length, x0: x0 + i0 * w / cols, z0: z0 + j0 * d / rows,
      width: (endX - i0) * w / cols, depth: (endZ - j0) * d / rows, y0: low - 0.5, y1: high + 0.5, pad: 0 });
  }
  // The bounding rectangle grows much faster than these narrow waterways.
  // Upload only vertices referenced by wet patches, preserving patch offsets.
  const remap = new Int32Array(stride*(rows+1)).fill(-1);
  let count=0;
  for(let i=0;i<idx.length;i++) {
    const v=idx[i];
    if(remap[v]<0) remap[v]=count++;
    idx[i]=remap[v];
  }
  const wetXZ=new Float32Array(2*count), wetWater=new Float32Array(4*count), wetSlope=new Float32Array(2*count);
  // The two scalar grids suffice for the wet-cell test and neighbouring bed
  // samples. Only referenced vertices need positions, currents and slopes.
  const current=[0,0];
  for(let v=0;v<remap.length;v++) {
    const dst=remap[v];
    if(dst<0) continue;
    const i=v%stride, j=Math.floor(v/stride), x=x0+i*w/cols, z=z0+j*d/rows;
    wetXZ[2*dst]=x; wetXZ[2*dst+1]=z;
    wetWater[4*dst]=levels[v]; wetWater[4*dst+1]=depths[v];
    riverCurrent(x,z,levels[v],current);
    wetWater[4*dst+2]=current[0]; wetWater[4*dst+3]=current[1];
    if(i>0 && i<cols && j>0 && j<rows) {
      wetSlope[2*dst]=(depths[v+1]-depths[v-1])*cols/(2*w);
      wetSlope[2*dst+1]=(depths[v+stride]-depths[v-stride])*rows/(2*d);
    }
  }
  return { xz: wetXZ, water: wetWater, bedSlope: wetSlope, idx: new Uint32Array(idx), patches };
}
// Each family shares its topology. A stone's seed interpolates two different
// silhouettes before the rigid pose is applied, including in the shadow pass.
const ROCK_STYLES = {
  round: { power: 2.6, squash: 0.79, breaks: 4, bevel: 0.17, reach: 0.79 },
  block: { power: 4.2, squash: 0.91, breaks: 7, bevel: 0.08, reach: 0.61 },
  slab:  { power: 4.8, squash: 0.48, breaks: 5, bevel: 0.05, reach: 0.66 },
  tall:  { power: 3.3, squash: 1.02, breaks: 6, bevel: 0.09, reach: 0.68 },
};
function rockTopology(sub) {
  const t = (1 + Math.sqrt(5)) / 2;
  const v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map((p) => { const l = Math.hypot(...p); return p.map((c) => c / l); });
  let f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const levels = [], edges = [];
  for (let q = 0; q < sub; q++) {
    const cache = {}, nf = [];
    levels.push(f);
    const midpoints = [];
    edges.push(midpoints);
    const mid = (a, b) => {
      const k = a < b ? a + '_' + b : b + '_' + a;
      if (k in cache) return cache[k];
      const p = v[a].map((c, i) => (c + v[b][i]) / 2);
      v.push(norm(p));
      const index = v.length - 1;
      midpoints.push([a, b, index]);
      return (cache[k] = index);
    };
    for (const [a, b, c] of f) { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
    f = nf;
  }
  const around = v.map(() => new Set());
  for (const [a, b, c] of f) {
    around[a].add(b).add(c); around[b].add(a).add(c); around[c].add(a).add(b);
  }
  return {
    vertices: v, faces: f, neighbours: around.map(set => Array.from(set)),
    levels: [f, ...levels.slice(phone ? -3 : -2).reverse()].map(level => new Uint16Array(level.flat())),
    refinements: edges.slice(phone ? -3 : -2),
  };
}
function rockMesh(seed, { vertices, faces, refinements, neighbours }, style) {
  const kind = ROCK_STYLES[style], rr = rng(Math.floor(seed * 100003));
  const lean = (rr() - 0.5) * 0.58, rake = (rr() - 0.5) * 0.47, bedTilt = (rr() - 0.5) * 0.44;
  const planes = Array.from({ length: kind.breaks }, () => {
    const a = rr() * Math.PI * 2, el = (rr() - 0.34) * 1.95;
    return [Math.cos(a)*Math.cos(el), Math.sin(el), Math.sin(a)*Math.cos(el), kind.reach + 0.30*rr()];
  });
  // Worn corners between a few old fracture planes. Both the inclined bedding
  // and the offset shoulders run through the volume, including its outline.
  const pos = vertices.map(([x, y, z]) => {
    const power = kind.power;
    let radius = (Math.abs(x)**power + Math.abs(y)**power + Math.abs(z)**power) ** (-1 / power);
    const relief = fbm(x*1.7 + seed, z*1.4 - y*1.6 + seed, 3) - 0.45;
    radius *= 0.93 + 0.36 * relief;
    for (const [nx, ny, nz, reach] of planes) {
      const dot = nx*x + ny*y + nz*z;
      if (dot <= 0.25) continue;
      const cut = reach / dot, overlap = Math.max(0, kind.bevel - Math.abs(radius - cut));
      radius = Math.min(radius, cut) - overlap*overlap / (4 * kind.bevel);
    }
    const bedding = y + bedTilt*x + 0.09*relief;
    const ledge = sm(-0.07,0.03,bedding) * (1 - sm(0.03,0.22,bedding));
    const scar = sm(0.04,0.82, x*Math.cos(seed) + z*Math.sin(seed));
    const edge = radius - (style === 'round' ? 0.018 : 0.054)*ledge*scar;
    const px = x*edge*(0.95 + 0.13*z) + lean*y;
    const pz = z*edge*(0.92 - 0.12*x) + rake*y;
    let py = (y*radius + 0.13*x - 0.09*z + 0.11*relief)*kind.squash;
    if (py < -0.15) py = -0.15 + (py + 0.15)*0.58;
    // A broad bearing face with rounded shoulders out to the visible toe.
    py = Math.max(py, -0.41*kind.squash + 0.018*px - 0.012*pz);
    return [px, py, pz];
  });
  // Subdivision adds detail to the exposed faces. Keep the underside shared
  // by all three levels so changing distance cannot lift a rock off its bed.
  for (const midpoints of refinements) for (const [a, b, m] of midpoints) {
    if (vertices[m][1] < -0.10) pos[m] = pos[a].map((x, j) => 0.5 * (x + pos[b][j]));
  }
  const nor = pos.map(() => [0, 0, 0]);
  for (const [a, b, c] of faces) {
    const A = pos[a], B = pos[b], C = pos[c];
    const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], w = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    for (const q of [a, b, c]) { nor[q][0] += n[0]; nor[q][1] += n[1]; nor[q][2] += n[2]; }
  }
  // Curvature from each vertex to the middle of its neighbours, along the normal: hollows positive, edges negative.
  // It rides in the normal's length (1 + 0.45 c), so the shader gets worn edges and dark crevices for nothing.
  const unit = nor.map(n => { const length = Math.hypot(...n) || 1; return n.map(v => v / length); });
  const curvature = pos.map((p, i) => {
    let mx = 0, my = 0, mz = 0, reach = 0;
    for (const j of neighbours[i]) { mx += pos[j][0]; my += pos[j][1]; mz += pos[j][2]; reach += Math.hypot(pos[j][0] - p[0], pos[j][1] - p[1], pos[j][2] - p[2]); }
    const n = neighbours[i].length, d = [mx / n - p[0], my / n - p[1], mz / n - p[2]];
    return Math.max(-1, Math.min(1, 6 * (d[0] * unit[i][0] + d[1] * unit[i][1] + d[2] * unit[i][2]) / (reach / n || 1)));
  });
  let cumulative = 0;
  const errors = refinements.slice().reverse().map(midpoints => {
    let error = 0;
    for (const [a, b, m] of midpoints) {
      const delta = pos[m].map((c, i) => c - (pos[a][i] + pos[b][i]) / 2);
      error = Math.max(error, Math.hypot(...delta));
    }
    cumulative += error;
    return cumulative;
  });
  return { pos: new Float32Array(pos.flat()), nor: new Float32Array(unit.map((n, i) => n.map(v => v * (1 + 0.45 * curvature[i]))).flat()),
    errors };
}
function rockSet(topology, shapes) {
  const meshes = shapes.map(([seed, style]) => rockMesh(seed, topology, style));
  return { pos: meshes.map(m => m.pos), nor: meshes.map(m => m.nor), levels: topology.levels,
    errors: meshes[0].errors.map((_, i) => Math.max(...meshes.map(m => m.errors[i]))) };
}
// ---------------------------------------------------------------- scatter
// terrain height and slope from the near mesh (fast, for a million blades)
function nearH(near, x, z) {
  const { S } = NEAR, fx = Math.min(S - 1e-6, Math.max(0, terrainCoord(x))), fz = Math.min(S - 1e-6, Math.max(0, terrainCoord(z)));
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, w = fz - j;
  const stride = S + 1, k = j * stride + i, P = near.heights;
  const right = P[k + 1], up = P[k + stride];
  if (u + w <= 1) return P[k] * (1 - u - w) + right * u + up * w;
  return P[k + stride + 1] * (u + w - 1) + right * (1 - w) + up * (1 - u);
}
// The shader displaces grid vertices, not the continuous surface between
// them. Sample the same triangle as nearH and invert its small lateral shove.
function skidFloor({axis,heights},x,z,{axis:track,shape}){
  const stride=axis.length;
  let px=x,pz=z,y=0;
  for(let pass=0;pass<2;pass++){
    const fx=terrainCoord(px),fz=terrainCoord(pz);
    const i=Math.floor(fx),j=Math.floor(fz),u=fx-i,v=fz-j;
    if(i<0 || j<0 || i>=stride-1 || j>=stride-1)return terrainFloor(x,z);
    const upper=u+v>1;
    let shift=0;
    y=0;
    for(let k=0;k<3;k++){
      const ix=i+Number(k===1 || (k===0 && upper));
      const iz=j+Number(k===2 || (k===0 && upper));
      const w=k===0 ? Math.abs(1-u-v) : k===1 ? (upper?1-v:u) : (upper?1-u:v);
      const dx=axis[ix]-track[0],dz=axis[iz]-track[1];
      const along=(dx*track[2]+dz*track[3])/shape[0];
      const across=(dz*track[2]-dx*track[3])/shape[1];
      const pressure=shape[2]*sm(-2.15,-.65,along)*(1-sm(.48,1.32,along));
      const trough=1-sm(.28,1.12,Math.abs(across));
      const rim=1-sm(0,.63,Math.abs(Math.abs(across)-1.08));
      y+=w*(heights[iz*stride+ix]+pressure*(.027*rim-.046*trough));
      shift+=w*.048*pressure*across*trough;
    }
    px=x+track[3]*shift;
    pz=z-track[2]*shift;
  }
  return y;
}
function nearNy(near, x, z) {
  const { S } = NEAR, i = Math.min(S, Math.max(0, Math.round(terrainCoord(x)))), j = Math.min(S, Math.max(0, Math.round(terrainCoord(z))));
  return near.nor[(j * (S + 1) + i) * 3 + 1];
}
// Blades per square metre in a full stand. bakeMeadow thins distant tiles.
// Spread the existing blade budget across the larger footprint. Tufts, leaves, and contacts stay life-size.
// Roots per square metre. Keep local cover independent of survey scale.
const GRASS_DENSITY = lightMode ? 14 : touch ? 32 : TEST ? 16 : 84;
const START = GRASS_LAB ? [PLOT.x-1.8, PLOT.z+2.5] : locationOf([8, 30]), SHORE_CAM = locationOf([19, 26]);
function southLanding(x,z) {
  return GRASS_LAB ? 0 : 1-sm(0.20,1.35,((surveyed(x)-11)/15)**2+((surveyed(z)-28)/8)**2);
}
const clearOf = (x, z, level=waterLevel(x,z), ground) => (!GRASS_LAB || plotDistance(x, z) >= 7.8) && trailCover(x, z) < 0.02 && (level === 0 || (ground ?? H(x,z)) > level + 0.2) && Math.hypot(x - START[0], z - START[1]) > 3.5 && Math.hypot(x - SHORE_CAM[0], z - SHORE_CAM[1]) > 3.5;
const inMap = (x, z, m = 2) => Math.abs(x) < WORLD_HALF - m && Math.abs(z) < WORLD_HALF - m;

function besideWalk(points, rand, inner = 1.8, width = 2.2) {
  const i = Math.floor(rand() * (points.length - 1)), [x, z] = points[i];
  const dx = points[i + 1][0] - x, dz = points[i + 1][1] - z, along = rand();
  const offset = (rand() < 0.5 ? -1 : 1) * (inner + width * rand()) / Math.hypot(dx, dz);
  return [x + dx * along - dz * offset, z + dz * along + dx * offset];
}

function scatter(near, fixed, meshes) {
  // rocks: clusters with one big stone each, a broken field on the outcrop, low erratics on the rim, stones
  // in the shallows, pebbles on the shore
  // Keep the established shoreline across grass densities and quality settings.
  let r = rng(1306441690);
  const rv = [[], [], [], []], rs = [[], [], [], []], beds = [[], [], [], []];
  const groundAt = (x, z) => nearH(near, x, z), reserve = stoneSpacing();
  const drop = stoneDrop(near.pos, NEAR.S + 1, terrainCoord, groundAt);
  const boulders = [], gravel = [];
  const fixedWidth = NEAR.S / 2;
  const macro = m => Math.max(0, Math.min(fixedWidth - 1, Math.floor(terrainCoord(m) / 2)));
  const add = (v, x, z, sx, sy, sz, rand = r) => {
    const yaw = rand() * 2 * Math.PI, tint = rand();
    // Shingle includes narrow shards and broad flakes even within one deposit.
    if (v === 3) {
      const aspect = 0.72 + 0.71*((tint*37.19)%1);
      sx *= aspect; sz /= Math.sqrt(aspect); sy *= 0.68 + 0.68*((tint*47.11)%1);
    }
    (v === 3 ? gravel : boulders).push([v,x,z,sx,sy,sz,yaw,tint]);
  };
  const place = ([v,x,z,sx,sy,sz,yaw,tint]) => {
    const reach = Math.max(sx, sz);
    // Keep the tunnel tread and both exit landings free of protruding blocks.
    const depth=surveyed(z-caveCenter[1]);
    if(sy>.10 && depth>-21-reach && depth<11+reach &&
       Math.abs(surveyed(x-caveCenter[0])-caveAxis(depth))<1.45+1.25*reach) return;
    // Keep the sightline from the rose meadow to the golden crown open.
    if (v === 2 && Math.hypot(x - metres(26), z - metres(44)) < 3) return;
    if (v !== 3 && (meadowDistance(x,z)<.92+reach/16 || clearingAt(x,z,reach) || trailDistance(x,z) < 0.85+1.2*reach || inRestArea(x,z,reach))) return;
    // A worn tread carries embedded grit. Leave ankle-high gravel in the verge.
    if (v===3 && sy>.065 && trailDistance(x,z)<.80+reach) return;
    const iz = z - ISLET[1], ix = x - ISLET[0] + 0.21*iz;
    if (Math.hypot(ix/ISLET_WIDTH, iz/ISLET_DEPTH) < 1.28 + reach/ISLET_DEPTH) return;
    const seat = stoneBed(groundAt, x, z, sx, sy, sz, yaw, v);
    if (!seat) return;
    const contact = drop(meshes[v], x, z, sx, sy, sz, yaw, tint, seat);
    if (!reserve(contact)) return;
    rv[v].push(x, contact.y, z, yaw); rs[v].push(sx, sy, sz, tint);
    beds[v].push(seat.gx, seat.gz, trailCover(x, z), waterLevel(x, z));
    // Coarsen the rest of the terrain, but keep the actual contact triangles at all distances.
    const x0 = macro(contact.x0), x1 = macro(contact.x1), z1 = macro(contact.z1);
    for (let j = macro(contact.z0); j <= z1; j++) fixed.fill(1, j*fixedWidth+x0, j*fixedWidth+x1+1);
  };
  const cluster = (cx, cz, big, m) => {
    for (let q = 0; q < m; q++) {
      const s0 = q === 0 ? big : big * (0.18 + 0.42 * r()), a = r() * 6.28, d = q === 0 ? 0 : big * (0.7 + r() * 0.9);
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (!clearOf(x, z) || !inMap(x, z)) continue;
      add(q % 2, x, z, s0 * (0.8 + 0.5 * r()), s0 * (0.7 + 0.5 * r()), s0 * (0.8 + 0.5 * r()));
    }
  };
  for (let c = 0; c < 56; c++) {
    let cx, cz, k = 0;
    do { cx = (r() * 2 - 1) * (VALLEY_HALF - 4); cz = (r() * 2 - 1) * (VALLEY_HALF - 4); k++; } while ((H(cx, cz) < -0.7 || !clearOf(cx, cz)) && k < 40);
    cluster(cx, cz, 0.8 + Math.pow(r(), 1.6) * 2.2, 3 + Math.floor(r() * 6));
  }
  for (let c = 0; c < 26; c++) {
    const a = r() * 6.28, d = Math.sqrt(r()) * metres(16);
    cluster(OUTCROP[0] + Math.cos(a) * d, OUTCROP[1] + Math.sin(a) * d / 1.25, 1.1 + Math.pow(r(), 1.3) * 2.6, 2 + Math.floor(r() * 5));
  }
  for (let m = 0; m < 16; m++) {
    let x, z, e, k = 0;
    do { const a = r() * 6.28; e = metres(46 + r() * 14); x = Math.cos(a) * e; z = Math.sin(a) * e / 1.05; k++; } while ((H(x, z) > 13 || !inMap(x, z)) && k < 20);
    const w = 0.6 + r() * 0.4;
    add(2, x, z, 1.45*w, w*(0.53+0.17*r()), w*(0.95+0.3*r()));
  }

  for (let q = 0; q < 26; q++) {
    let x, z, k = 0;
    do { x = LAKE[0] + (r() * 2 - 1) * metres(30); z = LAKE[1] + (r() * 2 - 1) * metres(24); k++; } while ((lakeD(x, z) < 8.6 || lakeD(x, z) > 10.6) && k < 60);
    const s0 = 0.4 + r() * 0.9; add(q % 2, x, z, s0, s0 * 0.8, s0 * 1.1);
  }
  // Part of the valley gravel collects in shallow bars a few metres
  // offshore. Reserve those stones from the same small-rock budget.
  const shoals = [[14.5,20.5],[0.1,20.3],[-9.4,28.0],[-27.8,21.2],[-22.9,3.5],[-16.5,-12.8],[12.1,-1.4]].map(locationOf);
  const barStones = 24, looseStones = (touch ? 900 : 1600) - shoals.length*barStones;
  for (let q = 0; q < looseStones; q++) {
    let x, z, k = 0;
    if (q < 1000) do { x = LAKE[0] + (r() * 2 - 1) * metres(34); z = LAKE[1] + (r() * 2 - 1) * metres(28); k++; } while ((lakeD(x, z) < 9.6 || lakeD(x, z) > 12.4) && k < 60);
    else { x = (r() * 2 - 1) * (VALLEY_HALF - 2); z = (r() * 2 - 1) * (VALLEY_HALF - 2); }
    const s0 = 0.04 + Math.pow(r(), 2) * 0.18; add(3, x, z, s0, s0 * 0.7, s0 * (0.8 + 0.4 * r()));
  }
  const barRand = rng(36158);
  for (const [cx,cz] of shoals) {
    const gx=groundAt(cx+0.5,cz)-groundAt(cx-0.5,cz), gz=groundAt(cx,cz+0.5)-groundAt(cx,cz-0.5);
    const grade=Math.max(0.001,Math.hypot(gx,gz)), tx=gz/grade, tz=-gx/grade;
    for (let i=0;i<barStones;i++) {
      const along=2*barRand()-1, across=(barRand()-barRand())*(1.55-0.75*Math.abs(along));
      const x=cx+3.7*along*tx-across*tz, z=cz+3.7*along*tz+across*tx;
      // Larger flakes at the heart of the bar give way to grit at its ends.
      // Keep the top below the trough of the swell even at the shallow margin.
      const size=0.075+0.46*barRand()**2*(1.-0.62*Math.abs(along));
      if (-groundAt(x,z)<0.12+0.82*size) continue;
      add(3,x,z,size,0.33*size,0.82*size,barRand);
    }
  }

  // Exposed ribs on the lookout have a cap of blocky stone and a fan of smaller
  // fragments below. Keep the whole footprint of each slab off the switchbacks.
  const cliffRand = rng(45780);
  for (let group = 0; group < 65; group++) {
    const angle = cliffRand() * Math.PI * 2, radius = metres(6 + cliffRand() * 19);
    const cx = summit[0] + radius * Math.cos(angle), cz = summit[1] + radius * Math.sin(angle);
    const normal = normalAt(cx, cz);
    if (normal[1] > 0.89 || H(cx, cz) < 3.8) continue;
    const downhill = Math.hypot(normal[0], normal[2]), dx = normal[0] / downhill, dz = normal[2] / downhill;
    for (let j = 0; j < 6; j++) {
      const scale = j === 0 ? 1.25 + 1.3 * cliffRand() : 0.23 + 0.85 * cliffRand();
      const fall = j === 0 ? 0 : j * 0.82 + cliffRand(), spread = j === 0 ? 0 : (cliffRand() - 0.5) * 0.9 * fall;
      const x = cx + dx * fall - dz * spread, z = cz + dz * fall + dx * spread;
      const reach = scale * 1.15;
      if (Math.hypot(x - summit[0], z - summit[1]) < 3.5 + reach) continue;
      add(group % 2, x, z, scale * 1.10, scale * (0.57 + 0.17 * cliffRand()), scale * 0.83, cliffRand);
    }
  }

  // Fallen chips collect in discontinuous runs near the edges of a tread.
  const shingle = rng(89431);
  for (const walk of [trail, ...Object.values(valleyWalks), ...Object.values(rangeWalks)]) {
    for (let i = 1; i < walk.length; i++) {
      const [x,z] = walk[i-1], dx=walk[i][0]-x, dz=walk[i][1]-z, length=Math.hypot(dx,dz);
      for (let j=0; j<length*2.05; j++) {
        const u=shingle(), side=(shingle()<0.5?-1:1)*(0.14+1.32*shingle());
        const cx=x+u*dx-side*dz/length, cz=z+u*dz+side*dx/length;
        const size=0.036+0.19*shingle()**2*(0.4+Math.abs(side));
        if (nearH(near,cx,cz)>waterLevel(cx,cz)) add(3,cx,cz,size,0.48*size,0.74*size,shingle);
      }
    }
  }
  for (const [cx,cz,,rx,rz] of overlooks) {
    // A few knee-high stones on the uphill rim leave a clear view and room to stand.
    for (let i=0;i<7;i++) {
      const a=2.5+2.5*shingle(), size=0.30+0.71*shingle();
      add(i%2,cx+(rx+0.7)*Math.cos(a),cz+(rz+0.7)*Math.sin(a),size,size*0.68,size*0.77,shingle);
    }
  }
  // Low shingle bars follow the outside bends. Each has a few exposed slate slabs among the gravel.
  const gravelRand = rng(31527), extraGravel = rng(14276);
  for (let group = 0; group < 27; group++) {
    const cz = metres(-67 + gravelRand() * 51), side = Math.sin(surveyed(cz) * 0.13) < 0 ? -1 : 1;
    for (let stone = 0; stone < (touch ? 9 : 15); stone++) {
      const gravel = stone < 9 ? gravelRand : extraGravel;
      const z = cz + (gravel() - 0.5) * 4.6, x = riverX(z) + side * (1.55 + 1.72 * gravel());
      const radius = stone === 0 ? 0.43 + gravel() * 0.42 : 0.07 + gravel() ** 2 * 0.27;
      add(stone === 0 ? group % 2 : 3, x, z, radius, radius * (0.47 + 0.26 * gravel()), radius * 1.24, gravel);
    }
  }

  // The embedded outcrop below supplies the lip. Rounded stones collect farther down the pool.
  const ledgeRand=rng(17631);
  for (const [side,dz,rx,ry,rz] of [
    [-1.73,4.5,0.71,0.74,0.88], [2.10,5.35,0.80,0.54,0.90],
  ]) {
    const z=falls.lip+metres(dz);
    add(1,riverX(z)+metres(side),z,rx,ry,rz,ledgeRand);
  }
  // Shingle accumulates in tongues along the wash line. Leave bare seams of
  // wet sand between bars, and the centre of the landing pool free for the fox.
  const poolGravel=rng(714931);
  for (const [along,side] of [[2.9,-1],[4.4,1],[6.1,-1],[8.6,1],[10.2,1]]) {
    for (let i=0; i<(touch?13:23); i++) {
      const z=falls.lip+metres(along)+1.42*(poolGravel()-poolGravel());
      const x=riverX(z)+side*(metres(2.63)+1.12*(poolGravel()-poolGravel()));
      const r=0.055+0.28*poolGravel()**2;
      add(3,x,z,r,0.39*r,(0.94+0.58*poolGravel())*r,poolGravel);
    }
  }
  // Common trees, saplings and a few old giants with space for their low branches.
  r = rng(2628268434); // The forest has its own seed, independent of the shoreline.
  const trees = [];
  // Evaluate the planting mask and the spacing between roots on the survey.
  // Tree sizes, soil contacts and the actual walkable tread remain in metres.
  const plantingGrade=(x,z)=>H(x,z,0,false);
  const ground = (x, z) => {
    const y = plantingGrade(x,z), step = metres(.15);
    const slope = Math.hypot(plantingGrade(x+step,z)-plantingGrade(x-step,z),
      plantingGrade(x,z+step)-plantingGrade(x,z-step));
    return y > .3 && y < 11 && .30/Math.hypot(.30,slope) > .84 && lakeD(x,z) > 12.3
      && clearOf(x,z,waterLevel(x,z,false),y) && grovePathCover(x,z) < .02
      && Math.hypot(x-START[0],z-START[1]) > metres(7)
      && Math.hypot(x-SHORE_CAM[0],z-SHORE_CAM[1]) > metres(7)
      && inMap(x,z,metres(4)) && outcrop(x,z) < .5;
  };
  const room = (x, z, d) => {
    if (inRestArea(x,z,metres(.9)) || trailDistance(x, z) < metres(d > 10 ? 3.7 : d > 3 ? 2.8 : 1.65)) return false;
    for (let q = 0; q < trees.length; q += 5) if (Math.hypot(trees[q] - x, trees[q + 2] - z) < metres(d + (trees[q + 4] > 6 ? 3 : 0))) return false;
    return true;
  };
  for (let t = 0; trees.length / 5 < 7 && t < 4000; t++) {
    const x = (r() * 2 - 1) * (VALLEY_HALF - metres(6)), z = (r() * 2 - 1) * (VALLEY_HALF - metres(6));
    if (ground(x, z) && room(x, z, 12)) trees.push(x, H(x, z) - 0.08, z, r(), 7.5 + r() * 2.8);
  }
  const common = trees.length;
  for (let t = 0; (trees.length - common) / 5 < 88 && t < 12000; t++) {
    const x = (r() * 2 - 1) * (VALLEY_HALF - metres(3)), z = (r() * 2 - 1) * (VALLEY_HALF - metres(3));
    if (ground(x, z) && room(x, z, 3.8)) trees.push(x, H(x, z) - 0.05, z, r(), 3.4 + r() * 3.0);
  }
  const grown = trees.length;
  const sapling = (x, z) => { if (ground(x, z) && room(x, z, 1.3)) trees.push(x, H(x, z) - 0.03, z, r(), 1.1 + r() * 1.3); };
  for (let q = common; q < grown; q += 5) if (r() < 0.45) for (let k = 0, m = 2 + Math.floor(r() * 4); k < m; k++) { const a = r() * 6.28, d = metres(2 + r() * 2.8); sapling(trees[q] + Math.cos(a) * d, trees[q + 2] + Math.sin(a) * d); }
  for (let g = 0; g < 14; g++) {
    const cx = (r() * 2 - 1) * (VALLEY_HALF - metres(6)), cz = (r() * 2 - 1) * (VALLEY_HALF - metres(6));
    for (let k = 0, m = 3 + Math.floor(r() * 5); k < m; k++) sapling(cx + (r() - 0.5) * metres(6), cz + (r() - 0.5) * metres(6));
  }
  // Give each outer walk a different skyline. Preserve the original valley's placement seeds.
  const upland = rng(319375);
  for (const [habitat, points] of Object.entries(rangeWalks)) {
    for (let i = 0; i < 45; i++) {
      const [x, z] = besideWalk(points, upland, metres(3.4), metres(15));
      if (Math.max(Math.abs(x), Math.abs(z)) < VALLEY_HALF || !inMap(x, z, metres(5))) continue;
      const y = nearH(near, x, z);
      if (y < waterLevel(x, z) + 0.2 || nearNy(near, x, z) < 0.76) continue;
      if (habitat === 'east' && i % 3 === 0 && trailDistance(x, z) > 3.7) {
        const size = 0.42 + 0.5 * upland();
        add(0, x, z, 1.35 * size, 0.44 * size, size, upland);
      } else if (habitat === 'east' || i % 3 === 0) {
        const radius = 0.6 + upland() * 1.45;
        add(i % 2, x, z, radius * 1.1, radius * (habitat === 'east' ? 1.65 : 0.71), radius, upland);
        for (let j = 0; j < 3; j++) {
          const scale = 0.25 + upland() * 0.45;
          add(1, x + (upland() - 0.5) * 5, z + (upland() - 0.5) * 5, scale, scale * 0.7, scale, upland);
        }
      } else if (room(x, z, 4.5)) {
        const broadleaf = habitat === 'west' || (habitat === 'headwaters' && i % 2);
        const seed = broadleaf ? 0.54 * upland() : 0.55 + 0.45 * upland();
        trees.push(x, y - 0.07, z, seed, (habitat === 'west' ? 4.5 : 3.2) + 2.8 * upland());
      }
    }
  }
  // A few wind-shaped trees frame the uphill lip of each inner terrace.
  for (const [x,z,h] of [[-51,-21,3.8],[-25,-35,3.2],[-47,-41,4.4],[-50,13,3.3],
    [47,41,3.8],[39,-35,3.4],[10,-49,3.1],[-23,53,3.6]].map(locationOf)) {
    if (room(x,z,1.85) && nearNy(near,x,z)>0.60)
      trees.push(x,nearH(near,x,z)-0.12,z,0.59+0.33*upland(),h);
  }
  // Flat shoals around the new spring leave gaps for wading and the outlet.
  for (let i = 0; i < 160; i++) {
    const angle = upland() * Math.PI * 2, radius = 0.68 + 0.52 * upland();
    const x = spring.x + Math.cos(angle) * metres(17.5) * radius, z = spring.z + Math.sin(angle) * metres(12) * radius;
    const scale = i % 19 === 0 ? 0.65 + 0.52 * upland() : 0.07 + 0.19 * upland();
    add(i % 19 === 0 ? 0 : 3, x, z, scale * 1.3, scale * 0.55, scale, upland);
  }
  // Fill out the skirts of established groves. Seed this pass independently
  // so the old clearings, specimen trees and shoreline keep their landmarks.
  const groveRand = rng(72051), existing = trees.length;
  let recruits = 0;
  for (let t = 0; t < 7800 && recruits < 300; t++) {
    const parent = 5 * Math.floor(groveRand() * existing / 5);
    if (trees[parent+4] < 3.0) continue;
    const angle = groveRand()*Math.PI*2, reach = metres(3.6 + groveRand()*5.8);
    const x = trees[parent]+Math.cos(angle)*reach, z = trees[parent+2]+Math.sin(angle)*reach;
    if (!ground(x,z) || !room(x,z,2.48) || trailDistance(x,z)<metres(2.8)) continue;
    const h = 2.8 + 4.1*groveRand()**1.4;
    trees.push(x,nearH(near,x,z)-0.06,z,groveRand(),h);
    recruits++;
  }
  // Small outlying copses break up the gaps between established groves.
  // Keep them off the open shore approach, paths and surveyed rest sites.
  const fringe=rng(304817);
  for(let i=0;i<210;i++){
    const cx=(fringe()*2-1)*(VALLEY_HALF-9),cz=(fringe()*2-1)*(VALLEY_HALF-9);
    if(!ground(cx,cz)||!room(cx,cz,3.1))continue;
    for(let j=0;j<4;j++){
      const a=j*2.4+fringe(),d=j?3+fringe()*3.6:0;
      const x=cx+d*Math.sin(a),z=cz+d*Math.cos(a);
      if(!ground(x,z)||!room(x,z,1.61)||trailDistance(x,z)<4)continue;
      trees.push(x,nearH(near,x,z)-.04,z,fringe(),j?1.75+1.36*fringe():4.2+1.48*fringe());
    }
  }
  // Ground surviving trees on the rendered terrain. Excavation can leave a
  // formerly dry trunk site underwater, including outside the plunge pool.
  for (let i=trees.length-5;i>=0;i-=5) {
    const x=trees[i], z=trees[i+2];
    const ground = nearH(near,x,z), roof = caveHill.spanAt(x,z);
    if (clearingAt(x,z,trees[i+4]*.18) || ground<waterLevel(x,z)+0.09 || (roof && ground+trees[i+4]>=roof.bottom && ground<=roof.top)) trees.splice(i,5);
  }
  // Seat the north-exit erratic before the procedural stones and trees reserve space.
  place([0,metres(45.0492),metres(-37.1499),3.0451,3.6918,4.2538,5.15255,.44487]);
  // Roots keep their space. Reserve the larger stone landmarks before scattering
  // extra desktop gravel, so quality settings agree on where the boulders sit.
  for (let i = 0; i < trees.length; i += 5) {
    const radius = 0.10*trees[i+4];
    reserve(trees[i], trees[i+2], radius, radius, 0);
  }
  const tall = highSites.instances;
  for (let i = 0; i < tall.length; i += 4) {
    const radius = 0.073*tall[i+3];
    reserve(tall[i], tall[i+2], radius, radius, 0);
  }
  // Adjacent weathered blocks belong to one outcrop. Their crowns follow the
  // bank, and their bases extend into the lower substrate around each toe.
  for (const [lane, run, sx, thickness, sz, yaw, tint] of [
    [-2.18,-0.43, 0.88,0.92,1.00, 0.67,0.28], [-3.31,0.59, 1.24,1.20,1.12, 2.67,0.12],
    [-2.04,0.83, 0.71,1.16,0.85, 0.21,0.32], [-2.27,1.67, 0.86,0.98,0.76, 0.94,0.06],
    [-2.96,2.37, 0.96,0.80,0.83, 1.92,0.27], [-3.84,3.49, 0.65,0.55,0.81, 1.27,0.40],
    [2.34,-0.75, 0.89,0.99,0.96, 2.12,0.24], [3.44,0.57, 1.08,1.06,1.16, 0.96,0.10],
    [2.24,0.51, 0.85,1.39,0.89, 1.78,0.26], [2.05,1.41, 0.73,1.12,0.85, 2.55,0.14],
    [3.08,1.64, 0.95,1.38,1.16, 0.78,0.29], [2.51,2.54, 0.91,0.83,0.83, 1.14,0.04],
    [3.61,3.12, 1.04,0.79,0.95, 2.94,0.21], [3.91,4.04, 0.74,0.60,0.70, 0.52,0.45],
  ]) {
    const z = falls.lip + metres(run), x = riverX(z) + metres(lane);
    const ground = groundAt(x,z);
    let toe = ground;
    for (let i=0; i<12; i++) {
      const a=i*Math.PI/6;
      const dx=0.78*sx*Math.cos(a), dz=0.78*sz*Math.sin(a);
      toe=Math.min(toe,groundAt(x+dx*Math.cos(yaw)-dz*Math.sin(yaw),z+dx*Math.sin(yaw)+dz*Math.cos(yaw)));
    }
    const sy=Math.min(1.78,thickness+0.58*(ground-toe));
    const y=Math.min(ground-0.27*sy,toe+0.035*sy);
    const footprint = drop(meshes[1], x, z, sx, sy, sz, yaw, tint, { gx: 0, gz: 0 });
    reserve(footprint,true);
    rv[1].push(x, y, z, yaw); rs[1].push(sx, sy, sz, tint);
    beds[1].push(0, 0, -1, waterLevel(x, z));
    const x0 = macro(footprint.x0), x1 = macro(footprint.x1), z1 = macro(footprint.z1);
    for (let j = macro(footprint.z0); j <= z1; j++) fixed.fill(1, j*fixedWidth+x0, j*fixedWidth+x1+1);
  }
  // Bedrock emerges from the outside of each bend. Bury its uphill side;
  // these are stationary parts of the bank, not loose stones resting on top.
  for(const [x,z,sx,sy,sz,yaw] of scenicBeds()) {
    if(trailDistance(x,z) < 1.15+Math.max(sx,sz)) continue;
    const tint=.16, ground=groundAt(x,z), level=waterLevel(x,z);
    const y=Math.min(ground+.04,level+.50*sy)-.13*sy;
    const footprint=drop(meshes[1],x,z,sx,sy,sz,yaw,tint,{gx:0,gz:0});
    reserve(footprint,true);
    rv[1].push(x,y,z,yaw); rs[1].push(sx,sy,sz,tint);
    beds[1].push(0,0,-1,level);
    const x0=macro(footprint.x0), x1=macro(footprint.x1), z1=macro(footprint.z1);
    for(let j=macro(footprint.z0);j<=z1;j++) fixed.fill(1,j*fixedWidth+x0,j*fixedWidth+x1+1);
  }
  // Point bars leave the swimming lane open. Queue these before seating
  // the stones, alongside the other boulders and small shingle.
  const runGravel=rng(812431);
  for(const reach of lakeOutlets) {
    for(let s=11;s<reach.length;s+=6) {
      const side=Math.sin(s*.21)>0?1:-1;
      for(let j=0;j<9;j++) {
        const [cx,cz]=outletPoint(reach,s+(runGravel()-.5)*3.8);
        const offset=side*(.6+1.6*runGravel());
        const x=cx+(reach.west?0:offset), z=cz+(reach.west?offset:0);
        const size=j===0?.37+.13*runGravel():.09+.22*runGravel();
        if(waterLevel(x,z)-groundAt(x,z)>.14+.48*size && trailDistance(x,z)>size+1.6)
          add(3,x,z,size*1.3,size*.42,size,runGravel);
      }
    }
  }
  boulders.sort((a,b) => Math.max(b[3],b[5])-Math.max(a[3],a[5]));
  boulders.forEach(place);
  gravel.forEach(place);
  // Exposed flakes along the bed strike sit on the actual crown triangles.
  // The flatter, finer chips drift onto the margin of the worn strip.
  return { rv: rv.map((a) => new Float32Array(a)), rs: rs.map((a) => new Float32Array(a)), beds: beds.map(a => new Float32Array(a)), trees: new Float32Array(trees) };
}

// Spiral crowns grow in small colonies at the margins of groves, treads and water.
function growRosettes(sc, near, leaves) {
  const r = rng(11497);
  const pockets = [[15, 27], [-28, 14], [-5, -39], [-25, -87], [-101, 5], [104, -18], [10, 102]].map(locationOf);
  for (let i = 0; i < sc.trees.length; i += 10) pockets.push([sc.trees[i], sc.trees[i + 2]]);
  for (const walk of [trail, ...Object.values(valleyWalks), ...Object.values(rangeWalks)]) {
    for (let i = 1; i < walk.length; i += 3) pockets.push(walk[i]);
  }
  const obstacles = [];
  for (let i = 0; i < sc.trees.length; i += 5)
    obstacles.push([sc.trees[i], sc.trees[i + 2], 0.14 * sc.trees[i + 4], sc.trees[i + 4]]);
  for (let g = 0; g < sc.rv.length; g++) {
    if (g === 3) continue;
    const sites = sc.rv[g], sizes = sc.rs[g];
    for (let i = 0; i < sites.length; i += 4)
      obstacles.push([sites[i], sites[i + 2], Math.max(sizes[i], sizes[i + 2])]);
  }
  // Reedwater has patches of spiral foliage along its deep southern pools.
  const reedRun=lakeOutlets[1];
  for(let s=11;s<=reedRun.length;s+=3.8) {
    const [x,z]=outletPoint(reedRun,s), site=outletAt(x,z);
    pockets.push([x+Math.sign(Math.cos(s*.19))*(site.width+1.4),z]);
  }
  for (const [cx, cz] of pockets) {
    const nearby = obstacles.filter(([x, z, radius]) => Math.abs(cx - x) < 7 + radius && Math.abs(cz - z) < 7 + radius);
    const warm = vnoise(cx * 0.06 + 2, cz * 0.06 + 3) > 0.65;
    for (let plant = 0; plant < 4; plant++) {
      const a = r() * 2 * Math.PI, offset = 1.7 + 4.5 * r();
      const x = cx + Math.cos(a) * offset, z = cz + Math.sin(a) * offset;
      const underCrown = nearby.some(([tx,tz,,height]) => height && (x-tx)**2 + (z-tz)**2 < (0.63*height)**2);
      const y = nearH(near, x, z), fullSize = (0.63 + 0.99 * r()) * (plant ? 0.83 : 1.24) * (underCrown ? 1 : 0.47);
      if (meadowDistance(x,z)<.93 || !inMap(x, z) || y < waterLevel(x, z) + 0.12 || nearNy(near, x, z) < 0.84 ||
          trailCover(x,z) > 0.12 || trailDistance(x, z) < 1.15 + fullSize || Math.hypot(x - START[0], z - START[1]) < 1.9) continue;
      // Leave room around boulders and tree trunks for every crown to open.
      if (nearby.some(([bx, bz, radius]) => (x - bx) ** 2 + (z - bz) ** 2 < (radius + 0.32 * fullSize) ** 2)) continue;
      const landing = southLanding(x,z), h = fullSize*(1-0.47*landing);
      const seed = r(), spin = r() * 6.2832;
      const hue = landing>0.5 ? 0.87+0.025*seed : warm ? 0.78+0.13*seed : 0.55*seed;
      for (let j = 0; j < 21; j++) {
        // Three neighbouring fans grow from a single clump. Their outer leaves arch over the litter.
        const fan = spin + (j % 3) * 2.39996, rank = Math.floor(j / 3) - 3;
        const young = 1 - Math.abs(rank) / 3, az = fan + rank * 0.41 + 0.18 * r();
        const footX = x + 0.12 * h * Math.cos(fan), footZ = z + 0.12 * h * Math.sin(fan);
        const dx = Math.cos(az), dz = Math.sin(az), stalk = 0.12 * h * (1 - young);
        const length = h * (0.98 - 0.50 * young + 0.24 * r());
        leaves.R.push(footX + dx * stalk, nearH(near, footX, footZ) - 0.045, footZ + dz * stalk, 0.06);
        leaves.D.push(...norm([dx, 0.22 + 1.95 * young * young, dz]), length);
        leaves.M.push(0.26 + 0.15 * r(), 0.17 * (1 - young), length * (0.15 + 0.09 * Math.sin(Math.PI * young) + 0.055 * r()), 0.08 + 0.49 * young + 0.40 * r());
        leaves.B.push(x, z, h, hue);
      }
    }
  }
}
// understory around tree bases and big stones, ferns along the shade and the shore, glow tubes by the water,
// coilferns curling in the shade of the broadleaf groves, and lantern bells nodding along the shore and the meadows
function plantScatter(sc, near, shelterAt) {
  const r = rng(555), P = [], F = [], S2 = [];
  const ok = (x, z) => { const y = H(x, z); return y > 0.32 && y < 10 && nearNy(near, x, z) > 0.8 && clearOf(x, z) && inMap(x, z) && outcrop(x, z) < 0.6; };
  const anchors = [];
  const coreAnchor = (x, z) => { if (Math.max(Math.abs(x), Math.abs(z)) < VALLEY_HALF) anchors.push([x, z]); };
  for (let q = 0; q < sc.trees.length; q += 5) coreAnchor(sc.trees[q], sc.trees[q + 2]);
  for (const v of [0, 1]) for (let q = 0; q < sc.rv[v].length; q += 4) if (sc.rs[v][q] > 0.9) coreAnchor(sc.rv[v][q], sc.rv[v][q + 2]);
  const nearA = (r0, r1) => { const a = anchors[Math.floor(r() * anchors.length)], t = r() * 6.2832, d = r0 + r() * (r1 - r0); return [a[0] + Math.cos(t) * d, a[1] + Math.sin(t) * d]; };
  const shoreP = (d0, d1) => { let x, z, k = 0; do { x = LAKE[0] + (r() * 2 - 1) * metres(38); z = LAKE[1] + (r() * 2 - 1) * metres(32); k++; } while ((lakeD(x, z) < d0 || lakeD(x, z) > d1) && k < 60); return [x, z]; };
  const anywhere = () => [(r() * 2 - 1) * (VALLEY_HALF - 2), (r() * 2 - 1) * (VALLEY_HALF - 2)];
  const place = (gen) => { for (let t = 0; t < 30; t++) { const [x, z] = gen(); if (ok(x, z)) return [x, z]; } return null; };
  const k = touch ? 0.94 : 1.78;
  for (let c = 0; c < 560 * k; c++) {
    const at = place(() => (r() < 0.7 ? nearA(1.2, 3.6) : anywhere())); if (!at) continue;
    const [x, z] = at, y = H(x, z), shelter = sm(0.04,0.41,shelterAt(x,z));
    const scl = (0.7 + r() * 0.8)*(0.54 + 0.46*shelter), n = 9 + Math.floor(r() * 5);
    for (let i = 0; i < n; i++) { P.push(x, y - 0.03, z, scl); F.push(i / n * 6.2832 + r() * 0.4, 0.5 + r() * 0.45, 0.11 + r() * 0.05, 0); S2.push(0.55 + r() * 0.25, 0.45, 0.25 + r() * 0.15, 0.45 + r() * 0.25); }
  }
  for (let c = 0; c < 480 * k; c++) {
    const at = place(() => (r() < 0.6 ? nearA(0.8, 3.2) : shoreP(12, 14.5))); if (!at) continue;
    const [x, z] = at, y = H(x, z), shelter = sm(0.04,0.41,shelterAt(x,z));
    const scl = (0.7 + r() * 0.6)*(0.46 + 0.54*shelter), n = 10 + Math.floor(r() * 5);
    for (let i = 0; i < n; i++) { P.push(x, y - 0.02, z, scl); F.push(i / n * 6.2832 + r() * 0.5, 0.75 + r() * 0.5, 0.24, 1); S2.push(0.8, 0.22, 0.5, 0.85 + r() * 0.2); }
  }
  for (let c = 0; c < 260 * k; c++) {
    const at = place(() => (r() < 0.55 ? shoreP(11, 13.2) : nearA(0.6, 1.8))); if (!at) continue;
    const m = 8 + Math.floor(r() * 9);
    for (let i = 0; i < m; i++) {
      const x = at[0] + (r() - 0.5) * 0.7, z = at[1] + (r() - 0.5) * 0.7, y = H(x, z), L = 0.12 + r() * 0.28, W = 0.035 + r() * 0.02, phi = r() * 3.1416;
      for (const ph of [phi, phi + 1.5708]) { P.push(x, y - 0.02, z, 1); F.push(ph, L, W, 2); S2.push(0.06, 1, 0, 0); }
    }
  }
  // coilferns: a few stalks to a clump, each rising and rolling its tip into a spiral
  for (let c = 0; c < 300 * k; c++) {
    const at = place(() => c % 5 === 0 ? besideWalk(valleyWalks.fern, r) : nearA(0.9, 3.4)); if (!at) continue;
    const m = 3 + Math.floor(r() * 5);
    for (let i = 0; i < m; i++) {
      const x = at[0] + (r() - 0.5) * 0.5, z = at[1] + (r() - 0.5) * 0.5, y = H(x, z), sc0 = 0.9 + r() * 0.6, phi = r() * 6.2832, L = 0.42 + r() * 0.34, W = 0.05 + r() * 0.025, lean = 0.18 + r() * 0.2;
      // two ribbons crossed, so the stalk and its spiral read from every side
      for (const ph of [phi, phi + 1.5708]) { P.push(x, y - 0.02, z, sc0); F.push(ph, L, W, 3); S2.push(lean, 0.85, 0, 0); }
    }
  }
  // lantern bells: arching stems that nod a glowing bulb toward the ground
  for (let c = 0; c < 280 * k; c++) {
    const at = place(() => (r() < 0.5 ? shoreP(11.5, 15) : anywhere())); if (!at) continue;
    const m = 2 + Math.floor(r() * 4);
    for (let i = 0; i < m; i++) {
      const x = at[0] + (r() - 0.5) * 0.8, z = at[1] + (r() - 0.5) * 0.8, y = H(x, z), sc0 = 0.9 + r() * 0.4, phi = r() * 6.2832, L = 0.62 + r() * 0.4, W = 0.05 + r() * 0.02, arch = 0.45 + r() * 0.3;
      for (const ph of [phi, phi + 1.5708]) { P.push(x, y - 0.02, z, sc0); F.push(ph, L, W, 4); S2.push(arch, 0.95, 0, 0); }
    }
  }
  // Tidecups colonize the wet margin in small families. Sharing a strip mesh with the
  // ferns keeps them in the same instanced reflection and foliage draws.
  for (let colony = 0; colony < 100 * k; colony++) {
    const patch = place(() => r() < 0.70 ? shoreP(10.9, 14.1) : nearA(1.25, 3.2));
    if (!patch) continue;
    const count = 3 + Math.floor(r() * 4), tint = r();
    for (let n = 0; n < count; n++) {
      const x = patch[0] + (r() - 0.5) * 1.8, z = patch[1] + (r() - 0.5) * 1.8;
      if (!ok(x, z)) continue;
      const y = H(x,z) - 0.025, height = (n === 0 ? 0.9 : 0.32) + 0.43 * r();
      const yaw = r() * 6.2832, lobes = 12, radius = 0.50 + r() * 0.12;
      for (let j = 0; j < lobes; j++) {
        const phi = yaw + 6.2832 * j / lobes, wave = Math.cos(phi * 3. + yaw);
        P.push(x, y, z, 1);
        F.push(phi, height, 0.55 * height * radius, 5);
        S2.push(radius, 0.94 + 0.08 * wave, 0.045, tint);
      }
      // Slender pollen-bearing filaments rise from the center of the cup.
      for (let j = 0; j < 5; j++) {
        const phi = yaw + j * 2.39996;
        P.push(x, y, z, 1);
        F.push(phi, height * 0.92, height * 0.031, 2);
        S2.push(0.17, 1.04 + 0.08 * Math.sin(phi), 0.05, 0.04);
      }
    }
  }
  // Offset clumps of arrowleaf grow from short rootstocks on the rock benches.
  const ridgeRand = rng(71349);
  function arrowleaf(cx,cz,warm=false) {
    const pigment = warm ? 0.64+0.25*ridgeRand() : ridgeRand();
    const yaw = ridgeRand()*6.283, stems = 2+Math.floor(ridgeRand()*3);
    for (let j=0;j<stems;j++) {
      const x=cx+(ridgeRand()-0.5)*1.9, z=cz+(ridgeRand()-0.5)*1.9;
      if (!inMap(x,z) || trailCover(x,z)>0.15 || nearNy(near,x,z)<0.66) continue;
      const y=nearH(near,x,z);
      if(y<3.1 || y>29) continue;
      const h=(j===0?1.09:0.55)+0.57*ridgeRand(), count=5+Math.floor(4*ridgeRand());
      for(let i=0;i<count;i++) {
        const angle=yaw+i*2.39996+0.54*ridgeRand(), leaf=h*(0.63+0.54*ridgeRand());
        P.push(x,y-0.025,z,1); F.push(angle,leaf,leaf*(0.10+0.065*ridgeRand()),6);
        S2.push(0.52+0.40*ridgeRand(),0.65+0.49*ridgeRand(),0.23+0.19*ridgeRand(),pigment);
      }
    }
  }
  for (let i = 2; i < trail.length - 3; i += 3) {
    const [x, z] = trail[i], dx = trail[i + 1][0] - x, dz = trail[i + 1][1] - z;
    const side = (i % 2 ? 1 : -1) * (2.4 + ridgeRand() * 0.8) / Math.hypot(dx, dz);
    arrowleaf(x - dz * side, z + dx * side);
  }
  for (let i = 0; i < 140; i++) {
    if (i % 6 === 0) { arrowleaf(...besideWalk(valleyWalks.terrace, ridgeRand), true); continue; }
    const x = (ridgeRand() * 2 - 1) * (VALLEY_HALF - 3), z = (ridgeRand() * 2 - 1) * (VALLEY_HALF - 3);
    if (Math.hypot(x, z) > 35 && H(x, z) > 5.2) arrowleaf(x, z);
  }
  const outer = rng(92381);
  for (const [habitat, points] of Object.entries(rangeWalks)) {
    for (let i = 0; i < 210 * k; i++) {
      const [cx, cz] = besideWalk(points, outer, 2.0, i % 3 === 0 ? 35 : 7.5);
      if (Math.max(Math.abs(cx), Math.abs(cz)) < VALLEY_HALF - 2 || !inMap(cx, cz)) continue;
      if (habitat === 'south' || (habitat === 'east' && i % 3)) { arrowleaf(cx, cz, true); continue; }
      const yaw = outer() * 6.2832, scale = 0.75 + 0.6 * outer();
      for (let j = 0; j < 6; j++) {
        const x = cx + (outer() - 0.5) * 1.6, z = cz + (outer() - 0.5) * 1.6;
        const y = nearH(near, x, z);
        if (y < waterLevel(x, z) - 0.04 || nearNy(near, x, z) < 0.72 || trailCover(x, z) > 0.02) continue;
        const kind = habitat === 'headwaters' && i % 3 ? 4 : 3, phi = yaw + j * 2.39996;
        const length = kind === 4 ? 0.64 + 0.5 * outer() : 0.45 + 0.41 * outer();
        for (const angle of [phi, phi + 1.5708]) {
          P.push(x, y - 0.02, z, scale); F.push(angle, length, 0.06, kind);
          S2.push(kind === 4 ? 0.56 : 0.29, 0.94, 0, 0);
        }
      }
    }
  }
  // Established colonies here hug the exposed bank, including the waxy cups
  // and their filaments. The same size reaches their shadows and light bake.
  let rootScale=1;
  for (let i=0; i<P.length; i+=4) {
    // Leaves share a root. Shorten the whole rosette near the tread so its
    // outer leaves stop hiding the edge, and keep full height in the meadow.
    if (i===0 || P[i]!==P[i-4] || P[i+2]!==P[i-2]) {
      const x=P[i], z=P[i+2];
      const verge=.48+.52*sm(.85,2.35,trailDistance(x,z));
      rootScale=verge*(1-.47*southLanding(x,z))*caveFloorGrowth(x,z);
    }
    P[i+3]*=rootScale;
  }
  riverPlants({
    height:(x,z)=>nearH(near,x,z), level:waterLevel, slope:(x,z)=>nearNy(near,x,z),
    clear:(x,z)=>trailDistance(x,z)>1.65, random:rng(714733), small:touch,
    draw(x,y,z,scale,angle,length,width,kind,a,b,c,d) {
      P.push(x,y-.035,z,scale); F.push(angle,length,width,kind); S2.push(a,b,c,d);
    }
  });
  return { P: new Float32Array(P), F: new Float32Array(F), S2: new Float32Array(S2) };
}
const VALLEY_MOTES = touch ? 520 : 840, MOTE_N = VALLEY_MOTES * 3;
function moteScatter() {
  const r = rng(808), m = new Float32Array(MOTE_N * 4);
  for (let i = 0; i < MOTE_N; i++) {
    const radius = (i < VALLEY_MOTES ? VALLEY_HALF : WORLD_HALF) - 2;
    let x, z;
    do { x = (r() * 2 - 1) * radius; z = (r() * 2 - 1) * radius; }
    while (i >= VALLEY_MOTES && Math.max(Math.abs(x), Math.abs(z)) < VALLEY_HALF);
    m.set([x, Math.max(H(x, z), waterLevel(x, z)) + 0.4 + r() * 2.4, z, r()], i * 4);
  }
  return m;
}

// ---------------------------------------------------------------- the night sky
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// Galactic coordinates in the sky frame, with rows toward the core, the galactic pole and their cross product.
const GAL = (() => {
  // the core stands 13 degrees from the pole, so it never sets and rides 40 to 65 degrees up all night
  const C = norm([0.192, 0.669, 0.718]), V0 = norm([-C[0] * C[1], 1 - C[1] * C[1], -C[2] * C[1]]), W = cross(C, V0), a = 0.45;
  const P = norm(cross(C, V0.map((v, i) => v * Math.cos(a) + W[i] * Math.sin(a))));
  return [...C, ...P, ...cross(C, P)];
})();
const STAR_N = touch ? 7000 : 12000;
function starScatter() {
  const r = rng(12345), S = new Float32Array(STAR_N * 4), C = new Float32Array(STAR_N * 4);
  const COLORS = [[0.68, 0.8, 1.0], [0.8, 0.88, 1.0], [0.95, 0.97, 1.0], [1.0, 0.96, 0.86], [1.0, 0.9, 0.7], [1.0, 0.8, 0.58], [1.0, 0.68, 0.5]];
  for (let k = 0; k < STAR_N;) {
    const z = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - z * z), x = s * Math.cos(a), y = s * Math.sin(a);
    const b = Math.asin(x * GAL[3] + y * GAL[4] + z * GAL[5]);
    if (r() > 0.38 + 0.62 * Math.exp(-b * b / 0.18)) continue;
    const m = -0.4 + Math.log10(1 + r() * (Math.pow(10, 0.45 * 7.2) - 1)) / 0.45;
    const c = COLORS[Math.min(6, Math.floor(Math.pow(r(), 0.8) * 7))];
    S.set([x, y, z, m], k * 4); C.set([c[0], c[1], c[2], r()], k * 4); k++;
  }
  return { S, C };
}
// paint the band into a cube map once, at boot; the sky samples it in its own frame and it turns with the stars
const MILKY_SIZE = lightMode ? 128 : phone ? 256 : touch || TEST ? 512 : 1024;
function bakeMilkyWay(bounded = true, pixels = null) {
  const t = gl.createTexture();
  gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_CUBE_MAP, t);
  gl.texStorage2D(gl.TEXTURE_CUBE_MAP, 1, gl.RGBA8, MILKY_SIZE, MILKY_SIZE);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_CUBE_MAP, k, v);
  if (pixels) {
    const faceBytes = MILKY_SIZE * MILKY_SIZE * 4;
    for (let face = 0; face < 6; face++) gl.texSubImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, 0, 0, 0,
      MILKY_SIZE, MILKY_SIZE, gl.RGBA, gl.UNSIGNED_BYTE, pixels, face * faceBytes);
    return t;
  }
  const f = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.viewport(0, 0, MILKY_SIZE, MILKY_SIZE);
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.bindVertexArray(null); gl.useProgram(MILKY);
  // A deterministic RGBA8 write is part of the colour-range test in the sky shader.
  gl.disable(gl.DITHER);
  gl.uniform1i(MILKY.u('uBounded'), bounded);
  gl.uniform1f(MILKY.u('uSize'), MILKY_SIZE); gl.uniformMatrix3fv(MILKY.u('uGal'), false, GAL);
  for (let i = 0; i < 6; i++) {
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, t, 0);
    gl.uniform1i(MILKY.u('uFace'), i); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f); gl.enable(gl.DITHER); gl.enable(gl.DEPTH_TEST);
  return t;
}

// ---------------------------------------------------------------- tiled instances
// Blades, leaves and plants are drawn tile by tile, 16 m to a tile. A tile outside the view is skipped, and one
// further than `near` metres draws only a prefix of its instances, shuffled so the prefix is an even thinning, with
// each survivor widened to hold the cover (Corey's adaptive density, per tile).
const TILE_M = 16, TILES = Math.ceil(2 * (WORLD_HALF + TILE_M) / TILE_M);
// Six intervals down each blade, with a central ridge shared by both faces.
function leafElements() {
  const triangles = [];
  for (let row = 0; row < 6; row++) for (let face = 0; face < 2; face++) {
    const k = row * 3 + face;
    triangles.push(k, k + 3, k + 1, k + 1, k + 3, k + 4);
  }
  gl.bindVertexArray(null);
  return uploadBuffer(gl.ELEMENT_ARRAY_BUFFER, new Uint8Array(triangles));
}
class Tiled {
  constructor(prog, data, roots, span, verts, near, least) {
    Object.assign(this, { prog, verts, near, least });
    const names = Object.keys(data), n = data[names[0]].length / 4, cell = new Int32Array(n), counts = new Int32Array(TILES * TILES + 1);
    const tileOf = (x, z) => Math.min(TILES - 1, Math.max(0, Math.floor((x + WORLD_HALF + TILE_M) / TILE_M))) + TILES * Math.min(TILES - 1, Math.max(0, Math.floor((z + WORLD_HALF + TILE_M) / TILE_M)));
    for (let i = 0; i < n; i++) { cell[i] = tileOf(roots[4 * i], roots[4 * i + 2]); counts[cell[i] + 1]++; }
    for (let t = 0; t < TILES * TILES; t++) counts[t + 1] += counts[t];
    const order = new Int32Array(n), fill = counts.slice(0, TILES * TILES);
    for (let i = 0; i < n; i++) order[fill[cell[i]]++] = i;
    const r = rng(9001);
    this.tiles = [];
    for (let t = 0; t < TILES * TILES; t++) {
      const a = counts[t], b = counts[t + 1];
      for (let k = b - 1; k > a; k--) { const m = a + Math.floor(r() * (k - a + 1)); [order[k], order[m]] = [order[m], order[k]]; }
      let y0 = Infinity, y1 = -Infinity, pad = 0;
      for (let k = a; k < b; k++) {
        const i = order[k], y = roots[i * 4 + 1], reach = typeof span === 'function' ? span(i) : span;
        y0 = Math.min(y0, y - reach); y1 = Math.max(y1, y + reach); pad = Math.max(pad, reach);
      }
      const x0 = (t % TILES) * TILE_M - WORLD_HALF - TILE_M, z0 = Math.floor(t / TILES) * TILE_M - WORLD_HALF - TILE_M;
      if (b > a) this.tiles.push({ start: a, count: b - a, x0, z0, y0, y1, pad });
    }
    const attributes = names.map((name) => {
      const src = data[name], dst = new Float32Array(n * 4);
      for (let k = 0; k < n; k++) {
        const from = order[k] * 4, to = k * 4;
        dst[to] = src[from]; dst[to + 1] = src[from + 1];
        dst[to + 2] = src[from + 2]; dst[to + 3] = src[from + 3];
      }
      const buf = gl.createBuffer(), l = gl.getAttribLocation(prog, name);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, dst, gl.STATIC_DRAW);
      return { buf, loc: l };
    });
    // Each tile always starts at the same offset, including in its reflection.
    const bladeFaces = prog === JLEAF ? leafElements() : null;
    for (const tile of this.tiles) {
      tile.vao = gl.createVertexArray();
      gl.bindVertexArray(tile.vao);
      if (bladeFaces) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bladeFaces);
      for (const a of attributes) {
        gl.bindBuffer(gl.ARRAY_BUFFER, a.buf);
        gl.enableVertexAttribArray(a.loc);
        gl.vertexAttribDivisor(a.loc, 1);
        gl.vertexAttribPointer(a.loc, 4, gl.FLOAT, false, 0, tile.start * 16);
      }
    }
    gl.bindVertexArray(null);
    this.count = n;
  }
  /** Draw what the camera can see. Returns the instances drawn. */
  draw(planes, eye, density = 1) {
    const lodW = this.prog.u('uLodW');
    const isLeaf = this.prog === JLEAF, simpleLeaf = isLeaf && this.prog.u('uSimpleLeaf');
    const detailDistance = density < 1 ? 8 : 17;
    let drawn = 0;
    for (const t of this.tiles) {
      if (outsideView(planes, t, TILE_M)) continue;
      const dx = Math.max(t.x0 - eye[0], 0, eye[0] - t.x0 - TILE_M), dz = Math.max(t.z0 - eye[2], 0, eye[2] - t.z0 - TILE_M), d = Math.hypot(dx, dz);
      const fade = isLeaf ? 1 : 1 - sm(60, 90, d);
      const f = Math.max(this.least, Math.min(1, Math.pow(this.near / Math.max(d, 1), 1.7)));
      const n = Math.floor(t.count * f * density * fade);
      if (n <= 0) continue;
      gl.bindVertexArray(t.vao);
      gl.uniform1f(lodW, Math.min(2.2, 1 / Math.sqrt(f * density)));
      const coarse = isLeaf && d > detailDistance;
      if (isLeaf) gl.uniform1i(simpleLeaf, Number(coarse));
      if (isLeaf && !coarse) gl.drawElementsInstanced(gl.TRIANGLES, 72, gl.UNSIGNED_BYTE, 0, n);
      else gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, this.verts, n);
      drawn += n;
    }
    gl.uniform1f(lodW, 1);
    return drawn;
  }
}
// Pull the six clip planes into world space once per pass. Reflecting their Y
// coefficients lets all tile bounds stay in the original world coordinates.
const viewPlanes = new Float64Array(24);
function prepareViewPlanes(vp, mirror, crop) {
  for (let plane = 0; plane < 6; plane++) {
    const axis = plane >> 1, sign = plane % 2 ? -1 : 1;
    const bound = crop && axis < 2 ? (sign > 0 ? 1 - 2 * crop[axis] : 2 * crop[axis + 2] - 1) : 1;
    for (let i = 0; i < 4; i++) {
      const k = i * 4;
      viewPlanes[plane * 4 + i] = (bound * vp[k + 3] + sign * vp[k + axis]) * (i === 1 ? mirror : 1);
    }
  }
  return viewPlanes;
}
function outsideView(planes, tile, width, depth = width) {
  for (let i = 0; i < planes.length; i += 4) {
    const a = planes[i], b = planes[i + 1], c = planes[i + 2];
    // A whole box is outside only if even its furthest corner is outside.
    const x = a >= 0 ? tile.x0 + width + tile.pad : tile.x0 - tile.pad;
    const z = c >= 0 ? tile.z0 + depth + tile.pad : tile.z0 - tile.pad;
    if (a * x + b * (b >= 0 ? tile.y1 : tile.y0) + c * z + planes[i + 3] < -1e-7) return true;
  }
  return false;
}

// ---------------------------------------------------------------- build the scene
const loc = (p, n) => gl.getAttribLocation(p, n);
bootStatus('Building the valley terrain and trees…');
const grovePathCover = (x,z) => survey.trailCover(surveyed(x), surveyed(z));
const highSites = highCanopySites(H, vnoise, rng(914), VALLEY_HALF, grovePathCover, waterLevel);
function caveFloorGrowth(x,z) {
  const depth=surveyed(z-caveCenter[1]), dx=surveyed(x-caveCenter[0]);
  if(depth < -21 || depth > 11 || Math.abs(dx)>5) return 1;
  const side=Math.abs(dx-caveAxis(depth));
  // Damp clumps gather along each wall. Leave a dry lane down the middle.
  const pockets=.35+.50*sm(-.6,.7,Math.sin(depth*1.45+dx*.9));
  const verge=sm(.85,1.8,side)*pockets;
  return Math.max(verge,sm(2.8,4.2,side),sm(7,11,depth),1-sm(-21,-16,depth));
}
const caveHill = createCaveHill(H, caveCenter, LAYOUT_SCALE);
const { near, terrainFloor, trackFloor, wm, pondweed, surface, boulderCells, sc, rocks, forest, leaves, grass, plants, coilView, lanternView, sailwings, wildlife, heightRange } = buildValley();
const far = (() => {
  const mesh=terrainFar(), terrain=uploadTerrain(mesh);
  terrain.trees=uploadRidgeTrees(mesh);
  return terrain;
})();
function uploadRidgeTrees(mesh) {
  const random=rng(40119), sites=[];
  const sectors=mesh.sectors, stride=sectors+1;
  for(let id=0;id+stride+1<mesh.pos.length/3;id++) {
    if(id%stride===sectors || random()>(lightMode?.29:.58)) continue;
    const k=3*id, x=mesh.pos[k], y=mesh.pos[k+1], z=mesh.pos[k+2];
    if(Math.max(Math.abs(x),Math.abs(z))<NEAR.half+8 || Math.hypot(x,z)>metres(520) ||
       y<8 || y>80 || mesh.packedNormals[id*4+1]<21500) continue;
    const grove=vnoise(x*0.044,z*0.044);
    const pocket=.70*grove+.30*vnoise(.13*x+7,.13*z-2);
    if(pocket<.44 || y>31+39*pocket) continue;
    // Barycentric placement on the rendered ring triangle keeps every root grounded.
    let a=random(), b=random();
    if(a+b>1) { a=1-a; b=1-b; }
    for(let j=k;j<k+3;j++) sites.push(mesh.pos[j]+a*(mesh.pos[j+3]-mesh.pos[j])+b*(mesh.pos[j+3*stride]-mesh.pos[j]));
    sites[sites.length-2]-=0.24;
    sites.push((2.8+4.8*random())*(1.17-.35*sm(30,70,y)));
  }
  // Tapered overlapping whorls retain a solid volume at oblique angles.
  const crown=[];
  for(const [base,tip,radius,phase] of [[0,.68,.31,0],[.27,.88,.245,.57],[.56,1,.153,1.1]]){
    for(let i=0;i<5;i++){
      const a=phase+2*Math.PI*i/5,b=phase+2*Math.PI*(i+1)/5;
      crown.push(radius*Math.cos(a),base,radius*Math.sin(a),0,tip,0,
                 radius*Math.cos(b),base,radius*Math.sin(b));
    }
  }
  // Keep every crown, but submit only the ridge sections within each view.
  // Sections have conservative bounds enclosing their largest branch reach.
  const width = 96, cells = new Map();
  for (let i=0; i<sites.length; i+=4) {
    const [x,y,z,size] = sites.slice(i,i+4);
    const ix = Math.floor(x/width), iz = Math.floor(z/width), key = ix+','+iz;
    if (!cells.has(key)) cells.set(key,{x0:ix*width,z0:iz*width,y0:Infinity,y1:-Infinity,pad:0,sites:[]});
    const cell = cells.get(key);
    cell.y0 = Math.min(cell.y0,y);
    cell.y1 = Math.max(cell.y1,y+size);
    cell.pad = Math.max(cell.pad,.31*size);
    cell.sites.push(x,y,z,size);
  }
  const sorted = [...cells.values()].sort((a,b)=>a.z0-b.z0 || a.x0-b.x0);
  const data = new Float32Array(sites.length);
  let cursor = 0;
  for (const cell of sorted) {
    cell.start = cursor/4;
    cell.count = cell.sites.length/4;
    data.set(cell.sites,cursor);
    cursor += cell.sites.length;
    delete cell.sites;
  }
  const attributes = [
    {loc:loc(RIDGE_TREES,'aCrown'),size:3,data:Float32Array.from(crown)},
    {loc:loc(RIDGE_TREES,'aSite'),size:4,data,div:1},
  ];
  for (const cell of sorted) cell.vao = vao(attributes,null,cell.start);
  return {count:sites.length/4,vertices:crown.length/3,width,cells:sorted};
}
function uploadTerrain(mesh) {
  // Placement reads the original valley normals. The GPU only needs 16-bit
  // directions and one signed component for the mountain's hollow or spur.
  const normals = mesh.packedNormals ?? new Int16Array((mesh.pos.length / 3) * 4);
  if (!mesh.packedNormals) {
    for (let i = 0, k = 0; i < mesh.nor.length; i += 3, k += 4) {
      normals[k] = Math.round(32767*mesh.nor[i]);
      normals[k+1] = Math.round(32767*mesh.nor[i+1]);
      normals[k+2] = Math.round(32767*mesh.nor[i+2]);
    }
  }
  const attrs = [{ loc: loc(TERRAIN, 'aPos'), size: 3, data: mesh.pos },
    { loc: loc(TERRAIN, 'aNor'), size: 4, data: normals, type: gl.SHORT, normalized: true }];
  if (mesh.ground) attrs.push({ loc: loc(TERRAIN, 'aGround'), size: 2, data: mesh.ground });
  return { vao: vao(attrs, mesh.idx), count: mesh.fullCount, patches: mesh.patches, drawCounts: mesh.drawCounts, byteOffsets: mesh.byteOffsets };
}
function uploadWater(mesh) {
  const attrs = [{ loc: 0, size: 2, data: mesh.xz }, { loc: 1, size: 4, data: mesh.water },
    { loc: 2, size: 2, data: mesh.bedSlope }];
  return { vao: vao(attrs, mesh.idx), patches: mesh.patches,
    drawCounts: new Int32Array(mesh.patches.length), byteOffsets: new Int32Array(mesh.patches.length) };
}
function buildValley() {
  // Ground arrays are used to place vegetation and flight paths, then live only on the GPU.
  const near = terrainNear();
  const fixed = new Uint8Array((NEAR.S / 2) ** 2);
  const boulder = rockTopology(4), shingle = rockTopology(3);
  const stoneMeshes = [
    rockSet(boulder, [[1.3, 'round'], [5.9, 'block'], [3.3, 'slab']]),
    rockSet(boulder, [[4.1, 'block'], [8.6, 'round'], [6.2, 'slab']]),
    rockSet(boulder, [[7.7, 'tall'], [9.4, 'tall'], [2.8, 'block']]),
    rockSet(shingle, [[2.2, 'round'], [5.1, 'slab'], [7.3, 'block']]),
  ];
  const sc = scatter(near, fixed, stoneMeshes);
  const boulderCells = indexBoulders(sc);
  const current=[0,0];
  const surface = createWaterSurface(phone ? mobileBasin(lightMode) : basinGrid, (x,z,bed) => {
    const level=waterLevel(x,z), depth=level-nearH(near,x,z);
    bed.depth=depth;
    if (depth<=0.013 || rockAt(x,level,z,0,boulderCells)) { bed.depth=0; return; }
    riverCurrent(x,z,level,current);
    const speed=.24+.64*sm(.02,.57,depth);
    bed.level=level; bed.vx=speed*current[0]; bed.vz=speed*current[1];
  });
  const rocks = stoneMeshes.map((mesh, k) => rockBatches(mesh, sc.rv[k], sc.rs[k], sc.beds[k]));
  rocks.push(rockBatches(caveHill.mesh, caveHill.site, Float32Array.of(1,1,1,0.31), Float32Array.of(0,0,-2,0)));
  Object.assign(near, terrainPatches(near.pos, NEAR.S, NEAR.S, false, fixed));
  const sx = ISLET[0]-1.15, sz = ISLET[1]+0.55;
  // Wind-pruned crowns break the skyline at the switchbacks. Grow them on
  // the shoulders between treads and keep the steep mineral faces exposed.
  const canopySites = Array.from(sc.trees);
  for (const [x,z,h] of [[-50.2,-25,2.8],[-48.4,-24.6,1.45],[-35.8,-29.2,2.8],[-33.8,-29.8,1.35],
    [-29.2,-27.4,1.95],[-48.4,-16.6,2.4],[-35.8,-12.4,1.65],[-26.8,-19,1.2],[-43,-14.2,1.35]].map(locationOf)) {
    const y = nearH(near,x,z);
    if (nearNy(near,x,z) > 0.74 && trailDistance(x,z) > 2.5 && !rockAt(x,y+0.12,z,0.22,boulderCells))
      canopySites.push(x,y,z,vnoise(x*2.31,z*1.14),h);
  }
  // Preserve the open strip beside each surveyed trail as the valley widens:
  // test the crown in the original planting plan, then render its actual size.
  const corridors=walkingCorridor(survey.groundTrails,[]), lowerBranches=new WeakMap();
  const plantedRoots=new Set();
  const treadHeight=(x,z)=>nearH(near,metres(x),metres(z));
  const stands = forestStands(canopySites, highSites.instances, [sx,nearH(near,sx,sz)-0.08,sz,5.65,0.7317], vnoise, rng,
    (x,z,plantedY) => {
      const soil=Math.max(Math.abs(x),Math.abs(z)) < NEAR.half ? nearH(near,x,z) : H(x,z);
      if (plantedY<soil+0.7) return soil;
      const roof=caveHill.spanAt(x,z);
      return roof && Math.abs(roof.top-plantedY)<1.5 ? Math.max(roof.top,soil) : soil;
    },null,(x,y,z,h,spread,mesh)=>{
      const radius=h*(mesh.radius*spread+.18)+.12;
      if (meadowDistance(x,z)<1+radius/16) return false;
      if (!lowerBranches.has(mesh)) lowerBranches.set(mesh,lowCanopyRadii(mesh));
      if (walkingClearance(corridors,treadHeight,surveyed(x),y,surveyed(z),h,spread,mesh,lowerBranches.get(mesh))<1) return false;
      plantedRoots.add(x+','+z);
      return true;
    });
  // Understory and grove viewpoints use the roots that survived clearance.
  let keptTreeValues=0;
  for(let i=0;i<sc.trees.length;i+=5) if(plantedRoots.has(sc.trees[i]+','+sc.trees[i+2])){
    sc.trees.copyWithin(keptTreeValues,i,i+5); keptTreeValues+=5;
  }
  sc.trees=sc.trees.subarray(0,keptTreeValues);
  const rosettes = { R: [], D: [], M: [], B: [] };
  growRosettes(sc,near,rosettes);
  for (const key of Object.keys(rosettes)) rosettes[key] = new Float32Array(rosettes[key]);
  const leaves = new Tiled(JLEAF, { aR: rosettes.R, aD: rosettes.D, aM: rosettes.M, aB: rosettes.B },
    rosettes.R, i => 2.2*rosettes.D[i*4+3]+0.75, 7, 34, 0.075);
  const shelterAt = bakeCanopy(gl, rosettes, stands, EXTENT);
  const forest = uploadForest(stands);
  const grass = bakeMeadow({ gl, shader: GRASS, half: WORLD_HALF, density: GRASS_LAB ? (touch ? 85 : 150) : GRASS_DENSITY, heightRange: near.heightRange,
    heightAt: (x,z)=>nearH(near,x,z), elevatedTile: GRASS_LAB ? null : caveHill.crownGrassTile, outsideView, rng, touch, contact: !TEST, plot: GRASS_LAB ? PLOT : null,
    habitatAt(x, z, data, i, colours, k) {
      const y = nearH(near,x,z), water = waterLevel(x, z);
      const stand = sm(0.28,0.68,fbm(x*0.035+21,z*0.035-9,3));
      const tuftBed = vnoise(x*0.38,z*0.38);
      const shade = sm(0.10,0.58,shelterAt(x,z));
      const damp = 1-sm(0.12,1.05,y-water);
      const heath = sm(5,17,y)*(1-0.6*shade);
      // The rose bench follows the east hillside. Smaller colonies follow the
      // sheltered west bank and a reach of the upper river. Break up their edges.
      const warp = (stand-0.5)*4, drift = (tuftBed-0.5)*0.22;
      const sx = surveyed(x), sz = surveyed(z);
      const bench = ((sx-19-0.62*(sz-36)+warp)/6.8)**2 + ((sz-36)/13)**2;
      const fen = ((sx+30+warp)/9)**2 + ((sz+6)/13)**2;
      const upper = ((sx-survey.riverX(sz)-6+warp)/5.2)**2 + ((sz+46)/12)**2;
      // Wind keeps the south landing cropped. Rose tufts collect in two
      // sheltered pockets; the silvery sedge between them opens onto the islet.
      const landing = southLanding(x,z);
      const westTufts = ((sx-4+0.45*(sz-31)+0.38*warp)/3.0)**2+((sz-31)/5.4)**2;
      const eastTufts = ((sx-18-0.64*(sz-28)+0.44*warp)/3.1)**2+((sz-28)/4.0)**2;
      const pockets = landing*(1-sm(0.05,1.1,Math.min(westTufts,eastTufts)+drift));
      const broadRose = 1-sm(0.30,1.38,Math.min(bench,fen,upper)+drift);
      const rose = GRASS_LAB ? 0 : Math.max(broadRose*(1-0.6*landing),pockets)*(1-0.33*damp);
      const hill=1-sm(.52,1,((sx-survey.summit[0])/32)**2+((sz-survey.summit[1])/30)**2);
      const dx=sx-survey.hollowArch[0], dz=sz-survey.hollowArch[1];
      const along=dx*archStrike[0]+dz*archStrike[1], across=dz*archStrike[0]-dx*archStrike[1];
      const arch=(1-sm(8,13,Math.abs(across-survey.archCrestOffset(along))))*sm(-25,-20,along)*(1-sm(28,38,along));
      const lip=across-survey.archCrestOffset(along);
      const crestDrift=((along+6)/5.4)**2+((lip-2.4-.55*Math.sin(along*.62))/1.6)**2;
      const shoulderDrift=((along-13)/4.1)**2+((lip-3.6+.22*(along-13))/2.0)**2;
      const pocketsOfRose=1-sm(.24,1.18,Math.min(crestDrift,shoulderDrift)+.50*(tuftBed-.5));
      const scattered=sm(.72,.98,Math.sin(.45*across+.16*along+2.4*Math.sin(.18*along)+tuftBed-.5));
      const blush=Math.max(.74*scattered,pocketsOfRose)*arch;
      // Strands follow the two beds, with irregular sheltered pockets and an open tread.
      let bedGrass=0, petal=0, pollen=0;
      if (!GRASS_LAB && sx>-5 && sx<46 && sz>29 && sz<69) {
        const radius=Math.min(Math.hypot((sx-13.5)/13,(sz-43)/10.5),Math.hypot((sx-29)/13,(sz-55)/10.5));
        bedGrass=(1-sm(.58,1.12,radius+.17*(tuftBed-.5)))*sm(1.15,2.65,trailDistance(x,z));
        const band=Math.sin(.62*x-.36*z+3.4*tuftBed+stand);
        petal=.81*bedGrass*sm(.04,.86,band);
        pollen=.72*bedGrass*sm(.1,.84,-band);
      }
      // Drift bands connect blade height and pigmentation to the very
      // same stand sampled by the hillside once the blades thin out.
      const driftBand=sm(.24,.76,vnoise(.17*x+.075*z+stand,.105*z-.052*x+.42*tuftBed));
      const straw=.63*sm(.58,.96,driftBand)*(1-damp)*(1-shade);
      writeMeadowColour(colours,k,.46*stand+.22*tuftBed+.32*driftBand,shade,Math.max(damp,.76*landing,.53*(1-driftBand)),Math.max(straw,heath*(1-Math.max(hill,arch))),Math.max(petal,blush,rose*(1-hill)),pollen);
      if (GRASS_LAB) {
        data[i] = 1;
        data[i+1] = 0.68 + 0.48*(1-sm(PLOT.z-2,PLOT.z+4,z)) + 0.17*tuftBed;
        return;
      }
      const tread = trailCover(x,z);
      if (y < water - 0.12 || tread >= 0.98) return;
      const island = Math.hypot((x-ISLET[0]+0.21*(z-ISLET[1]))/ISLET_WIDTH, (z-ISLET[1])/ISLET_DEPTH);
      if (island < 1.6) {
        data[i] = 0.36*(1-sm(0.43,0.87,island))*sm(0.8,1.6,y);
        data[i+1] = 0.52+0.28*vnoise(x*0.8,z*0.8);
        return;
      }
      const ld = y > -0.38 && y < 0.55 ? lakeD(x, z) : 0;
      if ((ld > 9.7 && ld < 12.6 || water > 0.1) && y-water < 0.44) {
        const nearFalls=Math.abs(z-falls.lip)<4.2 && Math.abs(x-riverX(z))<5.5;
        const shelf=nearFalls ? sm(0.55,0.82,nearNy(near,x,z)) : 1;
        const sedge = sm(0.53,0.83,tuftBed)*sm(-0.10,0.21,y-water)*shelf;
        data[i] = 0.36*sedge*(1-tread);
        data[i+1] = 0.62+1.60*sedge;
        return;
      }
      const edge = Math.max(Math.abs(x), Math.abs(z)), upland = sm(51, 85, surveyed(edge));
      const moisture = water > 0.02 ? sm(0.04, 0.80, y - water) : 1;
      const grade = nearNy(near, x, z);
      const soil = sm(0.49-.21*hill, 0.79-.16*hill, grade) * (1 - 0.73 * outcrop(x, z));
      const patch = vnoise(x * 0.64 + 7, z * 0.64 - 3);
      const grow = sm(0.13, 0.68, y - water) * (1 - sm(16 + 12 * upland + 8*hill, 25 + 16 * upland + 8*hill, y))
        * soil * (0.81 + 0.32 * patch);
      const mapEdge = 1 - sm(WORLD_HALF - 5 - 10 * stand, WORLD_HALF, edge);
      data[i] = Math.min(1, grow * 1.47) * (0.08 + 0.92 * moisture) * mapEdge * (1-sm(0.12,0.96,tread))*caveFloorGrowth(x,z);
      const distance = trailDistance(x,z);
      data[i + 2] = 1 - sm(0.9,2.7,distance);
      const opening = (1-0.77*shade)*sm(1.1,3.8,distance)*sm(0.58,0.88,grade);
      const short = .48+.26*tuftBed+.33*driftBand;
      const tall = .88+.24*tuftBed+.58*driftBand+.15*stand;
      const meadow = Math.max(rose*0.95,opening*(0.46+0.54*stand));
      const openGrass=.55+.45*sm(.82,1.16,meadowDistance(x,z));
      data[i+1] = bedGrass*(.95+.87*tuftBed) + openGrass*(clearingAt(x,z) ? .45 : 1)*(short+(tall-short)*meadow)*(1-0.17*tread)*(1-0.20*heath)*(1-0.43*landing+0.12*pockets);
    },
  });
  const pl = plantScatter(sc, near, shelterAt);
  const plants = GRASS_LAB ? null : new Tiled(PLANT, { aP: pl.P, aF: pl.F, aS2: pl.S2 },
    pl.P, i => 0.2 + 1.8 * pl.P[i * 4 + 3] * pl.F[i * 4 + 1], 25, 24, 0.06);
  const heightRange = bakeGroundLight(gl, EXTENT, (x, z) => nearH(near, x, z), waterLevel, sc, stands, pl, [], SPECIMEN ? drumcapBeds : []);
  bakeFloraSpill(pl);
  const wildlife = lightMode || TEST || GRASS_LAB ? null : createWildlife(gl, ANIMAL, (x,z) => nearH(near,x,z), outsideView, touch);
  const sailwings = createSailwings({ gl, program, vao, worldVertex: WORLD_VS, groundAt: (x, z) => nearH(near, x, z), waterLevel, riverX, sc, stands, random: rng(971), windAt: (x,z) => wind.sample(x,z)*windStrength(), outsideView });
  const aquatic = GRASS_LAB ? null : aquaticMeadow((x,z)=>nearH(near,x,z), rng(82471), touch || lightMode);
  const pondweed = aquatic && new Tiled(WATER_GRASS, aquatic, aquatic.aRoot, 1.55, 9, 12, .012);
  const terrain = uploadTerrain(near), wm = uploadWater(waterMesh(near));
  // Resident animals keep sampling these heights after the mesh is uploaded.
  // Release the staging arrays from the object their sampler holds.
  near.pos = near.nor = near.ground = near.idx = null;
  return { surface, boulderCells, terrainFloor: (x,z)=>nearH(near,x,z),
    trackFloor: (x,z,rut)=>skidFloor(near,x,z,rut), near: terrain, wm, pondweed, heightRange, sailwings, wildlife, sc, rocks,
    forest, leaves, grass, plants, coilView: plantView(pl, 3), lanternView: plantView(pl, 4) };
}
function uploadForest(stands) {
  const site = { loc:loc(CANOPY,'aSite'), size:4, data:stands.sites, div:1 };
  const habit = { loc:loc(CANOPY,'aHabit'), size:4, data:stands.styles, div:1 };
  const slope = { loc:loc(CANOPY,'aSlope'), size:2, data:stands.slopes, div:1 };
  const groups = stands.meshes.map((mesh, variant) => {
    const attrs = [
      { loc:loc(CANOPY,'aPos'), size:3, data:mesh.position },
      { loc:loc(CANOPY,'aNor'), size:3, data:mesh.normal },
      { loc:loc(CANOPY,'aBlade'), size:3, data:mesh.blade },
      { loc:loc(CANOPY,'aStalk'), size:3, data:mesh.stalk },
      { loc:loc(CANOPY,'aGraft'), size:1, data:mesh.graft },
      { loc:loc(CANOPY,'aTissue'), size:1, data:mesh.tissue }, site, habit, slope,
    ];
    gl.bindVertexArray(null);
    const levels = new Uint16Array(mesh.index.length+mesh.skylineIndex.length);
    levels.set(mesh.index); levels.set(mesh.skylineIndex,mesh.index.length);
    const indices = uploadBuffer(gl.ELEMENT_ARRAY_BUFFER, levels);
    const tiles = stands.tiles.filter(tile => tile.variant===variant);
    for (const tile of tiles) tile.vao = vao(attrs,indices,tile.start);
    const count = tiles.reduce((sum,tile) => sum+tile.count, 0);
    return {tiles, count, shoots:count*mesh.foliage.length/4, counts:[mesh.skylineIndex.length,mesh.farCount,mesh.nearCount], offsets:[mesh.index.length*2,mesh.nearCount*2,0]};
  });
  return { groups, fieldTiles:treeFieldTiles(stands.sites,WORLD_HALF,MEADOW_TILE),
    count:stands.sites.length/4, shoots:groups.reduce((sum,group) => sum+group.shoots, 0) };
}
function drawTreeRun(group, firstTile, count, level, shade) {
  if (shade) {
    const glow=terrainState.glow.textureCache, ground=terrainState.moisture.textureCache;
    // A shared mask never divides a draw. A run with any live root samples
    // the original texture, including the one-texel halo at a tile edge.
    const mask=mode===DENSE ? (night>0 ? 3 : 2) : treeFieldMask(forest.fieldTiles,firstTile.start,count,
      night>0 && glow.pages.size ? glow.tileBlocks : null, ground.pages.size ? ground.tileBlocks : null);
    if (mask!==CANOPY.fieldMask) {
      gl.uniform1i(CANOPY.u('uTreeFields'),mask);
      CANOPY.fieldMask=mask;
    }
  }
  gl.bindVertexArray(firstTile.vao);
  gl.drawElementsInstanced(gl.TRIANGLES, group.counts[level], gl.UNSIGNED_SHORT,
    group.offsets[level], count);
}
function drawForest(planes, eye, focalPixels, slice = 0, slices = 1) {
  for (let i=slice; i<forest.groups.length; i+=slices) {
    const group=forest.groups[i];
    if (!group.count) continue;
    if (!planes) {
      drawTreeRun(group, group.tiles[0], group.count, lightMode || phone ? 0 : 1);
      continue;
    }
    // Adjacent visible tiles share the mesh and contiguous instance attributes.
    // Submit a run with its first VAO while keeping the original culling bounds.
    let first = null, count = 0, detailed = 0;
    for (const tile of group.tiles) {
      if (outsideView(planes,tile,tile.width,tile.depth)) continue;
      const dx=Math.max(tile.x0-eye[0],0,eye[0]-tile.x0-tile.width);
      const dz=Math.max(tile.z0-eye[2],0,eye[2]-tile.z0-tile.depth);
      const dy=Math.max(tile.y0-eye[1],0,eye[1]-tile.y1);
      const distance2=dx*dx+dy*dy+dz*dz;
      // Match each crown to its size on this render target. Reflected leaves
      // occupy fewer pixels than the same tree in the main view.
      const projected=tile.tallest*focalPixels;
      const detailReach=Math.min(13+0.85*tile.pad, projected/220);
      const skylineReach=Math.min(48+3.5*tile.pad, projected/78);
      const close = distance2<detailReach*detailReach ? 2 : distance2<skylineReach*skylineReach ? 1 : 0;
      if (first && (first.start+count !== tile.start || close !== detailed)) {
        drawTreeRun(group,first,count,detailed,true);
        first = null;
      }
      if (!first) { first=tile; count=0; detailed=close; }
      count+=tile.count;
    }
    if (first) drawTreeRun(group,first,count,detailed,true);
  }
}
function rockBatches(mesh, sites, sizes, beds) {
  if (!sites.length) return { count:0 };
  const width = 16, cells = new Map();
  let footprint = 0, bottom = Infinity, top = -Infinity;
  for (const shape of mesh.pos) for (let k = 0; k < shape.length; k += 3) {
    footprint = Math.max(footprint, Math.hypot(shape[k], shape[k + 2]));
    bottom = Math.min(bottom, shape[k + 1]); top = Math.max(top, shape[k + 1]);
  }
  for (let k = 0; k < sites.length; k += 4) {
    const x = Math.floor(sites[k] / width), z = Math.floor(sites[k + 2] / width), key = x + ',' + z;
    if (!cells.has(key)) cells.set(key, { x0: x * width, z0: z * width, y0: Infinity, y1: -Infinity, pad: 0, maxScale: 0, members: [] });
    const cell = cells.get(key);
    cell.maxScale = Math.max(cell.maxScale, sizes[k], sizes[k + 1], sizes[k + 2]);
    const tilt = Math.hypot(beds[k], beds[k+1]), spread = footprint * Math.max(sizes[k], sizes[k+2]);
    cell.pad = Math.max(cell.pad, spread + tilt * sizes[k+1]);
    cell.y0 = Math.min(cell.y0, sites[k + 1] + bottom * sizes[k + 1] - tilt * spread);
    cell.y1 = Math.max(cell.y1, sites[k + 1] + top * sizes[k + 1] + tilt * spread);
    cell.members.push(k);
  }
  const poses = new Float32Array(sites.length), scales = new Float32Array(sizes.length), contacts = new Float32Array(beds.length);
  // The arch has one fixed surface. Its three shader inputs can all read
  // the same buffer; boulders still interpolate their three distinct forms.
  function shapeAttributes(name, forms) {
    const buffers = forms.map(data => uploadBuffer(gl.ARRAY_BUFFER, data));
    return [0,1,2].map(i => ({ loc: loc(ROCK,name+(i || '')), size:3, buffer:buffers[i] ?? buffers[0] }));
  }
  const attrs = [
    ...shapeAttributes('aPos',mesh.pos), ...shapeAttributes('aNor',mesh.nor),
    { loc: loc(ROCK, 'aI'), size: 4, data: poses, div: 1 }, { loc: loc(ROCK, 'aS'), size: 4, data: scales, div: 1 },
    { loc: loc(ROCK, 'aBed'), size: 4, data: contacts, div: 1 },
  ];
  const tiles = [];
  let count = 0;
  for (const { members, ...bounds } of cells.values()) {
    tiles.push({ ...bounds, first: count, count: members.length });
    for (const k of members) {
      poses.set(sites.subarray(k, k + 4), count * 4); scales.set(sizes.subarray(k, k + 4), count * 4);
      contacts.set(beds.subarray(k, k+4), count++ * 4);
    }
  }
  gl.bindVertexArray(null);
  const indices = new Uint16Array(mesh.levels.reduce((n, level) => n + level.length, 0));
  let offset = 0;
  const lods = mesh.levels.map(level => {
    const lod = { count: level.length, offset: offset * indices.BYTES_PER_ELEMENT };
    indices.set(level, offset); offset += level.length;
    return lod;
  });
  const ib = uploadBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
  const batch = { tiles, count, width, lods, errors: mesh.errors, shapes:attrs.slice(0,6), ib };
  if (lods.length > 1) {
    tiles[0].vao = vao(attrs, ib); // static shadow pass
    batch.drawVisible = visibleStones(batch, poses, scales, contacts, Math.hypot(footprint, Math.max(-bottom,top)));
  } else {
    for (const tile of tiles) tile.vao = vao(attrs, ib, tile.first);
  }
  return batch;
}

// A single large boulder used to promote every pebble in a 16 m tile to
// its own detail level. Bucket visible instances by their projected size,
// with fixed storage for each pass so a turn never allocates a new VAO.
function visibleStones(batch, poses, scales, contacts, meshRadius) {
  const lanes = batch.lods.map(lod => {
    const data = new Float32Array(batch.count * 12);
    const buffer = uploadBuffer(gl.ARRAY_BUFFER, data.byteLength, gl.STREAM_DRAW);
    const attrs = ['aI','aS','aBed'].map((name,i) => ({
      loc:loc(ROCK,name), size:4, buffer, div:1, stride:48, offset:i*16
    }));
    return {lod, data, buffer, vao:vao([...batch.shapes,...attrs],batch.ib), used:0};
  });
  return (vp,mirror,focal,planes) => {
    for (const lane of lanes) lane.used = 0;
    const normalLengths = new Float64Array(planes.length/4);
    for (let j=0;j<planes.length;j+=4) normalLengths[j/4] = Math.hypot(planes[j],planes[j+1],planes[j+2]);
    for (const tile of batch.tiles) {
      if (outsideView(planes,tile,batch.width)) continue;
      for (let i=4*tile.first, end=i+4*tile.count; i<end; i+=4) {
        const scale = Math.max(scales[i],scales[i+1],scales[i+2]);
        const depth = vp[3]*poses[i]+vp[7]*mirror*poses[i+1]+vp[11]*poses[i+2]+vp[15];
        const bound = meshRadius*scale;
        let clipped = false;
        for (let j=0;j<planes.length;j+=4) {
          if (planes[j]*poses[i]+planes[j+1]*poses[i+1]+planes[j+2]*poses[i+2]+planes[j+3] < -bound*normalLengths[j/4]) {
            clipped=true; break;
          }
        }
        if (clipped) continue;
        const radius = focal*scale/Math.max(.01,depth-1.3*scale);
        if (phone && radius < .55) continue;
        const budget = .9 * Math.max(.01, depth-bound) / (focal*scale);
        const level = phone ? (radius > 112 ? 0 : radius > 36 ? 1 : radius > 10 ? 2 : 3)
          : (batch.errors[1] < budget ? 2 : batch.errors[0] < budget ? 1 : 0);
        const lane = lanes[level];
        for (let j=0; j<4; j++) {
          lane.data[lane.used+j] = poses[i+j];
          lane.data[lane.used+4+j] = scales[i+j];
          lane.data[lane.used+8+j] = contacts[i+j];
        }
        lane.used += 12;
      }
    }
    for (const lane of lanes) {
      if (!lane.used) continue;
      gl.bindVertexArray(lane.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER,lane.buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER,0,lane.data,0,lane.used);
      gl.drawElementsInstanced(gl.TRIANGLES,lane.lod.count,gl.UNSIGNED_SHORT,lane.lod.offset,lane.used/12);
    }
  };
}

// Earth uses the same three worn forms, curvature, triplanar mineral scan,
// waterline and reflection pass as the shore. Only transforms are streamed.
function movingBoulders(batch){
  const data=new Float32Array(12*512);
  const instances=uploadBuffer(gl.ARRAY_BUFFER,data.byteLength,gl.DYNAMIC_DRAW);
  const attributes=['aI','aS','aBed'].map((name,i)=>({
    loc:loc(ROCK,name),size:4,buffer:instances,div:1,stride:48,offset:16*i
  }));
  const mesh=vao([...batch.shapes,...attributes],batch.ib);
  const lod=batch.lods[1];
  let count=0;
  return {
    prepare(active,gesture){
      count=elements.stones(data,active,gesture,groundOrWater,waterLevel);
      if(!count)return;
      gl.bindBuffer(gl.ARRAY_BUFFER,instances);
      gl.bufferSubData(gl.ARRAY_BUFFER,0,data,0,count*12);
    },
    draw(){
      if(!count)return;
      gl.bindVertexArray(mesh);
      gl.uniform1i(ROCK.u('uBentRock'),1);
      gl.drawElementsInstanced(gl.TRIANGLES,lod.count,gl.UNSIGNED_SHORT,lod.offset,count);
      gl.uniform1i(ROCK.u('uBentRock'),0);
    }
  };
}

const earthRocks=movingBoulders(rocks.find(batch=>batch.count));
function drawRocks(VP, mirror = 1, focalPixels, planes) {
  if(VP)earthRocks.draw();
  for (let k = 0; k < rocks.length; k++) {
    const batch = rocks[k];
    if (!batch.count || (k === 3 && mirror < 0)) continue;
    // Shadow maps capture the full set in one call per rock shape.
    if (!VP) {
      gl.bindVertexArray(batch.tiles[0].vao);
      const lod = batch.lods[phone ? 2 : 1] ?? batch.lods[0];
      gl.drawElementsInstanced(gl.TRIANGLES, lod.count, gl.UNSIGNED_SHORT, lod.offset, batch.count);
      continue;
    }
    if (batch.drawVisible) {
      batch.drawVisible(VP,mirror,focalPixels,planes);
      continue;
    }
    for (const tile of batch.tiles) {
      if (outsideView(planes, tile, batch.width)) continue;
      // Nearest camera-space depth in the box, including boulders extending past its tile.
      const x = VP[3] >= 0 ? tile.x0 - tile.pad : tile.x0 + batch.width + tile.pad;
      const y = VP[7] * mirror >= 0 ? tile.y0 : tile.y1;
      const z = VP[11] >= 0 ? tile.z0 - tile.pad : tile.z0 + batch.width + tile.pad;
      const depth = VP[3] * x + VP[7] * mirror * y + VP[11] * z + VP[15];
      const budget = 0.9 * depth / (focalPixels * tile.maxScale);
      const lod = batch.lods[batch.errors[1] < budget ? 2 : batch.errors[0] < budget ? 1 : 0] ?? batch.lods[0];
      gl.bindVertexArray(tile.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, lod.count, gl.UNSIGNED_SHORT, lod.offset, tile.count);
    }
  }
}
const grassDensity = 1;
const stars = starScatter(), vStars = vao([{ loc: loc(STARS, 'aS'), size: 4, data: stars.S }, { loc: loc(STARS, 'aC'), size: 4, data: stars.C }]);
let clouds;
function bakeOceanAtlas(pixels = null) {
  const width=lightMode ? 256 : 1024, height=width/2;
  const atlas=gl.createTexture();
  gl.activeTexture(gl.TEXTURE0+18); gl.bindTexture(gl.TEXTURE_2D,atlas);

  gl.texStorage2D(gl.TEXTURE_2D,1+Math.log2(width),gl.RGBA8,width,height);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  if (pixels) {
    gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    gl.generateMipmap(gl.TEXTURE_2D);
    return;
  }
  const f=gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER,f);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,atlas,0);
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.DITHER);
  gl.bindVertexArray(null); gl.viewport(0,0,width,height); gl.useProgram(OCEAN_ATLAS);
  gl.drawArrays(gl.TRIANGLES,0,3);
  gl.bindFramebuffer(gl.FRAMEBUFFER,null); gl.deleteFramebuffer(f);
  gl.generateMipmap(gl.TEXTURE_2D);
}
let milkyWay;
async function prepareSky() {
  if (lightMode) {
    bootStatus('Loading the tablet sky…');
    const response = await fetch(new URL('./tablet-sky.rgba', import.meta.url));
    if (!response.ok) throw Error('Could not download the tablet sky.');
    const pixels = new Uint8Array(await response.arrayBuffer());
    const oceanBytes = 256 * 128 * 4;
    if (pixels.length !== oceanBytes + 6 * MILKY_SIZE * MILKY_SIZE * 4) throw Error('Incomplete tablet sky download.');
    bakeOceanAtlas(pixels.subarray(0, oceanBytes));
    milkyWay = bakeMilkyWay(true, pixels.subarray(oceanBytes));
  } else {
    bakeOceanAtlas();
    milkyWay = bakeMilkyWay();
  }
}
const motes = moteScatter();
const vMotes = vao([{ loc: loc(POINTS, 'aP'), size: 4, data: motes }]);
const RAIN_N = 700, rainSeeds = new Float32Array(RAIN_N * 4); { const r = rng(9); for (let i = 0; i < RAIN_N; i++) rainSeeds.set([(r() * 2 - 1) * 34, r(), (r() * 2 - 1) * 34, r()], i * 4); }
const vRain = vao([{ loc: loc(POINTS, 'aP'), size: 4, data: rainSeeds }]);
// each streak is two vertices, its top and its tail, sharing one drop
const vStreaks = (() => {
  const r = rng(31), drops = new Float32Array(RAIN_STREAKS * 8), ends = new Float32Array(RAIN_STREAKS * 2);
  for (let i = 0; i < RAIN_STREAKS; i++) {
    const d = [(r() * 2 - 1) * 26, (r() * 2 - 1) * 26, r(), r()];
    drops.set(d, i * 8); drops.set(d, i * 8 + 4); ends[i * 2 + 1] = 1;
  }
  return vao([{ loc: loc(RAINP, 'aDrop'), size: 4, data: drops }, { loc: loc(RAINP, 'aEnd'), size: 1, data: ends }]);
})();
const BOLT_VERTS = 512, boltBuf = new Float32Array(BOLT_VERTS * 3), boltAttr = { loc: loc(BOLTP, 'aPos'), size: 3, data: boltBuf, usage: gl.DYNAMIC_DRAW };
const vBolt = vao([boltAttr]);
let boltCount = 0;
const stoneBuf = new Float32Array(4 * 8);
const stoneAttr = { loc: loc(POINTS, 'aP'), size: 4, data: stoneBuf, usage: gl.DYNAMIC_DRAW };
const vStone = vao([stoneAttr]);
const stoneVbo = stoneAttr.buffer;

function fieldTex() {
  const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
const texGlow = fieldTex(), texGround = fieldTex(), texWear = fieldTex();
function clearTexture(tex) {
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, tex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, N, N, 0, gl.RED, gl.UNSIGNED_BYTE, null);
}

let reflTex = null, reflFbo = null, reflDepth = null, reflW = 0, reflH = 0;
let reflectionLevel = WATER;
const reflectionVP = new Float32Array(16);
// Distant water is often just a few pixels through the trees. On touch
// devices reuse the last reflection briefly while the view is steady.
// Water normals, wakes and refraction still run at display cadence.
let lastReflection=-Infinity;
// Reserve a little peripheral scenery inside the existing phone texture.
// The main camera, its history and the underwater copy stay at their own FOV.
const mirrorScale = phone ? .90 : 1;
const mirrorView = new Float32Array(16), mirrorCrop = new Float32Array(4);
const mirrorBounds = new Float32Array(4);
const reflectedEye=new Float32Array(3), reflectedForward=new Float32Array(3);
function bindWaterView(shader, w, h, right, reuse) {
  gl.uniform4fv(shader.u('uIntake'),bend.state.field);
  gl.uniform2f(shader.u('uRes'),w,h);
  gl.uniform2f(shader.u('uRightXZ'),right[0],right[2]);
  gl.uniform1f(shader.u('uMirrorLevel'),reflectionLevel);
  gl.uniform1f(shader.u('uMirrorScale'),mirrorScale);
  gl.uniform4fv(shader.u('uMirrorBounds'),mirrorBounds);
  gl.uniform1i(shader.u('uReuseMirror'),reuse);
  if (reuse) gl.uniformMatrix4fv(shader.u('uPreviousMirror'),false,mirrorView);
}
function refreshReflection(eye,forward,t,w,h,tanX,tanY) {
  // At a slow cadence a fixed 24 Hz threshold can trigger the expensive
  // pass every frame, preventing the renderer from ever recovering.
  const interval=lightMode || renderScale<.9 ? 1/12 : 1/18;
  if (!touch || TEST || w!==reflW || h!==reflH || t<lastReflection || t-lastReflection>=interval) return true;
  let turnSquared = 0;
  for (let i=0; i<3; i++) {
    if (Math.abs(eye[i]-reflectedEye[i]) > .55) return true;
    turnSquared += (forward[i]-reflectedForward[i]) ** 2;
  }
  return turnSquared > mirrorTurnLimit(tanX,tanY,mirrorScale) ** 2;
}
function ensureRefl(w, h) {
  if (reflW === w && reflH === h) return;
  reflW = w; reflH = h;
  if (!reflTex) { reflTex = gl.createTexture(); reflFbo = gl.createFramebuffer(); reflDepth = gl.createRenderbuffer(); }
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, reflTex); gl.texImage2D(gl.TEXTURE_2D, 0, CFMT, w, h, 0, gl.RGBA, CTYPE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindRenderbuffer(gl.RENDERBUFFER, reflDepth); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
  gl.bindFramebuffer(gl.FRAMEBUFFER, reflFbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, reflTex, 0);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, reflDepth);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}

// ---------------------------------------------------------------- post: Corey's frame pipeline (ceeboozwah/grass post.js),
// ported to raw WebGL2: MSAA scene target, dual-filter bloom, ACES, vibrance, vignette, dither; world-space atmospheric scattering
const P_PRE = program(FSQ, `uniform sampler2D tMap; uniform vec2 uTexel; uniform float uThr; in vec2 vUv; out vec4 o;
vec3 bp(vec2 off){ vec3 c = min(texture(tMap, vUv + off * uTexel).rgb, vec3(24.)); float l = max(c.r, max(c.g, c.b)); return c * smoothstep(uThr * 0.7, uThr * 1.5 + 0.3, l); }
void main(){ o = vec4((bp(vec2(-1., -1.)) + bp(vec2(1., -1.)) + bp(vec2(-1., 1.)) + bp(vec2(1., 1.))) * 0.25, 1.); }`);
const P_DOWN = program(FSQ, `uniform sampler2D tMap; uniform vec2 uTexel; in vec2 vUv; out vec4 o;
void main(){ vec3 c = texture(tMap, vUv + uTexel * vec2(-1., -1.)).rgb + texture(tMap, vUv + uTexel * vec2(1., -1.)).rgb + texture(tMap, vUv + uTexel * vec2(-1., 1.)).rgb + texture(tMap, vUv + uTexel * vec2(1., 1.)).rgb; o = vec4(c * 0.25, 1.); }`);
const P_UP = program(FSQ, `uniform sampler2D tMap; uniform vec2 uTexel; in vec2 vUv; out vec4 o;
void main(){
  vec3 c = texture(tMap, vUv).rgb * 4.;
  c += (texture(tMap, vUv + uTexel * vec2(1., 0.)).rgb + texture(tMap, vUv + uTexel * vec2(-1., 0.)).rgb + texture(tMap, vUv + uTexel * vec2(0., 1.)).rgb + texture(tMap, vUv + uTexel * vec2(0., -1.)).rgb) * 2.;
  c += texture(tMap, vUv + uTexel * vec2(1., 1.)).rgb + texture(tMap, vUv + uTexel * vec2(-1., 1.)).rgb + texture(tMap, vUv + uTexel * vec2(1., -1.)).rgb + texture(tMap, vUv + uTexel * vec2(-1., -1.)).rgb;
  o = vec4(c / 16. * 0.35, 1.); }`);
const P_TEMPORAL = program(FSQ, (phone && !lightMode ? '#define CRISP_NEAR\n' : '') + temporalFragment), P_MIST = program(FSQ, mistFragment);
const P_FINAL = program(FSQ, viewRay + historyColor + `uniform sampler2D tScene, tBloom, tMist; uniform float uBloom; uniform bool uLens, uFocus; uniform vec2 uTurnBlur; in vec2 vUv; out vec4 o;
vec3 acesF(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0., 1.); }
// Opposite horizon samples cancel the slope of a flat surface. Reject
// distant silhouettes in pairs to avoid dark outlines against sky or water.
float contactShade(){
  float z=viewDepth(texture(tDepth,vUv).r);
  if(z>=32.)return 1.;
  vec2 pixel=1./vec2(textureSize(tDepth,0));
  float metres=2.*length(uRayUp)*pixel.y*z;
  float occlusion=0.;
  vec2 axis=vec2(1.,0.);
  for(int i=0;i<4;i++){
    float radius=clamp((i%2==0 ? .048 : .146)/metres,1.5,18.);
    vec2 offset=pixel*round(axis*radius);
    vec2 h=z-vec2(viewDepth(texture(tDepth,vUv+offset).r),viewDepth(texture(tDepth,vUv-offset).r));
    float r=metres*length(offset/pixel);
    vec2 slope=h*inversesqrt(h*h+r*r);
    float falloff=1.-smoothstep(.19,.55,max(abs(h.x),abs(h.y)));
    occlusion+=max(0.,slope.x+slope.y-.08)*falloff;
    axis=mat2(.707107,.707107,-.707107,.707107)*axis;
  }
  return 1.-min(.36,.125*occlusion)*(1.-smoothstep(15.,32.,z));
}
// Bilateral upsampling keeps air behind a nearby leaf or bank on its own side of the edge.
vec4 valleyMist(){
  vec4 local=texture(tMist,vUv);
  if(local.a==1. && dot(local.rgb,local.rgb)<1e-9) return vec4(0.,0.,0.,1.);
  vec2 size = vec2(textureSize(tMist, 0)), pixel = vUv * size - 0.5, f = fract(pixel);
  vec2 base = floor(pixel);
  float here = min(32., viewDepth(texture(tDepth, vUv).r)), sum = 0.;
  vec4 fog = vec4(0.);
  for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
    vec2 uv = (base + vec2(i,j) + 0.5) / size;
    float other = min(32., viewDepth(texture(tDepth, uv).r));
    float d = abs(other - here) / (0.18 + 0.08 * here);
    float w = (i == 0 ? 1.-f.x : f.x) * (j == 0 ? 1.-f.y : f.y) / (1. + d*d);
    vec4 sampleLight = texture(tMist, uv);
    if (uHDR < 0.5) sampleLight.rgb *= sampleLight.rgb;
    fog += sampleLight * w; sum += w;
  }
  return mix(vec4(0., 0., 0., 1.), fog / max(0.00001, sum), smoothstep(0.015, 0.17, sum));
}
// Small, depth-aware Gaussian gather. Foreground silhouettes must never
// bleed into the mountain behind them. Keep the distant sky itself intact.
vec3 lensSample(vec3 center,float z){
  vec2 pixel=1./vec2(textureSize(tScene,0));
  float farFocus=uFocus ? smoothstep(55.,190.,z)*step(z,2000.) : 0.;
  vec3 result=center;
  if(farFocus>.001){
    vec3 sum=center*4.; float weight=4.;
    float radius=mix(1.1,2.7,farFocus);
    for(int i=0;i<4;i++){
      vec2 dir=i<2?vec2(i==0?1.:-1.,0.):vec2(0.,i==2?1.:-1.);
      vec2 uv=vUv+dir*pixel*radius;
      float depth=viewDepth(texture(tDepth,uv).r);
      float w=smoothstep(z*.40,z*.8,depth)*step(depth,2000.);
      sum+=texture(tScene,uv).rgb*w; weight+=w;
    }
    result=mix(result,sum/weight,farFocus*.74);
  }
  // During a brisk rotation, smear only peripheral scenery. The center and
  // the character remain readable, and no history is needed for the effect.
  float edge=smoothstep(.27,.49,max(abs(vUv.x-.5),abs(vUv.y-.5)));
  float strength=edge*smoothstep(5.,13.,z)*min(1.,length(uTurnBlur));
  if(strength>.015){
    vec2 delta=uTurnBlur*pixel*2.8*edge;
    vec3 sum=result*2.; float weight=2.;
    for(int i=0;i<2;i++){
      vec2 uv=vUv+delta*(i==0?1.:-1.);
      float other=viewDepth(texture(tDepth,uv).r);
      float w=1.-smoothstep(.08,.32,abs(other-z)/max(z,1.));
      sum+=texture(tScene,uv).rgb*w; weight+=w;
    }
    result=mix(result,sum/weight,strength*.62);
  }
  return result;
}
void main(){
  vec3 scene=texture(tScene,vUv).rgb;
  if(uLens) scene=lensSample(scene,viewDepth(texture(tDepth,vUv).r));
  vec3 c = unpackLight(scene), b = texture(tBloom, vUv).rgb;
  c *= mix(0.48,1.,uHDR)*(contactShade()-1.)+1.;
  vec4 fog = valleyMist();
  if (uHDR > 0.5) c = pow(acesF((c + b * uBloom) * fog.a + fog.rgb), vec3(1. / 2.2));
  else c = pow(clamp(pow(clamp(c + b * uBloom * 0.7, 0., 1.), vec3(2.2)) * fog.a + fog.rgb, 0., 1.), vec3(1./2.2));
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float clear = (1.-uNight)*(1.-uStorm);
  c*=mix(vec3(1.),vec3(.74,.86,.98),uStorm*(1.-uNight)*(1.-smoothstep(.48,.99,l)));
  // Keep the quiet coat colours legible among much stronger leaf pigments.
  float chroma = max(c.r,max(c.g,c.b)) - min(c.r,min(c.g,c.b));
  float vibrance = (0.055 + 0.015*clear) * (1.-smoothstep(0.17,0.65,chroma)) * (1.-smoothstep(0.64,0.96,l))
                 - 0.19*clear*smoothstep(0.21,0.55,chroma);
  c += (c - l) * vibrance;
  c *= 1. + 0.72*clear*(l-0.40)*(1.-l);
  // Retain cool skylight in open shadows and a straw-coloured shoulder on
  // sunlit fur and earth. White snow and the star stay neutral.
  float shadow = (1.-smoothstep(0.16,0.48,l))*smoothstep(0.015,0.14,l);
  float sunlit = smoothstep(0.40,0.73,l)*(1.-smoothstep(0.76,0.97,l));
  c += clear*(vec3(0.001,0.008,0.012)*shadow + vec3(0.019,0.005,-0.013)*sunlit);
  vec2 q = vUv - 0.5; c *= 1. - dot(q, q) * 0.32;
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.;
  o = vec4(c, 1.); }`);

// Fitted on matched full- and three-quarter-resolution shore and waterfall renders.
const P_RECONSTRUCT = !TEST && program(FSQ, `in vec2 vUv; uniform sampler2D tMap;
uniform highp sampler2D tDepth; uniform vec2 uDepthRange;
uniform bool uMobileDetail; out vec4 o;
void main() {
  vec2 texel = 1. / vec2(textureSize(tMap, 0));
  vec3 center = texture(tMap, vUv).rgb;
  vec3 north=texture(tMap,vUv+vec2(0.,texel.y)).rgb;
  vec3 south=texture(tMap,vUv-vec2(0.,texel.y)).rgb;
  vec3 east=texture(tMap,vUv+vec2(texel.x,0.)).rgb;
  vec3 west=texture(tMap,vUv-vec2(texel.x,0.)).rgb;
  vec3 neighbors=.25*(north+south+east+west);
  float gain=.5;
  if(uMobileDetail){
    float raw=texture(tDepth,vUv).r;
    float z=uDepthRange.x/(1.-raw*(1.-uDepthRange.x/uDepthRange.y));
    float focus=1.-smoothstep(18.,65.,z);
    vec3 lo=min(center,min(min(north,south),min(east,west)));
    vec3 hi=max(center,max(max(north,south),max(east,west)));
    float span=max(max(hi.r-lo.r,hi.g-lo.g),hi.b-lo.b);
    // Contrast-adaptive sharpening limits overshoot on bright crystal tips
    // and dark silhouettes. Distance blur stays soft after reconstruction.
    gain=focus*mix(.84,.30,smoothstep(.16,.58,span));
  }
  o = vec4(clamp(center + clamp(gain*(center-neighbors),vec3(-.055),vec3(.055)),0.,1.),1.);
}`);

function colorTex(w, h, format = CFMT, type = CTYPE) {
  const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, format, w, h, 0, gl.RGBA, type, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return t;
}
function fboFor(t, depth) {
  const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  if (depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); return f;
}
const post = { w: 0, h: 0, ms: null, previous: null, write: 0 };
function ensurePost(w, h) {
  if (post.w === w && post.h === h && post.samples === sceneSamples && post.reconstruct === (reconstruct || mobileReconstruction)) return;
  if (post.res) {
    for (const f of [post.ms, post.resF, post.display?.f, ...post.mips.map((m) => m.f), post.mist.f, post.under?.f, ...post.history.map(m => m.f)]) if (f) gl.deleteFramebuffer(f);
    for (const t of [post.res, post.display?.t, ...post.mips.map((m) => m.t), post.depth, post.mist.t, post.under?.t, ...post.history.map(m => m.t)]) if (t) gl.deleteTexture(t);
    for (const rb of [post.msC, post.msD]) if (rb) gl.deleteRenderbuffer(rb);
  }
  post.w = w; post.h = h; post.samples = sceneSamples; post.ms = post.msC = post.msD = null;
  post.res = colorTex(w, h);
  post.reconstruct = reconstruct || mobileReconstruction; post.display = null;
  if (post.reconstruct) {
    const t = colorTex(w, h, gl.RGBA8, gl.UNSIGNED_BYTE);
    post.display = { t, f: fboFor(t) };
  }
  if (sceneSamples > 1) {
    post.msC = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, post.msC); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, sceneSamples, CFMT, w, h);
    post.msD = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, post.msD); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, sceneSamples, gl.DEPTH_COMPONENT24, w, h);
    post.ms = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, post.ms);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, post.msC); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, post.msD);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      gl.deleteFramebuffer(post.ms); gl.deleteRenderbuffer(post.msC); gl.deleteRenderbuffer(post.msD);
      post.ms = post.msC = post.msD = null;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  gl.activeTexture(gl.TEXTURE3); post.depth = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, post.depth);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, w, h);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  post.resF = fboFor(post.res, post.depth);
  post.previous = null; post.write = 0;
  post.history = Array.from({ length: 2 }, () => {
    const t = colorTex(w, h, gl.RGBA8, gl.UNSIGNED_BYTE);
    return { t, f: fboFor(t) };
  });
  const mw = Math.max(1, Math.ceil(w / 4)), mh = Math.max(1, Math.ceil(h / 4));
  const mt = colorTex(mw, mh);
  post.mist = { t: mt, f: fboFor(mt), w: mw, h: mh };
  post.mips = [];
  for (let i = 1; i <= 2; i++) { const mw = Math.max(2, w >> i), mh = Math.max(2, h >> i), t = colorTex(mw, mh); post.mips.push({ t, f: fboFor(t), w: mw, h: mh }); }
  post.under = null;
  if (!post.ms) {
    const rw=Math.max(2,w>>1), rh=Math.max(2,h>>1), t=colorTex(rw,rh);
    post.under = { t, f: fboFor(t), w: rw, h: rh };
  }
}

function scissorWater(bounds, w, h) {
  const x = Math.floor(w * bounds[0]), y = Math.floor(h * bounds[1]);
  gl.scissor(x, y, Math.ceil(w * bounds[2]) - x, Math.ceil(h * bounds[3]) - y);
}

// On an MSAA target the resolved scene is already a separate, sampleable
// texture. Single-sample devices need a distinct copy to avoid feedback.
function copyUnderwater(w, h, bounds) {
  const source = post.ms || post.resF;
  const dest = post.ms ? post.resF : post.under.f;
  const dw = post.ms ? w : post.under.w, dh = post.ms ? h : post.under.h;
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, source); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dest);
  gl.enable(gl.SCISSOR_TEST); scissorWater(bounds, dw, dh);
  gl.blitFramebuffer(0, 0, w, h, 0, 0, dw, dh, gl.COLOR_BUFFER_BIT, post.ms ? gl.NEAREST : gl.LINEAR);
  gl.disable(gl.SCISSOR_TEST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, source);
  gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, post.ms ? post.res : post.under.t);
}
function pass(prog, fbo, w, h, tex) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, w, h); gl.useProgram(prog);
  if (tex) { gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(prog.u('tMap'), 4); }
}
function outputViewport(w, h) {
  if (canvas.width !== w || canvas.height !== h) {
    // The recording keeps its initial dimensions even if the player rotates
    // the phone or adaptive quality changes. CSS crops these bars in live play.
    const fit = Math.min(canvas.width/w, canvas.height/h);
    const pw = Math.max(1,Math.round(w*fit)), ph = Math.max(1,Math.round(h*fit));
    if (pw < canvas.width || ph < canvas.height) {
      gl.clearColor(0,0,0,1); gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.viewport((canvas.width-pw)>>1,(canvas.height-ph)>>1,pw,ph);
  }
}
function postProcess(VP, eye, b, w, h, t, tanX, tanY, jitter) {
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.depthMask(false); gl.bindVertexArray(null);
  pass(P_PRE, post.mips[0].f, post.mips[0].w, post.mips[0].h, post.res);
  gl.uniform2f(P_PRE.u('uTexel'), 1 / w, 1 / h); gl.uniform1f(P_PRE.u('uThr'), HDR ? 1.45 : 0.90); gl.drawArrays(gl.TRIANGLES, 0, 3);
  for (let i = 1; i < post.mips.length; i++) { const s0 = post.mips[i - 1]; pass(P_DOWN, post.mips[i].f, post.mips[i].w, post.mips[i].h, s0.t); gl.uniform2f(P_DOWN.u('uTexel'), 1 / s0.w, 1 / s0.h); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
  for (let i = post.mips.length - 1; i > 0; i--) { const s0 = post.mips[i]; pass(P_UP, post.mips[i - 1].f, post.mips[i - 1].w, post.mips[i - 1].h, s0.t); gl.uniform2f(P_UP.u('uTexel'), 1 / s0.w, 1 / s0.h); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  gl.disable(gl.BLEND);
  gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, post.depth);
  const history = post.history[post.write];
  for (const p of [P_MIST, P_TEMPORAL]) {
    if (p === P_MIST) pass(p, post.mist.f, post.mist.w, post.mist.h);
    else pass(p, history.f, w, h, post.res);
    common(p, eye, VP, 1, t);
    gl.uniform1i(p.u('tDepth'), 15); gl.uniform2fv(p.u('uDepthRange'), depthRange);
    gl.uniform3f(p.u('uRayRight'), b.r[0]*tanX, b.r[1]*tanX, b.r[2]*tanX);
    gl.uniform3f(p.u('uRayUp'), b.u[0]*tanY, b.u[1]*tanY, b.u[2]*tanY);
    gl.uniform3fv(p.u('uForward'), b.f); gl.uniform2fv(p.u('uJitter'), jitter.offset);
    if (p === P_TEMPORAL) {
      gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, post.history[1-post.write].t); gl.uniform1i(p.u('tHistory'), 5);
      gl.uniform1i(p.u('uReuse'), jitter.phase >= 0);
      gl.uniformMatrix4fv(p.u('uPreviousVP'), false, post.previous?.vp || VP);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  post.write = 1 - post.write;
  if (post.reconstruct) pass(P_FINAL, post.display.f, w, h, null);
  else {
    pass(P_FINAL, null, canvas.width, canvas.height, null);
    outputViewport(w, h);
  }
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, post.mist.t); gl.uniform1i(P_FINAL.u('tMist'), 3);
  gl.uniform1i(P_FINAL.u('tDepth'), 15); gl.uniform2fv(P_FINAL.u('uDepthRange'), depthRange);
  gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, history.t); gl.uniform1i(P_FINAL.u('tScene'), 4);
  gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, post.mips[0].t); gl.uniform1i(P_FINAL.u('tBloom'), 5);
  gl.uniform3f(P_FINAL.u('uRayUp'), b.u[0]*tanY, b.u[1]*tanY, b.u[2]*tanY);
  gl.uniform1f(P_FINAL.u('uNight'),night); gl.uniform1f(P_FINAL.u('uStorm'),storm);
  gl.uniform1f(P_FINAL.u('uBloom'), 0.15); gl.uniform1f(P_FINAL.u('uHDR'), HDR ? 1 : 0);
  gl.uniform1i(P_FINAL.u('uLens'),lensEffects && (depthFocus || turnBlur));
  gl.uniform1i(P_FINAL.u('uFocus'),depthFocus);
  const previous = post.previous;
  let turnX=0,turnY=0;
  if (lensEffects && turnBlur && previous && t>previous.time && t-previous.time<=.12 &&
      Math.hypot(eye[0]-previous.eye[0],eye[1]-previous.eye[1],eye[2]-previous.eye[2])<1.5) {
    const delta = b.f.map((value,i)=>value-previous.forward[i]);
    const turn = Math.hypot(...delta)/(t-previous.time);
    const amount = sm(1.1,4.5,turn);
    const x = delta.reduce((sum,value,i)=>sum+value*b.r[i],0);
    const y = delta.reduce((sum,value,i)=>sum+value*b.u[i],0);
    const length=Math.hypot(x,y);
    if (length>.0001) { turnX=x*amount/length; turnY=y*amount/length; }
  }
  gl.uniform2f(P_FINAL.u('uTurnBlur'),turnX,turnY);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  if (post.reconstruct) {
    pass(P_RECONSTRUCT, null, canvas.width, canvas.height, post.display.t);
    gl.uniform1i(P_RECONSTRUCT.u('tDepth'),15);
    gl.uniform2fv(P_RECONSTRUCT.u('uDepthRange'),depthRange);
    gl.uniform1i(P_RECONSTRUCT.u('uMobileDetail'),mobileReconstruction);
    outputViewport(w, h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  gl.depthMask(true); gl.enable(gl.DEPTH_TEST);
}

// ---------------------------------------------------------------- engine state
let wind, uploadedWind = -1;
const gustTexture = gl.createTexture();
bakeTrailMaterial(gl, rng(440951));
let engine, terrainState, mode = BOXEL;
const brush = new BrushField();
const bendTex = gl.createTexture();
gl.activeTexture(gl.TEXTURE13); gl.bindTexture(gl.TEXTURE_2D, bendTex);
gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, brush.size, brush.size);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
const uploadSurfaceWaves = waterTexture(gl,surface,28);
let simT = 0, denseUpload = null;
const grassPulses = new GrassPulses(WORLD_HALF);
const pawTracks = !TEST && createPawTracks(gl,program,terrainFloor);
let pawRipples = 0, lastPawRipple = null;
const spray=createWaterSpray(gl,program,WORLD_VS,vao,rng(2407));
const pivots=bootPivots((x,z,yaw,bank)=>{
  pawTracks.add(x,z,yaw,.117,6,.88,'wet sand',0,.165);
  terrainState.contact(x,z,{wear:.19,moisture:.12});
  if(bank<.006)surface.touchShore(x,z,waterLevel(x,z),.074,.07);
});
const pawContacts = createPawContacts(terrainFloor,
  (x,z,ground)=>stoneTop(x,z,player.y+.18,ground), waterLevel,
  (x,z,depth,radius,leg)=>{
    const bank = -depth;
    if (bank<-.055) return;
    if (bank>=0) footstep(x,z,false,player.wet,Math.hypot(player.vx,player.vz)>2.6);
    const sand = bank<=.49;
    const slope = Math.hypot(terrainFloor(x+.10,z)-terrainFloor(x-.10,z),
      terrainFloor(x,z+.10)-terrainFloor(x,z-.10))/.20;
    const dirt = !sand && (trailCover(x,z)>.06 || bank<7 && outcrop(x,z)<.29);
    if ((sand || dirt) && slope<.69) pawTracks.add(x,z,foxPose.yaw,radius,
      fox.species.human ? 6 : pawToeCount(fox.species),sand?.93:.73,sand?'wet sand':'loose dirt',fox.species.form==='plume' ? (leg%2===0 ? 1 : -1) : 0,fox.species.human ? .157 : radius);
  },
  (x,z,depth,radius)=>{
    const level=waterLevel(x,z);
    const load=pawImpulse(depth,radius);
    if(surface.touchShore(x,z,level,load,.52)){
      terrainState.glow.contact(x,z,.29); pawRipples++;
      lastPawRipple={x,z,depth};
      spray.impact(simT,x,level,z,load*sm(.025,.14,depth));
    }
  });
const swimmerWake=createSwimWake(surface,waterLevel,(x,z,energy) => terrainState.glow.contact(x,z,energy),spray.bow);

function setMode(m) {
  // Dense rows overwrite the whole image. All three layers can reuse the same staging buffer.
  denseUpload = m === DENSE ? (denseUpload ?? new Uint8Array(N * N)) : null;
  mode = m; sailwings.reset(); surface.reset(); swimmerWake.reset(); spray.reset(); grassPulses.reset(); post.previous = null;
  if (pawTracks) pawTracks.reset();
  pawContacts.reset(); pivots.reset(); pawRipples = 0; lastPawRipple = null;
  acc = { frames: 0, t: 0, ms: 0, up: 0 }; wall = 0;
  for (const layer of terrainState.layers) layer.set(m);
}

// events: what the world does to the fields
function footstep(x, z, inWater, wetFeet, run, depth = 0.35) {
  if (inWater) {
    const load=(run?0.86:0.55)*(0.55+0.45*sm(0.02,0.42,depth));
    wetContact(x,z,load,0.58);
  } else {
    terrainState.contact(x, z, { glow: .95, wear: run ? .3 : .2, moisture: .70 * wetFeet });
    if (night>0) grassPulses.touch(x,z,simT);
  }
}
function wetContact(x,z,strength,energy) {
  if(surface.touch(x,z,strength,energy)){
    terrainState.glow.contact(x,z,0.55*energy);
    if(strength>.5) spray.impact(simT,x,waterLevel(x,z),z,strength);
  }
}
function splash(x, z, water, strength = 1.4, at = simT) {
  sailwings.startle(x, water ? waterLevel(x,z) : H(x,z), z, at, strength);
  if (water) wetContact(x,z,strength,1);
  else terrainState.contact(x, z, { glow: 1, moisture: .25, wear: .5 });
}
function advanceWater(dt) {
  const drift=0.085*windStrength();
  surface.advance(dt,windDirection[0]*drift,windDirection[1]*drift,wind.sample);
}
function spore(r, cx, cz) {
  // The moisture sheet covers the world. Individual impacts follow the shower
  // around the hiker at constant density as the playable area grows.
  const radius = survey.VALLEY_HALF - 2, margin = WORLD_HALF - radius - 2;
  const x = Math.max(-margin, Math.min(margin, cx)) + (r() * 2 - 1) * radius;
  const z = Math.max(-margin, Math.min(margin, cz)) + (r() * 2 - 1) * radius, y = H(x, z);
  if (y < waterLevel(x,z)) wetContact(x,z,0.24,0.30);
  else terrainState.glow.contact(x,z,0.5);
}

// Pods ride the surface to the lip, then fall for the same flight time as the curtain.
const PODS = 8, podStart = metres(-62), podEnd = metres(-14);
const podPaths = Array.from({ length: PODS }, (_, i) => {
  const lane = 0.22 + 0.11 * Math.sin(i * 2.7);
  const lip = lipZ(lane), [footX, footZ] = landingAt(lane);
  const head = riverLevel(falls.lip), drop = head - riverLevel(footZ);
  const flightTime = Math.sqrt(2 * drop / 9.81);
  const drift = 0.67, takeoff = (lip - podStart) / drift;
  const landing = takeoff + flightTime, period = landing + (podEnd-footZ)/drift;
  return { lane, lip, footX, footZ, head, flightTime, drift, takeoff, landing, period };
});
const podAge = (i, t) => (podPaths[i].period * i / PODS + t) % podPaths[i].period;
function podPosition(i, t) {
  const path = podPaths[i], age = podAge(i, t);
  let z, level;
  const flight = Math.min(1, Math.max(0, (age - path.takeoff) / path.flightTime));
  if (age < path.takeoff) z = podStart + age * path.drift;
  else if (age < path.landing) z = path.lip + (path.footZ - path.lip) * flight;
  else z = path.footZ + (age - path.landing) * path.drift;
  const guide = 1 - sm(0, 3, Math.max(0, path.lip - z, z - path.footZ));
  const lane = path.lane * falls.halfWidth * (0.99 + 0.08 * flight * flight);
  const x = riverX(z) + guide * lane + (1 - guide) * 0.64 * Math.sin(z * 0.47 + i * 1.8);
  if (age >= path.takeoff && age < path.landing) level = path.head - 4.905 * (age - path.takeoff) ** 2;
  else level = waterLevel(x, z);
  return [x, level + 0.063, z];
}
function skimWater(x, z) { wetContact(x,z,0.36,0.52); }
function riverEvents(t, dt) {
  sailwings.skim(t, dt, skimWater);
  const tick = Math.floor(t * 5);
  if (tick === Math.floor((t - dt) * 5)) return;
  const stamp = tick / 5;
  for (let i = 0; i < PODS; i++) {
    const path = podPaths[i], age = podAge(i, stamp);
    if (age >= path.takeoff && age < path.landing) continue;
    if (age >= path.landing && age < path.landing + 0.2) wetContact(path.footX, path.footZ, 0.72, 0.65);
    const [x, , z] = podPosition(i, stamp);
    wetContact(x, z, 0.075, 0.45);
  }
  // The two tongues aerate a narrow, moving line where they meet the pool.
  for (const lane of [-0.72+0.12*Math.sin(t*4.13),0.24+0.42*Math.sin(t*2.31)]) {
    const [x,z]=landingAt(lane);
    surface.touch(x,z,0.47,0.048+0.04*Math.sin(t*3.2+lane));
  }
}

// ---------------------------------------------------------------- storms
// Rain feeds the moisture field. A lightning flash lights the valley and its strike
// deposits at the point of contact. Thunder follows after the sound travel time.
let storm = 0, stormTarget = 0, flash = 0, boltLight = 0, nextBolt = 0, reflash = -1, audio = null;
const stormRng = rng(2027);
function toggleStorm() {
  stormTarget = stormTarget > 0.5 ? 0 : 1;
  nextBolt = simT + 4;
  document.getElementById('bStorm').setAttribute('aria-pressed', String(stormTarget > 0.5));
}
/** The angle from where the player faces to (x, z): 0 ahead, positive to the right. */
function bearing(x, z) {
  const a = Math.atan2(x - player.x, player.z - z) - player.yaw;
  return Math.atan2(Math.sin(a), Math.cos(a));
}
function stepStorm(dt) {
  storm += (stormTarget - storm) * Math.min(1, dt * 0.3);
  if (Math.abs(stormTarget - storm) < 0.0005) storm = stormTarget;
  flash *= Math.exp(-dt * 7); boltLight *= Math.exp(-dt * 10);
  if (reflash > 0 && simT >= reflash) { flash = Math.max(flash, 0.8); boltLight = Math.max(boltLight, 0.85); reflash = -1; }
  if (storm > 0.65 && simT >= nextBolt) strike();
  if (storm > 0.05 && terrainState.moisture.sheet < 0.6) terrainState.moisture.rain(dt * 0.03 * storm);
}
/** A jagged path from a to b by midpoint displacement, kinked more at the top than near the ground. */
function boltPath(a, b, r, amp, levels) {
  let pts = [a, b];
  for (let level = 0; level < levels; level++, amp *= 0.55) {
    const next = [pts[0]];
    for (let i = 0; i + 1 < pts.length; i++) {
      const p = pts[i], q = pts[i + 1];
      next.push([(p[0] + q[0]) / 2 + (r() - 0.5) * amp, (p[1] + q[1]) / 2 + (r() - 0.5) * amp * 0.35, (p[2] + q[2]) / 2 + (r() - 0.5) * amp], q);
    }
    pts = next;
  }
  return pts;
}
function strike(r = stormRng, at = null) {
  nextBolt = simT + 5 + r() * 10;
  const a = r() * Math.PI * 2, d = at ? Math.hypot(at[0] - player.x, at[1] - player.z) : 30 + r() * 110;
  const x = at ? at[0] : player.x + Math.cos(a) * d, z = at ? at[1] : player.z + Math.sin(a) * d, y = H(x, z);
  // the bolt: three strands of the main channel, and one branch that dies in the air
  const main = boltPath([x + (r() - 0.5) * 30, 115, z + (r() - 0.5) * 30], [x, y, z], r, 16, 6);
  const fork = main[Math.floor(main.length * (0.25 + 0.2 * r()))];
  const branch = boltPath(fork, [fork[0] + (r() - 0.5) * 40, fork[1] * 0.45, fork[2] + (r() - 0.5) * 40], r, 8, 4);
  boltCount = 0;
  const line = (pts, dx, dz) => { for (let i = 0; i + 1 < pts.length && boltCount + 2 <= BOLT_VERTS; i++) for (const p of [pts[i], pts[i + 1]]) boltBuf.set([p[0] + dx, p[1], p[2] + dz], 3 * boltCount++); };
  line(main, 0, 0); line(main, 0.22, 0.1); line(main, -0.15, 0.2); line(branch, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, boltAttr.buffer); gl.bufferSubData(gl.ARRAY_BUFFER, 0, boltBuf, 0, boltCount * 3);
  flash = 1; boltLight = 1; reflash = simT + 0.08 + r() * 0.14;
  // Local organisms respond at the strike. The separate optical flash lights the valley.
  if (Math.abs(x) < EXTENT / 2 - 8 && Math.abs(z) < EXTENT / 2 - 8) {
    if (waterLevel(x,z)>y) wetContact(x,z,1.8,1);
    else terrainState.contact(x, z, { glow: 1, moisture: .6 });
  }
  audio?.thunder(d, bearing(x, z));
}

// ---------------------------------------------------------------- camera + player
const player = { x: START[0], z: START[1], y: 0, yaw: GRASS_LAB ? 0.05 : 0.16, pitch: GRASS_LAB ? 0.06 : 0.17, vx: 0, vz: 0, vy: 0, grounded: true, onStone: false, swimming: false, scrambling: false, stroke: 0, flight: 0, stride: 0, bob: 0, foot: 1, wet: 0 };
player.y = H(player.x, player.z);
function readPreference(key) {
  try {
    return localStorage.getItem('tarn.' + key);
  } catch { return null; }
}
function savePreference(key, value) {
  try { localStorage.setItem('tarn.' + key, value); } catch { /* Play for this session. */ }
}
let depthFocus = readPreference('depthFocus') !== 'off';
const savedTurnBlur = readPreference('turnBlur');
let turnBlur = savedTurnBlur === null ? !matchMedia('(prefers-reduced-motion: reduce)').matches : savedTurnBlur === 'on';
let fox, thirdPerson = readPreference('camera') !== 'first', selection = 0;
const slide=tarnidSlide();
const intakeSample={};
const branches=canopyWind(),branchTexture=gl.createTexture();
gl.activeTexture(gl.TEXTURE5);gl.bindTexture(gl.TEXTURE_2D,branchTexture);
gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,branches.size,branches.size);
gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
const scars=contactMap(),scarTexture=gl.createTexture();
gl.activeTexture(gl.TEXTURE5);gl.bindTexture(gl.TEXTURE_2D,scarTexture);
gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,scars.size,scars.size);
gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
const recoveryTimes=new Float32Array(rules.length);
let air;
const debris=windDebris(terrainFloor,waterLevel,trailCover,windDirection,
  (x,z)=>wind.sample(x,z)*windStrength(),touch||lightMode?150:320);
const contacts=elementContacts((x,z,v)=>terrainState.contact(x,z,v),terrainFloor);
function soundContact(x,z,material,size,wet){
  audio?.elemental(material,size,{distance:Math.hypot(x-player.x,z-player.z),bearing:bearing(x,z),wet});
}
const fields=createFields(groundOrWater,(x,y,z,size,id,yaw)=>{
  const water=waterLevel(x,z)>terrainFloor(x,z);
  if(rules[id].element==='earth'){
    const breakIce=(s,f)=>{
      if((s.power===3||s.power===4)&&s.fall>0&&s.fall<.91&&
        Math.hypot(x-s.target[0],z-s.target[2])<1.45){
        f.shatter();s.fall=.91;
      }
    };
    for(const shot of flights)breakIce(shot.bend.state,shot.fluid);
    breakIce(bend.state,fluid);
  }
  const element=rules[id].element;
  soundContact(x,z,element,size,water);
  if(element==='fire'){
    air.plume(x,y,z,size,water?'steam':'smoke');
    if(water){
      surface.touch(x,z,.36*size,.46*size);
      surface.stir(x,z,.74*size);
      terrainState.moisture.contact(x,z,.24*size);
    }else contacts.stamp(x,z,id,size,yaw);
  }else if(water && element==='earth'){
    const weight=Math.min(2.7,1.64*size);
    surface.touch(x,z,weight,weight);
    spray.displacement(simT,x,y,z,weight);
    for(let j=0;j<6;j++){
      const a=j*2.4+x,r=(.32+.052*j)*Math.sqrt(weight);
      surface.touch(x+r*Math.cos(a),z+r*Math.sin(a),.55*weight,.66*weight);
    }
    air.plume(x,y,z,weight,'mist');
  }else if(water){
    surface.touch(x,z,size*.69,.42*size);
  }else contacts.stamp(x,z,id,size,yaw);
  sailwings.startle(x,y,z,simT,size);
},terrainFloor);
const makeBend=()=>createBend(waterLevel,terrainFloor,(x,y,z,power)=>{
  wetContact(x,z,power,.84);
  terrainState.moisture.contact(x,z,.34*power);
},(x,z)=>surface.contactAt(x,z,intakeSample),true,fields);
const loadout=powerMenu(readPreference,savePreference);
let bend=makeBend(),fluid,castSlot=-1,shatterSlot=-1,queuedSlot=-1;
const flights=[];
function detachFlight(){
  // Each released cast owns its clock, particles and impact events.
  // The minimum gather time bounds the number simultaneously in flight.
  flights.push({bend,fluid});
  bend=makeBend();fluid=null;
}
function groundOrWater(x,z){return Math.max(terrainFloor(x,z),waterLevel(x,z));}
// A freely guided mass displaces the lake under its path. Water already
// draws down its intake separately. Slotted powers wait for release.
let steamTime=0;
function touchBend(dt,s){
  if(!s.free||!s.source||s.fall||s.power===TEMPEST){steamTime=0;return;}
  const [x,y,z]=s.power===0?s.aim:s.source;
  const level=waterLevel(x,z);
  const r=s.scale,stone=s.power===SKIP,fire=s.power===LANCE;
  const weight=s.pose*(1-sm(.5*r,1.4+1.2*r,y-level));
  if(!weight||level<=terrainFloor(x,z)){steamTime=0;return;}
  const phase=s.age*3.7;
  surface.pressure(x,z,2*Math.cos(phase),2*Math.sin(phase),dt,.46*r,.37*r,
    weight*r*(stone?.074:fire?.028:.043)*(.85+.15*Math.sin(phase*1.7)));
  surface.stir(x,z,weight*dt);
  if(fire && (steamTime+=dt*weight)>=.16){
    steamTime=0;
    air.plume(x+.51*r*Math.sin(phase),level,z+.51*r*Math.cos(phase),.45*r,'evaporation');
  }
}
function parcelImpact(x,y,z,energy,kind,power,yaw,size){
  // A cached pre-burst renderer still supports ordinary spray. Never let
  // an optional visual effect interrupt the physics step at contact.
  if(kind==='shatter'||kind==='hail'||kind==='freeze'||energy>.5){
    const ice=kind==='shatter'||power>=3;
    soundContact(x,z,ice?'ice':'water',ice?.85:energy,waterLevel(x,z)>terrainFloor(x,z));
  }
  if(power<3&&energy>.5&&fields.react(x,z,'water')){
    spray.impact(simT,x,y,z,1.1);
    air.plume(x,y,z,2.2,'steam');
  }
  if(kind==='splash')air.plume(x,y,z,Math.min(2,energy*1.7),'mist');
  if(kind){
    if(typeof spray.burst==='function')spray.burst(simT,x,y,z,kind,power,yaw,size);
    else spray.impact(simT,x,y,z,energy);
  }
  if(waterLevel(x,z)>terrainFloor(x,z) && surface.contactAt(x,z,intakeSample)){
    wetContact(x,z,energy,.65*energy);
  }else{
    if(energy>.5)spray.impact(simT,x,y,z,energy*.57);
    if(kind!=='splash'){
      const id=power??(kind==='hail'?5:kind?4:0);
      contacts.stamp(x,z,id,kind?energy*1.65:energy,yaw);
    }
  }
}
function advanceCurrent(dt){
  for(let i=flights.length-1;i>=0;i--){
    const shot=flights[i];
    shot.bend.update(dt,player,false);
    shot.fluid.advance(shot.bend.state,dt);
    if(!shot.bend.state.source)flights.splice(i,1);
  }
  if(!bend.state.source || bend.state.power>=6){
    if(fluid?.parcels.length)fluid.reset();
    return;
  }
  fluid??=currentPhysics(engine.boxel,groundOrWater,parcelImpact);
  fluid.advance(bend.state,dt);
}
function floeSupport(x,z,terrain){
  if(contacts.marks.length && terrain<=terrainFloor(x,z)+.015)terrain+=contacts.offset(x,z);
  for(const f of fields.active)if(f.free && f.id===SKIP && f.t>f.travel){
    const d=Math.hypot(x-f.x,z-f.z);
    if(d>f.scale)continue;
    const stone=settledStone(f);
    if(stone.width>0 && d<stone.width){
      const cap=stone.y+stone.height*Math.sqrt(1-(d/stone.width)**2);
      terrain=Math.max(terrain,cap);
    }
  }
  for(const f of fields.active)if(f.id===PATH)for(const b of f.sites){
    const d=Math.hypot(x-b.x,z-b.z);
    if(d<.86)terrain=Math.max(terrain,terrain+(b.y+.21-terrain)*sm(0,.19,f.t-b.start)*(1-sm(.6,.86,d))*sm(0,.57,f.end-f.t));
  }
  const s=bend.state.power===3?bend.state:flights.find(f=>f.bend.state.power===3)?.bend.state;
  if(!s?.source || s.power!==3 || !s.fall)return terrain;
  // Ease the perimeter and thaw. A vertical discontinuity would block
  // crossSlope's distance solver even when the ledge is only a boot high.
  const radius=Math.hypot(x-s.target[0],z-s.target[2]);
  if(radius>=1.14)return terrain;
  const load=(1-sm(.89,1.14,radius))*sm(0,.04,s.fall)*(1-sm(.87,.91,s.fall));
  const floor=Math.max(terrain,waterLevel(x,z)-(fox?.draft??.42));
  return Math.max(terrain,floor+(groundOrWater(x,z)+.18-floor)*load);
}
let touchSlide=false, swimFromSlide=0, surfCamera=0;
const skid={axis:new Float32Array(4),shape:new Float32Array([1,1,0])};
const skidSites=Array.from({length:4},()=>({x:0,z:0,active:false}));
const chase = { height: player.y, arm: 3.55, bankTilt: 0 };
const contactGrid = TEST ? null : contactVolume();
const bladeContact = TEST ? null : createBladeContact(gl,solveBlades,stampBlades,contactGrid);
let contactOn = true, coupled = true, markContacts = false, stillGrass = true, labView = 0;
// At the shore the animal is already looking up the eastern side of the lake.
const foxPose = { yaw: player.yaw + (GRASS_LAB ? 0 : 0.65), turn: 0, bend: 0, turnRate: 0, pitch: 0, roll: 0, height: player.y, impact: 0, landingTime: 1 };
function indexBoulders(sc) {
  const cells = new Map();
  function insert(x,y,z,sx,sy,sz,yaw) {
    const r = Math.max(sx, sz) + 0.3;
    const stone = { x,y,z,sx,sy,sz,c:Math.cos(yaw),s:Math.sin(yaw) };
    for (let cz=Math.floor((z-r)/4);cz<=Math.floor((z+r)/4);cz++) {
      for(let cx=Math.floor((x-r)/4);cx<=Math.floor((x+r)/4);cx++) {
        const key=cx+4096*cz;
        if(!cells.has(key)) cells.set(key,[]);
        cells.get(key).push(stone);
      }
    }
  }
  for (let group=0;group<3;group++) {
    for(let i=0;i<sc.rv[group].length;i+=4) {
      const [x,y,z,yaw]=sc.rv[group].subarray(i,i+4);
      const [sx,sy,sz]=sc.rs[group].subarray(i,i+3);
      if(sy>=.38) insert(x,y,z,sx,sy,sz,yaw);
    }
  }
  if(SPECIMEN) for(const {x,z,scale} of drumcapBeds) if(scale>=1)
    insert(x,H(x,z)+.52*scale,z,.25*scale,.63*scale,.23*scale,0);
  if(SPECIMEN) for(const [x,z] of amberStones) insert(x+.07,H(x,z)+.76,z,.65,.99,.54,0);
  return cells;
}

function rockAt(x, y, z, padding, cells=boulderCells) {
  const arch = caveHill.spanAt(x,z);
  if (arch && y+padding>=arch.bottom && y-padding<=arch.top) return arch;
  const stones = cells.get(Math.floor(x/4) + 4096*Math.floor(z/4));
  if (!stones) return null;
  for (const rock of stones) {
    const dx = x-rock.x, dz = z-rock.z, dy = y-rock.y;
    const a = (dx*rock.c + dz*rock.s) / (rock.sx*0.85 + padding);
    const b = (-dx*rock.s + dz*rock.c) / (rock.sz*0.85 + padding);
    if (a*a + b*b + (dy/(rock.sy + padding))**2 < 1) return rock;
  }
  return null;
}

function stoneTop(x, z, ceiling, floor) {
  const arch = caveHill.spanAt(x,z);
  if (arch && arch.top<=ceiling) floor=Math.max(floor,arch.top);
  const stones = boulderCells.get(Math.floor(x/4) + 4096*Math.floor(z/4));
  if (!stones) return floor;
  for (const stone of stones) {
    const dx = x-stone.x, dz = z-stone.z;
    const a = (dx*stone.c + dz*stone.s) / (stone.sx*0.85);
    const b = (dz*stone.c - dx*stone.s) / (stone.sz*0.85);
    const disk = 1-a*a-b*b;
    if (disk <= 0) continue;
    const top = stone.y + stone.sy*Math.sqrt(disk);
    if (top <= ceiling) floor = Math.max(floor, top);
  }
  return floor;
}

// The outer strip joins the rock's vertical flank to the soil. It is only a
// paw's reach wide. The rounded cap inside is the same one used for landings.
function bootSupport(x,z){
  return climbingSupport(x,z,skid.shape[2]>0 ? trackFloor(x,z,skid) : terrainFloor(x,z));
}
function climbingSupport(x, z, terrain = H(x,z)) {
  terrain=floeSupport(x,z,terrain);
  const stones = boulderCells.get(Math.floor(x/4) + 4096*Math.floor(z/4));
  const arch = caveHill.spanAt(x,z);
  let support = arch && arch.bottom<=Math.max(terrain,player.y)+0.55 ? Math.max(terrain,arch.top) : terrain;
  if (!stones) return support;
  for (const rock of stones) {
    const dx=x-rock.x, dz=z-rock.z, rx=rock.sx*0.85, rz=rock.sz*0.85;
    const a=(dx*rock.c+dz*rock.s)/rx, b=(dz*rock.c-dx*rock.s)/rz;
    const disk=1-a*a-b*b;
    if (disk >= 0) {
      const u=Math.min(1,disk/0.10);
      const cap=disk < 0.10 ? Math.sqrt(0.10)*u*(1.5-0.5*u) : Math.sqrt(disk);
      support=Math.max(support,rock.y+rock.sy*cap);
    } else {
      const radius=Math.sqrt(1-disk);
      const metres=(radius-1)*Math.hypot(dx,dz)/radius;
      if (metres < 0.28) support=Math.max(support,terrain+(rock.y-terrain)*(1-sm(0,0.28,metres)));
    }
  }
  return support;
}

const rideContact={};
function updateFox(dt, ground, distance, running, groundRise) {
  const ease = -Math.expm1(-15*dt);
  const x = player.x, z = player.z, size = Math.sqrt((fox?.contactScale ?? 1)*(fox?.bodyScale ?? 1));
  const f = Math.sin(foxPose.yaw), g = -Math.cos(foxPose.yaw);
  const span = 0.44 * size, width = 0.20 * size;
  // Sample the paws' reach, including the lip before the body reaches a stone.
  const skimming=slide.ride.active && slide.ride.water;
  // Feed the local wave slopes back into the damped support plane. Keep
  // the collision body on the mean surface so steering is unaffected.
  const afloat=(skimming || player.swimming) && surface.contactAt(x,z,rideContact);
  const waterPitch=afloat ? Math.atan(f*rideContact.slopeX+g*rideContact.slopeZ) : 0;
  const waterRoll=afloat ? Math.atan(g*rideContact.slopeX-f*rideContact.slopeZ) : 0;
  const pawHeight = (ahead, side) => player.grounded && !skimming
    ? climbingSupport(x + ahead*f + side*g, z + ahead*g - side*f) : ground;
  const fl = pawHeight(span,width), fr = pawHeight(span,-width);
  const hl = pawHeight(-span,width), hr = pawHeight(-span,-width);
  const front = (fl+fr)*0.5, rear = (hl+hr)*0.5;
  const left = (fl+hl)*0.5, right = (fr+hr)*0.5;
  // The pitch and roll account for the support plane. A rock under just one
  // paw leaves a diagonal residual that the individual legs can take up.
  const diagonal = Math.max(-0.09*size,Math.min(0.09*size,(fl-fr-hl+hr)*0.25));
  const flying = !player.swimming && !player.grounded;
  // Authored leaps already pitch through the shoulders and hips. Add only
  // a small trajectory correction instead of tipping the entire rig twice.
  const pitch = flying ? (fox?.jump ? .062 : .21)*Math.tanh(player.vy/3) : player.swimming ? (fox?.swimPitch ?? .065) : Math.atan(Math.max(-3.4,Math.min(3.4,(front-rear)/(2*span))));
  const roll = flying ? 0 : player.swimming ? 0.026*Math.sin(2*Math.PI*player.stroke)
    : Math.atan(Math.max(-0.80,Math.min(0.80,(right-left)/(2*width))));
  const upright=fox?.species.human && !afloat ? (slide.ride.active && !flying ? .78 : .22) : 1;
  const response=afloat ? -Math.expm1(-8*dt) : flying ? ease :
    -Math.expm1(-(15+13*sm(.04,.44,Math.abs(pitch-foxPose.pitch)))*dt);
  foxPose.pitch += (upright*pitch + .064*Math.tanh(waterPitch*3) - foxPose.pitch) * response;
  foxPose.roll += (upright*roll + .09*Math.tanh(waterRoll*3) - foxPose.roll) * response;
  foxPose.landingTime += dt;
  const settle = player.grounded ? foxPose.impact * sm(0,0.055,foxPose.landingTime) * (1-sm(0.055,0.23,foxPose.landingTime)) : 0;
  const rideHeight=slide.ride.active?Math.max(0,player.y-ground):0;
  const padClearance = fox?.species.human ? 0 : fox?.jump && !player.swimming && (!slide.ride.active || fox.species.rigId==='Rivergale') ? 0 : .02;
  const sole = ground + rideHeight + Math.min(0.10*size,Math.max(-0.05,0.225*(front+rear-2*ground))) + padClearance;
  // Carry the previous support plane up the grade before damping suspension.
  // Limit the carry at a vertical ledge so a stone cannot snap the entire rig.
  const carried=foxPose.height+Math.max(-.55*distance,Math.min(.70*distance,groundRise));
  if(skimming){
    const swimClearance=fox?.species.human ? 0 : .02;
    foxPose.height=player.y+swimClearance+(padClearance-swimClearance)*slide.ride.rise;
  }else{
    foxPose.height=player.grounded ? Math.max(ground-.05,carried+(sole-carried)*ease) : player.y+padClearance;
    if(player.grounded && !player.onStone)foxPose.height-=(fox?.species.human ? .043 : .032)*skid.shape[2]*ease;
  }
  if (flying && fox?.jump) {
    chase.height = followFlightHeight(chase.height, player.y, player.vy, dt);
  } else {
    const follow = player.swimming || skimming || player.onStone ? player.y : ground + 0.65*Math.max(0, player.y-ground);
    chase.height += (follow - chase.height) * -Math.expm1(-10*dt);
  }
  const stride = Math.max(distance, Math.abs(foxPose.turn)*0.33);
  const phase = player.grounded || player.swimming ? -1 : Math.min(0.94, 0.24 + 0.70*player.flight/(player.flightDuration ?? jumpDuration));
  const grade = skimming ? .38*waterPitch : player.grounded ? Math.max(-1, Math.min(1, (front-rear)/(2*span))) * sm(0.1,0.6,distance/dt) : 0;
  const travelSpeed = flying ? Math.hypot(player.vx,player.vz) : distance/dt;
  fox?.advance(dt,stride,running,foxPose.bend,phase,player.swimming,player.scrambling,player.stroke,grade,diagonal,settle,fox.jump.push,slide.ride,travelSpeed,{x,z,yaw:foxPose.yaw,bend:bend.state,charge:fox.jump.tension});
}

const CHASE_FOV = 1.04;
function foxCamera(dt = 0) {
  const yaw = player.yaw, pitch = Math.max(-1.15, Math.min(1.1, player.pitch - 0.23));
  const x = player.x, z = player.z, ground = H(x, z);
  const lift = fox?.species.human ? 1.34 : Math.max(1.14, (fox?.eyeHeight ?? 0) + 0.26);
  const pivot = Math.max(chase.height + lift, ground + lift - 0.14, waterLevel(x, z) + 0.68);
  // Let the trail occupy the open side of the frame. In portrait the tail needs
  // that width, so bring the lens back behind the animal as the screen narrows.
  const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
  const wide = sm(0.55, 1.65, aspect);
  const { front, rear, width } = fox.silhouette;
  const turn = foxPose.yaw - yaw, side = Math.sin(turn), along = Math.cos(turn);
  const shoulder = 0.12 + 0.83 * wide + (front-rear)*side*0.5*(1-wide);
  const horizontal = 0.91 * aspect * Math.tan(CHASE_FOV / 2);
  const flank = Math.abs(along)*width + 0.08;
  const fit = reach => (Math.abs(reach*side-shoulder)+flank)/horizontal - reach*along*Math.cos(pitch);
  const limit = Math.max(3.65 - 0.42*wide + 0.85*(lift-1.14), fit(front), fit(-rear));
  const shoulderX = Math.cos(yaw)*shoulder, shoulderZ = Math.sin(yaw)*shoulder;
  function clearArm(f) {
    for (let i = 1; i <= 14; i++) {
      const d = limit*i/14, xx = x-f[0]*d+shoulderX*d/limit, yy = pivot-f[1]*d, zz = z-f[2]*d+shoulderZ*d/limit;
      if (yy < Math.max(H(xx, zz), waterLevel(xx, zz)) + 0.32 || rockAt(xx, yy, zz, 0.22)) {
        return Math.max(0.38, d-limit/14);
      }
    }
    return limit;
  }
  let f = camBasis(yaw, pitch).f, clear = clearArm(f);
  // A low bank can force a level lens right into a tail. Ease the orbit over
  // it when the raised sightline is clear, then settle back to the player's angle.
  const bankTilt = Math.min(0.46, 1.15 + pitch);
  let targetTilt = 0;
  if (clear < 0.82*limit && bankTilt > 0 && clearArm(camBasis(yaw, pitch-bankTilt).f) > clear+0.35) {
    targetTilt = bankTilt;
  }
  chase.bankTilt += (targetTilt-chase.bankTilt)*-Math.expm1(-9*dt);
  if (chase.bankTilt < 0.002) chase.bankTilt = 0;
  const viewPitch = Math.max(-1.15, pitch-chase.bankTilt);
  if (viewPitch !== pitch) {
    f = camBasis(yaw, viewPitch).f;
    clear = clearArm(f);
  }
  chase.arm = Math.min(clear, chase.arm + (clear-chase.arm) * -Math.expm1(-7*dt));
  const d = chase.arm, xx = x-f[0]*d+shoulderX*d/limit, zz = z-f[2]*d+shoulderZ*d/limit;
  return { eye: [xx, Math.max(pivot-f[1]*d, H(xx, zz)+0.30, waterLevel(xx, zz)+0.30), zz], yaw, pitch:viewPitch };
}

function playerCamera(dt) {
  if (GRASS_LAB && labView) {
    if (labView === 2) return { eye: [PLOT.x, 15, PLOT.z+0.16], yaw: 0, pitch: -1.559 };
    const pivot = [player.x, foxPose.height + 0.42, player.z];
    const yaw = -1.30, pitch = -0.29, f = camBasis(yaw, pitch).f;
    return { eye: pivot.map((p, i) => p - f[i] * (touch ? 2.8 : 2.45)), yaw, pitch };
  }
  return thirdPerson && fox ? foxCamera(dt)
    : { eye: [player.x, Math.max(player.y + (fox?.eyeHeight ?? 1.65) + player.bob, waterLevel(player.x,player.z)+0.12), player.z], yaw: player.yaw, pitch: player.pitch };
}

function setCamera(third, remember = true) {
  thirdPerson = third;
  if (GRASS_LAB) {
    labView = 0;
    document.getElementById('labView').textContent = third ? 'Chase view' : 'First person';
  }
  document.getElementById('bCamera').setAttribute('aria-pressed', String(thirdPerson));
  document.getElementById('bFirstPerson').setAttribute('aria-pressed', String(!thirdPerson));
  if (remember) savePreference('camera', third ? 'third' : 'first');
  post.previous = null;
}
function toggleCamera() { if (fox) setCamera(!thirdPerson); }

async function chooseAnimal(species, seed=individualSeed(species,readPreference), remember=true) {
  const version = ++selection, picker = document.getElementById('animalChoice');
  const status = document.getElementById('animalStatus');
  picker.value = species.id;
  status.textContent = '';
  const roll=document.getElementById('newIndividual');
  roll.hidden=!species.tarnid || species.authored;
  if (fox?.species === species && fox.seed === seed) return;
  status.textContent = 'Loading ' + species.label + '…';
  try {
    const next = await loadPlayerAnimal(gl, ANIMAL, species, seed, phone ? (lightMode ? 512 : species.human ? 1536 : 1024) : 0);
    if (version !== selection) { next.dispose(); return; }
    const previous = fox;
    fox = next;
    const portrait = document.getElementById('morphPortrait');
    portrait.hidden = species.human;
    document.getElementById('stoneSettings').hidden = !species.human;
    document.getElementById('stoneStudio').hidden = !species.human;
    if(species.human) next.customize(savePreference);
    else {
      portrait.src = new URL('./portraits/' + (species.id==='Aven' ? 'aven-b' : species.id.toLowerCase()) + '.webp', import.meta.url);
      portrait.alt = species.id==='Aven' ? 'Aven in the valley' : species.label + ' in the Tarn class codex';
    }
    document.getElementById('morphAffinity').textContent = species.affinity;
    slide.reset(); jumpBuffer=0; swimFromSlide=0;
    document.getElementById('bSlide').disabled=!(species.tarnid || species.human);
    document.getElementById('bJump').title='Tap to jump · hold and release to charge';
    document.getElementById('animalGestures').hidden=!species.tarnid;
    const tail=document.getElementById('bTail');
    tail.hidden=!next.toggleTail;
    tail.setAttribute('aria-pressed','false');
    previous?.dispose();
    bladeContact?.reset();
    swimmerWake.reset(); spray.reset(); pawContacts.reset(); pivots.reset();
    post.previous = null;
    if (remember) savePreference('animal', species.id);
    if (species.tarnid) savePreference('individual.'+species.id,seed);
    status.textContent = '';
  } catch (error) {
    if (version !== selection) return;
    picker.value = fox?.species.id ?? '';
    roll.hidden=!fox?.species.tarnid || !!fox?.species.authored;
    status.textContent = 'Couldn’t load ' + species.label + '. Choose it again to retry.';
    console.warn(error);
  }
}
const keys = {};
const controller = foxController();
const menu = document.getElementById("fieldMenu"), gallery = document.getElementById("capture-library");
let rain = false, hudOn = false, started = false;
const activities = SPECIMEN && fieldActivities(H,readPreference('lantern-caps'),mask=>savePreference('lantern-caps',mask));
// Return only draw ranges and the VAO. The CPU copies of the mesh and
// both LOD index lists can be collected immediately after upload.
function uploadSpecimens(items) {
  const mesh=fieldSpecimens(items,H);
  const indices=new Uint32Array(mesh.indices.length+mesh.farIndices.length);
  indices.set(mesh.indices);
  indices.set(mesh.farIndices,mesh.indices.length);
  const geometry=vao([
    {loc:loc(SPECIMEN,'aRoot'),size:4,data:mesh.roots},
    {loc:loc(SPECIMEN,'aPos'),size:3,data:mesh.pos},
    {loc:loc(SPECIMEN,'aFleshNormal'),size:3,data:mesh.normals,type:gl.BYTE,normalized:true},
    {loc:loc(SPECIMEN,'aPattern'),size:3,data:mesh.pattern},
    {loc:loc(SPECIMEN,'aMaterial'),size:2,data:mesh.material},
  ],indices);
  return {vao:geometry,batches:mesh.batches,count:mesh.indices.length};
}
const specimens=activities && uploadSpecimens(activities.items);
let stick = { x: 0, y: 0, id: null }, lookLast = null;
// A pointer capture can end independently of a finger still on the screen.
// Mouse handlers must never clear the position of an active camera touch.
const cameraTouch = { id:null, x:0, y:0 };


function camBasis(yaw, pitch) {
  const f = [Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), -Math.cos(pitch) * Math.cos(yaw)];
  const r = [Math.cos(yaw), 0, Math.sin(yaw)];
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  return { f, r, u };
}
function viewProj(eye, b, fov, aspect) {
  const { f, r, u } = b, [n, fr] = depthRange, t = 1 / Math.tan(fov / 2);
  const V = [r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0,
    -(r[0] * eye[0] + r[1] * eye[1] + r[2] * eye[2]), -(u[0] * eye[0] + u[1] * eye[1] + u[2] * eye[2]), f[0] * eye[0] + f[1] * eye[1] + f[2] * eye[2], 1];
  const P = [t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (fr + n) / (n - fr), -1, 0, 0, 2 * fr * n / (n - fr), 0];
  const M = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let rr = 0; rr < 4; rr++) { let s = 0; for (let k = 0; k < 4; k++) s += P[k * 4 + rr] * V[c * 4 + k]; M[c * 4 + rr] = s; }
  return M;
}

function walkable(x, z) {
  return inMap(x, z, 1) && (!GRASS_LAB || plotDistance(x,z) < 6.4);
}

// Spend a surface-distance budget. The bisection handles curved boulder rims
// and abrupt changes of grade without letting a long frame teleport uphill.
function crossSlope(dx, dz, draft) {
  const { x, z } = player, edge = WORLD_HALF - 1.001;
  dx = Math.max(-edge,Math.min(edge,x+dx))-x;
  dz = Math.max(-edge,Math.min(edge,z+dz))-z;
  const distance = Math.hypot(dx,dz);
  if (distance < 0.00001 || !walkable(x+dx,z+dz)) return;
  const supportAt = (xx,zz) => Math.max(climbingSupport(xx,zz),waterLevel(xx,zz)-draft);
  const from = supportAt(x,z);
  const ahead = supportAt(x+dx,z+dz);
  const grade = (ahead-from)/distance;
  const budget = distance / (1 + 0.24*Math.min(2,Math.max(0,grade)));
  let fraction = Math.min(1,budget/Math.hypot(distance,ahead-from));
  const rise = fraction === 1 ? ahead-from : supportAt(x+dx*fraction,z+dz*fraction)-from;
  const used = Math.hypot(distance*fraction,rise);
  if (Math.abs(used-budget)>Math.max(0.0003,0.025*budget)) {
    let lo=used<budget ? fraction : 0, hi=used<budget ? 1 : fraction;
    for(let i=0;i<8;i++) {
      const mid=(lo+hi)*0.5, rise=supportAt(x+dx*mid,z+dz*mid)-from;
      if (Math.hypot(distance*mid,rise)<=budget) lo=mid; else hi=mid;
    }
    fraction=lo;
  }
  player.x=x+dx*fraction; player.z=z+dz*fraction;
}


let jumpBuffer = 0, touchJump = false;
function traceSkid(paws,dt){
  const {water,dig,speed}=slide.ride;
  if(speed<.04)return;
  for(let i=0;i<4;i++){
    const j=4*i, x=paws[j], z=paws[j+1], sole=paws[j+2], width=paws[j+3];
    if(width<=0)continue;
    const bed=terrainFloor(x,z),level=waterLevel(x,z),depth=level-bed;
    const loaded=1-sm(.015,.09,sole-bed);
    const spot=skidSites[i], fills=sm(.005,.09,depth)* (1-sm(.01,.085,sole-level));
    if(fills>.02){
      const grip=(water?.12:.07)*fills*(i%2===1?1:.76);
      surface.pressure(x,z,player.vx,player.vz,dt,.105,width,grip);
    }
    if(!pawTracks || loaded<.1 || depth>.055 || water){spot.active=false;continue;}
    const distance=spot.active?Math.hypot(x-spot.x,z-spot.z):0;
    if(spot.active && distance<.085)continue;
    const connect=spot.active&&distance<(fox.species.human ? .39 : .21);
    const px=connect?(x+spot.x)/2:x, pz=connect?(z+spot.z)/2:z;
    const yaw=connect?Math.atan2(x-spot.x,spot.z-z):foxPose.yaw;
    const widthScale=fox.species.human ? 1.18 : 1;
    if(fox.species.human){
      terrainState.contact(px,pz,{wear:.29*loaded,moisture:loaded*(.22*player.wet+.12*sm(-.45,0,depth))});
    }
    pawTracks.add(px,pz,yaw,widthScale*width*(1.86+.32*Math.abs(slide.ride.lean)+.21*dig),-1,widthScale*loaded*(.83+.32*dig),'skid',0,Math.max(width*1.56,connect?distance*.96:0));
    spot.x=x;spot.z=z;spot.active=true;
  }
}

function cycleElement(){
  if(!GRASS_LAB && !(bend.state.free&&bend.state.source&&!bend.state.fall))loadout.cycle();
}
function updateBending(dt) {
  for(let i=0;i<recoveryTimes.length;i++)recoveryTimes[i]=Math.max(0,recoveryTimes[i]-dt);
  loadout.cooldown(recoveryTimes);
  let slot=loadout.input(keys,controller.input.power);
  if(slot!==shatterSlot)shatterSlot=-1;
  else slot=-1;
  // Preserve the next tap while the current gesture finishes gathering.
  if(!bend.state.fall && bend.state.source && slot>=0 && (slot!==castSlot || bend.state.pending)){
    queuedSlot=slot;slot=-1;
  }
  if(queuedSlot>=0 && (bend.state.fall || !bend.state.source)){
    slot=queuedSlot;queuedSlot=-1;
  }
  if(slot>=0 && slot!==FREE_BEND && (bend.state.fall||!bend.state.source)){
    const id=loadout.slots[slot];
    const frozen=flights.find(f=>f.bend.state.power===id&&(id===3||id===4));
    if(frozen){
      frozen.fluid.shatter();frozen.fluid.reset();
      flights.splice(flights.indexOf(frozen),1);
      shatterSlot=slot;slot=-1;
    }else if(recoveryTimes[id]>0 && !(bend.state.power===id&&(id===3||id===4))){
      shatterSlot=slot;slot=-1;
    }
  }
  if(slot>=0 && bend.state.fall){
    const ice=bend.state.power===3 || bend.state.power===4;
    if(fluid && bend.state.power<6 && (!ice||loadout.slots[slot]!==bend.state.power)){
      detachFlight();
    }else{
      if(ice && bend.state.fall && bend.state.fall<.91){
        fluid?.shatter();
        if(slot===castSlot){shatterSlot=slot;slot=-1;}
      }
      fluid?.reset();bend.reset();
    }
  }
  if(!bend.state.source)castSlot=slot;
  const drawing=slot>=0 && slot===castSlot;
  const free=castSlot===FREE_BEND;
  if(free && drawing){
    const rate=controller.input.bendSize+Number(!!(keys.Equal||keys.NumpadAdd))-Number(!!(keys.Minus||keys.NumpadSubtract));
    loadout.control.resize(rate*dt*1.34);
    loadout.control.move((controller.input.bendReach+Number(!!keys.BracketRight)-Number(!!keys.BracketLeft))*dt*3.6);
  }
  const wasReleased=bend.state.fall;
  bend.update(dt,player,drawing,free?loadout.form:loadout.slots[castSlot],free?loadout.control.scale:null,loadout.control.reach);
  const {source,pose,fall,yaw}=bend.state;
  if(!wasReleased && fall){
    const {power,scale}=bend.state,rule=rules[power];
    audio?.elemental(power>=3 && power<6?'ice':rule.element,scale);
    if(!free)recoveryTimes[power]=rule.recovery;
  }
  if(visibleCurrent(bend.state) && !bend.state.generated && pose>0 && fall<.35 && bend.state.carry<1){
    // A rotating intake drives the same wet cells as a swimming body.
    // Integrate charge and Boxel deposits per second, independent of FPS.
    const a=bend.state.age*3.2+yaw, load=pose*(1-sm(0,.35,fall))*(1-bend.state.carry);
    const x=source[0]+.13*Math.cos(a), z=source[2]+.13*Math.sin(a);
    surface.pressure(x,z,-1.5*Math.sin(a),1.5*Math.cos(a),dt,.34,.23,.065*load);
    surface.stir(x,z,.84*dt*load);
    spray.bow(simT,dt,x,source[1],z,-Math.sin(a),Math.cos(a),.16,1.6,load,false);
    terrainState.contact(x,z,{glow:1.1*dt*load,moisture:.27*dt*load});
  }
  const aiming=source && !fall;
  loadout.highlight(aiming?castSlot:-1,aiming?bend.state.age/rules[bend.state.power].gather:0);
}

function stepPlayer(dt) {
  updateBending(dt);
  if (jumpBuffer > 0) {
    if (player.swimming) jumpBuffer = 0;
    else if (player.grounded) { jumpBuffer = 0; jump(); }
    else jumpBuffer -= dt;
  }
  let mx = controller.input.x, mz = controller.input.forward;
  if (keys.KeyW || keys.ArrowUp) mz += 1; if (keys.KeyS || keys.ArrowDown) mz -= 1;
  if (keys.KeyA || keys.ArrowLeft) mx -= 1; if (keys.KeyD || keys.ArrowRight) mx += 1;
  if (stick.id !== null) { mx += stick.x; mz += -stick.y; }
  const len = Math.hypot(mx, mz);
  if(fox){
    if(player.swimming || slide.ride.active)fox.jump.reset();
    const moving=len>.05 || Math.hypot(player.vx,player.vz)>.32;
    const lift=fox.jump.step(dt,!!(keys.Space||touchJump||controller.input.jump),moving,fox.stridePhase);
    if(lift)requestJump(player,lift);
  }
  const ground = H(player.x, player.z), level = waterLevel(player.x, player.z);
  const draft = fox?.draft ?? 0.42, depth = Math.max(0, level - player.y);
  const run = controller.input.run || keys.ShiftLeft || keys.ShiftRight || (stick.id !== null && len > 0.92);
  const moveYaw = GRASS_LAB && labView ? (labView === 2 ? 0 : -1.30) : player.yaw;
  const slideHeld=!!(keys.KeyC || controller.input.slide || touchSlide);
  const ride=slide.ride, wasSliding=ride.active;
  let slideExit='';
  if((slideHeld || wasSliding) && (fox?.species.tarnid || fox?.species.human)){
    slideExit=slide.step(player,{dt,held:slideHeld,enabled:!fox.jump.pending,
      forward:mz,steer:Math.max(-1,Math.min(1,mx)),yaw:foxPose.yaw,
      immersion:depth,depth:level-climbingSupport(player.x,player.z,ground)});
  }
  if(slideExit==='swim')swimFromSlide=0.90;
  const usingSlide=ride.active||wasSliding;
  const speedEffect=ride.active ? sm(0,surfSpeed,ride.speed) : 0;
  surfCamera+=(speedEffect-surfCamera)*-Math.expm1(-4*dt);
  if(usingSlide){
    const delta=Math.atan2(Math.sin(slide.yaw-foxPose.yaw),Math.cos(slide.yaw-foxPose.yaw));
    foxPose.turn=delta*-Math.expm1(-8*dt);foxPose.yaw+=foxPose.turn;
    foxPose.bend=ride.lean*.24;foxPose.turnRate=0;
  }
  const aiming=!usingSlide && len<.05 && bend.state.power>=6 && !bend.state.fall;
  const desired=usingSlide ? 0 : steerFox(foxPose,mx,aiming?1:mz,moveYaw,run,dt,!player.grounded&&!player.swimming,true,player.swimming);
  let speedLimit=aiming ? 0 : desired;
  if (fox?.walk) {
    const eligible=thirdPerson && player.grounded && !player.swimming && !usingSlide && !player.scrambling;
    speedLimit=fox.walk.speed(dt,speedLimit,eligible,Math.hypot(player.vx,player.vz),len>.05);
  }

  const waterDrag = player.swimming ? 0.69 : 1 - 0.40 * sm(0.02, draft + 0.08, depth);
  const pace = speedLimit * waterDrag;
  let vx = Math.sin(foxPose.yaw)*pace, vz = -Math.cos(foxPose.yaw)*pace;
  if (!thirdPerson || !fox) {
    const moveSpeed = player.swimming ? (run?4.2:1.9) : run ? runSpeed : walkSpeed;
    const scale = moveSpeed*waterDrag / Math.max(1, len);
    const sy = Math.sin(moveYaw), cy = Math.cos(moveYaw);
    vx = (sy*mz+cy*mx)*scale; vz = (-cy*mz+sy*mx)*scale;
  }
  if (player.swimming) {
    const [cx,cz]=riverCurrent(player.x,player.z,level,[0,0]);
    vx+=.34*cx; vz+=.34*cz;
  }
  const rate = swimFromSlide>0?1.9:player.swimming ? 3.5 : !player.grounded ? 2.4 : len > 0.05 ? 21 : 24;
  const blend = usingSlide?0:-Math.expm1(-rate * dt);
  let dx = usingSlide?player.vx*dt:vx * dt + (player.vx - vx) * blend / rate;
  let dz = usingSlide?player.vz*dt:vz * dt + (player.vz - vz) * blend / rate;
  player.vx += (vx - player.vx) * blend; player.vz += (vz - player.vz) * blend;
  if(fields.active.length)[dx,dz]=fields.movement(player,dt,dx,dz);
  contacts.tick(dt);
  fields.tick(dt,player,bend.state);
  for(const g of fields.gusts)surface.gust(g,dt);
  branches.update(dt,player.x,player.z,fields.gusts);
  debris.advance(dt,fields.gusts);
  touchBend(dt,bend.state);
  air.advance(dt,fields.gusts);
  const wall=bend.state.power===4?bend.state:flights.find(f=>f.bend.state.power===4)?.bend.state;
  if(wall){
    const [mx,mz]=barricadeMove(wall,player,dx,dz,groundOrWater);
    if(mx!==dx || mz!==dz){
      player.vx=mx/dt;player.vz=mz/dt;
      dx=mx;dz=mz;
    }
  }
  const oldX = player.x, oldZ = player.z, oldY=player.y, wasGrounded = player.grounded;
  const wasSwimming = player.swimming;
  let target;
  if (wasGrounded || wasSwimming) {
    crossSlope(dx,dz,ride.active?0:draft);
    target = climbingSupport(player.x,player.z);
  } else {
    const x = oldX+dx, z = oldZ+dz, terrain = H(x,z);
    const ceiling = player.y + Math.max(0,player.vy*dt) + 0.035;
    const support = floeSupport(x,z,stoneTop(x,z,ceiling,terrain));
    const side = rockAt(x,Math.max(player.y,support)+0.20,z,0.09);
    if (terrain<=ceiling && (!side || support>terrain+0.02) && walkable(x,z)) {
      player.x=x; player.z=z; target=support;
    } else target=stoneTop(oldX,oldZ,ceiling,ground);
    const impactSpeed = Math.max(0,-player.vy);
    if (advanceFlight(player,target,dt)) {
      foxPose.impact = Math.min(1,impactSpeed/5);
      foxPose.landingTime = 0;
      const d=waterLevel(player.x,player.z)-target;
      if (!fox && d<=0.015 && target<=H(player.x,player.z)+0.02) footstep(player.x,player.z,false,player.wet,true,d);
      player.stride=0;
    }
  }
  const newLevel=waterLevel(player.x,player.z), waterDepth=newLevel-target;
  const touched = wasGrounded || wasSwimming || (player.vy<=0 && player.y<=newLevel-draft+0.04);
  const skimming=ride.active && ride.water;
  const floatRecovery=swimFromSlide>0 && waterDepth>.075;
  player.swimming = !skimming && touched && (floatRecovery || waterDepth > draft + (wasSwimming ? -0.055 : 0.08));
  if(skimming){
    player.y=Math.max(target,newLevel-slide.immersion);
    player.grounded=true;player.onStone=player.scrambling=false;player.vy=player.flight=0;
  }else if (player.swimming) {
    player.grounded=false; player.onStone=false; player.scrambling=false; player.vy=player.flight=0;
    const floatY=Math.max(target,newLevel-draft+0.018*Math.sin(player.stroke*4*Math.PI));
    const settle=floatRecovery ? 2.0+7.0*sm(.03,.47,.90-swimFromSlide) : 12;
    player.y=Math.max(target,player.y+(floatY-player.y)*-Math.expm1(-settle*dt));
  } else if (wasGrounded || wasSwimming || player.grounded) {
    const surfRise=ride.active?sm(.025,.24,waterDepth)*Math.max(0,waterDepth):0;
    player.y=target+surfRise;
    player.grounded=true; player.onStone=target>H(player.x,player.z)+0.012;
  }
  swimFromSlide=Math.max(0,swimFromSlide-dt);
  const submerged=newLevel-player.y;
  if (!wasGrounded && !wasSwimming && oldY>=level && submerged>0 && waterDepth>0.01) {
    const u=(oldY-level)/(oldY-level+submerged);
    wetContact(oldX+(player.x-oldX)*u,oldZ+(player.z-oldZ)*u,Math.min(1.2,0.45+0.16*(oldY-player.y)/dt),0.82);
  }
  const travel = Math.hypot(player.x-oldX, player.z-oldZ);
  const rise=player.y-oldY;
  const distance = wasGrounded && player.grounded ? Math.hypot(travel,rise) : player.swimming || player.grounded ? travel : 0;
  if (player.grounded && wasGrounded && !ride.active && travel>0.0001) {
    player.scrambling=Math.abs(rise)/travel > (player.scrambling ? 0.65 : 0.84);
  } else if (!player.grounded || !wasGrounded) player.scrambling=false;
  if (player.swimming) {
    player.stroke=(player.stroke+dt*(0.50+0.52*Math.min(2.5,travel/dt)))%1;
  }
  const speed = distance / dt, strideLen = 0.48 + 0.49 * sm(1.9, 4.2, speed);
  updateFox(dt,skimming?player.y:target,skimming?travel:distance,run,
    wasGrounded && player.grounded && ((!wasSliding && !ride.active) || (fox?.species.human && wasSliding && ride.active && !skimming)) ? rise : 0);
  if (fox) {
    const basis=foxBasis();
    const grounded=player.grounded && !player.swimming && !skimming;
    const force=grounded && ride.active && !player.onStone
      ? (fox.species.human?1.56:1)*sm(0,2,ride.speed)*(.84+.22*Math.abs(ride.lean)+.28*ride.dig) : 0;
    skid.shape[2]+=(force-skid.shape[2])*-Math.expm1(-16*dt);
    if(skid.shape[2]<.001)skid.shape[2]=0;
    if(force>0){
      skid.axis[0]=player.x; skid.axis[1]=player.z;
      skid.axis[2]=Math.sin(foxPose.yaw); skid.axis[3]=-Math.cos(foxPose.yaw);
      skid.shape[0]=fox.species.human ? .81 : Math.max(.6,fox.shoulderHeight);
      skid.shape[1]=fox.species.human ? .43 : Math.max(.35,.52*fox.shoulderHeight);
    }
    if(grounded && (!ride.active || fox.species.human) && fox.fitTerrain)
      fox.fitTerrain(player.x,foxPose.height,player.z,basis,fox.species.human?bootSupport:climbingSupport,dt);
    const shadow=grounded || ride.active ? fox.sampleGroundShadow(player.x,foxPose.height,player.z,basis) : null;
    const pads=shadow?.paws;
    pivots.update(pawTracks && grounded && !ride.active && !player.onStone ? shadow : null,terrainFloor,waterLevel);
    pawContacts.update(pads,grounded && !ride.active,
      travel>.0001 || Math.abs(foxPose.turn)>.0001 || !wasGrounded);
    if(ride.active) traceSkid(pads,dt);
    else for(const spot of skidSites) spot.active=false;
    swimmerWake.update(fox,[player.x,foxPose.height,player.z],basis,
      (player.x-oldX)/dt,(player.z-oldZ)/dt,dt,simT,player.swimming||skimming,night,grounded && !ride.active,skimming);
  }
  const phase = player.grounded ? player.stride + distance / strideLen : 0;
  if (phase >= 1 && !fox) {
    player.foot = -player.foot;
    const u = (1 - player.stride) * strideLen / distance;
    const x = oldX + (player.x - oldX) * u + Math.cos(foxPose.yaw) * 0.11 * player.foot;
    const z = oldZ + (player.z - oldZ) * u + Math.sin(foxPose.yaw) * 0.11 * player.foot;
    const soil=H(x,z), support=player.onStone?stoneTop(x,z,player.y+0.15,soil):soil;
    const footDepth=waterLevel(x,z)-support;
    if (footDepth>0.015) {
      footstep(x,z,true,player.wet,speed>2.6,footDepth);
    } else if (support<=soil+0.02) footstep(x,z,false,player.wet,speed>2.6);
  }
  player.stride = phase % 1;
  const bob = (0.014 + 0.014 * sm(2, 4.2, speed)) * Math.min(1, speed) * Math.sin(player.stride * Math.PI) ** 2;
  player.bob += (bob - player.bob) * -Math.expm1(-24 * dt);
  player.wet = submerged>0.035 ? 1 : Math.max(skimming ? .46 : 0,player.wet-dt/9);
  if (!GRASS_LAB) {
    const hull=fox?.waterline;
    brush.advance(player.x, player.y, player.z, dt,foxPose.yaw,
      hull ? Math.min(.72,.84*hull.halfLength) : 0,
      hull ? Math.min(.86,.37+.97*hull.halfWidth+(ride.active?.10:0)) : .69);
  }
}

function toggleAvenTail() {
  const gathered=fox.toggleTail();
  document.getElementById('bTail').setAttribute('aria-pressed',String(gathered));
}

function jump() {
  if (!started || menu.open || capture?.viewing || player.swimming || slide.ride.water) return;
  if (slide.ride.active && player.grounded) slide.reset();
  if (player.grounded) {
    if (fox) fox.beginJump();
    else requestJump(player);
  }
  else if (player.vy < 0) jumpBuffer = 0.12;
}

// ---------------------------------------------------------------- render
const SUN = norm([-0.96, 0.316, -0.045]), SUNCOL = [5.85, 4.22, 2.55], PLANET = skyBodies.amber, MOONCOL = [0.19, 0.29, 0.55];
let night = 0, nightTarget = 0, sheet = 0, grassDrawn = 0;
function norm(v) { const l = Math.hypot(...v); return v.map((x) => x / l); }
function bakeFloraSpill(plants) {
  const size = 2 * EXTENT, perMetre = size / EXTENT;
  const energy = new Float32Array(size * size * 5);
  function stamp(x,y,z,radius,pigment,power){
    const cx = (x + WORLD_HALF) * perMetre - 0.5, cz = (z + WORLD_HALF) * perMetre - 0.5, r = radius * perMetre;
    for (let j = Math.max(0, Math.ceil(cz - r)); j <= Math.min(size - 1, cz + r); j++) {
      for (let k = Math.max(0, Math.ceil(cx - r)); k <= Math.min(size - 1, cx + r); k++) {
        const weight = Math.max(0, 1 - ((cx-k)**2 + (cz-j)**2) / (r*r)) ** 2 * power;
        const q = (j * size + k) * 5;
        for (let channel = 0; channel < 3; channel++) energy[q + channel] += pigment[channel] * weight;
        energy[q + 3] += y * weight;
        energy[q + 4] += weight;
      }
    }
  }
  for (let i = 0; i < plants.P.length; i += 4) {
    const type = plants.F[i + 3];
    if (type < 4) continue;
    const [x, y, z] = plants.P.subarray(i, i + 3);
    // One source per cup or bell, irrespective of how many strips form its petals.
    if (i && x === plants.P[i - 4] && z === plants.P[i - 2]) continue;
    const extent = plants.F[i + 1] * plants.P[i + 3], radius = extent * (type === 4 ? 0.90 : 1.65);
    const siteHue = x * 0.21 + z * 0.17;
    const hue = type > 4 ? plants.S2[i + 3] : siteHue - Math.floor(siteHue);
    const pigment = understoryPigment(type, hue);
    stamp(x,y+extent*.65,z,radius,pigment,type===6?.23:type===5?.64:.26);
  }
  // Broad, low reflected light from luminous gills, baked once per colony.
  if(SPECIMEN)for(const {x,z,scale} of drumcapBeds){
    stamp(x,H(x,z)+Math.min(.75,.4*scale),z,1.28*scale,[.17,.55,.65],.43);
  }
  const rgba = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const k = 5 * i, w = energy[k + 4];
    for (let c = 0; c < 3; c++) rgba[4*i + c] = Math.round(255 * (1 - Math.exp(-energy[k+c])));
    if (w) {
      const weight = (rgba[4*i] + rgba[4*i + 1] + rgba[4*i + 2]) / 3;
      rgba[4*i + 3] = Math.round(weight * Math.min(1, Math.max(0, (energy[k + 3] / w + 4) / 32)));
    }
  }
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE10);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}
const valleyShadows = createShadows(gl, lightMode ? 512 : phone ? 1024 : touch ? 1536 : 2560, WORLD_HALF, 3, [
  { source: TERRAIN, draw() { gl.bindVertexArray(near.vao); gl.drawElements(gl.TRIANGLES, near.count, gl.UNSIGNED_INT, 0); } },
  { source: ROCK, draw: () => drawRocks() },
  // Keep collectible lanterns out of the static depth atlas.
  ...(specimens ? [{source:SPECIMEN,setup:p=>gl.uniform1i(gl.getUniformLocation(p,'uPicked'),7),
    draw(){
      gl.bindVertexArray(specimens.vao);
      gl.drawElements(gl.TRIANGLES,specimens.count,gl.UNSIGNED_INT,0);
    }}] : []),
  { source: CANOPY, slices: 3, fragmentSource: `#version 300 es
precision highp float;
centroid in vec2 vBlade; flat in float vTissue;
${sprayGLSL}
void main(){ if (vTissue>=0. && texture(uLeafSprays,sprayUV(vBlade.x,vBlade.y,0.,vTissue)).a<0.5) discard; }`,
    setup: p => gl.uniform1i(gl.getUniformLocation(p,'uLeafSprays'),20),
    draw: (i,slices) => drawForest(null,null,0,i,slices) },
  { source: JLEAF, slices: 4, fragmentSource: `#version 300 es
precision highp float;
centroid in vec2 vBlade; flat in vec4 vLeaf;
${sprayGLSL}
void main(){ if (texture(uLeafSprays, sprayUV(clamp(vBlade.x, 0., 1.), clamp(vBlade.y, -1., 1.), 1., vLeaf.y)).a < 0.5) discard; }`,
    setup: (p) => gl.uniform1i(gl.getUniformLocation(p, 'uLeafSprays'), 20), draw(i, slices) {
    // Each VAO starts at its tile in a contiguous buffer. Draw neighbouring
    // tiles together, spreading the forest across successive clock frames.
    const start = Math.floor(i * leaves.tiles.length / slices), end = Math.floor((i + 1) * leaves.tiles.length / slices);
    if (start === end) return;
    const first = leaves.tiles[start], last = leaves.tiles[end - 1];
    gl.bindVertexArray(first.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, leaves.verts, last.start + last.count - first.start);
  } },
// Low graphics uses each tree's smallest crown mesh. It still blocks the
// sun in the volume and on the ground, even when small understory is omitted.
].filter(caster => !lightMode || caster.source !== JLEAF));
// the night sky turns about a tilted pole, once in about fifteen minutes
const POLE = norm([0.25, 0.8, 0.55]), skyTurn = new Float32Array(9);
function turnSky(t) {
  const a = t * 0.007 + skyOffset, c = Math.cos(a), s = Math.sin(a), k = 1 - c, [x, y, z] = POLE;
  skyTurn.set([c + x * x * k, y * x * k + z * s, z * x * k - y * s, x * y * k - z * s, c + y * y * k, z * y * k + x * s, x * z * k + y * s, y * z * k - x * s, c + z * z * k]);
}

// ---------------------------------------------------------------- the day
// Tarn's star crosses the sky about the same pole the stars turn on. Seen from this valley it never climbs past 33
// degrees: a long low afternoon, a sunset in the south-west, a night a little longer than the day, a sunrise in the
// north-east. The hand-set afternoon is where the clock stands until it is let run.
const SHADOW_STEP = 0.012, TIMELAPSE_SHADOW_STEP = 0.094, EXTINCTION = [0.06, 0.12, 0.27];
// relative air mass toward a star `y` (the sine of its elevation) above the horizon (Kasten and Young, 1989)
const airMass = (y) => 1 / (Math.max(y, 0) + 0.50572 * Math.pow(96.07995 - Math.asin(Math.max(-1, Math.min(1, y))) * 180 / Math.PI, -1.6364));
const SET_AIR = airMass(SUN[1]);
let day = 'still', dayAngle = 0, skyOffset = 0, timelapseElapsed = null, weatherLead = 0, cloudMotion = 0;
let starDirection = SUN, starColor = SUNCOL, starTint = [1, 1, 1], cloudTint = starTint;
// the two star layers in use (fading from, fading to), the clock angles they were baked for, and whether they must be
// baked afresh (the clock jumped) or the hand-set star restored to layer 0
const shadowKeys = { angles: [0, 0], layers: [0, 2], blend: 0, stale: true, moved: false, pending: null };
const animalShadow = createAnimalShadow(gl, TEST || lowMemoryPhone ? 1 : lightMode ? 160 : touch ? 256 : 384);
let castStrength = 0, shadowActor = null, shadowTime = -Infinity;
const shadowOrigin = new Float32Array(3), shadowLight = new Float32Array(3);
let shadowYaw = 0;
function starAt(a) {
  const c = Math.cos(a), s = Math.sin(a), [x, y, z] = POLE, [u, v, w] = SUN, d = (u * x + v * y + w * z) * (1 - c);
  return [u * c + (y * w - z * v) * s + x * d, v * c + (z * u - x * w) * s + y * d, w * c + (x * v - y * u) * s + z * d];
}
/** Put the star where the clock says, colour its light by the air it crosses, and keep its shadow up with it. */
function placeStar() {
  if (day === 'still') {
    starDirection = SUN; starColor = SUNCOL; starTint = cloudTint = [1, 1, 1];
    if (shadowKeys.moved) { valleyShadows.rebake(0, SUN); shadowKeys.layers = [0, 2]; shadowKeys.moved = false; }
    shadowKeys.blend = 0; shadowKeys.stale = true; shadowKeys.pending = null;
    return;
  }
  starDirection = starAt(dayAngle);
  const y = starDirection[1], air = airMass(y) - SET_AIR, up = sm(-0.035, 0.03, y);
  starTint = EXTINCTION.map((k) => Math.min(1.15, Math.exp(-k * air)) * up);
  starColor = SUNCOL.map((c, i) => c * starTint[i]);
  // the deck stands high enough to keep the star a little after the valley has lost it
  const high = airMass(y + 0.035) - SET_AIR, lit = sm(-0.09, -0.015, y);
  cloudTint = EXTINCTION.map((k) => Math.min(1.15, Math.exp(-k * high)) * lit);
  night = nightTarget = sm(0.035, -0.15, y);
  if (y < -0.04) return; // under the horizon its last shadow fades out with its light
  const [from, to] = shadowKeys.angles;
  const step = timelapseElapsed === null ? SHADOW_STEP : TIMELAPSE_SHADOW_STEP;
  if (shadowKeys.stale || dayAngle < from || dayAngle >= to + step) {
    if (shadowKeys.moved || dayAngle !== 0) valleyShadows.rebake(shadowKeys.layers[0], starDirection);
    shadowKeys.angles = [dayAngle, dayAngle + step];
    shadowKeys.pending = valleyShadows.prepare(shadowKeys.layers[1], starAt(dayAngle + step));
    shadowKeys.stale = false;
  } else if (dayAngle >= to) {
    // A long frame can cross the boundary. Finish the target before making it current.
    if (shadowKeys.pending) valleyShadows.advance(shadowKeys.pending, valleyShadows.passes);
    shadowKeys.layers.reverse();
    shadowKeys.angles = [to, to + step];
    shadowKeys.pending = valleyShadows.prepare(shadowKeys.layers[1], starAt(to + step));
  }
  shadowKeys.moved = true;
  const phase = Math.max(0, Math.min(1, (dayAngle - shadowKeys.angles[0]) / (shadowKeys.angles[1] - shadowKeys.angles[0])));
  // Build ahead during the first quarter of the interval. No extra depth
  // layers are needed, including on a phone or after pausing the clock.
  if (shadowKeys.pending && (day === 'running' || phase > 0)) {
    const job = shadowKeys.pending;
    const due = Math.ceil(phase * 4 * valleyShadows.passes) - job.cursor;
    if (valleyShadows.advance(job, Math.max(1, due))) shadowKeys.pending = null;
  }
  shadowKeys.blend = shadowKeys.pending ? 0 : sm(0.25, 1., phase);
}
function advanceDay(dt) {
  if (day !== 'running') return dt;
  let skyDt = dt;
  if (timelapseElapsed !== null) {
    const end = Math.min(TIMELAPSE_SECONDS, timelapseElapsed + dt);
    skyDt = timelapseTravel(end) - timelapseTravel(timelapseElapsed);
    if (end === TIMELAPSE_SECONDS) {
      day = 'paused';
      skyDt += dt - (end - timelapseElapsed);
      timelapseElapsed = null;
      refreshDayControls();
    } else timelapseElapsed = end;
  }
  dayAngle += DAY_RATE * skyDt;
  // Keep the angle continuous across midnight so the shadow queue stays valid.
  skyOffset = (skyOffset - DAY_RATE * skyDt - 0.007 * dt) % (2 * Math.PI);
  return skyDt;
}

function refreshDayControls() {
  const lapse = timelapseElapsed !== null;
  document.getElementById('bDay').setAttribute('aria-pressed', String(day === 'running' && !lapse));
  const button = document.getElementById('bTimelapse');
  button.setAttribute('aria-pressed', String(lapse));
}

function startDay() {
  if (day === 'still') dayAngle = night > 0.5 ? -2.55 : 0;
  day = 'running';
}

function toggleDay() {
  if (timelapseElapsed !== null) {
    timelapseElapsed = null;
  } else if (day === 'running') day = 'paused';
  else startDay();
  refreshDayControls();
}

function toggleTimelapse() {
  if (timelapseElapsed === null) {
    startDay();
    timelapseElapsed = 0;
  } else {
    timelapseElapsed = null;
    day = 'paused';
  }
  refreshDayControls();
}

let frameNumber = 0, lightDirection = SUN, lightColor = SUNCOL, exposure = 0.95;
// First-order diffuse sky lighting. Compute its three RGB coefficients once
// for both the scene and the reflection, including dusk, overcast and flashes.
const ambientLight = new Float32Array(9);
const skyIrradiance = [0.049, 0.087, 0.133], soilBounce = [0.023, 0.021, 0.018];
const moonSky = [0.019, 0.032, 0.067], moonGround = [0.006, 0.009, 0.015];
const duskLoss = [0.22, 0.37, 0.30], sunwardFill = [0.016, 0.010, 0.002];
const overcastSky = [0.093, 0.105, 0.121], overcastGround = [0.035, 0.038, 0.044];
const flashLight = [0.15, 0.17, 0.26];
function updateAmbientLight(skyFlash) {
  const low = 1 - sm(0.03, 0.36, starDirection[1]);
  const day = 1 - night, deck = storm * 0.70;
  for (let i = 0; i < 3; i++) {
    const daylight = day * (1 - low * low * duskLoss[i]);
    const top = (skyIrradiance[i] + deck * (overcastSky[i] - skyIrradiance[i])) * daylight + moonSky[i] * night;
    const base = (soilBounce[i] + deck * (overcastGround[i] - soilBounce[i])) * daylight + moonGround[i] * night;
    ambientLight[i] = 0.5 * (top + base) + flashLight[i] * skyFlash * 0.55;
    ambientLight[3+i] = 0.5 * (top - base) + flashLight[i] * skyFlash * 0.45;
    ambientLight[6+i] = sunwardFill[i] * starTint[i] * daylight * (1 - storm);
  }
}
function windStrength() { return (rain && !TEST ? 1.18 : 1.12) + 0.7 * storm; }
function common(p, eye, VP, mirror, t) {
  gl.useProgram(p);
  if(p===CANOPY||p===JLEAF||p===PLANT||p===SPECIMEN||p===WATER_GRASS){
    gl.activeTexture(gl.TEXTURE5);gl.bindTexture(gl.TEXTURE_2D,branchTexture);
    gl.uniform1i(p.u('uBranchWind'),5);gl.uniform3fv(p.u('uBranchCentre'),branches.centre);
  }
  if(p===GRASS||p===TERRAIN||p===WATERP||p===WAKE_WATER||p===solveBlades||p===stampBlades){
    gl.activeTexture(gl.TEXTURE5);gl.bindTexture(gl.TEXTURE_2D,scarTexture);
    gl.uniform1i(p.u('uScars'),5);gl.uniform3fv(p.u('uScarCentre'),scars.centre);
  }
  if (p.worldFrame === undefined) {
    gl.uniform1i(p.u('uCastDepth'),29);
    gl.uniform1i(p.u('uFloorScan'),31);
    gl.uniform1i(p.u('uSurface'),28);
    gl.uniform1i(p.u('uMeadowColour'),30);
    gl.uniform1i(p.u('uBarkColor'),26); gl.uniform1i(p.u('uBarkNormal'),27);
    gl.uniform1i(p.u('uOceanAtlas'),18); gl.uniform1i(p.u('uLeafSprays'), 20); gl.uniform1i(p.u('uRockSurface'), 19); gl.uniform1i(p.u('uGusts'),16); gl.uniform1i(p.u('uTrailMaterial'),17);
    gl.uniform1i(p.u('uShadows'), 9); gl.uniform1i(p.u('uFloraSpill'), 10);
    gl.uniform1i(p.u('uClouds'), 11); gl.uniform1i(p.u('uCanopy'), 12);
    gl.uniform1i(p.u('uBendTex'), 13); gl.uniform1i(p.u('uValleyGround'), 14); gl.uniform2fv(p.u('uGroundRange'), heightRange);
    gl.uniform1i(p.u('uGlow'), 0); gl.uniform1i(p.u('uGround'), 1); gl.uniform1i(p.u('uWear'), 7);
    gl.uniform1i(p.u('uMilky'), 8); gl.uniform1i(p.u('uRefl'), 2); gl.uniform1i(p.u('uUnder'), 15);
    gl.uniform3fv(p.u('uPlanetDir'), PLANET);
    gl.uniform1f(p.u('uHDR'), HDR ? 1 : 0); gl.uniform1f(p.u('uExtent'), EXTENT);
  }
  if (p.worldFrame !== frameNumber) {
    p.worldFrame = frameNumber;
    if (p === TERRAIN || p === ROCK || p === GRASS) {
      gl.uniform3f(p.u('uCastArea'),player.x,player.z,castStrength);
      if (castStrength) gl.uniformMatrix4fv(p.u('uCastVP'),false,animalShadow.matrix);
    }
    gl.uniform4fv(p.u('uCloudEye'), clouds.eyeUniform); gl.uniform4fv(p.u('uLastCloudEye'), clouds.lastEyeUniform);
    gl.uniform3f(p.u('uCloudLayerMix'), clouds.front, clouds.blend, clouds.lastLayer);
    gl.uniform3fv(p.u('uSunDir'), lightDirection); gl.uniform3fv(p.u('uSunCol'), lightColor);
    gl.uniformMatrix3fv(p.u('uAmbientLight'), false, ambientLight);
    gl.uniform3fv(p.u('uStarDir'), starDirection); gl.uniform3fv(p.u('uStarTint'), starTint); gl.uniform3fv(p.u('uCloudTint'), cloudTint);
    if (p.shadowVersion !== valleyShadows.version) {
      p.shadowVersion = valleyShadows.version;
      gl.uniformMatrix4fv(p.u('uLightVP[0]'), false, valleyShadows.matrices);
    }
    gl.uniform2i(p.u('uSunLayers'), shadowKeys.layers[0], shadowKeys.layers[1]); gl.uniform1f(p.u('uSunBlend'), shadowKeys.blend);
    gl.uniform2f(p.u('uWindFrame'),wind.travel,wind.mix);

    gl.uniform1f(p.u('uNight'), night);
    if(p===TERRAIN || p===GRASS || p===SPECIMEN || p===WATERP || p===WAKE_WATER || p===current.shader) {
      gl.uniform4fv(p.u('uEmbers'),fields.light);
      const echo=activities?.wave;
      gl.uniform4f(p.u('uPracticeWave'),echo?.x??0,echo?.z??0,echo?.radius??0,echo ? Math.min(1,echo.age*3) : 0);
    }
    if (p === ANIMAL && player.wet > 0.) {
      gl.uniform1f(p.u('uAnimalWaterLevel'), waterLevel(player.x,player.z));
    }
    gl.uniform1f(p.u('uExposure'), exposure); gl.uniform1f(p.u('uTime'), t);
    gl.uniform1f(p.u('uWaveStorm'),storm);
    gl.uniform1f(p.u('uStorm'), storm); gl.uniform1f(p.u('uFlash'), flash * storm * (0.3 + 0.7 * night));
    gl.uniform1f(p.u('uSheet'), sheet); gl.uniformMatrix3fv(p.u('uSky'), false, skyTurn);
    gl.uniform1f(p.u('uWind'), windStrength());
    if (p === GRASS || p === CANOPY || p === JLEAF || p === PLANT || p === SPECIMEN) {
      gl.uniform3f(p.u('uBrush'), player.x, player.z, brush.cells.size ? 1 : 0);
    }
    gl.uniform1f(p.u('uSurfaceMix'),surface.textureMix);
  }
  gl.uniformMatrix4fv(p.u('uVP'), false, VP); gl.uniform3fv(p.u('uCam'), eye);
  gl.uniform1f(p.u('uLocalAirReach'), mirror > 0 ? localAirReach : 0);
  gl.uniform1f(p.u('uMirror'), mirror); gl.uniform1f(p.u('uClip'), mirror < 0 ? reflectionLevel - 0.02 : -1e9);
}
const indexedMultiDraw = !phone && gl.getExtension('WEBGL_multi_draw');
function drawIndexedPatches(mesh, planes, eye, focalPixels, waterRegion, useWater) {
  const { drawCounts, byteOffsets } = mesh;
  let runs = 0, end = -1, activeShader;
  for (const patch of mesh.patches) {
    if (outsideView(planes, patch, patch.width, patch.depth)) continue;
    if (waterRegion) {
      const touchesWake = patch.x0 <= waterRegion[2] && patch.x0 + patch.width >= waterRegion[0]
        && patch.z0 <= waterRegion[3] && patch.z0 + patch.depth >= waterRegion[1];
      const shader = touchesWake ? WAKE_WATER : WATERP;
      if (shader !== activeShader) {
        // Preserve the transparent surface's original patch order.
        submitIndexedRuns(mesh,runs);
        runs = 0; end = -1; activeShader = shader;
        useWater(shader);
      }
    }
    let first = patch.first, last = patch.end;
    if (eye) {
      const dx = Math.max(patch.x0 - eye[0], 0, eye[0] - patch.x0 - patch.width);
      const dz = Math.max(patch.z0 - eye[2], 0, eye[2] - patch.z0 - patch.depth);
      const threshold = Math.max(25, patch.error * focalPixels / 1.5);
      if (dx * dx + dz * dz > threshold * threshold) { first = patch.coarseFirst; last = patch.coarseEnd; }
    }
    if (end !== first) {
      byteOffsets[runs] = first * Uint32Array.BYTES_PER_ELEMENT;
      drawCounts[runs++] = 0;
    }
    drawCounts[runs - 1] += last - first;
    end = last;
  }
  submitIndexedRuns(mesh,runs);
}
function drawMountainPatches(mesh, planes) {
  const runs = visibleMountainRuns(mesh, planes);
  submitIndexedRuns(mesh,runs);
}
function submitIndexedRuns(mesh,runs) {
  const { drawCounts, byteOffsets } = mesh;
  if (!runs) return;
  gl.bindVertexArray(mesh.vao);
  if (indexedMultiDraw && runs > 1) {
    indexedMultiDraw.multiDrawElementsWEBGL(gl.TRIANGLES, drawCounts, 0, gl.UNSIGNED_INT, byteOffsets, 0, runs);
  } else {
    for (let i = 0; i < runs; i++) gl.drawElements(gl.TRIANGLES, drawCounts[i], gl.UNSIGNED_INT, byteOffsets[i]);
  }
}
function meadowFields(tile) {
  const waves = night>0 ? grassPulses.tiles[tile]<<3 : 0;
  if(mode===DENSE) return waves | (night > 0 ? 7 : 6);
  return waves | (night > 0 && terrainState.glow.textureCache.tileBlocks[tile] ? 1 : 0) |
    (terrainState.moisture.textureCache.tileBlocks[tile] ? 2 : 0) | (terrainState.wear.textureCache.tileBlocks[tile] ? 4 : 0);
}
function drawScene(eye, b, VP, mirror, t, opts) {
  const smallMirror = touch && mirror<0;
  const landscapeOnly = lowMemoryPhone && smallMirror;
  const planes = prepareViewPlanes(VP, mirror, opts.crop);
  gl.depthMask(true); gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE); gl.frontFace(mirror < 0 ? gl.CW : gl.CCW);
  common(TERRAIN, eye, VP, mirror, t);
  setSkid(gl,TERRAIN,skid);
  if (opts.shadow) {
    const shadow=opts.shadow;
    gl.uniform4f(TERRAIN.u('uFoxShadow'),shadow.x,shadow.z,foxPose.yaw,1/(1+1.8*Math.max(0,player.y-H(player.x,player.z))));
    gl.uniform2f(TERRAIN.u('uShadowSize'),shadow.length,shadow.width);
    gl.uniform4fv(TERRAIN.u('uPawShadow[0]'),shadow.paws);
  } else gl.uniform4f(TERRAIN.u('uFoxShadow'),0,0,0,0);
  drawIndexedPatches(near, planes, eye, opts.px * 400 / opts.tanY);
  drawMountainPatches(far, planes);
  if(pawTracks) pawTracks.draw(VP,mirror,mirror<0 ? reflectionLevel-.02 : -1e9,lightDirection,skid);
  common(ROCK, eye, VP, mirror, t); drawRocks(VP, mirror, opts.px * 400 / opts.tanY, planes);
  gl.disable(gl.CULL_FACE);
  if (!outsideView(planes,fallsBounds,metres(7.8),metres(4.2))) {
    common(cascade.curtain,eye,VP,mirror,t); cascade.sheet();
  }
  let boundCaps=false;
  if(specimens) for(const bed of specimens.batches){
    if(outsideView(planes,bed,bed.width,bed.depth))continue;
    const distant=(touch && mirror<0) || (eye[0]-bed.x)**2+(eye[2]-bed.z)**2>bed.reach**2;
    if(!boundCaps){
      boundCaps=true;
      common(SPECIMEN,eye,VP,mirror,t);
      gl.uniform4fv(SPECIMEN.u('uFront[0]'),activities.fronts);
      gl.uniform1i(SPECIMEN.u('uPicked'),activities.picked);
      gl.uniform1i(SPECIMEN.u('uHits'),activities.hits);
      gl.bindVertexArray(specimens.vao);
    }
    const first=distant?specimens.count+bed.farFirst:bed.first;
    gl.drawElements(gl.TRIANGLES,distant?bed.farCount:bed.count,gl.UNSIGNED_INT,first*4);
  }
  if (opts.avatar && !landscapeOnly) drawFox(eye, VP, mirror, t);
  wildlife?.draw(planes, eye, t, p => common(p, eye, VP, mirror, t));
  common(RIDGE_TREES,eye,VP,mirror,t);
  let ridgeStart = null, ridgeCount = 0;
  const ridge = far.trees;
  for (const cell of ridge.cells) {
    if (outsideView(planes,cell,ridge.width)) continue;
    if (ridgeStart && ridgeStart.start+ridgeCount !== cell.start) {
      gl.bindVertexArray(ridgeStart.vao);
      gl.drawArraysInstanced(gl.TRIANGLES,0,ridge.vertices,ridgeCount);
      ridgeStart = null;
    }
    if (!ridgeStart) { ridgeStart=cell; ridgeCount=0; }
    ridgeCount += cell.count;
  }
  if (ridgeStart) {
    gl.bindVertexArray(ridgeStart.vao);
    gl.drawArraysInstanced(gl.TRIANGLES,0,ridge.vertices,ridgeCount);
  }
  const coverage = mirror > 0 && Boolean(post.ms) && !opts.crop;
  if (coverage) { gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); gl.colorMask(true,true,true,false); }
  common(CANOPY, eye, VP, mirror, t);
  gl.uniform1i(CANOPY.u('uCoverage'),coverage);
  gl.uniform1i(CANOPY.u('uNearLeaves'),mirror>0);
  // Keep the actual reflected landscape. The recovery path uses the
  // skyline meshes and omits small moving details from the second view.
  drawForest(planes,eye,landscapeOnly ? 0 : opts.px * (smallMirror ? 155 : phone ? 310 : 400) / opts.tanY);
  if (!landscapeOnly) {
    common(JLEAF, eye, VP, mirror, t);
    gl.uniform1i(JLEAF.u('uCoverage'),coverage);
    leaves.draw(planes, eye, smallMirror ? 0.36 : mirror < 0 ? 0.62 : 1);
    if (coverage) { gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE); gl.colorMask(true, true, true, true); }
    common(sailwings.shader, eye, VP, mirror, t); sailwings.draw(t, planes, eye, b.f, mirror);
    if (plants) { common(PLANT, eye, VP, mirror, t); plants.draw(planes, eye, smallMirror ? 0.44 : mirror < 0 ? 0.72 : 1); }
  }
  if (opts.grass) {
    common(GRASS, eye, VP, mirror, t);
    if (grassPulses.update(simT)) gl.uniform4fv(GRASS.u('uGrassPulses[0]'),grassPulses.waves);
    if (bladeContact) {
      gl.uniform1i(GRASS.u('uContactEnabled'), Number(contactOn && Boolean(fox) && started && bladeContact.stats.roots > 0));
      gl.uniform1i(GRASS.u('uMarkContact'), Number(markContacts));
      gl.uniform1i(GRASS.u('uStillGrass'), Number(stillGrass));
      bladeContact.bind(GRASS);
    }
    grassDrawn = grass.draw(planes, eye, grassDensity, meadowFields);
  }
  // Shade the sky only through gaps left in the opaque scene.
  gl.depthMask(false); gl.depthFunc(gl.LEQUAL);
  gl.bindVertexArray(null); // The sky only uses gl_VertexID.
  common(SKY, eye, VP, mirror, t);
  gl.uniform2fv(SKY.u('uJitter'), opts.jitter); gl.uniform3fv(SKY.u('uR'), b.r); gl.uniform3fv(SKY.u('uU'), b.u); gl.uniform3fv(SKY.u('uF'), b.f); gl.uniform2f(SKY.u('uTan'), opts.tanX, opts.tanY);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  // Each star pixel inherits the transmittance written by the actual globe, moon, ring and cloud shaders.
  if (night > 0) {
    common(STARS, eye, VP, mirror, t); gl.uniform1f(STARS.u('uPx'), opts.px);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.DST_ALPHA, gl.ONE, gl.ZERO, gl.ONE);
    gl.bindVertexArray(vStars); gl.drawArrays(gl.POINTS, 0, STAR_N); gl.disable(gl.BLEND); gl.bindVertexArray(null);
  }
  if (mirror < 0 && !landscapeOnly) {
    gl.enable(gl.BLEND);
    drawWingGlass(eye, VP, mirror, t);
    gl.disable(gl.BLEND);
  }
  gl.depthMask(true); gl.depthFunc(gl.LESS);
}

function drawWingGlass(eye, VP, mirror, t) {
  common(sailwings.shader, eye, VP, mirror, t);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
  sailwings.drawWings();
}

function foxBasis() {
  const { yaw, pitch, roll } = foxPose;
  const { f, r, u } = camBasis(yaw, pitch);
  const c = Math.cos(roll), s = Math.sin(roll);
  // The asset faces +Z. A fox facing the camera's forward direction has
  // its local +X on the camera's left.
  const side = r.map((v, i) => -v*c - u[i]*s);
  const up = u.map((v, i) => v*c - r[i]*s);
  return [...side, ...up, ...f];
}

function drawFox(eye, VP, mirror, t) {
  common(fox.shader, eye, VP, mirror, t);
  const charge=fox.shader.u('uCharge');
  gl.uniform1f(charge,chargeLight(bend.state));
  fox.draw([player.x, foxPose.height, player.z], foxBasis(), player.wet);
  gl.uniform1f(charge,0); // The animal program is shared with wildlife.
}

function render(t, camOverride, glowTexture = texGlow, dt = 0) {
  // Bound the combined scene, reflection and post-processing targets on tablets.
  // Don't supersample a large desktop past 5.3 MP. With 4x HDR MSAA,
  // each extra megapixel alone costs 48 MB for multisample colour/depth.
  const pixels = Math.max(1, canvas.clientWidth * canvas.clientHeight);
  const budget = phone ? (lightMode ? 245_000 : 440_000)
    : lightMode ? 450_000 : Math.max(pixels,5_300_000);
  const pixelCap = TEST ? 2 : Math.sqrt(budget / pixels);
  const dpr = Math.min(devicePixelRatio || 1, touch ? 1.5 : 2, pixelCap) * renderScale;
  // Keep the expensive 3D passes inside the established scene budget.
  // The inexpensive final reconstruction runs on a sharper, stable canvas.
  const sceneWidth = Math.max(1,Math.floor(canvas.clientWidth*dpr));
  const sceneHeight = Math.max(1,Math.floor(canvas.clientHeight*dpr));
  const displayDpr = mobileReconstruction ?
    Math.min(devicePixelRatio || 1,2,Math.sqrt(760_000/pixels)) : dpr;
  const outputWidth = Math.max(1,Math.floor(canvas.clientWidth*displayDpr));
  const outputHeight = Math.max(1,Math.floor(canvas.clientHeight*displayDpr));
  const w = reconstruct ? Math.max(1, Math.floor(sceneWidth*.75)) : sceneWidth;
  const h = reconstruct ? Math.max(1, Math.floor(sceneHeight*.75)) : sceneHeight;
  const output = capture?.outputSize;
  const outWidth = output?.width ?? outputWidth, outHeight = output?.height ?? outputHeight;
  if (canvas.width !== outWidth) canvas.width = outWidth;
  if (canvas.height !== outHeight) canvas.height = outHeight;
  const fov = started && thirdPerson && fox && !camOverride && !GRASS_LAB ? CHASE_FOV+.065*surfCamera : 1.15;
  const aspect = w / h, tanY = Math.tan(fov / 2), tanX = tanY * aspect;
  const cam = camOverride || playerCamera(dt);
  const avatar = Boolean(fox && (thirdPerson || labView) && !camOverride && started && chase.arm > 0.7);
  const shadow=avatar && !player.swimming && fox.sampleGroundShadow(player.x,foxPose.height,player.z,foxBasis());
  const b = camBasis(cam.yaw, cam.pitch);
  ensurePost(w, h);
  const jitter = cameraJitter(post.previous, cam.eye, b.f, t, w, h);
  const stableVP = viewProj(cam.eye, b, fov, aspect), VP = stableVP.slice();
  for (let i = 0; i < 16; i += 4) {
    VP[i] += jitter.offset[0] * VP[i + 3]; VP[i + 1] += jitter.offset[1] * VP[i + 3];
  }
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, glowTexture);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texGround);
  gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, texWear);
  if (uploadedWind !== wind.version) {
    gl.activeTexture(gl.TEXTURE0+16);
    gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,wind.size,wind.size,gl.RGBA,gl.UNSIGNED_BYTE,wind.bytes);
    gl.generateMipmap(gl.TEXTURE_2D);
    uploadedWind = wind.version;
  }
  if(branches.centre[2]){
    gl.activeTexture(gl.TEXTURE5);gl.bindTexture(gl.TEXTURE_2D,branchTexture);
    gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,branches.size,branches.size,gl.RGBA,gl.UNSIGNED_BYTE,branches.pixels);
  }
  if(contacts.marks.length||fields.gusts.length){
    if(scars.paint(contacts.marks,player.x,player.z,fields.gusts)){
      gl.activeTexture(gl.TEXTURE5);gl.bindTexture(gl.TEXTURE_2D,scarTexture);
      gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,scars.size,scars.size,gl.RGBA,gl.UNSIGNED_BYTE,scars.pixels);
    }
  }else scars.centre[2]=0;
  if (brush.dirty) {
    gl.activeTexture(gl.TEXTURE13); gl.bindTexture(gl.TEXTURE_2D, bendTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, brush.size, brush.size, gl.RGBA, gl.UNSIGNED_BYTE, brush.bytes);
    brush.dirty = false;
  }
  sheet = terrainState?.moisture.sheet ?? 0;
  placeStar();
  // The eye opens a little while the sun slips behind the rim. Full night has
  // its own moonlit exposure, so the stars and vascular light keep their colour.
  const twilight = 1 - sm(0.01, 0.27, starDirection[1]);
  exposure = 0.78 + 0.47 * night + storm * (0.03 + 0.27 * night) + 0.36 * twilight * (1 - night);
  turnSky(t);
  uploadSurfaceWaves();
  wildlife?.update(t, cam.eye, fox?.species.id);
  frameNumber++;
  earthRocks.prepare(fields.active,bend.state);
  lightDirection = norm(starDirection.map((v, i) => v * (1 - night) + PLANET[i] * night));
  lightColor = starColor.map((v, i) => v * (1 - night) + MOONCOL[i] * night);
  // In phone recovery mode keep the terrain's contact shadow, without
  // skinning the entire character a second time for the depth pass.
  castStrength = avatar && ANIMAL_DEPTH && animalShadow && !player.swimming
    ? sm(.025,.14,lightDirection[1])*(1-.40*night)*(1-.68*storm) : 0;
  if (castStrength) {
    const idle = player.grounded && fox.gait === 'Idle' && Math.hypot(player.vx,player.vz)<.03 && !bend.state.pose;
    const reuseShadow = phone && idle && shadowActor === fox && t >= shadowTime && t-shadowTime < 1/30 &&
      Math.hypot(player.x-shadowOrigin[0],foxPose.height-shadowOrigin[1],player.z-shadowOrigin[2]) < .02 &&
      Math.abs(foxPose.yaw-shadowYaw) < .015 &&
      Math.hypot(lightDirection[0]-shadowLight[0],lightDirection[1]-shadowLight[1],lightDirection[2]-shadowLight[2]) < .005;
    if (!reuseShadow) {
      shadowOrigin.set([player.x,foxPose.height,player.z]);
      shadowLight.set(lightDirection);
      shadowYaw = foxPose.yaw;
      shadowActor = fox;
      shadowTime = t;
      animalShadow.render(ANIMAL_DEPTH,fox,shadowOrigin,foxBasis(),lightDirection);
    }
  } else shadowActor = null;
  updateAmbientLight(flash * storm * (0.3 + 0.7 * night));
  if (bladeContact && contactOn && fox && started) {
    bladeContact.advance(dt,player.x,foxPose.height,player.z,H(player.x,player.z),fox,foxBasis(),grass,p => {
      common(p,cam.eye,VP,1,t);
      gl.uniform2fv(p.u('uGrassHeight'),grass.heightRange);
      gl.uniform1i(p.u('uStillGrass'),Number(stillGrass));
    },coupled);
  }
  clouds.update(t, cam.eye, starDirection, sm(0, 0.41, starDirection[1]), storm, Boolean(camOverride), t + weatherLead, cloudMotion);
  const waterPlanes = prepareViewPlanes(VP, 1);
  const liftedWater=visibleCurrent(bend.state);
  const waterInView = liftedWater || flights.length ? [0,0,1,1] : waterBounds(wm.patches, VP, waterPlanes, outsideView, depthRange[0], w, h);
  const downsample = lowMemoryPhone ? 2 : 1;
  const rw = Math.max(1, w >> downsample), rh = Math.max(1, h >> downsample);
  const refresh = waterInView && (camOverride || (!phone && (player.swimming || slide.ride.water)) || refreshReflection(cam.eye,b.f,t,rw,rh,tanX,tanY));
  const needMirror=refresh || ((liftedWater || flights.length) &&
    (mirrorCrop[0]>0||mirrorCrop[1]>0||mirrorCrop[2]<1||mirrorCrop[3]<1));
  if (needMirror) {
    lastReflection=t;
    reflectedEye.set(cam.eye);
    reflectedForward.set(b.f);
    // One planar reflection shared by the lake and the uphill river. Near the stream it
    // follows the local water elevation. Reaches at other heights blend into a sky reflection.
    const channelX = riverX(cam.eye[2]), channelLevel = waterLevel(channelX, cam.eye[2]);
    const basinDistance = Math.hypot((cam.eye[0] - spring.x) / metres(18), (cam.eye[2] - spring.z) / metres(12));
    reflectionLevel = Math.max(spring.level * (1 - sm(1.5, 2.4, basinDistance)),
      channelLevel * (1 - sm(metres(5), metres(14), Math.abs(cam.eye[0] - channelX))));
    const outlet=outletAt(cam.eye[0],cam.eye[2]);
    if(outlet) reflectionLevel=outlet.level*(1-sm(outlet.width,outlet.width+metres(8),outlet.d));
    mirrorView.set(VP);
    mirrorRegion(waterInView,mirrorScale,rw,rh,mirrorCrop,mirrorBounds);
    reflectionVP.set(VP);
    for (let i = 0; i < 4; i++) reflectionVP[12 + i] += 2 * reflectionLevel * VP[4 + i];
    for (let i=0; i<16; i+=4) {
      reflectionVP[i] *= mirrorScale;
      reflectionVP[i+1] *= mirrorScale;
    }
    ensureRefl(rw, rh);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, reflFbo); gl.viewport(0, 0, rw, rh);
    gl.enable(gl.SCISSOR_TEST); scissorWater(mirrorCrop, rw, rh);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    drawScene([cam.eye[0], 2 * reflectionLevel - cam.eye[1], cam.eye[2]], b, reflectionVP, -1, t, {
      tanX: tanX / mirrorScale, tanY: tanY / mirrorScale, grass: false, px: rh / 800,
      jitter: [jitter.offset[0]*mirrorScale, jitter.offset[1]*mirrorScale], crop: mirrorCrop, avatar, shadow
    });
    gl.disable(gl.SCISSOR_TEST);
    gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.DEPTH_ATTACHMENT]);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, post.ms || post.resF); gl.viewport(0, 0, w, h);
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  drawScene(cam.eye, b, VP, 1, t, { tanX, tanY, grass: true, px: h / 800, jitter: jitter.offset, avatar, shadow });
  // Draw the wet bed into the existing refraction source. It never enters
  // the reflected scene or the shadow atlas.
  if (pondweed && waterInView) {
    common(WATER_GRASS, cam.eye, VP, 1, t);
    pondweed.draw(waterPlanes, cam.eye);
  }
  gl.enable(gl.BLEND);
  if (waterInView) {
    copyUnderwater(w, h, waterInView);
    gl.colorMask(true, true, true, false);
    const wakeRegion = swimmerWake.prepare(t);
    function useWater(shader) {
      const first = shader.worldFrame !== frameNumber;
      common(shader, cam.eye, VP, 1, t);
      if (!first) return;
      if (shader === WAKE_WATER) swimmerWake.bind(gl,shader);
      bindWaterView(shader,w,h,b.r,!needMirror);
    }
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, reflTex);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    if (!wakeRegion) useWater(WATERP);
    drawIndexedPatches(wm, waterPlanes, null, 0, wakeRegion, useWater);
  }
  gl.depthMask(false);
  gl.colorMask(true, true, true, true);
  if (waterInView && !outsideView(waterPlanes,fallsBounds,metres(7.8),metres(4.2))) {
    gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ZERO,gl.ONE_MINUS_SRC_ALPHA);
    common(cascade.spray,cam.eye,VP,1,t); cascade.drops(h*0.91);
  }
  if(spray.active(t)){
    gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ZERO,gl.ONE_MINUS_SRC_ALPHA);
    common(spray.shader,cam.eye,VP,1,t);
    spray.draw(t,h);
  }
  if(liftedWater || flights.length){
    gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ZERO,gl.ONE_MINUS_SRC_ALPHA);
    // Resolve the lake too, so the lifted sheet refracts the actual wake.
    copyUnderwater(w,h,waterInView);
    common(current.shader,cam.eye,VP,1,t);
    bindWaterView(current.shader,w,h,b.r,!needMirror);
    gl.depthMask(true);
    for(const shot of flights)current.draw(shot.bend.state,shot.fluid.parcels);
    if(liftedWater)current.draw(bend.state,fluid?.parcels||[]);
    gl.depthMask(false);
  }
  if(fields.active.length || contacts.marks.length || (bend.state.free && bend.state.power>=6) || air.wisps.length || debris.motes.length){
    common(elements.shader,cam.eye,VP,1,t);
    elements.draw(VP,b,t,fields.active,bend.state,groundOrWater,night,contacts.marks,air.wisps,waterLevel,terrainFloor,debris.motes);
  }
  drawWingGlass(cam.eye, VP, 1, t);
  // Stars have already consumed sky transmission. Only particle colour is additive here.
  gl.blendFunc(gl.ONE, gl.ONE);
  common(POINTS, cam.eye, VP, 1, t); gl.uniform1f(POINTS.u('uScale'), h * 0.9);
  if (night > 0.001 && (!camOverride || camOverride.motes)) { gl.uniform1i(POINTS.u('uRain'), 2); gl.bindVertexArray(vMotes); gl.drawArrays(gl.POINTS, 0, MOTE_N); }
  for (let i = 0; i < PODS; i++) stoneBuf.set([...podPosition(i, t), 0.36], i * 4);
  gl.bindBuffer(gl.ARRAY_BUFFER, stoneVbo); gl.bufferSubData(gl.ARRAY_BUFFER, 0, stoneBuf);
  gl.uniform1i(POINTS.u('uRain'), 3); gl.bindVertexArray(vStone); gl.drawArrays(gl.POINTS, 0, PODS);
  if (storm > 0.01) { common(RAINP, cam.eye, VP, 1, t); gl.bindVertexArray(vStreaks); gl.drawArrays(gl.LINES, 0, RAIN_STREAKS * 2); }
  if (boltLight > 0.02 && boltCount) { common(BOLTP, cam.eye, VP, 1, t); gl.uniform1f(BOLTP.u('uBolt'), boltLight); gl.bindVertexArray(vBolt); gl.drawArrays(gl.LINES, 0, boltCount); }
  common(POINTS, cam.eye, VP, 1, t);
  if (!camOverride) {
    if (rain) { gl.uniform1i(POINTS.u('uRain'), 1); gl.bindVertexArray(vRain); gl.drawArrays(gl.POINTS, 0, RAIN_N); }
  }
  gl.depthMask(true); gl.disable(gl.BLEND); gl.bindVertexArray(null); gl.colorMask(true, true, true, true);
  if (post.ms) {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, post.ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, post.resF);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  }
  postProcess(VP, cam.eye, b, w, h, t, tanX, tanY, jitter);
  post.previous = { vp: stableVP, eye: cam.eye.slice(), forward: b.f, time: t, phase: jitter.phase };
}

// ---------------------------------------------------------------- loop
const hud = Object.fromEntries(['hMode', 'hFps', 'hBar', 'hStep', 'hDense', 'hAwake', 'hMs', 'hMem', 'hUp', 'hPromise', 'hNote'].map((id) => [id.slice(1).toLowerCase(), document.getElementById(id)]));
const fmt = (n) => n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(Math.round(n));
const time = (ms) => ms < 0.1 ? Math.round(ms * 1000) + ' µs' : ms.toFixed(2) + ' ms';
const bytes = (n) => n >= 1 << 20 ? (n / (1 << 20)).toFixed(1) + ' MB' : Math.round(n / 1024) + ' KB';
let last = 0, wall = 0, acc = { frames: 0, t: 0, ms: 0, up: 0 }, sporeR = rng(77), sporeAcc = 0;
const layers = () => terrainState.layers;

function advanceWorld(dt) {
  simT += dt;
  stepPlayer(dt);
  advanceCurrent(dt);
  if(!menu.open && !gallery.open) activities?.advance(dt,player);
  riverEvents(simT, dt); advanceWater(dt); stepStorm(dt);
  if (rain) { sporeAcc += dt * 30; while (sporeAcc >= 1) { spore(sporeR, player.x, player.z); sporeAcc -= 1; } if (terrainState.moisture.sheet < 0.45) terrainState.moisture.rain(dt * 0.025); }
  const t0 = performance.now();
  for (const f of layers()) f.advance(dt);
  acc.ms += performance.now() - t0;
}

// Use a wall-clock window so a struggling phone gets relief within seconds.
// A single long frame (returning to the tab or starting a clip) cannot trigger a cut.
let perfT = [], renderScale = 1, warm = 0, windowTime = 0, coolUntil = 0;
const savedLimit = Number(readPreference('frameLimit') ?? (phone ? (lightMode ? 30 : 60) : 0));
let frameLimit = [30, 40, 60].includes(savedLimit) ? savedLimit : 0;
let nextFrameAt = 0;
function adaptResolution(rawDt) {
  if (TEST || !started || document.hidden || rawDt <= 0 || rawDt > 1) return;
  warm += rawDt;
  if (warm < 1.5) return;
  perfT.push(rawDt);
  windowTime += rawDt;
  if (windowTime < 1 || perfT.length < 5) return;
  const ts = perfT.sort((a, b) => a - b);
  const med = ts[Math.floor(ts.length*0.5)], p90 = ts[Math.min(ts.length-2, Math.floor(ts.length*0.9))];
  perfT = []; windowTime = 0;
  // A 40 fps cap on a 60 Hz monitor alternates one and two refreshes.
  const cadence = 1 / (frameLimit || 60);
  const mean = ts.reduce((sum,seconds)=>sum+seconds,0)/ts.length;
  const slow = med > cadence * 1.20 + (frameLimit === 40 ? .005 : 0) ||
    (mean > cadence * 1.30 && p90 > cadence * (60 / 33));
  if (slow) {
    if (!touch && !lightMode && !reconstruct && warm >= coolUntil) {
      // Reduce shaded pixels while retaining the output size and foliage coverage.
      reconstruct = true;
      sceneSamples = reconstructionSamples;
    } else if (sceneSamples > lightSamples) sceneSamples = lightSamples;
    else if (renderScale > .72) {
      // Quantized resolution steps avoid rebuilding the render targets for
      // small timing fluctuations. Vegetation coverage stays at full density.
      renderScale = Math.max(.72, Math.round((renderScale - .07)*100)/100);
    }
    coolUntil = warm + 6;
  } else if (med < cadence * (60 / 57) && p90 < cadence * (frameLimit === 40 ? 1.40 : 60 / 52) && warm > coolUntil) {
    if (renderScale < 1) renderScale = Math.min(1, Math.round((renderScale + .07)*100)/100);
    else if (sceneSamples !== (reconstruct ? reconstructionSamples : preferredSamples)) sceneSamples = reconstruct ? reconstructionSamples : preferredSamples;
    else if (reconstruct && !preferReconstruction) {
      reconstruct = false;
      sceneSamples = preferredSamples;
      coolUntil = warm + 6;
    }
  }
}
let capture, updateFieldHud;
function frame(now) {
  requestAnimationFrame(frame);
  if (cameraQueue && (document.hidden || !cameraQueue.ready(now))) return;
  if (frameLimit) {
    const interval = 1000 / frameLimit;
    if (now + 1.5 < nextFrameAt) return;
    if (!nextFrameAt || now - nextFrameAt >= interval) nextFrameAt = now;
    nextFrameAt += interval;
  }
  const elapsed = Math.max(0, (now - last) / 1000);
  last = now;
  controller.poll(Math.min(0.1, elapsed), { started, menu, gallery, toggleMenu, look, jump, toggleCamera, cycleElement });
  // The opaque title card covers the entire canvas. Keep polling for
  // controller start, but never queue hidden frames behind it on phones.
  if (capture?.viewing || (phone && !started)) return;
  adaptResolution(elapsed);
  const dt = Math.min(0.1, elapsed);
  const skyDt = started ? advanceDay(dt) : dt;
  // Cloud drift, condensate and the sun advance on the same eased lapse clock.
  weatherLead += skyDt - dt;
  const boost = dt > 0 ? sm(0.8, 9., (skyDt - dt) / dt) : 0;
  cloudMotion += (boost - cloudMotion) * (1 - Math.exp(-dt * 6.));
  night += (nightTarget - night) * Math.min(1, dt * 0.7);
  // Finish the crossfade so day-only and night-only passes can go idle again.
  if (Math.abs(nightTarget - night) < 0.0001) night = nightTarget;
  if (started && dt > 0) {
    // A 24 or 30 Hz display advances the same game clock as a 60 Hz display.
    // Bound physics steps, then send the final field textures just once per frame.
    const steps = Math.ceil(dt * 30);
    for (let i = 0; i < steps; i++) advanceWorld(dt / steps);
    for (const field of layers()) acc.up += field.upload();
    acc.frames++;
  } else simT += dt;
  wind.update(dt, storm);
  const weatherSun = day === 'still' ? starDirection[1] : starAt(dayAngle)[1];
  clouds.advance(skyDt, sm(0, 0.41, weatherSun), storm, simT + weatherLead, terrainState.moisture.sheet);
  render(simT, undefined, texGlow, dt);
  if (menu.open) fox?.preview?.(common,simT);
  if (started) cameraQueue?.submit(now);
  capture?.frame(now);
  if (!started) return;
  if (!GRASS_LAB && !TEST && !menu.open && !gallery.open) {
    updateFieldHud({ activity:activities?.visit(player.x,player.y,player.z), x: player.x, y:player.y, z: player.z, yaw: player.yaw, animal: fox?.species.label, gait: fox?.gait });
  }
  if (audio) {
    // what the ears get: the gust where you stand, how far the river and the lake are and which side they are on
    const gust = wind.sample(player.x,player.z);
    const rz = Math.max(spring.z, Math.min(metres(-8), player.z)), rx = riverX(rz);
    const outlet=outletAt(player.x,player.z);
    const riverDistance = outlet?.d ?? Math.hypot(player.x - rx, Math.max(0, spring.z - player.z, player.z + metres(8)));
    audio.update({ wind: windStrength(), gust, height: player.y, night, storm,
      falls: [Math.hypot(player.x-riverX(falls.lip),player.z-falls.lip),bearing(riverX(falls.lip),falls.lip)],
      river: [riverDistance, bearing(outlet?.x ?? rx, outlet?.z ?? rz)], lake: [Math.max(0, (lakeD(player.x, player.z) - 10.5) * metres(2.2)), bearing(LAKE[0], LAKE[1])] });
  }
  acc.t += dt;
  if (!wall) wall = now - elapsed * 1000;
  if (acc.t > 0.33 && acc.frames > 0) {
    const f = acc.frames, st = layers().map((l) => l.stats());
    let stepped = 0, denseCells = 0;
    layers().forEach((l, i) => {
      stepped += st[i].stepped - l.lastStepped;
      denseCells += (l.steps - l.lastSteps) * N * N;
      l.lastStepped = st[i].stepped;
      l.lastSteps = l.steps;
    });
    const measuredFps = Math.round(f / Math.max(1e-3, (now - wall) / 1000));
    hud.fps.textContent = measuredFps + ' fps'; wall = now;
    if (GRASS_LAB) document.getElementById('labStats').textContent =
      `${measuredFps} fps · ${fmt(grassDrawn)} roots · ${contactOn ? 'contact CPU ' + time(bladeContact.stats.cpuMs) + '/tick' : 'contact off'}`;
    hud.step.textContent = fmt(stepped / f);
    hud.dense.textContent = fmt(denseCells / f);
    hud.bar.style.width = Math.max(0.6, Math.min(100, stepped / Math.max(1, denseCells) * 100)) + '%';
    hud.awake.textContent = st.map((s) => fmt(s.blocks)).join(' · ');
    hud.ms.textContent = time(acc.ms / f);
    hud.mem.textContent = bytes(st.reduce((n, s) => n + s.bytes, 0)) + (mode === BOXEL ? ' of ' + bytes(3 * N * N * 8) : '');
    hud.up.textContent = bytes(acc.up / f);
    const bound = Math.max(...st.map((s) => s.bound)), broken = st.reduce((n, s) => n + s.violations, 0);
    hud.promise.textContent = mode === BOXEL
      ? `${(bound * 255).toFixed(2)}/255${bound > TOLERANCE ? ' (over target)' : ''} · ${broken} audit failures`
      : 'dense reference';
    acc = { frames: 0, t: 0, ms: 0, up: 0 };
  }
}

function refreshModeUI() {
  hud.mode.firstElementChild.textContent = MODE_NAME[mode];
  hud.mode.className = 'mode' + (mode === DENSE ? ' dense' : '');
  document.getElementById('bMode').textContent = 'Engine · ' + MODE_NAME[mode];
  hud.note.textContent = mode === BOXEL
    ? 'The bound tracks how far the sparse field can differ from the full calculation. The target is 1/255. Each retiring block is checked against its budget.'
    : 'Dense mode updates every cell on the map. Switch engines to restart the three fields and compare their cost.';
}
function cycleMode() { setMode(mode === BOXEL ? DENSE : BOXEL); refreshModeUI(); }

// ---------------------------------------------------------------- input
function resetMovement() {
  for (const k in keys) keys[k] = false;
  player.vx = player.vz = player.bob = 0;
  // Changing loadouts must not erase a wall, bypass recovery or clear old burns.
  if(bend.state.fall&&fluid&&bend.state.power<6)detachFlight();
  castSlot=shatterSlot=queuedSlot=-1;
  bend.reset(); fluid?.reset(); loadout.reset(); controller.resetPowers();
  slide.reset(); touchSlide=touchJump=false; fox?.walk?.reset();
  jumpBuffer=0; fox?.jump?.reset();
  document.getElementById('bSlide').setAttribute('aria-pressed','false');
  stick = { x: 0, y: 0, id: null };
  cameraTouch.id = lookLast = null;
  document.getElementById('knob').style.transform = '';
}
function toggleMenu() {
  resetMovement();
  if (menu.open) menu.close();
  else {
    if (document.pointerLockElement) document.exitPointerLock();
    menu.showModal();
  }
}
let preferences, lastAudible = 1;
function bindInput() {
  preferences=bindFieldMenu(menu,readPreference,savePreference,level=>{
    if(level)lastAudible=level;
    audio?.setVolume(level);
  });
  if (!GRASS_LAB && !TEST) updateFieldHud = createFieldHud(H, (x,z) => caveHill.spanAt(x,z)?.top);
  document.getElementById('menuOpen').onclick = toggleMenu;
  document.getElementById('menuClose').onclick = toggleMenu;
  menu.addEventListener('focusin', resetMovement);
  addEventListener('keydown', (e) => {
    if (capture.viewing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (started && e.code === 'KeyQ') {
      e.preventDefault();
      if (!e.repeat) toggleMenu();
      return;
    }
    if (menu.open) return;
    if (started && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) {
      if (e.code === 'Backquote') { e.preventDefault(); capture.toggle(); return; }
      if (e.code === 'KeyG') { e.preventDefault(); capture.open(); return; }
    }
    keys[e.code] = true;
    if (!started || e.repeat) return;
    const slot=powerKeys.indexOf(e.code);
    if(slot>=0 && !GRASS_LAB)loadout.control.press(slot);
    if (e.code === 'Space') { e.preventDefault(); jump(); }
    if (e.code === 'KeyY') fox?.emote?.('talk');
    if (e.code === 'KeyU') fox?.emote?.('wag');
    if (e.code === 'KeyJ' && fox?.toggleTail) toggleAvenTail();
    if (e.code === 'KeyX') cycleElement();
    if (e.code === 'KeyR') toggleRain();
    if (e.code === 'KeyT') toggleStorm();
    if (e.code === 'KeyV' && audio) {
      const volume=document.getElementById('soundLevel');
      volume.value=String(preferences.volume ? 0 : Math.round(100*lastAudible));
      volume.dispatchEvent(new Event('change'));
    }
    if (e.code === 'KeyM') cycleMode();
    if (e.code === 'KeyH') toggleHud();
    if (e.code === 'KeyN') toggleNight();
    if (e.code === 'KeyO') toggleDay();
    if (e.code === 'KeyL') toggleTimelapse();
    if (e.code === 'KeyP') toggleCamera();
    if (GRASS_LAB && e.code === 'KeyB') document.getElementById('labView').click();
    if (GRASS_LAB && e.code === 'KeyX') document.getElementById('labContact').click();
    if (GRASS_LAB && e.code === 'KeyK') document.getElementById('labMark').click();
  });
  addEventListener('keyup', (e) => { keys[e.code] = false; });
  addEventListener('blur', resetMovement);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    last = performance.now();
    perfT.length = 0;
    windowTime = 0;
    wall = 0;
  });
  let dragStart = null, dragged = false;
  canvas.addEventListener('contextmenu', e => {
    if (!started || touch) return;
    e.preventDefault();
    if (document.pointerLockElement !== canvas) canvas.requestPointerLock?.()?.catch?.(() => {});
  });
  addEventListener('mousemove', e => {
    if (document.pointerLockElement === canvas) look(e.movementX, e.movementY, 0.0022);
  });
  canvas.addEventListener('pointerdown', e => {
    if (!started || e.pointerType === 'touch' || e.button !== 0) return;
    if (document.pointerLockElement === canvas) return;
    dragStart = lookLast = [e.clientX, e.clientY];
    dragged = false;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (!dragStart || !lookLast || !e.buttons || e.pointerType === 'touch') return;
    dragged ||= Math.hypot(e.clientX-dragStart[0], e.clientY-dragStart[1]) > 4;
    if (dragged) {
      look(e.clientX-lookLast[0], e.clientY-lookLast[1], 0.004);
      lookLast = [e.clientX, e.clientY];
    }
  });
  canvas.addEventListener('pointerup', e => {
    if (e.pointerType === 'touch') return;
    dragStart = lookLast = null;
  });
  canvas.addEventListener('lostpointercapture', e => { if (e.pointerType !== 'touch') dragStart = lookLast = null; });
  canvas.addEventListener('wheel', e => {
    if (!started || e.ctrlKey) return;
    e.preventDefault();
    if(keys.KeyB || controller.input.power===4 || (bend.state.free && !bend.state.fall)){
      loadout.control.resize(-e.deltaY*(e.deltaMode===1?.07:.002));
      return;
    }
    look(e.deltaX, e.deltaY, e.deltaMode === 1 ? 0.035 : 0.0025);
  }, { passive: false });
  capture = bindCapture(canvas, {
    audio: () => audio,
    pause() { resetMovement(); audio?.suspend(); },
    resume() { last = performance.now(); wall = 0; audio?.resume(); },
  });
  const stickEl = document.getElementById('stick'), knob = document.getElementById('knob');
  canvas.addEventListener('touchstart', (e) => {
    for (const t of e.changedTouches) {
      const sr = stickEl.getBoundingClientRect();
      if (stick.id === null && t.clientX < innerWidth * 0.45 && t.clientY > innerHeight * 0.35) { stick.id = t.identifier; stick.cx = sr.left + sr.width / 2; stick.cy = sr.top + sr.height / 2; moveStick(t); }
      else if (cameraTouch.id === null) {
        cameraTouch.id=t.identifier;
        cameraTouch.x=t.clientX;
        cameraTouch.y=t.clientY;
      }
    }
    e.preventDefault();
  }, { passive: false });
  canvas.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === stick.id) moveStick(t);
      else if (t.identifier === cameraTouch.id) {
        if (started) cameraQueue?.turn(performance.now());
        look(t.clientX-cameraTouch.x,t.clientY-cameraTouch.y,.006);
        cameraTouch.x=t.clientX;
        cameraTouch.y=t.clientY;
      }
    }
    e.preventDefault();
  }, { passive: false });
  const end = (e) => { for (const t of e.changedTouches) { if (t.identifier === stick.id) { stick = { x: 0, y: 0, id: null }; knob.style.transform = ''; } if (t.identifier === cameraTouch.id) cameraTouch.id = null; } };
  canvas.addEventListener('touchend', end); canvas.addEventListener('touchcancel', end);
  function moveStick(t) {
    let dx = (t.clientX - stick.cx) / 50, dy = (t.clientY - stick.cy) / 50; const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
    stick.x = dx; stick.y = dy; knob.style.transform = `translate(${dx * 38}px, ${dy * 38}px)`;
  }
  const jumpButton=document.getElementById('bJump');
  jumpButton.addEventListener('pointerdown',event=>{
    if(event.button!==0 || !started || menu.open)return;
    event.preventDefault();
    jumpButton.setPointerCapture(event.pointerId);
    touchJump=true;
    jump();
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture'])
    jumpButton.addEventListener(type,()=>{touchJump=false;});
  // Keyboard/assistive activation can deliver a click without pointer input.
  jumpButton.addEventListener('click',event=>{if(event.detail===0)jump();});
  const slideButton=document.getElementById('bSlide');
  slideButton.addEventListener('pointerdown',event=>{
    if(!started || menu.open)return;
    event.preventDefault();
    slideButton.setPointerCapture(event.pointerId);
    touchSlide=true;slideButton.setAttribute('aria-pressed','true');
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture'])
    slideButton.addEventListener(type,()=>{
      touchSlide=false;slideButton.setAttribute('aria-pressed','false');
    });
  slideButton.addEventListener('keydown',event=>{
    if(event.code!=='Space'&&event.code!=='Enter')return;
    event.preventDefault();event.stopPropagation();
    touchSlide=true;slideButton.setAttribute('aria-pressed','true');
  });
  slideButton.addEventListener('keyup',event=>{
    if(event.code!=='Space'&&event.code!=='Enter')return;
    touchSlide=false;slideButton.setAttribute('aria-pressed','false');
  });
  for(const [id,action] of [['bTalk','talk'],['bWag','wag']]) {
    document.getElementById(id).onclick=()=>{
      if(!started || !fox?.species.tarnid) return;
      if(menu.open) toggleMenu();
      fox.emote(action);
    };
  }
  document.getElementById('bTail').onclick=()=>{
    if(!started || !fox?.toggleTail)return;
    toggleAvenTail();
    if(menu.open)toggleMenu();
  };
  document.getElementById('bRain').onclick = () => started && toggleRain();
  document.getElementById('bStorm').onclick = () => started && toggleStorm();
  document.getElementById('bMode').onclick = () => started && cycleMode();
  const focusSelect = document.getElementById('depthFocus');
  focusSelect.disabled = !lensEffects;
  focusSelect.value = lensEffects && depthFocus ? 'on' : 'off';
  focusSelect.onchange = () => {
    depthFocus = focusSelect.value === 'on';
    savePreference('depthFocus',focusSelect.value);
  };
  const blurSelect = document.getElementById('turnBlur');
  blurSelect.disabled = !lensEffects;
  blurSelect.value = lensEffects && turnBlur ? 'on' : 'off';
  blurSelect.onchange = () => {
    turnBlur = blurSelect.value === 'on';
    savePreference('turnBlur',blurSelect.value);
  };
  const frameSelect = document.getElementById('frameLimit');
  frameSelect.value = String(frameLimit);
  frameSelect.onchange = () => {
    frameLimit = Number(frameSelect.value);
    savePreference('frameLimit', String(frameLimit));
    nextFrameAt = 0;
    perfT = []; windowTime = 0;
  };
  document.getElementById('bHud').onclick = toggleHud;
  document.getElementById('bNight').onclick = () => started && toggleNight();
  if (GRASS_LAB) bindGrassLab();
  document.getElementById('bCamera').onclick = () => setCamera(true);
  document.getElementById('bFirstPerson').onclick = () => setCamera(false);
  const picker = document.getElementById('animalChoice');
  document.getElementById('newIndividual').onclick=()=>chooseAnimal(playableById(picker.value),crypto.getRandomValues(new Uint32Array(1))[0]);
  picker.onchange = () => chooseAnimal(playableById(picker.value));
  document.getElementById('bDay').onclick = () => started && toggleDay();
  document.getElementById('bTimelapse').onclick = () => started && toggleTimelapse();
}
function bindGrassLab() {
  document.body.classList.add('grass-lab');
  document.getElementById('grassLab').hidden = false;
  document.getElementById('labContact').onclick = (event) => {
    contactOn = !contactOn; bladeContact.reset();
    event.currentTarget.setAttribute('aria-pressed', String(contactOn));
  };
  document.getElementById('labShare').onclick = (event) => {
    coupled = !coupled; bladeContact.reset();
    event.currentTarget.setAttribute('aria-pressed', String(coupled));
  };
  document.getElementById('labMark').onclick = (event) => {
    markContacts = !markContacts;
    event.currentTarget.setAttribute('aria-pressed', String(markContacts));
    document.getElementById('labLegend').hidden = !markContacts;
  };
  document.getElementById('labWind').onclick = (event) => {
    stillGrass = !stillGrass;
    event.currentTarget.setAttribute('aria-pressed', String(!stillGrass));
  };
  document.getElementById('labView').onclick = (event) => {
    labView = (labView + 1) % 3;
    event.currentTarget.textContent = [thirdPerson ? 'Chase view' : 'First person', 'Side view', 'Overhead view'][labView];
    post.previous = null;
  };
  document.querySelector('#intro p').textContent = 'Walk through a 10 × 10 m grass patch. Mark contact to see a touched blade in mint and its neighbour in amber.';
  document.getElementById('go').textContent = 'Enter grass lab';
}

function look(dx, dy, s) {
  const speed=s*preferences.speed;
  player.yaw += dx*speed;
  player.pitch = Math.max(-1.35, Math.min(1.35, player.pitch - dy*speed*preferences.vertical));
}
function toggleRain() { rain = !rain; document.getElementById('bRain').setAttribute('aria-pressed', String(rain)); }
function toggleNight() {
  // the hand-set day and night: stops the clock, and the star goes back to the afternoon
  if (day !== 'still') { day = 'still'; timelapseElapsed = null; refreshDayControls(); }
  nightTarget = night > 0.5 ? 0 : 1; document.getElementById('bNight').setAttribute('aria-pressed', String(nightTarget > 0.5));
}
function toggleHud() { hudOn = !hudOn; document.getElementById('hud').hidden = !hudOn; document.getElementById('bHud').setAttribute('aria-pressed', String(hudOn)); }

// ---------------------------------------------------------------- test hooks (?test): deterministic scripted session, fixed camera
function skyView(direction) {
  return { eye: [START[0], H(...START) + 1.7, START[1]], yaw: Math.atan2(direction[0], -direction[2]), pitch: Math.asin(direction[1]) };
}
function outletBankView(run, across, along) {
  const bank = outletPoint(run, run.length - 11);
  const [x,z] = [bank[0] + across, bank[1] + along];
  const [poolX,poolZ] = outletPoint(run, run.length - 1);
  return {eye:[x,H(x,z)+1.65,z], yaw:Math.atan2(poolX-x,z-poolZ), pitch:-.12};
}
function surveyEye(x,z,height) {
  const [wx,wz] = locationOf([x,z]);
  return [wx,H(wx,wz)+height,wz];
}
const VIEWS = {
  amber: skyView(skyBodies.amber),
  rose: skyView(skyBodies.rose),
  ocean: skyView(skyBodies.ocean),
  ice: skyView(skyBodies.ice),
  grove: { eye: surveyEye(-62,46,1.65), yaw: -.75, pitch: .09 },
  cave: { eye: surveyEye(survey.caveCenter[0],-7,1.65),yaw:0,pitch:.06 },
  mushrooms: { eye: surveyEye(15.9,52,1.65),yaw:0,pitch:.05 },
  meadow: { eye: surveyEye(21,57,1.65), yaw: Math.atan2(-17,26), pitch: -.03 },
  shallows: { eye: surveyEye(8,22.7,1.65), yaw: .85, pitch: -.35 },
  // Eye height on the lake-facing edge of the summit clearing.
  summit: { eye: surveyEye(-39.8,-34.2,1.65), yaw: Math.atan2(LAKE[0]+metres(39.8),metres(-34.2)-LAKE[1]), pitch: -0.2 },
  trail: { eye: [trail[0][0], H(...trail[0]) + 1.65, trail[0][1]], yaw: Math.atan2(trail[1][0] - trail[0][0], trail[0][1] - trail[1][1]), pitch: 0.02 },
  falls: { eye: surveyEye(-3.20,-40.0,1.65),
    yaw: Math.atan2(riverX(falls.lip+metres(0.75))+metres(3.20),metres(-40.75)-falls.lip), pitch: 0.15 },
  willow: outletBankView(lakeOutlets[0], 0, 4.3),
  reedwater: outletBankView(lakeOutlets[1], 6.1, -1),
  river: { eye: surveyEye(survey.riverX(-40)+2.6,-40,2.4), yaw: -0.66, pitch: -0.54 },
  stones: { eye: [OUTCROP[0] - 7, H(OUTCROP[0] - 7, OUTCROP[1] + 6) + 1.7, OUTCROP[1] + 6], yaw: Math.atan2(7, 6), pitch: -0.3 },
  boulder: { eye: [OUTCROP[0] - 7, H(OUTCROP[0] - 7, OUTCROP[1] + 6) + 1.7, OUTCROP[1] + 6], yaw: Math.atan2(7, 6) - 0.62, pitch: -0.52 },
  verge: { eye: [trail[3][0] + 0.6, H(trail[3][0] + 0.6, trail[3][1]) + 1.65, trail[3][1]], yaw: Math.atan2(trail[4][0] - trail[3][0], trail[3][1] - trail[4][1]) + 0.35, pitch: -0.5 },
  shore: { eye: [SHORE_CAM[0], H(...SHORE_CAM) + 2.6, SHORE_CAM[1]], yaw: -0.95, pitch: -0.24, motes: true },
  planet: { eye: [START[0], H(...START) + 1.7, START[1]], yaw: 0.05, pitch: 0.12, motes: true },
  sunset: { eye: surveyEye(12,4,1.7), yaw: -1.5, pitch: 0.08, motes: true },
  outcrop: { eye: surveyEye(12,-14,1.7), yaw: 0.9, pitch: 0.05, motes: true },
  beach: { eye: surveyEye(12.5,28,1.5), yaw: -1.9, pitch: -0.32, motes: false },
  stack: { eye: [ISLET[0] + 11, 1.5, ISLET[1] + 7.4], yaw: -0.98, pitch: -0.08, motes: false },
  galaxy: { eye: [START[0], H(...START) + 1.7, START[1]], yaw: 2.75, pitch: 0.48, motes: false },
  coil: coilView,
  lantern: lanternView,
  get understory() { const x = sc.trees[7 * 5] + 2.2, z = sc.trees[7 * 5 + 2] + 2.2; return { eye: [x, H(x, z) + 1.1, z], yaw: -0.785, pitch: -0.3, motes: false }; },
};
/** A close look at the first plant of a species, from a metre and a half away. */
function plantView(pl, type) {
  let i = 0; while (i < pl.F.length / 4 && pl.F[i * 4 + 3] !== type) i++;
  const x = pl.P[i * 4] + 1.0, z = pl.P[i * 4 + 2] + 1.0;
  return { eye: [x, Math.max(H(x, z), pl.P[i * 4 + 1]) + 1.2, z], yaw: -0.785, pitch: -0.62, motes: false };
}
function renderFixture(view, t, glowTexture = texGlow) {
  post.previous = null;
  const cam = { ...(VIEWS[view] || VIEWS.shore), motes: view === 'planet' };
  // Start all three exposures at the same subpixel phase and frozen simulation tick.
  for (let sample = 0; sample < 5; sample++) render(t, cam, glowTexture);
}
function scripted(m, frames = 900, view = 'shore') {
  setMode(m); started = false; rain = false;
  brush.reset();
  const r = rng(4242); simT = 0;
  if (view === 'render') { render(12.0, VIEWS[frames]); return {}; }
  const t0 = performance.now();
  let stride = 0, foot = 1, px = metres(9), pz = metres(9);
  for (let f = 0; f < frames; f++) {
    const dt = 1 / 60; simT += dt; riverEvents(simT, dt);
    // a hiker along the south-east shore and into the shallows, then back out with wet feet
    const a = 0.9 + f / frames * 1.6, R = metres(20.4 + 4.8 * Math.sin(f / frames * Math.PI));
    const nx = LAKE[0] + Math.cos(a) * R * 1.2, nz = LAKE[1] + Math.sin(a) * R * 0.95;
    if (f < 760) stride += Math.hypot(nx - px, nz - pz); px = nx; pz = nz;
    const wetNow = H(px, pz) < WATER;
    if (f < 760 && stride > 0.55) { stride -= 0.55; foot = -foot; footstep(px + 0.14 * foot, pz, wetNow, wetNow ? 1 : 0.6, false); }
    if (f === 380 || f === 800) splash(LAKE[0] + (f === 380 ? 4 : -2), LAKE[1] + (f === 380 ? 2 : 10), true);
    if (f >= 760) { const q = (f - 760) / 140, wx = metres(17.2 - 7.6 * q), wz = metres(26.8 - 3.2 * q); stride += 0.03; if (stride > 0.55) { stride = 0; foot = -foot; footstep(wx + 0.14 * foot, wz, false, 1, false); } }
    if (f === 850) splash(metres(10.4), metres(21.2), false);
    if (f === 210) splash(spring.x - 4, spring.z + 1, true);
    if (f === 865) splash(metres(112), metres(-5), false);
    // Cross the clear inner gravel bar below the falls. The waterline
    // determines which contacts excite the water and which leave wet prints.
    if (f>=850 && f<=898 && (f-850)%12===0) {
      const step=(f-850)/12, z=metres(-42.25+.15*step), x=riverX(z)+metres(1.0+.41*step);
      const depth=waterLevel(x,z)-H(x,z);
      footstep(x,z,depth>.035,1,false,depth);
    }
    if (f > 300 && f < 600) { if (r() < 0.5) spore(r, px, pz); terrainState.moisture.rain(0.0004); }
    advanceWater(dt);
    for (const l of layers()) l.advance(dt);
  }
  const ms = performance.now() - t0;
  for (const l of layers()) l.upload();
  renderFixture(view, simT);
  const st = layers().map((l) => l.stats());
  const stepped = st.reduce((sum, s) => sum + s.stepped, 0);
  return { mode: MODE_NAME[m], frames, ms, stepped, violations: st.reduce((n, s) => n + s.violations, 0), blocks: st.map((s) => s.blocks), bytes: st.reduce((n, s) => n + s.bytes, 0) };
}

// ---------------------------------------------------------------- boot
(async () => {
  const picker = document.getElementById('animalChoice');
  for (const species of [...playableAnimals,explorer]) picker.add(new Option(species.label, species.id));
  document.getElementById('playerSettings').hidden = TEST;
  const requested = playableById(qs.get('animal'));
  const saved = requested ?? playableById(readPreference('animal')) ?? primaryAnimal;
  const avatarReady = TEST ? null : chooseAnimal(saved,undefined,false).then(async () => {
    if (!fox && requested) throw Error('Could not load the selected animal (' + requested.label + '). Reload to try again.');
    if (!fox && saved !== primaryAnimal) await chooseAnimal(primaryAnimal,undefined,false);
    const fallback = explorer;
    if (!fox && saved !== fallback) await chooseAnimal(fallback,undefined,false);
  });
  bootStatus('Loading the animal, field engine and forest textures…');
  const [fieldEngine, [rock, bark, barkNormal, floor], sprays] = await Promise.all([loadEngine(), surfacesReady, leafSpraysReady, avatarReady, prepareSky()]);
  setCamera(thirdPerson, false);
  engine = fieldEngine;
  air=atmosphere(engine.boxel,windDirection,(x,z)=>wind.sample(x,z)*windStrength());
  uploadSurface(gl, rock, 19, gl.RGBA8, [128,128,128]);
  uploadSurface(gl, bark, 26, gl.SRGB8_ALPHA8, () => barkTile(false));
  uploadSurface(gl, barkNormal, 27, gl.RGBA8, () => barkTile(true));
  uploadSurface(gl, floor, 31, gl.RGBA8, [128,128,128]);
  uploadLeafSprays(gl, sprays, 20);
  // Both lights see the same cutouts as the camera on their first bake.
  bootStatus('Lighting the landscape…');
  valleyShadows.rebake(0, SUN); valleyShadows.rebake(1, PLANET); shadowKeys.stale = true;
  wind = createWind(engine.boxel, H);
  gl.activeTexture(gl.TEXTURE0+16); gl.bindTexture(gl.TEXTURE_2D,gustTexture);
  gl.texStorage2D(gl.TEXTURE_2D,1+Math.log2(wind.size),gl.RGBA8,wind.size,wind.size);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,wind.size,wind.size,gl.RGBA,gl.UNSIGNED_BYTE,wind.bytes);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  clouds = createClouds(gl, program, FSQ, engine.boxel, { mobile: touch, lightMode, test: TEST,
    sources: [[...LAKE, 1.27], [spring.x, spring.z, 0.55]] });
  bootStatus('Finishing the sky and lighting…');
  checkPrograms();
  terrainState = new TerrainState(
    new Layer(engine.boxel, SPECS.glow, texGlow),
    new Layer(engine.boxel, SPECS.moist, texGround),
    new Layer(engine.boxel, SPECS.wear, texWear)
  );
  setMode(BOXEL);
  refreshModeUI();
  document.getElementById('status').textContent = '';
  if (touch) { document.getElementById('go').textContent = GRASS_LAB ? 'Enter grass lab' : 'Tap to step onto the shore'; document.getElementById('keys').innerHTML = '<b>left thumb</b><span>steer, turn around, or push farther to run</span><b>right thumb</b><span>look</span><b>buttons</b><span>jump, slide, or open the field menu</span>'; }
  window.__game = { layoutScale: LAYOUT_SCALE, setNight: (v) => { night = nightTarget = v; }, setDay: (a) => { day = a === null ? 'still' : 'paused'; dayAngle = a ?? 0; shadowKeys.stale = true; },
    runDay: (seconds) => { day = 'running'; for (let s = 0; s < seconds; s += 1 / 30) { advanceDay(1 / 30); placeStar(); } day = 'paused'; }, setStorm: (v) => { storm = stormTarget = v; }, look: (view, pitch, yaw) => { const c = typeof view === 'string' ? VIEWS[view] : view; Object.assign(player, { x: c.eye[0], y: c.eye[1] - 1.65, z: c.eye[2], yaw: c.yaw + (yaw ?? 0), pitch: pitch ?? c.pitch, bob: 0, vx: 0, vz: 0 });
      player.grounded = true; player.onStone = false; player.swimming = player.scrambling = false;
      player.vy = player.flight = player.stride = player.stroke = 0;
      const terrain=H(player.x,player.z), level=waterLevel(player.x,player.z);
      if (fox && level-climbingSupport(player.x,player.z,terrain)>fox.draft+0.08) {
        player.y=level-fox.draft; player.swimming=true; player.grounded=false;
      }
      foxPose.yaw = player.yaw; foxPose.turnRate = foxPose.turn = foxPose.bend = 0; foxPose.pitch = foxPose.roll = 0;
      jumpBuffer = 0; fox?.jump?.reset(); fox?.walk?.reset(); touchJump=false; slide.reset(); swimFromSlide=0;
      foxPose.impact = 0; foxPose.landingTime = 1;
      foxPose.height = chase.height = player.swimming ? player.y : terrain;
      chase.arm = 3.55; chase.bankTilt = 0; swimmerWake.reset(); spray.reset(); pawContacts.reset(); pivots.reset(); post.previous = null;
    }, soak: (amount) => { terrainState.moisture.rain(amount); sheet = terrainState.moisture.sheet; }, strike: (x, z) => { strike(rng(7), [x, z]); flash = 1; boltLight = 1; }, hdr: HDR, get samples() { return sceneSamples; }, get sceneResolution() { return [post.w,post.h]; }, scripted, setMode, H, ready: true, engine: engine.kind, state: () => ({ player: { ...player }, pose: { ...foxPose }, camera: playerCamera(0), thirdPerson: Boolean(fox && thirdPerson), animal: fox?.species.id, gait: fox?.gait, clip: fox?.clip, started, pawTracks: pawTracks && {...pawTracks.state(),ripples:pawRipples,lastRipple:lastPawRipple}, wildlife: wildlife?.state() ?? [],
    slide: {...slide.ride},
    bend: {wisps:air.wisps.length,gusts:fields.gusts.length,school:rules[loadout.form].element,fields:fields.active.map(f=>f.id),free:bend.state.free,scale:bend.state.scale,reach:bend.state.reach,flights:flights.length,slots:loadout.slots.slice(),power:bend.state.power,generated:bend.state.generated,count:fluid?.parcels.length??0,pressure:fluid?.fields.map(f=>f.awake),source:bend.state.source, target:bend.state.target, pose:bend.state.pose, dry:bend.state.dry},
    ...(GRASS_LAB && { grassLab: { occupied: contactOn ? contactGrid.occupied : 0, contactMs: bladeContact.stats.cpuMs, activeRoots: bladeContact.stats.roots, uploadBytes: bladeContact.stats.uploadBytes, coupled, markContacts, stillGrass, contactOn, view: labView } }),
    blocks: layers().map((l) => l.stats().blocks), instances: { grass: grass.count, oaks: 0, ridgeTrees:far.trees.count, trees: forest.count, leaves: leaves.count + forest.shoots, plants: plants?.count ?? 0, grassDrawn } }) };
  const entryView = qs.get('view');
  if (entryView && Object.hasOwn(VIEWS, entryView)) {
    window.__game.look(entryView);
    if (entryView === 'grove') setCamera(false, false);
  } else if (qs.has('falls')) window.__game.look('falls');
  else if(qs.has('oak')) {
    const [x,z]=locationOf([23.12,36.43]);
    window.__game.look({eye:[x-2,H(x-2,z-1)+1.65,z-1],yaw:Math.atan2(2,-1),pitch:.20});
  }
  if (TEST) {
    const darkField = gl.createTexture();
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, darkField);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, 1, 1);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    window.__game.verifyClouds = async (rain = 0) => {
      const { compareClouds } = await import('./verify.js');
      return compareClouds(gl, clouds, rain);
    };
    window.__game.verifySky = async () => {
      const { compareSkyFaces } = await import('./verify.js');
      if (lightMode) throw Error('Sky shader comparison requires procedural sky mode.');
      const full = bakeMilkyWay(false);
      try {
        return compareSkyFaces(gl, MILKY_SIZE, milkyWay, full);
      } finally {
        gl.deleteTexture(full);
        gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_CUBE_MAP, milkyWay);
      }
    };
    window.__game.verify = async (view = 'river', { night: lighting = 1 } = {}) => {
      const { verify } = await import('./verify.js');
      const savedNight = night, savedTarget = nightTarget;
      night = nightTarget = lighting;
      try {
        return verify({ gl, layers, scripted, darkControl: () => renderFixture(view, simT, darkField),
          denseMode: DENSE, boxelMode: BOXEL, size: N, tolerance: TOLERANCE }, view);
      } finally {
        night = savedNight; nightTarget = savedTarget; renderFixture(view, simT);
      }
    };
    document.documentElement.classList.remove('intro'); document.getElementById('intro').hidden = true; document.getElementById('pad').hidden = true; document.getElementById('cross').hidden = true; return; }
  bindInput();
  const enter = document.getElementById('go');
  if (gl.isContextLost()) return;
  session?.clear();
  enter.disabled = false;
  document.getElementById('bootRetry').hidden = true;
  if (!touch) enter.textContent = GRASS_LAB ? 'Enter grass lab' : 'Step onto the shore';
  document.getElementById('intro').addEventListener('click', event => {
    if (enter.disabled || event.target.closest('details, a')) return;
    document.getElementById('intro').hidden = true; document.documentElement.classList.remove('intro'); started = true;
    cameraQueue?.enter(performance.now());
    audio = createAudio(preferences.volume); audio?.resume();

  });
  requestAnimationFrame((t) => { last = t; frame(t); });
})().catch((e) => fail('The field engine did not start: ' + e.message));
