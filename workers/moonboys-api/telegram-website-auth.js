import { handleTagDigger, issueTagDiggerHandoff, tagDiggerChallenge } from './tag-digger-rankings.js';
import { createRemoteJWKSet, customFetch, jwtVerify } from 'jose';
import { verifyTelegramMiniAppInitData } from './pets/mini-app-auth.js';

const ISSUER = 'https://oauth.telegram.org';
const PREFIX = '/telegram/website/';
const SESSION_COOKIE = '__Host-moonboys_session';
const LOGIN_COOKIE = '__Host-moonboys_login';
export const WEBSITE_ACCESS_SECONDS = 300;
export const WEBSITE_IDLE_SECONDS = 1800;
export const WEBSITE_SESSION_SECONDS = 86400;
const LOGIN_SECONDS = 600;
const encoder = new TextEncoder();
const jwksByFetch = new WeakMap();

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}
function randomToken() { return base64url(crypto.getRandomValues(new Uint8Array(32))); }
export async function authDigest(value) {
  return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))));
}
function nowSeconds() { return Math.floor(Date.now() / 1000); }
function cookie(request, name) {
  const values = (request.headers.get('Cookie') || '').split(';').map(v => v.trim()).filter(v => v.startsWith(name + '='));
  if (values.length !== 1) return null;
  const value = values[0].slice(name.length + 1);
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}
function setCookie(name, value, age, sameSite = 'Strict') {
  return `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=${sameSite}; Max-Age=${age}`;
}
function config(env) {
  const origin = env.TELEGRAM_WEBSITE_AUTH_ORIGIN || 'https://api.cryptomoonboys.com';
  const origins = (env.TELEGRAM_WEBSITE_ORIGINS || 'https://cryptomoonboys.com,https://www.cryptomoonboys.com').split(',').map(v => v.trim());
  if (![origin, ...origins].every(v => { try { return new URL(v).origin === v && new URL(v).protocol === 'https:'; } catch { return false; } })) return null;
  return { origin, origins, enabled: env.TELEGRAM_WEBSITE_LOGIN_ENABLED === 'true' && !!env.TELEGRAM_OIDC_CLIENT_ID && !!env.TELEGRAM_OIDC_CLIENT_SECRET && !!env.DB,
    clientId: String(env.TELEGRAM_OIDC_CLIENT_ID), clientSecret: String(env.TELEGRAM_OIDC_CLIENT_SECRET), redirectUri: origin + PREFIX + 'callback' };
}
function headersFor(request, cfg) {
  const headers = new Headers({ 'Cache-Control': 'no-store', 'Pragma': 'no-cache', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Vary': 'Origin' });
  if (cfg?.origins.includes(request.headers.get('Origin'))) {
    headers.set('Access-Control-Allow-Origin', request.headers.get('Origin'));
    headers.set('Access-Control-Allow-Credentials', 'true');
    headers.set('Access-Control-Allow-Headers', 'Content-Type, X-Moonboys-CSRF');
    headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  }
  return headers;
}
function reply(headers, data, status = 200) {
  headers.set('Content-Type', 'application/json');
  return new Response(JSON.stringify(data), { status, headers });
}
const TAG_DIGGER_BOARD = 'https://waxpblockchain.com/games/tag-digger/leaderboard.html';

function tagDiggerScore(value) {
  return /^[1-9][0-9]{0,9}$/.test(value || '') && Number(value) <= 1_000_000_000
    ? Number(value) : null;
}

function tagDiggerRedirect(headers, result) {
  const destination = new URL(TAG_DIGGER_BOARD);
  destination.searchParams.set('telegram', result);
  headers.set('Location', destination.href);
  return new Response(null, { status: 303, headers });
}

function tagDiggerConfirmation(headers, score, csrf) {
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Content-Security-Policy', "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Confirm Tag Digger score</title><main><h1>Post your Tag Digger score?</h1>
    <p>${score.toLocaleString('en-GB')} points will be submitted to the WAXP leaderboard.</p>
    <form method="post" action="${PREFIX}tag-digger-score">
      <input type="hidden" name="score" value="${score}">
      <input type="hidden" name="csrf" value="${csrf}">
      <button type="submit">Confirm score</button>
    </form><p><a href="${TAG_DIGGER_BOARD}">Return to WAXP</a></p></main></html>`, { headers });
}

const failureCategory = Symbol('authFailureCategory');
function fail(code, status = 401, category = code) { throw Object.assign(new Error(code), { status, [failureCategory]: category }); }
// Classify locally; never emit exception text, SQL, provider bodies or identity data.
function diagnosticCategory(error, stage) {
  if (error?.[failureCategory]) return error[failureCategory];
  if (['TimeoutError', 'AbortError'].includes(error?.name)) return 'upstream_timeout';
  const joseCategories = {
    ERR_JWT_EXPIRED: 'id_token_expired', ERR_JWT_CLAIM_VALIDATION_FAILED: 'id_token_claim_invalid',
    ERR_JWS_SIGNATURE_VERIFICATION_FAILED: 'id_token_signature_invalid', ERR_JWKS_TIMEOUT: 'jwks_timeout',
    ERR_JWKS_NO_MATCHING_KEY: 'jwks_key_missing', ERR_JWS_INVALID: 'id_token_malformed',
    ERR_JWT_INVALID: 'id_token_malformed', ERR_JOSE_ALG_NOT_ALLOWED: 'id_token_algorithm_invalid',
  };
  if (Object.hasOwn(joseCategories, error?.code)) return joseCategories[error.code];
  if (stage.startsWith('d1_')) {
    const message = String(error?.message || '') + ' ' + String(error?.cause?.message || '');
    if (/no such (table|column)|has no column named/i.test(message)) return 'd1_schema_missing';
    if (/FOREIGN KEY constraint/i.test(message)) return 'd1_foreign_key';
    if (/UNIQUE constraint/i.test(message)) return 'd1_unique_constraint';
    if (/NOT NULL constraint/i.test(message)) return 'd1_not_null_constraint';
    return 'd1_operation_failed';
  }
  if (stage === 'provider_exchange') return 'provider_transport_or_response';
  if (stage === 'id_token_verification') return 'id_token_verification_failed';
  return 'unexpected_failure';
}
function requireWrites(results, count) {
  if (!Array.isArray(results) || results.length !== count || results.some(result => result?.success !== true)) fail('website_login_unavailable', 503, 'd1_batch_unconfirmed');
}

export async function validateTelegramIdToken(token, cfg, nonce, fetchImpl = fetch) {
  if (typeof token !== 'string' || token.length > 16384) fail('invalid_id_token');
  let jwks = jwksByFetch.get(fetchImpl);
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(ISSUER + '/.well-known/jwks.json'), { [customFetch]: fetchImpl, timeoutDuration: 5000 });
    jwksByFetch.set(fetchImpl, jwks);
  }
  const { payload } = await jwtVerify(token, jwks, {
    issuer: ISSUER, audience: cfg.clientId, algorithms: ['RS256'],
    requiredClaims: ['sub', 'iat', 'exp', 'nonce', 'id'], maxTokenAge: '10m', clockTolerance: 30,
  });
  if (payload.aud !== cfg.clientId || payload.nonce !== nonce || typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 255) fail('invalid_id_token');
  if (payload.exp <= nowSeconds() || payload.iat > nowSeconds() + 30) fail('invalid_id_token');
  // OIDC subject and Bot API numeric user ID are different identifiers.
  if (typeof payload.id === 'number' && !Number.isSafeInteger(payload.id)) fail('invalid_telegram_id');
  const id = String(payload.id);
  if (!/^[1-9]\d{0,19}$/.test(id)) fail('invalid_telegram_id');
  return { id, subject: payload.sub, username: typeof payload.preferred_username === 'string' ? payload.preferred_username.slice(0, 64) : null,
    first_name: typeof payload.given_name === 'string' ? payload.given_name.slice(0, 128) : typeof payload.name === 'string' ? payload.name.slice(0, 128) : null,
    last_name: typeof payload.family_name === 'string' ? payload.family_name.slice(0, 128) : null };
}

async function readSession(request, env, allowExpired = false) {
  const secret = cookie(request, SESSION_COOKIE);
  if (!secret) return null;
  const sessionHash = await authDigest(secret);
  return env.DB.prepare(`SELECT s.*, u.username, u.first_name, u.last_name
    FROM telegram_website_sessions s JOIN telegram_users u ON u.telegram_id = s.telegram_id
    WHERE s.session_hash = ? ${allowExpired ? '' : 'AND s.revoked_at IS NULL AND s.expires_at > ? AND s.last_seen_at > ?'}`)
    .bind(...(allowExpired ? [sessionHash] : [sessionHash, nowSeconds(), nowSeconds() - WEBSITE_IDLE_SECONDS])).first();
}

// The s1_ namespace survives older clients that copy only id/hash/auth_date.
// These are opaque, five-minute credentials, never Telegram HMAC payloads.
export function isWebsiteCredential(auth) { return typeof auth?.hash === 'string' && auth.hash.startsWith('s1_'); }
export async function verifyWebsiteCredential(auth, env, claimedId) {
  if (!isWebsiteCredential(auth)) return null;
  if (!/^s1_[A-Za-z0-9_-]{43}$/.test(auth.hash) || !env.DB) return { error: 'website_session_invalid', status: 401 };
  try {
    const row = await env.DB.prepare(`SELECT s.telegram_id, u.username, u.first_name, u.last_name, a.is_blocked
      FROM telegram_website_credentials c JOIN telegram_website_sessions s ON s.session_hash = c.session_hash
      JOIN telegram_users u ON u.telegram_id = s.telegram_id
      LEFT JOIN telegram_anticheat_state a ON a.telegram_id = s.telegram_id
      WHERE c.token_hash = ? AND c.expires_at > ? AND s.revoked_at IS NULL AND s.expires_at > ? AND s.last_seen_at > ?`)
      .bind(await authDigest(auth.hash), nowSeconds(), nowSeconds(), nowSeconds() - WEBSITE_IDLE_SECONDS).first();
    if (!row) return { error: 'website_session_expired', status: 401 };
    if (String(auth.id) !== row.telegram_id || (claimedId != null && String(claimedId) !== row.telegram_id)) return { error: 'telegram_id_mismatch', status: 403 };
    if (Number(row.is_blocked) === 1) return { error: 'account_blocked', status: 403 };
    return { telegramId: row.telegram_id, authPayload: auth, user: { id: row.telegram_id, username: row.username, first_name: row.first_name, last_name: row.last_name } };
  } catch { return { error: 'website_session_unavailable', status: 503 }; }
}

async function issueCredential(env, session, csrf, headers, renew = false) {
  const now = nowSeconds();
  const hash = 's1_' + randomToken();
  // Guard every renewal against concurrent logout, idle expiry and absolute expiry.
  const results = await env.DB.batch([
    env.DB.prepare(`DELETE FROM telegram_website_credentials WHERE expires_at <= ?`).bind(now),
    env.DB.prepare(`UPDATE telegram_website_sessions SET last_seen_at = MAX(last_seen_at, ?)
      WHERE session_hash = ? AND revoked_at IS NULL AND expires_at > ? AND last_seen_at > ?`)
      .bind(renew ? now : session.last_seen_at, session.session_hash, now, now - WEBSITE_IDLE_SECONDS),
    env.DB.prepare(`INSERT INTO telegram_website_credentials (token_hash, session_hash, expires_at)
      SELECT ?, session_hash, ? FROM telegram_website_sessions
      WHERE session_hash = ? AND revoked_at IS NULL AND expires_at > ? AND last_seen_at > ?`)
      .bind(await authDigest(hash), Math.min(now + WEBSITE_ACCESS_SECONDS, session.expires_at), session.session_hash, now, now - WEBSITE_IDLE_SECONDS),
  ]);
  requireWrites(results, 3);
  if (results[2]?.meta?.changes !== 1) fail('website_session_expired');
  return websiteCredentialReply(session, csrf, headers, hash, now);
}

function websiteCredentialReply(session, csrf, headers, hash, now, source = 'telegram_oidc') {
  return reply(headers, { ok: true, linked: true, source, telegram_id: session.telegram_id,
    display_name: session.first_name || session.username || 'Telegram player', csrf_token: csrf,
    telegram_auth: { id: session.telegram_id, first_name: session.first_name, last_name: session.last_name, username: session.username,
      auth_date: now, hash, expires_at: Math.min(now + WEBSITE_ACCESS_SECONDS, session.expires_at) },
    session_expires_at: session.expires_at });
}

export async function handleTelegramWebsiteAuth(request, env, fetchImpl = fetch) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(PREFIX)) return null;
  const cfg = config(env);
  const headers = headersFor(request, cfg);
  const action = url.pathname.slice(PREFIX.length);
  // A random request ID correlates stages without deriving any identifier from state or cookies.
  const diagnostic = ['start', 'callback'].includes(action) && request.method === 'GET';
  const requestId = diagnostic ? crypto.randomUUID() : null;
  let stage = 'configuration';
  let providerStatus;
  let tagDiggerFlow = false;
  const event = (outcome, category = null) => {
    if (diagnostic) console.info(JSON.stringify({ event: 'telegram_website_auth', request_id: requestId,
      action, stage, outcome, ...(category ? { category } : {}),
      ...(stage === 'provider_exchange' && Number.isInteger(providerStatus) ? { provider_http_status: providerStatus } : {}) }));
  };
  if (diagnostic) headers.set('X-Moonboys-Auth-Request-Id', requestId);
  event('received');
  if (!cfg || url.origin !== cfg.origin) { event('failed', 'website_login_not_configured'); return reply(headers, { error: 'website_login_not_configured' }, 503); }
  const logoutRequest = action === 'logout' && (request.method === 'GET' || request.method === 'POST');
  try {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (action === 'capabilities' && request.method === 'GET') {
      if (!cfg.origins.includes(request.headers.get('Origin'))) fail('website_origin_required', 403);
      return reply(headers, { ok: true, enabled: cfg.enabled });
    }
    if ((!cfg.enabled && !logoutRequest) || !env.DB) { event('failed', 'website_login_not_configured'); return reply(headers, { error: 'website_login_not_configured' }, 503); }
    if (action.startsWith('tag-digger/')) {
      return await handleTagDigger(request, env, action.slice('tag-digger/'.length), nowSeconds(), authDigest, headers);
    }
    if (action === 'tag-digger-score' && request.method === 'POST') {
      if (request.headers.get('Origin') !== cfg.origin) fail('website_origin_required', 403);
      if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/x-www-form-urlencoded') fail('invalid_request', 400);
      tagDiggerFlow = true;
      const session = await readSession(request, env);
      if (!session) fail('website_session_expired');
      if (Number(request.headers.get('Content-Length') || 0) > 1024) fail('invalid_request', 400);
      const body = await request.text();
      if (body.length > 1024) fail('invalid_request', 400);
      const form = new URLSearchParams(body);
      const score = tagDiggerScore(form.get('score'));
      const csrf = form.get('csrf');
      if (!score || !csrf || await authDigest(csrf) !== session.csrf_hash) fail('csrf_verification_failed', 403);
      const ac = await env.DB.prepare('SELECT is_blocked FROM telegram_anticheat_state WHERE telegram_id = ?').bind(session.telegram_id).first();
      if (Number(ac?.is_blocked) === 1) fail('account_blocked', 403);

      const credential = await (await issueCredential(env, session, csrf, new Headers())).json();
      const result = await fetchImpl('https://moonboys-leaderboard.sercullen.workers.dev', {
        method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ game: 'tag-digger', score, telegram_auth: credential.telegram_auth }),
      });
      if (result.status >= 300 && result.status < 400) fail('tag_digger_score_failed', 502);
      const payload = await result.json();
      if (payload?.error === 'account_blocked') fail('account_blocked', 403);
      if (!result.ok || payload?.accepted !== true) fail('tag_digger_score_failed', 502);
      return tagDiggerRedirect(headers, 'score_posted');
    }
    if (action === 'mini-app-session' && request.method === 'POST') {
      if (!cfg.origins.includes(request.headers.get('Origin'))) fail('website_origin_required', 403);
      if (!env.TELEGRAM_BOT_TOKEN) fail('website_login_not_configured', 503);
      if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') || '')) fail('invalid_request', 400);
      if (Number(request.headers.get('Content-Length') || 0) > 10000) fail('invalid_request', 400);
      // Enforce the actual bytes consumed, even when Content-Length is absent
      // or forged. Reject oversized bodies before parsing JSON.
      let payload;
      try {
        if (!request.body) fail('invalid_request', 400);
        const reader = request.body.getReader();
        const chunks = [];
        let total = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > 10000) {
            await reader.cancel().catch(() => {});
            fail('invalid_request', 400);
          }
          chunks.push(value);
        }
        const bytes = new Uint8Array(total);
        let offset = 0;
        for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
        payload = JSON.parse(new TextDecoder().decode(bytes));
      } catch (error) {
        if (error?.status) throw error;
        fail('invalid_request', 400);
      }
      if (typeof payload?.init_data !== 'string' || payload.init_data.length > 8192) fail('mini_app_auth_required');
      // Always verify Telegram's HMAC and signed identity before trusting a
      // cookie. An existing valid cookie can revalidate the SAME identity for
      // the inherited Mini App launch's one-hour lifetime, but a NEW session
      // can only be issued from a fresh five-minute proof.
      const current = await readSession(request, env);
      const verified = await verifyTelegramMiniAppInitData(payload.init_data, env.TELEGRAM_BOT_TOKEN, {
        max_age_seconds: current ? 3600 : 300,
      });
      if (!verified.ok) fail(verified.reason);
      if (current && String(current.telegram_id) !== verified.telegramId) fail('logout_before_switching_accounts', 409);
      const blocked = await env.DB.prepare('SELECT is_blocked FROM telegram_anticheat_state WHERE telegram_id = ?').bind(verified.telegramId).first();
      if (Number(blocked?.is_blocked) === 1) fail('account_blocked', 403);
      if (current) {
        // Idempotent same-account restore: do not consume a previously used
        // signature or rotate a working cookie. Return server-verified proof.
        const csrf = await authDigest('csrf:' + cookie(request, SESSION_COOKIE));
        return await issueCredential(env, current, csrf, headers);
      }
      const now = nowSeconds(), secret = randomToken(), sessionHash = await authDigest(secret), csrf = await authDigest('csrf:' + secret);
      const accessHash = 's1_' + randomToken();
      // The verifier accepts uppercase hex, so the replay key MUST be canonical.
      const normalizedHash = new URLSearchParams(payload.init_data).get('hash').toLowerCase();
      const replayKey = await authDigest('miniapp:' + normalizedHash);
      // A signature remains acceptable at auth_date+300 (inclusive), even
      // when auth_date was issued up to 300 seconds in the future.
      const expiresAt = verified.authDate + 301;
      // D1 batch is atomic: duplicate proof or any write failure aborts
      // issuance. Do not set a cookie before confirmed writes.
      //
      // On a replay, the batch rolls back. Inspect only the canonical proof
      // hash after failure so clients receive a *terminal* response instead
      // of retrying identical immutable initData forever after a reload.
      // Unrelated database failures must still return the sanitized 503.
      try {
        const results = await env.DB.batch([
        // The Mini App login path may never visit /website/start (OAuth).
        // Reclaim expired/idle sessions here too, in the same atomic batch.
        // Foreign-key cascades also retire their website credentials.
        env.DB.prepare('DELETE FROM telegram_website_sessions WHERE expires_at <= ? OR last_seen_at <= ?')
          .bind(now, now - WEBSITE_IDLE_SECONDS),
        env.DB.prepare('DELETE FROM telegram_mini_app_login_replay WHERE expires_at <= ?').bind(now),
        env.DB.prepare('INSERT INTO telegram_mini_app_login_replay (proof_hash, expires_at) VALUES (?, ?)').bind(replayKey, expiresAt),
        env.DB.prepare(`INSERT INTO telegram_users (telegram_id, username, first_name, last_name) VALUES (?, ?, ?, ?)
          ON CONFLICT(telegram_id) DO UPDATE SET username = excluded.username, first_name = excluded.first_name, last_name = excluded.last_name, updated_at = CURRENT_TIMESTAMP`)
          .bind(verified.telegramId, verified.user.username, verified.user.first_name, verified.user.last_name),
        env.DB.prepare("INSERT INTO telegram_activity_log (telegram_id, action, metadata) VALUES (?, 'link_confirmed', ?)")
          .bind(verified.telegramId, JSON.stringify({ source: 'telegram_mini_app' })),
        env.DB.prepare(`INSERT INTO telegram_website_sessions (session_hash, telegram_id, csrf_hash, created_at, last_seen_at, expires_at)
          VALUES (?, ?, ?, ?, ?, ?)`)
          .bind(sessionHash, verified.telegramId, await authDigest(csrf), now, now, now + WEBSITE_SESSION_SECONDS),
        // The five-minute credential is committed in the SAME atomic D1
        // batch as replay consumption and session issuance. If any step
        // fails, retrying the signed launch is still possible.
        env.DB.prepare('INSERT INTO telegram_website_credentials (token_hash, session_hash, expires_at) VALUES (?, ?, ?)')
          .bind(await authDigest(accessHash), sessionHash, now + WEBSITE_ACCESS_SECONDS),
      ]);
        requireWrites(results, 7);
        if (results[2]?.meta?.changes !== 1 || results[4]?.meta?.changes !== 1 || results[5]?.meta?.changes !== 1 || results[6]?.meta?.changes !== 1) {
          fail('website_login_unavailable', 503, 'd1_batch_unconfirmed');
        }
      } catch (error) {
        let alreadyConsumed = false;
        try {
          const existing = await env.DB.prepare('SELECT 1 FROM telegram_mini_app_login_replay WHERE proof_hash = ? AND expires_at > ?')
            .bind(replayKey, now).first();
          alreadyConsumed = !!existing;
        } catch {
          // If replay lookup itself fails, preserve the original sanitized
          // database error rather than guessing that the proof was consumed.
        }
        if (alreadyConsumed) fail('mini_app_auth_replayed');
        throw error;
      }
      headers.append('Set-Cookie', setCookie(SESSION_COOKIE, secret, WEBSITE_SESSION_SECONDS));
      // Returning the credential does NOT execute a second DB batch.
      return websiteCredentialReply({
        session_hash: sessionHash, telegram_id: verified.telegramId,
        username: verified.user.username, first_name: verified.user.first_name,
        last_name: verified.user.last_name, last_seen_at: now,
        expires_at: now + WEBSITE_SESSION_SECONDS,
      }, csrf, headers, accessHash, now, 'telegram_mini_app');
    }
    if (action === 'start' && request.method === 'GET') {
      stage = 'return_url_validation';
      let returnUrl;
      if (url.searchParams.get('tag_digger') === '1') {
        tagDiggerFlow = true;
        returnUrl = new URL(TAG_DIGGER_BOARD);
        const challenge = url.searchParams.get('waxp_challenge');
        if (challenge !== null) {
          if (!tagDiggerChallenge(challenge)) fail('invalid_request', 400);
          returnUrl.searchParams.set('waxp_challenge', challenge);
        }
        const score = url.searchParams.get('score');
        if (score !== null) {
          if (!tagDiggerScore(score)) fail('invalid_request', 400);
          returnUrl.searchParams.set('score', score);
        }
      } else {
        try { returnUrl = new URL(url.searchParams.get('return_to') || cfg.origins[0] + '/gkniftyheads-incubator.html'); }
        catch { fail('invalid_return_url', 400); }
        if (!cfg.origins.includes(returnUrl.origin) || returnUrl.username || returnUrl.password) fail('invalid_return_url', 400);
      }
      // Never carry browser credentials into the stored return URL.
      returnUrl.hash = '';
      ['code', 'state', 'token', 'telegram_auth', 'auth_evidence'].forEach(key => returnUrl.searchParams.delete(key));
      const state = randomToken(), browser = randomToken(), verifier = randomToken(), nonce = randomToken();
      stage = 'd1_previous_session_lookup';
      const session = await readSession(request, env);
      stage = 'd1_transaction_creation';
      const results = await env.DB.batch([
        env.DB.prepare('DELETE FROM telegram_login_transactions WHERE expires_at <= ?').bind(nowSeconds()),
        env.DB.prepare('DELETE FROM telegram_website_sessions WHERE expires_at <= ? OR last_seen_at <= ?').bind(nowSeconds(), nowSeconds() - WEBSITE_IDLE_SECONDS),
        env.DB.prepare(`INSERT INTO telegram_login_transactions (state_hash, browser_hash, verifier, nonce, return_url, expected_telegram_id, previous_session_hash, expires_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(await authDigest(state), await authDigest(browser), verifier, nonce, returnUrl.href, session?.telegram_id || null, session?.session_hash || null, nowSeconds() + LOGIN_SECONDS),
      ]);
      requireWrites(results, 3);
      event('completed');
      stage = 'authorization_redirect';
      const auth = new URL(ISSUER + '/auth');
      auth.search = new URLSearchParams({ client_id: cfg.clientId, redirect_uri: cfg.redirectUri, response_type: 'code', scope: 'openid profile',
        state, nonce, code_challenge: await authDigest(verifier), code_challenge_method: 'S256' }).toString();
      headers.set('Location', auth.href);
      headers.append('Set-Cookie', setCookie(LOGIN_COOKIE, browser, LOGIN_SECONDS, 'Lax'));
      event('completed');
      return new Response(null, { status: 302, headers });
    }
    if (action === 'callback' && request.method === 'GET') {
      stage = 'callback_validation';
      const state = url.searchParams.get('state'), code = url.searchParams.get('code'), browser = cookie(request, LOGIN_COOKIE);
      headers.append('Set-Cookie', setCookie(LOGIN_COOKIE, '', 0, 'Lax'));
      if (!browser) fail('invalid_login_callback', 401, 'login_cookie_missing_or_invalid');
      if (!/^[A-Za-z0-9_-]{43}$/.test(state || '') || !code || code.length > 4096 ||
        url.searchParams.getAll('state').length !== 1 || url.searchParams.getAll('code').length !== 1 || url.searchParams.has('error')) fail('invalid_login_callback');
      // Atomic consumption before the token exchange prevents concurrent/replayed callbacks.
      event('completed');
      stage = 'd1_transaction_consumption';
      const tx = await env.DB.prepare(`DELETE FROM telegram_login_transactions
        WHERE state_hash = ? AND browser_hash = ? AND expires_at > ? RETURNING *`)
        .bind(await authDigest(state), await authDigest(browser), nowSeconds()).first();
      if (!tx) fail('login_expired_or_replayed');
      const returnTo = new URL(tx.return_url);
      tagDiggerFlow = returnTo.origin + returnTo.pathname === TAG_DIGGER_BOARD;
      event('completed');
      stage = 'provider_exchange';
      // Workers fetch rejects redirect: 'error'; manual redirects fail the response.ok check.
      const response = await fetchImpl(ISSUER + '/token', { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10000),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Authorization': 'Basic ' + btoa(cfg.clientId + ':' + cfg.clientSecret) },
        body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: cfg.redirectUri, client_id: cfg.clientId, code_verifier: tx.verifier }) });
      providerStatus = response.status;
      if (!response.ok) fail('telegram_token_exchange_failed');
      const tokens = await response.json();
      // Telegram can report OAuth errors with HTTP 200 and no id_token.
      if (typeof tokens?.id_token !== 'string') fail('telegram_token_exchange_failed');
      event('completed');
      stage = 'id_token_verification';
      const identity = await validateTelegramIdToken(tokens.id_token, cfg, tx.nonce, fetchImpl);
      event('completed');
      stage = 'account_resolution';
      if (tx.expected_telegram_id && tx.expected_telegram_id !== identity.id) fail('logout_before_switching_accounts', 409);
      stage = 'd1_identity_binding_lookup';
      const binding = await env.DB.prepare(`SELECT subject, telegram_id FROM telegram_oidc_accounts
        WHERE issuer = ? AND client_id = ? AND (subject = ? OR telegram_id = ?)`)
        .bind(ISSUER, cfg.clientId, identity.subject, identity.id).first();
      if (binding && (binding.subject !== identity.subject || binding.telegram_id !== identity.id)) fail('telegram_identity_conflict', 409);
      event('completed');
      stage = 'd1_account_status_lookup';
      const ac = await env.DB.prepare('SELECT is_blocked FROM telegram_anticheat_state WHERE telegram_id = ?').bind(identity.id).first();
      if (Number(ac?.is_blocked) === 1) fail('account_blocked', 403);
      event('completed');
      stage = 'd1_account_session_creation';
      const secret = randomToken(), sessionHash = await authDigest(secret), csrf = await authDigest('csrf:' + secret), now = nowSeconds();
      const ownsBinding = `EXISTS (SELECT 1 FROM telegram_oidc_accounts WHERE issuer = ? AND client_id = ? AND subject = ? AND telegram_id = ?)`;
      const bindingArgs = [ISSUER, cfg.clientId, identity.subject, identity.id];
      const results = await env.DB.batch([
        env.DB.prepare(`INSERT INTO telegram_oidc_accounts (issuer, client_id, subject, telegram_id, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`).bind(...bindingArgs, now),
        env.DB.prepare(`INSERT INTO telegram_users (telegram_id, username, first_name, last_name)
          SELECT ?, ?, ?, ? WHERE ${ownsBinding}
          ON CONFLICT(telegram_id) DO UPDATE SET username = excluded.username, first_name = excluded.first_name, last_name = excluded.last_name, updated_at = CURRENT_TIMESTAMP`)
          .bind(identity.id, identity.username, identity.first_name, identity.last_name, ...bindingArgs),
        env.DB.prepare(`INSERT INTO telegram_activity_log (telegram_id, action, metadata)
          SELECT ?, 'link_confirmed', ? WHERE ${ownsBinding}`)
          .bind(identity.id, JSON.stringify({ source: 'telegram_oidc' }), ...bindingArgs),
        env.DB.prepare(`INSERT INTO telegram_website_sessions (session_hash, telegram_id, csrf_hash, created_at, last_seen_at, expires_at)
          SELECT ?, ?, ?, ?, ?, ? WHERE ${ownsBinding}
          AND NOT EXISTS (SELECT 1 FROM telegram_anticheat_state WHERE telegram_id = ? AND is_blocked = 1)`)
          .bind(sessionHash, identity.id, await authDigest(csrf), now, now, now + WEBSITE_SESSION_SECONDS, ...bindingArgs, identity.id),
      ]);
      requireWrites(results, 4);
      if (results[3]?.meta?.changes !== 1) fail('telegram_identity_conflict', 409);
      event('completed');
      stage = 'd1_previous_session_revocation';
      // Strict session cookies do not accompany the cross-site Telegram callback.
      // Revoke only the verified session captured in this browser-bound transaction.
      if (tx.previous_session_hash) requireWrites([await env.DB.prepare('UPDATE telegram_website_sessions SET revoked_at = ? WHERE session_hash = ?').bind(now, tx.previous_session_hash).run()], 1);
      event('completed');
      stage = 'session_redirect';
      headers.append('Set-Cookie', setCookie(SESSION_COOKIE, secret, WEBSITE_SESSION_SECONDS));
      event('completed');
      if (tagDiggerFlow) {
        const challenge = returnTo.searchParams.get('waxp_challenge');
        if (tagDiggerChallenge(challenge)) {
          const handoff = await issueTagDiggerHandoff(env.DB, identity.id, challenge, now, authDigest);
          const destination = new URL('/games/tag-digger/api/finish', TAG_DIGGER_BOARD);
          destination.searchParams.set('code', handoff);
          headers.set('Location', destination.href);
          return new Response(null, { status: 303, headers });
        }
        const score = tagDiggerScore(returnTo.searchParams.get('score'));
        return score ? tagDiggerConfirmation(headers, score, csrf) : tagDiggerRedirect(headers, 'signed_in');
      }
      headers.set('Location', tx.return_url);
      return new Response(null, { status: 303, headers });
    }
    if (!cfg.origins.includes(request.headers.get('Origin'))) fail('website_origin_required', 403);
    const session = await readSession(request, env, action === 'logout');
    if (action === 'logout' && request.method === 'GET') {
      // Revocation preparation issues no session or access credential. It stays
      // available during rollback so a reloaded tab can obtain its CSRF token.
      return reply(headers, { ok: true, csrf_token: session ? await authDigest('csrf:' + cookie(request, SESSION_COOKIE)) : null });
    }
    if (!session) {
      headers.append('Set-Cookie', setCookie(SESSION_COOKIE, '', 0));
      if (action === 'logout' && request.method === 'POST') return reply(headers, { ok: true });
      fail('website_session_expired');
    }
    const ac = await env.DB.prepare('SELECT is_blocked FROM telegram_anticheat_state WHERE telegram_id = ?').bind(session.telegram_id).first();
    if (Number(ac?.is_blocked) === 1 && action !== 'logout') {
      requireWrites([await env.DB.prepare('UPDATE telegram_website_sessions SET revoked_at = ? WHERE session_hash = ?').bind(nowSeconds(), session.session_hash).run()], 1);
      headers.append('Set-Cookie', setCookie(SESSION_COOKIE, '', 0));
      fail('account_blocked', 403);
    }
    if (action === 'session' && request.method === 'GET') {
      // Bootstrap does not extend idle life. Renewal requires the returned CSRF secret.
      const csrf = await authDigest('csrf:' + cookie(request, SESSION_COOKIE));
      return await issueCredential(env, session, csrf, headers);
    }
    if ((action === 'renew' || action === 'logout') && request.method === 'POST') {
      const csrf = request.headers.get('X-Moonboys-CSRF') || '';
      if (!csrf || await authDigest(csrf) !== session.csrf_hash) fail('csrf_verification_failed', 403);
      if (action === 'logout') {
        requireWrites([await env.DB.prepare('UPDATE telegram_website_sessions SET revoked_at = ? WHERE session_hash = ?').bind(nowSeconds(), session.session_hash).run()], 1);
        headers.append('Set-Cookie', setCookie(SESSION_COOKIE, '', 0));
        return reply(headers, { ok: true });
      }
      return await issueCredential(env, session, csrf, headers, true);
    }
    return reply(headers, { error: 'not_found' }, 404);
  } catch (error) {
    event('failed', diagnosticCategory(error, stage));
    // Never emit provider tokens, authorization codes, cookie values or SQL errors.
    if (tagDiggerFlow) {
      const result = error.message === 'account_blocked' ? 'account_blocked'
        : error.message === 'website_session_expired' ? 'session_expired'
        : action === 'tag-digger-score' ? 'score_failed' : 'sign_in_failed';
      return tagDiggerRedirect(headers, result);
    }
    return reply(headers, { error: error.status ? error.message : 'website_login_unavailable' }, error.status || 503);
  }
}
