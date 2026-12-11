import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import worker from './gate.mjs';
import { publishedSiteFetch } from '../moonboys-api/shared/published-site-fetch.mjs';

const origin = 'https://cryptomoonboys.com';
const proof = 's1_' + 'P'.repeat(43);
const page = '/wiki/crypto-moonboys.html';
const asset = '/data/wiki-content.json';
const cookieName = '__Host-moonboys_site';
const sha = value => createHash('sha256').update(value).digest('base64url');
const request = (path, options = {}) => new Request(origin + path, options);

function fixture(t) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec(`
    CREATE TABLE telegram_website_sessions (session_hash TEXT PRIMARY KEY, telegram_id TEXT,
      expires_at INTEGER, last_seen_at INTEGER, revoked_at INTEGER);
    CREATE TABLE telegram_website_credentials (token_hash TEXT PRIMARY KEY, session_hash TEXT, expires_at INTEGER);
    CREATE TABLE telegram_anticheat_state (telegram_id TEXT PRIMARY KEY, is_blocked INTEGER);
  `);
  const now = Math.floor(Date.now() / 1000);
  sqlite.prepare('INSERT INTO telegram_website_sessions VALUES (?, ?, ?, ?, NULL)').run('session', '123', now + 86400, now);
  sqlite.prepare('INSERT INTO telegram_website_credentials VALUES (?, ?, ?)').run(sha(proof), 'session', now + 300);
  const calls = [];
  const env = {
    DB: {
      prepare(sql) {
        const stmt = sqlite.prepare(sql);
        return { bind: (...params) => ({ first: async () => stmt.get(...params),
          run: async () => ({ success: true, ...stmt.run(...params) }) }) };
      },
    },
    ASSETS: {
      fetch(req) {
        calls.push(new URL(req.url).pathname);
        return new Response(req.method === 'HEAD' ? null : 'source document', {
          headers: { 'Cache-Control': 'public, max-age=600' },
        });
      },
    },
  };
  return { sqlite, env, calls };
}

async function login(env, overrides = {}) {
  return worker.fetch(request('/_site-access/session', {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', ...overrides.headers },
    body: JSON.stringify({ proof: overrides.proof ?? proof }),
  }), env);
}

test('a guest sees an honest prompt on direct page visits and protected assets stay private', async t => {
  const { env, calls } = fixture(t);
  const pageResponse = await worker.fetch(request(page, { headers: { Accept: 'text/html' } }), env);
  assert.equal(pageResponse.status, 401);
  assert.equal(pageResponse.headers.get('Cache-Control'), 'private, no-store');
  const markup = await pageResponse.text();
  assert.match(markup, /Log in with Telegram/);
  assert.match(markup, /Group membership is optional/);
  assert.match(markup, /Telegram ID/);
  for (const path of [page, asset, '/img/home/..%2f..%2fdata/private.png']) {
    assert.equal((await worker.fetch(request(path), env)).status, 401);
  }
  assert.deepEqual(calls, []);
  assert.equal((await worker.fetch(request('/css/wiki.css'), env)).status, 200);
  assert.deepEqual(calls, ['/css/wiki.css']);
});

test('the public homepage keeps its content and gets a guest popup', async t => {
  const { env } = fixture(t);
  t.mock.method(env.ASSETS, 'fetch', () => new Response('<body>Home</body>'));
  t.after(() => { delete globalThis.HTMLRewriter; });
  globalThis.HTMLRewriter = class {
    on(tag, handler) { this.handler = handler; return this; }
    transform() {
      let chunk;
      this.handler.element({ append(markup) { chunk = markup; } });
      return new Response('<body>Home' + chunk + '</body>');
    }
  };
  const guest = await worker.fetch(request('/'), env);
  assert.equal(guest.status, 200);
  assert.match(await guest.text(), /Home.*<style>/s);
  const grant = await login(env);
  const auth = { headers: { Cookie: grant.headers.get('Set-Cookie').split(';')[0] } };
  assert.equal(await (await worker.fetch(request('/', auth), env)).text(), '<body>Home</body>');
});

