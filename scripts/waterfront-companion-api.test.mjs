import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { API, ID, SITE, fixture, loggedIn } from './lib/telegram-website-auth-fixtures.mjs';
import { handleWaterfrontCompanion } from '../workers/moonboys-api/routes/waterfront-companion.js';
import worker from '../workers/moonboys-api/worker.js';

const path = '/blocktopia/waterfront/companion';
const ownerLease = 'c394cb50-7bc3-4a6c-a0ff-1ca7776c5cb1';
const foreignLease = 'e394cb50-7bc3-4a6c-a0ff-1ca7776c5cb1';
const foreignOwner = '987654321';
const now = 1_800_000_000_000;

function setup(t) {
  const { env, sqlite } = fixture();
  t.after(() => sqlite.close());
  for (const file of ['131_waterfront_seats.sql', '144_moonpet_devices.sql']) {
    sqlite.exec(readFileSync(new URL('../workers/moonboys-api/migrations/' + file, import.meta.url), 'utf8'));
  }
  const putSeat = sqlite.prepare('INSERT INTO waterfront_seats VALUES (?, ?, ?, ?)');
  putSeat.run('all-city-bulls', ID, ownerLease, now / 1_000 + 20);
  putSeat.run('nomad-bears', foreignOwner, foreignLease, now / 1_000 + 20);
  const putDevice = sqlite.prepare(`INSERT INTO moonpet_devices
    (device_id, token_hash, telegram_id, created_at, pair_expires_at, paired_at) VALUES (?, ?, ?, 1, 20, 2)`);
  putDevice.run('paired-board', 'owner-private-token', ID);
  putDevice.run('foreign-board', 'foreign-private-token', foreignOwner);
  sqlite.prepare(`INSERT INTO telegram_pet_active_slots (telegram_id, pet_id, season_key)
    VALUES (?, 'original-pet', 'existing-season')`).run(ID);
  sqlite.prepare(`INSERT INTO telegram_pet_lifecycle_by_pet
    (pet_id, telegram_id, identity_seed, phase, species_id) VALUES ('original-pet', ?, 'private-seed', 'young', 'bubble_ram')`).run(ID);

  const options = {
    authenticate: body => body.telegram_auth ? { ok: true, telegramId: body.telegram_auth } : { status: 401 },
    requireMembership: () => ({ ok: true }),
    limitIp: () => null,
    limitOwner: () => null,
    now: () => now,
  };
  const call = (body = {}, settings = {}) => {
    const origin = settings.origin ?? SITE;
    const request = new Request(API + path, {
      method: settings.method || 'POST',
      headers: { Origin: origin, 'Content-Type': settings.contentType || 'application/json' },
      body: settings.method === 'GET' ? undefined : JSON.stringify({ lease_id: ownerLease, telegram_auth: ID, ...body }),
    });
    return handleWaterfrontCompanion(request, env, { ...options, cors: origin === SITE ? { 'Access-Control-Allow-Origin': SITE } : {} });
  };
  return { call, env, options, sqlite };
}

test('Waterfront companion requires signed identity, same-owner unexpired seat and site access', async t => {
  const { call, options, sqlite } = setup(t);
  assert.equal((await call({}, { origin: 'https://elsewhere.example' })).status, 403);
  assert.equal((await call({}, { method: 'GET' })).status, 405);
  assert.equal((await call({}, { contentType: 'text/plain' })).status, 415);
  assert.equal((await call({ telegram_auth: null })).status, 401);
  assert.equal((await call({ lease_id: 'invalid' })).status, 400);
  assert.equal((await call({ telegram_id: foreignOwner })).status, 400);
  assert.equal((await call({ lease_id: foreignLease })).status, 403);
  assert.equal((await call({ telegram_auth: foreignOwner })).status, 403);
  options.limitOwner = (_request, headers, route, owner, limit) => {
    assert.equal(route, path);
    assert.equal(owner, ID);
    assert.equal(limit, 16);
    return Response.json({ error: 'rate_limited' }, { status: 429, headers });
  };
  assert.equal((await call()).status, 429);
  options.limitOwner = () => null;
  sqlite.prepare('UPDATE waterfront_seats SET expires_at = ? WHERE telegram_id = ?').run(now / 1_000, ID);
  const expired = await call();
  assert.equal(expired.status, 403);
  assert.deepEqual(await expired.json(), { error: 'seat_lost' });
});

