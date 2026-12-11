import {
  advanceWaterfrontStories, newWaterfrontStories, publicWaterfrontStories,
} from '../blocktopia/waterfront-stories.mjs';

const read = db => db.prepare('SELECT revision, state FROM waterfront_story_state WHERE singleton = 1').first();

export async function runWaterfrontStories(db, now) {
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
    const { world, journal } = advanceWaterfrontStories(previous, now);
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

export async function handleWaterfrontStories(request, env, { respond, clock = Date.now }) {
  if (request.method !== 'GET') return respond({ error: 'method_not_allowed' }, 405);
  if (env.WATERFRONT_STORIES_ENABLED === 'false' || !env.DB) return respond({ error: 'unavailable' }, 503);
  const row = await read(env.DB);
  if (!row) return respond({ revision: 0, serverTime: clock(), recent: [], scenes: [] });
  return respond(publicWaterfrontStories(JSON.parse(row.state), row.revision, clock()));
}
