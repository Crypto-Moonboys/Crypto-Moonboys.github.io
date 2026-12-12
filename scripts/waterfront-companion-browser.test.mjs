import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { chromium } from 'playwright';
import waterfrontDistrict from '../workers/moonboys-api/blocktopia/waterfront-district.js';
import { fixture, ID } from './lib/telegram-website-auth-fixtures.mjs';
import { handleWaterfrontCompanion } from '../workers/moonboys-api/routes/waterfront-companion.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const origin = 'https://waterfront.test';
const entrance = '/games/block-topia/waterfront/';
const owner = '123';
const issuedPet = { name: 'Harbor Scout', species_id: 'lantern_fox', art_identity_id: 'lantern_fox',
  evolution: 3, phase: 'adult' };
const seatEndpoint = '/blocktopia/waterfront/seat';
const companionEndpoint = '/blocktopia/waterfront/companion';
const transcribeEndpoint = '/telegram-pets/app/companion/transcribe';
const draftEndpoint = '/telegram-pets/app/wiki-draft';

function voiceFixture() {
  const fakeVoice = { name: 'Harbor Fixture', lang: 'en-GB', localService: true };
  const result = window.waterfrontBrowserFixture = { microphoneStarts: 0, microphoneStops: 0, speech: [] };
  Object.defineProperty(window, 'speechSynthesis', { value: {
    getVoices: () => [fakeVoice],
    addEventListener() {},
    removeEventListener() {},
    cancel() {},
    speak(utterance) {
      result.speech.push(utterance.text);
      utterance.onstart?.();
      queueMicrotask(() => utterance.onend?.());
    },
  } });
  Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class {
    constructor(text) { this.text = text; }
  } });
  Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: async ({ audio }) => {
    if (!audio) throw new Error('Expected microphone audio');
    const context = new AudioContext();
    await context.resume();
    const oscillator = context.createOscillator();
    const output = context.createMediaStreamDestination();
    oscillator.connect(output);
    oscillator.start();
    const [track] = output.stream.getAudioTracks();
    const stop = track.stop.bind(track);
    track.stop = () => {
      if (track.readyState === 'ended') return;
      stop();
      result.microphoneStops += 1;
      void context.close();
    };
    result.microphoneStarts += 1;
    return output.stream;
  } });
}

function mapFixture() {
  // Record the real painter's hit positions. The test still walks and interacts through the UI.
  function clearPoint(hits, tileSize, tile) {
    for (const offsetY of [0.78, 0.9, 0.55, 0.25]) {
      for (const offsetX of [0.5, 0.16, 0.84]) {
        const x = (tile.x + offsetX) * tileSize;
        const y = (tile.y + offsetY) * tileSize;
        const actor = hits.some(hit => hit.bounds
          ? x >= hit.bounds.left && x <= hit.bounds.right && y >= hit.bounds.top && y <= hit.bounds.bottom
          : Math.abs(hit.x - x) <= hit.spriteSize / 2 && y >= hit.y - hit.spriteSize && y <= hit.y + 3);
        if (!actor) return { offsetX, offsetY };
      }
    }
    return null;
  }
  Object.defineProperty(window, 'drawWaterfront', {
    configurable: true,
    set(draw) {
      Object.defineProperty(window, 'drawWaterfront', { configurable: true, value: (...args) => {
        const hits = [];
        const inspection = args[10];
        if (inspection) args[10] = { ...inspection, hit: actor => {
          hits.push(actor);
          inspection.hit(actor);
        } };
        const results = draw(...args);
        const { x, y } = args[2];
        window.waterfrontDrawFixture = { hits, player: { x, y }, rows: [...args[1]],
          appearance: args[12]?.appearance, shared: args[12]?.shared ?? [],
          clearPoint: tile => clearPoint(hits, args[3].tileSize, tile) };
        return results;
      } });
    },
  });
}

async function waterfrontBrowser(t, { voice = false, observeMap = false, viewport = { width: 980, height: 740 },
  pet = issuedPet, exchange, sharedBrowser } = {}) {
  const browser = sharedBrowser ?? await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    headless: true,
  });
  if (!sharedBrowser) t.after(() => browser.close());
  const page = await browser.newPage({ viewport, serviceWorkers: 'block', reducedMotion: 'reduce' });
  page.setDefaultTimeout(6500);
  if (voice) await page.addInitScript(voiceFixture);
  if (observeMap) await page.addInitScript(mapFixture);
  const requests = [];
  const blockedWrites = [];
  const errors = [];
  let companion = { ok: true, pet, pet_eligible: true, pet_status: pet ? 'available' : 'none', device: null, shared_art: true };
  let transcript = 'Follow me';
  const operations = new Map();
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) {
      if (!['GET', 'HEAD'].includes(request.method())) blockedWrites.push({ path: url.href, method: request.method() });
      return route.abort();
    }
    if (url.pathname === '/js/api-config.js') return route.fulfill({
      contentType: 'text/javascript',
      body: 'window.MOONBOYS_API={getApiBase:()=>location.origin,getApiBaseInfo:()=>({url:location.origin})};',
    });
    if (url.pathname === '/js/identity-gate.js') return route.fulfill({
      contentType: 'text/javascript',
      body: `const fixtureAuth=()=>window.waterfrontFixtureOwner?{id:window.waterfrontFixtureOwner,hash:'fixture-proof'}:null;
window.MOONBOYS_IDENTITY={ready:Promise.resolve(),getTelegramId:()=>window.waterfrontFixtureOwner,
  getSignedTelegramAuth:fixtureAuth,getTelegramAuth:fixtureAuth,getFreshTelegramAuth:async()=>fixtureAuth()};`,
    });
    if ([seatEndpoint, companionEndpoint, transcribeEndpoint, draftEndpoint].includes(url.pathname)) {
      const body = request.postDataJSON();
      requests.push({ path: url.pathname, body });
      if (exchange && [seatEndpoint, companionEndpoint].includes(url.pathname)) {
        const response = await exchange(url.pathname, body);
        return route.fulfill({ status: response.status, contentType: 'application/json', body: await response.text() });
      }
      if (url.pathname === companionEndpoint) return route.fulfill({ json: operations.get(body.op) ?? companion });
      if (url.pathname === transcribeEndpoint) return route.fulfill({ json: { ok: true, text: transcript } });
      if (url.pathname === draftEndpoint) return route.fulfill({ json: { ok: true, draft: '### A Waterfront milestone',
        edit_url: 'https://github.com/Crypto-Moonboys/Crypto-Moonboys.github.io/edit/community-wiki/community-wikis/community-harbor-1/world.md' } });
      if (body.action === 'leave') return route.fulfill({ json: { ok: true } });
      return route.fulfill({ json: {
        ok: true, faction_id: 'graffpunks', occupied: false, expires_in: 75,
        district: body.action === 'join' ? waterfrontDistrict : undefined,
      } });
    }
    if (url.pathname === '/clan-operations/state') {
      return route.fulfill({ json: { leaders: { chat_enabled: false, crews: [] } } });
    }
    if (!['GET', 'HEAD'].includes(request.method())) {
      blockedWrites.push({ path: url.pathname, method: request.method() });
      return route.fulfill({ status: 404 });
    }
    const relative = url.pathname === entrance ? entrance.slice(1) + 'index.html' : url.pathname.slice(1);
    const filename = path.resolve(root, relative);
    if (filename.startsWith(root) && existsSync(filename) && !url.pathname.endsWith('/')) return route.fulfill({ path: filename });
    if (url.pathname === entrance) return route.fulfill({ path: filename });
    return route.fulfill({ status: 404 });
  });
  const signIn = async (id = owner) => {
    await page.evaluate(value => {
      window.waterfrontFixtureOwner = value;
      window.dispatchEvent(new Event('moonboys:identity-change'));
    }, id);
  };
  const enter = async () => {
    await page.getByRole('button', { name: 'Enter Waterfront' }).click();
    await page.locator('#waterfront-game').waitFor();
    await page.locator('#waterfront-companion-open').waitFor();
  };
  const open = () => page.locator('#waterfront-companion-open').click();
  return {
    page, errors, requests, blockedWrites, signIn, enter, open,
    setCompanion: value => { companion = value; },
    setTranscript: value => { transcript = value; },
    setOperation: (key, value) => operations.set(key, value),
  };
}

