import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import {
  STORY_ROSTER, STORY_TICK, advanceWaterfrontStories, newWaterfrontStories, publicWaterfrontStories,
  publicWitnessedStoryActivity,
} from '../workers/moonboys-api/blocktopia/waterfront-stories.mjs';
import { handleWaterfrontStories, runWaterfrontStories } from '../workers/moonboys-api/routes/waterfront-stories.js';
import { createStoryMotion } from '../games/block-topia/waterfront/stories.mjs';
import { extendWaterfront } from '../games/block-topia/waterfront/nature-island.mjs';
import harbor from '../workers/moonboys-api/blocktopia/waterfront-district.js';
import worker from '../workers/moonboys-api/deployment-entry.js';

const start = Date.UTC(2026, 11, 11);
const at = tick => start + tick * STORY_TICK;
const request = () => new Request('https://api.cryptomoonboys.com/blocktopia/waterfront/stories');
const migration = readFileSync(new URL('../workers/moonboys-api/migrations/152_waterfront_stories.sql', import.meta.url), 'utf8');

function timeline(seed, ticks) {
  let world = newWaterfrontStories(start, seed);
  const events = [];
  let concurrent = false;
  for (let tick = 0; tick <= ticks; tick++) {
    const beat = advanceWaterfrontStories(world, at(tick));
    world = JSON.parse(JSON.stringify(beat.world));
    events.push(...beat.journal);
    concurrent ||= world.active.length === 2;
  }
  return { world, events, concurrent };
}

test('the same seed replays and different runs settle, feud across days, or form an alliance', () => {
  const run = timeline(17, 1000);
  assert.deepEqual(run, timeline(17, 1000));
  assert.notDeepEqual(run.events, timeline(99, 1000).events);
  assert.ok(run.concurrent);
  for (const kind of ['opening', 'report', 'feud', 'alliance', 'settled', 'scuffle', 'verification']) {
    assert.ok(run.events.some(event => event.kind === kind), kind);
  }
  const district = extendWaterfront(harbor);
  for (const event of run.events) {
    if (!event.public) continue;
    const { x, y } = event.public.point;
    assert.ok(district.tiles[district.rows[y][x]].walkable, 'walkable public scene at ' + x + ',' + y);
    assert.deepEqual(event.public.lines, event.lines.map(({ actor, text }) => ({ speaker: STORY_ROSTER[actor].name, text })));
  }
  const first = new Map(run.events.filter(event => event.kind === 'opening').map(event => [event.story, event.tick]));
  assert.ok(run.events.some(event => event.kind === 'settled' && event.tick - first.get(event.story) < 8));
  assert.ok(run.events.some(event => ['feud', 'scuffle', 'alliance', 'settled'].includes(event.kind) && event.tick - first.get(event.story) >= 192));
  assert.ok(run.events.filter(event => event.kind === 'opening' && event.premise === 'missing-crate').length > 1);
  assert.ok(Object.values(run.world.memories).some(memory => Object.keys(memory.summaries).length > 0));
  assert.ok(Object.keys(run.world.relationships).length > 1);
});

test('witnesses and rumour recipients learn only their own evidence; public reads omit private records', () => {
  let world = newWaterfrontStories(start, 42);
  world = advanceWaterfrontStories(world, start).world;
  const { world: later, journal } = advanceWaterfrontStories(world, at(1));
  const [event] = journal;
  assert.equal(event.kind, 'report');
  const [witness, recipient] = Object.keys(event.beliefs);
  assert.equal(later.memories[recipient].recent.at(-1).source, witness);
  assert.equal(later.memories[recipient].recent.at(-1).kind, 'reported');
  assert.notEqual(later.memories[witness].recent.at(-1).kind, 'reported');
  const uninformed = Object.keys(STORY_ROSTER).find(actor => !later.memories[actor]);
  assert.ok(uninformed);
  const projection = publicWaterfrontStories(later, 2, at(1));
  assert.deepEqual(Object.keys(projection), ['revision', 'serverTime', 'recent', 'contribution', 'scenes', 'contributions']);
  assert.ok(!JSON.stringify(projection).includes(event.beliefs[recipient].text));
  const jimmy = publicWitnessedStoryActivity(later, 'rugpull-miners', at(1));
  assert.equal(jimmy.length, 1);
  assert.match(jimmy[0].text, /The Missing Ninth Berth Crate/);
  assert.deepEqual(publicWitnessedStoryActivity(later, 'graffpunks', at(1)), []);
  assert.ok(!JSON.stringify(jimmy).includes(event.beliefs[recipient].text));
});

