import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../waterfront/leader-dialog.js', import.meta.url), 'utf8');
const start = source.indexOf('function syncPresence()');
const end = source.indexOf('async function refresh()', start);
assert.ok(start >= 0 && end > start, 'find the presence scheduler in the live dialog');

test('Waterfront refreshes every leader deadline in a single board snapshot', () => {
  let now = 0;
  let canPlay = true;
  let timerId = 0;
  const timers = new Map();
  const updates = [];
  const context = {
    selected: 'graffpunks',
    presenceTimer: undefined,
    leaderStates: [
      { playingUntil: 3000, pausedUntil: 0 },
      { playingUntil: 9000, pausedUntil: 0 },
      { playingUntil: 0, pausedUntil: 9000 },
      { playingUntil: 0, pausedUntil: 15_000 },
      { playingUntil: 18_000, pausedUntil: 0 },
    ],
    Date: { now: () => now },
    window: { waterfrontAccess: { canPlay: () => canPlay } },
    updatePresenceNotices: time => updates.push(['notices', time]),
    showDetails: faction => updates.push(['details', faction]),
    paintMap: () => updates.push(['paint', now]),
    clearTimeout: id => timers.delete(id),
    setTimeout: (callback, delay) => {
      timers.set(++timerId, { callback, due: now + delay });
      return timerId;
    },
  };
  const sync = runInNewContext(source.slice(start, end) + '\nsyncPresence', context);
  const fire = due => {
    assert.equal(timers.size, 1);
    const [[id, timer]] = timers;
    assert.equal(timer.due, due);
    now = due;
    timers.delete(id);
    timer.callback();
  };
  sync();
  sync(); // A new poll replaces the pending deadline.
  fire(3030);
  fire(9030); // The return and pause at 9 seconds are processed together.
  context.selected = null;
  fire(15_030);
  canPlay = false;
  fire(18_030);
  assert.equal(timers.size, 0);
  assert.deepEqual(updates.filter(([event]) => event === 'paint'), [
    ['paint', 0], ['paint', 0], ['paint', 3030], ['paint', 9030], ['paint', 15_030],
  ]);
  assert.deepEqual(updates.filter(([event, value]) => event === 'notices' && value > 0), [
    ['notices', 3030], ['notices', 9030], ['notices', 15_030],
  ]);
  assert.equal(updates.filter(([event]) => event === 'details').length, 4);
});
