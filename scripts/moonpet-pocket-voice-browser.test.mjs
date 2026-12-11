import assert from 'node:assert/strict';
import { createMoonpetBrowserHarness } from './moonpet-browser-fixture.mjs';

const command = 'Do all recommended daily care tasks today';
const remainingCommand = 'What’s left today?';
const currentPet = 'fixture-space-2';
const otherPet = 'fixture-space-3';
const careActions = ['clean', 'daily_chest', 'feed', 'play'];
// Generated 120 ms of MP3 silence for Chromium's real playback path.
const mp3Fixture = '//MkxAAAAANIAAAAAExBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//MkxCMAAANIAAAAAFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//MkxEYAAANIAAAAAFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//MkxGkAAANIAAAAAFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//MkxIwAAANIAAAAAFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//MkxK8AAANIAAAAAFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//MkxNIAAANIAAAAAFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV';

function seedPets(fixture) {
  fixture.active(currentPet);
  fixture.sql.prepare('UPDATE telegram_pet_profiles SET hunger=85, happiness=25, cleanliness=25 WHERE telegram_id=?')
    .run(fixture.owner);
  fixture.sql.prepare('UPDATE telegram_pet_instances SET hunger=85, happiness=25, cleanliness=25 WHERE pet_id IN (?, ?)')
    .run(currentPet, otherPet);
}

function actionReceipts(fixture) {
  return fixture.sql.prepare(`
    SELECT event_type, pet_id, COUNT(*) AS count
    FROM telegram_pet_events
    WHERE telegram_id=? AND status='accepted' AND event_type IN ('feed','clean','play','daily_chest')
    GROUP BY event_type, pet_id ORDER BY event_type, pet_id
  `).all(fixture.owner).map(({ event_type, pet_id, count }) => [event_type, pet_id, count]);
}

function actionRequests(pocket) {
  return pocket.requests.filter(({ path, body }) => path.endsWith('/app/action') && careActions.includes(body.action));
}

function awaitState(page, accepts = () => true) {
  const pending = page.waitForResponse(async response => {
    if (!response.ok() || !response.url().endsWith('/telegram-pets/app/state')) return false;
    const { state } = await response.json();
    return state?.pet?.pet_id === currentPet && accepts(state.pet);
  }, { timeout: 15_000 });
  pending.catch(() => {});
  return pending;
}

async function expectSpeech(page, count) {
  await page.waitForFunction(expected => window.moonpetVoiceFixture.spoken.length >= expected, count, { timeout: 15_000 });
  return page.evaluate(() => window.moonpetVoiceFixture.spoken);
}

// Real Chromium recording, decoding and resampling with generated microphone audio.
function browserVoiceFixture({ nativeVoice = true, holdSpeech = false } = {}) {
  const voice = { name: 'Fixture voice', lang: 'en-GB', localService: true };
  const fixture = window.moonpetVoiceFixture = { micStarts: 0, micStops: 0, spoken: [], hostedStarts: 0, speechStops: 0 };
  let activeSpeech = null;
  Object.defineProperty(window, 'speechSynthesis', { value: {
    getVoices: () => nativeVoice ? [voice] : [],
    cancel() {
      if (activeSpeech) fixture.speechStops += 1;
      activeSpeech = null;
    },
    addEventListener() {},
    removeEventListener() {},
    speak(utterance) {
      fixture.spoken.push(utterance.text);
      activeSpeech = utterance;
      utterance.onstart?.();
      if (!holdSpeech) setTimeout(() => {
        if (activeSpeech !== utterance) return;
        activeSpeech = null;
        utterance.onend?.();
      }, 0);
    },
  } });
  Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class {
    constructor(text) { this.text = text; }
  } });
  if (!nativeVoice) {
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      fixture.hostedStarts += 1;
      return start.apply(this, args);
    };
  }
  Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: async ({ audio }) => {
    if (!audio) throw new Error('Fixture expected microphone audio.');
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
      fixture.micStops += 1;
      stop();
      void context.close();
    };
    fixture.micStarts += 1;
    return output.stream;
  } });
}

