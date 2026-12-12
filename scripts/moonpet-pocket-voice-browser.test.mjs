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
  let releaseDraft;
  const heldDraft = new Promise(resolve => { releaseDraft = resolve; });
  try {
    const transcriptRequests = [];
    let transcript = remainingCommand;
    const deskRequests = [];
    const draftRequests = [];
    const wikiQuestions = [];
    const worldItems = ['Profile', 'Timeline', 'World', 'Gallery', 'Sources']
      .map(title => ({
        title, detail: 'Published', url: '/wiki/fixture-' + title.toLowerCase() + '.html',
        edit_url: 'https://github.com/example/fixture/edit/community-wiki/' + title.toLowerCase() + '.md',
      }));
    await page.route('**/telegram-pets/app/companion', async route => {
      const payload = route.request().postDataJSON();
      deskRequests.push(payload);
      const { screen, page: offset } = payload;
      const rows = {
        today: [{ title: 'Check Daily Cache', detail: 'Ready', url: '/my-moonboy.html' }],
        games: [{ title: 'Arcade progress', detail: 'Verified', url: '/games/' },
          { title: 'Suspicious link remains text', url: 'javascript:alert(1)' }],
        wiki: [{ title: 'Published lore', detail: 'Community reference', url: '/search.html' }],
        world: worldItems,
      }[screen];
      await route.fulfill({ json: {
        ok: true, screen, items: rows.slice(offset * 3, offset * 3 + 3),
        more: (offset + 1) * 3 < rows.length, ...(screen === 'world' ? { connected: true } : {}),
      } });
    });
    await page.route('**/community-wikis/device-index.json', route => route.fulfill({ json: {
      version: 1, worlds: [
        { slug: 'fixture', creator: 'Fixture World', assistant_enabled: true },
        { slug: 'disabled', creator: 'Disabled World', assistant_enabled: false },
      ],
    } }));
    await page.route('**/wiki/community/ask', async route => {
      wikiQuestions.push(route.request().postDataJSON());
      await route.fulfill({ json: {
        answer: 'The artists paint underground.', sources: [{ title: 'Fixture Profile', url: '/wiki/fixture-profile.html' }],
      } });
    });
    await page.route('**/telegram-pets/app/wiki-draft', async route => {
      const payload = route.request().postDataJSON();
      draftRequests.push(payload);
      const held = payload.instruction === 'A held request';
      if (held) await heldDraft;
      await route.fulfill({ json: {
        ok: true, draft: held ? '# Stale draft' : '# Preview only <script>sample</script>',
        edit_url: 'https://github.com/example/fixture',
      } }).catch(error => { if (!held) throw error; });
    });
    await page.route('**/telegram-pets/app/companion/transcribe', async route => {
      transcriptRequests.push(route.request().postDataJSON());
      await route.fulfill({ json: { ok: true, text: transcript } });
    });
    await pocket.open({ pocket: true });
    const enter = page.locator('#moonpet-desk-enter');
    const exit = page.locator('#moonpet-desk-exit');
    const mute = page.locator('#moonpet-desk-mute');
    const talk = page.locator('#moonpet-pocket-talk');
    const talkFrame = talk.locator(':scope > .moonpet-frame-art');
    const approve = page.locator('#moonpet-pocket-confirm');
    const signal = page.locator('#moonpet-desk-signal');
    const desk = page.locator('html[data-moonpet-desk="true"]');
    await enter.press('Enter');
    await desk.waitFor({ state: 'attached' });
    assert.equal(await page.evaluate(() => document.fullscreenElement === document.documentElement), true);
    assert.equal(await talk.evaluate(node => document.activeElement === node), true);
    assert.equal(await talkFrame.count(), 1, 'the idle Talk button retains its frame');
    assert.match(await talkFrame.evaluate(node => getComputedStyle(node, '::after').backgroundImage), /crest-overlay-runtime\.webp/);
    const bounds = await talk.boundingBox();
    assert.ok(bounds && bounds.height >= 70 && bounds.y >= 0 && bounds.y + bounds.height <= 600,
      'the Pi landscape display fits a large Talk button on screen');
    assert.equal(await page.getByRole('button', { name: 'Sync Now', exact: true }).isVisible(), true);

    await submitCommand(page, command);
    await approve.waitFor({ state: 'visible' });
    await expectSpeech(page, 1);
    await recordCommand(page, async () => {
      await waitForActivity(page, 'listening');
      assert.equal(await talk.getAttribute('aria-pressed'), 'true');
      assert.equal(await talk.textContent(), 'Finish talking');
      assert.equal(await talkFrame.count(), 1, 'changing the recording label preserves the frame');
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

    const pocketUrl = `${harness.origin}/moonpet-game.html?mode=pocket&source=pi#companion`;
    const deskUrl = pocketUrl.replace('#', '&desk=1#');
    await page.goto(deskUrl);
    await talk.waitFor({ state: 'visible' });
    assert.equal(await desk.count(), 1, 'the Pi kiosk URL opens the desk layout directly');
    await exit.click();
    assert.equal(page.url(), pocketUrl);
    await page.reload();
    await enter.waitFor({ state: 'visible' });
    assert.equal(await desk.count(), 0, 'refresh after Exit stays in Pocket');
    await enter.click();
    assert.equal(page.url(), deskUrl);
    await page.reload();
    await desk.waitFor({ state: 'attached' });
    assert.equal(await page.evaluate(() => window.moonpetFullscreenFixture.requests), 0);
    assert.equal(await mute.getAttribute('aria-pressed'), 'true', 'mute persists through a kiosk reload');
    await recordCommand(page);
    await page.waitForFunction(() => document.getElementById('moonpet-pocket-voice-status').textContent.includes('left today'));
    assert.equal(await page.evaluate(() => window.moonpetVoiceFixture.spoken.length), 0);
    await mute.click();
    await submitCommand(page, remainingCommand);
    assert.match((await expectSpeech(page, 1))[0], /left today/i);
    assert.deepEqual(actionReceipts(pocket.f), []);

    const deskNav = page.getByRole('navigation', { name: 'Desk Mode screens' });
    assert.equal(await deskNav.getByRole('button', { name: 'Today', exact: true }).getAttribute('aria-current'), 'page');
    await page.getByRole('link', { name: 'Check Daily Cache', exact: true }).waitFor();
    await deskNav.getByRole('button', { name: 'Moonpet', exact: true }).click();
    await page.locator('#screen').waitFor({ state: 'visible' });
    await deskNav.getByRole('button', { name: 'Games', exact: true }).click();
    await page.getByRole('link', { name: 'Arcade progress', exact: true }).waitFor();
    assert.equal(await page.getByRole('link', { name: 'Suspicious link remains text' }).count(), 0);
    assert.equal(await page.getByText('Suspicious link remains text').isVisible(), true);
    const progressRefresh = page.waitForResponse(response => response.url().endsWith('/app/companion')
      && response.request().postDataJSON().screen === 'games');
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('moonboys:player-action-accepted')));
    await progressRefresh;

    await deskNav.getByRole('button', { name: 'Wiki', exact: true }).click();
    const worldSelect = page.getByLabel('Community world');
    await worldSelect.waitFor();
    assert.deepEqual(await worldSelect.locator('option').allTextContents(), ['Fixture World']);
    await page.getByLabel('Ask about this world').fill('Where do they paint?');
    await page.getByRole('button', { name: 'Ask Wiki', exact: true }).click();
    await page.getByText('The artists paint underground.').waitFor();
    await page.getByRole('link', { name: 'Fixture Profile' }).waitFor();
    assert.deepEqual(wikiQuestions, [{ world: 'fixture', question: 'Where do they paint?' }]);

    await deskNav.getByRole('button', { name: 'My World', exact: true }).click();
    await page.getByRole('link', { name: 'Profile', exact: true }).waitFor();
    assert.equal(await page.getByRole('link', { name: 'Edit Profile', exact: true }).getAttribute('href'),
      'https://github.com/example/fixture/edit/community-wiki/profile.md');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await page.getByRole('link', { name: 'Sources', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Previous', exact: true }).click();
    await page.getByRole('link', { name: 'Profile', exact: true }).waitFor();

    transcript = 'Draft my gallery page about a wall of painted robots.';
    await recordCommand(page);
    const preview = page.getByLabel('Private draft');
    await preview.waitFor();
    assert.equal(await preview.inputValue(), '# Preview only <script>sample</script>');
    assert.equal(await page.getByRole('link', { name: 'Open Wiki editor' }).getAttribute('href'), 'https://github.com/example/fixture');
    assert.equal(draftRequests.length, 1);
    assert.equal(draftRequests[0].page_kind, 'gallery');
    assert.equal(draftRequests[0].instruction, 'a wall of painted robots.');
    assert.deepEqual(Object.keys(draftRequests[0]).sort(), ['instruction', 'page_kind', 'telegram_auth']);
    assert.equal(String(draftRequests[0].telegram_auth.id), pocket.f.owner);
    assert.ok(deskRequests.every(payload => String(payload.telegram_auth.id) === pocket.f.owner));
    assert.ok(deskRequests.some(payload => payload.screen === 'world' && payload.page === 1));
    assert.deepEqual(actionRequests(pocket), [], 'drafting and Wiki questions do not mutate Moonpet');
    assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes('Preview only')), false);

    const startedDraft = page.waitForRequest(request => request.url().endsWith('/wiki-draft')
      && request.postDataJSON().instruction === 'A held request');
    await submitCommand(page, 'Draft my profile page about A held request');
    await startedDraft;
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('moonboys:identity-change', {
      detail: { telegram_id: null },
    })));
    await deskNav.waitFor({ state: 'hidden' });
    releaseDraft();
    assert.equal(await preview.inputValue(), '', 'sign-out clears private draft text before a pending response can render');

    const requestsBeforeLogout = pocket.requests.length;
    const deskBeforeLogout = deskRequests.length;
    await page.route('**/js/identity-gate.js', route => route.fulfill({
      contentType: 'text/javascript',
      body: 'window.MOONBOYS_IDENTITY={restoreLinkedTelegramAuth:async()=>({ok:false})};',
    }));
    await page.reload();
    await page.locator('[data-telegram-login]').waitFor({ state: 'visible' });
    assert.equal(await desk.count(), 0, 'the kiosk URL keeps the ordinary Telegram sign-in screen available');
    assert.equal(await talk.isVisible(), false);
    assert.equal(pocket.requests.length, requestsBeforeLogout, 'signed-out Desk Mode does not fetch the live save');
    assert.equal(deskRequests.length, deskBeforeLogout, 'signed-out Desk Mode makes no private requests');
    assert.equal(await preview.isVisible(), false);
    assert.deepEqual(pocket.errors, []);
  } finally {
    releaseDraft();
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
    await pocket.page.route('**/telegram-pets/app/companion/speak', async route => {
      spokenRequests.push(route.request().postDataJSON());
      await route.fulfill({ json: { ok: true, audio_base64: mp3Fixture } });
    });
    await pocket.page.goto(`${harness.origin}/moonpet-game.html?mode=pocket&desk=1`);
    const mute = pocket.page.locator('#moonpet-desk-mute');
    await pocket.page.getByRole('button', { name: 'Sync Now', exact: true }).waitFor();
    await pocket.page.waitForFunction(() => Boolean(window.MoonpetPocketCare.petId()));
    assert.equal(await pocket.page.locator('#moonpet-pocket-voice-status').textContent(),
      'Ask about your pet or request recommended daily care.', 'Desk startup keeps the prompt for the first loaded pet');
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
    assert.equal(pocket.requests.some(({ path }) => path.endsWith('/transcribe')), false,
      'syncing to a different pet ends capture without submitting the previous recording');
    assert.deepEqual(pocket.errors, []);
  } finally {
    await pocket.close();
  }
}