function sqliteD1(sqlite, beforeBatch) {
  function bind(sql, args) {
    return {
      first: async () => sqlite.prepare(sql).get(...args) ?? null,
      all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
      run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }),
    };
  }
  return {
    prepare: sql => ({ ...bind(sql, []), bind: (...args) => bind(sql, args) }),
    async batch(statements) {
      await beforeBatch?.();
      sqlite.exec('BEGIN');
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

test('migration, schedule without viewers, repeat-safe events, stale writers, and two equal public reads', async t => {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec(migration);
  const DB = sqliteD1(sqlite);
  const env = { DB, TELEGRAM_GAME_SIGNALS_PAUSED: 'true', MOONPET_PAUSED: 'true' };
  const tasks = [];
  await worker.scheduled({ cron: '*/5 * * * *', scheduledTime: start }, env, { waitUntil: task => tasks.push(task) });
  await Promise.all(tasks);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS total FROM waterfront_story_events').get().total, 1);
  let concurrent = true;
  const staleDB = sqliteD1(sqlite, async () => {
    if (!concurrent) return;
    concurrent = false;
    await runWaterfrontStories(DB, at(24));
  });
  await runWaterfrontStories(staleDB, at(24));
  const beforeRetry = sqlite.prepare('SELECT * FROM waterfront_story_state').get();
  const count = () => sqlite.prepare('SELECT COUNT(*) AS total FROM waterfront_story_events').get().total;
  const total = count();
  assert.ok(total > 2);
  await runWaterfrontStories(DB, at(24));
  assert.equal(count(), total);
  assert.deepEqual(sqlite.prepare('SELECT * FROM waterfront_story_state').get(), beforeRetry);
  assert.equal(JSON.parse(beforeRetry.state).nextEvent - 1, total);
  const respond = (value, status = 200) => Response.json(value, { status });
  const connect = () => handleWaterfrontStories(request(), env, { respond, clock: () => at(24) });
  assert.deepEqual(await (await connect()).json(), await (await connect()).json());
  const actual = await worker.fetch(request(), env, {});
  assert.equal(actual.status, 200);
  assert.equal((await actual.json()).revision, beforeRetry.revision);
});

test('recorded training prevents a scene double-booking and the story tick retries once the cast is free', async t => {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec(migration);
  sqlite.exec(readFileSync(new URL('../workers/moonboys-api/migrations/129_clan_leader_presence.sql', import.meta.url), 'utf8'));
  const db = sqliteD1(sqlite);
  const addRound = sqlite.prepare("INSERT INTO clan_leader_rounds VALUES (?, ?, '/games/')");
  for (const faction of ['rugpull-miners', 'graffpunks', 'hard-fork-rockers']) addRound.run(faction, start / 1000);
  await runWaterfrontStories(db, start, { training: true });
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS total FROM waterfront_story_events').get().total, 0);
  // A slowdown voids the overlapping training round, so the leader can be cast.
  addRound.run('rugpull-miners', at(1) / 1000);
  const slot = at(1) / 1000;
  sqlite.exec(`CREATE TABLE blocktopia_progression (telegram_id TEXT, xp INTEGER, gems INTEGER, updated_at TEXT);
    CREATE TABLE blocktopia_progression_events (id TEXT, telegram_id TEXT, action TEXT, action_type TEXT, xp_change INTEGER, gems_change INTEGER, reason TEXT, created_at TEXT);`);
  sqlite.prepare(`INSERT INTO clan_leader_slowdowns VALUES ('account','request','rugpull-miners','talk','territory',?,?,?,0,NULL,0)`)
    .run(slot - 30, slot + 60, slot + 60);
  await runWaterfrontStories(db, at(1), { training: true });
  const getEvents = () => sqlite.prepare('SELECT event FROM waterfront_story_events ORDER BY id').all().map(row => JSON.parse(row.event));
  assert.deepEqual(getEvents().map(event => event.premise), ['missing-crate']);
  await runWaterfrontStories(db, at(1), { training: true });
  assert.equal(getEvents().length, 1);
});

test('journal and NPC memory roll back together if the snapshot write fails', async t => {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec(migration);
  const DB = sqliteD1(sqlite);
  await runWaterfrontStories(DB, start);
  const original = sqlite.prepare('SELECT state FROM waterfront_story_state').get().state;
  sqlite.exec("CREATE TRIGGER fail_stories BEFORE UPDATE ON waterfront_story_state BEGIN SELECT RAISE(ABORT, 'test abort'); END");
  await assert.rejects(runWaterfrontStories(DB, at(1)), /test abort/);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS total FROM waterfront_story_events').get().total, 1);
  assert.equal(sqlite.prepare('SELECT state FROM waterfront_story_state').get().state, original);
  sqlite.exec('DROP TRIGGER fail_stories');
  await runWaterfrontStories(DB, at(1));
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS total FROM waterfront_story_events').get().total, 2);
});

function storyRoute(from, to, canWalk) {
  if (from.y !== to.y || !canWalk(to.x, to.y)) return null;
  const direction = Math.sign(to.x - from.x);
  return Array.from({ length: Math.abs(to.x - from.x) }, (_, index) =>
    ({ x: from.x + (index + 1) * direction, y: from.y }));
}

test('story poses follow reachable routes and return to the patrol point after the scene', () => {
  const motion = createStoryMotion(storyRoute);
  const canWalk = (x, y) => y === 0 && x >= 0 && x <= 6;
  const rows = ['.......'];
  const base = { x: 0, y: 0, dx: 1, dy: 0 };
  const actors = new Map([['leader:0', {}], ['leader:1', {}]]);
  const scene = { id: 1, startsAt: 0, endsAt: 30_000, place: { x: 4, y: 0 },
    lines: [{ actor: 'leader:0', text: 'First.' }, { actor: 'leader:1', text: 'Second.' }] };
  const pose = actor => motion.pose(actor, base, canWalk);
  motion.update([scene], 0, rows, false);
  assert.equal(pose('leader:0').x, 0);
  assert.equal(pose('leader:1').x, 0);
  assert.deepEqual(motion.turns(actors), []);
  motion.update([scene], 4_000, rows, false);
  assert.equal(pose('leader:0').x, 4);
  assert.equal(pose('leader:1').x, 5);
  assert.deepEqual(motion.turns(actors), []);
  motion.update([scene], 9_000, rows, false);
  assert.equal(motion.turns(actors)[0].text, 'First.');
  motion.update([scene], 15_000, rows, false);
  assert.equal(motion.turns(actors)[0].text, 'Second.');
  motion.update([], 30_000, rows, false);
  assert.equal(pose('leader:0').x, 4);
  motion.update([], 35_000, rows, false);
  assert.equal(pose('leader:0').x, 0);
  assert.equal(motion.holds('leader:0'), false);
});

test('late viewers, local inspections and reduced motion share the same story turn', () => {
  const watch = createStoryMotion(storyRoute);
  const late = createStoryMotion(storyRoute);
  const rows = ['.......'];
  const canWalk = (x, y) => y === 0 && x >= 0 && x <= 6;
  const base = { x: 0, y: 0, dx: 1, dy: 0 };
  const scene = { id: 1, startsAt: 0, endsAt: 30_000, place: { x: 4, y: 0 },
    lines: [{ actor: 'leader:0', text: 'First.' }, { actor: 'leader:1', text: 'Second.' }] };
  const seen = new Map([['leader:0', {}], ['leader:1', {}]]);
  const partnerOnly = new Map([['leader:1', {}]]);
  watch.update([scene], 0, rows, false);
  watch.pose('leader:0', base, canWalk);
  watch.pose('leader:1', base, canWalk);
  watch.update([scene], 15_000, rows, false);
  watch.pose('leader:1', base, canWalk, true);
  late.update([scene], 15_000, rows, true);
  assert.equal(late.pose('leader:1', base, canWalk, true).x, 5);
  assert.deepEqual(late.turns(partnerOnly), watch.turns(seen));
  assert.equal(late.turns(partnerOnly)[0].text, 'Second.');
  late.hide('leader:1');
  assert.deepEqual(late.turns(partnerOnly), []);
});

test('a worksite resumes after a shared scene and work does not hide ambient dialogue', () => {
  const motion = createStoryMotion(storyRoute);
  const rows = ['.......'];
  const canWalk = (x, y) => y === 0 && x >= 0 && x <= 6;
  const base = { x: 0, y: 0, dx: 1, dy: 0 };
  const work = { x: 2, y: 0, startedAt: 0, slot: 0 };
  const scene = { id: 1, startsAt: 10_000, endsAt: 40_000, place: { x: 4, y: 0 },
    lines: [{ actor: 'leader:0', text: 'A working leader talks before returning.' }] };
  const pose = held => motion.pose('leader:0', base, canWalk, held, work);
  motion.update([], 5_000, rows, false);
  assert.equal(pose(false).x, 2);
  assert.equal(motion.holds('leader:0'), false);
  motion.update([scene], 22_000, rows, false);
  assert.equal(pose(true).x, 4);
  assert.equal(motion.holds('leader:0'), true);
  motion.update([scene], 29_000, rows, false);
  assert.equal(pose(false).x, 4);
  motion.update([scene], 32_000, rows, false);
  assert.equal(pose(false).x, 2);
  assert.equal(motion.holds('leader:0'), false);
});
