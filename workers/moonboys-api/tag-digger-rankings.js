import { handleCrewAction, readCrewBoard } from './tag-digger-crews.js';

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const RUN_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DAY = 86400;
const SESSION_SECONDS = DAY;

function token() {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

export function tagDiggerChallenge(value) { return TOKEN_RE.test(value || ''); }

export async function issueTagDiggerHandoff(db, telegramId, challenge, now, digest) {
  const code = token();
  const writes = await db.batch([
    db.prepare('DELETE FROM tag_digger_tokens WHERE expires_at <= ?').bind(now),
    db.prepare('INSERT INTO tag_digger_tokens (token_hash, telegram_id, challenge, expires_at) VALUES (?, ?, ?, ?)')
      .bind(await digest(code), telegramId, challenge, now + 180),
  ]);
  if (writes.some(write => !write.success)) throw new Error('Tag Digger handoff unavailable');
  return code;
}

export function periodStart(period, now) {
  if (period === 'global') return 0;
  const date = new Date(now * 1000);
  const day = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) / 1000;
  if (period === 'day') return day;
  if (period === 'week') return day - ((date.getUTCDay() + 6) % 7) * DAY;
  if (period === 'month') return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1) / 1000;
  return null;
}

async function readBody(request) {
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json' || !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let length = 0;
  let body = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 1024) {
        await reader.cancel();
        return null;
      }
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode());
  } catch {
    return null;
  }
}

async function getSession(request, db, now, digest) {
  const value = request.headers.get('Authorization')?.slice(7);
  if (!request.headers.get('Authorization')?.startsWith('Bearer ') || !tagDiggerChallenge(value)) return null;
  const hash = await digest(value);
  return db.prepare(`
    SELECT t.telegram_id, t.token_hash, COALESCE(a.is_blocked, 0) AS blocked
    FROM tag_digger_tokens t
    LEFT JOIN telegram_anticheat_state a ON a.telegram_id = t.telegram_id
    WHERE t.token_hash = ? AND t.challenge IS NULL AND t.expires_at > ?
  `).bind(hash, now).first();
}

