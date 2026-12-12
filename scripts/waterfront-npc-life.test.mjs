import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LEADERS } from '../js/waterfront-faction-identities.mjs';
import { extendWaterfront } from '../games/block-topia/waterfront/nature-island.mjs';
import harbor from '../workers/moonboys-api/blocktopia/waterfront-district.js';
import {
  advanceWaterfrontLife, applyWaterfrontPlan, projectWaterfrontLife, waterfrontNextPlanner, waterfrontPlanOptions,
} from '../workers/moonboys-api/blocktopia/waterfront-npc-life.mjs';

const at = (hour, minute = 0, day = 11) => Date.UTC(2026, 11, day, hour, minute);
const bulls = 'all-city-bulls';
const miners = 'rugpull-miners';

test('all nine NPCs have separate round-the-clock shifts and bounded journals', () => {
  const overnight = advanceWaterfrontLife(null, at(0));
  assert.deepEqual(Object.keys(overnight.leaders), Object.keys(LEADERS));
  assert.equal(overnight.leaders[bulls].job.phase, 'Off duty');
  assert.equal(overnight.leaders['crypto-stoned-boys'].job.phase, 'Working');
  const midday = advanceWaterfrontLife(overnight, at(12));
  assert.equal(midday.leaders[bulls].job.phase, 'Working');
  assert.match(midday.leaders['hard-fork-rockers'].timeline.map(entry => entry.text).join('\n'), /reserve lamps/);
  assert.match(midday.leaders[bulls].timeline.map(entry => entry.text).join('\n'), /Finished/);
  assert.equal(advanceWaterfrontLife(midday, at(12, 14)), midday);
  assert.equal(advanceWaterfrontLife(midday, at(12, 0, 10)), midday);
  const tomorrow = advanceWaterfrontLife(midday, at(12, 0, 12));
  assert(tomorrow.leaders[bulls].timeline.length <= 24);
  const projected = projectWaterfrontLife(tomorrow);
  assert.equal(projected.updated_at, new Date(at(12, 0, 12)).toISOString());
  assert.equal(projected.leaders[bulls].timeline.length, 6);
  assert.equal(projectWaterfrontLife(null), null);
  for (const leader of Object.values(tomorrow.leaders)) {
    assert(Object.keys(leader.relationships).length > 0);
    assert(leader.timeline.every((event, index) => index === 0 || leader.timeline[index - 1].at >= event.at));
  }
});

test('scheduled encounters are shared, reproducible, and remembered after restart', () => {
  const earlier = advanceWaterfrontLife(null, at(8, 45));
  const encounter = advanceWaterfrontLife(earlier, at(9));
  assert.equal(encounter.leaders[bulls].job.phase, 'Meeting');
  assert.equal(encounter.leaders[miners].job.location, encounter.leaders[bulls].job.location);
  const workers = projectWaterfrontLife(encounter).leaders;
  assert.deepEqual(workers[bulls].job.point, workers[miners].job.point);
  assert.equal(workers[bulls].job.started_at, new Date(at(9)).toISOString());
  assert.match(encounter.leaders[bulls].timeline[0].text, /Scheduled to meet Jimmy Rugpull/);
  assert.match(encounter.leaders[miners].timeline[0].text, /Scheduled to meet Jack the Bull/);
  assert.equal(encounter.leaders[bulls].relationships[miners], undefined);
  const concluded = advanceWaterfrontLife(encounter, at(9, 15));
  assert.match(concluded.leaders[bulls].timeline[0].text, /Met Jimmy Rugpull.*shift list/);
  assert.match(concluded.leaders[miners].timeline[0].text, /Met Jack the Bull.*shift list/);
  assert.equal(advanceWaterfrontLife(encounter, at(9, 1)), encounter);
  const restarted = JSON.parse(JSON.stringify(encounter));
  const resumed = advanceWaterfrontLife(restarted, at(10));
  assert.deepEqual(resumed, advanceWaterfrontLife(earlier, at(10)));
  assert.deepEqual(projectWaterfrontLife(resumed).leaders[bulls].relationships,
    [{ id: miners, label: 'Getting acquainted · 1 meeting' }]);
});

test('training and public story reservations postpone a meeting and count only the eventual attendance', () => {
  const first = Math.floor(at(9) / (15 * 60_000));
  const slots = {
    training: new Map([[first, new Set([miners])]]),
    stories: new Map([[first + 1, new Set([bulls])]]),
  };
  const busy = advanceWaterfrontLife(null, at(9), slots);
  assert.match(busy.leaders[bulls].timeline[0].text, /Postponed the meeting with Jimmy Rugpull/);
  assert.notEqual(busy.leaders[miners].job.phase, 'Meeting');
  const scheduled = advanceWaterfrontLife(busy, at(9, 30), slots);
  assert.equal(scheduled.leaders[bulls].job.phase, 'Meeting');
  assert.equal(scheduled.leaders[bulls].relationships[miners], undefined);
  const complete = advanceWaterfrontLife(scheduled, at(9, 45), slots);
  assert.equal(complete.leaders[bulls].relationships[miners].meetings, 1);
  assert.equal(advanceWaterfrontLife(complete, at(9, 50), slots), complete);
});

