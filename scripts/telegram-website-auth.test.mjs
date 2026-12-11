import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { generateKeyPair, SignJWT } from 'jose';
import { authDigest, handleTelegramWebsiteAuth, validateTelegramIdToken, verifyWebsiteCredential } from '../workers/moonboys-api/telegram-website-auth.js';
import { verifyTelegramIdentityFromBody } from '../workers/moonboys-api/blocktopia/auth.js';
import apiWorker from '../workers/moonboys-api/worker.js';
import leaderboardWorker from '../workers/leaderboard-worker.js';

import { API, SITE, ISSUER, ID, BOT_TOKEN, jwk, now, fixture, jwt, start, callback, session, loggedIn, provider } from './lib/telegram-website-auth-fixtures.mjs';

function preservationSnapshot(sqlite) {
  return JSON.stringify(['arcade_progression_state', 'arcade_xp_wallets', 'blocktopia_progression', 'telegram_faction_members', 'telegram_pet_profiles', 'telegram_pet_season_slots', 'telegram_pet_instances', 'telegram_pet_achievements', 'telegram_pet_reward_claims', 'telegram_pet_reward_assets']
    .map(table => sqlite.prepare(`SELECT * FROM ${table}`).all()));
}

test('migration 090 is additive and idempotent for existing accounts and retained ownership data', () => {
  const { sqlite } = fixture();
  const migration = readFileSync('workers/moonboys-api/migrations/090_telegram_website_sessions.sql', 'utf8');
  assert.ok(readFileSync('workers/moonboys-api/schema.sql', 'utf8').includes(migration),
    'the canonical schema must contain the unchanged Telegram session migration, even when later migrations are appended');
  const snapshot = preservationSnapshot(sqlite);
  const users = JSON.stringify(sqlite.prepare('SELECT * FROM telegram_users').all());
  for (const table of ['telegram_website_credentials', 'telegram_website_sessions', 'telegram_login_transactions', 'telegram_oidc_accounts']) sqlite.exec('DROP TABLE ' + table);
  sqlite.exec(migration);
  sqlite.exec(migration);
  assert.equal(preservationSnapshot(sqlite), snapshot);
  assert.equal(JSON.stringify(sqlite.prepare('SELECT * FROM telegram_users').all()), users);
});

for (const installation of ['fresh schema', 'migration 090']) test(`${installation} indexes idle/absolute session cleanup and credential cascades`, () => {
  const { sqlite } = fixture();
  if (installation === 'migration 090') {
    for (const table of ['telegram_website_credentials', 'telegram_website_sessions', 'telegram_login_transactions', 'telegram_oidc_accounts']) sqlite.exec('DROP TABLE ' + table);
    sqlite.exec(readFileSync('workers/moonboys-api/migrations/090_telegram_website_sessions.sql', 'utf8'));
  }
  const authSource = readFileSync('workers/moonboys-api/telegram-website-auth.js', 'utf8');
  const cleanup = authSource.match(/prepare\('(DELETE FROM telegram_website_sessions[^']+)'\)/)?.[1];
  assert.ok(cleanup, 'exercise the actual login-start cleanup statement');
  const insert = sqlite.prepare('INSERT INTO telegram_website_sessions (session_hash, telegram_id, csrf_hash, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)');
  for (const [key, seen, expiry] of [['active', 950, 2000], ['idle', 800, 2000], ['absolute', 950, 999], ['both', 800, 999]]) {
    insert.run(key, ID, 'csrf-' + key, 500, seen, expiry);
    sqlite.prepare('INSERT INTO telegram_website_credentials (token_hash, session_hash, expires_at) VALUES (?, ?, ?)').run('proof-' + key, key, 1500);
  }
  const plan = sqlite.prepare('EXPLAIN QUERY PLAN ' + cleanup).all(1000, 900).map(row => row.detail).join('\n');
  assert.doesNotMatch(plan, /SCAN telegram_website_(sessions|credentials)\b/);
  assert.match(plan, /USING (?:COVERING )?INDEX idx_telegram_session_expiry/);
  assert.match(plan, /USING (?:COVERING )?INDEX idx_telegram_session_last_seen/);
  assert.match(plan, /USING (?:COVERING )?INDEX idx_telegram_credential_session/);
  sqlite.prepare(cleanup).run(1000, 900);
  assert.deepEqual(sqlite.prepare('SELECT session_hash FROM telegram_website_sessions').all().map(row => row.session_hash), ['active']);
  assert.deepEqual(sqlite.prepare('SELECT token_hash FROM telegram_website_credentials').all().map(row => row.token_hash), ['proof-active']);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM telegram_users').get().n, 1);
});

test('verified website credential is accepted by the existing leaderboard without changing XP awards', async () => {
  const { env, sqlite } = fixture();
  const { data } = await loggedIn(env);
  const response = await leaderboardWorker.fetch(new Request(API + '/', { method: 'POST', body: JSON.stringify({ telegram_auth: data.telegram_auth, telegram_id: ID, player: 'Verified', game: 'snake', score: 25 }) }), env);
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal((await response.json()).accepted, true);
  assert.equal(sqlite.prepare('SELECT arcade_xp_total FROM arcade_progression_state').get().arcade_xp_total, 6300);
});

test('Tag Digger posts with manual redirects and rejects a redirected score request', async () => {
  const { env } = fixture();
  const { cookie, data } = await loggedIn(env);
  const submit = () => new Request(API + '/telegram/website/tag-digger-score', {
    method: 'POST', headers: { Cookie: cookie, Origin: API },
    body: new URLSearchParams({ csrf: data.csrf_token, score: '500' }),
  });
  const received = [];
  let redirectBodyRead = false;
  const redirect = await handleTelegramWebsiteAuth(submit(), env, async (url, options) => {
    received.push({ url, options });
    return { status: 302, json() { redirectBodyRead = true; } };
  });
  const success = await handleTelegramWebsiteAuth(submit(), env, async (url, options) => {
    received.push({ url, options });
    return Response.json({ accepted: true });
  });

  for (const { url, options } of received) {
    assert.equal(url, 'https://moonboys-leaderboard.sercullen.workers.dev');
    assert.equal(options.redirect, 'manual');
    const payload = JSON.parse(options.body);
    assert.equal(payload.game, 'tag-digger');
    assert.equal(payload.score, 500);
    assert.match(payload.telegram_auth.hash, /^s1_/);
  }
  assert.equal(received.length, 2);
  assert.equal(redirectBodyRead, false);
  assert.equal(redirect.status, 303);
  assert.equal(new URL(redirect.headers.get('location')).searchParams.get('telegram'), 'score_failed');
  assert.equal(success.status, 303);
  assert.equal(new URL(success.headers.get('location')).searchParams.get('telegram'), 'score_posted');
});

