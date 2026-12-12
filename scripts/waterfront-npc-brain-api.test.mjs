import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fixture } from './lib/telegram-website-auth-fixtures.mjs';
import { handleClanOperations } from '../workers/moonboys-api/routes/clan-operations.js';
import {
  advanceWaterfrontOnSchedule, answerWaterfrontLife, handleWaterfrontBrain, readWaterfrontLife,
} from '../workers/moonboys-api/routes/waterfront-npc-brain.js';
import { answerClanLeaderLore } from '../workers/moonboys-api/shared/clan-leader-lore.js';
import { runWaterfrontStories } from '../workers/moonboys-api/routes/waterfront-stories.js';
import worker from '../workers/moonboys-api/deployment-entry.js';

const path = '/blocktopia/waterfront/brain';
const token = 'test_token_for_the_waterfront_brain_only';
const start = Date.parse('2026-12-11T10:01:00Z');
const npc = 'all-city-bulls';
const question = 'What are you working on today?';

function setup(t) {
  const { env, sqlite } = fixture();
  t.after(() => sqlite.close());
  for (const migration of ['130_clan_leader_lore.sql', '150_waterfront_npc_life.sql', '151_waterfront_npc_memory.sql']) {
    sqlite.exec(readFileSync(new URL('../workers/moonboys-api/migrations/' + migration, import.meta.url), 'utf8'));
  }
  env.WATERFRONT_BRAIN_TOKEN = token;
  env.WATERFRONT_STORIES_ENABLED = 'false';
  let clock = start;
  const now = () => clock;
  const elapse = ms => { clock += ms; };
  const make = (body, credential) => new Request('https://api.example.test' + path, {
    method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + credential },
  });
  async function call(body, credential = token) {
    const response = await handleWaterfrontBrain(make(body, credential), env, now);
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
    return { status: response.status, ...(await response.json()) };
  }
  const poll = (plan = false) => call({ op: 'next', plan });
  const complete = (job, result) => call({ op: 'complete', id: job.id, lease: job.lease, output: JSON.stringify(result) });
  return { env, sqlite, make, poll, complete, call, now, elapse };
}

test('production entry authenticates the brain and the read projection contains only nine public journals', async t => {
  const { env, make, poll } = setup(t);
  const response = await worker.fetch(make({ op: 'next', plan: false }, 'x'.repeat(40)), env, {});
  assert.equal(response.status, 401);
  assert.equal(await readWaterfrontLife(env), null);
  assert.equal((await poll()).status, 200);
  const world = await readWaterfrontLife(env);
  assert.equal(Object.keys(world.leaders).length, 9);
  assert.ok(world.leaders[npc].job.title);
  assert.deepEqual(Object.keys(world).sort(), ['leaders', 'updated_at']);
  assert.deepEqual(Object.keys(world.leaders[npc]).sort(), ['job', 'relationships', 'timeline']);
  assert.equal(await readWaterfrontLife({ ...env, WATERFRONT_BRAIN_TOKEN: '' }), null);
});

test('witnessed public story beats reach the correct journals and leader replies', async t => {
  const { env, sqlite, poll, now } = setup(t);
  sqlite.exec(readFileSync(new URL('../workers/moonboys-api/migrations/152_waterfront_stories.sql', import.meta.url), 'utf8'));
  env.WATERFRONT_STORIES_ENABLED = 'true';
  assert.equal((await poll(true)).job, null, 'the daemon waits for the shared schedule');
  await runWaterfrontStories(env.DB, now());
  await advanceWaterfrontOnSchedule(env, now(), { stories: true });
  const journal = await readWaterfrontLife(env, now());
  assert.ok(journal.leaders['rugpull-miners'].timeline.some(entry => entry.source === 'harbor-log' && /Missing Ninth Berth Crate/.test(entry.text)));
  assert.ok(!journal.leaders[npc].timeline.some(entry => entry.source === 'harbor-log'));
  const ask = faction => answerWaterfrontLife(env, faction, 'What happened to the missing crate?', { now });
  assert.match((await ask('rugpull-miners')).reply, /Missing Ninth Berth Crate/);
  assert.match((await ask(npc)).reply, /don’t have a firsthand entry/);
});