function waitForText(page, selector, text) {
  return page.waitForFunction(({ selector, text }) =>
    document.querySelector(selector)?.textContent.includes(text), { selector, text });
}

function followingIs(page, following) {
  return page.waitForFunction(value => window.waterfrontCompanionMap?.snapshot()?.following === value, following);
}

async function openAppearance(page) {
  const settings = page.locator('#waterfront-companion-settings');
  if ((await settings.getAttribute('open')) === null) await settings.locator('summary').first().click();
}

async function choosePet(page) {
  await openAppearance(page);
  const source = page.locator('#waterfront-companion-source');
  await source.selectOption('moonpet');
  await page.waitForFunction(() => Boolean(window.waterfrontCompanionMap?.snapshot()?.position));
  await page.locator('#waterfront-companion-settings > summary').click();
}

async function walkTo(page, position) {
  const click = await page.evaluate(({ x, y }) => {
    const map = document.querySelector('#map');
    const scroll = document.querySelector('.map-scroll');
    const rows = window.waterfrontDistrict.rows;
    const tileWidth = map.clientWidth / rows[0].length;
    // The existing camera draws six decorative sea rows above the walkable grid.
    const tileHeight = map.clientHeight / (rows.length + 6);
    scroll.scrollLeft = tileWidth * (x + 0.5) - scroll.clientWidth / 2;
    scroll.scrollTop = tileHeight * (y + 6.5) - scroll.clientHeight / 2;
    const rect = map.getBoundingClientRect();
    const point = window.waterfrontDrawFixture.clearPoint({ x, y });
    if (!point) throw new Error('A character is blocking the walking square');
    return { x: rect.left + tileWidth * (x + point.offsetX), y: rect.top + tileHeight * (y + 6 + point.offsetY) };
  }, position);
  await page.mouse.click(click.x, click.y);
  try {
    await page.waitForFunction(({ x, y }) => {
      const player = window.waterfrontDrawFixture?.player;
      return player?.x === x && player?.y === y;
    }, position);
  } catch (error) {
    const actual = await page.evaluate(({ x, y }) => ({
      clickTarget: document.elementFromPoint(x, y)?.id,
      location: document.querySelector('#location')?.textContent,
    }), click);
    throw new Error(`Could not walk to ${position.x}, ${position.y}: ${JSON.stringify(actual)}`, { cause: error });
  }
}

function townLeader(page, excludedId = null) {
  return page.evaluate(excludedId => {
    const { hits, player, clearPoint } = window.waterfrontDrawFixture;
    const { rows, tiles, tileSize } = window.waterfrontDistrict;
    const distance = (left, right) => Math.abs(left.x - right.x) + Math.abs(left.y - right.y);
    const leaders = hits.filter(hit => hit.id !== excludedId && /^leader:[0-8]$/u.test(hit.id)).map(hit => {
      const x = Math.floor(hit.x / tileSize), y = Math.floor(hit.y / tileSize);
      const alternatives = [{ x: x + 1, y }, { x: x - 1, y }, { x, y: y + 1 }, { x, y: y - 1 }];
      const tile = alternatives.filter(point => tiles[rows[point.y]?.[point.x]]?.walkable && clearPoint(point))
        .sort((left, right) => distance(player, left) - distance(player, right))[0];
      return tile ? { id: hit.id, tile } : null;
    }).filter(Boolean);
    return leaders.sort((left, right) => distance(player, left.tile) - distance(player, right.tile))[0];
  }, excludedId);
}

async function recordCommand(page) {
  const mic = page.locator('#waterfront-companion-talk');
  const starts = await page.evaluate(() => window.waterfrontBrowserFixture.microphoneStarts);
  await mic.click();
  await page.waitForFunction(count => window.waterfrontBrowserFixture.microphoneStarts > count, starts);
  // MediaRecorder needs enough genuine samples to encode speech input.
  await page.waitForTimeout(320);
  await mic.click();
}

test('Waterfront plays atlas frames on keyboard activation and holds one frame with reduced motion', { timeout: 30_000 }, async t => {
  const { page, errors, signIn, enter } = await waterfrontBrowser(t);
  await page.addInitScript(() => {
    window.waterfrontFxFrames = [];
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (image, ...args) {
      const id = this.canvas.dataset.waterfrontFx;
      if (id === 'zoom-in' && image.src?.includes('/effects/interface-runtime.webp')) {
        window.waterfrontFxFrames.push(args[0] / 96);
      }
      return draw.call(this, image, ...args);
    };
  });
  await page.goto(origin + entrance);
  await signIn();
  await enter();
  const zoom = page.getByRole('button', { name: 'Zoom in', exact: true });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await zoom.press('Enter');
  await page.waitForFunction(() => new Set(window.waterfrontFxFrames).size >= 3);
  assert.equal(await zoom.evaluate(button => document.activeElement === button), true);
  await page.locator('[data-waterfront-fx="zoom-in"]').waitFor({ state: 'detached' });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => { window.waterfrontFxFrames = []; });
  await zoom.press('Enter');
  await page.waitForFunction(() => window.waterfrontFxFrames.length > 0);
  await page.locator('[data-waterfront-fx="zoom-in"]').waitFor({ state: 'detached' });
  assert.deepEqual(await page.evaluate(() => [...new Set(window.waterfrontFxFrames)]), [3]);
  assert.deepEqual(errors, []);
});