test('faction status accepts website POST proof and preserves existing faction progression', async () => {
  const { env, sqlite } = fixture();
  const { data } = await loggedIn(env);
  sqlite.prepare("UPDATE blocktopia_progression SET faction = 'graffpunks', faction_xp = 19 WHERE telegram_id = ?").run(ID);
  const snapshot = preservationSnapshot(sqlite);
  const response = await apiWorker.fetch(new Request(API + '/faction/status', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ telegram_auth: data.telegram_auth }),
  }), env);
  assert.equal(response.status, 200);
  const status = await response.json();
  assert.equal(status.faction, 'graffpunks');
  assert.equal(status.faction_xp, 19);
  assert.equal(preservationSnapshot(sqlite), snapshot);
});

test('wiki story proposals require a current website login and go only to the configured Telegram topic', async t => {
  const { env, sqlite } = fixture();
  const { data } = await loggedIn(env);
  const proposal = 'Correct the Agent SAM timeline. <b>This is quoted evidence, not a heading.</b>';
  const submit = (payload, overrides = {}) => apiWorker.fetch(new Request(API + '/wiki/story-proposals', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ page_id: 'agent-sam', proposal, ...payload }),
  }), { ...env, TELEGRAM_GROUP_CHAT_ID: '-1001234567890', TELEGRAM_GROUP_THREAD_ID: '42', ...overrides });
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url.endsWith('/getStickerSet')) return Response.json({ ok: false }, { status: 400 });
    assert.ok(url.endsWith('/sendMessage'));
    sent.push(JSON.parse(init.body));
    return Response.json({ ok: true, result: { message_id: 987 } });
  });
  assert.equal((await submit({ email: 'reader@example.test' })).status, 401);
  assert.equal((await submit({ telegram_auth: { id: ID, hash: 'a'.repeat(64) } })).status, 401);
  assert.equal((await submit({ telegram_auth: { ...data.telegram_auth, id: '9999' } })).status, 403);
  assert.equal((await submit({ telegram_auth: data.telegram_auth, page_id: '../elsewhere' })).status, 400);
  assert.equal((await submit({ telegram_auth: data.telegram_auth }, { TELEGRAM_GROUP_CHAT_ID: '' })).status, 503);
  assert.equal(sent.length, 0);
  const xp = preservationSnapshot(sqlite);
  const response = await submit({
    telegram_auth: data.telegram_auth, chat_id: '-99', message_thread_id: 13, name: 'Forged name',
  });
  assert.equal(response.status, 201, await response.clone().text());
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].chat_id, '-1001234567890');
  assert.equal(sent[0].message_thread_id, 42);
  assert.equal(sent[0].disable_web_page_preview, true);
  assert.match(sent[0].text, /https:\/\/cryptomoonboys\.com\/wiki\/agent-sam\.html/);
  assert.match(sent[0].text, /<blockquote>Correct the Agent SAM timeline\. &lt;b&gt;/);
  assert.doesNotMatch(sent[0].text, /Forged name|s1_/);
  assert.equal(preservationSnapshot(sqlite), xp);
  assert.equal((await submit({ telegram_auth: data.telegram_auth })).status, 429);
  sqlite.exec('UPDATE telegram_website_sessions SET revoked_at = 1');
  assert.equal((await submit({ telegram_auth: data.telegram_auth })).status, 401);
  assert.equal(sent.length, 1);
});

test('Telegram profile only exposes the signed caller and rejects arbitrary owner selectors', async () => {
  const { env, sqlite } = fixture();
  const { data } = await loggedIn(env);
  sqlite.prepare("UPDATE blocktopia_progression SET faction='graffpunks', faction_xp=57 WHERE telegram_id=?").run(ID);
  const snapshot = preservationSnapshot(sqlite);
  const noReads = { ...env, DB: { prepare() {
    assert.fail('unauthenticated profile GET or owner selector must be rejected before database reads');
  } } };
  for (const path of ['/telegram/profile?telegram_id=' + ID,
    '/telegram/profile?telegram_id=someone-else', '/telegram/profile']) {
    const response = await apiWorker.fetch(new Request(API + path), noReads);
    assert.equal(response.status, 405);
  }
  const invalid = await apiWorker.fetch(new Request(API + '/telegram/profile', {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ telegram_auth:{} }),
  }), env);
  assert.equal(invalid.status, 401, await invalid.clone().text());
  for (const extra of ['telegram_id','owner_id','user_id']) {
    const response = await apiWorker.fetch(new Request(API + '/telegram/profile', {
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({ telegram_auth:data.telegram_auth, [extra]:'some-other-owner' }),
    }), noReads);
    assert.equal(response.status, 400);
  }
  const response = await apiWorker.fetch(new Request(API + '/telegram/profile', {
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({ telegram_auth:data.telegram_auth }),
  }), env);
  assert.equal(response.status, 200, await response.clone().text());
  assert.match(response.headers.get('Cache-Control') || '', /no-store/u);
  const body = await response.json();
  assert.equal(String(body.profile.telegram_id), String(ID));
  assert.equal(body.profile.faction?.name, 'graffpunks');
  assert.equal(body.profile.faction?.faction_xp, 57);
  assert.equal(preservationSnapshot(sqlite), snapshot, 'verified profile lookup is read-only');
});

test('website proof in URL queries is rejected before any authentication database read', async () => {
  const { env } = fixture();
  const { data } = await loggedIn(env);
  const raw = JSON.stringify(data.telegram_auth);
  const token = data.telegram_auth.hash;
  const representations = [token, ' \t' + token + '\n ', raw, JSON.stringify(token),
    JSON.stringify({ telegram_auth: data.telegram_auth }), JSON.stringify({ telegram_auth: token })];
  const proofs = representations.flatMap(proof => [proof, Buffer.from(proof).toString('base64url'), Buffer.from(proof).toString('base64')]);
  const noReads = { ...env, DB: { prepare() { assert.fail('URL credentials must be rejected before database access'); } } };
  for (const path of ['/faction/status', '/player/state', '/player/modifiers', '/player/daily-missions', '/faction/signal']) {
    for (const key of ['telegram_auth', 'auth_evidence']) {
      for (const proof of proofs) {
        for (const method of ['GET', 'POST']) {
          for (const query of [new URLSearchParams({ [key]: proof }), new URLSearchParams([[key, 'unrelated-value'], [key, proof]])]) {
            const response = await apiWorker.fetch(new Request(API + path + '?' + query, { method }), noReads);
            assert.equal(response.status, 400);
            assert.equal((await response.json()).error, 'website_auth_url_credentials_rejected');
          }
        }
      }
    }
  }
});

test('legacy faction GET authentication remains compatible with the new POST route', async () => {
  const { env } = fixture();
  const fields = { id: ID, first_name: 'Returning', auth_date: now() };
  const key = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(BOT_TOKEN)));
  const proof = { ...fields, hash: hex(await hmac(key, Object.keys(fields).sort().map(name => name + '=' + fields[name]).join('\n'))) };
  for (const method of ['GET', 'POST']) {
    const response = await apiWorker.fetch(new Request(API + '/faction/status' + (method === 'GET' ? '?' + new URLSearchParams({ telegram_auth: JSON.stringify(proof) }) : ''), {
      method, ...(method === 'POST' ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ telegram_auth: proof }) } : {}),
    }), env);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).ok, true);
  }
});