test('Waterfront companion reads the selected pet, follows Moonpet’s reveal stages and exposes only paired appearance', async t => {
  const { call, sqlite } = setup(t);
  const evolved = sqlite.prepare(`INSERT INTO telegram_pet_evolutions_by_pet
    (pet_id, telegram_id, evolution_id, stage, unlock_event_key) VALUES (?, ?, ?, ?, ?)`);
  evolved.run('original-pet', ID, 'first', 1, 'first-event');
  sqlite.prepare(`INSERT INTO telegram_pet_season_slots
    (pet_id, telegram_id, season_key, slot_number, acquisition_type)
    VALUES ('pet-two', ?, 'existing-season', 2, 'breeding')`).run(ID);
  sqlite.prepare(`INSERT INTO telegram_pet_instances
    (pet_id, telegram_id, season_key, slot_number, source_profile_updated_at)
    VALUES ('pet-two', ?, 'existing-season', 2, '2026-01-01')`).run(ID);
  sqlite.prepare(`INSERT INTO telegram_pet_lifecycle_by_pet
    (pet_id, telegram_id, identity_seed, phase, species_id)
    VALUES ('pet-two', ?, 'private-other-seed', 'adult', 'vinyl_crab')`).run(ID);
  evolved.run('pet-two', ID, 'other-fourth', 4, 'other-fourth-event');

  const initial = await call();
  assert.equal(initial.headers.get('Cache-Control'), 'private, no-store');
  assert.deepEqual(await initial.json(), {
    ok: true, pet_eligible: true, pet_status: 'available', shared_art: true, shared_explorer: true,
    pet: { name: 'Moonpet', species_id: null, art_identity_id: null, evolution: 1, phase: 'young' },
    device: { appearance: 'esp32', pet_art: true },
  });
  evolved.run('original-pet', ID, 'second', 2, 'second-event');
  const second = await (await call()).json();
  assert.deepEqual(second.pet, { name: 'Moonpet', species_id: null, art_identity_id: 'bubble_ram', evolution: 2, phase: 'young' });
  sqlite.prepare("UPDATE telegram_pet_active_slots SET pet_id = 'pet-two' WHERE telegram_id = ?").run(ID);
  sqlite.prepare('DELETE FROM moonpet_devices WHERE telegram_id = ?').run(ID);
  const totalChanges = sqlite.prepare('SELECT total_changes() AS count').get().count;
  const switched = await (await call()).json();
  assert.deepEqual(switched.pet, { name: 'BOTTY', species_id: 'vinyl_crab', art_identity_id: 'vinyl_crab', evolution: 4, phase: 'adult' });
  assert.equal(switched.device, null);
  assert.equal(sqlite.prepare('SELECT total_changes() AS count').get().count, totalChanges);
});

test('Waterfront preserves pet membership and keeps ESP32 appearance independent', async t => {
  const { call, env, options, sqlite } = setup(t);
  options.requireMembership = () => ({ ok: false, status: 403 });
  assert.deepEqual(await (await call()).json(), {
    ok: true, pet_eligible: false, pet_status: 'membership_required', pet: null, shared_art: true, shared_explorer: true,
    device: { appearance: 'esp32', pet_art: false },
  });
  options.requireMembership = () => ({ ok: false, status: 503 });
  assert.equal((await (await call()).json()).pet_status, 'unavailable');
  options.requireMembership = () => ({ ok: true });
  env.MOONPET_PAUSED = 'true';
  assert.deepEqual(await (await call()).json(), {
    ok: true, pet_eligible: false, pet_status: 'unavailable', pet: null, shared_art: true, shared_explorer: true,
    device: { appearance: 'esp32', pet_art: false },
  });
  delete env.MOONPET_PAUSED;
  sqlite.prepare("UPDATE telegram_pet_lifecycle_by_pet SET phase = 'egg' WHERE telegram_id = ?").run(ID);
  assert.deepEqual((await (await call()).json()).pet, {
    name: 'Moonpet Egg', species_id: null, art_identity_id: null, evolution: 0, phase: 'egg',
  });
  sqlite.prepare('DELETE FROM telegram_pet_active_slots WHERE telegram_id = ?').run(ID);
  assert.deepEqual(await (await call()).json(), {
    ok: true, pet_eligible: true, pet_status: 'none', pet: null, shared_art: true, shared_explorer: true,
    device: { appearance: 'esp32', pet_art: false },
  });
});

test('Worker dispatch accepts a verified website Telegram proof for the active seat', async t => {
  const { env, sqlite } = setup(t);
  env.CORS_ALLOWED_ORIGINS = SITE;
  sqlite.prepare('UPDATE waterfront_seats SET expires_at = ? WHERE telegram_id = ?').run(Math.floor(Date.now() / 1000) + 300, ID);
  const { data } = await loggedIn(env);
  const call = (lease_id, telegram_auth) => worker.fetch(new Request(API + path, {
    method: 'POST',
    headers: { Origin: SITE, 'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.91' },
    body: JSON.stringify({ lease_id, telegram_auth }),
  }), env);
  const response = await call(ownerLease, data.telegram_auth);
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), SITE);
  assert.deepEqual((await response.json()).device, { appearance: 'esp32', pet_art: true });
  assert.equal((await call(ownerLease, { id: ID })).status, 401);
  assert.equal((await call(foreignLease, data.telegram_auth)).status, 403);
});
