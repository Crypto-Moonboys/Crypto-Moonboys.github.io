import { dispatchRenderedPetAction } from './moonpet-mini-app-action-fixture.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { webcrypto, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import worker, { __petMediaTestHooks } from '../workers/moonboys-api/worker.js';

if (!globalThis.crypto) globalThis.crypto = webcrypto;

const schema = fs.readFileSync(new URL('../workers/moonboys-api/schema.sql', import.meta.url), 'utf8');
const workerSource = fs.readFileSync(new URL('../workers/moonboys-api/worker.js', import.meta.url), 'utf8');
const clientSource = fs.readFileSync(new URL('../js/moonpet-mini-app.js', import.meta.url), 'utf8');

const {
  buildPetMiniAppCapabilities,
  buildPetMiniAppCoreState,
  buildPetMiniAppState,
  ensureActivePetInstance,
  ensurePetStarterSeasonSlot,
  getPetMiniAppCombatEligibility,
  getPetSeasonInfo,
  processPetMiniAppAction,
} = __petMediaTestHooks;

class Statement {
  constructor(adapter, sql, args = []) { this.adapter = adapter; this.sql = sql; this.args = args; }
  bind(...args) { return new Statement(this.adapter, this.sql, args); }
  async first() {
    if (this.adapter.blockSeasonCompletionAuthority && /FROM telegram_pet_season_completions/i.test(this.sql)) {
      throw new Error('simulated_completion_authority_failure');
    }
    return this.adapter.database.prepare(this.sql).get(...this.args) || null;
  }
  async all() { return { results: this.adapter.database.prepare(this.sql).all(...this.args) }; }
  async run() {
    return this.adapter.runStatement(this.sql, this.args);
  }
}