export async function handleTagDigger(request, env, action, now, digest, headers) {
  const db = env.DB;
  headers.set('Content-Type', 'application/json; charset=utf-8');
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (action === 'exchange' && request.method === 'POST') {
    const data = await readBody(request);
    if (!tagDiggerChallenge(data?.code) || !tagDiggerChallenge(data?.verifier)) return json({ error: 'invalid_login' }, 400);
    const row = await db.prepare(`
      DELETE FROM tag_digger_tokens WHERE token_hash = ? AND challenge = ? AND expires_at > ?
      RETURNING telegram_id
    `).bind(await digest(data.code), await digest(data.verifier), now).first();
    if (!row) return json({ error: 'invalid_login' }, 401);
    const key = token();
    const result = await db.prepare(`
      INSERT INTO tag_digger_tokens (token_hash, telegram_id, challenge, expires_at)
      SELECT ?, ?, NULL, ?
      WHERE NOT EXISTS (SELECT 1 FROM telegram_anticheat_state WHERE telegram_id = ? AND is_blocked = 1)
    `).bind(await digest(key), row.telegram_id, now + SESSION_SECONDS, row.telegram_id).run();
    if (!result.success) throw new Error('Tag Digger session unavailable');
    if (result.meta.changes !== 1) return json({ error: 'account_blocked' }, 403);
    return json({ token: key, expiresIn: SESSION_SECONDS });
  }

  if (action === 'crew-directory' && request.method === 'GET') {
    const search = (new URL(request.url).searchParams.get('search') || '').trim().slice(0, 128);
    const { results } = await db.prepare(`
      SELECT id, name FROM tag_digger_crews
      WHERE ? = '' OR instr(lower(name), lower(?)) > 0
      ORDER BY name COLLATE NOCASE, id LIMIT 21
    `).bind(search, search).all();
    return json({ entries: results.slice(0, 20), more: results.length > 20 });
  }

  if (['board', 'crew-board'].includes(action) && request.method === 'GET') {
    const period = new URL(request.url).searchParams.get('period') || 'global';
    const start = periodStart(period, now);
    if (start === null) return json({ error: 'invalid_period' }, 400);
    if (action === 'crew-board') {
      const crewId = new URL(request.url).searchParams.get('crew');
      const board = await readCrewBoard(db, start, crewId);
      return board ? json({ period, ...board }) : json({ error: 'crew_not_found' }, 404);
    }
    const { results } = await db.prepare(`
      SELECT r.telegram_id, COALESCE(NULLIF(u.username, ''), NULLIF(u.first_name, ''), 'Telegram player') AS player,
             MAX(r.score) AS score
      FROM tag_digger_runs r JOIN telegram_users u USING (telegram_id)
      LEFT JOIN telegram_anticheat_state a USING (telegram_id)
      WHERE r.submitted_at >= ? AND COALESCE(a.is_blocked, 0) = 0
      GROUP BY r.telegram_id ORDER BY score DESC, r.telegram_id LIMIT 20
    `).bind(start).all();
    const best = new Map(results.map(row => [row.telegram_id, row]));
    if (period === 'global' && env.TAG_DIGGER_LEGACY_BOARD) {
      const legacy = await env.TAG_DIGGER_LEGACY_BOARD.get('leaderboard:tag-digger', 'json');
      const entries = (Array.isArray(legacy) ? legacy : []).filter(row =>
        /^[1-9][0-9]{0,19}$/.test(String(row?.telegram_id)) && Number.isSafeInteger(row.score) && row.score > 0
      ).slice(0, 50);
      if (entries.length) {
        const ids = entries.map(row => String(row.telegram_id));
        const { results: players } = await db.prepare(`
          WITH legacy_ids(telegram_id) AS (VALUES ${ids.map(() => '(?)').join(',')})
          SELECT legacy_ids.telegram_id, COALESCE(NULLIF(u.username, ''), NULLIF(u.first_name, '')) AS player
          FROM legacy_ids LEFT JOIN telegram_users u USING (telegram_id)
          LEFT JOIN telegram_anticheat_state a USING (telegram_id)
          WHERE COALESCE(a.is_blocked, 0) = 0
        `).bind(...ids).all();
        const names = new Map(players.map(row => [row.telegram_id, row.player]));
        for (const row of entries) {
          const id = String(row.telegram_id);
          const historicalName = typeof row.player === 'string' ? row.player.trim().slice(0, 128) : '';
          const player = names.get(id) || historicalName || 'Telegram player';
          if (names.has(id) && row.score > (best.get(id)?.score ?? 0)) best.set(id, { player, score: row.score });
        }
      }
    }
    const entries = [...best.values()].sort((a, b) => b.score - a.score || a.player.localeCompare(b.player))
      .slice(0, 20).map(({ player, score }) => ({ player, score }));
    return json({ period, entries });
  }

  if (action === 'crew-setup' && request.method === 'GET') {
    return await handleCrewAction({ env, action, request, now, json });
  }

  const method = { session: 'GET', logout: 'POST', score: 'POST',
    'crew-register': 'POST', 'crew-join': 'POST' }[action];
  if (!method || request.method !== method) return json({ error: 'not_found' }, 404);
  const session = await getSession(request, db, now, digest);
  if (!session) return json({ error: 'sign_in_required' }, 401);
  if (action === 'logout') {
    await db.prepare('DELETE FROM tag_digger_tokens WHERE token_hash = ?').bind(session.token_hash).run();
    return json({ ok: true });
  }
  if (Number(session.blocked)) return json({ error: 'account_blocked' }, 403);
  if (action === 'session') {
    const crew = await db.prepare(`
      SELECT c.id, c.name FROM tag_digger_crew_choices s JOIN tag_digger_crews c ON c.id = s.crew_id
      WHERE s.telegram_id = ?
    `).bind(session.telegram_id).first();
    return json({ signedIn: true, crew });
  }

  if (['crew-register', 'crew-join'].includes(action)) {
    const data = request.method === 'POST' ? await readBody(request) : null;
    return await handleCrewAction({ env, action, data, session, week: periodStart('week', now), now, json });
  }

  const data = await readBody(request);
  if (typeof data?.runId !== 'string' || !RUN_RE.test(data.runId) ||
      !Number.isSafeInteger(data.score) || data.score <= 0 || data.score > 1_000_000_000) return json({ error: 'invalid_score' }, 400);
  const result = await db.prepare(`
    INSERT INTO tag_digger_runs (telegram_id, run_id, score, submitted_at, crew_id)
    SELECT ?, ?, ?, ?, (SELECT crew_id FROM tag_digger_crew_choices WHERE telegram_id = t.telegram_id)
    FROM tag_digger_tokens t WHERE t.token_hash = ? AND t.expires_at > ?
      AND NOT EXISTS (SELECT 1 FROM telegram_anticheat_state WHERE telegram_id = ? AND is_blocked = 1)
    ON CONFLICT (telegram_id, run_id) DO NOTHING
  `).bind(session.telegram_id, data.runId, data.score, now, session.token_hash, now, session.telegram_id).run();
  if (!result.success) throw new Error('Tag Digger score unavailable');
  if (!result.meta.changes) {
    const existing = await db.prepare('SELECT score FROM tag_digger_runs WHERE telegram_id = ? AND run_id = ?')
      .bind(session.telegram_id, data.runId).first();
    if (existing?.score !== data.score) return json({ error: 'score_rejected' }, 409);
  }
  return json({ accepted: true });
}
