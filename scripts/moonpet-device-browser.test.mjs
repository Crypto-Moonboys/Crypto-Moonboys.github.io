import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { handleTelegramWebsiteAuth } from '../workers/moonboys-api/telegram-website-auth.js';
import worker from '../workers/moonboys-api/worker.js';
import { API, SITE, ID, fixture, provider } from './lib/telegram-website-auth-fixtures.mjs';

const pagePath = '/moonpet-device.html';
const prefix = '/telegram-pets/device';
const assets = new Map([
  [pagePath, 'text/html'],
  ['/js/api-config.js', 'text/javascript'],
  ['/js/identity-gate.js', 'text/javascript'],
  ['/js/moonpet-device.js', 'text/javascript'],
  ['/css/moonpet-mini-app.css', 'text/css'],
  ['/css/moonpet-device.css', 'text/css'],
]);

function deviceRequest(env, path, token) {
  const headers = { 'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.74' };
  if (token) headers.Authorization = 'Bearer ' + token;
  return worker.fetch(new Request(API + prefix + path, { method: 'POST', headers, body: '{}' }), env);
}

test('signed Telegram login returns to Moonpet pairing and only its owner can enroll and unpair the device', { timeout: 40000 }, async () => {
  const { env, sqlite } = fixture();
  sqlite.exec(await readFile('workers/moonboys-api/migrations/144_moonpet_devices.sql', 'utf8'));
  sqlite.exec(await readFile('workers/moonboys-api/migrations/148_moonpet_device_account_access.sql', 'utf8'));
  env.CORS_ALLOWED_ORIGINS = SITE;
  const started = await deviceRequest(env, '/pair/start');
  assert.equal(started.status, 200, await started.clone().text());
  const pairing = await started.json();
  assert.match(pairing.code, /^[2-9A-HJ-NP-Z]{8}$/);
  const anotherOwner = '987654321';
  const foreignDevice = '83786bfc-1c13-498d-b085-cc1199ddc411';
  sqlite.prepare(`INSERT INTO moonpet_devices
    (device_id, token_hash, telegram_id, created_at, pair_expires_at, paired_at) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(foreignDevice, 'unrelated-fixture-token', anotherOwner, Date.now(), Date.now(), Date.now());
  const executablePath = process.env.CHROMIUM_EXECUTABLE_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const page = await context.newPage();
    const requests = [];
    const errors = [];
    let authorization;
    let loginReturn;
    page.on('pageerror', error => errors.push(error.message));
    await context.addInitScript(({ api }) => {
      window.MOONBOYS_API = { BASE_URL: api, WEBSITE_LOGIN_ENABLED: true };
    }, { api: API });
    await context.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === SITE) {
        const contentType = assets.get(url.pathname);
        return contentType ? route.fulfill({ contentType, body: await readFile('.' + url.pathname) }) : route.fulfill({ status: 404, body: '' });
      }
      if (url.origin === 'https://oauth.telegram.org' && url.pathname === '/auth') {
        authorization = url;
        const callback = API + '/telegram/website/callback?code=fixture-oauth-code&state=' + url.searchParams.get('state');
        return route.fulfill({ contentType: 'text/html', body: '<script>location.replace(' + JSON.stringify(callback) + ')</script>' });
      }
      if (url.origin !== API) return route.abort();
      const headers = await request.allHeaders();
      headers['cf-connecting-ip'] = '192.0.2.72';
      const nodeRequest = new Request(url, { method: request.method(), headers, body: request.postData() || undefined });
      if (url.pathname === '/telegram/website/start') loginReturn = url.searchParams.get('return_to');
      if (url.pathname.startsWith(prefix) && request.method() === 'POST') {
        // Only account-scoped signed proof is visible to the browser, never a device bearer.
        const body = request.postDataJSON();
        requests.push({ path: url.pathname, body, query: url.search });
        assert.equal(headers.authorization, undefined);
      }
      const response = url.pathname.startsWith('/telegram/website/')
        ? await handleTelegramWebsiteAuth(nodeRequest, env, authorization ? provider(authorization) : undefined)
        : await worker.fetch(nodeRequest, env);
      const responseHeaders = Object.fromEntries(response.headers);
      if (response.headers.getSetCookie().length) responseHeaders['set-cookie'] = response.headers.getSetCookie().join('\n');
      if (response.status === 302 || response.status === 303) {
        // Playwright sees only the first request in a redirect chain.
        responseHeaders['content-type'] = 'text/html';
        return route.fulfill({ status: 200, headers: responseHeaders, body: '<script>location.replace(' + JSON.stringify(response.headers.get('Location')) + ')</script>' });
      }
      return route.fulfill({ status: response.status, headers: responseHeaders, body: await response.text() });
    });

    await page.goto(SITE + pagePath);
    const signIn = page.getByRole('button', { name: 'Sign in with Telegram' });
    await signIn.waitFor({ timeout: 8000 });
    assert.deepEqual(requests, []);
    await signIn.click();
    const code = page.getByRole('textbox', { name: 'One-time code' });
    await code.waitFor({ timeout: 8000 });
    await page.getByText('You have no paired devices.').waitFor({ timeout: 8000 });
    assert.equal(loginReturn, SITE + pagePath);
    assert.equal(page.url(), SITE + pagePath);
    const accountAccess = page.getByRole('checkbox', { name: 'Allow My Moonboy on this device' });
    assert.equal(await accountAccess.isChecked(), false);

    await code.fill('IIIIIIII');
    await page.getByRole('button', { name: 'Pair device' }).click();
    assert.equal(await page.getByRole('status').textContent(), 'Enter the 8 characters shown on your device.');
    assert.equal(requests.some(({ path }) => path === prefix + '/pair/approve'), false);
    await code.fill((pairing.code.slice(0, 4) + '-' + pairing.code.slice(4)).toLowerCase());
    await page.getByRole('button', { name: 'Pair device' }).click();
    await page.getByText('Device paired. Your Moonpet will open on the device.').waitFor({ timeout: 8000 });
    const unpair = page.getByRole('button', { name: /^Unpair ESP32 device / });
    await unpair.waitFor({ timeout: 8000 });
    assert.equal(await unpair.count(), 1);
    assert.doesNotMatch(await unpair.getAttribute('aria-label'), /DDC411/);
    assert.deepEqual(await (await deviceRequest(env, '/pair/status', pairing.device_token)).json(), {
      ok: true, status: 'paired', account_access: false,
    });
    assert.equal(sqlite.prepare('SELECT telegram_id FROM moonpet_devices WHERE device_id != ?').get(foreignDevice).telegram_id, ID);
    assert.equal(await code.inputValue(), '');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);

    await page.getByRole('button', { name: /^Enable My Moonboy on ESP32 device / }).click();
    await page.getByText('My Moonboy access enabled.').waitFor({ timeout: 8000 });
    assert.equal((await (await deviceRequest(env, '/pair/status', pairing.device_token)).json()).account_access, true);
    await page.getByRole('button', { name: /^Disable My Moonboy on ESP32 device / }).click();
    await page.getByText('My Moonboy access disabled.').waitFor({ timeout: 8000 });
    assert.equal((await (await deviceRequest(env, '/pair/status', pairing.device_token)).json()).account_access, false);

    await code.fill(pairing.code);
    await page.getByRole('button', { name: 'Pair device' }).click();
    await page.getByText('This code is unavailable. Get a fresh code from your device and check your paired device list.').waitFor({ timeout: 8000 });
    assert.equal(await unpair.count(), 1);

    await unpair.click();
    await page.getByText('Device unpaired.').waitFor({ timeout: 8000 });
    await page.getByText('You have no paired devices.').waitFor({ timeout: 8000 });
    assert.equal((await deviceRequest(env, '/pair/status', pairing.device_token)).status, 401);
    assert.equal(sqlite.prepare('SELECT count(*) AS count FROM moonpet_devices').get().count, 1);
    assert.ok(requests.length >= 4);
    for (const request of requests) {
      assert.equal(request.query, '');
      assert.match(request.body.telegram_auth.hash, /^s1_/);
      assert.equal(String(request.body.telegram_auth.id), ID);
      assert.equal(JSON.stringify(request.body).includes(pairing.device_token), false);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    sqlite.close();
  }
});