class D1 {
  constructor() {
    this.database = new DatabaseSync(':memory:');
    this.blockLifecycleMaterializationForTelegramId = null;
    this.blockSeasonCompletionAuthority = false;
    this.database.exec(schema);
    this.database.exec(fs.readFileSync(new URL('../workers/moonboys-api/migrations/048_telegram_pet_player_expansion.sql', import.meta.url), 'utf8'));
    // These combat-gate fixtures deliberately allow isolated completion markers.
    installSeasonCompletionMarkerTable(this);
    for (const seasonMigration of ['058_telegram_pet_season_completion.sql', '061_moonpet_season_economy_calibration.sql']) {
      this.database.exec(fs.readFileSync(new URL('../workers/moonboys-api/migrations/' + seasonMigration, import.meta.url), 'utf8'));
    }
  }
  prepare(sql) { return new Statement(this, sql); }
  runStatement(sql, args = []) {
    if (
      this.blockLifecycleMaterializationForTelegramId
      && /INSERT(?:\s+OR\s+IGNORE)?\s+INTO\s+telegram_pet_lifecycle_by_pet/i.test(sql)
      && args.includes(this.blockLifecycleMaterializationForTelegramId)
    ) {
      throw new Error('simulated_missing_lifecycle_authority');
    }
    if (this.database.prepare(sql).columns().length) {
      const results = this.database.prepare(sql).all(...args);
      return { results, meta: { changes: /\bRETURNING\b/i.test(sql) ? results.length : 0 } };
    }
    const result = this.database.prepare(sql).run(...args);
    return { results: [], meta: { changes: Number(result.changes || 0) } };
  }
  async batch(statements) {
    this.database.exec('BEGIN IMMEDIATE');
    try {
      const results = [];
      for (const statement of statements) {
        results.push(this.runStatement(statement.sql, statement.args));
      }
      this.database.exec('COMMIT');
      return results;
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }
}

function installSeasonCompletionMarkerTable(db) {
  db.database.exec(`CREATE TABLE IF NOT EXISTS telegram_pet_achievements (
    telegram_id TEXT NOT NULL,
    achievement_id TEXT NOT NULL,
    progress INTEGER NOT NULL DEFAULT 0,
    target INTEGER NOT NULL,
    unlocked_at DATETIME,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (telegram_id, achievement_id)
  );

  CREATE TABLE IF NOT EXISTS telegram_pet_season_completions (
    pet_id TEXT NOT NULL,
    telegram_id TEXT NOT NULL,
    season_key TEXT NOT NULL,
    completed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    legendary_evolution_id TEXT NOT NULL,
    growth_marks_earned INTEGER NOT NULL,
    weekly_crests_earned INTEGER NOT NULL,
    authority_version INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (pet_id, season_key)
  )`);
}

function seedUser(db, telegramId, name = telegramId, petXp = 3240) {
  db.database.prepare('INSERT OR IGNORE INTO telegram_users (telegram_id, first_name, xp, level) VALUES (?, ?, 0, 1)')
    .run(telegramId, name);
  db.database.prepare(`INSERT OR IGNORE INTO telegram_pet_profiles
    (telegram_id, pet_name, pet_xp, level, health, energy, happiness, cleanliness, moon_gold)
    VALUES (?, ?, ?, 20, 100, 100, 90, 90, 100)`).run(telegramId, name, petXp);
}

function markSeasonComplete(db, telegramId, seasonKey = getPetSeasonInfo(new Date()).key) {
  db.database.prepare(`INSERT OR IGNORE INTO telegram_pet_season_completions
    (pet_id, telegram_id, season_key, completed_at, legendary_evolution_id, growth_marks_earned, weekly_crests_earned, authority_version)
    VALUES (?, ?, ?, CURRENT_TIMESTAMP, 'lunar_legend', 90, 13, 1)`)
    .run(`pet:${telegramId}:${seasonKey}:1`, telegramId, seasonKey);
}

async function setActivePetLifecyclePhase(db, telegramId, phase) {
  await ensurePetStarterSeasonSlot(db, telegramId);
  const pet = await ensureActivePetInstance(db, telegramId);
  db.database.prepare(`INSERT INTO telegram_pet_lifecycle_by_pet
    (pet_id, telegram_id, identity_seed, phase, incubation_json, innate_traits_json)
    VALUES (?, ?, ?, ?, '{}', '[]')
    ON CONFLICT(pet_id) DO UPDATE SET phase=excluded.phase, updated_at=CURRENT_TIMESTAMP`)
    .run(pet.pet_id, telegramId, `readiness:${telegramId}:${phase}`, phase);
  db.database.prepare('UPDATE telegram_pet_instances SET stage=? WHERE pet_id=? AND telegram_id=?')
    .run(phase, pet.pet_id, telegramId);
  return pet;
}

async function act(db, telegramId, action, payload = {}) {
  return dispatchRenderedPetAction(db, telegramId, { id: telegramId, first_name: telegramId }, {
    action,
    request_id: `readiness:${telegramId}:${action}:${randomUUID()}`,
    ...payload,
  }, BOT_TOKEN);
}

function countCombatRows(db, telegramId) {
  return {
    arenaQueue: db.database.prepare('SELECT COUNT(*) AS count FROM telegram_pet_arena_queue WHERE telegram_id=?').get(telegramId).count,
    arenaBattles: db.database.prepare(`SELECT COUNT(*) AS count FROM telegram_pet_arena_battles
      WHERE player1_telegram_id=? OR player2_telegram_id=?`).get(telegramId, telegramId).count,
    kaijuQueue: db.database.prepare('SELECT COUNT(*) AS count FROM telegram_pet_kaiju_queue WHERE telegram_id=?').get(telegramId).count,
    kaijuMatches: db.database.prepare(`SELECT COUNT(*) AS count FROM telegram_pet_kaiju_matches
      WHERE player1_telegram_id=? OR player2_telegram_id=?`).get(telegramId, telegramId).count,
  };
}

function extractTestExport(source, name) {
  const startMarker = `// TEST-EXPORT: ${name}:start`;
  const endMarker = `// TEST-EXPORT: ${name}:end`;
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `${name} test export must exist`);
  const bodyStart = source.indexOf('\n', start + startMarker.length);
  const end = source.indexOf(endMarker, bodyStart + 1);
  assert.notEqual(end, -1, `${name} test export must have an end marker`);
  return source.slice(bodyStart + 1, end);
}

function routeBlock(route) {
  const marker = `path === '${route}'`;
  const start = workerSource.indexOf(marker);
  assert.notEqual(start, -1, `${route} route must exist`);
  const nextRoute = workerSource.indexOf("\n    if (path === '", start + marker.length);
  return workerSource.slice(start, nextRoute === -1 ? workerSource.length : nextRoute);
}

const encoder = new TextEncoder();
async function hmac(keyBytes, value) {
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', key, encoder.encode(value));
}