test('malformed return URLs are client errors and never create login transactions', async () => {
  const { env, sqlite } = fixture();
  for (const returnTo of ['not a URL', 'https://', 'https://[invalid', '/relative-path']) {
    const response = await handleTelegramWebsiteAuth(new Request(API + '/telegram/website/start?' + new URLSearchParams({ return_to: returnTo })), env);
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: 'invalid_return_url' });
    assert.equal(response.headers.get('Location'), null);
    assert.equal(response.headers.get('Set-Cookie'), null);
  }
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM telegram_login_transactions').get().n, 0);
});

async function hmac(keyBytes, value) {
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value)));
}
function hex(bytes) { return [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join(''); }

test('legacy website auth and bot-link confirmation retain the same account after OIDC login', async () => {
  const { env, sqlite } = fixture();
  await loggedIn(env);
  const snapshot = preservationSnapshot(sqlite);
  const fields = { id: ID, first_name: 'Returning', auth_date: now() };
  const key = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(BOT_TOKEN)));
  const hash = hex(await hmac(key, Object.keys(fields).sort().map(key => key + '=' + fields[key]).join('\n')));
  const login = await apiWorker.fetch(new Request(API + '/telegram/auth', { method: 'POST', body: JSON.stringify({ ...fields, hash }) }), env);
  assert.equal(login.status, 200);
  const legacy = await login.json();
  const confirmed = await apiWorker.fetch(new Request(API + '/telegram/link/confirm', { method: 'POST', body: JSON.stringify({ telegram_auth: legacy.telegram_auth }) }), env);
  assert.equal(confirmed.status, 200);
  assert.equal((await confirmed.json()).telegram_id, ID);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM telegram_users').get().n, 1);
  assert.equal(preservationSnapshot(sqlite), snapshot);
});

test('Mini App initData cannot conflict with a verified website session', async () => {
  const { env } = fixture();
  const { data } = await loggedIn(env);
  const user = JSON.stringify({ id: 987654321, first_name: 'Other account' });
  const authDate = now();
  const secret = await hmac(new TextEncoder().encode('WebAppData'), BOT_TOKEN);
  const hash = hex(await hmac(secret, 'auth_date=' + authDate + '\nuser=' + user));
  const initData = new URLSearchParams({ user, auth_date: String(authDate), hash }).toString();
  const response = await apiWorker.fetch(new Request(API + '/telegram-pets/app/state', { method: 'POST', body: JSON.stringify({ init_data: initData, telegram_auth: data.telegram_auth }) }), env);
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, 'telegram_id_mismatch');
});

test('returning login preserves account row ID, XP, wallet link, pets, factions and achievements; repeats do not duplicate accounts', async () => {
  const { env, sqlite } = fixture();
  const original = sqlite.prepare('SELECT * FROM telegram_users').get();
  const snapshot = preservationSnapshot(sqlite);
  const login = await loggedIn(env);
  const user = sqlite.prepare('SELECT * FROM telegram_users').get();
  for (const key of ['id', 'telegram_id', 'xp', 'level', 'created_at', 'wallet_address']) assert.equal(user[key], original[key]);
  assert.equal(user.username, 'renamed');
  assert.equal(preservationSnapshot(sqlite), snapshot);
  assert.equal(login.data.telegram_id, ID);
  assert.equal(sqlite.prepare('SELECT telegram_id FROM telegram_oidc_accounts').get().telegram_id, ID);
  assert.equal(sqlite.prepare('SELECT subject FROM telegram_oidc_accounts').get().subject, 'different-oidc-subject');
  await loggedIn(env);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM telegram_users').get().n, 1);
  assert.equal(preservationSnapshot(sqlite), snapshot);
  assert.match(login.callback.headers.getSetCookie().join(' '), /Secure; HttpOnly; SameSite=Strict/);
  assert.equal(login.callback.headers.get('Location'), SITE + '/gkniftyheads-incubator.html');
  assert.equal(login.callback.headers.get('Cache-Control'), 'no-store');
});

test('a new verified ID creates only one account, without XP or ownership awards', async () => {
  const { env, sqlite } = fixture();
  for (let i = 0; i < 2; i++) {
    const response = await callback(env, await start(env), { id: 222222, sub: 'new-subject' });
    assert.equal(response.status, 303);
  }
  const user = sqlite.prepare("SELECT * FROM telegram_users WHERE telegram_id = '222222'").get();
  assert.equal(user.xp, 0);
  assert.equal(user.wallet_address, null);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM telegram_users').get().n, 2);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM telegram_pet_profiles WHERE telegram_id = '222222'").get().n, 0);
});

test('authorization state is browser-bound, consumed atomically and cannot be replayed', async () => {
  const { env } = fixture();
  const login = await start(env);
  const wrong = await callback(env, login, {}, { Cookie: '__Host-moonboys_login=' + 'A'.repeat(43) });
  assert.equal(wrong.status, 401);
  assert.equal((await callback(env, login)).status, 303);
  assert.equal((await callback(env, login)).status, 401);
});

test('expired transactions and provider failures cannot create a session or retry consumed state', async () => {
  const { env, sqlite } = fixture();
  let login = await start(env);
  sqlite.exec('UPDATE telegram_login_transactions SET expires_at = 1');
  assert.equal((await callback(env, login)).status, 401);
  login = await start(env);
  assert.equal((await callback(env, login, {}, {}, provider(login.authorization, {}, true))).status, 401);
  assert.equal((await callback(env, login)).status, 401);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM telegram_website_sessions').get().n, 0);
});

test('OIDC subject/id conflicts and switching a live identity fail without creating or changing another player', async () => {
  const { env, sqlite } = fixture();
  const existing = await loggedIn(env);
  const before = preservationSnapshot(sqlite);
  for (const claims of [{ id: 999999, sub: 'different-oidc-subject' }, { id: Number(ID), sub: 'wrong-subject' }]) {
    assert.equal((await callback(env, await start(env), claims)).status, 409);
  }
  const login = await start(env, existing.cookie);
  assert.equal((await callback(env, login, { id: 999999, sub: 'other-player' }, { Cookie: login.cookie + '; ' + existing.cookie })).status, 409);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM telegram_users').get().n, 1);
  assert.equal(preservationSnapshot(sqlite), before);
});

for (const [name, claims] of [
  ['issuer', { iss: 'https://untrusted.example' }], ['audience', { aud: 'wrong-client' }],
  ['expiration', { exp: now() - 10 }], ['future issuance', { iat: now() + 300 }], ['nonce', { nonce: 'wrong-nonce' }],
  ['missing numeric id', { id: undefined }], ['username as id', { id: 'renamed' }], ['unsafe numeric id', { id: Number.MAX_SAFE_INTEGER + 1 }],
]) test('rejects invalid OIDC ' + name, async () => {
  const fetchImpl = async () => Response.json({ keys: [jwk] });
  await assert.rejects(validateTelegramIdToken(await jwt(claims), { clientId: 'test-client' }, 'test-nonce', fetchImpl));
});