test('Waterfront offers a manual reload and protects an unfinished activity', { timeout: 30_000 }, async t => {
  const { page, errors, signIn, enter, open } = await waterfrontBrowser(t, { observeMap: true });
  await page.goto(origin + entrance);
  await signIn();
  await enter();
  await open();
  await waitForText(page, '#waterfront-companion', issuedPet.name);
  await choosePet(page);
  const leader = await townLeader(page);
  assert.ok(leader);
  await walkTo(page, leader.tile);
  await page.locator('#waterfront-companion-target').selectOption(leader.id);
  await page.locator('[data-companion-action="task"]').click();
  await openAppearance(page);
  const source = page.locator('#waterfront-companion-source');
  const removal = page.waitForEvent('dialog');
  const removing = source.selectOption('off');
  const removalPrompt = await removal;
  assert.match(removalPrompt.message(), /end your current activity/i);
  await removalPrompt.dismiss();
  await removing;
  assert.equal(await source.inputValue(), 'moonpet');
  await page.locator('#waterfront-companion-close').click();
  await page.evaluate(() => {
    const access = window.waterfrontAccess;
    window.waterfrontAuditReloads = 0;
    window.waterfrontAccess = { ...access, reload: async () => { window.waterfrontAuditReloads++; } };
    const now = Date.now;
    Date.now = () => refreshDeadline + 1;
    try { refreshWaterfront(); }
    finally { Date.now = now; }
  });
  const reloads = () => page.evaluate(() => window.waterfrontAuditReloads);
  assert.equal(await reloads(), 0);
  await page.getByRole('button', { name: 'Info', exact: true }).click();
  const update = page.getByRole('button', { name: 'Reload Waterfront' });
  await update.click();
  await waitForText(page, '#waterfront-refresh-status', 'Finish');
  assert.equal(await reloads(), 0);
  assert.equal(await page.evaluate(() => window.waterfrontCompanionMap.snapshot().encounter?.complete), false);
  const leaving = page.waitForEvent('dialog');
  const leaveClick = page.getByRole('button', { name: 'Leave Waterfront' }).click();
  const leavePrompt = await leaving;
  assert.match(leavePrompt.message(), /current activity will end/i);
  await leavePrompt.dismiss();
  await leaveClick;
  assert.equal(await page.locator('#waterfront-game').isVisible(), true);
  assert.equal(await page.evaluate(() => window.waterfrontCompanionMap.snapshot().encounter?.target.id), leader.id);
  await page.evaluate(() => {
    window.waterfrontCompanionMap.dismiss();
    window.waterfrontSharedMatchActive = () => true;
  });
  await update.click();
  assert.equal(await reloads(), 0);
  await page.evaluate(() => { window.waterfrontSharedMatchActive = () => false; });
  await update.click();
  assert.equal(await reloads(), 1);
  assert.deepEqual(errors, []);
});

test('Waterfront loads the signed current pet after admission, refreshes it, and clears it on identity loss', { timeout: 30_000 }, async t => {
  const { page, requests, errors, signIn, enter, open, setCompanion } =
    await waterfrontBrowser(t, { viewport: { width: 390, height: 844 } });
  await page.goto(origin + entrance);
  const login = page.getByRole('button', { name: 'Sign in with Telegram' });
  const panel = page.locator('#waterfront-companion');
  await login.waitFor();
  assert.equal(await page.locator('#waterfront-game').isVisible(), false);
  assert.equal(await panel.isVisible(), false);
  assert.equal(requests.filter(request => request.path === companionEndpoint).length, 0);

  await signIn();
  await enter();
  await open();
  await panel.waitFor();
  await waitForText(page, '#waterfront-companion', issuedPet.name);
  await choosePet(page);
  assert.equal(await panel.locator('#waterfront-companion-settings').getAttribute('open'), null);
  assert.equal(await panel.locator('#waterfront-companion-voice').getAttribute('open'), null);
  const characterPicker = panel.locator('#waterfront-companion-target');
  const paneBounds = await panel.boundingBox();
  const pickerBounds = await characterPicker.boundingBox();
  assert.ok(pickerBounds.y >= paneBounds.y && pickerBounds.y + pickerBounds.height <= paneBounds.y + paneBounds.height,
    'The nearby character picker fits on the first screen of the mobile companion panel');
  const join = requests.find(request => request.path === seatEndpoint && request.body.action === 'join').body;
  const current = requests.find(request => request.path === companionEndpoint).body;
  assert.equal(current.telegram_auth.id, owner);
  assert.equal(current.lease_id, join.lease_id);
  assert.match(join.lease_id, /^[a-f0-9-]{36}$/u);

  const renamed = 'Harbor Scout II';
  setCompanion({ ok: true, pet_eligible: true, pet_status: 'available', pet: { ...issuedPet, name: renamed }, device: null });
  await openAppearance(page);
  await page.locator('#waterfront-companion-sync').click();
  await waitForText(page, '#waterfront-companion', renamed);
  assert.equal(requests.filter(request => request.path === companionEndpoint).length >= 2, true);

  const leave = page.waitForRequest(request => request.url() === origin + seatEndpoint &&
    request.postDataJSON()?.action === 'leave');
  await signIn('');
  await leave;
  await login.waitFor();
  assert.equal(await panel.isVisible(), false);
  assert.equal(await page.locator('#waterfront-game').isVisible(), false);
  assert.equal(requests.some(request => request.path === seatEndpoint &&
    request.body.action === 'leave' && request.body.lease_id === join.lease_id), true);
  assert.deepEqual(errors, []);
});

test('Waterfront uses egg artwork only before hatching, even with no evolution unlocked', { timeout: 30_000 }, async t => {
  const egg = { name: 'Moonpet Egg', species_id: null, art_identity_id: null, evolution: 0, phase: 'egg' };
  const { page, signIn, enter, open, setCompanion } = await waterfrontBrowser(t, { pet: egg });
  await page.addInitScript(() => {
    window.waterfrontArtStages = [];
    window.MoonpetBotArtLoader = {
      async loadMoonpetBotArt({ evolutionStage }) {
        window.waterfrontArtStages.push(evolutionStage);
        return { assetsByRole: {}, roleMap: {} };
      },
    };
  });
  await page.goto(origin + entrance);
  await signIn();
  await enter();
  await open();
  await page.waitForFunction(() => window.waterfrontArtStages.includes(0));

  setCompanion({ ok: true, pet: { ...egg, phase: 'young', name: 'Moonpet' }, device: null });
  await openAppearance(page);
  await page.locator('#waterfront-companion-sync').click();
  await page.waitForFunction(() => window.waterfrontArtStages.at(-1) === 1);
});

test('Waterfront records a spoken command and mute keeps later local replies silent', { timeout: 30_000 }, async t => {
  const { page, requests, errors, blockedWrites, signIn, enter, open, setTranscript } =
    await waterfrontBrowser(t, { voice: true });
  await page.goto(origin + entrance);
  await signIn();
  await enter();
  await open();
  await waitForText(page, '#waterfront-companion', issuedPet.name);
  await choosePet(page);
  await page.locator('#waterfront-companion-follow').click();
  await followingIs(page, true);
  await page.locator('#waterfront-companion-stay').click();
  await followingIs(page, false);
  const beforeSpeech = await page.evaluate(() => window.waterfrontBrowserFixture.speech.length);
  await page.getByText('Voice and typed commands', { exact: true }).click();
  await recordCommand(page);
  await followingIs(page, true);
  await page.waitForFunction(count => window.waterfrontBrowserFixture.speech.length > count, beforeSpeech);
  const voice = requests.find(request => request.path === transcribeEndpoint).body;
  assert.equal(voice.telegram_auth.id, owner);
  assert.equal(voice.mime_type, 'audio/wav');
  const wav = Buffer.from(voice.audio_base64, 'base64');
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.readUInt32LE(24), 16_000);
  assert.ok(wav.length > 100);
  const spoken = await page.evaluate(() => window.waterfrontBrowserFixture.speech.length);
  await page.locator('#waterfront-companion-mute').click();
  setTranscript('Stay here');
  await recordCommand(page);
  await followingIs(page, false);
  const result = await page.evaluate(() => window.waterfrontBrowserFixture);
  assert.equal(result.microphoneStops, 2);
  assert.equal(result.speech.length, spoken);

  await page.locator('#waterfront-companion-talk').click();
  await page.waitForFunction(() => window.waterfrontBrowserFixture.microphoneStarts === 3);
  await signIn('');
  await page.getByRole('button', { name: 'Sign in with Telegram' }).waitFor();
  await page.waitForFunction(() => window.waterfrontBrowserFixture.microphoneStops === 3);
  assert.equal(requests.filter(request => request.path === transcribeEndpoint).length, 2);
  assert.deepEqual(blockedWrites, []);
  assert.deepEqual(errors, []);
});

