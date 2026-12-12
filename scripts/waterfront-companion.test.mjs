import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { createWaterfrontCompanion, waterfrontCompanionRole } from '../games/block-topia/waterfront/companion.mjs';

const TILE = 32;
const START = { x: 2, y: 3 };
const actor = (id, name, at = START) => ({
  id: `roamer:${id}`, profile: { name }, x: at.x * TILE + 16, y: at.y * TILE + 22,
});

function fixture(rows = Array.from({ length: 8 }, () => '........')) {
  const canWalk = (x, y) => rows[y]?.[x] === '.';
  function findRoute(start, goal) {
    const queue = [[{ x: start.x, y: start.y }]];
    const seen = new Set([`${start.x},${start.y}`]);
    for (const path of queue) {
      const from = path.at(-1);
      if (from.x === goal.x && from.y === goal.y) return path.slice(1);
      for (const [dx, dy] of [[0, -1], [-1, 0], [0, 1], [1, 0]]) {
        const next = { x: from.x + dx, y: from.y + dy };
        const key = `${next.x},${next.y}`;
        if (seen.has(key) || !canWalk(next.x, next.y)) continue;
        seen.add(key);
        queue.push([...path, next]);
      }
    }
    return null;
  }
  return createWaterfrontCompanion({ canWalk, findRoute });
}

test('every playable map roamer has a shared encounter role', () => {
  const source = readFileSync(new URL('../games/block-topia/waterfront/harbor-art.js', import.meta.url), 'utf8');
  const cast = runInNewContext(source + '\nwaterfrontRoamers', {
    window: {}, document: { baseURI: 'https://example.test/' }, URL,
  });
  assert.ok(cast.length > 0);
  for (const { id } of cast) assert.ok(waterfrontCompanionRole(id), id);
  assert.equal(waterfrontCompanionRole('roamer:fake-mech'), null);
});

test('companion follows the walkable route, stays on request and resumes without teleporting', () => {
  const companion = fixture(['......', '.###..', '......']);
  const initial = companion.step({ x: 0, y: 1 }, 0);
  assert.deepEqual(initial, { x: 0, y: 0, facing: 0, frame: 0, pose: 'idle' });
  companion.setFollowing(false);
  assert.equal(companion.following, false);
  assert.deepEqual(companion.step({ x: 4, y: 1 }, 150), initial);
  companion.setFollowing(true);
  const path = Array.from({ length: 5 }, (_, index) => companion.step({ x: 4, y: 1 }, 300 + index * 150));
  assert.deepEqual(path.map(({ x, y }) => [x, y]), [[1, 0], [2, 0], [3, 0], [4, 0], [4, 0]]);
  assert.equal(path[0].pose, 'walk');
  assert.equal(path.at(-1).pose, 'idle');
  assert.equal(companion.step({ x: 5, y: 1 }, 1250, { reducedMotion: true }).frame, 0);
});

test('only reachable native cast members can answer, with actions and dialogue specific to roles', () => {
  const companion = fixture();
  const police = actor('police-robot', 'Police Robot');
  const boombox = actor('boombox', 'Walking Boombox');
  const samurai = actor('samurai', 'Samurai');
  const leader = { id: 'leader:3', index: 3, name: 'A faction leader', x: police.x, y: police.y };
  const creature = { id: 'kaiju:0', x: police.x, y: police.y, pausable: false };
  assert.deepEqual(companion.actionsFor(police, START, TILE), ['talk', 'task']);
  assert.deepEqual(companion.actionsFor(boombox, START, TILE), ['talk', 'play']);
  assert.deepEqual(companion.actionsFor(samurai, START, TILE), ['talk', 'spar']);
  assert.deepEqual(companion.actionsFor(leader, START, TILE), ['talk', 'task', 'spar']);
  assert.deepEqual(companion.actionsFor(creature, START, TILE), []);
  assert.deepEqual(companion.actionsFor(police, { x: 6, y: 3 }, TILE), []);
  assert.equal(companion.interact('talk', creature, START, TILE, 0).code, 'no_target');
  assert.equal(companion.interact('task', samurai, START, TILE, 0).code, 'unsupported_action');
  const first = companion.interact('talk', police, START, TILE, 0);
  assert.match(first.encounter.message, /crossings/);
  assert.equal(first.encounter.complete, true);
  assert.equal(companion.step(START, 0).pose, 'talk');
  assert.equal(companion.interact('talk', police, START, TILE, 100).retryAfterMs, 7900);
  assert.match(companion.interact('talk', boombox, START, TILE, 100).encounter.message, /beat/);
  assert.equal(companion.interact('talk', police, START, TILE, 8000).ok, true);
});

