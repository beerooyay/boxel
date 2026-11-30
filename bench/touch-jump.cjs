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
    stick.y -= 38;
    await touch('touchMove', [stick]);
    await page.waitForFunction(() => {
      const p = window.__game.state().player;
      return p.grounded && Math.hypot(p.vx, p.vz) > .8;
    });
    await touch('touchStart', [stick, jump]);
    const takeoff = await page.waitForFunction(() => {
      const p = window.__game.state().player;
      return !p.grounded && p.vy > 0 && [p.x, p.z];
    }, null, { timeout: 10000 });
    const airborneTravel = await page.waitForFunction(([x,z]) => {
      const p = window.__game.state().player;
      const distance = Math.hypot(p.x-x,p.z-z);
      return !p.grounded && distance > .25 && distance;
    }, await takeoff.jsonValue(), { timeout: 10000 });
    await touch('touchEnd', []);
    console.log('Jump advanced with both contacts held (metres)', await airborneTravel.jsonValue());
    await page.waitForFunction(() => window.__game.state().player.grounded);
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