test('Waterfront map keyboard controls and saved edits stay in their respective maps', { timeout: 45_000 }, async t => {
  const { page, errors, signIn, enter } = await waterfrontBrowser(t, { observeMap: true });
  await page.goto(origin + entrance);
  await signIn();
  await enter();
  const map = page.locator('#map');
  const info = page.locator('#map-info');
  const edit = page.locator('#edit');
  const entry = await page.evaluate(() => {
    const { spawn, rows, tiles } = window.waterfrontDistrict;
    const moves = [['ArrowLeft', -1, 0], ['ArrowRight', 1, 0], ['ArrowUp', 0, -1], ['ArrowDown', 0, 1]];
    const step = moves.map(([key, dx, dy]) => ({ key, x: spawn.x + dx, y: spawn.y + dy }))
      .find(({ x, y }) => tiles[rows[y]?.[x]]?.walkable);
    return { spawn, step };
  });
  assert.ok(entry.step, 'At least one direction is walkable from spawn');
  await info.focus();
  await page.keyboard.press(entry.step.key);
  assert.deepEqual(await page.evaluate(() => window.waterfrontDrawFixture.player), {
    x: entry.spawn.x, y: entry.spawn.y,
  });
  await map.focus();
  await page.keyboard.press(entry.step.key);
  assert.deepEqual(await page.evaluate(() => window.waterfrontDrawFixture.player), {
    x: entry.step.x, y: entry.step.y,
  });

  const leader = await townLeader(page);
  assert.ok(leader, 'The map offers a nearby character to inspect');
  await walkTo(page, leader.tile);
  await map.focus();
  await page.keyboard.press('Enter');
  const details = page.locator('.leader-map-details');
  await details.waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.id), 'leader-map-name');
  await page.keyboard.press('Escape');
  await details.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => document.activeElement.id), 'map');

  await info.click();
  await page.locator('#map-characters > summary').click();
  await page.locator('#map-character').selectOption(leader.id);
  await page.locator('#map-character-details').click();
  await details.waitFor();
  await details.getByRole('button', { name: 'Close character details' }).click();
  assert.equal(await page.evaluate(() => document.activeElement.id), 'map-character-details');
  await page.locator('#map-characters > summary').click();

  await page.locator('#editor > summary').click();
  await page.locator('#tile').selectOption('~');
  await edit.click();
  await page.locator('#map-sandbox-notice').waitFor();
  assert.equal(await page.evaluate(() => window.waterfrontCompanionMap.snapshot().explorer), null);
  assert.equal(await page.locator('#waterfront-companion-open').isVisible(), false);
  assert.equal(await page.locator('#waterfront-stories').isVisible(), false);

  const edited = await page.evaluate(() => {
    const { spawn, rows, tiles } = window.waterfrontDistrict;
    const { player } = window.waterfrontDrawFixture;
    return [['ArrowLeft', -1, 0], ['ArrowRight', 1, 0], ['ArrowUp', 0, -1], ['ArrowDown', 0, 1]]
      .map(([key, dx, dy]) => ({ key, x: player.x + dx, y: player.y + dy }))
      .find(({ x, y }) => (x !== spawn.x || y !== spawn.y) && tiles[rows[y]?.[x]]?.walkable);
  });
  assert.ok(edited);
  await page.keyboard.press(edited.key);
  await page.keyboard.press('Space');
  const readTile = ({ x, y }) => window.waterfrontDrawFixture.rows[y][x];
  assert.equal(await page.evaluate(readTile, edited), '~');
  assert.equal(await page.evaluate(({ x, y }) => JSON.parse(localStorage.getItem('block-topia.waterfront.v10'))[y][x], edited), '~');

  await page.locator('#map-sandbox-exit').click();
  assert.equal(await page.locator('#waterfront-companion-open').isVisible(), true);
  assert.notEqual(await page.evaluate(readTile, edited), '~');
  assert.deepEqual(await page.evaluate(() => window.waterfrontDrawFixture.player), leader.tile);
  await page.keyboard.press(edited.key);
  assert.deepEqual(await page.evaluate(() => window.waterfrontDrawFixture.player), { x: edited.x, y: edited.y });

  await page.reload();
  await signIn();
  await enter();
  assert.notEqual(await page.evaluate(readTile, edited), '~');
  await info.click();
  await page.locator('#editor > summary').click();
  await edit.click();
  assert.equal(await page.evaluate(readTile, edited), '~');
  assert.deepEqual(errors, []);
});

