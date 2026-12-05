// Exercise the normal field controls with two concurrent browser contacts.
// A synthetic button.click() also passes on builds where the second thumb fails.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

async function main() {
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined });
  try {
    const page = await browser.newPage({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 720 } });
    const input = await page.context().newCDPSession(page);
    const touch = (type, touchPoints) => input.send('Input.dispatchTouchEvent', { type, touchPoints });
    const center = async (selector, id) => {
      const box = await page.locator(selector).boundingBox();
      assert.ok(box, selector + ' must be visible');
      return { id, x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    await page.goto(process.argv[2] || 'http://127.0.0.1:8790/demo/?light');
    await page.waitForFunction(() => window.__game?.ready, null, { timeout: 120000 });
    await page.locator('#go').tap();
    const stick = await center('#stick', 1);
    const jump = await center('#bJump', 2);
    await touch('touchStart', [stick]);
    // A partial stick keeps Aven walking so a press can become a charge.
    // At full gallop she has a separate immediate running leap.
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
        return player.grounded && clip==='Jump_Hold' && pose.landingTime>start+.7;
      },before,{timeout:15000});
      // Chromium takes the contacts to END; the first thumb stays on the stick.
      await touch('touchEnd',[jump]);
      const takeoff=await page.waitForFunction(expected=>{
        const {player,clip}=window.__game.state();
        return clip===expected && !player.grounded && player.vy>0 && [player.x,player.z];
      }, held?'Jump_Launch_Far':'Jump_Launch', {timeout:15000});
      const airborneTravel=await page.waitForFunction(([x,z])=>{
        const p=window.__game.state().player, distance=Math.hypot(p.x-x,p.z-z);
        return !p.grounded && distance>.25 && distance;
      }, await takeoff.jsonValue(), {timeout:15000});
      console.log(held?'Charged jump':'Tapped jump', 'with stick held (metres)',await airborneTravel.jsonValue());
      await page.waitForFunction(()=>window.__game.state().player.grounded);
    }
    await touch('touchEnd',[]);
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
