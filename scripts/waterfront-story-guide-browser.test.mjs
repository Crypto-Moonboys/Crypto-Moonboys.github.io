import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright';

test('Harbor log locates live scenes and lets players request either open evidence check', async t => {
  const executablePath = process.env.CHROMIUM_EXECUTABLE_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
  const browser = await chromium.launch({ executablePath });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 740 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', error => errors.push(error));
  const now = Date.UTC(2026, 11, 12, 12);
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1_000);
  const place = { name: 'Seawall mural viewpoint', x: 22, y: 10 };
  const title = 'The Name Under the Paint';
  const lines = [{ actor: 'leader:0', text: 'The wall credit is here.' }, { actor: 'leader:3', text: 'Check the record.' }];
  const choices = [
    { storyId: 19, action: 'wall-credit-photo', title, open: true },
    { storyId: 20, action: 'lamp-handover', title: 'The Watch Lamp Went Dark', open: true },
  ];
  const received = [];
  await page.route('https://waterfront.test/**', async route => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/blocktopia/waterfront/stories') {
      if (route.request().method() === 'POST') {
        const id = route.request().postDataJSON().id;
        received.push(id);
        const choice = choices.find(entry => entry.storyId === id);
        choice.requested = true;
        return route.fulfill({ json: { ok: true, contribution: choice } });
      }
      const serverTime = await page.evaluate(() => Date.now());
      return route.fulfill({ json: {
        revision: 1 + received.length, serverTime, contributions: choices,
        scenes: [{ id: 2, startsAt: now, endsAt: now + 300_000, place, lines }],
        recent: [{ id: 2, title, text: 'The crews have called a meeting.', at: now }],
      } });
    }
    if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: `
      <details open id="log"><summary>Harbor log</summary>
      <section data-live-scenes hidden><h3>Live scenes</h3><ul></ul></section>
      <p data-story-status></p><ol></ol></details>
      <script type="module">
        import { connectWaterfrontStories } from '/stories.mjs';
        connectWaterfrontStories({ access: () => true, api: () => location.origin,
          findRoute: () => [], log: document.querySelector('#log'), repaint() {},
          center(point) { window.centeredAt = point; },
          submitContribution(id) { return fetch('/blocktopia/waterfront/stories', {
            method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }),
          }).then(response => response.json()); }
        });
      </script>` });
    if (['/stories.mjs', '/story-contribution.mjs'].includes(pathname)) {
      const source = new URL('../games/block-topia/waterfront' + pathname, import.meta.url);
      return route.fulfill({ contentType: 'text/javascript', body: readFileSync(source, 'utf8') });
    }
    return route.fulfill({ status: 404 });
  });

  await page.goto('https://waterfront.test/');
  await page.getByText(/Dialogue starts at/).waitFor();
  const locate = page.getByRole('button', { name: 'Show scene on map at Seawall mural viewpoint' });
  await locate.click();
  assert.deepEqual(await page.evaluate(() => window.centeredAt), { x: 22.5, y: 10.5 });
  await page.getByRole('button', { name: 'Request wall credit check' }).click();
  await page.getByText(/Wall credit check requested/).waitFor();
  await page.getByRole('button', { name: 'Request lamp handover check' }).click();
  await page.getByText(/Lamp handover check requested/).waitFor();
  assert.deepEqual(received, [19, 20]);

  await page.clock.fastForward(60_000);
  await page.getByText('Happening now').waitFor();
  await locate.focus();
  await page.clock.fastForward(12_000);
  await page.locator('[data-live-scenes]').waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Harbor log');
  await page.getByText(/The crews have called a meeting/).waitFor();
  assert.deepEqual(errors, []);
});