test('Waterfront practice requires visiting the map objective and reporting to the same nearby character', { timeout: 45_000 }, async t => {
  let releaseSave;
  const failedSave = new Promise(resolve => { releaseSave = resolve; });
  t.after(releaseSave);
  const { page, errors, blockedWrites, requests, signIn, enter, open, setCompanion } = await waterfrontBrowser(t, {
    observeMap: true, voice: true,
  });
  setCompanion({ ok: true, pet: issuedPet, device: { appearance: 'esp32' } });
  let writes = 0;
  await page.route(origin + companionEndpoint, async route => {
    if (route.request().postDataJSON()?.op !== 'record') return route.fallback();
    if (++writes === 1) {
      await failedSave;
      return route.fulfill({ status: 503, json: { ok: false } });
    }
    return route.fulfill({ json: { ok: true, saved: true,
      journal: { skills: { scout: 1, performer: 0, sparring: 0 }, relationships: {}, training: {} } } });
  });
  await page.goto(origin + entrance);
  await signIn();
  await enter();
  await open();
  await waitForText(page, '#waterfront-companion', issuedPet.name);
  await choosePet(page);
  await page.locator('#waterfront-companion-stay').click();
  await followingIs(page, false);
  const parked = await page.evaluate(() => {
    const { x, y } = window.waterfrontCompanionMap.snapshot().position;
    return { x, y };
  });
  await page.waitForFunction(() => window.waterfrontDrawFixture?.hits.some(hit => /^leader:[0-8]$/u.test(hit.id)));
  const leader = await townLeader(page);
  assert.ok(leader, 'Rendered map includes a reachable faction leader');
  await walkTo(page, leader.tile);
  assert.equal(await page.evaluate(({ x, y }) => {
    const current = window.waterfrontCompanionMap.snapshot().position;
    return current?.x === x && current?.y === y;
  }, parked), true);
  await page.locator('#waterfront-companion-follow').click();
  await followingIs(page, true);
  await page.waitForFunction(({ x, y }) => {
    const position = window.waterfrontCompanionMap.snapshot().position;
    return position && Math.abs(x - position.x) + Math.abs(y - position.y) <= 1;
  }, leader.tile);
  const target = page.locator('#waterfront-companion-target');
  await target.selectOption(leader.id);
  const leaderName = await target.locator('option:checked').textContent();
  await page.locator('[data-companion-action="talk"]').click();
  await waitForText(page, '#waterfront-companion-encounter-title', `Chat with ${leaderName}`);
  assert.equal(await page.locator('#waterfront-companion-talk').isVisible(), false);
  assert.equal(await page.evaluate(() => window.waterfrontBrowserFixture.microphoneStarts), 0);
  await page.locator('[data-companion-action="task"]').click();
  const actions = page.locator('#waterfront-companion-actions');
  const report = page.locator('[data-companion-choice="report"]');
  await waitForText(page, '#waterfront-companion-encounter-title', `Task with ${leaderName}`);
  assert.equal(await actions.isVisible(), false, 'Starting a task hides the available actions');
  assert.equal(await target.isDisabled(), true);
  assert.equal(await report.isDisabled(), true);
  const objective = await page.evaluate(() => window.waterfrontCompanionMap.snapshot().encounter.objective);
  assert.equal(objective.visited, false);
  await openAppearance(page);
  await page.locator('#waterfront-companion-source').selectOption('esp32');
  await waitForText(page, '#waterfront-companion-name', 'My ESP32 companion');
  assert.deepEqual(await page.evaluate(() => window.waterfrontCompanionMap.snapshot().encounter.objective), objective);
  await choosePet(page);

  await page.getByRole('button', { name: 'Show task marker' }).click();
  await page.locator('#waterfront-companion').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.activeElement.id === 'map');
  await page.evaluate(() => {
    const scroll = document.querySelector('.map-scroll');
    scroll.scrollLeft = scroll.scrollWidth;
  });
  const marker = page.locator('#waterfront-task-marker');
  await marker.waitFor();
  await marker.click();
  await marker.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => window.waterfrontCompanionMap.snapshot().encounter.objective.visited), false);
  await page.locator('#map-info').click();
  await page.locator('#editor > summary').click();
  await page.locator('#edit').click();
  await waitForText(page, '#status', 'Finish your current interaction before editing.');
  assert.equal(await page.locator('#map-sandbox-notice').isVisible(), false);
  await page.locator('#map-info').click();
  await open();

  await walkTo(page, objective);
  await page.waitForFunction(() => window.waterfrontCompanionMap.snapshot().encounter?.objective?.visited);
  await page.waitForFunction(id => !window.waterfrontCompanionMap.snapshot().targets.some(npc => npc.id === id), leader.id);
  assert.equal(await target.inputValue(), leader.id);
  assert.match(await target.locator('option:checked').textContent(), /out of range/i);
  assert.equal(await report.isDisabled(), true, 'Checking the marker does not enable reporting from out of range');
  await waitForText(page, '#waterfront-companion-objective', leaderName);
  await page.evaluate(() => {
    const scroll = document.querySelector('.map-scroll');
    scroll.scrollLeft = scroll.scrollWidth;
  });
  await page.getByRole('button', { name: 'Find task giver' }).click();
  await page.locator('#waterfront-companion').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.activeElement.id === 'map');
  await page.waitForFunction(() => {
    const scroll = document.querySelector('.map-scroll');
    return scroll.scrollLeft < scroll.scrollWidth - scroll.clientWidth;
  });
  await walkTo(page, leader.tile);
  await open();
  await report.click();
  await page.locator('[data-waterfront-fx="task-complete"]').waitFor({ state: 'attached' });
  await page.waitForFunction(() => window.waterfrontCompanionMap.snapshot().encounter?.complete);
  assert.equal(await page.evaluate(() => window.waterfrontCompanionMap.snapshot().encounter.target.id), leader.id);
  await actions.waitFor({ state: 'visible' });
  await waitForText(page, '#waterfront-companion-journal-save', 'Saving');
  await page.locator('#waterfront-companion-close').click();
  await page.evaluate(() => {
    const now = Date.now;
    Date.now = () => refreshDeadline + 1;
    try { refreshWaterfront(); }
    finally { Date.now = now; }
  });
  await page.getByRole('button', { name: 'Info', exact: true }).click();
  await page.getByRole('button', { name: 'Reload Waterfront' }).click();
  await waitForText(page, '#waterfront-refresh-status', 'finish saving');
  await page.getByRole('button', { name: 'Leave Waterfront' }).click();
  await waitForText(page, '#waterfront-leave-status', 'finish saving');
  await page.getByRole('button', { name: 'Info', exact: true }).click();
  await open();
  releaseSave();
  await waitForText(page, '#waterfront-companion-journal-save', 'haven’t saved');
  await page.getByRole('button', { name: 'Retry journal save' }).click();
  await waitForText(page, '#waterfront-companion-journal-save', 'Activity saved');
  assert.equal(writes, 2);

  await target.selectOption(leader.id);
  await page.locator('[data-companion-action="spar"]').click();
  const moves = page.locator('[data-companion-choice]');
  for (let round = 1; round <= 3; round++) {
    await moves.first().click();
    await page.waitForFunction(value => window.waterfrontCompanionMap.snapshot().encounter?.round === value, round);
  }
  assert.equal(await page.evaluate(() => window.waterfrontCompanionMap.snapshot().encounter?.complete), true);
  assert.equal(await moves.count(), 0);
  const totals = await page.evaluate(() => {
    const { wins, losses } = window.waterfrontCompanionMap.snapshot().encounter;
    return { wins, losses };
  });
  const verdict = totals.wins === totals.losses ? 'draw' : totals.wins > totals.losses ? 'win' : 'loss';
  await page.locator(`[data-waterfront-fx="match-${verdict}"]`).waitFor({ state: 'attached' });
  assert.ok((await page.evaluate(() => window.waterfrontBrowserFixture.speech)).some(reply => reply.includes('Finished with')));
  const otherLeader = await townLeader(page, leader.id);
  assert.ok(otherLeader, 'The rendered map offers another reachable character');
  await walkTo(page, otherLeader.tile);
  assert.equal(await target.inputValue(), leader.id, 'A nearby character cannot silently replace a selection');
  await target.selectOption(otherLeader.id);
  assert.equal(await page.locator('#waterfront-companion-encounter-title').isVisible(), false);
  assert.equal(await page.locator('#waterfront-companion-reaction').isVisible(), false);
  assert.equal(requests.some(request => request.path === transcribeEndpoint), false);
  assert.deepEqual(blockedWrites, []);
  assert.deepEqual(errors, []);
});

test('Waterfront offers the paired ESP32 face and keeps an imported portrait scoped to the signed-in browser account', { timeout: 30_000 }, async t => {
  const { page, requests, blockedWrites, errors, signIn, enter, open, setCompanion } = await waterfrontBrowser(t);
  setCompanion({ ok: true, pet_eligible: true, pet_status: 'none', pet: null, device: { appearance: 'esp32', pet_art: false } });
  await page.goto(origin + entrance);
  await signIn();
  await enter();
  await open();
  await waitForText(page, '#waterfront-companion-source', 'My ESP32 companion');
  await openAppearance(page);
  const source = page.locator('#waterfront-companion-source');
  await source.selectOption('esp32');
  await page.waitForFunction(() => Boolean(window.waterfrontCompanionMap?.snapshot()?.position));

  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD1sAAAAASUVORK5CYII=', 'base64');
  await page.locator('#waterfront-companion-import').setInputFiles({ name: 'portrait.png', mimeType: 'image/png', buffer: png });
  await page.waitForFunction(() => document.querySelector('#waterfront-companion-source')?.value === 'pfp');
  await waitForText(page, '#waterfront-companion-source', 'My PFP');

  await signIn('');
  await page.getByRole('button', { name: 'Sign in with Telegram' }).waitFor();
  setCompanion({ ok: true, pet_eligible: true, pet_status: 'none', pet: null, device: null });
  await signIn('456');
  await enter();
  await open();
  await waitForText(page, '#waterfront-companion-source', 'No companion');
  assert.equal(await source.locator('option[value="pfp"]').count(), 0);
  assert.equal(await source.locator('option[value="esp32"]').count(), 0);
  assert.equal(requests.some(request => request.path === companionEndpoint && request.body.telegram_auth.id === '456'), true);
  assert.deepEqual(blockedWrites, []);
  assert.deepEqual(errors, []);
});

