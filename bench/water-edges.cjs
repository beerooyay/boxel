// The mobile reflection cache is bypassed by ?test and by swimming. Use the
// ordinary field renderer, with open water at both edges and a stationary eye.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

async function measure(browser, light) {
  const page = await browser.newPage({
    viewport: { width:393, height:668 }, deviceScaleFactor:3, isMobile:true, hasTouch:true,
  });
  const url = new URL(process.argv[2] || 'http://127.0.0.1:8790/demo/');
  url.searchParams.set('animal','Sojourn');
  if (light) url.searchParams.set('light','1');
  await page.addInitScript(() => {
    const proto = WebGL2RenderingContext.prototype;
    const lookup = proto.getUniformLocation, set = proto.uniform1i;
    const flags = new WeakSet();
    proto.getUniformLocation = function(program,name) {
      const loc = lookup.call(this,program,name);
      if (loc && name === 'uReuseMirror') flags.add(loc);
      return loc;
    };
    proto.uniform1i = function(loc,value) {
      if (flags.has(loc)) window.cachedMirror = Boolean(value);
      return set.call(this,loc,value);
    };
  });
  await page.goto(url.href);
  await page.locator('#go:enabled').tap({timeout:120000});
  const groups = await page.evaluate(async () => {
    const gl = document.querySelector('#gl').getContext('webgl2');
    window.__game.look({eye:[16,window.__game.H(16,60)+1.65,60],yaw:-.86,pitch:.155});
    const groups = [{count:0,left:0,right:0},{count:0,left:0,right:0}];
    const submit = gl.fenceSync;
    // Tag the water pass by its actual uniform, since the refresh interval
    // can vary by device. Read before the browser discards the back buffer.
    let frames = 0;
    return await new Promise((resolve,reject) => {
      setTimeout(()=>reject(Error('No shoreline frames')),15000);
      gl.fenceSync = function(...args) {
        const fence = submit.apply(gl,args);
        if (++frames <= 12) return fence;
        const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
        const y = Math.floor(.46*h), rows = Math.floor(.063*h);
        const pixels = new Uint8Array(3*rows*4);
        function blue(x) {
          gl.readPixels(x,y,3,rows,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
          let sum = 0;
          for (let i=2;i<pixels.length;i+=4) sum += pixels[i];
          return sum/(3*rows);
        }
        const group = groups[Number(window.cachedMirror)];
        if (!group) {
          reject(Error('No mirror pass'));
          return fence;
        }
        group.left += blue(0);
        group.right += blue(w-3);
        group.count++;
        if (gl.getError() !== gl.NO_ERROR) reject(Error('WebGL error reading shoreline'));
        if (frames >= 48) resolve(groups);
        return fence;
      };
    });
  });
  await page.close();
  const [fresh,cached] = groups;
  assert.ok(fresh.count >= 4 && cached.count >= 4,'Need both fresh and cached frames');
  for (const edge of ['left','right']) {
    const delta = Math.abs(fresh[edge]/fresh.count - cached[edge]/cached.count);
    console.log(light ? 'Light' : 'Normal',edge,'mean blue difference',delta.toFixed(2));
    assert.ok(delta < 6,'Cached reflections must keep the shoreline colour');
  }
}

(async () => {
  const browser = await chromium.launch({channel:process.env.CHROME_CHANNEL || undefined});
  try {
    await measure(browser,false);
    await measure(browser,true);
  } finally {
    await browser.close();
  }
})().catch(error=>{ console.error(error); process.exitCode=1; });
