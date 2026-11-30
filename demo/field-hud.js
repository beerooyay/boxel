// North is -z in the valley. The chart uses the same height and water surfaces as the player.
import { WORLD_HALF, trail, valleyWalks, rangeWalks, shoreWalk, waterLevel, riverX, falls, summit, hollowArch } from './landmarks.js';

const route = [
  { name: 'Hollow Arch', cue: 'Follow the shore trail', point: hollowArch },
  { name: 'River Falls', cue: 'Find the eastern bank', point: [riverX(falls.lip) + 3.2, falls.lip + 1.8] },
  { name: 'Summit Lookout', cue: 'Climb the switchbacks', point: summit },
];
const crests = {
  rivergale: ['plume', '#a5e8eb'], bracken: ['mineral', '#f3ca87'],
  pandan: ['heavy', '#e1c797'], ajax: ['streamer', '#acd1db'],
};
const gaitNames = { Idle: 'At rest', Walk: 'Walking', Gallop: 'Running', Gallop_Jump: 'Leaping', Swim: 'Swimming', Scramble: 'Scrambling' };

// Paint the chart once. Row slices avoid a large startup cost when entering on touch devices.
function surveyChart(heightAt, ready) {
  const atlas = document.createElement('canvas');
  const size = 160, span = WORLD_HALF * 2;
  atlas.width = atlas.height = size;
  const pen = atlas.getContext('2d');
  if (!pen) return;
  const pixels = pen.createImageData(size, size), previous = new Float32Array(size);
  let row = 0;
  function sample() {
    const deadline = performance.now() + 2;
    do {
      const z = (row + .5) * span / size - WORLD_HALF;
      let left;
      for (let i = 0; i < size; i++) {
        const x = (i + .5) * span / size - WORLD_HALF;
        const h = heightAt(x, z), wet = h < waterLevel(x, z), above = row ? previous[i] : h;
        const slope = Math.max(-12, Math.min(13, (above + (left ?? h) - 2 * h) * 4));
        const contour = Math.floor(h / 3) !== Math.floor(above / 3) || (i && Math.floor(h / 3) !== Math.floor(left / 3));
        const light = wet ? Math.max(-8, Math.min(7, h * 2)) : Math.min(17, h * .65) + slope + (contour ? 15 : 0);
        const p = 4 * (row * size + i);
        pixels.data[p] = (wet ? 27 : 51) + light;
        pixels.data[p + 1] = (wet ? 63 : 58) + light;
        pixels.data[p + 2] = (wet ? 67 : 52) + light;
        pixels.data[p + 3] = 255;
        previous[i] = left = h;
      }
      row++;
    } while (row < size && performance.now() < deadline);
    if (row < size) { requestAnimationFrame(sample); return; }
    pen.putImageData(pixels, 0, 0);
    pen.scale(size / span, size / span);
    pen.translate(WORLD_HALF, WORLD_HALF);
    pen.lineJoin = 'round'; pen.lineCap = 'round';
    for (const walk of [trail, ...Object.values(valleyWalks), ...Object.values(rangeWalks), shoreWalk]) {
      pen.beginPath();
      for (const [x, z] of walk) pen.lineTo(x, z);
      pen.lineWidth = walk === shoreWalk ? 1.7 : 1;
      pen.strokeStyle = walk === shoreWalk ? '#d8c291' : '#a29f83';
      pen.stroke();
    }
    ready(atlas);
  }
  requestAnimationFrame(sample);
}

