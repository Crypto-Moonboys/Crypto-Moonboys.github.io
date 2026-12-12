import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import { createRequire } from 'node:module';
import { __petMediaTestHooks as hooks } from '../workers/moonboys-api/worker.js';
import { previewEncounterChoice } from '../workers/moonboys-api/pets/choice-preview.js';
import { PET_MARKET_OFFERS } from '../workers/moonboys-api/pets/economy-expansion.js';
import { fixture } from './moonpet-audit-regression-fixture.mjs';
const guide = createRequire(import.meta.url)('../js/moonpet-guide.js');
const read = path => fs.readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const source = read('js/moonpet-mini-app.js');
const worker = read('workers/moonboys-api/worker.js');
const between = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
const block = name => between('// TEST-EXPORT: ' + name + ':start', '// TEST-EXPORT: ' + name + ':end');
const escape = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
function context() {
  const ctx = { state: { adopted: true, pet: { pet_id: 'guidance-pet', energy: 80 }, lifecycle: { phase: 'young' }, guidance: {}, cooldowns: { entries: [] }, entry_requirement: { eligible: true } },
    petActionRefreshRequired: false, escapeHtml: escape, playOptionsReady: () => true,
    number: value => Number(value || 0).toLocaleString('en-US'), words: value => String(value || '').replaceAll('_', ' '),
    cooldownRemainingSeconds: value => Number(value && value.remaining_seconds || 0),
    countdownText: () => 'Available in 2 minutes', countdownMarkup: () => '<span data-cooldown-expires-at="later">Available in 2 minutes</span>',
    post: () => { throw Error('Rendering must not request data'); },
    window: { setTimeout: () => { throw Error('Rendering must not create timers'); } } };
  vm.createContext(ctx); vm.runInContext(between('  function valueText(', '  function renderEconomy('), ctx);
  vm.runInContext(block('actionAvailability') + between('  function button(', '  var panelOpenState'), ctx);
  vm.runInContext(between('  function routeButton(', '  function objectiveRouteButton('), ctx);
  ctx.button('FEED', 'feed', {}, {});
  return ctx;
}
const actions = Object.keys(context().button.guidance);
for (const action of actions) test(`${action}: real button explains the action and preserves its payload`, () => {
  const ctx = context(), payload = { source_id: 'saved&"pet', amount: 17 };
  const html = ctx.button('VISIBLE OPTION', action, payload, { detail: 'LIVE COST 17 GOLD // LIVE REWARD 4 XP' });
  assert.match(html, /class="button-purpose"[^>]*>[^<]+<\/span>/);
  assert.match(html, /aria-label="VISIBLE OPTION"/);
  assert.match(html, /aria-description="[^"<>]+"/);
  assert.match(html, /LIVE COST 17 GOLD \/\/ LIVE REWARD 4 XP/);
  assert.ok(html.includes('data-payload="' + escape(JSON.stringify(payload)) + '"'));
  assert.doesNotMatch(html, /Review the displayed requirements and effect/);
  assert.doesNotMatch(html, / disabled/);
  const dispatch = worker.slice(worker.indexOf('async function processPetMiniAppAction'), worker.indexOf('function serializePetMiniAppActionResult'));
  assert.ok(dispatch.includes("'" + action + "'"), `description refers to an unwired action: ${action}`);
});

