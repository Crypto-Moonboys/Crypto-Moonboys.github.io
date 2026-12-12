import {
  advanceWaterfrontStories, newWaterfrontStories, publicWaterfrontStories, requestStoryCrossCheck, STORY_TICK,
} from '../blocktopia/waterfront-stories.mjs';
import { readWaterfrontTraining } from '../blocktopia/waterfront-occupancy.mjs';
import { readBoundedJson } from '../shared/read-bounded-json.mjs';

const read = db => db.prepare('SELECT revision, state FROM waterfront_story_state WHERE singleton = 1').first();
const LEASE_ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
const ownsSeat = 'EXISTS (SELECT 1 FROM waterfront_seats WHERE telegram_id = ? AND lease_id = ? AND expires_at > ?)';

export async function runWaterfrontStories(db, now, { training = false } = {}) {
  if (!db) throw new Error('World storage unavailable');
  let row = await read(db);
  if (!row) {
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    await db.prepare('INSERT OR IGNORE INTO waterfront_story_state VALUES (1, 0, ?)').bind(
      JSON.stringify(newWaterfrontStories(now, seed)),
    ).run();
    row = await read(db);
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    const previous = JSON.parse(row.state);
    const slots = training ? await readWaterfrontTraining(db, previous.tick, Math.floor(now / STORY_TICK)) : undefined;
    const { world, journal } = advanceWaterfrontStories(previous, now, slots);
    const saved = JSON.stringify(world);
    if (saved === row.state) return row.revision;
    // D1 executes the batch atomically. The losing revision writes neither its
    // candidate events nor its memory snapshot, even after a cron retry.
    const [ , result ] = await db.batch([
      db.prepare(`INSERT INTO waterfront_story_events (id, story, tick, event)
        SELECT json_extract(value, '$.id'), json_extract(value, '$.story'),
          json_extract(value, '$.tick'), value FROM json_each(?)
        WHERE EXISTS (SELECT 1 FROM waterfront_story_state WHERE singleton = 1 AND revision = ?)`)
        .bind(JSON.stringify(journal), row.revision),
      db.prepare(`UPDATE waterfront_story_state SET revision = revision + 1, state = ?
        WHERE singleton = 1 AND revision = ?`).bind(saved, row.revision),
    ]);
    if (result.meta.changes === 1) return row.revision + 1;
    row = await read(db);
  }
  throw new Error('Story revision busy');
}

async function handleContribution(request, env, { respond, authenticate, clock }) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return respond({ error: 'invalid_content_type' }, 415);
  }
  const body = await readBoundedJson(request, 8_192);
  if (!body || typeof body.lease_id !== 'string' || !LEASE_ID.test(body.lease_id) ||
      !Number.isSafeInteger(body.story_id) || body.story_id < 1 || !body.telegram_auth) {
    return respond({ error: 'invalid_contribution' }, 400);
  }
  const identity = await authenticate?.(body);
  if (!identity?.telegramId || identity.error) return respond({ error: 'connect_telegram' }, 401);
  const owner = String(identity.telegramId);

  for (let attempt = 0; attempt < 3; attempt++) {
    const seat = await env.DB.prepare(`SELECT ${ownsSeat} AS active`)
      .bind(owner, body.lease_id, Math.floor(clock() / 1000)).first();
    if (!seat?.active) return respond({ error: 'seat_lost' }, 403);
    const row = await read(env.DB);
    if (!row) return respond({ error: 'story_closed' }, 409);
    const world = JSON.parse(row.state);
    const contribution = requestStoryCrossCheck(world, body.story_id, clock());
    if (!contribution) return respond({ error: 'story_closed' }, 409);
    const saved = JSON.stringify(world);
    if (saved === row.state) return respond({ ok: true, contribution });
    // Read, check and publish through the same revision contested by cron. A
    // request cannot slip in behind a completed meeting or an expired seat.
    const result = await env.DB.prepare(`UPDATE waterfront_story_state SET revision = revision + 1, state = ?
      WHERE singleton = 1 AND revision = ? AND ${ownsSeat}`)
      .bind(saved, row.revision, owner, body.lease_id, Math.floor(clock() / 1000)).run();
    if (result.meta.changes === 1) return respond({ ok: true, contribution });
  }
  return respond({ error: 'unavailable' }, 503);
}

export async function handleWaterfrontStories(request, env, { respond, cors = {}, authenticate, clock = Date.now }) {
  if (request.method === 'OPTIONS') {
    if (!cors['Access-Control-Allow-Origin']) return respond({ error: 'origin_not_allowed' }, 403);
    return new Response(null, { status: 204, headers: {
      ...cors,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '300',
    } });
  }
  if (!['GET', 'POST'].includes(request.method)) return respond({ error: 'method_not_allowed' }, 405);
  if (env.WATERFRONT_STORIES_ENABLED === 'false' || !env.DB) return respond({ error: 'unavailable' }, 503);
  if (request.method === 'POST') {
    if (request.headers.has('Origin') && !cors['Access-Control-Allow-Origin']) return respond({ error: 'origin_not_allowed' }, 403);
    return handleContribution(request, env, { respond, authenticate, clock });
  }
  const row = await read(env.DB);
  if (!row) return respond({ revision: 0, serverTime: clock(), recent: [], scenes: [], contributions: [] });
  return respond(publicWaterfrontStories(JSON.parse(row.state), row.revision, clock()));
}