test('player dialogue takes priority and holds the only inference lease until completion', async t => {
  const { env, sqlite, poll, complete, now } = setup(t);
  await poll();
  const reply = await answerWaterfrontLife(env, npc, question, {
    now,
    async sleep() {
      const pref = await poll(true);
      assert.equal(pref.job.kind, 'dialogue');
      const prompt = JSON.parse(pref.job.messages[1].content);
      assert.equal(prompt.question, question);
      assert.ok(prompt.job.title);
      assert.equal(prompt.telegram_id, undefined);
      assert.equal((await poll(true)).job, null);
      assert.equal((await complete({ ...pref.job, lease: crypto.randomUUID() }, { reply: 'Wrong lease.' })).status, 409);
      assert.equal((await complete(pref.job, { reply: 'I am checking the relief load.' })).status, 200);
    },
  });
  assert.equal(reply.reply, 'I am checking the relief load.');
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM waterfront_npc_brain_jobs WHERE kind='dialogue'").get().n, 0);
  const { job } = await poll(true);
  assert.equal(job.kind, 'plan');
  assert.ok(JSON.parse(job.messages[1].content).options.some(option => option.id === 'extra-work'));
  assert.equal((await complete(job, { choice: 'invent-event' })).status, 200);
  assert.equal((await complete(job, { choice: 'extra-work' })).status, 409);
  assert.equal((await poll(true)).job, null);
});

test('approved options affect only the current shift and repeated completion does not add memory', async t => {
  const { env, poll, complete, elapse } = setup(t);
  const original = await poll(true);
  assert.equal(original.job.kind, 'plan');
  assert.equal((await complete(original.job, { choice: 'extra-work' })).status, 200);
  const changed = (await readWaterfrontLife(env)).leaders[npc];
  assert.match(changed.job.title, /crew/);
  assert.match(changed.timeline[0].text, /Log the setup/);
  assert.equal((await complete(original.job, { choice: 'extra-work' })).status, 409);
  assert.deepEqual((await readWaterfrontLife(env)).leaders[npc], changed);
  elapse(15 * 60_000);
  await poll(false);
  assert.notEqual((await readWaterfrontLife(env)).leaders[npc].job.title, changed.job.title);
});

test('expired dialogue clears private text while a lease survives until acknowledged', async t => {
  const { env, sqlite, poll, complete, now, elapse } = setup(t);
  let active;
  await poll();
  const reply = await answerWaterfrontLife(env, npc, question, {
    now, waitMs: 800,
    async sleep(ms) {
      active = (await poll()).job;
      assert.equal(active.kind, 'dialogue');
      elapse(ms);
    },
  });
  assert.equal(reply.local, true);
  const row = sqlite.prepare('SELECT messages,state FROM waterfront_npc_brain_jobs WHERE id = ?').get(active.id);
  assert.equal(row.messages, '[]');
  assert.equal(row.state, 'leased');
  assert.equal((await poll(true)).job, null);
  assert.equal((await complete(active, { reply: 'Late result.' })).status, 200);
  assert.equal(sqlite.prepare('SELECT reply FROM waterfront_npc_brain_jobs WHERE id = ?').get(active.id).reply, null);
});

test('the world keeps progressing on the schedule while existing signed lore can use the stored journal', async t => {
  const { env, sqlite, now, elapse } = setup(t);
  env.CLAN_LEADER_LORE_ENABLED = 'true';
  const currentWork = { npc, question: 'What are you working on?' };
  const beforeJournal = await answerClanLeaderLore(env, '1', currentWork, new Date(now()));
  assert.equal(beforeJournal.waterfront_life, undefined);
  assert.match(beforeJournal.reply, /covered race hall/);
  await advanceWaterfrontOnSchedule(env, now());
  const before = await readWaterfrontLife(env);
  elapse(45 * 60_000);
  await advanceWaterfrontOnSchedule(env, now());
  assert.notEqual((await readWaterfrontLife(env)).updated_at, before.updated_at);
  assert.equal(sqlite.prepare('SELECT heartbeat_at FROM waterfront_npc_world').get().heartbeat_at, 0);
  for (const body of [currentWork, { npc, question }]) {
    const recorded = await answerClanLeaderLore(env, '1', body, new Date(now()));
    assert.equal(recorded.waterfront_life, true);
    assert.match(recorded.reply, /Last recorded shift/);
  }
  const longTerm = await answerClanLeaderLore(env, '1', { npc, question: 'What are your plans?' }, new Date(now()));
  assert.equal(longTerm.waterfront_life, undefined);
  assert.match(longTerm.reply, /covered race hall/);
  const greeting = await answerClanLeaderLore(env, '1', { npc, question: 'hello' }, new Date(now()));
  assert.equal(greeting.waterfront_life, undefined);
  assert.match(greeting.reply, /Bulls/);
});