test('rejects wrong JWT signature and unsigned tokens', async () => {
  const { privateKey: otherKey } = await generateKeyPair('RS256');
  const token = await new SignJWT({ id: Number(ID), nonce: 'test-nonce' }).setProtectedHeader({ alg: 'RS256', kid: 'telegram-test' })
    .setIssuer(ISSUER).setAudience('test-client').setSubject('subject').setIssuedAt().setExpirationTime('1h').sign(otherKey);
  const fetchImpl = async () => Response.json({ keys: [jwk] });
  await assert.rejects(validateTelegramIdToken(token, { clientId: 'test-client' }, 'test-nonce', fetchImpl));
  await assert.rejects(validateTelegramIdToken(btoa('{"alg":"none"}') + '.' + btoa('{"id":123456789}') + '.', { clientId: 'test-client' }, 'test-nonce', fetchImpl));
});

test('session bootstrap and renewal require exact origin; renewal and logout require CSRF', async () => {
  const { env } = fixture();
  const { cookie, data } = await loggedIn(env);
  assert.equal((await session(env, cookie, 'https://attacker.example')).status, 403);
  assert.equal((await session(env, cookie, '')).status, 403);
  for (const action of ['renew', 'logout']) {
    for (const csrf of ['', 'invalid']) {
      const response = await handleTelegramWebsiteAuth(new Request(API + '/telegram/website/' + action, { method: 'POST', headers: { Cookie: cookie, Origin: SITE, 'X-Moonboys-CSRF': csrf } }), env);
      assert.equal(response.status, 403);
    }
  }
  const renewed = await handleTelegramWebsiteAuth(new Request(API + '/telegram/website/renew', { method: 'POST', headers: { Cookie: cookie, Origin: SITE, 'X-Moonboys-CSRF': data.csrf_token } }), env);
  assert.equal(renewed.status, 200);
  assert.equal(renewed.headers.get('Access-Control-Allow-Origin'), SITE);
  assert.equal(renewed.headers.get('Access-Control-Allow-Credentials'), 'true');
  const next = await renewed.json();
  assert.notEqual(next.telegram_auth.hash, data.telegram_auth.hash);
  assert.equal(next.csrf_token, data.csrf_token, 'tabs retain a stable session-bound CSRF secret');
});

for (const [name, overrides] of [['disabled flag', { TELEGRAM_WEBSITE_LOGIN_ENABLED: 'false' }], ['removed client ID', { TELEGRAM_OIDC_CLIENT_ID: undefined }], ['removed client secret', { TELEGRAM_OIDC_CLIENT_SECRET: undefined }]]) {
  test(`rollback with ${name} permits protected logout but no login or credential issuance`, async () => {
    const { env, sqlite } = fixture();
    const { cookie, data } = await loggedIn(env);
    const rollback = { ...env, ...overrides };
    const request = (action, method = 'POST', csrf = data.csrf_token, origin = SITE) => new Request(API + '/telegram/website/' + action,
      { method, headers: { Cookie: cookie, Origin: origin, 'X-Moonboys-CSRF': csrf } });
    const snapshot = preservationSnapshot(sqlite);
    const credentials = sqlite.prepare('SELECT COUNT(*) AS n FROM telegram_website_credentials').get().n;
    for (const [action, method] of [['start', 'GET'], ['callback', 'GET'], ['session', 'GET'], ['renew', 'POST']]) {
      assert.equal((await handleTelegramWebsiteAuth(request(action, method), rollback)).status, 503);
    }
    assert.equal((await verifyWebsiteCredential(data.telegram_auth, rollback)).telegramId, ID);
    for (const method of ['GET', 'POST']) {
      const denied = await handleTelegramWebsiteAuth(request('logout', method, data.csrf_token, 'https://untrusted.example'), rollback);
      assert.equal(denied.status, 403);
      assert.equal(denied.headers.get('Set-Cookie'), null);
    }
    for (const csrf of ['', 'invalid']) {
      const denied = await handleTelegramWebsiteAuth(request('logout', 'POST', csrf), rollback);
      assert.equal(denied.status, 403);
      assert.equal(denied.headers.get('Set-Cookie'), null);
    }
    const prepare = await handleTelegramWebsiteAuth(request('logout', 'GET', ''), rollback);
    assert.equal(prepare.status, 200);
    assert.deepEqual(await prepare.json(), { ok: true, csrf_token: data.csrf_token });
    assert.equal(prepare.headers.get('Set-Cookie'), null, 'preparing logout cannot clear a live cookie');
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM telegram_website_credentials').get().n, credentials);
    assert.equal(sqlite.prepare('SELECT revoked_at FROM telegram_website_sessions').get().revoked_at, null);
    const logout = await handleTelegramWebsiteAuth(request('logout'), rollback);
    assert.equal(logout.status, 200);
    assert.match(logout.headers.get('Set-Cookie'), /Max-Age=0/);
    assert.equal((await verifyWebsiteCredential(data.telegram_auth, rollback)).status, 401);
    assert.equal((await verifyTelegramIdentityFromBody({ telegram_auth: data.telegram_auth }, rollback, () => { throw new Error('no legacy upgrade'); })).status, 401);
    const score = await leaderboardWorker.fetch(new Request(API + '/', { method: 'POST', body: JSON.stringify({ telegram_auth: data.telegram_auth, telegram_id: ID, player: 'Verified', game: 'snake', score: 25 }) }), rollback);
    assert.equal(score.status, 401);
    assert.equal(preservationSnapshot(sqlite), snapshot);
  });
}

test('logout is idempotent after login cleanup deletes a session and still requires exact origin and a successful read', async () => {
  const { env, sqlite } = fixture();
  const { cookie, data } = await loggedIn(env);
  sqlite.exec('UPDATE telegram_website_sessions SET last_seen_at = 1');
  await start(env);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM telegram_website_sessions').get().n, 0);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM telegram_website_credentials').get().n, 0);
  for (const cookieHeader of [cookie, '']) {
    const request = (origin = SITE, method = 'POST') => new Request(API + '/telegram/website/logout',
      { method, headers: { Cookie: cookieHeader, Origin: origin, 'X-Moonboys-CSRF': data.csrf_token } });
    const prepare = await handleTelegramWebsiteAuth(request(SITE, 'GET'), env);
    assert.equal(prepare.status, 200);
    assert.deepEqual(await prepare.json(), { ok: true, csrf_token: null });
    const missing = await handleTelegramWebsiteAuth(request(), env);
    assert.equal(missing.status, 200);
    assert.deepEqual(await missing.json(), { ok: true });
    assert.match(missing.headers.get('Set-Cookie'), /Max-Age=0/);
    assert.equal((await handleTelegramWebsiteAuth(request('https://untrusted.example'), env)).status, 403);
    const unavailable = await handleTelegramWebsiteAuth(request(), { ...env, DB: { prepare() { throw new Error('unconfirmed session lookup'); } } });
    if (cookieHeader) {
      assert.equal(unavailable.status, 503);
      assert.equal(unavailable.headers.get('Set-Cookie'), null);
    }
  }
  assert.equal((await verifyWebsiteCredential(data.telegram_auth, env)).status, 401);
});

