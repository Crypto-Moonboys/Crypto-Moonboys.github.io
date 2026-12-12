import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { chromium } from 'playwright';

test('a cold reward sheet animates after loading and an abandoned cue stays dismissed', { timeout: 30000 }, async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const effects = await readFile(new URL('../js/moonpet-effects.js', import.meta.url), 'utf8');
  const origin = 'http://moonpet.test';
  await page.route(origin + '/', route => route.fulfill({
    contentType: 'text/html', body: '<main id="moonpet-app"><section class="viewport"></section></main>',
  }));
  await page.goto(origin);
  await page.addScriptTag({ content: effects });
  await page.clock.install();
  await page.evaluate(() => {
    window.drawn = [];
    const drawImage = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (...args) {
      window.drawn.push({ effect: this.canvas.parentElement.dataset.moonpetEffect, x: args[1], y: args[2] });
      return drawImage.apply(this, args);
    };
  });
  let incoming = Promise.withResolvers();
  await page.route(origin + '/art/moonpet-fx/*', route => incoming.resolve(route));
  const play = id => page.evaluate(id => MoonpetEffects.play(id), id);
  async function fulfillSheet(route, id) {
    const sheet = await readFile(new URL('../art/moonpet-fx/' + id + '-sprite-runtime.webp', import.meta.url));
    await route.fulfill({ contentType: 'image/webp', body: sheet });
  }

  await page.evaluate(() => MoonpetEffects.showResult('weekly_boss', { move: 'strike' },
    { accepted: true, reason: 'boss_defeated' }, {}, {}, {}));
  const first = await incoming.promise;
  incoming = Promise.withResolvers();
  await page.evaluate(() => MoonpetEffects.play('tap', { anchor: document.querySelector('.viewport') }));
  const tap = await incoming.promise;
  await page.clock.fastForward(1400);
  await Promise.all([fulfillSheet(first, 'victory'), fulfillSheet(tap, 'tap')]);
  await page.waitForFunction(() => ['victory', 'tap'].every(effect =>
    window.drawn.some(draw => draw.effect === effect && (draw.x !== 0 || draw.y !== 0))));
  await page.clock.runFor(1300);
  const victoryFrames = await page.evaluate(() => window.drawn.filter(draw => draw.effect === 'victory')
    .map(({ x, y }) => [x, y]));
  assert.deepEqual(victoryFrames, Array.from({ length: 12 }, (_, i) => [i % 4 * 160, Math.floor(i / 4) * 160]),
    'the delayed Weekly Boss victory plays all twelve cells in order');
  assert.equal(await page.locator('.moonpet-vfx').count(), 0);

  incoming = Promise.withResolvers();
  await play('defeat');
  const hidden = await incoming.promise;
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
  const drawnBefore = await page.evaluate(() => window.drawn.length);
  await fulfillSheet(hidden, 'defeat');
  await page.clock.runFor(300);
  assert.equal(await page.evaluate(() => window.drawn.length), drawnBefore);
  assert.equal(await page.locator('.moonpet-vfx').count(), 0);

  incoming = Promise.withResolvers();
  await play('bonus');
  await incoming.promise;
  await page.clock.fastForward(20000);
  assert.equal(await page.locator('.moonpet-vfx').count(), 0, 'a stalled load releases the overlay');
  incoming = Promise.withResolvers();
  await play('bonus');
  await fulfillSheet(await incoming.promise, 'bonus');
  await page.waitForFunction(previous => window.drawn.length > previous, drawnBefore);
});
