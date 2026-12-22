// Exercise the normal field controls with two concurrent browser contacts.
// A synthetic button.click() also passes on builds where the second thumb fails.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

async function main() {
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined });
  try {
    const page = await browser.newPage({ hasTouch: true, isMobile: true, deviceScaleFactor: 3, viewport: { width: 390, height: 720 } });
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    const input = await page.context().newCDPSession(page);
    const touch = (type, touchPoints) => input.send('Input.dispatchTouchEvent', { type, touchPoints });
    const center = async (selector, id) => {
      const box = await page.locator(selector).boundingBox();
      assert.ok(box, selector + ' must be visible');
      return { id, x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    await page.goto(process.argv[2] || 'http://127.0.0.1:8790/demo/?cameraCheck');
    await page.waitForFunction(() => window.__game?.ready, null, { timeout: 120000 });
    await page.locator('#go').tap();
    // Sweep both ways before walking. A dropped context can leave input
    // callbacks alive, so check actual frame progress and the GL state too.
    const initial = await page.evaluate(()=>window.__game.state().player.yaw);
    for (const reverse of [false,true]) {
      const finger = {id:3, x:reverse?90:330, y:210};
      await touch('touchStart',[finger]);
      for(let i=0;i<12;i++){
        finger.x+=reverse?20:-20;
        await touch('touchMove',[finger]);
      }
      await touch('touchEnd',[]);
      const yaw = await page.evaluate(()=>window.__game.state().player.yaw);
      if(reverse) assert.ok(Math.abs(yaw-initial)<.15);
      else assert.ok(Math.abs(yaw-initial)>1);
    }
    const stick = await center('#stick', 1);
    const jump = await center('#bJump', 2);
    await touch('touchStart', [stick]);
    // A moving charge keeps the stride and uses Gallop_Leap on release.
    // The charged arc has a longer flight time even with the same clip.
    let tapDuration;
    stick.y -= 30;
    await touch('touchMove', [stick]);
    for (const held of [false,true]) {
      await page.waitForFunction(() => {
        const {player,clip}=window.__game.state();
        return clip==='Walk' && player.grounded && Math.hypot(player.vx,player.vz)>.4;
      }, null, {timeout:30000});
      const before=await page.evaluate(()=>window.__game.state().pose.landingTime);
      await touch('touchStart',[stick,jump]);
      if (held) await page.waitForFunction(start=>{
        const {player,pose,clip}=window.__game.state();
        return player.grounded && clip==='Walk' && pose.landingTime>start+.7;
      },before,{timeout:15000});
      // Chromium takes the contacts to END; the first thumb stays on the stick.
      await touch('touchEnd',[jump]);
      const takeoff=await page.waitForFunction(()=>{
        const {player,clip}=window.__game.state();
        return clip==='Gallop_Leap' && !player.grounded && player.vy>0 &&
          [player.x,player.z,player.flightDuration];
      }, null, {timeout:15000});
      const [x,z,duration]=await takeoff.jsonValue();
      if(held) assert.ok(duration>tapDuration*1.1);
      else tapDuration=duration;
      const airborneTravel=await page.waitForFunction(([x,z])=>{
        const p=window.__game.state().player, distance=Math.hypot(p.x-x,p.z-z);
        return !p.grounded && distance>.25 && distance;
      }, [x,z], {timeout:15000});
      console.log(held?'Charged jump':'Tapped jump', 'with stick held (metres)',await airborneTravel.jsonValue());
      await page.waitForFunction(()=>window.__game.state().player.grounded);
    }
    await touch('touchEnd',[]);
    assert.equal(await page.evaluate(()=>{
      const gl=document.querySelector('#gl').getContext('webgl2');
      return !gl.isContextLost() && gl.getError()===gl.NO_ERROR;
    }),true);
    assert.deepEqual(errors,[]);
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