test('custom sprite, saved journal, published Wiki portrait and opt-in neighbor controls work in the game', { timeout: 30_000 }, async t => {
  const { page, requests, signIn, enter, open, setOperation, errors } = await waterfrontBrowser(t);
  const wiki = { slug: 'community-harbor-1', name: 'Harbor World', bio: 'Scout and map maker.', district: 'East Harbor',
    world: 'A story set near the docks.', url: '/wiki/community-harbor-1.html' };
  const journal = { skills: { scout: 2, performer: 1, sparring: 3 }, relationships: { 'leader:2': 3 }, training: { 'leader:2': 3 },
    recent: { activity: 'spar', npc: 'leader:2', day: '2026-12-11' } };
  const neighbor = { id: '0f24fd57-c05d-4fd0-be24-42aef3d892d2', faction: 'nomad-bears', x: 23, y: 16, facing: 0,
    appearance: 'esp32', nearby: true };
  setOperation('journal', { ok: true, journal });
  setOperation('wiki', { ok: true, wiki });
  setOperation('share', { ok: true, players: [neighbor], matches: [] });
  setOperation('invite', { ok: true, players: [neighbor], matches: [{
    id: 'completed-spar', faction: 'nomad-bears', game: 'spar', state: 'complete',
    rounds: [{ mine: 1, theirs: 0, result: 'win' }, { mine: 2, theirs: 0, result: 'loss' },
      { mine: 1, theirs: 0, result: 'win' }],
  }] });
  setOperation('unshare', { ok: true });

  await page.route(origin + wiki.url, route => route.fulfill({ contentType: 'text/html',
    body: '<main><img src="/images/community-wikis/community-harbor-1/scout-runtime.webp"></main>' }));
  await page.goto(origin + entrance);
  const png = Buffer.from(await page.evaluate(() => {
    const sheet = document.createElement('canvas');
    sheet.width = sheet.height = 64;
    const ctx = sheet.getContext('2d');
    ctx.fillStyle = '#2b5';
    ctx.fillRect(0, 0, 64, 64);
    return sheet.toDataURL('image/png').split(',')[1];
  }), 'base64');
  await page.route(origin + '/images/community-wikis/community-harbor-1/scout-runtime.webp',
    route => route.fulfill({ contentType: 'image/png', body: png }));

  await signIn();
  await enter();
  await open();
  await openAppearance(page);
  await page.getByText('Use an Avatar Builder portrait', { exact: true }).click();
  await page.locator('#waterfront-companion-sprite').setInputFiles({ name: 'walker.png', mimeType: 'image/png', buffer: png });
  await waitForText(page, '#waterfront-companion-status', 'Walking sprite ready');
  assert.equal(await page.locator('#waterfront-companion-source').inputValue(), 'sprite');
  assert.equal(await page.evaluate(() => localStorage.getItem('waterfront:companion:v1:123:choice')), 'sprite');

  await page.getByText('Companion profile and Wiki', { exact: true }).click();
  await waitForText(page, '#waterfront-companion-skills', 'Scout 2');
  await waitForText(page, '#waterfront-companion-wiki-bio', 'East Harbor');
  await page.getByRole('button', { name: 'Draft latest milestone' }).click();
  await page.getByRole('link', { name: 'Review in GitHub' }).waitFor();
  assert.equal(await page.getByLabel('Private Wiki draft').inputValue(), '### A Waterfront milestone');
  const draft = requests.find(request => request.path === draftEndpoint)?.body;
  assert.equal(draft.telegram_auth.id, '123');
  assert.equal(draft.page_kind, 'world');
  assert.match(draft.instruction, /2026-12-11.*spar.*leader:2/);
  await page.getByRole('button', { name: 'Use published Wiki art' }).click();
  await page.waitForFunction(() => document.getElementById('waterfront-companion-source').value === 'wiki');

  await page.getByText('Other players’ companions', { exact: true }).click();
  const share = page.getByRole('checkbox', { name: 'Show my companion to other players' });
  await share.check();
  await waitForText(page, '#waterfront-companion-shared-list', 'Nomad Bears');
  await page.getByRole('button', { name: 'Invite to spar', exact: true }).click();
  await waitForText(page, '#waterfront-companion-shared-status', 'Encounter updated');
  await page.locator('[data-waterfront-fx="match-win"]').waitFor({ state: 'attached' });
  await waitForText(page, '#waterfront-companion-matches', 'Guard vs Tap · win');
  assert.ok(requests.some(({ body }) => body.op === 'invite' && body.target === neighbor.id));
  const stopped = page.waitForRequest(request => request.url() === origin + companionEndpoint && request.postDataJSON()?.op === 'unshare');
  await share.uncheck();
  await stopped;
  assert.equal(await page.locator('#waterfront-companion-shared-list').textContent(), '');
  assert.deepEqual(errors, []);
});

test('art sync preserves an accepted match and returning to the tab refreshes sharing immediately', { timeout: 30_000 }, async t => {
  const { page, requests, signIn, enter, open, setCompanion, setOperation, errors } = await waterfrontBrowser(t);
  const serverTime = 1_800_000_000;
  const accepted = { id: 'active-match', faction: 'nomad-bears', game: 'spar', state: 'accepted',
    expires_at: serverTime + 180, opponent_online: false, submitted: false };
  const initialProfile = { ok: true, pet: null, pet_status: 'none',
    device: { appearance: 'esp32', pet_art: false }, shared_art: true };
  setCompanion(initialProfile);
  setOperation('share', { ok: true, players: [], matches: [accepted], server_time: serverTime });
  setOperation('decline', { ok: true, players: [],
    matches: [{ ...accepted, state: 'declined' }], server_time: serverTime });
  await page.addInitScript(() => {
    const interval = window.setInterval;
    window.setInterval = (callback, ms, ...args) => ms === 11_000 ? 0 : interval(callback, ms, ...args);
    window.MoonpetBotArtLoader = { loadMoonpetBotArt: async () => {
      await new Promise(resolve => { window.releaseFixtureMoonpetArt = resolve; });
      const image = document.createElement('canvas');
      image.width = image.height = 24;
      image.getContext('2d').fillRect(0, 0, 24, 24);
      return { roleMap: { idle: 'front_idle' }, assetsByRole: {
        front_idle: { image, frames: [{ x: 0, y: 0, w: 24, h: 24 }] },
      } };
    } };
  });
  await page.goto(origin + entrance);
  await signIn();
  await enter();
  await open();
  await openAppearance(page);
  await page.locator('#waterfront-companion-source').selectOption('esp32');
  await page.waitForFunction(() => window.waterfrontCompanionMap.snapshot().position);
  await page.getByText('Other players’ companions', { exact: true }).click();
  await page.getByRole('checkbox', { name: 'Show my companion to other players' }).check();
  await waitForText(page, '#waterfront-companion-shared-status', 'Your selected look is shared.');
  assert.equal(await page.getByRole('button', { name: 'Send my three moves' }).isEnabled(), true);

  setCompanion({ ...initialProfile, pet: issuedPet, pet_status: 'available', pet_eligible: true,
    device: { appearance: 'esp32', pet_art: true } });
  await page.getByRole('button', { name: 'Sync Now', exact: false }).click();
  await page.waitForFunction(() => typeof window.releaseFixtureMoonpetArt === 'function');
  await waitForText(page, '#waterfront-companion-shared-status', 'Still sharing the previous look');
  assert.deepEqual(requests.findLast(({ body }) => body.op === 'share').body.art, { variant: 'face' });
  assert.equal(requests.some(({ body }) => body.op === 'unshare'), false);
  assert.equal(await page.evaluate(() => window.waterfrontSharedMatchActive()), true);
  const shareNewArt = page.waitForRequest(request => request.url() === origin + companionEndpoint &&
    request.postDataJSON()?.op === 'share' && Boolean(request.postDataJSON().art?.pixels));
  await page.evaluate(() => window.releaseFixtureMoonpetArt());
  await shareNewArt;
  await waitForText(page, '#waterfront-companion-shared-status', 'Your selected look is shared.');

  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const reconnect = page.waitForRequest(request => request.url() === origin + companionEndpoint && request.postDataJSON()?.op === 'share');
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await reconnect;
  await page.getByRole('button', { name: 'Cancel encounter' }).click();
  await waitForText(page, '#waterfront-companion-matches', 'Invitation or encounter closed.');
  assert.deepEqual(errors, []);
});