async function recordCommand(page, duringListening = () => {}) {
  const mic = page.locator('#moonpet-pocket-talk');
  const starts = await page.evaluate(() => window.moonpetVoiceFixture.micStarts);
  await mic.click();
  await page.waitForFunction(previous => window.moonpetVoiceFixture.micStarts > previous, starts);
  await duringListening();
  // Give the real MediaRecorder enough samples to finalize a playable audio chunk.
  await page.waitForTimeout(300);
  await mic.click();
}

function deskFullscreenFixture() {
  const fixture = window.moonpetFullscreenFixture = { requests: 0, exits: 0, reject: false };
  let fullscreen = null;
  Object.defineProperty(document, 'fullscreenEnabled', { value: true });
  Object.defineProperty(document, 'fullscreenElement', { get: () => fullscreen });
  Element.prototype.requestFullscreen = async function () {
    fixture.requests += 1;
    if (fixture.reject) throw Error('Fixture denies fullscreen');
    fullscreen = this;
    document.dispatchEvent(new Event('fullscreenchange'));
  };
  document.exitFullscreen = async () => {
    fixture.exits += 1;
    fullscreen = null;
    document.dispatchEvent(new Event('fullscreenchange'));
  };
}

function deskCanvasFixture() {
  const activity = () => document.getElementById('moonpet-pocket-voice')?.dataset.activity;
  const probe = window.moonpetCanvasFixture = { listened: false, spoke: false };
  const { rotate, scale } = CanvasRenderingContext2D.prototype;
  CanvasRenderingContext2D.prototype.rotate = function (angle) {
    if (this.canvas.id === 'moonpet-canvas' && activity() === 'listening' && angle !== 0) probe.listened = true;
    return rotate.call(this, angle);
  };
  CanvasRenderingContext2D.prototype.scale = function (x, y) {
    if (this.canvas.id === 'moonpet-canvas' && activity() === 'speaking' && x < 1 && y > 1) probe.spoke = true;
    return scale.call(this, x, y);
  };
}

async function submitCommand(page, text) {
  const input = page.locator('#moonpet-pocket-command');
  await input.fill(text);
  await input.press('Enter');
}

async function waitForActivity(page, activity) {
  await page.locator(`#moonpet-pocket-voice[data-activity="${activity}"]`).waitFor({ state: 'visible' });
}