test('expiry, idle timeout and logout invalidate session credentials in both Worker adapters', async () => {
  const { env, sqlite } = fixture();
  const { cookie, data } = await loggedIn(env);
  const proof = data.telegram_auth;
  assert.equal((await verifyWebsiteCredential(proof, env)).telegramId, ID);
  assert.equal((await verifyWebsiteCredential(proof, env, '999999')).status, 403);
  assert.equal((await verifyWebsiteCredential({ ...proof, id: '999999' }, env)).status, 403);
  const original = sqlite.prepare('SELECT * FROM telegram_website_sessions').get();
  sqlite.exec('UPDATE telegram_website_credentials SET expires_at = 1');
  assert.equal((await verifyWebsiteCredential(proof, env)).status, 401);
  const refreshed = await session(env, cookie);
  const fresh = await refreshed.json();
  sqlite.exec('UPDATE telegram_website_sessions SET last_seen_at = 1');
  assert.equal((await session(env, cookie)).status, 401);
  assert.equal((await verifyWebsiteCredential(fresh.telegram_auth, env)).status, 401);
  sqlite.prepare('UPDATE telegram_website_sessions SET last_seen_at = ?, expires_at = 1').run(original.last_seen_at);
  assert.equal((await session(env, cookie)).status, 401);
  sqlite.prepare('UPDATE telegram_website_sessions SET expires_at = ?').run(original.expires_at);
  const logout = await handleTelegramWebsiteAuth(new Request(API + '/telegram/website/logout', { method: 'POST', headers: { Cookie: cookie, Origin: SITE, 'X-Moonboys-CSRF': data.csrf_token } }), env);
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get('Set-Cookie'), /Max-Age=0/);
  assert.equal((await verifyTelegramIdentityFromBody({ telegram_auth: fresh.telegram_auth }, env, () => { throw new Error('session must not use HMAC'); })).status, 401);
  const score = await leaderboardWorker.fetch(new Request(API + '/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ player: 'Verified', telegram_id: ID, telegram_auth: fresh.telegram_auth, game: 'snake', score: 25 }) }), env);
  assert.equal(score.status, 401);
});

test('website status restore never upgrades a session into a legacy HMAC credential', async () => {
  const { env } = fixture();
  const { data } = await loggedIn(env);
  const response = await apiWorker.fetch(new Request(API + '/telegram/user/status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ telegram_id: ID, telegram_auth: data.telegram_auth }) }), env);
  assert.equal(response.status, 200);
  const restored = await response.json();
  assert.equal(restored.telegram_auth.hash, data.telegram_auth.hash);
  assert.equal(restored.xp, 420);
  const unverified = await apiWorker.fetch(new Request(API + '/telegram/user/status', { method: 'POST', body: JSON.stringify({ telegram_id: ID }) }), env);
  assert.equal((await unverified.json()).telegram_auth, undefined);
});

test('blocked accounts and D1 failures fail closed, and blocked sessions can log out', async () => {
  const { env, sqlite } = fixture();
  const { cookie, data } = await loggedIn(env);
  sqlite.prepare('INSERT INTO telegram_anticheat_state (telegram_id, is_blocked) VALUES (?, 1)').run(ID);
  assert.equal((await verifyWebsiteCredential(data.telegram_auth, env)).status, 403);
  assert.equal((await callback(env, await start(env))).status, 403);
  assert.equal((await session(env, cookie)).status, 403);
  const logout = await handleTelegramWebsiteAuth(new Request(API + '/telegram/website/logout', { method: 'POST', headers: { Cookie: cookie, Origin: SITE, 'X-Moonboys-CSRF': data.csrf_token } }), env);
  assert.equal(logout.status, 200);
  const broken = { ...env, DB: { prepare() { throw new Error('database offline'); } } };
  assert.equal((await verifyWebsiteCredential(data.telegram_auth, broken)).status, 503);
  assert.equal((await session(broken, cookie)).status, 503);
});

test('off switch, wrong API host, redirects and duplicate callback fields are rejected', async () => {
  const { env } = fixture();
  assert.equal((await handleTelegramWebsiteAuth(new Request(API + '/telegram/website/start'), { ...env, TELEGRAM_WEBSITE_LOGIN_ENABLED: 'false' })).status, 503);
  assert.equal((await handleTelegramWebsiteAuth(new Request('https://worker.workers.dev/telegram/website/start'), env)).status, 503);
  assert.equal((await handleTelegramWebsiteAuth(new Request(API + '/telegram/website/start?return_to=https://attacker.example'), env)).status, 400);
  const login = await start(env);
  const url = API + '/telegram/website/callback?code=a&code=b&state=' + login.authorization.searchParams.get('state');
  assert.equal((await handleTelegramWebsiteAuth(new Request(url, { headers: { Cookie: login.cookie } }), env)).status, 401);
});

test('capability reflects the server rollout flag and missing secrets without querying D1', async () => {
  const { env } = fixture();
  for (const [overrides, enabled] of [[{}, true], [{ TELEGRAM_WEBSITE_LOGIN_ENABLED: 'false' }, false], [{ TELEGRAM_OIDC_CLIENT_SECRET: undefined }, false]]) {
    const response = await handleTelegramWebsiteAuth(new Request(API + '/telegram/website/capabilities', { headers: { Origin: SITE } }),
      { ...env, ...overrides, DB: { prepare() { throw new Error('capability must not query D1'); } } });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, enabled });
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), SITE);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
  }
  assert.equal((await handleTelegramWebsiteAuth(new Request(API + '/telegram/website/capabilities', { headers: { Origin: 'https://unknown.example' } }), env)).status, 403);
});

function failRevocation(DB) {
  const prepare = DB.prepare.bind(DB);
  DB.prepare = sql => {
    const statement = prepare(sql);
    if (!sql.startsWith('UPDATE telegram_website_sessions SET revoked_at')) return statement;
    return { ...statement, bind: (...args) => ({ ...statement.bind(...args), run: async () => ({ success: false, meta: { changes: 0 } }) }) };
  };
}

test('unconfirmed logout revocation retains the cookie and reports failure until D1 succeeds', async () => {
  const { env, DB } = fixture();
  const { cookie, data } = await loggedIn(env);
  const prepare = DB.prepare;
  failRevocation(DB);
  const request = () => new Request(API + '/telegram/website/logout', { method: 'POST', headers: { Cookie: cookie, Origin: SITE, 'X-Moonboys-CSRF': data.csrf_token } });
  const failed = await handleTelegramWebsiteAuth(request(), env);
  assert.equal(failed.status, 503);
  assert.equal(failed.headers.get('Set-Cookie'), null);
  assert.equal((await verifyWebsiteCredential(data.telegram_auth, env)).telegramId, ID);
  DB.prepare = prepare;
  assert.equal((await handleTelegramWebsiteAuth(request(), env)).status, 200);
  assert.equal((await verifyWebsiteCredential(data.telegram_auth, env)).status, 401);
});