// Parse the second argument of actual button calls, including dynamic action choices.
function calledActions() {
  const result = new Set();
  for (const match of source.matchAll(/\bbutton\(/g)) {
    let depth = 0, quote = '', escaped = false, args = [''];
    for (let i = match.index + match[0].length; i < source.length; i++) {
      const char = source[i];
      if (quote) {
        args[args.length - 1] += char;
        if (escaped) escaped = false; else if (char === '\\') escaped = true; else if (char === quote) quote = '';
      } else if ('\'"`'.includes(char)) { quote = char; args[args.length - 1] += char; }
      else if ('([{'.includes(char)) { depth++; args[args.length - 1] += char; }
      else if (')]}'.includes(char)) { if (char === ')' && depth === 0) break; depth--; args[args.length - 1] += char; }
      else if (char === ',' && depth === 0) args.push('');
      else args[args.length - 1] += char;
    }
    const argument = String(args[1] || '').trim();
    const literal = argument.match(/^['"]([a-z_]+)['"]$/);
    if (literal) result.add(literal[1]);
    else if (argument.includes('?')) for (const branch of argument.matchAll(/[?:]\s*['"]([a-z_]+)['"]/g)) result.add(branch[1]);
    else assert.equal(argument, 'action', 'an unfamiliar computed action needs an explicit guidance audit');
  }
  return result;
}
test('every rendered mutation, including computed actions, has explicit guidance', () => {
  const ctx = context(), called = calledActions();
  assert.ok(called.size >= 60, 'audit must include the real dynamic action call sites');
  for (const action of called) assert.ok(Object.hasOwn(ctx.button.guidance, action), `missing help for rendered ${action}`);
  assert.equal(actions.length, 78, 'Radio, Weekly Bounty, Home, Furniture, room arrangements and Garden buttons require explicit purposes');
});

for (const kind of ['claim','spend','risk']) test(`${kind} uses words as well as color to highlight its consequence`, () => {
  const ctx = context(), action = kind === 'claim' ? 'daily_chest' : kind === 'spend' ? 'buy' : 'trade';
  const html = ctx.button('OPTION', action, {}, {});
  assert.match(html, new RegExp('action-' + kind));
  assert.match(html, new RegExp(kind === 'claim' ? 'CLAIM READY' : kind === 'spend' ? 'CHECK COST' : 'REVIEW RISK'));
});

test('cooldown, missing energy, egg gates and uncertainty keep their real disabled reasons', () => {
  const ctx = context();
  ctx.state.cooldowns.entries = [{ key: 'action:feed', remaining_seconds: 120 }];
  assert.match(ctx.button('FEED', 'feed'), / disabled/);
  assert.match(ctx.button('FEED', 'feed'), /Available in 2 minutes/);
  ctx.state.pet.energy = 2; assert.match(ctx.button('TRAIN', 'train'), /Requires 18 energy/);
  ctx.state.lifecycle.phase = 'egg'; assert.match(ctx.button('FEED', 'feed'), /HATCH REQUIRED/);
  assert.doesNotMatch(ctx.button('RECOVER', 'event_recover'), / disabled/);
  ctx.petActionRefreshRequired = true;
  const locked = ctx.button('CLAIM', 'daily_chest');
  assert.match(locked, /REFRESH REQUIRED/); assert.match(locked, /UNAVAILABLE/); assert.doesNotMatch(locked, /CLAIM READY/);
});

test('saved recovery and destructive choices explain their actual outcomes', () => {
  const ctx = context();
  assert.match(ctx.button('ABANDON', 'contract_step', { choice: 'abandon' }, { danger: true }), /no points or XP/);
  ctx.state.guidance.active_run = { settlement_pending: true };
  assert.match(ctx.button('FINISH', 'run_extract', {}), /action-claim/);
  assert.doesNotMatch(ctx.button('FINISH', 'run_extract', {}), /REVIEW RISK/);
  ctx.state.guidance.activity = { recovery_pending: true };
  assert.match(ctx.button('RECOVER', 'activity_claim', {}), /without paying twice/);
  assert.match(ctx.button('DELETE', 'delete_pet_slot'), /training is lost/);
});

test('menus always explain navigation without implying an immediate purchase or reward', () => {
  const ctx = context();
  for (const screen of ['home','missions','explore','work','economy','profile']) {
    const html = ctx.routeButton('OPEN', { screen, focus: 'target' });
    assert.match(html, /\/\/ NO COST/); assert.match(html, /button-purpose/);
    assert.ok(html.includes('data-jump="' + screen + '"'));
    assert.match(html, /without spending resources/);
  }
  assert.match(ctx.routeButton('REVIEW', { screen: 'economy' }, '<unsafe>'), /&lt;unsafe&gt;/);
});

test('saved run shortcuts distinguish daily attempts, standard loot and saved settlement', () => {
  const play = createRequire(import.meta.url)('../js/moonpet-play-options.js');
  const state = { adopted: true, lifecycle: { phase: 'young' }, pet: { energy: 12 }, run: { depth: 1 } };
  const shortcut = () => play.options(state).find(entry => entry.key === 'run');
  const standard = shortcut();
  assert.equal(standard.title, 'CONTINUE STANDARD MOON RUN');
  assert.match(standard.detail, /bank this run’s loot/);
  state.run.daily = true;
  const daily = shortcut();
  assert.equal(daily.title, 'CONTINUE OFFICIAL DAILY RUN');
  assert.match(daily.detail, /ends this account’s attempt for the UTC day/);
  assert.deepEqual([daily.screen, daily.focus], [standard.screen, standard.focus]);
  state.run.settlement_pending = true;
  assert.equal(shortcut().title, 'FINISH SAVED DAILY RUN');
});

test('care and delayed work controls distinguish their stat and reward effects', () => {
  const ctx = context();
  assert.match(ctx.button('SLEEP', 'sleep'), /Restore energy now/);
  assert.match(ctx.button('START SLEEP', 'activity_start', { activity_type: 'sleep' }), /Recover stats in the background/);
  assert.match(ctx.button('DRINK', 'energy_drink'), /without using a bag item/);
  assert.match(ctx.button('USE', 'use_item'), /Consume one bag item/);
  assert.match(ctx.button('HATCH', 'hatch'), /hidden until Stage 3/);
});


test('accessible descriptions reference purpose plus live price, reward, cooldown and lock text', () => {
  const ctx = context();
  const renders = [
    ctx.button('BUY', 'market_buy', {}, { detail: '17 GOLD // REWARD 2 ITEMS' }),
    ctx.button('TRAIN', 'train', {}, { disabled: true, detail: 'Requires 18 energy' }),
    ctx.button('FEED', 'feed', {}, { disabled: true, cooldown: { remaining_seconds: 120 } }),
    ctx.button('PLAY', 'play'),
  ];
  const seen = new Set();
  for (const html of renders) {
    const refs = html.match(/aria-describedby="([^"]+)"/)[1].split(' ');
    assert.equal(refs.length, html.includes('button-requirements') ? 2 : 1);
    for (const ref of refs) {
      assert.ok(html.includes('id="' + ref + '"'), 'accessible description must target real text');
      assert.ok(!seen.has(ref), 'repeated renders need unique description IDs');
      seen.add(ref);
    }
    assert.ok(refs[0].endsWith('-purpose'));
    if (refs.length === 2) assert.ok(refs[1].endsWith('-requirements'));
  }
  assert.match(renders[0], /id="[^"]+-requirements">Ready now \/\/ 17 GOLD \/\/ REWARD 2 ITEMS/);
  assert.match(renders[1], /id="[^"]+-requirements">LOCKED \/\/ Requires 18 energy/);
  assert.match(renders[2], /id="[^"]+-requirements"><span data-cooldown-expires-at/);
});

test('legacy danger styling does not turn reversible management into semantic risk', () => {
  const ctx = context();
  for (const action of ['notification_set', 'arena_queue_cancel', 'kaiju_queue_cancel', 'kaiju_match_cancel']) {
    const html = ctx.button('CANCEL', action, { enabled: false }, { danger: true });
    assert.match(html, /action-manage/);
    assert.doesNotMatch(html, /action-risk|REVIEW RISK| danger"/);
  }
  assert.match(ctx.button('ABANDON', 'contract_step', { choice: 'abandon' }), /action-risk/);
  for (const action of ['delete_pet_slot', 'arena_forfeit', 'activity_cancel', 'event_close', 'trade']) assert.match(ctx.button('OPTION', action), /REVIEW RISK/);
});


test('hatch entry prompts and timing never promise the later identity reveal', () => {
  assert.doesNotMatch(source, /REVEAL BOT|REVEAL NOT READY|Earliest reveal:|guaranteed reveal:|Journey progress starts after the reveal/);
  assert.match(source, /button\('HATCH BOT', 'hatch'/);
  assert.match(source, /statusLabel: incubation.ready \? '' : 'HATCH NOT READY'/);
  assert.match(source, /Earliest hatch: day/);
  assert.match(source, /guaranteed hatch: day/);
  assert.match(source, /HATCH BOT to start your companion’s breakout. Identity reveals at Stage 3./);
});

test('solo and player Kaiju card choices announce the actual Worker energy cost for every outcome', () => {
  const rewardsSource = worker.slice(worker.indexOf('const PET_KAIJU_RESULT_REWARDS = '), worker.indexOf('async function awardPetKaijuMatchResults'));
  const rewards = vm.runInNewContext(rewardsSource + '\nPET_KAIJU_RESULT_REWARDS;');
  const costText = `Settlement costs ${rewards.kaiju_loss.energy_cost} energy for a loss, ${rewards.kaiju_draw.energy_cost} for a draw or ${rewards.kaiju_win.energy_cost} for a win.`;
  for (const mode of ['solo', 'group']) {
    const ctx = context();
    ctx.state.kaiju = { match: { match_id: mode + '-match', mode } };
    const html = ctx.button('CARD // 90', 'kaiju_card', { match_id: mode + '-match', card_key: 'kong' }, { detail: 'ACTIVE POWER 90 // BEST POWER 90' });
    const purpose = html.match(/class="button-purpose"[^>]*>([^<]+)<\/span>/)[1];
    assert.ok(purpose.includes(costText));
    assert.ok(html.match(/aria-description="([^"]+)"/)[1].includes(costText));
    const purposeId = html.match(/class="button-purpose" id="([^"]+)"/)[1];
    assert.ok(html.match(/aria-describedby="([^"]+)"/)[1].split(' ').includes(purposeId));
    assert.match(html, /COMMIT CHOICE/);
    assert.match(html, /ACTIVE POWER 90 \/\/ BEST POWER 90/);
    assert.match(purpose, /rival’s card stays hidden/);
  }
});


test('Kaiju guidance highlights current category leaders, including ties, without changing payloads', () => {
  const expected = { pwr: ['god-dzilla'], size: ['mf-gidorah'], atk: ['mc-rodan', 'mecha-zilla'], def: ['mecha-zilla'], spd: ['moth-def'], lgcy: ['god-dzilla'] };
  const ctx = context();
  ctx.number = String; ctx.panelOpenState = {}; ctx.window.MoonpetGuide = guide;
  vm.runInContext(block('kaijuGuidance'), ctx);
  for (const category of hooks.PET_KAIJU_CATEGORIES) {
    const cards = hooks.PET_KAIJU_CARDS.map(card => ({ ...card, active_stat: category.label, active_value: card.stats[category.key] }));
    const board = { match: { match_id: 'saved-match', category }, cards };
    const before = structuredClone(board);
    const html = ctx.renderKaijuCards(board);
    const leaders = [...html.matchAll(/data-kaiju-card="([^"]+)" data-kaiju-best-active/g)].map(match => match[1]);
    assert.deepEqual(leaders, expected[category.key]);
    for (const card of cards) {
      assert.ok(html.includes(escape(card.name + ' // ' + category.name + ' [' + category.label + '] ' + card.active_value)));
      assert.ok(html.includes(escape(JSON.stringify({ match_id: 'saved-match', card_key: card.id }))));
    }
    assert.match(html, /not a guaranteed win/);
    assert.match(html, /Settlement costs 4 energy for a loss, 5 for a draw or 6 for a win/);
    assert.deepEqual(board, before);
  }
});

test('Kaiju missing category, bad active values, locked cards and refresh stay truthful', () => {
  const ctx = context(); ctx.number = String; ctx.panelOpenState = {}; ctx.window.MoonpetGuide = guide;
  vm.runInContext(block('kaijuGuidance'), ctx);
  const category = hooks.PET_KAIJU_CATEGORIES.find(entry => entry.key === 'spd');
  const board = { match: { match_id: 'saved', category }, cards: [
    { id: 'wrong', name: '<wrong>', active_stat: 'PWR', active_value: 99 },
    { id: 'null', name: 'Missing', active_stat: 'SPD', active_value: null },
    { id: 'nan', name: 'Invalid', active_stat: 'SPD', active_value: NaN }
  ] };
  assert.doesNotMatch(ctx.renderKaijuCards(board), /data-kaiju-best-active/);
  assert.match(ctx.renderKaijuCards(board), /&lt;wrong&gt;/);
  board.cards.push({ id: 'zero', name: 'Zero', active_stat: 'SPD', active_value: 0 });
  assert.match(ctx.renderKaijuCards(board), /data-kaiju-card="zero" data-kaiju-best-active/);
  board.match.category = null;
  assert.doesNotMatch(ctx.renderKaijuCards(board), /data-kaiju-best-active/);
  board.match.own_card_locked = true;
  assert.equal(ctx.renderKaijuCards(board), '');
  board.match.own_card_locked = false; ctx.petActionRefreshRequired = true;
  assert.match(ctx.renderKaijuCards(board), /REFRESH REQUIRED/);
  assert.doesNotMatch(ctx.renderKaijuCards(board), /CLAIM READY/);
});

test('shared Kaiju example is read-only and help visibility survives redraw preferences', () => {
  const ctx = context(); ctx.panelOpenState = {}; ctx.window.MoonpetGuide = guide;
  vm.runInContext(block('kaijuGuidance'), ctx);
  const html = ctx.renderKaijuHowTo({});
  assert.match(html, / open><summary>/);
  assert.ok(html.includes(guide.kaijuHowTo));
  assert.doesNotMatch(html, /data-action=/);
  assert.match(html, /Example only/);
  assert.match(html, /Solo is a real match with normal settlement costs/);
  assert.ok(guide.sections.find(section => section.id === 'combat').body.includes(guide.kaijuHowTo));
  ctx.panelOpenState['explore:kaiju-help'] = false;
  assert.doesNotMatch(ctx.renderKaijuHowTo({}), / open>/);
  ctx.panelOpenState['explore:kaiju-help'] = true;
  assert.match(ctx.renderKaijuHowTo({ match: { match_id: 'saved' } }), / open>/);
});

test('cost and reward facts stay separate, labelled, escaped and in the accessible description', () => {
  const ctx = context();
  const html = ctx.button('BUNDLE', 'market_buy', { offer_key: 'same-offer' }, {
    cost: { moon_gold: 17, moon_crystals: 2 }, reward: { items: { '<unsafe>': 3 } }, rewardLabel: 'GIVES', missing: '4 Gold',
  });
  assert.match(html, /fact-cost"><b>COST<\/b> 17 moon gold \+ 2 moon crystals/);
  assert.match(html, /fact-reward"><b>GIVES<\/b> 3 &lt;unsafe&gt;/);
  assert.match(html, /<b>STILL NEED<\/b> 4 Gold/);
  assert.ok(html.indexOf('fact-cost') < html.indexOf('class="button-purpose"'), 'prices must be visible before long explanatory prose');
  const requirements = html.match(/id="([^"]+-requirements)"/)[1];
  assert.ok(html.match(/aria-describedby="([^"]+)"/)[1].split(' ').includes(requirements));
  assert.equal(ctx.valueText({}), 'NONE', 'a zero reward is not a free action');
  assert.equal(ctx.costText({}), 'FREE');
});

test('all current adventure and Street Event branches render authoritative odds and separate ranges', () => {
  const ctx = context();
  for (const encounter of [
    ...['moon_alley', 'graffiti_vault', 'nebula_market'].map(hooks.resolvePetAdventureEncounter),
    ...['lost_delivery_drone', 'neon_storm', 'underground_cipher'].map(hooks.resolvePetRandomEncounter),
  ]) for (const choice of encounter.choices) {
    const preview = previewEncounterChoice(choice, { moon_gold: 10000, moon_crystals: 100, style_tokens: 100 });
    const html = ctx.button(choice.label, 'adventure', { adventure_key: choice.key }, { preview });
    assert.equal((html.match(/class="choice-outcome"/g) || []).length, preview.outcomes.length);
    for (const outcome of preview.outcomes) {
      assert.ok(html.includes(Number(outcome.chance.toFixed(2)) + '% ' + outcome.kind.toUpperCase()));
      for (const values of [outcome.rewards, outcome.costs]) for (const [key, bounds] of Object.entries(values)) {
        const range = bounds[0] === bounds[1] ? ctx.number(bounds[0]) : ctx.number(bounds[0]) + '–' + ctx.number(bounds[1]);
        assert.ok(html.includes(range + ' ' + ctx.words(key)), choice.key + ':' + key);
      }
    }
    assert.equal(JSON.parse(html.match(/data-payload="([^"]+)"/)[1].replaceAll('&quot;', '"')).adventure_key, choice.key);
  }
});

test('shop shortfalls use existing currency and material balances, never potential rewards', () => {
  const ctx = context();
  ctx.state.pet = { moon_gold: 7, moon_crystals: 2, style_tokens: 8 };
  ctx.state.materials = [{ key: 'scrap_metal', quantity: 3 }];
  assert.equal(ctx.missingCostText({ moon_gold: 10, moon_crystals: 2, scrap_metal: 5 }), '3 moon gold + 2 scrap metal');
  assert.equal(ctx.missingCostText({ moon_gold: 7 }), '');
  ctx.state.pet.moon_gold = 0;
  assert.equal(ctx.missingCostText({ moon_gold: 10 }), '10 moon gold');
});

test('recommendations omit fully blocked adventures and unquoted or locked upgrades', () => {
  const options = createRequire(import.meta.url)('../js/moonpet-play-options.js');
  const snapshot = { adopted: true, lifecycle: { phase: 'young' }, pet: { energy: 30 },
    adventure: { available: true, minimum_energy: 16, choices: [{ preview: { available: false } }] },
    live_systems: { upgrades: [{ unlocked: false, affordable: true, quote_version: 'quote' }] } };
  assert.ok(!options.recommendations(snapshot).some(entry => ['adventure', 'gear_upgrade'].includes(entry.key)));
  snapshot.adventure.choices.push({ preview: { available: true, affordability: 'conditional' } });
  assert.ok(options.recommendations(snapshot).some(entry => entry.key === 'adventure'));
  snapshot.live_systems.upgrades[0].unlocked = true;
  delete snapshot.live_systems.upgrades[0].quote_version;
  assert.ok(!options.recommendations(snapshot).some(entry => entry.key === 'gear_upgrade'));
  snapshot.live_systems.upgrades[0].quote_version = 'quote';
  assert.ok(options.recommendations(snapshot).some(entry => entry.key === 'gear_upgrade'));
});

test('inverted hunger is presented as accessible fullness and clamped to 100', () => {
  const ctx = context();
  vm.runInContext(between('  function meter(', '  function renderCanvasTools('), ctx);
  vm.runInContext(between('  function renderVitals(', '  function renderRoutineButtons('), ctx);
  const renderedVitals = ctx.renderVitals({ hunger: 75 });
  assert.match(renderedVitals, /aria-label="FULLNESS"[^>]*aria-valuenow="25"/);
  assert.match(renderedVitals, /25\/100/);
  assert.match(ctx.renderVitals({ hunger: -20 }), /aria-label="FULLNESS"[^>]*aria-valuenow="100"/);
  assert.match(ctx.renderVitals({ hunger: 130 }), /aria-label="FULLNESS"[^>]*aria-valuenow="0"/);
  ctx.activeScreen = 'home';
  vm.runInContext(between('  var panelOpenState', '  function meter('), ctx);
  const vitals = ctx.panel('VITAL SYSTEMS', renderedVitals, 'vitals');
  const summary = vitals.match(/<summary\b[^>]*>[\s\S]*?<\/summary>/)[0];
  assert.match(summary, /Check health, energy, fullness, fun and cleanliness\./);
  assert.doesNotMatch(summary, /\bhunger\b/i);
  const home = between('  function renderHome()', '  // TEST-EXPORT: stateRequestGate:start');
  assert.match(home, /panel\('VITAL SYSTEMS',[^\n]+renderVitals\(pet\)/);
  const pocketHome = between('  function renderPocketHome()', '  function renderHome()');
  assert.match(pocketHome, /class="pocket-vitals">[^\n]+renderVitals\(pet\)/);
  const care = home.slice(home.indexOf("panel('CARE CONSOLE'"), home.indexOf('      renderSeasonSlots()'));
  assert.doesNotMatch(care, /(?:meter|renderVitals)\(/, 'Care actions do not duplicate the vital bars');
});

test('confirmed choice feedback stays with its source pet, hides duplicate gains, and escapes text', () => {
  const ctx = context();
  ctx.lastChoiceResult = null; ctx.panelOpenState = {};
  vm.runInContext(block('actionResultFeedback'), ctx);
  const before = { pet: { pet_id: 'source-pet' } };
  ctx.rememberChoiceResult('adventure', { accepted: false }, before);
  assert.equal(ctx.lastChoiceResult, null);
  ctx.rememberChoiceResult('adventure', { accepted: true, pet: { pet_id: 'source-pet' }, choice: { label: '<Cash Out>' },
    result_copy: '<server outcome>', rewards: { moon_gold: 5 }, applied: { costsApplied: { energy: 7 } } }, before);
  assert.equal(ctx.renderChoiceResult('adventure'), '', 'another pet cannot inherit this response');
  ctx.state.pet.pet_id = 'source-pet';
  const html = ctx.renderChoiceResult('adventure');
  assert.match(html, /&lt;Cash Out&gt;/); assert.match(html, /&lt;server outcome&gt;/);
  assert.match(html, /\+5 moon gold/); assert.match(html, /<b>COST<\/b> 7 energy/);
  assert.match(html, /data-dismiss-choice-result/);
  assert.equal(ctx.renderChoiceResult('street-event'), '');
  ctx.rememberChoiceResult('adventure', { accepted: true, duplicate: true, rewards: { moon_gold: 99 }, applied: { costsApplied: { energy: 7 } } }, before);
  assert.match(ctx.renderChoiceResult('adventure'), /NO SECOND PAYMENT/);
  assert.doesNotMatch(ctx.renderChoiceResult('adventure'), /\+99|<b>COST<\/b>/);
});

test('duplicate Street Event recovery uses the saved source even after a pet switch', async () => {
  // Exercise the actual receipt-only Worker response, which has no result.pet.
  const db = { prepare(sql) {
    assert.match(sql, /id=\? AND telegram_id=\? AND event_type='random_event'/);
    return { bind(id, owner) {
      assert.equal(id, 'accepted-event'); assert.equal(owner, 'owner');
      return { first: async () => ({ id, pet_id: 'source-pet', status: 'accepted' }) };
    } };
  } };
  const result = await hooks.processPetRandomEvent(db, 'owner', '', { saved_event_id: 'accepted-event' });
  assert.equal(result.accepted, true); assert.equal(result.duplicate, true);
  assert.equal(result.pet, undefined);
  const ctx = context(); ctx.lastChoiceResult = null; ctx.panelOpenState = {};
  vm.runInContext(block('actionResultFeedback'), ctx);
  const before = { pet: { pet_id: 'replacement-pet' }, pending_street_events: [
    { event_id: 'other-event', pet_id: 'unrelated-pet' },
    { event_id: 'accepted-event', pet_id: 'source-pet' },
  ] };
  ctx.rememberChoiceResult('event_recover', result, before, { event_id: 'accepted-event' });
  assert.equal(ctx.lastChoiceResult.pet_id, 'source-pet');
  ctx.state.pet.pet_id = 'replacement-pet';
  assert.equal(ctx.renderChoiceResult('street-event'), '');
  ctx.state.pet.pet_id = 'source-pet';
  assert.match(ctx.renderChoiceResult('street-event'), /NO SECOND PAYMENT/);
  assert.doesNotMatch(ctx.renderChoiceResult('street-event'), /\+[0-9]|<b>COST<\/b>/);
  ctx.lastChoiceResult = null;
  ctx.rememberChoiceResult('event_recover', result, before, { event_id: 'missing-event' });
  assert.equal(ctx.lastChoiceResult, null, 'unknown ownership cannot become the displayed pet');
  ctx.rememberChoiceResult('event_recover', result, { pet: before.pet }, { event_id: 'accepted-event' });
  assert.equal(ctx.lastChoiceResult, null, 'absent saved state cannot invent a source');
  ctx.rememberChoiceResult('event_recover', { ...result, pet: { pet_id: 'verified-source' } }, before, { event_id: 'missing-event' });
  assert.equal(ctx.lastChoiceResult.pet_id, 'verified-source', 'a returned source pet remains authoritative');
});

test('real Shop renderer explains each gate and keeps owned free switches available', () => {
  const ctx = context();
  ctx.state.pet = { pet_id: 'guidance-pet', level: 1, moon_gold: 5 };
  ctx.panel = (_, body) => body; ctx.craftingGoalMarkup = () => '';
  ctx.window.MoonpetPlayOptions = createRequire(import.meta.url)('../js/moonpet-play-options.js');
  vm.runInContext(block('unlockedCraftingRecipes') + between('  function renderEconomy(', '  // TEST-EXPORT: notificationControls:start'), ctx);
  ctx.state.guidance.shop_items = [
    { key: 'locked', title: 'Locked Item', min_level: 8, unlocked: false, affordable: false, cost: { moon_gold: 12 } },
    { key: 'poor', title: 'Poor Item', min_level: 1, unlocked: true, affordable: false, cost: { moon_gold: 12 } },
    { key: 'ready', title: 'Ready Item', min_level: 1, unlocked: true, affordable: true, cost: { moon_gold: 5 } },
    { key: 'owned', title: 'Owned Item', min_level: 1, unlocked: true, affordable: false, owned: true },
    { key: 'equipped', title: 'Equipped Item', min_level: 1, unlocked: true, owned: true, equipped: true },
  ];
  const html = ctx.renderEconomy();
  const card = title => html.match(new RegExp('<button[^>]*aria-label="[^"\\n]*' + title + '[^"\\n]*"[^>]*>[\\s\\S]*?<\\/button>'))?.[0];
  assert.equal(card('Locked Item'), undefined, 'future level items stay hidden');
  assert.match(card('Poor Item'), / disabled.*STILL NEED<\/b> 7 moon gold/);
  assert.doesNotMatch(card('Ready Item'), / disabled/); assert.match(card('Ready Item'), /CAN BUY NOW/);
  assert.doesNotMatch(card('Owned Item'), / disabled/); assert.match(card('Owned Item'), /COST<\/b> FREE/);
  assert.match(card('Equipped Item'), / disabled.*EQUIPPED/);
  assert.doesNotMatch(html, /UNLOCK LEVEL 8 \/\/ YOUR LEVEL 1/);
});

test('unlocked upgrades stay visible for gear the selected pet cannot equip', () => {
  const ctx = context();
  ctx.state.pet = { pet_id: 'guidance-pet', level: 20, moon_gold: 100 };
  ctx.state.guidance.shop_items = [{ key: 'cyber_armor', unlocked: false, owned: true }];
  ctx.state.gear = [{ item_key: 'cyber_armor', slot: 'armor', item_level: 1 }];
  ctx.state.live_systems = { upgrades: [{ item_key: 'cyber_armor', unlocked: true, affordable: true,
    target_level: 2, required_level: 15, quote_version: 'saved-quote', cost: { moon_gold: 80 } }] };
  ctx.panel = (_, body) => body;
  vm.runInContext(block('unlockedCraftingRecipes') + between('  function renderEconomy(', '  // TEST-EXPORT: notificationControls:start'), ctx);
  const html = ctx.renderEconomy();
  assert.match(html, /data-action="gear_upgrade"[^>]*saved-quote/);
  assert.doesNotMatch(html, /data-action="equip"/);
});

test('real Market renderer discloses every cost and granted item/material/currency in all twelve templates', () => {
  const ctx = context();
  ctx.panel = (_, body) => body; ctx.craftingGoalMarkup = () => '';
  ctx.window.MoonpetPlayOptions = createRequire(import.meta.url)('../js/moonpet-play-options.js');
  ctx.state.guidance.economy = { day_key: '2026-10-11', market_offers: PET_MARKET_OFFERS.map(offer => ({ ...offer, unlocked: true, affordable: true, available: true })) };
  vm.runInContext(block('unlockedCraftingRecipes') + between('  function renderEconomy(', '  // TEST-EXPORT: notificationControls:start'), ctx);
  const html = ctx.renderEconomy();
  assert.equal(PET_MARKET_OFFERS.length, 12);
  for (const offer of PET_MARKET_OFFERS) {
    const card = html.match(new RegExp('<button[^>]*aria-label="' + offer.title + '"[^>]*>[\\s\\S]*?<\\/button>'))[0];
    assert.match(card, /fact-cost"><b>COST<\/b>/);
    assert.match(card, /fact-reward"><b>GIVES<\/b>/);
    for (const [key, amount] of Object.entries(offer.cost)) assert.ok(card.includes(amount + ' ' + ctx.words(key)));
    for (const [key, amount] of Object.entries(offer.reward)) {
      if (typeof amount === 'object') for (const [item, quantity] of Object.entries(amount)) assert.ok(card.includes(quantity + ' ' + ctx.words(item)));
      else assert.ok(card.includes(amount + ' ' + ctx.words(key)));
    }
    const payload = JSON.parse(card.match(/data-payload="([^"]+)"/)[1].replaceAll('&quot;', '"'));
    assert.equal(payload.offer_key, offer.key); assert.equal(payload.day_key, '2026-10-11');
  }
});

test('meal cooldown affects cooked food only, never unrelated bag items', () => {
  const ctx = context();
  ctx.panel = (_, body) => body;
  ctx.craftingGoalMarkup = () => '';
  ctx.window.MoonpetPlayOptions = createRequire(import.meta.url)('../js/moonpet-play-options.js');
  ctx.state.cooldowns.entries = [{ key: 'action:meal', remaining_seconds: 38, expires_at: new Date(Date.now()+38000).toISOString() }];
  ctx.state.inventory = [
    { key: 'street_pizza', title: 'Street Pizza', kind: 'usable_item', count: 2 },
    { key: 'moon_burger', title: 'Moon Burger', kind: 'usable_item', count: 1 },
    { key: 'moon_snack', title: 'Moon Snack', kind: 'usable_item', count: 2 },
    { key: 'clean_wipe', title: 'Clean Wipe', kind: 'usable_item', count: 1 }
  ];
  vm.runInContext(block('unlockedCraftingRecipes') + between('  function renderEconomy(', '  // TEST-EXPORT: notificationControls:start'), ctx);
  const html=ctx.renderEconomy();
  const card=(name)=>html.match(new RegExp('<button[^>]*aria-label="USE '+name+'"[^>]*>[\\s\\S]*?<\\/button>'))?.[0];
  assert.ok(card('Street Pizza') && card('Moon Burger') && card('Moon Snack') && card('Clean Wipe'));
  for (const name of ['Street Pizza','Moon Burger']) assert.match(card(name), / disabled/, name+' must respect shared meal cooldown');
  for (const name of ['Moon Snack','Clean Wipe']) assert.doesNotMatch(card(name), / disabled/, name+' must not inherit cooked meal cooldown');
});

test('Food Counter shows the hatch gate from the first snapshot and enables saved meals after hatch', () => {
  const ctx = context();
  ctx.panel = (title, body, _id, description) => '<section><h2>' + title + '</h2>' + description + body + '</section>';
  ctx.state.lifecycle.phase = 'egg';
  ctx.stateNeedsFullHydration = () => true;
  delete ctx.state.inventory;
  vm.runInContext(block('unlockedCraftingRecipes') + between('  function renderFoodCounter()', '  function renderPetEmotes()'), ctx);
  const core = ctx.renderFoodCounter();
  assert.match(core, /FOOD COUNTER \/\/ HATCH REQUIRED/);
  assert.match(core, /Hatch your Secret Bot to eat meals from your bag/);
  assert.doesNotMatch(core, /BAG IS LOADING|NO COOKED MEALS/);

  ctx.stateNeedsFullHydration = () => false;
  ctx.state.inventory = [{ key: 'street_pizza', title: 'Street Pizza', kind: 'usable_item', count: 1 }];
  const html = ctx.renderFoodCounter();
  assert.match(html, /Street Pizza/, 'saved food is not hidden');
  assert.match(html, /HATCH REQUIRED/, 'bag consumption is still gated until hatch');
  assert.match(html, /data-action="use_item"[^>]* disabled/, 'a pre-hatch meal cannot spend a bag item');

  ctx.state.lifecycle.phase = 'young';
  const hatched = ctx.renderFoodCounter();
  assert.match(hatched, /FOOD COUNTER \/\/ CHOOSE A MEAL/);
  assert.match(hatched, /data-action="use_item"/);
  assert.doesNotMatch(hatched, /HATCH REQUIRED|data-action="use_item"[^>]* disabled/);
});


test('food shortcut and workshop goals only surface unlocked recipes', () => {
  const ctx = context();
  ctx.panel = (_, body, id) => '<section data-panel="' + id + '">' + body + '</section>';
  ctx.stateNeedsFullHydration = () => false;
  ctx.window.MoonpetPlayOptions = createRequire(import.meta.url)('../js/moonpet-play-options.js');
  ctx.state.live_systems = { crafting: [
    { key: 'pizza', title: 'Pizza', unlocked: false, output: { item_key: 'street_pizza', quantity: 2 } },
    { key: 'burgers', title: 'Burgers', unlocked: false, output: { item_key: 'moon_burger', quantity: 2 } },
  ] };
  vm.runInContext(block('unlockedCraftingRecipes') + between('  function renderFoodCounter()', '  function renderPetEmotes()') +
    between('  var craftingGoalMemory', '  function renderContracts(') +
    between('  function renderEconomy(', '  // TEST-EXPORT: notificationControls:start'), ctx);
  assert.doesNotMatch(ctx.renderFoodCounter(), /COOK MORE MEALS/);
  assert.doesNotMatch(ctx.renderEconomy(), /data-panel="crafting"/);
  ctx.state.live_systems.crafting[0].unlocked = true;
  assert.match(ctx.renderFoodCounter(), /COOK MORE MEALS/);
  const workshop = ctx.renderEconomy();
  assert.match(workshop, /<option value="pizza"/);
  assert.doesNotMatch(workshop, /<option value="burgers"/);
});

test('PR2 navigation prioritizes verified Home readiness and new claim boards without spending rewards', () => {
  const play = createRequire(import.meta.url)('../js/moonpet-play-options.js');
  const base = () => ({
    adopted:true, pet:{pet_id:'a',energy:25,level:3}, lifecycle:{phase:'young'},
    hydration:{full:true}, guidance:{economy:{bonus_bounties:[],weekly_bounties:[]}},
    live_systems:{crafting:[]}, pet_house:{available:true,pet_id:'a',layout:{room:'garden'}},
    pet_garden:{available:true,pet_id:'a',status:'ready'},
    pet_furniture:{available:true,arrangements_available:true,pet_id:'a',catalog:{lamp:{slot:'left'}},owned:['lamp'],arrangements:{garden:[]}}
  });
  const s=base();
  s.guidance.economy.bonus_bounties=[{key:'one',complete:true,claimed:false},{key:'two',complete:true,claimed:true}];
  s.guidance.economy.weekly_bounties=[{key:'week',complete:true,claimed:false}];
  const ranked=play.recommendations(s);
  assert.equal(ranked[0].key,'extra_bounty_claims');
  assert.equal(ranked[0].screen,'economy');
  assert.equal(ranked[0].focus,'bonus-bounties');
  assert.ok(ranked.some(x=>x.key==='weekly_bounty_claims'&&x.focus==='weekly-bounties'));
  assert.ok(ranked.some(x=>x.key==='garden_harvest'&&x.screen==='home'&&x.focus==='garden'));
  assert.ok(play.options(s).some(x=>x.key==='room_furniture'&&x.screen==='profile'&&x.focus==='pet-house')); // Recommendations dedupe identical destinations.
  assert.equal(play.options(s).find(x=>x.key==='garden_harvest').title,'HARVEST VEGGIES');
  s.pet_house.layout.room='main';
  assert.deepEqual({screen:play.options(s).find(x=>x.key==='garden_harvest').screen,focus:play.options(s).find(x=>x.key==='garden_harvest').focus},{screen:'profile',focus:'pet-house'});
  s.pet_garden.status='growing';
  assert.equal(play.options(s).some(x=>x.key==='garden_harvest'||x.key==='garden_plant'),false);
  s.pet_garden.status='empty';
  assert.ok(play.options(s).some(x=>x.key==='garden_plant'));
  s.pet_garden.pet_id='another-pet';
  assert.equal(play.options(s).some(x=>x.key==='garden_plant'),false);
  s.lifecycle.phase='egg';
  assert.equal(play.options(s).some(x=>x.key==='garden_plant'||x.key==='room_furniture'),false);
});

test('Kitchen, Garden and Play Now apply the same saved bag capacity before offering a harvest or recipe', () => {
  const ctx = context(), s = ctx.state;
  const play = createRequire(import.meta.url)('../js/moonpet-play-options.js');
  Object.assign(ctx, { savedHomeLayout: () => s.pet_house.layout, stateNeedsFullHydration: state => !state.hydration.full, panel: (_, body) => body });
  ctx.window.MoonpetPlayOptions = play;
  vm.runInContext(block('homeStationsPanel'), ctx);
  s.hydration = { full: true };
  s.pet_house = { available: true, pet_id: s.pet.pet_id, layout: { room: 'kitchen' } };
  s.pet_garden = { available: true, pet_id: s.pet.pet_id, status: 'ready' };
  s.live_systems = { crafting: [{ key: 'veggie_patch', output: { item_key: 'garden_veggies', quantity: 2 }, cost: {}, affordable: true, unlocked: true }] };
  const veggies = { item_key: 'garden_veggies', quantity: 0 };
  s.inventory = [veggies];
  for (const [quantity, canHarvest, canCook] of [[999999, false, false], [999998, true, false], [999997, true, true]]) {
    veggies.quantity = quantity;
    const choices = play.options(s);
    assert.equal(choices.some(option => option.key === 'garden_harvest'), canHarvest);
    assert.equal(choices.some(option => option.key === 'kitchen_ready'), canCook);
    for (const [room, action, enabled] of [['garden', 'garden_harvest', canHarvest], ['kitchen', 'craft', canCook]]) {
      s.pet_house.layout.room = room;
      const html = ctx.renderHomeStations();
      const control = html.match(new RegExp('<button\\b[^>]*data-action="' + action + '"[^>]*>'));
      assert.ok(control);
      assert.equal(control[0].includes(' disabled'), !enabled);
      assert.equal(html.includes('OUTPUT STACK FULL'), !enabled);
    }
  }
  delete s.live_systems.crafting[0].output;
  s.pet_house.layout.room = 'kitchen';
  assert.match(ctx.renderHomeStations(), /<button\b[^>]*data-action="craft"[^>]* disabled[^>]*>[\s\S]*?RECIPE OUTPUT UNAVAILABLE/);
  assert.equal(play.options(s).some(option => option.key === 'kitchen_ready'), false);
});

test('core and full state guide a capped egg to emotes and keep hatch available when ready', async t => {
  const f = fixture('egg-signal-budget');
  t.after(() => f.sql.close());
  f.sql.prepare("UPDATE telegram_pet_lifecycle_by_pet SET phase='egg', species_id=NULL").run();
  for (let i = 0; i < 8; i++) {
    const result = await f.act({ action: 'incubate', care_type: ['warm','talk','rest'][i % 3], request_id: 'signal-' + i });
    assert.equal(result.accepted, true, JSON.stringify(result));
  }
  for (const ready of [false, true]) {
    if (ready) f.sql.prepare("UPDATE telegram_pet_lifecycle_by_pet SET created_at=datetime('now','-15 days')").run();
    for (const state of [await hooks.buildPetMiniAppCoreState(f.db, f.owner), await f.state()]) {
      assert.equal(state.lifecycle.incubation.actions_today, 8);
      assert.equal(state.lifecycle.incubation.ready, ready);
      if (ready) assert.equal(state.next.action, 'hatch');
      else {
        assert.equal(state.next.key, 'egg_emotes');
        assert.match(state.next.detail, /00:00 UTC/);
      }
    }
  }
});
test('PR2 Kitchen/Gym recommendations require ready data and respect existing gates', () => {
  const play=createRequire(import.meta.url)('../js/moonpet-play-options.js');
  const s={adopted:true,pet:{pet_id:'a',energy:18},lifecycle:{phase:'young'},hydration:{full:true},
    guidance:{economy:{}},live_systems:{crafting:[{key:'pizza_night',unlocked:true,affordable:true,output:{item_key:'street_pizza',quantity:1},cost:{}}]},
    pet_house:{available:true,pet_id:'a',layout:{room:'kitchen'}},cooldowns:{entries:[]}};
  let choices=play.options(s);
  assert.ok(choices.some(x=>x.key==='kitchen_ready'&&x.screen==='home'&&x.focus==='kitchen'));
  assert.ok(choices.some(x=>x.key==='gym_train'&&x.screen==='profile'&&x.focus==='pet-house'));
  s.live_systems.crafting[0].affordable=false;
  s.guidance.activity={status:'active'};
  choices=play.options(s);
  assert.equal(choices.some(x=>x.key==='kitchen_ready'||x.key==='gym_train'),false);
  delete s.guidance.activity;
  s.cooldowns.entries=[{key:'action:train',remaining_seconds:35}];
  assert.equal(play.options(s).some(x=>x.key==='gym_train'),false);
  s.cooldowns.entries=[];s.hydration.full=false;
  assert.equal(play.options(s).some(x=>x.key==='gym_train'),false);
});

test('PR2 egg Weekly Bounty claim remains actionable without unlocking other egg-only routes', () => {
  const play=createRequire(import.meta.url)('../js/moonpet-play-options.js');
  const s={adopted:true,pet:{pet_id:'egg-a'},lifecycle:{phase:'egg'},
    guidance:{economy:{weekly_bounties:[{key:'weekly',complete:true,claimed:false}],bonus_bounties:[]}}};
  const claim=play.options(s).find(x=>x.key==='weekly_bounty_claims');
  assert.ok(claim);
  assert.equal(claim.focus,'weekly-bounties');
  assert.equal(play.recommendations(s)[0].key,'weekly_bounty_claims');
  const client=read('js/moonpet-mini-app.js');
  const whitelist=client.match(/var eggActions = accountActions\.concat\(\[([^\]]+)\]\)/)?.[1];
  assert.ok(whitelist && whitelist.includes("'weekly_bounty_claim'"));
  assert.ok(!whitelist.includes("'garden_plant'") && !whitelist.includes("'craft'"));
  s.guidance.economy.weekly_bounties[0].claimed=true;
  assert.equal(play.options(s).some(x=>x.key==='weekly_bounty_claims'),false);
});

test('PR2 Kitchen recommendations reject full output stacks and missing output authority', () => {
  const play=createRequire(import.meta.url)('../js/moonpet-play-options.js');
  const s={adopted:true,pet:{pet_id:'a',energy:5},lifecycle:{phase:'young'},hydration:{full:true},
    guidance:{economy:{}},live_systems:{crafting:[{
      key:'pizza_night',unlocked:true,affordable:true,
      output:{item_key:'street_pizza',quantity:2},cost:{}
    }]},inventory:[{key:'street_pizza',count:999998}],
    pet_house:{available:true,pet_id:'a',layout:{room:'kitchen'}}};
  assert.equal(play.options(s).some(x=>x.key==='kitchen_ready'),false);
  s.inventory[0].count=999997;
  assert.ok(play.options(s).some(x=>x.key==='kitchen_ready'));
  delete s.live_systems.crafting[0].output;
  assert.equal(play.options(s).some(x=>x.key==='kitchen_ready'),false);
});
