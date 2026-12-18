import { bumperInput } from './powers.js';
// Standard Gamepad mapping. Apply a radial dead zone so diagonal input retains its direction.
function axisPair(x = 0, y = 0) {
  const length = Math.hypot(x, y);
  if (length <= 0.16) return [0, 0];
  const gain = (Math.min(1, length) - 0.16) / (0.84 * length);
  return [x * gain, y * gain];
}

export function foxController() {
  const bumpers=bumperInput();
  const input = { x: 0, forward: 0, run: false, slide: false, bendSize: 0, bendReach: 0, power: 0, jump: false };
  let previous = [], active = -1, unavailable = false;
  function poll(dt, { started, menu, gallery, toggleMenu, look, jump, toggleCamera, cycleElement }) {
    input.x = input.forward = 0;
    input.run = false;
    input.power=input.bendSize=input.bendReach=0;
    input.slide = input.jump = false;
    if (unavailable || document.hidden || !document.hasFocus()) { bumpers.reset();return; }
    let devices;
    try { devices = navigator.getGamepads?.(); }
    catch { unavailable = true; return; } // Embedded players may restrict gamepad access.
    const pads = devices?.length ? Array.from(devices).filter(p => p?.mapping === 'standard') : [];
    const pad = pads.find(p => p.buttons.some(b => b.pressed) || p.axes.some(a => Math.abs(a) > 0.2))
      || pads.find(p => p.index === active);
    if (!pad) {
      bumpers.reset();
      if (active !== -1) {
        document.body.classList.remove('using-controller');
        previous = [];
        active = -1;
      }
      return;
    }
    if (pad.index !== active) {
      bumpers.reset();
      previous = [];
      document.body.classList.add('using-controller');
    }
    active = pad.index;
    const buttons = pad.buttons.map(b => b.pressed);
    const hit = i => buttons[i] && !previous[i];
    try {
      if(!started || gallery.open || menu.open || hit(9))bumpers.reset();
      if (!started) {
        if (hit(0) || hit(9)) document.getElementById('go').click();
      } else if (gallery.open || menu.open) {
        const dialog = gallery.open ? gallery : menu;
        if (hit(1) || hit(9)) { dialog.close(); return; }
        if(dialog===menu && (hit(4)||hit(5))){
          const tabs=[...menu.querySelectorAll('[role=tab]')];
          const current=tabs.indexOf(menu.querySelector('[role=tab][aria-selected=true]'));
          tabs[(current+tabs.length+(hit(5)?1:-1))%tabs.length]?.click();
          return;
        }
        const guide = dialog.querySelector('#pageControls:not([hidden])');
        if (guide && (hit(12) || hit(13)) && guide.scrollHeight > guide.clientHeight) {
          const delta = hit(12) ? -1 : 1;
          const before = guide.scrollTop;
          guide.scrollTop += delta * guide.clientHeight * .75;
          if (guide.scrollTop !== before) return;
        }
        const items = Array.from(dialog.querySelectorAll('button:not(:disabled), select:not(:disabled), a[href], summary, video[controls]')).filter(el => el.getClientRects().length && el.tabIndex!==-1);
        const i = items.indexOf(document.activeElement);
        const item = items[i];
        if(item?.getAttribute('role')==='tab' && (hit(14)||hit(15))){
          item.dispatchEvent(new KeyboardEvent('keydown',{key:hit(14)?'ArrowLeft':'ArrowRight'}));
          return;
        }
        if (item?.tagName === 'SELECT' && (hit(14) || hit(15) || hit(0))) {
          const n = item.options.length;
          item.selectedIndex = (item.selectedIndex + (hit(14) ? -1 : 1) + n) % n;
          item.dispatchEvent(new Event('change', { bubbles: true }));
          return;
        }
        const dir = hit(13) || hit(15) ? 1 : hit(12) || hit(14) ? -1 : 0;
        if (dir && items.length) items[(Math.max(0,i) + dir + items.length) % items.length].focus();
        else if (hit(0) && i >= 0) items[i].click();
      } else if (hit(9)) toggleMenu();
      else {
        const [x, y] = axisPair(...pad.axes.slice(0, 2));
        const [rx, ry] = axisPair(...pad.axes.slice(2, 4));
        input.x = x; input.forward = -y; input.run = buttons[7]; input.slide = buttons[1]; input.power = buttons[6]?4:bumpers.poll(buttons[4],buttons[5],dt);
        if(buttons[6]){
          bumpers.reset();
          input.bendReach=Number(!!buttons[15])-Number(!!buttons[14]);
          input.bendSize=Number(!!buttons[12])-Number(!!buttons[13]);
        } input.jump = buttons[0];
        look(rx * Math.abs(rx) * 2.8, ry * Math.abs(ry) * 1.9, dt);
        if (hit(0)) jump();
        if (hit(3)) toggleCamera();
        if (hit(2)) cycleElement?.();
      }
    } finally { previous = buttons; }
  }
  return { input, poll, resetPowers:bumpers.reset };
}
