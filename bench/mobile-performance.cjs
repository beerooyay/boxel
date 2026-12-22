// Actual frame submission cadence on the ordinary touch renderer. The GPU
// fence in the game limits the queue to one frame, so missed refreshes count.
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');

async function main() {
  const url = new URL(process.argv[2] || 'http://127.0.0.1:8790/demo/');
  const profile = process.env.PROFILE || 'landscape';
  const device = devices[profile === 'portrait' ? 'Pixel 7' : 'Pixel 7 landscape'];
  const browser = await chromium.launch({channel:process.env.CHROME_CHANNEL || undefined});
  try {
    const page = await browser.newPage(device);
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(()=>{
      const original = WebGL2RenderingContext.prototype.fenceSync;
      window.submittedFrames = [];
      WebGL2RenderingContext.prototype.fenceSync = function(...args) {
        if (window.measureFrames) window.submittedFrames.push(performance.now());
        return original.apply(this,args);
      };
    });
    await page.goto(url.href);
    await page.locator('#go:enabled').tap({timeout:120000});
    const routes = [];
    for (const view of ['shore','meadow','mushrooms','swim']) {
      await page.evaluate(view=>{
        if (view === 'swim') {
          const x=28,z=24;
          __game.look({eye:[x,__game.H(x,z)+1.65,z],yaw:-Math.PI/2,pitch:-.38});
        } else __game.look(view);
      },view);
      await page.waitForTimeout(1300);
      if (view === 'swim') await page.keyboard.down('w');
      await page.evaluate(()=>{window.submittedFrames.length=0; window.measureFrames=true;});
      await page.waitForTimeout(2500);
      if (view === 'swim') await page.keyboard.up('w');
      const stats = await page.evaluate(()=>{
        window.measureFrames=false;
        const gl=document.querySelector('#gl').getContext('webgl2'), frames=window.submittedFrames;
        const intervals=frames.slice(1).map((t,i)=>t-frames[i]);
        const seconds=(frames.at(-1)-frames[0])/1000;
        intervals.sort((a,b)=>a-b);
        const s=__game.state();
        return {
          fps:Math.round(10*intervals.length/seconds)/10,
          p95:Math.round(intervals[Math.floor(.95*intervals.length)]*10)/10,
          submissions:frames.length,
          grass:s.instances.grassDrawn, population:s.instances.grass,
          sceneResolution:__game.sceneResolution ?? [gl.drawingBufferWidth,gl.drawingBufferHeight],
          resolution:[gl.drawingBufferWidth,gl.drawingBufferHeight],
          swimming:s.player.swimming, glError:gl.getError()
        };
      });
      assert.ok(stats.submissions>0);
      assert.equal(stats.glError,0);
      routes.push({view,...stats});
    }
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({profile,url:url.href,routes},null,2));
  } finally { await browser.close(); }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