async function verifyPiDesk(harness) {
  const pocket = await harness.setup({
    pets: 3, website: true, viewport: { width: 1024, height: 600 }, prepare: seedPets,
    initScript: `(${browserVoiceFixture.toString()})({holdSpeech:true});(${deskFullscreenFixture.toString()})();(${deskCanvasFixture.toString()})();`,
  });
  const { page } = pocket;
  try {
    const transcriptRequests = [];
    await page.route('**/telegram-pets/app/transcribe', async route => {
      transcriptRequests.push(route.request().postDataJSON());
      await route.fulfill({ json: { ok: true, text: remainingCommand } });
    });
    await pocket.open({ pocket: true });
    const enter = page.locator('#moonpet-desk-enter');
    const exit = page.locator('#moonpet-desk-exit');
    const mute = page.locator('#moonpet-desk-mute');
    const talk = page.locator('#moonpet-pocket-talk');
    const approve = page.locator('#moonpet-pocket-confirm');
    const signal = page.locator('#moonpet-desk-signal');
    const desk = page.locator('html[data-moonpet-desk="true"]');
    await enter.press('Enter');
    await desk.waitFor({ state: 'attached' });
    assert.equal(await page.evaluate(() => document.fullscreenElement === document.documentElement), true);
    assert.equal(await talk.evaluate(node => document.activeElement === node), true);
    const bounds = await talk.boundingBox();
    assert.ok(bounds && bounds.height >= 70 && bounds.y >= 0 && bounds.y + bounds.height <= 600,
      'the Pi landscape display fits a large Talk button on screen');
    assert.equal(await page.getByRole('button', { name: 'Sync Now', exact: true }).isVisible(), true);

    await submitCommand(page, command);
    await approve.waitFor({ state: 'visible' });
    await expectSpeech(page, 1);
    await recordCommand(page, async () => {
      await waitForActivity(page, 'listening');
      await page.waitForFunction(() => window.moonpetCanvasFixture.listened);
      assert.equal(await signal.evaluate(node => getComputedStyle(node).animationName), 'moonpet-desk-listen');
    });
    const [, remaining] = await expectSpeech(page, 2);
    await waitForActivity(page, 'speaking');
    await page.waitForFunction(() => window.moonpetCanvasFixture.spoke);
    assert.equal(await signal.evaluate(node => getComputedStyle(node).animationName), 'moonpet-desk-speak');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.ok(await signal.evaluate(node => {
      const style = getComputedStyle(node);
      return style.animationName === 'none' || parseFloat(style.animationDuration) < 0.001;
    }), 'reduced motion suppresses the repeating activity animation');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    assert.match(remaining, /left today/i);
    for (const task of ['Feed', 'Play', 'Clean', 'Daily Cache']) assert.ok(remaining.includes(task), task);
    assert.equal(await approve.isVisible(), false, 'a spoken status check never leaves a care approval');
    assert.equal(transcriptRequests.length, 1);
    assert.equal(String(transcriptRequests[0].telegram_auth.id), pocket.f.owner);
    assert.deepEqual(actionRequests(pocket), []);
    assert.deepEqual(actionReceipts(pocket.f), []);

    const stopsBeforeMute = await page.evaluate(() => window.moonpetVoiceFixture.speechStops);
    await mute.click();
    await waitForActivity(page, 'idle');
    assert.equal(await mute.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.evaluate(() => window.moonpetVoiceFixture.speechStops), stopsBeforeMute + 1);
    assert.equal(await talk.isEnabled(), true, 'mute leaves the microphone available');

    // The normal keyboard and button paths remain usable even when fullscreen is denied.
    await page.keyboard.press('Escape');
    await desk.waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => document.fullscreenElement), null);
    assert.equal(await enter.evaluate(node => document.activeElement === node), true);
    await page.evaluate(() => { window.moonpetFullscreenFixture.reject = true; });
    await enter.click();
    await desk.waitFor({ state: 'attached' });
    assert.equal(await page.evaluate(() => document.fullscreenElement), null);
    await exit.click();
    await desk.waitFor({ state: 'detached' });

    await page.goto(`${harness.origin}/moonpet-game.html?mode=pocket&desk=1`);
    await talk.waitFor({ state: 'visible' });
    assert.equal(await desk.count(), 1, 'the Pi kiosk URL opens the desk layout directly');
    assert.equal(await page.evaluate(() => window.moonpetFullscreenFixture.requests), 0);
    assert.equal(await mute.getAttribute('aria-pressed'), 'true', 'mute persists through a kiosk reload');
    await recordCommand(page);
    await page.waitForFunction(() => document.getElementById('moonpet-pocket-voice-status').textContent.includes('left today'));
    assert.equal(await page.evaluate(() => window.moonpetVoiceFixture.spoken.length), 0);
    await mute.click();
    await submitCommand(page, remainingCommand);
    assert.match((await expectSpeech(page, 1))[0], /left today/i);
    assert.deepEqual(actionReceipts(pocket.f), []);

    const requestsBeforeLogout = pocket.requests.length;
    await page.route('**/js/identity-gate.js', route => route.fulfill({
      contentType: 'text/javascript',
      body: 'window.MOONBOYS_IDENTITY={restoreLinkedTelegramAuth:async()=>({ok:false})};',
    }));
    await page.reload();
    await page.locator('[data-telegram-login]').waitFor({ state: 'visible' });
    assert.equal(await desk.count(), 0, 'the kiosk URL keeps the ordinary Telegram sign-in screen available');
    assert.equal(await talk.isVisible(), false);
    assert.equal(pocket.requests.length, requestsBeforeLogout, 'signed-out Desk Mode does not fetch the live save');
    assert.deepEqual(pocket.errors, []);
  } finally {
    await pocket.close();
  }
}

