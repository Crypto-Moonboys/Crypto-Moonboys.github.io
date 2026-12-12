import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { API, ID, SITE, fixture, loggedIn } from './lib/telegram-website-auth-fixtures.mjs';
import {
  advanceWaterfrontStories, newWaterfrontStories, publicWaterfrontStories, requestStoryCrossCheck, STORY_TICK,
} from '../workers/moonboys-api/blocktopia/waterfront-stories.mjs';
import { handleWaterfrontStories, runWaterfrontStories } from '../workers/moonboys-api/routes/waterfront-stories.js';
import worker from '../workers/moonboys-api/deployment-entry.js';

const route = '/blocktopia/waterfront/stories';
const seedTime = Date.UTC(2026, 11, 12);
const lease = '2de10944-5b4c-40dd-8dba-3d1a6d794ff4';

function setup(t) {
  const { DB, env, sqlite } = fixture();
  t.after(() => sqlite.close());
  for (const file of ['131_waterfront_seats.sql', '152_waterfront_stories.sql']) {
    sqlite.exec(readFileSync(new URL('../workers/moonboys-api/migrations/' + file, import.meta.url), 'utf8'));
  }
  return { DB, env, sqlite, seat: expires =>
    sqlite.prepare('INSERT INTO waterfront_seats VALUES (?, ?, ?, ?)').run('nomad-bears', ID, lease, expires) };
}

function crateMeeting() {
  let { world } = advanceWaterfrontStories(newWaterfrontStories(seedTime, 1), seedTime);
  ({ world } = advanceWaterfrontStories(world, world.active[0].due * STORY_TICK));
  return { world, meeting: world.active[0].due * STORY_TICK };
}

test('a visitor request makes the NPC check the world evidence and can change a crate resolution', () => {
  const { world, meeting } = crateMeeting();
  const original = structuredClone(world);
  const before = publicWaterfrontStories(world, 1, meeting - 5000);
  assert.equal(before.contribution.open, true);
  assert.equal(before.contribution.closesAt, meeting);
  assert.equal(requestStoryCrossCheck(world, 99, meeting - 5000), null);
  assert.equal(requestStoryCrossCheck(world, 1, meeting), null);
  assert.equal(JSON.stringify(world), JSON.stringify(original));

  const confirmation = requestStoryCrossCheck(world, 1, meeting - 5000);
  assert.equal(confirmation.requested, true);
  assert.equal(confirmation.open, false);
  const saved = JSON.stringify(world);
  assert.deepEqual(requestStoryCrossCheck(world, 1, meeting - 4000), confirmation);
  assert.equal(JSON.stringify(world), saved, 'a retry does not mutate the world');

  const initialOutcome = advanceWaterfrontStories(original, meeting);
  const checkedOutcome = advanceWaterfrontStories(world, meeting);
  assert.deepEqual(initialOutcome.journal.map(event => event.kind), ['feud']);
  assert.deepEqual(checkedOutcome.journal.map(event => event.kind), ['verification', 'settled']);
  assert.equal(checkedOutcome.journal[1].lines[0].text, world.active[0].cause);
  assert.match(checkedOutcome.world.recent[0].text, /checked the ledger at a visitor’s request/);
  assert.deepEqual(advanceWaterfrontStories(checkedOutcome.world, meeting).journal, []);
});

test('visitors can choose independently among open records checks and training defers the investigator', () => {
  const { world, meeting } = crateMeeting();
  const [crate] = world.active;
  const wall = { ...crate, id: 2, template: 1 };
  const lamp = { ...crate, id: 3, template: 2 };
  world.active.push(wall, lamp);
  const feed = publicWaterfrontStories(world, 1, meeting - 1);
  assert.deepEqual(feed.contributions.map(choice => choice.action), ['crate-ledger', 'wall-credit-photo', 'lamp-handover']);
  assert.equal(feed.contribution.storyId, crate.id);
  assert.equal(requestStoryCrossCheck(world, wall.id, meeting - 1).action, 'wall-credit-photo');
  assert.equal(requestStoryCrossCheck(world, lamp.id, meeting - 1).action, 'lamp-handover');
  assert.notEqual(crate.crossCheck, true);
  const period = meeting / STORY_TICK;
  const { world: delayed, journal } = advanceWaterfrontStories(world, meeting,
    new Map([[period, new Set(['crypto-stoned-boys'])]]));
  assert.ok(!journal.some(event => event.story === wall.id));
  assert.equal(delayed.active.find(story => story.id === wall.id).due, period + 1);
  assert.ok(journal.some(event => event.story === lamp.id && event.public?.text.includes('spare lamp and shift notes')));
  assert.equal(publicWaterfrontStories(delayed, 2, meeting).contributions.find(choice => choice.storyId === wall.id)?.requested, true);
});

