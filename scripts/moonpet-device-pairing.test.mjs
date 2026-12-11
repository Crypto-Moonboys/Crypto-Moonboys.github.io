import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { API, SITE, fixture } from './lib/telegram-website-auth-fixtures.mjs';
import { authenticateMoonpetDevice, handleMoonpetDevicePairing } from '../workers/moonboys-api/routes/moonpet-device-pairing.js';

const migration = readFileSync(new URL('../workers/moonboys-api/migrations/144_moonpet_devices.sql', import.meta.url), 'utf8');
const accountMigration = readFileSync(new URL('../workers/moonboys-api/migrations/148_moonpet_device_account_access.sql', import.meta.url), 'utf8');
const prefix = '/telegram-pets/device';
const owner = '123';
const otherOwner = '456';
const codeFormat = /^[2-9A-HJ-NP-Z]{8}$/;
const sha256 = text => createHash('sha256').update(text).digest('hex');

function setup(t) {
  const { env, sqlite } = fixture();
  t.after(() => sqlite.close());
  sqlite.exec(migration);
  sqlite.exec(migration);
  sqlite.exec(accountMigration);
  const options = {
    authenticate: async body => body.fixture_owner ? { ok: true, telegramId: body.fixture_owner } : { status: 401 },
    requireMembership: async () => ({ ok: true }),
    limitIp: async () => null,
    limitOwner: async () => null,
  };
  const request = (path, data = {}, settings = {}) => new Request(API + prefix + '/' + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(settings.token ? { Authorization: `Bearer ${settings.token}` } : {}),
      ...settings.headers,
    },
    body: JSON.stringify(data),
  });
  const route = (path, data = {}, settings) => {
    const incoming = request(path, data, settings);
    const cors = incoming.headers.get('Origin') === SITE ? { 'Access-Control-Allow-Origin': SITE } : {};
    return handleMoonpetDevicePairing(incoming, env, prefix + '/' + path, cors, options);
  };
  return { route, request, env, sqlite, options };
}

test('one-time code binds exactly one owner and the issued device bearer is never stored', async t => {
  const { route, request, env, sqlite } = setup(t);
  const started = await route('pair/start');
  assert.equal(started.status, 200);
  assert.equal(started.headers.get('Cache-Control'), 'no-store');
  const { device_token: token, code, expires_in: ttl } = await started.json();
  assert.match(token, /^mps3_[a-f0-9]{64}$/);
  assert.match(code, codeFormat);
  assert.equal(ttl, 300);
  const row = sqlite.prepare('SELECT * FROM moonpet_devices').get();
  assert.equal(row.token_hash, sha256(token));
  assert.equal(row.pair_code_hash, sha256(code));
  assert.equal(row.pair_expires_at - row.created_at, ttl * 1000);
  assert.equal((await authenticateMoonpetDevice(request('pair/status', {}, { token }), env)).status, 401);
  assert.deepEqual(await (await route('pair/status', {}, { token })).json(), { ok: true, status: 'pending' });
  const groupCode = code.slice(0, 4).toLowerCase() + '-' + code.slice(4).toLowerCase();
  const approved = await Promise.all([
    route('pair/approve', { code: groupCode, fixture_owner: owner }),
    route('pair/approve', { code, fixture_owner: otherOwner }),
  ]);
  assert.deepEqual(approved.map(response => response.status).sort(), [200, 409]);
  const bound = approved[0].status === 200 ? owner : otherOwner;
  const foreign = bound === owner ? otherOwner : owner;
  assert.deepEqual(await authenticateMoonpetDevice(request('pair/status', {}, { token }), env), {
    ok: true, telegramId: bound, deviceId: row.device_id, accountAccess: false,
  });
  assert.deepEqual(await (await route('pair/status', {}, { token })).json(), {
    ok: true, status: 'paired', account_access: false,
  });
  assert.equal(sqlite.prepare('SELECT pair_code_hash FROM moonpet_devices').get().pair_code_hash, null);
  assert.equal((await route('devices', {}, { token })).status, 401);
  assert.equal((await route('revoke', { fixture_owner: foreign, device_id: row.device_id })).status, 404);
  assert.deepEqual((await (await route('devices', { fixture_owner: foreign })).json()).devices, []);
  const registered = (await (await route('devices', { fixture_owner: bound })).json()).devices;
  assert.deepEqual(Object.keys(registered[0]).sort(), ['account_access', 'device_id', 'paired_at']);
  assert.equal(registered[0].account_access, false);
  assert.equal(registered[0].device_id, row.device_id);

  sqlite.prepare("INSERT INTO moonpet_device_care_plans VALUES (?, 'plan', ?, 'pet', '2026-12-11', '[]', 1, NULL)")
    .run(row.device_id, bound);
  assert.equal((await route('revoke', { fixture_owner: bound, device_id: row.device_id })).status, 200);
  assert.equal((await route('pair/status', {}, { token })).status, 401);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM moonpet_device_care_plans').get().count, 0);
});

test('expiry and cleanup never recycle an active device through the pending flow', async t => {
  const { route, sqlite } = setup(t);
  const first = await (await route('pair/start')).json();
  await route('pair/approve', { code: first.code, fixture_owner: owner });
  const stale = await (await route('pair/start')).json();
  sqlite.exec('UPDATE moonpet_devices SET pair_expires_at = 0');
  assert.equal((await route('pair/status', {}, { token: stale.device_token })).status, 401);
  assert.equal((await route('pair/approve', { code: stale.code, fixture_owner: owner })).status, 409);
  assert.equal((await route('pair/start')).status, 200);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM moonpet_devices').get().count, 2);
  assert.deepEqual(await (await route('pair/status', {}, { token: first.device_token })).json(), {
    ok: true, status: 'paired', account_access: false,
  });
  assert.equal((await route('unlink', {}, { token: first.device_token })).status, 200);
  assert.equal((await route('unlink', {}, { token: first.device_token })).status, 401);
});