test('every on-duty job projects a playable Waterfront location and a stable start time', () => {
  const { rows, tiles, spawn } = extendWaterfront(harbor);
  const reachable = new Set([spawn.x + ',' + spawn.y]);
  const frontier = [spawn];
  for (const { x, y } of frontier) {
    for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const next = { x: x + dx, y: y + dy };
      const key = next.x + ',' + next.y;
      if (!tiles[rows[next.y]?.[next.x]]?.walkable || reachable.has(key)) continue;
      reachable.add(key);
      frontier.push(next);
    }
  }
  let state = null;
  for (let minute = 0; minute < 24 * 60; minute += 15) {
    const now = at(0, minute);
    state = advanceWaterfrontLife(state, now);
    const plans = Object.values(projectWaterfrontLife(state).leaders).map(leader => leader.job);
    for (const job of plans) {
      if (job.phase === 'Off duty') {
        assert.equal(job.point, undefined);
      } else {
        assert.ok(job.point && reachable.has(job.point.x + ',' + job.point.y), job.location);
        assert.ok(Date.parse(job.started_at) <= now, job.title);
      }
    }
  }
  const first = advanceWaterfrontLife(null, at(10));
  const later = advanceWaterfrontLife(first, at(10, 30));
  assert.equal(projectWaterfrontLife(later).leaders[bulls].job.started_at, new Date(at(10)).toISOString());
});

test('downtime catchup preserves earlier memory and simulates at most the latest UTC day', () => {
  const start = advanceWaterfrontLife(advanceWaterfrontLife(null, at(9)), at(9, 15));
  const resumed = advanceWaterfrontLife(start, at(10, 0, 17));
  assert.equal(resumed.leaders[bulls].relationships[miners].meetings, 2);
  assert.equal(resumed.leaders[miners].relationships[bulls].meetings, 2);
  assert.equal(resumed.period - start.period, 6 * 96 + 3);
  assert.equal(advanceWaterfrontLife(resumed, at(10, 0, 17)), resumed);
});

test('a plan can only carry out available game actions for the current period', () => {
  const state = advanceWaterfrontLife(advanceWaterfrontLife(null, at(9)), at(9, 30));
  const options = waterfrontPlanOptions(state, bulls);
  assert.deepEqual(options.map(option => option.id), ['continue', 'extra-work', `help:${miners}`]);
  assert.deepEqual(waterfrontPlanOptions(state, 'not-a-faction'), []);
  assert.equal(applyWaterfrontPlan(state, bulls, 'continue', at(9, 33)), state);
  assert.equal(applyWaterfrontPlan(state, bulls, 'publish some canon', at(9, 34)), state);
  assert.equal(applyWaterfrontPlan(state, bulls, 'extra-work', at(9, 45)), state);

  const extra = applyWaterfrontPlan(state, bulls, 'extra-work', at(9, 35));
  assert.match(extra.leaders[bulls].job.title, /setup and cleanup/);
  assert.equal(applyWaterfrontPlan(extra, bulls, 'extra-work', at(9, 36)), extra);
  assert.equal(advanceWaterfrontLife(extra, at(9, 45)).leaders[bulls].job.title, state.leaders[bulls].job.title);

  const helped = applyWaterfrontPlan(state, bulls, `help:${miners}`, at(9, 35));
  assert.equal(helped.leaders[bulls].job.phase, 'Helping');
  assert.equal(helped.leaders[bulls].job.location, state.leaders[miners].job.location);
  assert.equal(helped.leaders[bulls].relationships[miners].help, 1);
  assert.match(helped.leaders[miners].timeline[0].text, /Jack the Bull helped/);
  assert.equal(projectWaterfrontLife(helped).leaders[bulls].relationships[0].label, 'Getting acquainted · 1 meeting · 1 favour');
  assert.equal(state.leaders[bulls].relationships[miners].help, 0);
});

test('the planner gives each leader one idempotent numbered slot per UTC hour', () => {
  const hour = at(10);
  let state = null;
  const slots = new Map();
  for (let minute = 0; minute < 60; minute++) {
    const now = hour + minute * 60_000;
    state = advanceWaterfrontLife(state, now);
    const next = waterfrontNextPlanner(state, now);
    slots.set(next.slot, next.npc);
  }
  assert.deepEqual([...slots.values()], Object.keys(LEADERS));
  assert.equal(waterfrontNextPlanner(state, at(11)), null);
  const first = waterfrontNextPlanner(advanceWaterfrontLife(state, at(11)), at(11));
  assert.equal(first.npc, Object.keys(LEADERS)[0]);
  assert.equal(first.slot, [...slots.keys()].at(-1) + 1);
});
