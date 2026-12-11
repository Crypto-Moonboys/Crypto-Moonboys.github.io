import { readBoundedJson } from '../shared/read-bounded-json.mjs';

const PREFIX = '/telegram-pets/device';
const START = PREFIX + '/pair/start';
const STATUS = PREFIX + '/pair/status';
const APPROVE = PREFIX + '/pair/approve';
const DEVICES = PREFIX + '/devices';
const ACCOUNT_ACCESS = PREFIX + '/account-access';
const REVOKE = PREFIX + '/revoke';
const UNLINK = PREFIX + '/unlink';
const PAIR_TTL_SECONDS = 300;
const MAX_DEVICES_PER_ACCOUNT = 8;
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const PAIR_CODE = /^[2-9A-HJ-NP-Z]{8}$/;
const DEVICE_TOKEN = /^Bearer (mps3_[a-f0-9]{64})$/i;
const DEVICE_ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const IP_LIMITS = new Map([
  [START, 8], [STATUS, 120], [APPROVE, 12], [DEVICES, 60], [REVOKE, 20], [UNLINK, 20],
  [ACCOUNT_ACCESS, 20],
]);

export function isMoonpetDevicePairingPath(path) {
  return IP_LIMITS.has(path);
}

function hex(bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function digest(value) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));
}

function normalizePairCode(value) {
  if (typeof value !== 'string' || value.length > 20) return null;
  const normalized = value.toUpperCase().replace(/[ -]/g, '');
  return PAIR_CODE.test(normalized) ? normalized : null;
}

function deviceUnauthorized() {
  return { ok: false, status: 401, error: 'device_unauthorized' };
}

async function findDevice(request, db) {
  const token = request.headers.get('Authorization')?.match(DEVICE_TOKEN)?.[1];
  if (!token) return null;
  return db.prepare(`
    SELECT device_id, telegram_id, pair_expires_at, account_access
    FROM moonpet_devices WHERE token_hash = ?
  `).bind(await digest(token)).first();
}

export async function authenticateMoonpetDevice(request, env) {
  try {
    const device = await findDevice(request, env.DB);
    if (!device?.telegram_id) return deviceUnauthorized();
    return {
      ok: true,
      telegramId: String(device.telegram_id),
      deviceId: device.device_id,
      accountAccess: device.account_access === 1,
    };
  } catch {
    return { ok: false, status: 503, error: 'device_pairing_unavailable' };
  }
}

