import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import {
  buildPetGuidanceCandidates,
  choosePetNextAction,
  mergePetGuidanceReplyMarkup,
} from '../workers/moonboys-api/pets/player-guidance.js';
import { __petMediaTestHooks as hooks } from '../workers/moonboys-api/worker.js';

const healthyPet = {
  pet_name: 'Sparky', health: 100, hunger: 10, cleanliness: 90,
  energy: 80, happiness: 90,
};

const candidates = buildPetGuidanceCandidates({
  evolution: { evolution_id: 'street_moonpet', name: 'Street Moonpet', ready: true },
  season: { key: '2026-S3', tiers: [{ tier_id: 'street', title: 'Street Cache', required_xp: 250, unlocked: true, claimed_at: null }] },
  personalities: [{ trait_id: 'loyal', name: 'Loyal', unlocked_at: '2026-08-12' }],
  achievements: [{ achievement_id: 'caring_hand', title: 'Caring Hand', description: 'Complete 25 care actions.', unlocked_at: '2026-08-12' }],
  features: [{ key: 'pet_arena', title: 'Pet Arena', available: true, callback_data: 'pet:arena' }],
  jobs: [{ key: 'courier', title: 'Courier', min_level: 1, min_evolution_stage: 0, available: true }],
  shop_items: [{ key: 'laser_ball', title: 'Laser Ball', unlocked: true, affordable: true }],
});
assert.deepEqual(candidates.map(({ type }) => type), ['evolution_ready', 'season_reward', 'personality', 'achievement', 'feature', 'job', 'shop']);
assert.equal(new Set(candidates.map(({ key }) => key)).size, candidates.length, 'each one-time notice needs a stable unique key');

assert.equal(choosePetNextAction({ pet: { ...healthyPet, hunger: 90 } }).key, 'feed', 'urgent care must outrank grinding');
assert.equal(choosePetNextAction({ pet: { ...healthyPet, energy: 20 } }).key, 'energy_drink', 'Coach must recommend the bounded Energy action when Energy is low');
assert.equal(choosePetNextAction({ pet: { ...healthyPet, happiness: 20 } }).key, 'dance', 'Coach must recommend the bounded Happiness actions when Happiness is low');
assert.equal(
  choosePetNextAction({
    pet: { ...healthyPet, energy: 20 },
    special_actions: { energy_drink: { available: false, reason: 'daily_limit' } },
  }).key,
  'sleep',
  'Coach must fall back to sleep when ENERGY DRINK is unavailable',
);
assert.equal(
  choosePetNextAction({
    pet: { ...healthyPet, happiness: 20 },
    special_actions: {
      dance: { available: false, reason: 'cooldown' },
      cuddles: { available: true },
    },
  }).key,
  'cuddles',
  'Coach should fall back to CUDDLES when DANCE is unavailable',
);
assert.equal(
  choosePetNextAction({
    pet: { ...healthyPet, happiness: 20 },
    special_actions: {
      dance: { available: false, reason: 'daily_limit' },
      cuddles: { available: false, reason: 'cooldown' },
    },
  }).key,
  'play',
  'Coach must avoid blocked bounded Happiness actions',
);
assert.equal(choosePetNextAction({ pet: healthyPet, activity: { ready: true, activity_type: 'work' } }).key, 'claim_activity');
const bossRecovery = choosePetNextAction({ pet: { ...healthyPet, energy: 0 }, weekly_boss: { available: false, pending_rewards: [{ week_key: '2026-W38' }] } });
assert.equal(bossRecovery.key, 'weekly-boss-reward', 'already earned rewards remain discoverable at zero energy');
assert.equal(bossRecovery.callback_data, 'pet:boss', 'Coach opens the reward board without claiming on navigation');
assert.equal(choosePetNextAction({ pet: healthyPet, activity: { ready: false, activity_type: 'work' }, active_run: { run_id: 'saved', status: 'active' } }).key, 'continue-run', 'an accumulating activity must not hide a playable run');
assert.equal(choosePetNextAction({ pet: { ...healthyPet, hunger: 90 }, activity: { ready: false } }).key, 'feed', 'urgent care remains actionable during a timer');
assert.equal(choosePetNextAction({ pet: healthyPet, active_run: { run_id: 'run-1', status: 'extractable' } }).callback_data, 'pet:run:run-1:extract');
assert.equal(choosePetNextAction({ pet: healthyPet, season: { tiers: [{ tier_id: 'street', title: 'Street Cache', unlocked: true }] } }).key, 'season:street');
assert.equal(choosePetNextAction({ pet: healthyPet, evolution: { name: 'Street Moonpet', ready: true } }).key, 'evolve');
const materialGrind = choosePetNextAction({
  pet: healthyPet,
  evolution: { name: 'Street Moonpet', ready: false, missing: [{ key: 'material:scrap_metal', label: 'scrap metal', current: 3, required: 5, source: 'Find it in Moon Runs.', callback_data: 'pet:run' }] },
});
assert.equal(materialGrind.callback_data, 'pet:run');
assert.match(materialGrind.detail, /3\/5/);
assert.equal(choosePetNextAction({ pet: healthyPet, missions: [{ key: 'pet-daily-train', title: 'Train once', completed: false }] }).callback_data, 'pet:train');