function hex(bytes) {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function buildInitData(botToken, telegramId) {
  const fields = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    query_id: `readiness-${telegramId}`,
    user: JSON.stringify({ id: Number(telegramId), first_name: `Player ${telegramId}` }),
  });
  const check = Array.from(fields.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${key}=${value}`).join('\n');
  const secret = await hmac(encoder.encode('WebAppData'), botToken);
  fields.set('hash', hex(await hmac(secret, check)));
  return fields.toString();
}

async function postAppRoute(path, db, telegramId, body = {}) {
  const response = await worker.fetch(new Request(`https://moonboys-api.test${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': `127.0.0.${String(telegramId).slice(-1) || '1'}` },
    body: JSON.stringify({ init_data: await buildInitData(BOT_TOKEN, telegramId),
      displayed_pet_id: path.endsWith('/action') ? db.database.prepare('SELECT pet_id FROM telegram_pet_active_slots WHERE telegram_id=?').get(telegramId)?.pet_id : undefined, ...body }),
  }), { DB: db, TELEGRAM_BOT_TOKEN: BOT_TOKEN, RATE_LIMIT_PUBLIC_PER_MINUTE: '1000', RATE_LIMIT_TELEGRAM_PER_MINUTE: '1000' });
  return { status: response.status, body: await response.json() };
}

const BOT_TOKEN = '123456:test_bot_token';
const db = new D1();

const missingCapabilityRuntime = new Function(
  'state',
  `${extractTestExport(clientSource, 'capabilityCombatHelper')}; return { combatCapability, hasCombatUnlocked };`,
)({});
assert.equal(missingCapabilityRuntime.hasCombatUnlocked(), false, 'missing capability payload must fail closed');
assert.equal(missingCapabilityRuntime.combatCapability({}).reason, 'capability_unavailable', 'missing capability payload must expose capability_unavailable');

const newState = await buildPetMiniAppState(db, '100001', BOT_TOKEN);
assert.equal(newState.adopted, false, 'new player state must stay unadopted');
assert.equal(newState.capabilities_version, 1, 'new player state must expose capability contract v1');
assert.ok(newState.capabilities?.systems, 'new player state must include systems capabilities');
assert.equal(newState.capabilities.combat.unlocked, false, 'new players cannot enter combat');

seedUser(db, '100002', 'Egg Player');
await setActivePetLifecyclePhase(db, '100002', 'egg');
const eggAction = await act(db, '100002', 'arena_matchmake');
assert.equal(eggAction.accepted, false, 'egg users cannot enter combat');
assert.equal(eggAction.capabilities_version, 1, 'combat action rejections include capability state');
assert.equal(eggAction.capabilities?.combat?.unlocked, false, 'combat rejection returns nested capability authority');

seedUser(db, '100003', 'Hatched Player');
await setActivePetLifecyclePhase(db, '100003', 'adult');
const hatchedEligibility = await getPetMiniAppCombatEligibility(db, '100003');
assert.equal(hatchedEligibility.combat_unlocked, true, 'hatched active pets unlock current beta combat without completed Season authority');
assert.equal(hatchedEligibility.arena_unlocked, true, 'level 10+ hatched active pets unlock Arena without completed Season authority');
assert.equal(hatchedEligibility.kaiju_unlocked, true, 'hatched active pets unlock Kaiju without completed Season authority');
assert.equal(hatchedEligibility.reason, 'combat_unlocked');
assert.notEqual((await act(db, '100003', 'arena_matchmake')).reason, 'completed_season_pet_required',
  'level 10+ hatched active pet can enter Arena without completed-season authority');

seedUser(db, '100007', 'Low Arena Player', 800);
await setActivePetLifecyclePhase(db, '100007', 'adult');
const lowArenaEligibility = await getPetMiniAppCombatEligibility(db, '100007');
assert.equal(lowArenaEligibility.combat_unlocked, true, 'below-Arena-level hatched pets still have current combat authority');
assert.equal(lowArenaEligibility.arena_unlocked, false, 'hatched pets below Arena level cannot enter Arena');
assert.equal(lowArenaEligibility.kaiju_unlocked, true, 'Kaiju does not require completed-season authority');
assert.equal(lowArenaEligibility.arena_reason, 'arena_level_locked');
assert.equal((await act(db, '100007', 'arena_matchmake')).reason, 'arena_level_locked');
assert.notEqual((await act(db, '100007', 'kaiju_start')).reason, 'completed_season_pet_required',
  'Kaiju uses its current-game gate and does not require completed-season authority');

