import { verifyTelegramMiniAppInitData } from './pets/mini-app-auth.js';
import { handleCrewAction, readCrewBoard } from './tag-digger-crews.js';
import { readRouteBoard, verifyTagDiggerReplay } from './tag-digger-route-rankings.js';
import { maxReplayTicks, rankedRunBytes, replayVersion } from './tag-digger-replay/ranking-rules.mjs';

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

async function readBody(request, maxBytes = 1024) {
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
      if (length > maxBytes) {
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

async function miniAppSignIn(request, env, now, digest, json) {
  const botToken = env.TAG_DIGGER_CREW_BOT_TOKEN?.trim();
  if (!botToken) return json({ error: 'mini_app_unavailable' }, 503);
  const data = await readBody(request, 10000);
  if (typeof data?.init_data !== 'string' || !data.init_data || data.init_data.length > 8192) {
    return json({ error: 'mini_app_auth_required' }, 400);
  }
  const db = env.DB;
  const current = await getSession(request, db, now, digest);
  const verified = await verifyTelegramMiniAppInitData(data.init_data, botToken, {
    now_ms: now * 1000,
    max_age_seconds: current ? SESSION_SECONDS : 300,
  });
  if (!verified.ok) return json({ error: verified.reason }, 401);
  if (current && String(current.telegram_id) !== verified.telegramId) {
    return json({ error: 'mini_app_account_conflict' }, 409);
  }
  const blocked = await db.prepare('SELECT is_blocked FROM telegram_anticheat_state WHERE telegram_id = ?')
    .bind(verified.telegramId).first();
  if (Number(blocked?.is_blocked) === 1) return json({ error: 'account_blocked' }, 403);

  const hash = new URLSearchParams(data.init_data).get('hash').toLowerCase();
  const replay = await digest('tag-digger-mini-app:' + hash);
  const expiresAt = verified.authDate + 301;
  if (current) {
    // An already authenticated launch can reload without rotating its score queue.
    // If the proof is still fresh, retire it for new sessions as well.
    if (expiresAt > now) {
      const result = await db.prepare('INSERT OR IGNORE INTO telegram_mini_app_login_replay (proof_hash, expires_at) VALUES (?, ?)')
        .bind(replay, expiresAt).run();
      if (!result.success) throw new Error('Tag Digger replay record unavailable');
    }
    return json({ reused: true });
  }

  const key = token();
  const user = verified.user;
  try {
    const writes = await db.batch([
      db.prepare('DELETE FROM telegram_mini_app_login_replay WHERE expires_at <= ?').bind(now),
      db.prepare('DELETE FROM tag_digger_tokens WHERE expires_at <= ?').bind(now),
      db.prepare('INSERT INTO telegram_mini_app_login_replay (proof_hash, expires_at) VALUES (?, ?)').bind(replay, expiresAt),
      db.prepare(`
        INSERT INTO telegram_users (telegram_id, username, first_name, last_name) VALUES (?, ?, ?, ?)
        ON CONFLICT(telegram_id) DO UPDATE SET username = excluded.username, first_name = excluded.first_name,
          last_name = excluded.last_name, updated_at = CURRENT_TIMESTAMP
      `).bind(verified.telegramId, user.username, user.first_name, user.last_name),
      db.prepare(`
        INSERT INTO tag_digger_tokens (token_hash, telegram_id, challenge, expires_at)
        SELECT ?, ?, NULL, ? WHERE NOT EXISTS (
          SELECT 1 FROM telegram_anticheat_state WHERE telegram_id = ? AND is_blocked = 1
        )
      `).bind(await digest(key), verified.telegramId, now + SESSION_SECONDS, verified.telegramId),
    ]);
    if (writes.length !== 5 || writes.some(write => !write.success)) throw new Error('Tag Digger Mini App session unavailable');
    if (writes[4].meta.changes !== 1) return json({ error: 'account_blocked' }, 403);
  } catch (error) {
    const used = await db.prepare('SELECT 1 AS used FROM telegram_mini_app_login_replay WHERE proof_hash = ? AND expires_at > ?')
      .bind(replay, now).first();
    if (used) return json({ error: 'mini_app_auth_replayed' }, 409);
    throw error;
  }
  return json({ token: key, expiresIn: SESSION_SECONDS });
}

async function postRankedRun(request, db, session, now, digest, json) {
  const data = await readBody(request, rankedRunBytes);
  if (typeof data?.runId !== 'string' || !RUN_RE.test(data.runId) ||
      data.version !== replayVersion || typeof data.routeId !== 'string' || data.routeId.length > 32 ||
      typeof data.replay !== 'string' || !data.replay.length || data.replay.length > maxReplayTicks) {
    return json({ error: 'invalid_replay' }, 400);
  }
  const fingerprint = await digest(JSON.stringify([data.version, data.routeId, data.replay]));
  const existingRun = () => db.prepare('SELECT replay_hash FROM tag_digger_runs WHERE telegram_id = ? AND run_id = ?')
    .bind(session.telegram_id, data.runId).first();
  const existing = await existingRun();
  if (existing) return existing.replay_hash === fingerprint ? json({ accepted: true }) : json({ error: 'score_rejected' }, 409);
  const ranked = verifyTagDiggerReplay(data);
  if (!ranked) return json({ error: 'invalid_replay' }, 400);
  const result = await db.prepare(`
    INSERT INTO tag_digger_runs (telegram_id, run_id, score, submitted_at, crew_id,
                                 route_id, elapsed_ticks, speed_bonus, replay_hash)
    SELECT t.telegram_id, ?, ?, ?, (SELECT crew_id FROM tag_digger_crew_choices WHERE telegram_id = t.telegram_id),
           ?, ?, ?, ?
    FROM tag_digger_tokens t WHERE t.token_hash = ? AND t.expires_at > ?
      AND NOT EXISTS (SELECT 1 FROM telegram_anticheat_state WHERE telegram_id = t.telegram_id AND is_blocked = 1)
    ON CONFLICT (telegram_id, run_id) DO NOTHING
  `).bind(data.runId, ranked.score, now, data.routeId, ranked.elapsedTicks, ranked.bonus, fingerprint, session.token_hash, now).run();
  if (!result.success) throw new Error('Tag Digger ranked run unavailable');
  if (!result.meta.changes && (await existingRun())?.replay_hash !== fingerprint) return json({ error: 'score_rejected' }, 409);
  return json({ accepted: true });
}

export async function handleTagDigger(request, env, action, now, digest, headers) {
  const db = env.DB;
  headers.set('Content-Type', 'application/json; charset=utf-8');
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (action === 'mini-app' && request.method === 'POST') return await miniAppSignIn(request, env, now, digest, json);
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

  if (['board', 'crew-board', 'route-board'].includes(action) && request.method === 'GET') {
    const params = new URL(request.url).searchParams;
    const period = params.get('period') || 'global';
    const start = periodStart(period, now);
    if (start === null) return json({ error: 'invalid_period' }, 400);
    if (action === 'route-board') {
      const ranking = await readRouteBoard(db, params.get('route'), params.get('metric') || 'points', start);
      return ranking ? json({ period, ...ranking }) : json({ error: 'invalid_ranking' }, 400);
    }
    if (action === 'crew-board') {
      const crewId = params.get('crew');
      const board = await readCrewBoard(db, start, crewId);
      return board ? json({ period, ...board }) : json({ error: 'crew_not_found' }, 404);
    }
    const { results } = await db.prepare(`
      SELECT r.telegram_id, COALESCE(NULLIF(u.username, ''), NULLIF(u.first_name, ''), 'Telegram player') AS player,
             MAX(r.score) AS score, c.name AS crewName
      FROM tag_digger_runs r JOIN telegram_users u USING (telegram_id)
      LEFT JOIN telegram_anticheat_state a USING (telegram_id)
      LEFT JOIN tag_digger_crew_choices choice ON choice.telegram_id = r.telegram_id
      LEFT JOIN tag_digger_crews c ON c.id = choice.crew_id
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
          SELECT legacy_ids.telegram_id, COALESCE(NULLIF(u.username, ''), NULLIF(u.first_name, '')) AS player, c.name AS crewName
          FROM legacy_ids LEFT JOIN telegram_users u USING (telegram_id)
          LEFT JOIN telegram_anticheat_state a USING (telegram_id)
          LEFT JOIN tag_digger_crew_choices choice ON choice.telegram_id = legacy_ids.telegram_id
          LEFT JOIN tag_digger_crews c ON c.id = choice.crew_id
          WHERE COALESCE(a.is_blocked, 0) = 0
        `).bind(...ids).all();
        const profiles = new Map(players.map(row => [row.telegram_id, row]));
        for (const row of entries) {
          const id = String(row.telegram_id);
          const historicalName = typeof row.player === 'string' ? row.player.trim().slice(0, 128) : '';
          const profile = profiles.get(id);
          if (profile && row.score > (best.get(id)?.score ?? 0)) {
            const player = profile.player || historicalName || 'Telegram player';
            best.set(id, { player, score: row.score, crewName: profile.crewName });
          }
        }
      }
    }
    const entries = [...best.values()].sort((a, b) => b.score - a.score || a.player.localeCompare(b.player))
      .slice(0, 20).map(({ player, score, crewName }) => ({ player, score, crewName }));
    return json({ period, entries });
  }

  if (action === 'crew-setup' && request.method === 'GET') {
    return await handleCrewAction({ env, action, request, now, json });
  }

  const method = { session: 'GET', logout: 'POST', score: 'POST', 'ranked-run': 'POST',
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

  if (action === 'ranked-run') return await postRankedRun(request, db, session, now, digest, json);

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