async function startPairing(db) {
  const now = Date.now();
  const expires = now + PAIR_TTL_SECONDS * 1000;
  // Only remove abandoned, unclaimed codes. The limit bounds cleanup per request.
  const cleanup = await db.prepare(`
    DELETE FROM moonpet_devices WHERE device_id IN (
      SELECT device_id FROM moonpet_devices
      WHERE telegram_id IS NULL AND pair_expires_at <= ? ORDER BY pair_expires_at LIMIT 32
    )
  `).bind(now).run();
  if (!cleanup.success) throw new Error('Pairing cleanup failed');

  const token = 'mps3_' + hex(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = await digest(token);
  for (let attempt = 0; attempt < 3; attempt++) {
    const random = crypto.getRandomValues(new Uint8Array(8));
    const code = Array.from(random, byte => CODE_ALPHABET[byte & 31]).join('');
    const inserted = await db.prepare(`
      INSERT INTO moonpet_devices (device_id, token_hash, pair_code_hash, created_at, pair_expires_at)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT (pair_code_hash) DO NOTHING
      RETURNING device_id
    `).bind(crypto.randomUUID(), tokenHash, await digest(code), now, expires).first();
    if (inserted) return { ok: true, device_token: token, code, expires_in: PAIR_TTL_SECONDS };
  }
  throw new Error('Could not reserve a unique pairing code');
}

export async function handleMoonpetDevicePairing(request, env, path, cors, options) {
  const headers = { ...cors, 'Cache-Control': 'no-store' };
  const respond = (payload, status = 200, extraHeaders) =>
    Response.json(payload, { status, headers: { ...headers, ...extraHeaders } });
  if (request.headers.has('Origin') && !cors['Access-Control-Allow-Origin']) {
    return respond({ error: 'origin_not_allowed' }, 403);
  }
  if (request.method !== 'POST') return respond({ error: 'method_not_allowed' }, 405, { Allow: 'POST, OPTIONS' });
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return respond({ error: 'invalid_content_type' }, 415);
  }

  try {
    const limited = await options.limitIp(request, headers, path, IP_LIMITS.get(path));
    if (limited) return limited;
    const body = await readBoundedJson(request, 16_384);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return respond({ error: 'invalid_request' }, 400);
    }

    const db = env.DB;
    if (path === START) return respond(await startPairing(db));

    if (path === STATUS || path === UNLINK) {
      const device = await findDevice(request, db);
      if (!device || (!device.telegram_id && device.pair_expires_at <= Date.now())) {
        return respond({ error: 'device_unauthorized' }, 401);
      }
      if (path === STATUS) {
        return respond(device.telegram_id
          ? { ok: true, status: 'paired', account_access: device.account_access === 1 }
          : { ok: true, status: 'pending' });
      }
      const removed = await db.prepare('DELETE FROM moonpet_devices WHERE device_id = ?').bind(device.device_id).run();
      if (!removed.success) throw new Error('Device unlink failed');
      return respond({ ok: true });
    }

    // Phone-side routes accept the existing signed Telegram proof. A device
    // credential has no access to the user's device list or pairing controls.
    const verified = await options.authenticate(body, env);
    if (!verified?.ok || !verified.telegramId) {
      return respond({ error: verified?.error || 'mini app auth required' }, verified?.status || 401);
    }
    const owner = String(verified.telegramId);
    if (body.telegram_id != null && String(body.telegram_id) !== owner) {
      return respond({ error: 'telegram_id_mismatch' }, 403);
    }
    const ownerLimited = await options.limitOwner(request, headers, path, owner, path === APPROVE ? 8 : 30);
    if (ownerLimited) return ownerLimited;

    const hasAccountAccess = Object.hasOwn(body, 'account_access');
    if ((path === ACCOUNT_ACCESS || (path === APPROVE && hasAccountAccess)) && typeof body.account_access !== 'boolean') {
      return respond({ error: 'invalid_account_access' }, 400);
    }
    const accountAccess = body.account_access === true;

    if (path === APPROVE) {
      const code = normalizePairCode(body.code);
      if (!code) return respond({ error: 'invalid_pair_code' }, 400);
      if (!accountAccess) {
        const membership = await options.requireMembership(request, env, owner);
        if (!membership?.ok) return respond({ error: membership?.error || 'telegram_group_membership_unavailable' }, membership?.status || 503);
      }
      const now = Date.now();
      // Consume only one active code. Concurrent approvals cannot change its
      // owner or bypass the number of devices allowed on an account.
      const device = await db.prepare(`
        UPDATE moonpet_devices
        SET telegram_id = ?, paired_at = ?, pair_code_hash = NULL, account_access = ?
        WHERE pair_code_hash = ? AND telegram_id IS NULL AND pair_expires_at > ?
          AND (SELECT COUNT(*) FROM moonpet_devices WHERE telegram_id = ?) < ?
        RETURNING device_id
      `).bind(owner, now, Number(accountAccess), await digest(code), now, owner, MAX_DEVICES_PER_ACCOUNT).first();
      return device ? respond({ ok: true, account_access: accountAccess }) : respond({ error: 'pair_code_unavailable' }, 409);
    }

    if (path === DEVICES) {
      const devices = await db.prepare(`
        SELECT device_id, paired_at, account_access FROM moonpet_devices
        WHERE telegram_id = ? ORDER BY paired_at DESC, device_id LIMIT ?
      `).bind(owner, MAX_DEVICES_PER_ACCOUNT).all();
      if (!devices.success || !Array.isArray(devices.results)) throw new Error('Device listing failed');
      return respond({
        ok: true,
        account_access_supported: true,
        devices: devices.results.map(device => ({ ...device, account_access: device.account_access === 1 })),
      });
    }

    if (typeof body.device_id !== 'string' || !DEVICE_ID.test(body.device_id)) {
      return respond({ error: 'invalid_device_id' }, 400);
    }
    if (path === ACCOUNT_ACCESS) {
      const updated = await db.prepare(`
        UPDATE moonpet_devices SET account_access = ? WHERE device_id = ? AND telegram_id = ? RETURNING device_id
      `).bind(Number(accountAccess), body.device_id, owner).first();
      return updated ? respond({ ok: true, account_access: accountAccess }) : respond({ error: 'device_not_found' }, 404);
    }
    const revoked = await db.prepare(`
      DELETE FROM moonpet_devices WHERE device_id = ? AND telegram_id = ? RETURNING device_id
    `).bind(body.device_id, owner).first();
    return revoked ? respond({ ok: true }) : respond({ error: 'device_not_found' }, 404);
  } catch {
    return respond({ error: 'device_pairing_unavailable' }, 503);
  }
}
