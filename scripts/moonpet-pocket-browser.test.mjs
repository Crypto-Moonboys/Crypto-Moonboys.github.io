import assert from 'node:assert/strict';
import { createMoonpetBrowserHarness } from './moonpet-browser-fixture.mjs';

const harness = await createMoonpetBrowserHarness();
const activePet = 'fixture-space-2';

function awaitState(page, accepts) {
  return page.waitForResponse(async response => {
    if (!response.ok() || !response.url().endsWith('/telegram-pets/app/state')) return false;
    const { state } = await response.json();
    return state?.pet?.pet_id === activePet && accepts(state.pet, state);
  }, { timeout: 15_000 });
}

async function expectMeter(page, name, value) {
  await page.waitForFunction(({ name, value }) => {
    const meter = document.querySelector('[role="meter"][aria-label="' + name + '"]');
    return meter?.getAttribute('aria-valuenow') === String(value);
  }, { name, value }, { timeout: 10_000 });
}

async function care(page, action) {
  const panel = page.locator('[data-panel="care"]');
  const button = panel.locator('[data-action="' + action + '"]');
  await panel.waitFor();
  if (!await button.isVisible()) await panel.locator('summary').click();
  const saved = page.waitForResponse(response =>
    response.url().endsWith('/telegram-pets/app/action') &&
    response.request().postDataJSON().action === action
  );
  const [, response] = await Promise.all([button.click(), saved]);
  const { result } = await response.json();
  assert.equal(result.accepted, true);
  assert.equal(response.request().postDataJSON().displayed_pet_id, activePet);
  if (action !== 'daily_chest') await page.locator('#terminal-output').getByText(/SAVE CONFIRMED/).waitFor();
  return result.pet;
}

let telegram, pocket;
try {
  telegram = await harness.setup({
    pets: 3,
    clock: true,
    prepare(fixture) {
      fixture.active(activePet);
      fixture.sql.prepare('UPDATE telegram_pet_profiles SET hunger=55,happiness=50,cleanliness=50 WHERE telegram_id=?')
        .run(fixture.owner);
      fixture.sql.prepare('UPDATE telegram_pet_instances SET hunger=55,happiness=50,cleanliness=50 WHERE pet_id=?')
        .run(activePet);
    },
  });
  pocket = await harness.setup({ website: true, sharedFixture: telegram.f, clock: true });

  const [telegramBoot, pocketBoot] = await Promise.all([
    Promise.all([awaitState(telegram.page, () => true), telegram.open({ waitForArt: false })]).then(([response]) => response),
    Promise.all([awaitState(pocket.page, () => true), pocket.open({ waitForArt: false, pocket: true })]).then(([response]) => response),
  ]);
  assert.ok(telegramBoot.request().postDataJSON().init_data, 'Telegram uses its signed Mini App identity');
  assert.equal(typeof pocketBoot.request().postDataJSON().telegram_auth?.id, 'number', 'Pocket uses the linked website identity');
  assert.equal(pocketBoot.request().postDataJSON().init_data, undefined);
  assert.equal(await telegram.page.locator('html[data-moonpet-pocket]').count(), 0);
  assert.equal(await pocket.page.locator('html[data-moonpet-pocket]').count(), 1);
  const syncNow = pocket.page.getByRole('button', { name: 'Sync Now', exact: true });
  await syncNow.waitFor();

  await expectMeter(telegram.page, 'FULLNESS', 45);
  await expectMeter(pocket.page, 'FULLNESS', 45);
  const fed = await care(pocket.page, 'feed');
  assert.ok(fed.hunger < 55);
  await expectMeter(pocket.page, 'FULLNESS', 100 - Math.floor(fed.hunger));
  const telegramRefresh = awaitState(telegram.page, pet => pet.hunger === fed.hunger);
  await Promise.all([telegramRefresh, telegram.page.clock.fastForward(35_000)]);
  await expectMeter(telegram.page, 'FULLNESS', 100 - Math.floor(fed.hunger));

  const cleaned = await care(telegram.page, 'clean');
  assert.ok(cleaned.cleanliness > 50);
  const pocketRefresh = awaitState(pocket.page, pet => pet.cleanliness === cleaned.cleanliness);
  await Promise.all([pocketRefresh, pocket.page.clock.fastForward(35_000)]);
  await expectMeter(pocket.page, 'CLEAN', Math.floor(cleaned.cleanliness));

  const played = await care(telegram.page, 'play');
  assert.ok(played.happiness > 50);
  const manualRefresh = awaitState(pocket.page, pet => pet.happiness === played.happiness);
  await Promise.all([manualRefresh, syncNow.click()]);
  await pocket.page.locator('#terminal-output').getByText(/LIVE SAVE REFRESHED/).waitFor();
  await expectMeter(pocket.page, 'FUN', Math.floor(played.happiness));

  const cacheButton = page => page.locator('[data-panel="care"] [data-action="daily_chest"]');
  const pocketCache = cacheButton(pocket.page);
  await pocketCache.getByText(/40 MOON GOLD/).waitFor();
  assert.equal(await pocketCache.isEnabled(), true);
  await care(pocket.page, 'daily_chest');
  await pocketCache.getByText(/CLAIMED TODAY/).waitFor();
  assert.equal(await pocketCache.isDisabled(), true);
  const telegramCacheRefresh = awaitState(telegram.page, (_pet, state) => state.guidance?.daily_cache?.claimed === true);
  await Promise.all([telegramCacheRefresh, telegram.page.clock.fastForward(35_000)]);
  const telegramCache = cacheButton(telegram.page);
  await telegramCache.getByText(/CLAIMED TODAY/).waitFor();
  assert.equal(await telegramCache.isDisabled(), true);

  const savedEvents = telegram.f.sql.prepare(`
    SELECT event_type, pet_id, COUNT(*) AS count
    FROM telegram_pet_events
    WHERE telegram_id=? AND status='accepted' AND event_type IN ('feed','clean','play','daily_chest')
    GROUP BY event_type, pet_id ORDER BY event_type
  `).all(telegram.f.owner);
  assert.deepEqual(savedEvents.map(event => [event.event_type, event.pet_id, event.count]), [
    ['clean', activePet, 1], ['daily_chest', activePet, 1], ['feed', activePet, 1], ['play', activePet, 1],
  ]);
  assert.deepEqual(telegram.errors, []);
  assert.deepEqual(pocket.errors, []);
  assert.deepEqual(harness.blockedWorkerRequests, []);
  console.log('Moonpet Pocket Mode: selected existing pet, Pocket ↔ Telegram care sync, Sync Now, and shared Daily Cache passed.');
} finally {
  try {
    await pocket?.close();
  } finally {
    try { await telegram?.close(); }
    finally { await harness.close(); }
  }
}