test('Jimmy answers a current-work question when leader slowdowns are closed', async t => {
  const { env, now } = setup(t);
  env.CLAN_OPERATIONS_ENABLED = 'true';
  env.CLAN_LEADER_LORE_ENABLED = 'true';
  await advanceWaterfrontOnSchedule(env, now());
  const jimmy = 'rugpull-miners';
  const { job } = (await readWaterfrontLife(env)).leaders[jimmy];
  const lorePath = '/clan-operations/leader-lore';
  async function ask(text) {
    const response = await handleClanOperations(new Request('https://api.example.test' + lorePath, {
      method: 'POST',
      body: JSON.stringify({
        npc: jimmy,
        question: text,
        telegram_auth: { id: '1', auth_date: Math.floor(Date.now() / 1000), hash: 'a'.repeat(64) },
      }),
    }), env, {
      path: lorePath,
      respond: (body, status) => Response.json(body, { status }),
      verifyTelegramAuth: async () => true,
      now: () => new Date(now()),
    });
    assert.equal(response.status, 200);
    return response.json();
  }

  for (const prompt of [question, 'What is your faction working on today?', 'What are your plans for today?']) {
    const answer = await ask(prompt);
    assert.equal(answer.waterfront_life, true, answer.reply);
    assert.ok(answer.reply.includes(job.title));
    assert.ok(answer.reply.includes(job.location));
    assert.equal(answer.paused_until, undefined);
  }
});


test('desktop journal chat uses the signed allowance and public context without queuing VPS work', async t => {
  const { env, sqlite, poll, now } = setup(t);
  env.CLAN_LEADER_LORE_ENABLED = 'true';
  await poll();

  const request = { npc, question, prefer_desktop: true,
    recent_turns: [{ question: 'Private earlier question', reply: 'Private earlier reply' }],
    memory: { speaker: 'character', turn: crypto.randomUUID() } };
  const answer = await answerClanLeaderLore(env, '1', request, new Date(now()));
  assert.equal(answer.waterfront_life, true);
  assert.match(answer.reply, /(?:Current|Last recorded) shift/);
  const prompt = JSON.parse(answer.desktop_dialogue[1].content);
  assert.deepEqual(Object.keys(prompt).sort(), ['job', 'question', 'recent_events', 'relationships']);
  assert.equal(prompt.question, question);
  assert.ok(prompt.job.title);
  assert.equal((await poll()).job, null);

  const greeting = await answerClanLeaderLore(env, '1', { ...request, question: 'hello' }, new Date(now()));
  assert.equal(greeting.desktop_dialogue, undefined);
  assert.equal(sqlite.prepare('SELECT questions FROM clan_leader_lore_usage WHERE telegram_id = ?').get('1').questions, 2);
  sqlite.prepare('UPDATE clan_leader_lore_usage SET questions = 10 WHERE telegram_id = ?').run('1');
  assert.equal((await answerClanLeaderLore(env, '1', request, new Date(now()))).error, 'lore_daily_limit');
});

test('desktop option preserves the server-saved reply when conversation memory is on', async t => {
  const { env, sqlite, now } = setup(t);
  env.CLAN_LEADER_LORE_ENABLED = 'true';
  await advanceWaterfrontOnSchedule(env, now());
  sqlite.prepare('INSERT INTO waterfront_npc_memory_settings (owner, enabled, generation) VALUES (?, 1, ?)').run('1', crypto.randomUUID());
  const answer = await answerClanLeaderLore(env, '1', { npc, question, prefer_desktop: true,
    memory: { speaker: 'character', turn: crypto.randomUUID() } }, new Date(now()));
  assert.match(answer.reply, /Last recorded shift/);
  assert.equal(answer.desktop_dialogue, undefined);
  assert.equal(sqlite.prepare('SELECT count(*) AS total FROM waterfront_npc_memory_turns').get().total, 1);
});