async function verifyAndroidAndTelegram(harness) {
  const seeded = [['feed', otherPet, 1]];
  const telegram = await harness.setup({ pets: 3, clock: true, prepare(fixture) {
    seedPets(fixture);
    // A care receipt on another pet cannot satisfy the selected pet's daily tasks.
    fixture.sql.prepare(`INSERT INTO telegram_pet_events
      (id, pet_id, telegram_id, event_type, event_key, season_key, day_key, created_at)
      VALUES ('prior-feed', ?, ?, 'feed', 'prior-feed', 'pet-s2026-004', '2026-10-21', '2026-10-21 11:00:00')`)
      .run(otherPet, fixture.owner);
  } });
  let pocket;
  try {
    pocket = await harness.setup({ website: true, sharedFixture: telegram.f, initScript: browserVoiceFixture });
    const microphoneRequests = [];
    await pocket.page.route('**/telegram-pets/app/transcribe', async route => {
      microphoneRequests.push(route.request().postDataJSON());
      await route.fulfill({ json: { ok: true, text: command } });
    });
    const initialRead = awaitState(telegram.page);
    await Promise.all([initialRead, telegram.open({ waitForArt: false }), pocket.open({ waitForArt: false, pocket: true })]);
    assert.equal(await telegram.page.locator('#moonpet-pocket-talk').isVisible(), false);
    const approve = pocket.page.locator('#moonpet-pocket-confirm');
    await recordCommand(pocket.page);
    await approve.waitFor({ state: 'visible' });
    const [plannedReply] = await expectSpeech(pocket.page, 1);
    assert.match(plannedReply, /feed/i);
    assert.match(plannedReply, /play/i);
    assert.match(plannedReply, /clean/i);
    assert.match(plannedReply, /cache/i);
    assert.deepEqual(actionRequests(pocket), [], 'voice and planning cannot submit care');
    assert.deepEqual(actionReceipts(telegram.f), seeded, 'all gameplay waits for confirmation');

    assert.equal(microphoneRequests.length, 1);
    const audioRequest = microphoneRequests[0];
    assert.equal(String(audioRequest.telegram_auth.id), telegram.f.owner);
    assert.equal(audioRequest.mime_type, 'audio/wav');
    const wave = Buffer.from(audioRequest.audio_base64, 'base64');
    assert.equal(wave.toString('ascii', 0, 4), 'RIFF');
    assert.equal(wave.toString('ascii', 8, 12), 'WAVE');
    assert.equal(wave.readUInt16LE(20), 1, 'voice clip is PCM');
    assert.equal(wave.readUInt16LE(22), 1, 'voice clip is mono');
    assert.equal(wave.readUInt32LE(24), 16000, 'voice clip is downsampled');
    assert.equal(wave.readUInt16LE(34), 16, 'voice clip uses 16-bit samples');
    assert.ok(wave.byteLength > 44, 'recorded voice clip contains sample data');
    assert.equal(await pocket.page.evaluate(() => window.moonpetVoiceFixture.micStops), 1);

    await approve.click();
    const [, resultReply] = await expectSpeech(pocket.page, 2);
    assert.match(resultReply, /feed|fed/i);
    assert.match(resultReply, /play/i);
    assert.match(resultReply, /clean/i);
    assert.match(resultReply, /cache/i);
    const expectedReceipts = [...careActions.map(action => [action, currentPet, 1]), ...seeded]
      .sort(([leftAction, leftPet], [rightAction, rightPet]) => leftAction.localeCompare(rightAction) || leftPet.localeCompare(rightPet));
    assert.deepEqual(actionReceipts(telegram.f), expectedReceipts,
      'one confirmation persists every eligible care task once on the selected pet');
    const writes = actionRequests(pocket);
    assert.equal(writes.length, careActions.length);
    assert.ok(writes.every(({ body }) => body.displayed_pet_id === currentPet));
    assert.equal(new Set(writes.map(({ body }) => body.request_id)).size, 1);
    assert.match(writes[0].body.request_id, /^pocket-2026-10-21-/);
    assert.ok(writes.every(({ body }) => body.pocket_care_day === '2026-10-21'));

    const telegramRefresh = awaitState(telegram.page, pet => pet.hunger < 85 && pet.happiness > 25 && pet.cleanliness > 25);
    await Promise.all([telegramRefresh, telegram.page.clock.fastForward(35_000)]);
    await telegram.page.waitForFunction(() => Number(document.querySelector('[role="meter"][aria-label="FULLNESS"]')
      ?.getAttribute('aria-valuenow')) > 15);
    const commandInput = pocket.page.locator('#moonpet-pocket-command');
    await commandInput.fill(command);
    await commandInput.press('Enter');
    const replies = await expectSpeech(pocket.page, 3);
    assert.match(replies[2], /already complete/i);
    assert.equal(await approve.isVisible(), false);
    assert.equal(actionRequests(pocket).length, careActions.length, 'completed actions cannot be confirmed a second time');
    assert.deepEqual(actionReceipts(telegram.f), expectedReceipts);
    assert.deepEqual(telegram.errors, []);
    assert.deepEqual(pocket.errors, []);
  } finally {
    try { await pocket?.close(); } finally { await telegram.close(); }
  }
}

