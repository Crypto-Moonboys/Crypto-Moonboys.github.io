import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { API, ID, SITE, fixture, loggedIn } from './lib/telegram-website-auth-fixtures.mjs';
import { answerClanLeaderLore } from '../workers/moonboys-api/shared/clan-leader-lore.js';
import {
  handleWaterfrontMemory, purgeWaterfrontMemory, readWaterfrontRecall, saveWaterfrontTurn, startWaterfrontMemory,
} from '../workers/moonboys-api/routes/waterfront-npc-memory.js';
import { answerWaterfrontLife, handleWaterfrontBrain } from '../workers/moonboys-api/routes/waterfront-npc-brain.js';
import worker from '../workers/moonboys-api/deployment-entry.js';

const date = Date.parse('2026-12-11T12:00:00Z');
const retention = 90 * 86_400_000;
const npc = 'hard-fork-rockers';
const request = (speaker = 'player') => ({ speaker, turn: crypto.randomUUID() });
const result = { ok: true, reply: 'I’ll ask around at the repair bench.', sources: [] };

function setup(t) {
  const { env, sqlite } = fixture();
  t.after(() => sqlite.close());
  for (const name of ['130_clan_leader_lore.sql', '150_waterfront_npc_life.sql', '151_waterfront_npc_memory.sql']) {
    sqlite.exec(readFileSync(new URL('../workers/moonboys-api/migrations/' + name, import.meta.url), 'utf8'));
  }
  env.CLAN_LEADER_LORE_ENABLED = 'true';
  env.CLAN_OPERATIONS_ENABLED = 'true';
  sqlite.prepare("INSERT INTO telegram_pet_active_slots (telegram_id, season_key, pet_id) VALUES (?, 'existing-season', 'original-pet')").run(ID);
  const settings = (enabled, owner = ID) => handleWaterfrontMemory(env.DB, owner, { memory_op: 'settings', enabled }, date);
  const history = (owner = ID, speaker = 'player', key = npc, before, time = date) =>
    handleWaterfrontMemory(env.DB, owner, { memory_op: 'history', npc: key, speaker, before }, time);
  const begin = (speaker = 'player', key = npc, owner = ID) =>
    startWaterfrontMemory(env.DB, owner, key, request(speaker), date);
  const save = (thread, question) => saveWaterfrontTurn(env.DB, thread, question, result, date);
  return { env, sqlite, settings, history, begin, save };
}

test('opt-in, cross-session recall and pagination retain source turns without duplicating a retry', async t => {
  const { env, settings, begin, history, save } = setup(t);
  assert.equal(await begin(), null);
  assert.equal((await settings(true)).enabled, true);
  const lamp = await begin();
  await save(lamp, 'I promised to bring a brass lantern to the docks.');
  await save(lamp, 'Invalid duplicate.');
  for (let i = 0; i < 25; i++) await save(await begin(), 'Unrelated exchange ' + i);
  const recent = await history();
  assert.equal(recent.turns.length, 25);
  assert.equal(recent.turns[0].question, 'Unrelated exchange 0');
  const previous = await history(ID, 'player', npc, recent.next);
  assert.equal(previous.turns.length, 1);
  assert.match(previous.turns[0].question, /brass lantern/);
  const answer = await answerClanLeaderLore(env, ID, {
    npc, memory: request(), question: 'What did I promise about the lantern?',
  }, new Date(date + 10));
  assert.match(answer.reply, /brass lantern/);
  assert.equal(answer.memory_turn, previous.turns[0].id);
});

test('accounts, different NPCs and changes in the current pet cannot see each other’s history', async t => {
  const { sqlite, settings, history, begin, save } = setup(t);
  await settings(true);
  await save(await begin(), 'My private plan.');
  const original = await begin('moonpet');
  await save(original, 'Original Moonpet note.');
  await save(await begin('character'), 'My Waterfront character note.');
  assert.equal((await history('another-owner')).turns.length, 0);
  assert.equal((await history(ID, 'player', 'nomad-bears')).turns.length, 0);
  assert.equal((await history()).turns[0].question, 'My private plan.');
  assert.equal((await history(ID, 'moonpet')).turns[0].question, 'Original Moonpet note.');
  assert.equal((await history(ID, 'character')).turns[0].question, 'My Waterfront character note.');
  sqlite.prepare('DELETE FROM telegram_pet_active_slots WHERE telegram_id=?').run(ID);
  assert.equal((await history(ID, 'moonpet')).status, 404);
  assert.equal(await begin('moonpet'), null);
});

test('clear, opt-out and retention prevent pending or expired exchanges rebuilding recall', async t => {
  const { env, settings, history, begin, save } = setup(t);
  await settings(true);
  const pending = await begin();
  await save(pending, 'Erase this.');
  await handleWaterfrontMemory(env.DB, ID, { memory_op: 'clear', npc, speaker: 'player' }, date);
  await save(pending, 'Late write.');
  assert.deepEqual((await history()).turns, []);
  const pendingOptOut = await begin();
  await settings(false);
  await settings(true);
  await save(pendingOptOut, 'Do not restore.');
  assert.deepEqual((await history()).turns, []);
  const expired = await begin();
  await save(expired, 'Expiration check.');
  assert.deepEqual((await history(ID, 'player', npc, null, date + retention + 1)).turns, []);
  await purgeWaterfrontMemory(env.DB, date + retention + 1);
  assert.deepEqual(await readWaterfrontRecall(env.DB, expired, 'Expiration check.'), []);
});

test('the deployed route uses signed website identity for memory settings', async t => {
  const { env } = setup(t);
  const { data } = await loggedIn(env);
  const call = body => worker.fetch(new Request(API + '/clan-operations/leader-lore', {
    method: 'POST', headers: { Origin: SITE, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }), env, {});
  const body = { memory_op: 'settings', enabled: true };
  assert.equal((await call(body)).status, 401);
  const response = await call({ ...body, telegram_auth: data.telegram_auth });
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal((await response.json()).enabled, true);
});

test('only matching private excerpts reach Ollama and clearing suppresses the leased reply', async t => {
  const { env, settings, begin, save } = setup(t);
  env.WATERFRONT_BRAIN_TOKEN = 'test-waterfront-memory-brain-credential';
  await settings(true);
  await save(await begin(), 'I promised a lantern.');
  const memory = await begin();
  const relevant = await readWaterfrontRecall(env.DB, memory, 'What are you doing about my lantern?');
  const call = async body => (await handleWaterfrontBrain(new Request(API + '/blocktopia/waterfront/brain', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + env.WATERFRONT_BRAIN_TOKEN },
    body: JSON.stringify(body),
  }), env, () => date)).json();
  await call({ op: 'next', plan: false });
  let now = date;
  const answer = await answerWaterfrontLife(env, npc, 'What are you doing about my lantern?', {
    memory, relevant, now: () => now,
    async sleep() {
      const { job } = await call({ op: 'next', plan: false });
      const message = JSON.parse(job.messages[1].content);
      assert.equal(message.private_conversation_excerpts.length, 1);
      assert.match(message.private_conversation_excerpts[0].player_claim, /lantern/);
      await handleWaterfrontMemory(env.DB, ID, { memory_op: 'clear', npc, speaker: 'player' }, date);
      await call({ op: 'complete', id: job.id, lease: job.lease, output: JSON.stringify({ reply: 'The private lantern.' }) });
      now += 100;
    },
  });
  assert.doesNotMatch(answer.reply, /private lantern/);
});
