import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../js/moonpet-mini-app.js', import.meta.url), 'utf8');
const bridgeSource = source.split('// TEST-EXPORT: pocketCare:start')[1].split('// TEST-EXPORT: pocketCare:end')[0];
const today = '2026-12-11';

function snapshot({
  petId = 'fixture-pet-2', day = today, completed = [], cooldowns = [], cache = true, phase = 'hatched',
} = {}) {
  return {
    adopted: true,
    pet: { pet_id: petId, level: 2, health: 75, hunger: 45, energy: 65, happiness: 53, cleanliness: 52 },
    lifecycle: { phase, art_identity_id: 'unrevealed' },
    pocket_care: { utc_day: day, completed },
    guidance: { daily_cache: { available: cache, claimed: !cache } },
    cooldowns: { entries: cooldowns },
  };
}

function fixture({ reads = [], mutate = () => ({ result: { accepted: true } }) } = {}) {
  const calls = [];
  const events = [];
  const listeners = new Map();
  let nextId = 0, clock = 1000;
  const context = vm.createContext({
    Object,
    Date: { now: () => clock },
    initData: 'fixture-signed',
    telegramAuth: null,
    pocketMode: true,
    activeScreen: 'home',
    authenticationFailure: false,
    petActionRefreshRequired: false,
    busy: false,
    state: snapshot(),
    sleepLatched: false,
    crypto: { randomUUID: () => 'fixture-plan-' + (++nextId) },
    document: { hidden: false, addEventListener: (name, fn) => listeners.set(name, fn) },
    window: {
      addEventListener: (name, fn) => listeners.set(name, fn),
      dispatchEvent: event => events.push(event.detail),
    },
    CustomEvent: class { constructor(type, { detail }) { this.type = type; this.detail = detail; } },
    lifecycleCeremonyActive: () => false,
    resolveMoonpetDisplayName: () => 'UNKNOWN',
    number: String,
    serverNowMs: () => clock,
    cooldownRemainingSeconds: () => 10,
    beginStateRequest: () => 1,
    setStateSnapshot: value => { if (!value) return false; context.state = value; return true; },
    setSleepLatch: () => {},
    render: () => {},
    async post(path, payload) {
      calls.push([path, payload]);
      if (path.endsWith('/state')) return { state: reads.shift() || context.state };
      if (path.endsWith('/action')) return mutate(payload);
      throw new Error('Unexpected network request: ' + path);
    },
  });
  const bridge = vm.runInContext(bridgeSource + '\ninstallPocketCare()', context);
  return {
    bridge, context, calls, events, listeners,
    actions: () => calls.filter(([path]) => path.endsWith('/action')).map(([, payload]) => payload),
    tick: milliseconds => { clock += milliseconds; },
  };
}

test('planning is read-only, confirms the named plan once, and skips completed and cooling care', async () => {
  const ready = snapshot({ completed: ['feed'], cooldowns: [{ key: 'action:play' }] });
  const { bridge, actions, calls, events } = fixture({ reads: [ready] });
  const planned = await bridge.plan();
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].pocket_care, true);
  assert.deepEqual(actions(), []);
  assert.deepEqual(Array.from(planned.tasks, task => task.action), ['clean', 'daily_chest']);
  assert.match(planned.summary, /Play/);

  assert.match((await bridge.confirm('wrong-id')).summary, /no matching/i);
  const answer = await bridge.confirm(planned.planId);
  assert.match(answer.summary, /Saved: Clean, Daily Cache/);
  assert.deepEqual(actions().map(payload => payload.action), ['clean', 'daily_chest']);
  assert.ok(actions().every(payload => payload.displayed_pet_id === 'fixture-pet-2'
    && payload.pocket_care_day === today && payload.request_id === 'pocket-' + today + '-fixture-pet-2'));
  assert.deepEqual(events.map(event => event.action), ['clean', 'daily_chest']);
  assert.match((await bridge.confirm(planned.planId)).summary, /no matching/i);
  assert.equal(actions().length, 2);
});