function createChart(canvas, heightAt) {
  const ctx = canvas.getContext('2d'), size = canvas.width, half = size / 2;
  const metres = 40, scale = size / (metres * 2);
  let atlas = null, started = false, lastX = Infinity, lastZ = Infinity, lastYaw = Infinity, lastTarget;
  return (x, z, yaw, target) => {
    if (!ctx) return;
    if (!started) {
      started = true;
      surveyChart(heightAt, image => { atlas = image; lastX = Infinity; });
    }
    if (Math.abs(lastX - x) + Math.abs(lastZ - z) < .22 && Math.abs(lastYaw - yaw) < .025 && target === lastTarget) return;
    lastX = x; lastZ = z; lastYaw = yaw; lastTarget = target;
    ctx.fillStyle = '#293431'; ctx.fillRect(0, 0, size, size);
    if (atlas) ctx.drawImage(atlas, half - (x + WORLD_HALF) * scale, half - (z + WORLD_HALF) * scale, WORLD_HALF * 2 * scale, WORLD_HALF * 2 * scale);
    ctx.save(); ctx.translate(half, half);
    ctx.beginPath(); ctx.arc(0, 0, half - 5, 0, Math.PI * 2); ctx.strokeStyle = '#c1c9b26b'; ctx.lineWidth = 1; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, half * .50, 0, Math.PI * 2); ctx.strokeStyle = '#e4efd01d'; ctx.stroke();
    for (let i = 0; i < 24; i++) {
      ctx.rotate(Math.PI / 12); ctx.beginPath(); ctx.moveTo(0, 5 - half); ctx.lineTo(0, (i % 6 === 5 ? 15 : 8) - half);
      ctx.strokeStyle = i % 6 === 5 ? '#ffe8ba' : '#c1c9b287'; ctx.stroke();
    }
    if (target) {
      const dx = (target[0] - x) * scale, dz = (target[1] - z) * scale;
      const clamp = Math.min(1, (half - 14) / (Math.hypot(dx, dz) || 1));
      ctx.save(); ctx.translate(dx * clamp, dz * clamp); ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#473b25'; ctx.fillRect(-6, -6, 12, 12); ctx.lineWidth = 2; ctx.strokeStyle = '#ffd182'; ctx.strokeRect(-6, -6, 12, 12);
      ctx.fillStyle = '#ffd182'; ctx.fillRect(-2, -2, 4, 4); ctx.restore();
    }
    ctx.rotate(yaw); ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(8, 8); ctx.lineTo(0, 5); ctx.lineTo(-8, 8); ctx.closePath();
    ctx.fillStyle = '#f5f3e3'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#20302d'; ctx.stroke();
    ctx.restore();
  };
}

export function createFieldHud(heightAt) {
  const el = id => document.getElementById(id);
  const pad = el('pad'), toggle = el('fieldDisplay'), species = el('fieldSpecies'), motion = el('fieldGait');
  const crest = el('familyMark'), title = el('waypointName'), hint = el('waypointHint'), distance = el('waypointDistance');
  const survey = el('surveyCount'), segments = [...pad.querySelectorAll('.survey-track i')];
  const chart = createChart(el('fieldChart'), heightAt);
  let visited = 0, lastVisit = -1, lastMetres = -1, lastAnimal, lastGait;
  let enabled = true;
  try { enabled = localStorage.getItem('tarn.field-instruments') !== 'off'; } catch {}
  const apply = () => {
    pad.classList.toggle('field-muted', !enabled);
    toggle.setAttribute('aria-pressed', String(enabled));
  };
  apply();
  toggle.addEventListener('click', () => {
    enabled = !enabled; apply();
    try { localStorage.setItem('tarn.field-instruments', enabled ? 'on' : 'off'); } catch {}
  });
  return ({x, z, yaw, animal = 'Explorer', gait = 'Idle'}) => {
    let target = route[visited];
    let metres = target ? Math.hypot(x - target.point[0], z - target.point[1]) : 0;
    if (target && metres <= 3.2) {
      target = route[++visited];
      metres = target ? Math.hypot(x - target.point[0], z - target.point[1]) : 0;
    }
    if (!enabled || pad.hidden) return;
    if (lastVisit !== visited) {
      title.textContent = target?.name ?? 'Valley surveyed';
      hint.textContent = target?.cue ?? 'All landmarks reached';
      survey.textContent = visited + ' / ' + route.length;
      segments.forEach((segment, i) => segment.classList.toggle('visited', i < visited));
      lastVisit = visited; lastMetres = -1;
    }
    const rounded = Math.round(metres);
    if (rounded !== lastMetres) {
      distance.textContent = target ? rounded + ' m' : '';
      lastMetres = rounded;
    }
    if (animal !== lastAnimal) {
      const [mark, color] = crests[animal.toLowerCase()] ?? ['wild', '#c1d9ca'];
      species.textContent = animal; crest.setAttribute('href', '#emblem-' + mark);
      pad.style.setProperty('--field-mark', color); lastAnimal = animal;
    }
    if (gait !== lastGait) {
      motion.textContent = gaitNames[gait] || gait || 'At rest'; lastGait = gait;
    }
    chart(x, z, yaw, target?.point);
  };
}