test('approval gates preserve available codes on rejected attempts and cap paired devices', async t => {
  const { route, options, sqlite, request, env } = setup(t);
  const first = await (await route('pair/start')).json();
  assert.equal((await route('pair/approve', { code: first.code })).status, 401);
  assert.equal((await route('pair/approve', { code: '0O1I', fixture_owner: owner })).status, 400);
  assert.equal((await route('pair/approve', { code: first.code, fixture_owner: owner, telegram_id: otherOwner })).status, 403);
  options.requireMembership = async () => ({ ok: false, status: 403, error: 'telegram_group_membership_required' });
  assert.equal((await route('pair/approve', { code: first.code, fixture_owner: owner })).status, 403);
  options.requireMembership = async () => ({ ok: true });
  assert.equal((await route('pair/approve', { code: first.code, fixture_owner: owner })).status, 200);
  for (let index = 0; index < 7; index++) {
    const { code } = await (await route('pair/start')).json();
    assert.equal((await route('pair/approve', { code, fixture_owner: owner })).status, 200);
  }
  const ninth = await (await route('pair/start')).json();
  assert.equal((await route('pair/approve', { code: ninth.code, fixture_owner: owner })).status, 409);
  assert.equal((await authenticateMoonpetDevice(request('pair/status', {}, { token: ninth.device_token }), env)).status, 401);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM moonpet_devices WHERE telegram_id = ?').get(owner).count, 8);
});

test('pairing rejects the wrong origin, format, oversized body and limited requests', async t => {
  const { route, options, sqlite } = setup(t);
  assert.equal((await route('pair/start', {}, { headers: { Origin: 'https://example.net' } })).status, 403);
  assert.equal((await route('pair/start', {}, { headers: { 'Content-Type': 'text/plain' } })).status, 415);
  assert.equal((await route('pair/start', [])).status, 400);
  assert.equal((await route('pair/start', { oversized: 'x'.repeat(16_385) })).status, 400);
  options.limitIp = (request, headers, path, limit) => {
    assert.equal(path, prefix + '/pair/start');
    assert.equal(limit, 8);
    return Response.json({ error: 'rate_limited' }, { status: 429, headers });
  };
  assert.equal((await route('pair/start')).status, 429);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM moonpet_devices').get().count, 0);
});

test('paired devices default to pet-only across an upgrade', async t => {
  const { env, sqlite } = fixture();
  t.after(() => sqlite.close());
  sqlite.exec(migration);
  const token = 'mps3_' + 'a'.repeat(64);
  const deviceId = '83786bfc-1c13-498d-b085-cc1199ddc411';
  sqlite.prepare(`INSERT INTO moonpet_devices
    (device_id, token_hash, telegram_id, created_at, pair_expires_at, paired_at) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(deviceId, sha256(token), owner, 1, 2, 1);
  sqlite.exec(accountMigration);
  const request = new Request(API + prefix + '/account', { headers: { Authorization: 'Bearer ' + token } });
  assert.deepEqual(await authenticateMoonpetDevice(request, env), {
    ok: true, telegramId: owner, deviceId, accountAccess: false,
  });
});

test('only the verified owner can opt a device into My Moonboy, even without a Moonpet membership', async t => {
  const { route, request, options, env } = setup(t);
  options.requireMembership = async () => ({ ok: false, status: 403, error: 'telegram_group_membership_required' });
  const { code, device_token: token } = await (await route('pair/start', { account_access: true })).json();
  assert.equal((await route('pair/approve', { code, account_access: true }, { token })).status, 401);
  assert.equal((await route('pair/approve', { code, fixture_owner: owner })).status, 403);
  assert.equal((await route('pair/approve', { code, fixture_owner: owner, account_access: 'true' })).status, 400);
  const approved = await route('pair/approve', { code, fixture_owner: owner, account_access: true });
  assert.deepEqual(await approved.json(), { ok: true, account_access: true });
  assert.deepEqual(await (await route('pair/status', {}, { token })).json(), {
    ok: true, status: 'paired', account_access: true,
  });
  const account = await (await route('devices', { fixture_owner: owner })).json();
  assert.equal(account.account_access_supported, true);
  assert.equal(account.devices[0].account_access, true);
  const device_id = account.devices[0].device_id;
  assert.equal((await route('account-access', { device_id, account_access: false }, { token })).status, 401);
  assert.equal((await route('account-access', { device_id, fixture_owner: otherOwner, account_access: false })).status, 404);
  assert.equal((await authenticateMoonpetDevice(request('account', {}, { token }), env)).accountAccess, true);
  assert.equal((await route('account-access', { device_id, fixture_owner: owner })).status, 400);
  assert.deepEqual(await (await route('account-access', { device_id, fixture_owner: owner, account_access: false })).json(), {
    ok: true, account_access: false,
  });
  assert.equal((await authenticateMoonpetDevice(request('account', {}, { token }), env)).accountAccess, false);
  assert.equal((await route('account-access', { device_id, fixture_owner: owner, account_access: true })).status, 200);
  assert.equal((await authenticateMoonpetDevice(request('account', {}, { token }), env)).accountAccess, true);
  assert.equal((await route('revoke', { device_id, fixture_owner: owner })).status, 200);
  assert.equal((await authenticateMoonpetDevice(request('account', {}, { token }), env)).status, 401);
});