async function verifyPiStalePlan(harness) {
  const pocket = await harness.setup({
    pets: 3, website: true, viewport: { width: 1024, height: 600 },
    prepare: seedPets, initScript: '(' + browserVoiceFixture.toString() + ')({nativeVoice:false})',
  });
  try {
    const spokenRequests = [];
    await pocket.page.route('**/telegram-pets/app/speak', async route => {
      spokenRequests.push(route.request().postDataJSON());
      await route.fulfill({ json: { ok: true, audio_base64: mp3Fixture } });
    });
    await pocket.page.goto(`${harness.origin}/moonpet-game.html?mode=pocket&desk=1`);
    const mute = pocket.page.locator('#moonpet-desk-mute');
    await mute.click();
    await submitCommand(pocket.page, remainingCommand);
    await pocket.page.waitForFunction(() => document.getElementById('moonpet-pocket-voice-status').textContent.includes('left today'));
    assert.deepEqual(spokenRequests, [], 'mute also prevents a hosted speech request');

    await mute.click();
    await submitCommand(pocket.page, command);
    const approve = pocket.page.locator('#moonpet-pocket-confirm');
    await approve.waitFor({ state: 'visible' });
    await pocket.page.waitForFunction(() => window.moonpetVoiceFixture.hostedStarts >= 1);
    assert.deepEqual(actionRequests(pocket), []);
    assert.deepEqual(actionReceipts(pocket.f), []);

    // Switch on the server after the plan was previewed, before the user approves it.
    pocket.f.active(otherPet);
    await approve.click();
    const selectionChanged = pocket.page.getByText('Your selected Moonpet changed. Ask about the current pet.', { exact: true });
    await selectionChanged.waitFor({ state: 'visible' });
    assert.equal(spokenRequests.length, 1, 'replacing the selected pet suppresses stale hosted speech');
    assert.equal(String(spokenRequests[0].telegram_auth.id), pocket.f.owner);
    assert.deepEqual(actionRequests(pocket), [], 'a different active pet invalidates the plan before gameplay');
    assert.deepEqual(actionReceipts(pocket.f), [], 'stale confirmation cannot spend or award anything on either pet');
    assert.equal(await pocket.page.evaluate(() => window.moonpetVoiceFixture.micStarts), 0, 'typed commands never start the microphone');

    await pocket.page.locator('#moonpet-pocket-talk').click();
    await waitForActivity(pocket.page, 'listening');
    await selectionChanged.waitFor({ state: 'hidden' });
    pocket.f.active(currentPet);
    await pocket.page.getByRole('button', { name: 'Sync Now', exact: true }).click();
    await selectionChanged.waitFor({ state: 'visible' });
    await waitForActivity(pocket.page, 'idle');
    assert.equal(await pocket.page.evaluate(() => window.moonpetVoiceFixture.micStops), 1);
    assert.equal(pocket.requests.some(({ path }) => path.endsWith('/app/transcribe')), false,
      'syncing to a different pet ends capture without submitting the previous recording');
    assert.deepEqual(pocket.errors, []);
  } finally {
    await pocket.close();
  }
}

const harness = await createMoonpetBrowserHarness();
try {
  await verifyAndroidAndTelegram(harness);
  await verifyPiDesk(harness);
  await verifyPiStalePlan(harness);
  assert.deepEqual(harness.blockedWorkerRequests, []);
  console.log('Moonpet Pocket and Pi Desk browser tests passed: WAV and microphone cleanup, fullscreen and kiosk controls, listening and speaking, mute, read-only remaining care, one confirmed care batch, Telegram sync, and stale pet rejection.');
} finally {
  await harness.close();
}