// Coach follows accepted care substeps and never recommends blocked Sleep/Train.
for (let completed = 0; completed < 3; completed++) {
  const actions = ['feed', 'play', 'clean'];
  const mission = { key: 'pet-daily-care-set:2026-09-27', title: 'Complete feed, play and clean', completed: false,
    steps: actions.map((key, index) => ({ key, completed: index < completed })) };
  assert.equal(choosePetNextAction({ pet: healthyPet, missions: [mission] }).callback_data, 'pet:' + actions[completed]);
}
assert.equal(choosePetNextAction({ pet: healthyPet, missions: [{ key: 'pet-daily-care-set', title: 'Complete feed, play and clean' }] }).callback_data, 'pet:details', 'older summaries open care instead of guessing a substep');
assert.equal(choosePetNextAction({ pet: { ...healthyPet, energy: 10 }, special_actions: { energy_drink: { available: false } }, activity: { status: 'active', ready: false } }).callback_data, 'pet:activity');
assert.equal(choosePetNextAction({ pet: healthyPet, activity: { status: 'active', ready: false }, missions: [{ key: 'train', title: 'Train once' }] }).callback_data, 'pet:activity');
assert.equal(choosePetNextAction({ pet: healthyPet, missions: [{ key: 'bank', title: 'Bank 50 Moon Gold' }] }).callback_data, 'pet:work');

const merged = mergePetGuidanceReplyMarkup({ inline_keyboard: [[{ text: 'Feed', callback_data: 'pet:feed' }]] }, { label: 'Feed Now', callback_data: 'pet:feed' });
assert.equal(merged.inline_keyboard[0].length, 1, 'a recommendation must not duplicate an existing action button');
assert.equal(merged.inline_keyboard[0][0].callback_data, 'pet:coach');

const migration = fs.readFileSync(new URL('../workers/moonboys-api/migrations/050_telegram_pet_guided_progression.sql', import.meta.url), 'utf8');
assert.match(migration, /CREATE TABLE telegram_pet_guidance_notices/);
assert.match(migration, /PRIMARY KEY \(telegram_id, notice_key\)/);
const db = new DatabaseSync(':memory:');
db.exec(`
  PRAGMA foreign_keys = ON;
  CREATE TABLE telegram_pet_profiles (telegram_id TEXT PRIMARY KEY, pet_xp INTEGER DEFAULT 0);
  INSERT INTO telegram_pet_profiles (telegram_id,pet_xp) VALUES ('player-1',4200);
`);
db.exec(migration);
db.prepare(`INSERT INTO telegram_pet_guidance_notices
  (telegram_id, notice_key, notice_type, title, detail, callback_data)
  VALUES (?, ?, ?, ?, ?, ?)`).run('player-1', 'feature:pet_arena', 'feature', 'Pet Arena unlocked', 'Fight now.', 'pet:arena');
assert.throws(() => db.prepare(`INSERT INTO telegram_pet_guidance_notices
  (telegram_id, notice_key, notice_type, title, detail, callback_data)
  VALUES (?, ?, ?, ?, ?, ?)`).run('player-1', 'feature:pet_arena', 'feature', 'Duplicate', '', 'pet:arena'), /UNIQUE constraint failed/);