test('fresh login cannot replace the cookie if prior-session revocation is unconfirmed', async () => {
  const { env, DB } = fixture();
  const { cookie, data } = await loggedIn(env);
  const login = await start(env, cookie);
  failRevocation(DB);
  // Telegram's cross-site return sends the Lax login cookie, not the Strict session cookie.
  const response = await callback(env, login);
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('Location'), null);
  assert.equal(response.headers.getSetCookie().some(value => value.startsWith('__Host-moonboys_session=')), false);
  assert.equal((await verifyWebsiteCredential(data.telegram_auth, env)).telegramId, ID);
});

test('fresh login revokes the prior verified session when the Strict cookie is absent on callback', async () => {
  const { env } = fixture();
  const { cookie, data } = await loggedIn(env);
  const response = await callback(env, await start(env, cookie));
  assert.equal(response.status, 303);
  assert.ok(response.headers.getSetCookie().some(value => value.startsWith('__Host-moonboys_session=')));
  assert.equal((await verifyWebsiteCredential(data.telegram_auth, env)).status, 401);
  assert.equal((await session(env, cookie)).status, 401);
});

test('every authentication batch must report success before redirecting or issuing proof', async () => {
  for (const action of ['start', 'callback', 'session', 'renew']) {
    const { env, DB } = fixture();
    const existing = await loggedIn(env);
    const login = await start(env);
    // A failed earlier statement must not be hidden by successful final metadata.
    DB.batch = async statements => statements.map((_, index) => ({ success: index !== 0, meta: { changes: 1 } }));
    let response;
    if (action === 'callback') response = await callback(env, login);
    else if (action === 'start') response = await handleTelegramWebsiteAuth(new Request(API + '/telegram/website/start'), env);
    else response = await handleTelegramWebsiteAuth(new Request(API + '/telegram/website/' + action, {
      method: action === 'renew' ? 'POST' : 'GET', headers: { Cookie: existing.cookie, Origin: SITE, 'X-Moonboys-CSRF': existing.data.csrf_token },
    }), env);
    assert.equal(response.status, 503, action);
    assert.equal(response.headers.get('Location'), null);
    assert.equal(response.headers.getSetCookie().some(value => !value.includes('Max-Age=0')), false);
    assert.deepEqual(await response.json(), { error: 'website_login_unavailable' });
  }
});

test('Tag Digger uses a one-time WAXP handoff and ranks scores from its own session', async () => {
  const { env, sqlite } = fixture();
  sqlite.exec(readFileSync('workers/moonboys-api/migrations/142_tag_digger_rankings.sql', 'utf8'));
  sqlite.exec(readFileSync('workers/moonboys-api/migrations/143_tag_digger_crews.sql', 'utf8'));
  env.TAG_DIGGER_LEGACY_BOARD = { get: async () => [
    { telegram_id: ID, player: 'old display name', score: 430 },
    { telegram_id: '999888777', player: 'Legacy Tagger', score: 350 },
  ] };
  const request = (path, options) => new Request(API + '/telegram/website/' + path, options);
  const verifier = 'v'.repeat(43);
  const authorize = await handleTelegramWebsiteAuth(
    request('start?tag_digger=1&waxp_challenge=' + await authDigest(verifier)), env
  );
  assert.equal(authorize.status, 302);
  const authorization = new URL(authorize.headers.get('Location'));
  const loginCookie = authorize.headers.getSetCookie().find(value => value.startsWith('__Host-moonboys_login=')).split(';')[0];
  const completed = await callback(env, { authorization, cookie: loginCookie });
  assert.equal(completed.status, 303);
  const finish = new URL(completed.headers.get('Location'));
  assert.equal(finish.origin + finish.pathname, 'https://waxpblockchain.com/games/tag-digger/api/finish');
  const code = finish.searchParams.get('code');
  const exchange = verifier => handleTelegramWebsiteAuth(request('tag-digger/exchange', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, verifier }),
  }), env);
  assert.equal((await exchange('w'.repeat(43))).status, 401);
  const exchanged = await exchange(verifier);
  assert.equal(exchanged.status, 200);
  const { token } = await exchanged.json();
  assert.equal((await exchange(verifier)).status, 401);
  assert.equal(await verifyWebsiteCredential({ hash: token, id: ID }, env), null);

  const submit = (runId, score, auth = token) => handleTelegramWebsiteAuth(request('tag-digger/score', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + auth },
    body: JSON.stringify({ score, runId }),
  }), env);
  const board = period => handleTelegramWebsiteAuth(request('tag-digger/board?period=' + period), env).then(result => result.json());
  const runId = crypto.randomUUID();
  assert.equal((await submit(runId, 300, 'x'.repeat(43))).status, 401);
  assert.equal((await submit(runId, 300)).status, 200);
  assert.equal((await submit(runId, 300)).status, 200);
  assert.equal((await submit(runId, 999)).status, 409);
  assert.equal((await submit(crypto.randomUUID(), 200)).status, 200);

  for (const period of ['day', 'week', 'month']) {
    assert.deepEqual((await board(period)).entries, [{ player: 'renamed', score: 300, crewName: null }]);
  }
  sqlite.prepare('INSERT INTO tag_digger_crews (id, telegram_chat_id, name) VALUES (?, ?, ?)')
    .run('legacy-crew', '-123', 'Legacy Crew');
  sqlite.prepare('INSERT INTO tag_digger_crew_choices (telegram_id, crew_id, chosen_at) VALUES (?, ?, ?)')
    .run(ID, 'legacy-crew', now());
  assert.deepEqual((await board('global')).entries, [
    { player: 'renamed', score: 430, crewName: 'Legacy Crew' },
    { player: 'Legacy Tagger', score: 350, crewName: null },
  ]);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM tag_digger_runs').get().n, 2);
  sqlite.prepare('INSERT INTO telegram_anticheat_state (telegram_id, is_blocked) VALUES (?, 1)').run(ID);
  assert.equal((await submit(crypto.randomUUID(), 700)).status, 403);
  assert.deepEqual((await board('global')).entries, [{ player: 'Legacy Tagger', score: 350, crewName: null }]);
});