async function verifyDeskWithoutPetMembership(harness) {
  const pocket = await harness.setup({ website: true, viewport: { width: 390, height: 740 }, initScript: browserVoiceFixture });
  const { page } = pocket;
  try {
    const requests = [];
    await page.route('**/telegram/group-membership', route => route.fulfill({ json: { ok: true, member: false } }));
    await page.route('**/telegram-pets/app/companion', async route => {
      const payload = route.request().postDataJSON();
      requests.push(payload);
      await route.fulfill({ json: {
        ok: true, screen: payload.screen, more: false,
        items: [{ title: 'Arcade', url: '/games/' }], connected: false,
      } });
    });
    await page.goto(`${harness.origin}/moonpet-game.html?mode=pocket&desk=1`);
    await page.getByRole('link', { name: 'Arcade', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Talk', exact: true }).isVisible(), true);
    assert.equal(String(requests[0].telegram_auth.id), pocket.f.owner);
    await page.getByRole('button', { name: 'Moonpet', exact: true }).click();
    await page.locator('#screen summary').click();
    await page.getByText('YOUR TELEGRAM ACCOUNT IS VERIFIED, BUT GKNIFTYHEADS GROUP MEMBERSHIP IS REQUIRED TO PLAY.').waitFor();
    assert.equal(pocket.requests.some(request => request.path === '/telegram-pets/app/state'), false);

    await page.getByRole('button', { name: 'My World', exact: true }).click();
    await page.getByRole('link', { name: 'Community Wiki setup', exact: true }).waitFor();
    assert.equal(await page.getByLabel('Page to draft').isVisible(), false);

    // The same-page identity notification only invalidates, and cannot point the
    // existing session at another Telegram user.
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('moonboys:identity-change', {
      detail: { telegram_id: '987654321' },
    })));
    await page.getByRole('navigation', { name: 'Desk Mode screens' }).waitFor({ state: 'hidden' });
    assert.equal(await page.getByRole('link', { name: 'Arcade', exact: true }).count(), 0);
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
  await verifyDeskWithoutPetMembership(harness);
  assert.deepEqual(harness.blockedWorkerRequests, []);
  console.log('Moonpet Pocket and Pi Desk browser tests passed: WAV and microphone cleanup, fullscreen and kiosk controls, listening and speaking, mute, read-only remaining care, one confirmed care batch, Telegram sync, stale pet rejection, five Desk screens, Wiki answers, private drafts and separate pet membership.');
} finally {
  await harness.close();
}