test('shared match results expire with sharing off and expired invitations show feedback', { timeout: 30_000 }, async t => {
  const { page, requests, signIn, enter, open, setCompanion, setOperation, errors } = await waterfrontBrowser(t);
  setCompanion({ ok: true, pet: null, pet_status: 'none', device: { appearance: 'esp32', pet_art: false }, shared_art: true });
  const serverTime = 1_800_000_000;
  const result = { id: 'previous-match', faction: 'nomad-bears', game: 'play', state: 'complete',
    rounds: [{ mine: 1, theirs: 0, result: 'win' }, { mine: 1, theirs: 1, result: 'tie' },
      { mine: 2, theirs: 0, result: 'loss' }] };
  const invite = { id: 'short-invite', incoming: true, faction: 'nomad-bears', game: 'spar',
    state: 'pending', expires_at: serverTime + 2, opponent_online: true };
  const priorResult = { ok: true, matches: [result], server_time: serverTime };
  setOperation('results', priorResult);
  setOperation('unshare', { ...priorResult, matches: [{ ...result, expires_at: serverTime + 2 }] });
  setOperation('share', { ok: true, players: [], matches: [invite, result], server_time: serverTime });
  await page.goto(origin + entrance);
  await signIn();
  await enter();
  await open();
  await openAppearance(page);
  await page.locator('#waterfront-companion-source').selectOption('esp32');
  await page.waitForFunction(() => window.waterfrontCompanionMap.snapshot().position);
  await page.locator('#waterfront-companion-settings > summary').click();
  await page.getByText('Other players’ companions', { exact: true }).click();
  const share = page.getByRole('checkbox', { name: 'Show my companion to other players' });
  assert.equal(await share.isChecked(), false);
  await waitForText(page, '#waterfront-companion-matches', 'Hop vs Wave · win');
  assert.equal(requests.some(({ body }) => body.op === 'share'), false);

  await share.check();
  const accept = page.getByRole('button', { name: 'Accept', exact: true });
  await waitForText(page, '#waterfront-companion-matches', 'Time left');
  assert.equal(await accept.isEnabled(), true);
  assert.equal(await page.evaluate(() => window.waterfrontSharedMatchActive()), true);
  await waitForText(page, '#waterfront-companion-matches', 'Invitation expired.');
  assert.equal(await accept.isDisabled(), true);
  assert.equal(await page.evaluate(() => window.waterfrontSharedMatchActive()), false);

  await share.uncheck();
  await waitForText(page, '#waterfront-companion-matches', 'Hop vs Wave · win');
  assert.equal(await accept.count(), 0);
  await page.getByText('Hop vs Wave · win', { exact: false }).waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
});