test('Tag Digger verifies route replays and ranks points, full-clear time and combined score', async () => {
  const { env, sqlite } = fixture();
  for (const migration of ['142_tag_digger_rankings', '143_tag_digger_crews']) {
    sqlite.exec(readFileSync('workers/moonboys-api/migrations/' + migration + '.sql', 'utf8'));
  }
  // A saved score from before route data was introduced remains on the original board.
  sqlite.prepare('INSERT INTO tag_digger_runs (telegram_id, run_id, score, submitted_at) VALUES (?, ?, ?, ?)')
    .run(ID, 'historical', 7500, now());
  sqlite.exec(readFileSync('workers/moonboys-api/migrations/154_tag_digger_route_rankings.sql', 'utf8'));

  const token = 'p'.repeat(43);
  sqlite.prepare('INSERT INTO tag_digger_tokens (token_hash, telegram_id, expires_at) VALUES (?, ?, ?)')
    .run(await authDigest(token), ID, now() + 600);
  const request = (path, options) => handleTelegramWebsiteAuth(
    new Request(API + '/telegram/website/tag-digger/' + path, options), env);
  const submit = (body, auth = token) => request('ranked-run', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + auth },
    body: JSON.stringify(body),
  });
  const board = (course, metric, period = 'global') => request(
    'route-board?' + new URLSearchParams({ route: course, metric, period })
  ).then(response => response.json());
  // Full Last Train clear from the WAXP game, encoded at the 100 ms tick cadence.
  const replay = 'e0e0e0c2e0ehe0b1b1e0b1b1e0e0c2e0e0e0b1e0ejc2e0e0e0c2e0e2e0e0e02e0c2e0ejb1b1e0e0e0e0e0e0';
  const won = { runId: crypto.randomUUID(), routeId: 'last-train', version: 'tag-digger-v1', replay };
  assert.equal((await submit(won, 'x'.repeat(43))).status, 401);
  for (const invalid of [
    { replay: replay.slice(0, -1) }, { replay: replay + '0' }, { replay: replay + '\n' },
    { replay: '0'.repeat(4201) }, { version: 'unknown' }, { routeId: 'ghost-terminus' },
  ]) assert.equal((await submit({ ...won, ...invalid })).status, 400);
  const saved = await submit({ ...won, score: 999999, elapsedTicks: 1 });
  assert.equal(saved.status, 200, await saved.clone().text());
  assert.equal((await submit(won)).status, 200);
  const lost = { ...won, replay: 'a' + '0'.repeat(799) };
  assert.equal((await submit(lost)).status, 409);
  assert.equal((await submit({ ...lost, runId: crypto.randomUUID() })).status, 200);

  const record = sqlite.prepare('SELECT score, elapsed_ticks, speed_bonus FROM tag_digger_runs WHERE run_id = ?').get(won.runId);
  assert.equal(record.score, 3210);
  assert.equal(record.elapsed_ticks, 87);
  assert.equal(record.speed_bonus, 420);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS total FROM tag_digger_runs').get().total, 3);
  assert.equal((await request('board').then(response => response.json())).entries[0].score, 7500);

  const addUser = sqlite.prepare('INSERT INTO telegram_users (telegram_id, username) VALUES (?, ?)');
  const addRun = sqlite.prepare(`
    INSERT INTO tag_digger_runs (telegram_id, run_id, score, submitted_at, route_id, elapsed_ticks, speed_bonus)
    VALUES (?, ?, ?, ?, 'last-train', ?, ?)
  `);
  const variants = [
    ['987000001', 'High Points', 3600, 340, 0],
    ['987000002', 'Fast Clear', 1000, 63, 460],
    ['987000003', 'Failed High Score', 5000, 640, null],
    ['987000004', 'Prior Day', 8000, 60, 480],
    ['987000005', 'Blocked Score', 9000, 50, 500],
  ];
  for (const [id, name, points, ticks, bonus] of variants) {
    addUser.run(id, name);
    addRun.run(id, crypto.randomUUID(), points, now() - (name === 'Prior Day' ? 86400 : 0), ticks, bonus);
  }
  sqlite.prepare('INSERT INTO telegram_anticheat_state (telegram_id, is_blocked) VALUES (?, 1)').run('987000005');
  assert.deepEqual((await board('last-train', 'points', 'day')).entries.map(row => row.player),
    ['Failed High Score', 'High Points', 'original', 'Fast Clear']);
  assert.deepEqual((await board('last-train', 'time', 'day')).entries.map(row => row.player),
    ['Fast Clear', 'original', 'High Points']);
  const both = await board('last-train', 'both', 'day');
  assert.equal(both.parSeconds, 30);
  assert.deepEqual(both.entries.map(row => [row.player, row.combined]),
    [['original', 3630], ['High Points', 3600], ['Fast Clear', 1460]]);
  assert.equal((await board('last-train', 'points')).entries[0].player, 'Prior Day');
  assert.deepEqual((await board('ghost-terminus', 'points')).entries, []);
  assert.equal((await request('route-board?route=last-train&metric=unknown')).status, 400);
  sqlite.prepare('INSERT INTO telegram_anticheat_state (telegram_id, is_blocked) VALUES (?, 1)').run(ID);
  assert.equal((await submit(won)).status, 403);
});