test('an expired, cancelled, or replaced plan cannot approve a write', async () => {
  const { bridge, actions, tick } = fixture();
  const oldPlan = await bridge.plan();
  const newPlan = await bridge.plan();
  assert.match((await bridge.confirm(oldPlan.planId)).summary, /no matching/i);
  bridge.cancel();
  assert.match((await bridge.confirm(newPlan.planId)).summary, /no matching/i);
  const expired = await bridge.plan();
  tick(120001);
  assert.match((await bridge.confirm(expired.planId)).summary, /fresh confirmation/i);
  assert.deepEqual(actions(), []);
});

test('asking what is left reads current care without creating or replacing an approval', async () => {
  const remaining = snapshot({ completed: ['feed'], cooldowns: [{ key: 'action:play' }], cache: false });
  const { bridge, actions, calls } = fixture({ reads: [remaining, remaining, remaining] });
  const answer = await bridge.remaining();
  assert.match(answer.summary, /still have Clean left today/i);
  assert.match(answer.summary, /on cooldown: Play/i);
  assert.doesNotMatch(answer.summary, /Feed|Daily Cache/);
  assert.equal(answer.planId, undefined);
  assert.deepEqual(actions(), []);

  const plan = await bridge.plan();
  assert.ok(plan.planId);
  assert.equal((await bridge.remaining()).summary, answer.summary);
  assert.ok(calls.every(([path]) => path.endsWith('/state')));
  await bridge.confirm(plan.planId);
  assert.deepEqual(actions().map(payload => payload.action), ['clean']);
});

test('what is left reports the current UTC care completion, or waits for a hatched pet', async () => {
  const complete = snapshot({ completed: ['feed', 'play', 'clean'], cache: false });
  const egg = snapshot({ phase: 'egg' });
  const { bridge, actions } = fixture({ reads: [complete, egg] });
  assert.match((await bridge.remaining()).summary, /daily care is already complete/i);
  assert.match((await bridge.remaining()).summary, /need to hatch/i);
  assert.deepEqual(actions(), []);
});

test('batch rechecks the live pet between writes and stops on a Telegram selection change', async () => {
  const { bridge, actions, context } = fixture({ reads: [
    snapshot(), snapshot(), snapshot({ petId: 'other-pet' }),
  ] });
  const planned = await bridge.plan();
  const answer = await bridge.confirm(planned.planId);
  assert.match(answer.summary, /Saved: Feed/);
  assert.match(answer.summary, /pet.*changed/i);
  assert.equal(context.state.pet.pet_id, 'other-pet');
  assert.deepEqual(actions().map(payload => payload.action), ['feed']);
});

test('batch refuses yesterday’s approval and aborts after an unconfirmed mutation', async () => {
  const crossedMidnight = fixture({ reads: [snapshot(), snapshot({ day: '2026-12-12' })] });
  const yesterday = await crossedMidnight.bridge.plan();
  assert.match((await crossedMidnight.bridge.confirm(yesterday.planId)).summary, /UTC day/);
  assert.deepEqual(crossedMidnight.actions(), []);

  const unknown = fixture({ mutate: () => { throw new Error('Connection lost'); } });
  const planned = await unknown.bridge.plan();
  assert.match((await unknown.bridge.confirm(planned.planId)).summary, /could not confirm Feed/);
  assert.deepEqual(unknown.actions().map(payload => payload.action), ['feed']);
  assert.match((await unknown.bridge.confirm(planned.planId)).summary, /no matching/i);
});

test('an egg can respond without revealing identity or making daily care available', async () => {
  const egg = snapshot({ phase: 'egg' });
  const { bridge, context, actions } = fixture({ reads: [egg] });
  context.state = egg;
  assert.equal(bridge.available(), true);
  assert.match(bridge.status().summary, /my egg/);
  assert.doesNotMatch(bridge.status().summary, /unrevealed|fixture-pet/);
  assert.match((await bridge.plan()).summary, /need to hatch/);
  assert.deepEqual(actions(), []);
});
