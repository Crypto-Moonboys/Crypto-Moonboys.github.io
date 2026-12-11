import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { clockFixture, fixture, worker } from './moonpet-audit-regression-fixture.mjs';
import { API, BOT_TOKEN, ID, SITE, start, callback, session } from './lib/telegram-website-auth-fixtures.mjs';

const root = '/telegram-pets/device';
const activePet = `current-${ID}`;
const otherPet = 'second-esp32-fixture-pet';
const otherAccount = '699000123';
const expectedActions = ['clean', 'daily_chest', 'feed', 'play'];
const migrations = ['003_anticheat.sql', '014_shared_arcade_progression_sync.sql', '144_moonpet_devices.sql',
  '147_community_wiki_access.sql', '148_moonpet_device_account_access.sql'].map(path =>
  readFileSync(new URL(`../workers/moonboys-api/migrations/${path}`, import.meta.url), 'utf8'));
let fixtureNumber = 0;

function signedTelegram(telegramId) {
  const fields = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    user: JSON.stringify({ id: Number(telegramId), first_name: 'Device fixture' }),
  });
  const check = [...fields].sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${key}=${value}`).join('\n');
  const key = createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
  fields.set('hash', createHmac('sha256', key).update(check).digest('hex'));
  return fields.toString();
}

async function signedBrowser(env, telegramId) {
  const login = await start(env);
  const response = await callback(env, login, { id: Number(telegramId), sub: `device-test-${telegramId}` });
  assert.equal(response.status, 303, await response.clone().text());
  const cookie = response.headers.getSetCookie().find(line => line.startsWith('__Host-moonboys_session=')).split(';')[0];
  const authenticated = await session(env, cookie);
  assert.equal(authenticated.status, 200);
  const { telegram_auth: auth } = await authenticated.json();
  assert.equal(String(auth.id), telegramId);
  return auth;
}

function setup(t) {
  const f = fixture(ID);
  t.after(() => f.sql.close());
  // The shared SQLite fixture omits D1's success flag on successful calls.
  const statement = Object.getPrototypeOf(f.db.prepare('SELECT 1'));
  const { all, exec } = statement;
  statement.all = async function () { return { success: true, ...await all.call(this) }; };
  statement.exec = function () { return { success: true, ...exec.call(this) }; };
  f.sql.exec('PRAGMA foreign_keys = ON');
  for (const migration of migrations) f.sql.exec(migration);
  f.pet(otherPet, undefined, 10000, 2);
  f.sql.prepare('UPDATE telegram_pet_profiles SET hunger=75, happiness=25, cleanliness=30').run();
  f.sql.prepare('UPDATE telegram_pet_instances SET hunger=75, happiness=25, cleanliness=30').run();
  const ip = `192.0.2.${++fixtureNumber}`;
  const env = {
    DB: f.db,
    TELEGRAM_BOT_TOKEN: BOT_TOKEN,
    TELEGRAM_WEBSITE_LOGIN_ENABLED: 'true',
    TELEGRAM_WEBSITE_AUTH_ORIGIN: API,
    TELEGRAM_WEBSITE_ORIGINS: SITE,
    TELEGRAM_OIDC_CLIENT_ID: 'test-client',
    TELEGRAM_OIDC_CLIENT_SECRET: 'test-client-secret',
    CORS_ALLOWED_ORIGINS: SITE,
    MOONPET_VOICE_USER_LIMIT: { limit: async () => ({ success: true }) },
    MOONPET_VOICE_SITE_LIMIT: { limit: async () => ({ success: true }) },
  };
  function request(path, payload = {}, { token, origin } = {}) {
    const headers = { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (origin) headers.Origin = origin;
    return worker.fetch(new Request(API + path, { method: 'POST', headers, body: JSON.stringify(payload) }), env);
  }
  return {
    ...f, env, request,
    device(path, token, payload = {}) { return request(root + path, payload, { token }); },
    browser(path, auth, payload = {}) { return request(root + path, { ...payload, telegram_auth: auth }, { origin: SITE }); },
    telegram(path, payload = {}) { return request('/telegram-pets/app' + path, { ...payload, init_data: signedTelegram(ID) }); },
    receipts() {
      return f.sql.prepare(`SELECT pet_id, event_type FROM telegram_pet_events WHERE status='accepted'
        AND event_type IN ('clean', 'daily_chest', 'feed', 'play') ORDER BY event_type, pet_id`).all();
    },
  };
}

async function body(response, expectedStatus = 200) {
  const json = await response.json();
  assert.equal(response.status, expectedStatus, JSON.stringify(json));
  return json;
}

async function issue(s) {
  const response = await s.device('/pair/start');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const pair = await body(response);
  assert.equal(pair.ok, true);
  assert.match(pair.code, /^[A-Z0-9]{8}$/);
  assert.match(pair.device_token, /^mps3_[\w-]+$/);
  assert.equal(pair.expires_in, 300);
  return pair;
}

async function pair(s, auth) {
  const pending = await issue(s);
  assert.equal((await body(await s.browser('/pair/approve', auth, { code: pending.code }))).ok, true);
  assert.equal((await body(await s.device('/pair/status', pending.device_token))).status, 'paired');
  return pending.device_token;
}

test('device pairing is a one-time grant from a signed Telegram account with owner-only revocation', async t => {
  const s = setup(t);
  const auth = await signedBrowser(s.env, ID);
  const outsider = await signedBrowser(s.env, otherAccount);
  const { code, device_token: token } = await issue(s);
  assert.equal((await body(await s.device('/pair/status', token))).status, 'pending');
  assert.equal((await s.device('/state', token)).status, 401);
  assert.equal((await s.browser('/pair/approve', null, { code })).status, 401);
  assert.equal((await s.request(root + '/pair/approve', { code, telegram_auth: auth }, { origin: 'https://other.example' })).status, 403);
  assert.equal((await body(await s.browser('/pair/approve', auth, { code: code.toLowerCase() }))).ok, true);
  assert.equal((await body(await s.device('/pair/status', token))).status, 'paired');
  assert.equal((await s.browser('/pair/approve', outsider, { code })).status, 409);

  const stored = s.sql.prepare('SELECT * FROM moonpet_devices WHERE telegram_id=?').get(ID);
  const storedText = JSON.stringify(stored);
  assert.ok(!storedText.includes(token) && !storedText.includes(code), 'credentials are not stored in plaintext');
  const listed = await body(await s.browser('/devices', auth));
  assert.equal(listed.devices.length, 1);
  const deviceId = listed.devices[0].device_id;
  assert.equal(deviceId, stored.device_id);
  assert.ok(!JSON.stringify(listed).includes(stored.token_hash), 'the device list omits credential hashes');
  assert.deepEqual((await body(await s.browser('/devices', outsider))).devices, []);
  assert.equal((await s.browser('/revoke', outsider, { device_id: deviceId })).status, 404);
  assert.equal((await s.device('/devices', token)).status, 401);
  assert.equal((await s.request('/telegram-pets/app/state', { mode: 'core' }, { token })).status, 401);

  assert.equal((await body(await s.browser('/revoke', auth, { device_id: deviceId }))).ok, true);
  assert.equal((await s.device('/state', token)).status, 401);
  assert.deepEqual((await body(await s.browser('/devices', auth))).devices, []);
});

test('expired pairing codes and device unlink cannot be used to restore a device grant', async t => {
  const s = setup(t);
  const auth = await signedBrowser(s.env, ID);
  const pending = await issue(s);
  s.sql.prepare('UPDATE moonpet_devices SET pair_expires_at=0').run();
  assert.equal((await s.browser('/pair/approve', auth, { code: pending.code })).status, 409);
  assert.equal((await s.device('/pair/status', pending.device_token)).status, 401);
  const token = await pair(s, auth);
  assert.equal((await body(await s.device('/unlink', token))).ok, true);
  assert.equal((await s.device('/state', token)).status, 401);
  assert.deepEqual((await body(await s.browser('/devices', auth))).devices, []);
});

test('one explicit device confirmation saves the live care batch exactly once and Telegram reads it', async t => {
  const s = setup(t);
  const auth = await signedBrowser(s.env, ID);
  const token = await pair(s, auth);
  const opening = (await body(await s.telegram('/state', { mode: 'core', pocket_care: true }))).state;
  const { pet } = await body(await s.device('/state', token));
  assert.equal(pet.id, opening.pet.pet_id);
  assert.equal(pet.id, activePet);
  const remaining = await body(await s.device('/remaining', token));
  assert.equal(remaining.plan_id, undefined);
  assert.deepEqual(remaining.tasks.map(task => task.action).sort(), expectedActions);
  const plan = await body(await s.device('/plan', token));
  assert.deepEqual(plan.tasks.map(task => task.action).sort(), expectedActions);
  assert.equal(typeof plan.plan_id, 'string');
  assert.deepEqual(s.receipts(), [], 'reading status and previewing care do not save any actions');

  const secondToken = await pair(s, auth);
  assert.equal((await s.device('/confirm', secondToken, { plan_id: plan.plan_id })).status, 409);
  const confirmations = await Promise.all([
    s.device('/confirm', token, { plan_id: plan.plan_id }),
    s.device('/confirm', token, { plan_id: plan.plan_id }),
  ]);
  assert.deepEqual(confirmations.map(response => response.status).sort(), [200, 409]);
  const winner = await body(confirmations.find(response => response.ok));
  assert.deepEqual(winner.saved.sort(), ['Clean', 'Daily Cache', 'Feed', 'Play']);
  assert.deepEqual(s.receipts().map(row => [row.pet_id, row.event_type]), expectedActions.map(action => [activePet, action]));
  assert.equal((await s.device('/confirm', token, { plan_id: plan.plan_id })).status, 409);

  const after = (await body(await s.telegram('/state', { mode: 'core', pocket_care: true }))).state;
  assert.equal(after.pet.pet_id, activePet);
  assert.ok(after.pet.hunger < opening.pet.hunger);
  assert.ok(after.pet.happiness > opening.pet.happiness);
  assert.ok(after.pet.cleanliness > opening.pet.cleanliness);
  assert.deepEqual([...after.pocket_care.completed].sort(), ['clean', 'feed', 'play']);
  assert.equal(after.guidance.daily_cache.claimed, true);
  assert.deepEqual((await body(await s.device('/remaining', token))).tasks, []);
});

test('the paired screen follows Telegram pet selection and an old plan never acts on the replacement', async t => {
  const s = setup(t);
  const auth = await signedBrowser(s.env, ID);
  const token = await pair(s, auth);
  const plan = await body(await s.device('/plan', token));
  assert.ok(plan.plan_id);
  const changed = await body(await s.telegram('/action', {
    action: 'switch_pet_slot', pet_id: otherPet, slot_number: 2, displayed_pet_id: activePet,
    request_id: 'fixture-device-switch', response_mode: 'result_only',
  }));
  assert.equal(changed.result.accepted, true);
  assert.equal((await body(await s.device('/state', token))).pet.id, otherPet);
  assert.equal((await s.device('/confirm', token, { plan_id: plan.plan_id })).status, 409);
  assert.deepEqual(s.receipts(), []);
});

test('a device plan cannot cross the UTC care reset', async t => {
  const s = setup(t);
  const clock = clockFixture(s, '2026-12-11T23:59:59.000Z');
  t.after(() => clock.restore());
  const token = await pair(s, await signedBrowser(s.env, ID));
  const { plan_id: beforeMidnight } = await body(await s.device('/plan', token));
  assert.ok(beforeMidnight);
  clock.advance(2000);
  assert.equal((await s.device('/confirm', token, { plan_id: beforeMidnight })).status, 409);
  assert.deepEqual(s.receipts(), []);
  const { plan_id: afterMidnight } = await body(await s.device('/plan', token));
  assert.ok(afterMidnight && afterMidnight !== beforeMidnight);
});

function audioWav() {
  const wav = Buffer.alloc(44 + 640);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16_000, 24);
  wav.writeUInt32LE(32_000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(640, 40);
  return { mime_type: 'audio/wav', audio_base64: wav.toString('base64') };
}

test('paired device speech uses bounded 16 kHz PCM and voice calls do not perform care', async t => {
  const s = setup(t);
  const token = await pair(s, await signedBrowser(s.env, ID));
  const calls = [];
  const audio = new Uint8Array([0x00, 0x00, 0x08, 0x80]);
  s.env.SWARMSY_SEARCH_AI = { async run(model, input) {
    calls.push({ model, input });
    return input.audio ? { text: '  What’s left today?  ' } : new ReadableStream({
      start(controller) { controller.enqueue(audio); controller.close(); },
    });
  } };
  assert.equal((await s.device('/transcribe', 'unpaired', audioWav())).status, 401);
  assert.equal((await s.device('/transcribe', token, { ...audioWav(), mime_type: 'audio/webm' })).status, 400);
  const transcript = await body(await s.device('/transcribe', token, audioWav()));
  assert.equal(transcript.text, 'What’s left today?');
  const spoken = await s.device('/speak', token, { text: 'You still have care left today.' });
  assert.equal(spoken.status, 200);
  assert.equal(spoken.headers.get('cache-control'), 'no-store');
  assert.equal(spoken.headers.get('content-type'), 'application/octet-stream');
  assert.equal(spoken.headers.get('x-moonpet-sample-rate'), '16000');
  assert.deepEqual(new Uint8Array(await spoken.arrayBuffer()), audio);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].model, '@cf/openai/whisper-large-v3-turbo');
  assert.equal(calls[1].model, '@cf/deepgram/aura-2-en');
  assert.equal(calls[1].input.encoding, 'linear16');
  assert.equal(calls[1].input.sample_rate, 16000);
  assert.deepEqual(s.receipts(), []);
});

test('petless signed accounts pair for the Arcade without Moonpet membership', async t => {
  const s = setup(t);
  const owner = await signedBrowser(s.env, otherAccount);
  const unrelated = await signedBrowser(s.env, ID);
  s.sql.prepare('INSERT OR IGNORE INTO telegram_users (telegram_id, first_name) VALUES (?,?)').run(otherAccount, 'Arcade player');
  const event = s.sql.prepare(`INSERT INTO arcade_progression_events (id,telegram_id,client_run_id,game,raw_score,status)
    VALUES (?,?,?,'invaders',?,?)`);
  event.run('companion-best', otherAccount, 'own', 42, 'accepted');
  event.run('companion-denied', otherAccount, 'own-denied', 999, 'rejected');
  event.run('companion-other', ID, 'someone-elses', 888, 'accepted');
  s.env.TELEGRAM_GROUP_CHAT_ID = '-1001000112133';
  t.mock.method(globalThis, 'fetch', async url => {
    assert.match(String(url), /^https:\/\/api\.telegram\.org\//);
    return Response.json({ ok: true, result: { status: 'left' } });
  });

  const { code, device_token: token } = await issue(s);
  assert.equal((await s.browser('/pair/approve', owner, { code })).status, 403);
  assert.equal((await body(await s.browser('/pair/approve', owner, { code, account_access: true }))).ok, true);
  assert.equal((await body(await s.device('/pair/status', token))).account_access, true);
  assert.equal((await s.device('/state', token)).status, 403);
  assert.equal((await s.request('/telegram-pets/app/companion', { screen: 'today' })).status, 401);
  const games = await s.device('/companion', token, { screen: 'games', telegram_id: ID });
  assert.equal(games.headers.get('Cache-Control'), 'no-store, private');
  const gameList = await body(games);
  assert.equal(gameList.items[0].detail, 'Best synced score: 42');
  assert.equal(gameList.more, true);
  const desk = await body(await s.request('/telegram-pets/app/companion', { screen: 'games', telegram_auth: owner }));
  assert.deepEqual(desk.items, gameList.items);
  const today = await body(await s.device('/companion', token, { screen: 'today' }));
  assert.ok(today.items.length <= 3);
  assert.equal(today.account_access, true);
  const world = await body(await s.device('/companion', token, { screen: 'world' }));
  assert.equal(world.connected, false);
  assert.match(world.items[0].url, /my-moonboy\.html#mm-community-wiki$/);
  s.env.SWARMSY_SEARCH_AI = { run: async () => ({ text: 'What is left today?' }) };
  assert.equal((await body(await s.device('/companion/transcribe', token, audioWav()))).text, 'What is left today?');
  assert.equal((await s.device('/companion', token, { screen: 'moonpet' })).status, 400);

  const { device_id } = (await body(await s.browser('/devices', owner))).devices[0];
  assert.equal((await s.browser('/account-access', unrelated, { device_id, account_access: false })).status, 404);
  assert.equal((await s.browser('/account-access', owner, { device_id, account_access: false })).status, 200);
  const locked = await body(await s.device('/companion', token, { screen: 'world' }));
  assert.equal(locked.account_access, false);
  assert.deepEqual(locked.items, []);
  assert.equal((await body(await s.device('/companion', token, { screen: 'games' }))).items[0].detail, 'Open in browser');
  assert.equal((await s.device('/companion/transcribe', token, audioWav())).status, 403);

  s.env.MOONPET_PAUSED = 'true';
  assert.equal((await s.request('/telegram-pets/app/companion', { screen: 'games', telegram_auth: owner })).status, 200);
  assert.equal((await s.device('/state', token)).status, 503);
  assert.equal((await s.browser('/revoke', owner, { device_id })).status, 200);
  assert.equal((await s.device('/companion', token, { screen: 'games' })).status, 401);
});

test('Wiki sync uses the published release, and voice drafts use only the verified creator’s editor', async t => {
  const s = setup(t);
  const owner = await signedBrowser(s.env, ID);
  const outsider = await signedBrowser(s.env, otherAccount);
  const token = await pair(s, owner);
  const slug = 'community-fixture-123';
  const kinds = ['profile', 'timeline', 'world', 'gallery', 'sources'];
  const published = {
    version: 1,
    worlds: [{
      slug, creator: 'Fixture', revision: 'a'.repeat(40), assistant_enabled: true, assistant: 'sparky',
      pages: kinds.map(kind => ({
        kind, title: 'Fixture ' + kind, excerpt: 'A publicly released page.',
        url: '/wiki/' + slug + (kind === 'profile' ? '' : '-' + kind) + '.html',
      })),
    }],
  };
  t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(String(url), 'https://cryptomoonboys.com/community-wikis/device-index.json');
    return Response.json(published);
  });
  s.sql.prepare(`INSERT INTO community_wiki_membership_claims
    (telegram_id,github_login,github_user_id,code_hash,issued_at,expires_at,claim_issue)
    VALUES (?,'Fixture','123','fixture',1,2,3)`).run(ID);
  const wiki = await body(await s.device('/companion', token, { screen: 'wiki' }));
  assert.equal(wiki.items[1].world, slug);
  const signed = (path, data, auth = owner) => s.request('/telegram-pets/app/' + path, { ...data, telegram_auth: auth });
  const first = await body(await signed('companion', { screen: 'world' }));
  const second = await body(await signed('companion', { screen: 'world', page: 1 }));
  assert.equal(first.connected, true);
  assert.equal(first.more, true);
  assert.equal(second.more, false);
  assert.deepEqual([...first.items, ...second.items].map(item => item.detail), Array(5).fill('Published'));
  const draft = { page_kind: 'world', instruction: 'Add a rooftop garden near the station.' };
  const result = await body(await signed('wiki-draft', draft));
  assert.match(result.draft, /rooftop garden/);
  assert.match(result.edit_url, /\/edit\/community-wiki\/community-wikis\/community-fixture-123\/world\.md$/);
  assert.equal((await signed('wiki-draft', { ...draft, page_kind: '../README' })).status, 400);
  assert.equal((await signed('wiki-draft', { ...draft, owner: ID, github_login: 'Fixture' }, outsider)).status, 403);
  assert.equal((await s.device('/wiki-draft', token, draft)).status, 404);
  assert.deepEqual(s.receipts(), []);
});