seedUser(db, '100004', 'Completed Egg');
markSeasonComplete(db, '100004');
await setActivePetLifecyclePhase(db, '100004', 'egg');
const completedEggEligibility = await getPetMiniAppCombatEligibility(db, '100004');
assert.equal(completedEggEligibility.combat_unlocked, false, 'completed Season pet plus active egg remains locked');
assert.equal(completedEggEligibility.reason, 'moon_egg_must_hatch');
assert.equal((await act(db, '100004', 'kaiju_matchmake')).reason, 'moon_egg_must_hatch',
  'completed Season pet plus active egg rejects combat with moon_egg_must_hatch');

seedUser(db, '100005', 'Completed Adult');
markSeasonComplete(db, '100005');
await setActivePetLifecyclePhase(db, '100005', 'adult');
const completedAdultEligibility = await getPetMiniAppCombatEligibility(db, '100005');
assert.equal(completedAdultEligibility.combat_unlocked, true, 'completed Season pet plus hatched active pet passes current combat gate');
assert.equal(buildPetMiniAppCapabilities(completedAdultEligibility).systems.arena.state, 'AVAILABLE');
assert.notEqual((await act(db, '100005', 'arena_matchmake')).reason, 'completed_season_pet_required',
  'completed hatched users are not blocked by any completed-season combat gate');
db.blockSeasonCompletionAuthority = true;
const completionAuthorityFailure = await getPetMiniAppCombatEligibility(db, '100005');
assert.equal(completionAuthorityFailure.arena_unlocked, true,
  'current combat has no dependency on retired post-season completion gates');
db.blockSeasonCompletionAuthority = false;

seedUser(db, '100006', 'Missing Lifecycle');
markSeasonComplete(db, '100006');
await ensurePetStarterSeasonSlot(db, '100006');
const missingLifecyclePet = await ensureActivePetInstance(db, '100006');
db.database.prepare('DELETE FROM telegram_pet_lifecycle_by_pet WHERE pet_id=? AND telegram_id=?')
  .run(missingLifecyclePet.pet_id, '100006');
db.blockLifecycleMaterializationForTelegramId = '100006';
const missingLifecycleEligibility = await getPetMiniAppCombatEligibility(db, '100006');
assert.equal(missingLifecycleEligibility.combat_authority_available, false, 'failed lifecycle reads must be unavailable, not a normal combat lock');
assert.equal(missingLifecycleEligibility.reason, 'combat_authority_unavailable');
const missingLifecycleCountsBefore = countCombatRows(db, '100006');
const missingLifecycleAction = await act(db, '100006', 'arena_matchmake');
assert.equal(missingLifecycleAction.accepted, false, 'missing lifecycle combat action must reject');
assert.equal(missingLifecycleAction.reason, 'combat_authority_unavailable');
assert.equal(missingLifecycleAction.capabilities_version, 1);
assert.equal(missingLifecycleAction.capabilities?.combat?.state, 'UNAVAILABLE');
assert.equal(missingLifecycleAction.capabilities?.combat?.unlocked, false);
assert.equal(
  missingLifecycleAction.capabilities?.combat?.requirements?.active_pet_lifecycle_known,
  false,
  'missing lifecycle combat action must expose failed lifecycle requirement',
);
assert.deepEqual(countCombatRows(db, '100006'), missingLifecycleCountsBefore, 'missing lifecycle combat action creates no queue, match, or battle writes');
db.blockLifecycleMaterializationForTelegramId = null;

const prestigeResult = await act(db, '100005', 'prestige');
assert.equal(prestigeResult.accepted, false, 'Prestige cannot be invoked from crafted Mini App actions');
assert.equal(prestigeResult.reason, 'mini_app_action_invalid', 'removed Prestige has no action handler');
const weeklyJourney = buildPetMiniAppCapabilities(completedAdultEligibility).weekly_journey;
assert.equal(weeklyJourney.reason, 'weekly_journey_authority_syncing', 'Weekly Journey fails closed until authority summary is present');
assert.equal(weeklyJourney.active, false, 'Weekly Journey remains inactive without authority data');