test('only a same-origin exchange of a live website proof grants access', async t => {
  const { env, sqlite } = fixture(t);
  assert.equal((await login(env, { headers: { Origin: 'https://example.com' } })).status, 403);
  assert.equal((await login(env, { proof: 'g1_' + 'P'.repeat(43) })).status, 401);
  assert.equal((await login(env, { proof: 's1_' + 'Q'.repeat(43) })).status, 401);
  const grant = await login(env);
  assert.equal(grant.status, 204);
  const setCookie = grant.headers.get('Set-Cookie');
  assert.match(setCookie, /^__Host-moonboys_site=g1_[\w-]{43}; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=\d+$/);
  const options = { headers: { Cookie: setCookie.split(';')[0] } };
  for (const path of [page, asset]) {
    const signedIn = await worker.fetch(request(path, options), env);
    assert.equal(signedIn.status, 200);
    assert.equal(signedIn.headers.get('Cache-Control'), 'private, no-store');
    assert.equal(await signedIn.text(), 'source document');
  }
  const repeated = await login(env);
  assert.equal(repeated.headers.get('Set-Cookie').split(';')[0], options.headers.Cookie);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS total FROM telegram_website_credentials').get().total, 2);
  const apiTokenUsedAsCookie = { headers: { Cookie: cookieName + '=' + proof } };
  assert.equal((await worker.fetch(request(page, apiTokenUsedAsCookie), env)).status, 401);
  sqlite.exec("UPDATE telegram_website_sessions SET revoked_at = 1");
  assert.equal((await worker.fetch(request(page, options), env)).status, 401);
  assert.equal((await login(env)).status, 401);
});

test('the gate fails closed on idle expiry, blocks and storage errors', async t => {
  const { env, sqlite, calls } = fixture(t);
  const grant = await login(env);
  const options = { headers: { Cookie: grant.headers.get('Set-Cookie').split(';')[0] } };
  sqlite.exec("INSERT INTO telegram_anticheat_state VALUES ('123', 1)");
  assert.equal((await worker.fetch(request(page, options), env)).status, 401);
  sqlite.exec('DELETE FROM telegram_anticheat_state');
  sqlite.exec('UPDATE telegram_website_sessions SET last_seen_at = 0');
  assert.equal((await worker.fetch(request(page, options), env)).status, 401);
  env.DB = null;
  assert.equal((await worker.fetch(request(page, options), env)).status, 503);
  assert.deepEqual(calls, []);
});

test('the server reader reaches lore and portrait inputs without making them public', async t => {
  const { env, calls } = fixture(t);
  const token = 'a'.repeat(64);
  env.MOONBOYS_SITE_READER_TOKEN = token;
  const requests = [];
  const fetchSite = publishedSiteFetch(env, (url, init) => {
    const request = new Request(url, init);
    requests.push(request);
    if (new URL(url).origin !== origin) return new Response(null, { status: 204 });
    return worker.fetch(request, env);
  });
  const inputs = ['/brain-feed/index.json', '/brain-feed/records/' + token + '.json',
    '/data/avatar-builder-manifest.json', '/img/avatar-builder/layers/traits/base.webp',
    '/community-wikis/device-index.json', '/community-wikis/answers/community-alice-1.json', page];
  for (const path of inputs) {
    assert.equal((await worker.fetch(request(path), env)).status, 401);
    assert.equal((await fetchSite(origin + path)).status, 200);
  }
  assert.equal((await fetchSite(origin + '/data/unrelated.json')).status, 401);
  assert.equal((await fetchSite(origin + '/community-wikis/registry.json')).status, 401);
  assert.equal((await fetchSite(origin + '/community-wikis/answers/drafts/private.json')).status, 401);
  assert.equal((await fetchSite('https://api.telegram.org/')).status, 204);
  assert.equal(requests.at(-1).headers.get('X-Moonboys-Site-Reader'), null);
  assert.deepEqual(calls, inputs);
});