test('two Waterfront players see selected companion artwork and individually opted-in explorers', { timeout: 45_000 }, async t => {
  const { env, sqlite } = fixture();
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    headless: true,
  });
  t.after(async () => { await browser.close(); sqlite.close(); });
  for (const migration of ['131_waterfront_seats.sql', '144_moonpet_devices.sql',
    '149_waterfront_companion_profiles.sql', '153_waterfront_companion_art.sql', '155_waterfront_shared_explorers.sql']) {
    sqlite.exec(readFileSync(new URL('../workers/moonboys-api/migrations/' + migration, import.meta.url), 'utf8'));
  }
  const other = '987654321';
  const factions = { [ID]: 'all-city-bulls', [other]: 'nomad-bears' };
  const time = 1_800_000_000;
  sqlite.prepare('INSERT INTO telegram_users (telegram_id) VALUES (?)').run(other);
  sqlite.prepare('INSERT INTO telegram_pet_profiles (telegram_id, pet_name) VALUES (?, ?)').run(other, 'Other Moonpet');
  sqlite.prepare(`INSERT INTO telegram_pet_season_slots
    (pet_id, telegram_id, season_key, slot_number, acquisition_type)
    VALUES ('other-pet', ?, 'existing-season', 1, 'free')`).run(other);
  sqlite.prepare(`INSERT INTO telegram_pet_instances
    (pet_id, telegram_id, season_key, slot_number, source_profile_updated_at)
    VALUES ('other-pet', ?, 'existing-season', 1, '2026-01-01')`).run(other);
  for (const [ownerId, petId, species, stage, suffix] of [
    [ID, 'original-pet', 'bubble_ram', 2, 'a'], [other, 'other-pet', 'vinyl_crab', 4, 'b'],
  ]) {
    sqlite.prepare(`INSERT INTO moonpet_devices
      (device_id, token_hash, telegram_id, created_at, pair_expires_at, paired_at) VALUES (?, ?, ?, 1, 20, 2)`)
      .run('board-' + suffix, 'fixture-token-' + suffix, ownerId);
    sqlite.prepare(`INSERT INTO telegram_pet_active_slots (telegram_id, pet_id, season_key)
      VALUES (?, ?, 'existing-season')`).run(ownerId, petId);
    sqlite.prepare(`INSERT INTO telegram_pet_lifecycle_by_pet
      (pet_id, telegram_id, identity_seed, phase, species_id) VALUES (?, ?, ?, 'adult', ?)`)
      .run(petId, ownerId, 'fixture-seed-' + suffix, species);
    sqlite.prepare(`INSERT INTO telegram_pet_evolutions_by_pet (pet_id, telegram_id, evolution_id, stage, unlock_event_key)
      VALUES (?, ?, 'fixture-evolution', ?, 'fixture-unlock')`).run(petId, ownerId, stage);
  }

  function exchange(pathname, body) {
    const proof = body.telegram_auth;
    const faction = proof?.hash === 'fixture-proof' && factions[proof.id];
    if (!faction) return Response.json({ error: 'connect_telegram' }, { status: 401 });
    if (pathname === seatEndpoint) {
      if (body.action === 'join' || body.action === 'renew') {
        sqlite.prepare(`INSERT OR REPLACE INTO waterfront_seats VALUES (?, ?, ?, ?)`)
          .run(faction, proof.id, body.lease_id, time + 75);
      }
      return Response.json({ ok: true, faction_id: faction, expires_in: 75, district: waterfrontDistrict });
    }
    const request = new Request(origin + companionEndpoint, { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return handleWaterfrontCompanion(request, env, {
      cors: {}, authenticate: () => ({ ok: true, telegramId: proof.id }), requireMembership: () => ({ ok: true }),
      limitIp: () => null, limitOwner: () => null, now: () => time * 1000,
    });
  }
  const [a, b] = await Promise.all([0, 1].map(() => waterfrontBrowser(t, { observeMap: true, exchange, sharedBrowser: browser })));
  await Promise.all([[a, ID], [b, other]].map(async ([player, id]) => {
    await player.page.addInitScript(() => {
      const drawImage = CanvasRenderingContext2D.prototype.drawImage;
      window.paintedCompanionImages = new WeakSet();
      CanvasRenderingContext2D.prototype.drawImage = function (image, ...args) {
        if (this.canvas.id === 'map-view') window.paintedCompanionImages.add(image);
        return drawImage.call(this, image, ...args);
      };
      const interval = window.setInterval;
      window.setInterval = (callback, ms, ...args) => {
        if (ms === 11000) window.pollCompanions = callback;
        return interval(callback, ms, ...args);
      };
      window.MoonpetBotArtLoader = { loadMoonpetBotArt: async ({ speciesId, evolutionStage }) => {
        const image = document.createElement('canvas');
        image.width = image.height = 24;
        const ctx = image.getContext('2d');
        ctx.fillStyle = ({ 'bubble_ram:2': '#ee710b', 'vinyl_crab:4': '#55cc37' })[`${speciesId}:${evolutionStage}`] ?? '#000000';
        ctx.fillRect(0, 0, 24, 24);
        return { roleMap: { idle: 'front_idle' }, assetsByRole: { front_idle: { image, frames: [{ x: 0, y: 0, w: 24, h: 24 }] } } };
      } };
    });
    await player.page.goto(origin + entrance);
    await player.signIn(id);
    await player.enter();
    await player.open();
  }));
  // The observer needs their own companion before they can opt into shared presence.
  const pfp = Buffer.from(await b.page.evaluate(() => {
    const image = document.createElement('canvas');
    image.width = image.height = 32;
    const ctx = image.getContext('2d');
    ctx.fillStyle = '#146bc9';
    ctx.fillRect(0, 0, 32, 32);
    return image.toDataURL().split(',')[1];
  }), 'base64');
  async function equipPortrait(page) {
    await openAppearance(page);
    await page.getByText('Use an Avatar Builder portrait', { exact: true }).click();
    await page.locator('#waterfront-companion-import').setInputFiles({ name: 'actual.png', mimeType: 'image/png', buffer: pfp });
    await page.waitForFunction(() => document.querySelector('#waterfront-companion-source').value === 'pfp');
  }
  const toggle = player => player.page.getByRole('checkbox', { name: 'Show my companion to other players' });
  const shareExplorer = player => player.page.getByRole('checkbox', { name: 'Also show my explorer' });
  const poll = async player => {
    const sent = player.page.waitForResponse(response => response.url() === origin + companionEndpoint &&
      response.request().postDataJSON()?.op === 'share');
    await player.page.evaluate(() => window.pollCompanions());
    await sent;
  };
  const watch = (player, faction, type, rgb) => player.page.waitForFunction(({ faction, type, rgb }) => {
    const draw = window.waterfrontDrawFixture;
    const look = faction ? draw?.shared.find(visitor => visitor.faction === faction)?.look : draw?.appearance;
    if (!look || look.type !== type) return false;
    if (!window.paintedCompanionImages.has(look.image)) return false;
    const pixels = look.image.getContext('2d').getImageData(8, 8, 1, 1).data;
    return rgb.every((channel, i) => pixels[i] === channel);
  }, { faction, type, rgb });

  await equipPortrait(b.page);
  await Promise.all([a, b].map(player => player.page.getByText('Other players’ companions', { exact: true }).click()));
  assert.equal(await toggle(a).isChecked(), false);
  await toggle(b).check();
  await waitForText(b.page, '#waterfront-companion-shared-status', 'Your selected look is shared');
  assert.equal(await b.page.evaluate(() => window.waterfrontDrawFixture.shared.length), 0);
  assert.equal(a.requests.some(request => request.body.op === 'share'), false);

  await toggle(a).check();
  await watch(a, 'nomad-bears', 'pfp', [20, 107, 201]);
  await poll(b);
  await watch(b, 'all-city-bulls', 'moonpet', [238, 113, 11]);
  assert.equal(await shareExplorer(a).isChecked(), false);
  assert.equal(await shareExplorer(b).isChecked(), false);
  assert.equal(await b.page.evaluate(() => window.waterfrontDrawFixture.shared.some(({ look }) => look.type === 'explorer')), false);
  const enablingExplorer = a.page.waitForResponse(response => response.url() === origin + companionEndpoint &&
    Boolean(response.request().postDataJSON()?.explorer));
  await shareExplorer(a).check();
  const explorerResponse = await enablingExplorer;
  assert.equal(explorerResponse.status(), 200);
  const { explorer } = explorerResponse.request().postDataJSON();
  await poll(b);
  await b.page.waitForFunction(({ x, y }) => window.waterfrontDrawFixture.shared.some(visitor =>
    visitor.look.type === 'explorer' && visitor.x === x && visitor.y === y), explorer);
  assert.equal(await a.page.evaluate(() => window.waterfrontDrawFixture.shared.some(({ look }) => look.type === 'explorer')), false);
  const disablingExplorer = a.page.waitForResponse(response => response.url() === origin + companionEndpoint &&
    response.request().postDataJSON()?.op === 'share' && !response.request().postDataJSON()?.explorer);
  await shareExplorer(a).uncheck();
  await disablingExplorer;
  await poll(b);
  await b.page.waitForFunction(() => window.waterfrontDrawFixture.shared.length === 1 &&
    window.waterfrontDrawFixture.shared[0].look.type === 'moonpet');
  const changedPortrait = a.page.waitForResponse(response => response.url() === origin + companionEndpoint &&
    response.request().postDataJSON()?.appearance === 'pfp');
  await equipPortrait(a.page);
  await changedPortrait;
  await poll(b);
  await watch(b, 'all-city-bulls', 'pfp', [20, 107, 201]);

  for (const player of [a, b]) {
    const changedBoard = player.page.waitForResponse(response => {
      if (response.url() !== origin + companionEndpoint) return false;
      const share = response.request().postDataJSON();
      return share?.appearance === 'esp32' && Boolean(share.art?.pixels);
    });
    await player.page.locator('#waterfront-companion-source').selectOption('esp32');
    assert.equal((await changedBoard).status(), 200);
  }
  await poll(b);
  await poll(a);
  await Promise.all([
    watch(a, null, 'esp32', [238, 113, 11]), watch(b, 'all-city-bulls', 'esp32', [238, 113, 11]),
    watch(b, null, 'esp32', [85, 204, 55]), watch(a, 'nomad-bears', 'esp32', [85, 204, 55]),
  ]);

  const stopped = a.page.waitForResponse(response => response.url() === origin + companionEndpoint &&
    response.request().postDataJSON()?.op === 'unshare');
  await toggle(a).uncheck();
  await stopped;
  await poll(b);
  await b.page.waitForFunction(() => window.waterfrontDrawFixture.shared.length === 0);
  assert.deepEqual([...a.errors, ...b.errors], []);
});