const lockedCountsBefore = countCombatRows(db, '100004');
for (const action of ['arena_start', 'arena_matchmake', 'kaiju_start', 'kaiju_matchmake', 'kaiju_card']) {
  const result = await act(db, '100004', action, { match_id: 'locked-match' });
  assert.equal(result.accepted, false, `${action} must reject active eggs`);
  assert.equal(result.capabilities_version, 1, `${action} rejection must include capability contract version`);
  assert.equal(result.capabilities?.combat?.reason, 'moon_egg_must_hatch', `${action} rejection must include combat capability state`);
}
assert.deepEqual(countCombatRows(db, '100004'), lockedCountsBefore, 'locked combat actions create no queue, match, or battle writes');

db.database.prepare(`INSERT INTO telegram_pet_arena_queue
  (id, chat_id, telegram_id, rank_bucket, pet_snapshot_json, status)
  VALUES ('readiness-arena-owned', 'mini:arena:global', '100004', 'silver', '{}', 'waiting'),
         ('readiness-arena-other', 'mini:arena:global', '100003', 'silver', '{}', 'waiting')`).run();
assert.equal((await act(db, '100004', 'arena_queue_cancel')).reason, 'arena_queue_cancelled', 'stale Arena queue cleanup works for caller-owned state');
assert.equal(db.database.prepare("SELECT status FROM telegram_pet_arena_queue WHERE id='readiness-arena-other'").get().status, 'waiting',
  'stale Arena queue cleanup must not clear another player queue');

db.database.prepare(`INSERT INTO telegram_pet_kaiju_queue
  (id, chat_id, telegram_id, status)
  VALUES ('readiness-kaiju-owned', 'mini:kaiju:global', '100004', 'waiting'),
         ('readiness-kaiju-other', 'mini:kaiju:global', '100003', 'waiting')`).run();
assert.equal((await act(db, '100004', 'kaiju_queue_cancel')).reason, 'kaiju_queue_cancelled', 'stale Kaiju queue cleanup works for caller-owned state');
assert.equal(db.database.prepare("SELECT status FROM telegram_pet_kaiju_queue WHERE id='readiness-kaiju-other'").get().status, 'waiting',
  'stale Kaiju queue cleanup must not clear another player queue');

db.database.prepare(`INSERT INTO telegram_pet_kaiju_matches
  (id, match_id, chat_id, mode, status, player1_telegram_id)
  VALUES ('readiness-solo-row', 'readiness-solo', 'mini:kaiju:100004', 'solo', 'selecting', '100004')`).run();
assert.equal((await act(db, '100004', 'kaiju_match_cancel', { match_id: 'readiness-solo' })).reason, 'kaiju_match_cancelled',
  'stale solo Kaiju cleanup works for caller-owned stale state');
assert.equal(db.database.prepare("SELECT status FROM telegram_pet_kaiju_matches WHERE match_id='readiness-solo'").get().status, 'cancelled');

db.database.prepare(`INSERT INTO telegram_pet_kaiju_matches
  (id, match_id, chat_id, mode, status, player1_telegram_id, player2_telegram_id)
  VALUES ('readiness-group-row', 'readiness-group', 'mini:kaiju:global', 'group', 'selecting', '100004', '100005')`).run();
for (const telegramId of ['100004', '100005']) {
  const result = await act(db, telegramId, 'kaiju_match_cancel', { match_id: 'readiness-group' });
  assert.equal(result.accepted, false, 'active multiplayer Kaiju cannot be cancelled through stale cleanup');
  assert.equal(result.reason, 'kaiju_match_not_found');
}
assert.equal(db.database.prepare("SELECT status FROM telegram_pet_kaiju_matches WHERE match_id='readiness-group'").get().status, 'selecting',
  'active multiplayer Kaiju remains active after stale cleanup attempts');

const completedAdultState = await buildPetMiniAppState(db, '100005', BOT_TOKEN);
assert.equal(completedAdultState.capabilities_version, 1, 'Mini App state includes capabilities_version: 1');
assert.ok(completedAdultState.capabilities?.systems, 'Mini App state includes capabilities.systems');
for (const duplicateField of ['has_completed_season_pet', 'combat_unlocked', 'combat_eligibility']) {
  assert.equal(Object.prototype.hasOwnProperty.call(completedAdultState, duplicateField), false,
    `Mini App state must not serialize duplicate top-level ${duplicateField}`);
}

