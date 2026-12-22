// Exercise the actual touch camera and saved display controls.
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');

async function main() {
  const browser = await chromium.launch({channel:process.env.CHROME_CHANNEL || undefined});
  try {
    const page = await browser.newPage({
      ...devices['iPhone 14'], viewport:{width:393,height:668},
      hasTouch:true, reducedMotion:'no-preference',
    });
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(()=>{
      const proto = WebGL2RenderingContext.prototype;
      const lookup = proto.getUniformLocation, setInt = proto.uniform1i, setPair = proto.uniform2f;
      const names = new WeakMap();
      window.optics = {focus:null,turn:[]};
      proto.getUniformLocation = function(program,name) {
        const location = lookup.call(this,program,name);
        if (location) names.set(location,name);
        return location;
      };
      proto.uniform1i = function(location,value) {
        if (names.get(location)==='uFocus') optics.focus = Boolean(value);
        return setInt.call(this,location,value);
      };
      proto.uniform2f = function(location,x,y) {
        if (names.get(location)==='uTurnBlur') {
          optics.turn.push(Math.hypot(x,y));
          if (optics.turn.length>180) optics.turn.shift();
        }
        return setPair.call(this,location,x,y);
      };
    });
    const url = new URL(process.argv[2] || 'http://127.0.0.1:8790/demo/');
    url.searchParams.set('animal','Sojourn');
    await page.goto(url.href);
    await page.locator('#go:enabled').tap({timeout:60000});
    await page.waitForTimeout(700);
    assert.equal(await page.evaluate(()=>optics.focus),true);
    const [scene,display] = await page.evaluate(()=>{
      const canvas = document.querySelector('#gl');
      return [__game.sceneResolution,[canvas.width,canvas.height]];
    });
    assert.ok(display[0]>scene[0] && display[1]>scene[1]);
    assert.ok(scene[0]*scene[1]<=440000 && display[0]*display[1]<=760000);
    console.log('Scene and presentation dimensions',scene,display);

    const input = await page.context().newCDPSession(page);
    const send = (type,x) => input.send('Input.dispatchTouchEvent',{
      type,touchPoints:x===undefined ? [] : [{x,y:330,id:1}],
    });
    async function swipe() {
      await page.evaluate(()=>optics.turn.length=0);
      await send('touchStart',350);
      for(let n=1;n<=12;n++) {
        await send('touchMove',350-18*n);
        await page.waitForTimeout(20);
      }
      await send('touchEnd');
      await page.waitForTimeout(250);
      return page.evaluate(()=>[Math.max(...optics.turn),optics.turn.at(-1)]);
    }
    const on = await swipe();
    console.log('Turn strength and settled strength',on);
    assert.ok(on[0]>.3);
    assert.equal(on[1],0);

    await page.locator('#menuOpen').tap();
    await page.locator('#tabSettings').click();
    await page.locator('#depthFocus').selectOption('off');
    await page.locator('#turnBlur').selectOption('off');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    const preferences = await page.evaluate(()=>[
      localStorage.getItem('tarn.depthFocus'),localStorage.getItem('tarn.turnBlur'),
    ]);
    assert.deepEqual(preferences,['off','off']);
    assert.equal(await page.evaluate(()=>optics.focus),false);
    const off = await swipe();
    assert.deepEqual(off,[0,0]);
    assert.equal(await page.evaluate(()=>document.querySelector('#gl').getContext('webgl2').getError()),0);
    assert.deepEqual(errors,[]);
  } finally {
    await browser.close();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