test('Telegram admins self-register a crew and its leaderboard counts each member’s best credited run', async t => {
  const { env, sqlite } = fixture();
  for (const migration of ['142_tag_digger_rankings', '143_tag_digger_crews']) {
    sqlite.exec(readFileSync('workers/moonboys-api/migrations/' + migration + '.sql', 'utf8'));
  }
  const credential = 'p'.repeat(43);
  sqlite.prepare('INSERT INTO tag_digger_tokens VALUES (?, ?, NULL, ?)')
    .run(await authDigest(credential), ID, Math.floor(Date.now() / 1000) + 3600);
  env.TAG_DIGGER_CREW_BOT_TOKEN = ' 7:fake-test-token ';
  let setupStatus = 401;
  let canJoinGroups = true;
  let setupRequests = 0;
  env.TAG_DIGGER_CREW_LIMIT = {
    limit: async ({ key }) => ({ success: key !== 'setup:192.0.2.2' }),
  };
  let playerStatus = 'member';
  let botStatus = 'member';
  let botUsername = 'HODLWARS_bot';
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const { chat_id: chatId, user_id: userId } = JSON.parse(options.body || '{}');
    const method = new URL(url).pathname.split('/').at(-1);
    assert.ok(url.includes('/bot7:fake-test-token/'));
    if (method === 'getMe') {
      assert.equal(options.method, 'GET');
      assert.equal(options.body, undefined);
      setupRequests += 1;
      if (setupStatus !== 200) return Response.json({ ok: false }, { status: setupStatus });
    }
    const result = {
      getMe: () => ({ id: 7, is_bot: true, username: botUsername, can_join_groups: canJoinGroups }),
      getChat: () => ({
        id: chatId === '@secondcrew' ? -1001234567891 : -1001234567890,
        type: 'supergroup',
        title: chatId === '@secondcrew' ? 'Second Crew' : 'Archway Crew',
      }),
      getChatMember: () => userId === 7
        ? { status: botStatus, user: { id: 7, is_bot: true, username: botUsername } }
        : { status: playerStatus },
    }[method]();
    return Response.json({ ok: true, result });
  });
  const request = async (path, body, auth = true, ip = '192.0.2.1') => {
    const headers = new Headers({ 'CF-Connecting-IP': ip });
    if (auth) headers.set('Authorization', 'Bearer ' + credential);
    if (body !== undefined) headers.set('Content-Type', 'application/json');
    const response = await handleTelegramWebsiteAuth(new Request(API + '/telegram/website/tag-digger/' + path, {
      method: body === undefined ? 'GET' : 'POST', headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }), env);
    return { status: response.status, ...(await response.json()) };
  };

  const setup = () => request('crew-setup', undefined, false);
  assert.equal((await request('crew-setup', undefined, false, '192.0.2.2')).status, 429);
  assert.equal(setupRequests, 0);
  assert.deepEqual(await setup(), { status: 503, error: 'crew_bot_credentials', diagnostic: 'bot_token_rejected' });
  setupStatus = 502;
  assert.deepEqual(await setup(), { status: 503, error: 'crew_telegram_unavailable', diagnostic: 'telegram_http_502' });
  setupStatus = 200;
  canJoinGroups = false;
  assert.deepEqual(await setup(), { status: 503, error: 'crew_bot_groups_disabled' });
  canJoinGroups = true;
  const setupResponse = { status: 200, addBotUrl: 'https://t.me/HODLWARS_bot?startgroup=tag_digger' };
  assert.deepEqual(await setup(), setupResponse);
  assert.deepEqual(await setup(), setupResponse);
  assert.equal(setupRequests, 4);

  assert.equal((await request('crew-register', { group: '@archwaycrew' }, false)).status, 401);
  assert.equal((await request('crew-register', { group: '@archwaycrew' })).error, 'crew_bot_not_admin');
  botStatus = 'administrator';
  assert.equal((await request('crew-register', { group: '@archwaycrew' })).error, 'crew_admin_required');
  playerStatus = 'creator';
  botUsername = 'AnotherBot';
  assert.deepEqual(await request('crew-register', { group: '@archwaycrew' }), {
    status: 503, error: 'crew_bot_credentials', diagnostic: 'unexpected_bot',
  });
  botUsername = 'HODLWARS_bot';
  setupStatus = 502;
  const { crew } = await request('crew-register', { group: 'https://t.me/c/1234567890/7' });
  assert.equal(crew.name, 'Archway Crew');
  assert.equal(setupRequests, 4, 'Registration must not depend on the bot identity endpoint');
  assert.deepEqual((await request('crew-register', { group: '@archwaycrew' })).crew, crew);
  const other = (await request('crew-register', { group: '@secondcrew' })).crew;
  assert.deepEqual((await request('crew-directory?search=archway', undefined, false)).entries, [crew]);

  playerStatus = 'left';
  assert.equal((await request('crew-join', { crewId: crew.id })).error, 'crew_membership_required');
  playerStatus = 'member';
  const submit = (score, runId = crypto.randomUUID()) => request('score', { score, runId });
  assert.equal((await submit(900)).accepted, true);
  assert.deepEqual((await request('crew-join', { crewId: crew.id })).crew, crew);
  assert.deepEqual((await request('session')).crew, crew);
  assert.equal((await request('crew-join', { crewId: other.id })).error, 'crew_locked');
  const runId = crypto.randomUUID();
  assert.equal((await submit(430, runId)).accepted, true);
  assert.equal((await submit(600)).accepted, true);
  assert.equal((await submit(430, runId)).accepted, true);
  sqlite.prepare('UPDATE tag_digger_crew_choices SET chosen_at = 1').run();
  assert.equal((await request('crew-join', { crewId: other.id })).error, 'crew_locked');
  assert.deepEqual((await request('board?period=global', undefined, false)).entries, [
    { player: 'original', score: 900, crewName: crew.name },
  ]);
  for (const period of ['day', 'week', 'month', 'global']) {
    assert.deepEqual((await request('crew-board?period=' + period, undefined, false)).entries, [
      { ...crew, score: 600, players: 1 },
    ]);
  }
  assert.deepEqual((await request('crew-board?crew=' + crew.id, undefined, false)).entries, [
    { player: 'original', score: 600, crewName: crew.name },
  ]);
  sqlite.prepare('UPDATE tag_digger_runs SET submitted_at = 1').run();
  assert.deepEqual((await request('crew-join', { crewId: other.id })).crew, other);
  assert.deepEqual((await request('crew-board?crew=' + crew.id, undefined, false)).entries, [
    { player: 'original', score: 600, crewName: other.name },
  ]);
  assert.equal((await submit(430, runId)).accepted, true);
  assert.deepEqual((await request('crew-board?period=global', undefined, false)).entries, [
    { ...crew, score: 600, players: 1 },
  ]);
});

test('Tag Digger Mini App signs in through the crew bot with replay and account protection', async () => {
  const { env, sqlite } = fixture();
  for (const migration of ['142_tag_digger_rankings', '143_tag_digger_crews']) {
    sqlite.exec(readFileSync('workers/moonboys-api/migrations/' + migration + '.sql', 'utf8'));
  }
  env.TAG_DIGGER_CREW_BOT_TOKEN = '7:tag-digger-test-token';
  const issueLaunch = ({ id = ID, query = 'mini-launch', authDate = now(), bot = env.TAG_DIGGER_CREW_BOT_TOKEN } = {}) => {
    const fields = new URLSearchParams({
      auth_date: authDate, query_id: query,
      user: JSON.stringify({ id: Number(id), first_name: 'Mini App player' }),
    });
    const check = [...fields].map(([key, value]) => key + '=' + value).sort().join('\n');
    const key = createHmac('sha256', 'WebAppData').update(bot).digest();
    fields.set('hash', createHmac('sha256', key).update(check).digest('hex'));
    return fields.toString();
  };
  const call = (action, body, credential) => {
    const headers = new Headers();
    if (body !== undefined) headers.set('Content-Type', 'application/json');
    if (credential) headers.set('Authorization', 'Bearer ' + credential);
    return handleTelegramWebsiteAuth(new Request(API + '/telegram/website/tag-digger/' + action, {
      method: body === undefined ? 'GET' : 'POST', headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }), env);
  };
  const login = (init_data, credential) => call('mini-app', { init_data }, credential);

  assert.equal((await login(issueLaunch({ bot: BOT_TOKEN }))).status, 401);
  assert.equal((await login(issueLaunch({ authDate: now() - 301 }))).status, 401);
  assert.equal((await login('x'.repeat(10020))).status, 400);
  const proof = issueLaunch();
  const created = await login(proof);
  assert.equal(created.status, 200);
  const { token } = await created.json();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal((await login(proof)).status, 409);
  const restored = await login(proof, token);
  assert.equal(restored.status, 200);
  assert.deepEqual(await restored.json(), { reused: true });
  const other = issueLaunch({ id: '999', query: 'another-account' });
  const conflict = await login(other, token);
  assert.equal(conflict.status, 409);
  assert.deepEqual(await conflict.json(), { error: 'mini_app_account_conflict' });
  const score = await call('score', { runId: crypto.randomUUID(), score: 100 }, token);
  assert.equal(score.status, 200);
  assert.deepEqual(await score.json(), { accepted: true });
  assert.equal(sqlite.prepare('SELECT telegram_id FROM tag_digger_runs').get().telegram_id, ID);
  assert.equal(sqlite.prepare('SELECT xp FROM telegram_users WHERE telegram_id = ?').get(ID).xp, 420);
  sqlite.prepare('INSERT INTO telegram_anticheat_state (telegram_id, is_blocked) VALUES (?, 1)').run(ID);
  assert.equal((await login(issueLaunch({ query: 'blocked' }))).status, 403);
});