const stateRoute = routeBlock('/telegram-pets/app/state');
assert.match(
  stateRoute,
  /const response = await timings\.measure\('response_serialization', \(\) => json\(\{ ok: true, state \}\)\);[\s\S]*return response;/,
  '/telegram-pets/app/state must return the canonical Mini App state envelope',
);
assert.match(
  stateRoute,
  /body\.mode === 'core'[\s\S]*buildPetMiniAppCoreState\(env\.DB, verified\.telegramId, \{ timings, pocketCare: body\.pocket_care === true \}\)[\s\S]*buildPetMiniAppState/,
  '/telegram-pets/app/state must support a lightweight core bootstrap while retaining full state hydration',
);
const actionRoute = routeBlock('/telegram-pets/app/action');
assert.match(
  actionRoute,
  /serializePetMiniAppActionResult\(\s*result\s*,\s*state\?\.guidance\?\.identity\s*,\s*verified\.telegramId\s*\)/,
  '/telegram-pets/app/action must serialize action rejections through the Mini App result contract',
);
assert.match(
  actionRoute,
  /const\s+state\s*=\s*await\s+buildPetMiniAppState/,
  '/telegram-pets/app/action must refresh state after mutations/rejections',
);
assert.match(
  actionRoute,
  /body\.response_mode === 'result_only'[\s\S]*state:\s*null[\s\S]*state_pending:\s*true/,
  '/telegram-pets/app/action must expose an opt-in mutation-only response before full state hydration',
);
assert.doesNotMatch(
  actionRoute,
  /mirrorPetProfileToActiveInstance/,
  '/telegram-pets/app/action must not overwrite instance-owned rewards from a stale compatibility profile',
);
assert.match(
  actionRoute,
  /result\s*=\s*await\s+runAndReconcilePetMiniAppAction\(env\.DB, verified\.telegramId, verified\.user, body, env\.TELEGRAM_BOT_TOKEN\)/,
  '/telegram-pets/app/action must run authority-aware reconciliation after an action',
);
assert.match(
  workerSource,
  /async function runAndReconcilePetMiniAppAction\(db, telegramId, user, body, botToken\) \{\s*await getPetProfile\(db, telegramId\);\s*const result = await processPetMiniAppAction\(db, telegramId, user, body, botToken\);[\s\S]*?return preserveCommittedPetActionResult\(result, async \(\) => \{\s*await getPetProfile\(db, telegramId\);\s*return result;/,
  'The shared action runner must reconcile the authoritative pet and preserve committed receipts',
);
assert.doesNotMatch(workerSource, /path === '\/telegram-pets\/app\/sanctuary'/, 'retired Sanctuary route is removed');

const routeDb = new D1();
seedUser(routeDb, '200004', 'Route Egg');
markSeasonComplete(routeDb, '200004');
await setActivePetLifecyclePhase(routeDb, '200004', 'egg');
const stateSmoke = await postAppRoute('/telegram-pets/app/state', routeDb, '200004');
assert.equal(stateSmoke.status, 200, '/telegram-pets/app/state smoke route returns 200');
assert.equal(stateSmoke.body.state.capabilities_version, 1, '/telegram-pets/app/state response includes capabilities_version: 1');
assert.ok(stateSmoke.body.state.capabilities?.systems, '/telegram-pets/app/state response includes capabilities.systems');
const coreStateSmoke = await postAppRoute('/telegram-pets/app/state', routeDb, '200004', { mode: 'core' });
assert.equal(coreStateSmoke.status, 200, '/telegram-pets/app/state core smoke route returns 200');
assert.equal(coreStateSmoke.body.state.hydration?.full, false, 'core state marks itself as not fully hydrated');
assert.equal(coreStateSmoke.body.state.hydration?.mode, 'core', 'core state identifies its hydration mode');
assert.equal(coreStateSmoke.body.state.season_slots?.hydrated, false, 'core state exposes lightweight slot ownership only');
assert.ok(coreStateSmoke.body.state.pet, 'core state includes the active pet');
assert.ok(coreStateSmoke.body.state.lifecycle, 'core state includes lifecycle authority');
for (const heavy of ['contracts','live_systems','leaderboard','arena','kaiju','daily_journey','weekly_journey','season_finales']) {
  assert.equal(coreStateSmoke.body.state[heavy], undefined, `core route must not hydrate ${heavy}`);
}
const directCore = await buildPetMiniAppCoreState(routeDb, '200004');
assert.equal(directCore.pet.pet_id, coreStateSmoke.body.state.pet.pet_id, 'route core state matches direct core authority');

assert.equal(coreStateSmoke.body.state.pocket_care, undefined, 'ordinary core reads do not include Pocket care data');
const pocketCore = await postAppRoute('/telegram-pets/app/state', routeDb, '200004', { mode: 'core', pocket_care: true });
assert.equal(pocketCore.status, 200);
assert.equal(pocketCore.body.state.pet.pet_id, coreStateSmoke.body.state.pet.pet_id);
assert.deepEqual(pocketCore.body.state.pocket_care.completed, [], 'an egg has no accepted daily care');
assert.match(pocketCore.body.state.pocket_care.utc_day, /^\d{4}-\d{2}-\d{2}$/);

const missionsSmoke = await postAppRoute('/telegram-pets/app/state', routeDb, '200004', { mode: 'missions' });
assert.equal(missionsSmoke.status, 200);
assert.equal(missionsSmoke.body.state.hydration.mode, 'missions');
assert.deepEqual(missionsSmoke.body.state.hydration.modules, ['missions']);
assert.ok(missionsSmoke.body.state.contracts);
assert.ok(missionsSmoke.body.state.daily_journey);
assert.ok(missionsSmoke.body.state.guidance.missions.length);
assert.equal(missionsSmoke.body.state.live_systems, undefined);
assert.equal(missionsSmoke.body.state.lifecycle.species_id, null, 'Missions retains egg identity privacy');
const missionActionSmoke = await postAppRoute('/telegram-pets/app/action', routeDb, '200004', {
  action: 'contract_start', request_id: 'missions:egg-contract', state_mode: 'missions',
});
assert.equal(missionActionSmoke.status, 409, 'Missions action keeps the server hatch gate');
assert.equal(missionActionSmoke.body.state.hydration.mode, 'missions', 'Missions mutation refresh avoids the full projection');


const retiredRoute = await postAppRoute('/telegram-pets/app/sanctuary', routeDb, '200004');
assert.equal(retiredRoute.status, 404, 'retired route is absent rather than an unwired success stub');

const actionSmokeBefore = countCombatRows(routeDb, '200004');
const actionSmoke = await postAppRoute('/telegram-pets/app/action', routeDb, '200004', { action: 'kaiju_matchmake', request_id: 'route:locked-kaiju' });
assert.equal(actionSmoke.status, 409, '/telegram-pets/app/action returns conflict for locked combat action');
assert.equal(actionSmoke.body.result.reason, 'moon_egg_must_hatch', 'route-level action rejection returns combat lock reason');
assert.equal(actionSmoke.body.result.capabilities_version, 1, 'route-level action rejection includes capability contract version');
assert.ok(actionSmoke.body.result.capabilities?.combat, 'route-level action rejection includes capability state');
assert.equal(actionSmoke.body.state.capabilities_version, 1, 'route-level action refreshed state includes capability contract version');
assert.equal(actionSmoke.body.state.capabilities?.combat?.state, 'LOCKED', 'route-level action refreshed state agrees combat is locked');
assert.equal(actionSmoke.body.state.capabilities?.combat?.unlocked, false, 'route-level action refreshed state agrees combat is unavailable');
assert.equal(actionSmoke.body.state.capabilities?.combat?.reason, 'moon_egg_must_hatch', 'route-level action refreshed state agrees on lock reason');
assert.equal(
  actionSmoke.body.state.capabilities?.combat?.requirements?.active_pet_hatched,
  false,
  'route-level action refreshed state preserves active egg requirement',
);
for (const duplicateField of ['has_completed_season_pet', 'combat_unlocked', 'combat_eligibility']) {
  assert.equal(
    Object.prototype.hasOwnProperty.call(actionSmoke.body.state, duplicateField),
    false,
    `/telegram-pets/app/action refreshed state must not serialize duplicate ${duplicateField}`,
  );
}
assert.deepEqual(countCombatRows(routeDb, '200004'), actionSmokeBefore, 'locked route-level combat action creates no queue/match/battle writes');

seedUser(routeDb, '200005', 'Fast Care Player');
const fastCarePet = await setActivePetLifecyclePhase(routeDb, '200005', 'adult');
const adultCoreBeforeCache = await postAppRoute('/telegram-pets/app/state', routeDb, '200005', { mode: 'core' });
assert.equal(adultCoreBeforeCache.status, 200, 'adult core HOME state loads');
assert.equal(adultCoreBeforeCache.body.state.guidance.daily_cache.available, true,
  'core HOME keeps the once-per-day Daily Cache claim available');
assert.equal(adultCoreBeforeCache.body.state.guidance.daily_cache.claimed, false,
  'unclaimed Daily Cache is not rendered as already collected');

routeDb.database.prepare("UPDATE telegram_pet_lifecycle_by_pet SET species_id='neon_raccoon', phase='adult' WHERE pet_id=?")
  .run(fastCarePet.pet_id);
routeDb.database.prepare(`INSERT OR REPLACE INTO telegram_pet_evolutions_by_pet
  (pet_id,telegram_id,evolution_id,stage,unlock_event_key)
  VALUES (?,?,'street_moonpet',1,'readiness-stage-one')`).run(fastCarePet.pet_id, '200005');
const stageOneCore = await postAppRoute('/telegram-pets/app/state', routeDb, '200005', { mode: 'core' });
assert.equal(stageOneCore.body.state.lifecycle.art_identity_id, null,
  'core HOME must not reveal Stage-1 future art identity');
assert.equal(stageOneCore.body.state.lifecycle.species_id, null,
  'core HOME must not reveal Stage-1 species');
assert.equal(stageOneCore.body.state.pet.art_identity_id, null,
  'core HOME pet projection must not leak Stage-1 future identity');
assert.equal(stageOneCore.body.state.pet.display_name, 'UNKNOWN',
  'core HOME Stage-1 display name remains hidden');

const stageOneMissions = await postAppRoute('/telegram-pets/app/state', routeDb, '200005', { mode: 'missions' });
assert.equal(stageOneMissions.status, 200);
assert.equal(stageOneMissions.body.state.lifecycle.art_identity_id, null);
assert.equal(stageOneMissions.body.state.pet.art_identity_id, null);
assert.equal(stageOneMissions.body.state.pet.display_name, 'UNKNOWN');
assert.equal(stageOneMissions.body.state.guidance.daily_cache.syncing, false);
assert.equal(stageOneMissions.body.state.guidance.identity.current_stage.evolution_id, 'street_moonpet');

const missionsContract = await postAppRoute('/telegram-pets/app/action', routeDb, '200005', {
  action: 'contract_start', request_id: 'route:missions-contract', state_mode: 'missions',
  pet_id: fastCarePet.pet_id, sequence: stageOneMissions.body.state.contracts.next_sequence,
  goal: 'escort', build: 'bruiser', tier: 1,
});
assert.equal(missionsContract.status, 200, JSON.stringify(missionsContract.body.result));
assert.equal(missionsContract.body.result.accepted, true);
assert.equal(missionsContract.body.state.hydration.mode, 'missions');
assert.equal(missionsContract.body.state.guidance.identity.current_stage.evolution_id, 'street_moonpet');
assert.ok(missionsContract.body.result.reaction, 'Missions Contract action attaches a reaction');
assert.doesNotMatch(missionsContract.body.result.reaction, /EGGYONE|Secret Bot/);
assert.equal(missionsContract.body.state.pet.art_identity_id, null, 'reaction metadata preserves Stage-1 privacy');

const fastCareSmoke = await postAppRoute('/telegram-pets/app/action', routeDb, '200005', {
  action: 'feed',
  request_id: 'route:fast-feed',
  response_mode: 'result_only',
});
assert.equal(fastCareSmoke.status, 200, 'fast care mutation returns immediately after authority settles');
assert.equal(fastCareSmoke.body.result.accepted, true, 'fast care response preserves accepted result authority');
assert.equal(fastCareSmoke.body.state, null, 'fast care response does not build the whole Mini App projection');
assert.equal(fastCareSmoke.body.state_pending, true, 'fast care response tells the client to reconcile state separately');
assert.ok(fastCareSmoke.body.result.pet, 'fast care response includes the updated authoritative pet patch');

console.log('telegram-pets-season-1-production-readiness.test.mjs passed');

const missingIdentitySmoke = await postAppRoute('/telegram-pets/app/action', routeDb, '200004', {
  action:'feed', displayed_pet_id:null, response_mode:'result_only', request_id:'route:missing-identity',
});
assert.equal(missingIdentitySmoke.status,409);
assert.equal(missingIdentitySmoke.body.result.reason,'displayed_pet_required');
assert.equal(missingIdentitySmoke.body.result.refresh_state,true,'the HTTP serializer preserves the immediate refresh instruction');
assert.equal(missingIdentitySmoke.body.state,null);
assert.deepEqual(countCombatRows(routeDb,'200004'),actionSmokeBefore);