db.prepare(`UPDATE telegram_pet_guidance_notices SET shown_at = CURRENT_TIMESTAMP WHERE telegram_id = 'player-1'`).run();

db.exec(`
  CREATE TABLE telegram_pet_inventory (
    telegram_id TEXT NOT NULL, asset_type TEXT NOT NULL, asset_key TEXT NOT NULL, quantity INTEGER NOT NULL,
    PRIMARY KEY (telegram_id, asset_type, asset_key)
  );
  CREATE TABLE telegram_pet_material_balances (
    telegram_id TEXT NOT NULL, material_key TEXT NOT NULL, quantity INTEGER NOT NULL,
    PRIMARY KEY (telegram_id, material_key)
  );
  CREATE TABLE telegram_pet_boss_victories (
    telegram_id TEXT NOT NULL, boss_id TEXT NOT NULL, victories INTEGER NOT NULL,
    PRIMARY KEY (telegram_id, boss_id)
  );
  CREATE TABLE telegram_pet_relics (
    telegram_id TEXT NOT NULL, relic_id TEXT NOT NULL,
    PRIMARY KEY (telegram_id, relic_id)
  );
  CREATE TABLE telegram_pet_season_slots (pet_id TEXT PRIMARY KEY,telegram_id TEXT,season_key TEXT,slot_number INTEGER,acquisition_type TEXT,status TEXT,created_at TEXT,updated_at TEXT);
  CREATE TABLE telegram_pet_instances (pet_id TEXT PRIMARY KEY,telegram_id TEXT,season_key TEXT,slot_number INTEGER,status TEXT,pet_xp INTEGER DEFAULT 0);
  CREATE TABLE telegram_pet_active_slots (telegram_id TEXT PRIMARY KEY,pet_id TEXT,season_key TEXT);
  CREATE TABLE telegram_pet_evolutions_by_pet (pet_id TEXT,telegram_id TEXT,evolution_id TEXT,stage INTEGER);
  CREATE TABLE telegram_pet_growth_marks (pet_id TEXT,telegram_id TEXT,season_key TEXT,earned_day TEXT);
  CREATE TABLE telegram_pet_weekly_crests (pet_id TEXT,telegram_id TEXT,season_key TEXT,qualification_week INTEGER);
  INSERT INTO telegram_pet_season_slots VALUES ('pet-1','player-1','s1',1,'free','active','2026-01-01',CURRENT_TIMESTAMP);
  INSERT INTO telegram_pet_instances VALUES ('pet-1','player-1','s1',1,'active',4200);
  INSERT INTO telegram_pet_active_slots VALUES ('player-1','pet-1','s1');
  INSERT INTO telegram_pet_evolutions_by_pet VALUES ('pet-1','player-1','moon_egg',0);
  INSERT INTO telegram_pet_growth_marks VALUES
    ('pet-1','player-1','s1','2026-01-01'),('pet-1','player-1','s1','2026-01-02'),('pet-1','player-1','s1','2026-01-03'),
    ('pet-1','player-1','s1','2026-01-04'),('pet-1','player-1','s1','2026-01-05'),('pet-1','player-1','s1','2026-01-06'),('pet-1','player-1','s1','2026-01-07');
  INSERT INTO telegram_pet_weekly_crests VALUES ('pet-1','player-1','s1',1);
  INSERT INTO telegram_pet_material_balances (telegram_id, material_key, quantity)
  VALUES ('player-1', 'scrap_metal', 3);
`);
class D1DatabaseAdapter {
  constructor(database) { this.database = database; }
  prepare(sql) {
    const statement = this.database.prepare(sql);
    let values = [];
    return {
      bind(...params) { values = params; return this; },
      async first() { return statement.get(...values) || null; },
      async all() { return { results: statement.all(...values).map((row) => ({ ...row })) }; },
      async run() { const result = statement.run(...values); return { meta: { changes: Number(result.changes || 0) } }; },
    };
  }
  async batch(statements) { return Promise.all(statements.map((statement) => statement.run())); }
}
const d1 = new D1DatabaseAdapter(db);
const identity = { current_stage: { evolution_id: 'moon_egg', stage: 0 } };
const blockedEvolution = await hooks.getPetEvolutionGuidance(d1, 'player-1', { pet_xp: 4200 }, identity);
assert.equal(blockedEvolution.name, 'Street Moonpet');
const stageTwo = await hooks.getPetEvolutionGuidance(d1, 'player-1', { pet_xp: 4200 }, { current_stage: { stage: 1 } });
const alleyGate = stageTwo.missing.find((entry) => entry.key === 'boss:alley_king');
assert.equal(alleyGate.required, 3);
assert.match(alleyGate.source, /room 10 of the official Daily Run/);
const alleyRoute = choosePetNextAction({ pet: healthyPet, evolution: { ...stageTwo, missing: [alleyGate] } });
assert.equal(alleyRoute.label, '🏃 Open Run Choices');
assert.equal(alleyRoute.callback_data, 'pet:run:choices');
assert.deepEqual(blockedEvolution.missing.map(({ key, current, required }) => ({ key, current, required })), [
  { key: 'material:scrap_metal', current: 3, required: 5 },
]);
db.prepare(`UPDATE telegram_pet_material_balances SET quantity = 5 WHERE telegram_id = 'player-1' AND material_key = 'scrap_metal'`).run();
assert.equal((await hooks.getPetEvolutionGuidance(d1, 'player-1', { pet_xp: 4200 }, identity)).ready, true);
db.prepare(`UPDATE telegram_pet_growth_marks SET season_key='season-0'`).run();
const seasonBlocked = await hooks.getPetEvolutionGuidance(d1, 'player-1', { pet_xp: 4200 }, identity);
assert.equal(seasonBlocked.ready, false, 'evidence from another season cannot make guidance ready');
assert.equal(seasonBlocked.authority_reason, 'requirements_not_met');
assert.match(seasonBlocked.missing[0].source, /active pet season/i, 'blocked guidance always explains the season-authority gate');
db.prepare(`UPDATE telegram_pet_growth_marks SET season_key='s1'`).run();
const noticeSource = { pet_id: 'pet-1', season_key: 's1' };
const earnedNotices = [{
  key: 'evolution-ready:street_moonpet', type: 'evolution_ready', title: 'Street Moonpet evolution is ready', detail: 'Evolve now.', callback_data: 'pet:evolve',
}];
const oneTime = await hooks.persistPetGuidanceNotices(d1, 'player-1', earnedNotices, noticeSource);
assert.equal(oneTime.length, 1);
assert.equal(oneTime[0].pet_id, 'pet-1');
assert.equal(oneTime[0].season_key, 's1');
assert.equal((await hooks.persistPetGuidanceNotices(d1, 'player-1', earnedNotices, noticeSource)).length, 1, 'an undelivered progression notice must remain pending');
await hooks.markPetGuidanceAfterDelivery(d1, 'player-1', oneTime, { ok: false });
assert.equal((await hooks.persistPetGuidanceNotices(d1, 'player-1', earnedNotices, noticeSource)).length, 1, 'a failed Telegram delivery must not consume the notice');
await hooks.markPetGuidanceAfterDelivery(d1, 'player-1', oneTime, { ok: true });
assert.equal((await hooks.persistPetGuidanceNotices(d1, 'player-1', earnedNotices, noticeSource)).length, 0, 'a successfully delivered progression notice must never repeat');

db.close();

const workerSource = fs.readFileSync(new URL('../workers/moonboys-api/worker.js', import.meta.url), 'utf8');
assert.match(workerSource, /case 'petcoach'/);
assert.match(workerSource, /payload === 'coach'/);
assert.match(workerSource, /Recommended Next Move/);
assert.match(workerSource, /getPetEvolutionGuidance/);
assert.match(workerSource, /buildPetGuidanceCandidates\(guidanceState \|\| \{\}\)/, 'scheduled alerts must generate current unlock candidates');
assert.match(workerSource, /markPetGuidanceAfterDelivery/, 'interactive notices must be acknowledged only after delivery');
assert.ok((workerSource.match(/telegram_pet_guidance_notices/g) || []).length >= 2);

console.log('Telegram Pets guided progression tests passed.');