test('the deployed story route requires signed identity, an active seat and the current incident', async t => {
  const { DB, env, sqlite, seat } = setup(t);
  env.CORS_ALLOWED_ORIGINS = SITE;
  const { data } = await loggedIn(env);
  const now = Date.now();
  seat(Math.floor(now / 1000) + 90);
  await runWaterfrontStories(DB, now);
  const request = (method, body, origin = SITE) => new Request(API + route, {
    method, headers: { Origin: origin, 'Content-Type': 'application/json' },
    ...(body && { body: JSON.stringify(body) }),
  });
  const call = (body, origin) => worker.fetch(request('POST', body, origin), env, {});
  const preflight = await worker.fetch(request('OPTIONS'), env, {});
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), SITE);
  assert.match(preflight.headers.get('Access-Control-Allow-Methods'), /POST/);
  const before = await worker.fetch(request('GET'), env, {});
  assert.equal(before.headers.get('Cache-Control'), 'public, max-age=15');
  const { contribution } = await before.json();
  const body = { telegram_auth: data.telegram_auth, lease_id: lease, story_id: contribution.storyId };
  assert.equal((await call(body, 'https://different.example')).status, 403);
  assert.equal((await call({ ...body, telegram_auth: { id: ID } })).status, 401);
  assert.equal((await call({ ...body, lease_id: crypto.randomUUID() })).status, 403);
  assert.equal((await call({ ...body, story_id: contribution.storyId + 1 })).status, 409);
  const result = await call(body);
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await result.json(), { ok: true, contribution: { ...contribution, open: false, requested: true } });
  const saved = () => sqlite.prepare('SELECT revision, state FROM waterfront_story_state').get();
  const accepted = saved();
  assert.equal((await call(body)).status, 200);
  assert.deepEqual(saved(), accepted, 'retries do not advance the shared revision');
  assert.ok(!accepted.state.includes(ID) && !accepted.state.includes(lease));
  sqlite.prepare('UPDATE waterfront_seats SET expires_at=0').run();
  assert.equal((await call(body)).status, 403);
});

test('a contribution racing an already resolved first meeting cannot overwrite it', async t => {
  const { DB, env, seat, sqlite } = setup(t);
  const { world, meeting } = crateMeeting();
  sqlite.prepare('INSERT INTO waterfront_story_state VALUES (1, 1, ?)').run(JSON.stringify(world));
  seat(Math.floor(meeting / 1000) + 90);
  let race = true;
  const racedDB = {
    prepare(sql) {
      if (!sql.startsWith('UPDATE waterfront_story_state')) return DB.prepare(sql);
      return { bind(...args) {
        return { async run() {
          if (race) {
            race = false;
            await runWaterfrontStories(DB, meeting);
          }
          return DB.prepare(sql).bind(...args).run();
        } };
      } };
    },
  };
  const response = await handleWaterfrontStories(new Request(API + route, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ telegram_auth: {}, lease_id: lease, story_id: 1 }),
  }), { ...env, DB: racedDB }, {
    respond: (value, status = 200) => Response.json(value, { status }),
    authenticate: async () => ({ telegramId: ID }), clock: () => meeting - 1000,
  });
  assert.equal(response.status, 409);
  const saved = sqlite.prepare('SELECT revision, state FROM waterfront_story_state').get();
  assert.equal(saved.revision, 2);
  const incident = JSON.parse(saved.state).active[0];
  assert.equal(incident.rounds, 1);
  assert.equal(incident.crateCrossCheck, undefined);
});