test('a task requires a walkable marker visit and reporting to the same real NPC in range', () => {
  const companion = fixture();
  const police = actor('police-robot', 'Police Robot');
  const other = actor('police-car', 'Police Car');
  companion.step(START, 0);
  companion.setFollowing(false);
  assert.equal(companion.interact('task', police, START, TILE, 0).code, 'companion_waiting');
  companion.setFollowing(true);
  const planned = companion.interact('task', police, START, TILE, 0);
  const goal = planned.encounter.objective;
  assert.deepEqual(goal, { x: 2, y: 0, label: 'Check the crossing marker', visited: false });
  assert.equal(companion.advance('report', START, TILE, 100, police).code, 'objective_pending');
  companion.step({ x: 2, y: 2 }, 180);
  companion.step({ x: 2, y: 1 }, 360);
  companion.step(goal, 540);
  assert.equal(companion.active.objective.visited, true);
  assert.equal(companion.advance('report', goal, TILE, 550, police).code, 'out_of_reach');
  assert.equal(companion.advance('report', START, TILE, 800, other).code, 'out_of_reach');
  assert.equal(companion.advance('report', START, TILE, 800).code, 'out_of_reach');
  assert.match(companion.advance('report', START, TILE, 1000, police).encounter.message, /Crossing checked/);
  assert.equal(companion.active.complete, true);
  assert.equal(companion.interact('task', police, START, TILE, 1200).code, 'cooldown');
});

test('tasks cannot be accepted without a reachable square and encounter reset removes old state', () => {
  const companion = fixture(['##.##', '##.##', '##.##']);
  const player = { x: 2, y: 1 };
  const police = actor('police-robot', 'Police Robot', player);
  assert.equal(companion.interact('task', police, player, TILE, 0).code, 'no_route');
  companion.interact('talk', police, player, TILE, 0);
  companion.setFollowing(false);
  companion.reset();
  assert.equal(companion.active, null);
  assert.equal(companion.following, true);
  assert.equal(companion.interact('talk', police, player, TILE, 10).ok, true);
});

test('play and spar resolve the submitted move through three deterministic rounds', () => {
  for (const [action, hit] of [
    ['play', actor('boombox', 'Walking Boombox')],
    ['spar', actor('samurai', 'Samurai')],
  ]) {
    const first = fixture();
    const second = fixture();
    const started = first.interact(action, hit, START, TILE, 0);
    assert.deepEqual(started, second.interact(action, hit, START, TILE, 0));
    assert.equal(first.interact('talk', hit, START, TILE, 5).code, 'encounter_active');
    assert.equal(first.advance('fake', START, TILE, 5, hit).code, 'invalid_choice');
    const move = started.encounter.choices[0].id;
    for (let round = 1; round <= 3; round++) {
      const turn = first.advance(move, START, TILE, round * 100, hit);
      assert.deepEqual(turn, second.advance(move, START, TILE, round * 100, hit));
      assert.equal(turn.encounter.round, round);
      assert.equal(turn.encounter.wins + turn.encounter.losses + turn.encounter.ties, round);
    }
    assert.equal(first.active.complete, true);
    assert.deepEqual(first.active.choices, []);
    assert.equal(first.advance(move, START, TILE, 1000, hit).code, 'no_active_encounter');
  }
});

test('saved familiarity unlocks a two-stop job and a saved Nobby spar unlocks a five-round rematch', () => {
  const companion = fixture();
  const trainer = { id: 'leader:2', index: 2, name: 'Nobby', x: 80, y: 118 };
  assert.equal(companion.interact('job', trainer, START, TILE, 0).code, 'unsupported_action');
  companion.setJournal({ relationships: { 'leader:2': 2 }, training: { 'leader:2': 1 } });
  const rematch = companion.interact('spar', trainer, START, TILE, 0);
  assert.equal(rematch.encounter.maxRounds, 5);
  for (let round = 1; round <= 5; round++) assert.equal(companion.advance('tap', START, TILE, round * 180, trainer).ok, true);
  assert.equal(companion.active.complete, true);

  let now = 2000;
  companion.step(START, now);
  const job = companion.interact('job', trainer, START, TILE, now);
  const first = job.encounter.objective;
  for (let i = 0; i < 8; i++) companion.step(first, now += 180);
  const second = companion.active.objective;
  assert.notDeepEqual([first.x, first.y], [second.x, second.y]);
  assert.equal(companion.advance('report', START, TILE, now, trainer).code, 'objective_pending');
  for (let i = 0; i < 12; i++) companion.step(second, now += 180);
  assert.equal(companion.active.objective.visited, true);
  assert.equal(companion.advance('report', START, TILE, now, trainer).encounter.complete, true);
});
