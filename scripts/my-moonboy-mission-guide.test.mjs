import assert from 'node:assert/strict';
import { isVerifiedCompletion } from '../workers/moonboys-api/player-action-plan/schema.js';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = name => fs.readFileSync(path.join(ROOT, name), 'utf8');
const source = read('js/my-moonboy-mission-guide.js');
const parity = JSON.parse(read('data/player-action-sync-claim-parity.v1.json'));
function load() {
  const window = {};
  const document = { readyState: 'loading', activeElement: null, addEventListener() {} };
  vm.runInNewContext(source, {window, document}, {filename:'my-moonboy-mission-guide.js'});
  return window.MOONBOYS_MISSION_GUIDE;
}
function target() {
  return { innerHTML: '', querySelectorAll() { return []; }, contains() { return false; } };
}
const ids = [...read('workers/moonboys-api/player-action-plan/sources.js')
  .match(/export const ACTION_PLAN_SOURCE_REGISTRY = Object\.freeze\(\[([\s\S]*?)\]\.map\(/u)[1]
  .matchAll(/^\s*\['([a-z0-9.-]+)'/gmu)].map(x=>x[1]);

test('complete registry checklist exactly tracks every Action Plan source and remaining Saved Status limitation', () => {
  const guide = load();
  assert.equal(ids.length, 36);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(guide.sources.map(x=>x.key).join('|'), ids.join('|'));
  const gaps = parity.mappings.filter(x=>x.parity === 'gap').map(x=>x.saved_status);
  assert.equal(gaps.length, 0);
  assert.equal(guide.savedOnly.map(x=>x.key).sort().join('|'), 'daily_cache|extra_bounty_claim|weekly_bounty_claim');
  assert.ok(guide.savedOnly.every(x=>x.description && x.label));
});

test('all resource rules have audited source markers and do not merge Gems, Crystals or XP types', () => {
  const guide = load();
  assert.equal(guide.economy.length, 19);
  assert.equal(new Set(guide.economy.map(x=>x.id)).size, 19);
  for (const item of guide.economy) {
    for (const key of ['group','title','gain','spend','risk','sourceFile','sourceMarker','href'])
      assert.ok(item[key], item.id+' missing '+key);
    assert.match(item.href, /^\/(?!\/)/u);
    assert.ok(fs.existsSync(path.join(ROOT, item.sourceFile)), item.sourceFile);
    assert.ok(read(item.sourceFile).includes(item.sourceMarker),
      item.id+' drifted from source '+item.sourceFile+': '+item.sourceMarker);
  }
  assert.match(guide.economy.find(x=>x.id==='crystals').spend, /NOT Block Topia Gems/u);
  const gems = guide.economy.find(x => x.id === 'bt-gems');
  assert.match(gems.risk, /not a guaranteed award/u);
  assert.doesNotMatch(gems.gain, /covert operations?/iu,
    'covert operations are not a supported Gem-earning source');
  assert.match(gems.spend, /verified Block Topia upgrades/u);
  assert.match(guide.economy.find(x=>x.id==='bt-xp').risk, /loss/u);
  assert.match(guide.economy.find(x=>x.id==='gold').risk, /No automatic 75 Gold/u);
});

test('all MoonPet economy routes are read from the authoritative game catalogue', () => {
  const guide = load();
  const src = read('workers/moonboys-api/pets/economy-expansion.js');
  const block = src.match(/export const PET_ECONOMY_ROUTES = freeze\(\[([\s\S]*?)\]\);/u)?.[1];
  assert.ok(block);
  const keys = [...block.matchAll(/\{ key: '([a-z_]+)'/gu)].map(x=>x[1]);
  assert.equal(keys.length, 15);
  assert.equal(guide.routes.map(x=>x.key).join('|'), keys.join('|'));
});

test('MoonPet help distinguishes the two run modes, explains the shared boss limit and links to the right panels', () => {
  const guide = load(), el = target();
  const runs = guide.routes.find(route => route.key === 'runs');
  assert.match(runs.description, /Standard Moon Run with at least 12 energy\. Extract after clearing a room to bank loot/u);
  assert.match(runs.description, /Official Daily Moon Run costs no pet energy\. You get one attempt per account per UTC day, and extracting ends that attempt/u);
  const boss = guide.routes.find(route => route.key === 'boss');
  assert.match(boss.description, /Spend 12 energy to attack\. Pets share one account attack per UTC day/u);
  guide.renderRules(el);
  assert.ok(el.innerHTML.includes('href="/moonpet-game.html?screen=explore&amp;focus=moon-run"'));
  assert.ok(el.innerHTML.includes('href="/moonpet-game.html?screen=explore&amp;focus=weekly-boss"'));
  const pets = read('my-moonboy.html').match(/<section[^>]*id="mm-pet-status"[\s\S]*?<\/section>/u)?.[0];
  assert.match(pets, /href="\/how-to-play-crypto-moonboy-pets\.html#moonpet-devices"/u);
  assert.match(read('how-to-play-crypto-moonboy-pets.html'), /id="moonpet-devices"/u);
});

test('signed checklist verifies accepted receipts only; absence, preview and stale status stay unknown', () => {
  const guide = load(), el = target();
  const valid={task_id:'valid',source_key:'moonpet.seven-of-seven-claim',title:'Saved claim <script>alert(1)</script>',
    status:'claimed',source_health:'live',evidence:{kind:'server_receipt',verified_completion:true}};
  const advisory={task_id:'preview',source_key:'faction.daily-missions',title:'Browser mission',
    status:'complete',source_health:'live',evidence:{kind:'client_mirror',verified_completion:false}};
  guide.renderChecklist(el,[valid,advisory],{topActions:[valid],moreAvailable:true});
  assert.match(el.innerHTML, /1 verified complete \/ 1 loaded task/u);
  assert.match(el.innerHTML, /✅ Completed/u);
  assert.match(el.innerHTML, /advisory only/u);
  assert.match(el.innerHTML, /More tasks exist beyond this page/u);
  assert.match(el.innerHTML, /No task in loaded results; status unknown, not completed/u);
  assert.equal((el.innerHTML.match(/Check Saved Status/g) || []).length,3);
  assert.doesNotMatch(el.innerHTML, /<script>|onclick=|type="checkbox"/u);
  assert.match(el.innerHTML, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/u);
  guide.renderChecklist(el,[valid],{stale:true,offline:true});
  assert.doesNotMatch(el.innerHTML, /✅ Completed/u);
  assert.match(el.innerHTML, /historical only/u);
});

test('browser completion predicate matches the Worker source authority exactly', () => {
  const guide=load();
  for(const status of ['ready','active','in_progress','waiting','blocked','complete','claim_ready',
    'claimed','expired','sync_unavailable','preview']) {
    for(const kind of ['server_receipt','server_projection','client_mirror','schedule_preview']) {
      for(const health of ['live','live_empty','query_failed','preview']) {
        for(const verified_completion of [true,false]) {
          const row={status,source_health:health,evidence:{kind,verified_completion}};
          assert.equal(guide.verifiedDone(row),isVerifiedCompletion(row),
            status+'/'+kind+'/'+health+'/'+verified_completion);
        }
      }
    }
  }
});

test('Completed tick requires genuine source evidence across receipts and verified projections', () => {
  const guide = load(), el = target();
  const common = {source_key:'moonpet.seven-of-seven-claim',title:'An action',
    source_health:'live'};
  const accepted = { ...common, task_id:'accepted',status:'claimed',
    evidence:{kind:'server_receipt',verified_completion:true}};
  const projection = { ...common, task_id:'projection',status:'complete',
    evidence:{kind:'server_projection',verified_completion:true}};
  const unverified = { ...common, task_id:'unverified',status:'complete',
    evidence:{kind:'server_projection',verified_completion:false}};
  const preview = { ...common, task_id:'preview',status:'complete',
    evidence:{kind:'client_mirror',verified_completion:true}};
  const claimReady = { ...common, task_id:'ready',status:'claim_ready',
    evidence:{kind:'server_receipt',verified_completion:true}};
  const failed = { ...common, task_id:'failed',status:'complete',source_health:'query_failed',
    evidence:{kind:'server_receipt',verified_completion:true}};
  for (const entry of [accepted,projection,unverified,preview,claimReady,failed]) {
    assert.equal(guide.verifiedDone(entry),entry===accepted || entry===projection,entry.task_id);
  }
  guide.renderChecklist(el,[accepted,projection,unverified,preview,claimReady,failed],{});
  assert.equal((el.innerHTML.match(/✅ Completed/g)||[]).length,2,
    'both verified rows show the completed text');
  assert.equal((el.innerHTML.match(/class="mm-checklist-mark" aria-hidden="true">✅/g)||[]).length,2,
    'both verified rows also show the separate checklist tick');
  assert.match(el.innerHTML,/2 verified complete \/ 6 loaded tasks/u);
  assert.doesNotMatch(el.innerHTML,/✅ Completed[^<]*claim ready/u);
  guide.renderChecklist(el,[accepted,projection],{stale:true});
  assert.doesNotMatch(el.innerHTML,/✅ Completed/u,'stale pages cannot claim current completion');
});

test('public resource guide and private checklist are isolated, with logout purge and CI registration', () => {
  const guide=load(), el=target();
  guide.renderRules(el);
  for (const field of ['Gain / earn:','Spend / use:','Lose / risk / limits:','Block Topia Gems'])
    assert.ok(el.innerHTML.includes(field),field);
  const html=read('my-moonboy.html');
  const client=read('js/my-moonboy.js');
  assert.ok(html.indexOf('id="mm-complete-checklist"') > html.indexOf('id="mm-private"'));
  assert.ok(html.indexOf('id="mm-economy"') > html.indexOf('id="mm-private"'));
  assert.ok(html.indexOf('/js/my-moonboy-mission-guide.js') < html.indexOf('/js/my-moonboy.js'));
  assert.match(client, /byId\('mm-checklist'\)\.replaceChildren\(\)/u);
  assert.match(client, /renderChecklist\(byId\('mm-checklist'\), state\.tasks/u);
  assert.ok(read('scripts/ci-domain-runner.mjs').includes(
    "['node', '--test', 'scripts/my-moonboy-mission-guide.test.mjs']"));
  for (const page of ['join-us-on-the-wax-blockchain.html','community.html','games/index.html',
    'gkniftyheads-incubator.html','how-to-play.html']) {
    const entry = page === 'community.html'
      ? /href="\/my-moonboy\.html\?tab=faction"/u
      : /href="\/my-moonboy\.html"/u;
    assert.match(read(page), entry,
      page + ' must make the signed mission checklist discoverable');
  }
});

test('Engage, Signal and Cite are distinct Wiki receipt-backed actions; other interactions are not reward claims', () => {
  const guide = load(), items = guide.wikiEngagement;
  assert.deepEqual(items.map(item => item.id).join('|'),
    'engage|signal|cite|comment-vote|citation-submission|reading-sharing');
  assert.deepEqual(items.filter(item => item.missionId !== null).map(item => item.missionId).join('|'),
    'engage|signal|cite');
  assert.equal(new Set(items.map(item => item.id)).size, 6);
  const missionSource = read('js/battle-layer.js');
  const config = read('js/api-config.js');
  const routeTests = read('scripts/wiki-engagement-api.test.mjs');
  for (const item of items) {
    assert.ok(item.label && item.action && item.reward && item.status && item.href);
    assert.ok(fs.existsSync(path.join(ROOT, item.sourceFile)), item.id + ' source must exist');
    assert.ok(read(item.sourceFile).includes(item.sourceMarker),
      item.id + ' backing Wiki action has changed');
    assert.match(item.href, /^\/(wiki\/|search\.html)/u);
    if (item.missionId) {
      assert.ok(missionSource.includes("id: '" + item.missionId + "'"),
        'mission definition is missing for ' + item.id);
      assert.match(routeTests, /reward_status.*xp_synced/u);
    } else {
      assert.match(item.reward, /no .*XP|No .*XP/iu,
        item.id + ' must not be described as an automatically paid source');
    }
  }
  for (const flag of ['COMMENTS', 'LIKES', 'CITATION_VOTES'])
    assert.ok(new RegExp(flag + ':\\s+true').test(config), flag + ' runtime flag changed');
  const publicGuide = read('how-to-play.html');
  assert.match(publicGuide, /Wiki participation — comments, article likes and citation votes/u);
  assert.match(publicGuide, /My Moonboy currently shows only the total accepted Wiki receipts for today/u);
  assert.match(publicGuide, /href="\/my-moonboy\.html#mm-economy"/u);
  assert.match(publicGuide, /Only accepted receipts count/u, 'Wiki reward guidance remains explicitly receipt-backed rather than promised by an unmounted card');
  assert.match(read('js/comments.js'), /CustomEvent\('moonboys:comment-posted'/u, 'The actual Engage submission event is preserved');
  assert.doesNotMatch(read('js/comments.js'), /Comment = 10 XP|Like = 5 XP|Citation = 15 XP/u,
    'outdated fixed frontend reward promises contradict source receipts');
});

test('an accepted aggregate Wiki mission count never supplies individual Engage / Signal / Cite checks', () => {
  const guide = load(), el = target();
  guide.renderChecklist(el, [{
    task_id: 'wiki:today', source_key: 'wiki.accepted-missions',
    title: 'Accepted wiki mission recorded today',
    status: 'complete', source_health: 'live',
    evidence: { kind: 'server_receipt', verified_completion: true },
    progress: { current: 3, target: 1, unit: 'accepted_receipts' },
  }], {});
  const wiki = el.innerHTML.split('data-mm-checklist-key="gap:wiki-engagement"')[1]
    ?.split('</details>')[0] || '';
  assert.match(wiki, /Signed API reports 3 accepted Wiki receipt\(s\) today in total/u);
  assert.equal((wiki.match(/Individual status not projected/g) || []).length, 6,
    'all six Wiki actions remain unverified individually, even when summary count is three');
  assert.doesNotMatch(wiki, /✓|type="checkbox"/u);
  assert.match(wiki, /Open Wiki|Check original page/u);
  guide.renderChecklist(el, [], { stale: true, offline: true });
  assert.match(el.innerHTML, /Individual Wiki mission source receipts are not available/u);
  assert.doesNotMatch(el.innerHTML, /Signed API reports 3 accepted Wiki/u);
});

test('Wiki article comments omit unused contributor score mocks and still support a separate real comment leaderboard', () => {
  const comments = read('js/comments.js');
  const specialist = read('js/wiki-live-contributors.js');
  assert.doesNotMatch(comments, /FALLBACK_TOP_CONTRIBUTORS|function getContributorData\(|function robotAvatar\(|buildTopContributorsHTML\(/u);
  assert.match(comments, /cm-comment-account/u);
  assert.match(comments, /href="\/my-moonboy.html"/u);
  assert.match(specialist, /function aggregate\(comments, period\)/u,
    'optional specialized contributor module still aggregates actual fetched comments');
  assert.match(specialist, /function ensureOptInCard\(container\)/u,
    'opt-in article commenter ranking owns its own mount when the generic Wiki form is compact');
  assert.match(specialist, /fetch\(BASE \+ '\/comments\?page_id='/u);
  assert.doesNotMatch(specialist, /FALLBACK_TOP_CONTRIBUTORS|xp:\s*9540/u,
    'specialist public contributor module does not invent XP balances');
});

test('optional specialist contributor component retains truthful source-specific ranks without global article clutter', () => {
  const comments = read('js/comments.js');
  const specialist = read('js/wiki-live-contributors.js');
  const wikiCss = read('css/wiki.css');
  assert.doesNotMatch(comments, /comments-top-contributors|top-contributor-empty-notice/u);
  assert.match(specialist, /if \(!card \|\| card.dataset.liveContributorsReady === '1'\) return/u);
  assert.match(specialist, /item.comments === 1 \? '1 comment' : item.comments \+ ' comments'/u);
  assert.match(wikiCss, /body\.page-wiki \.top-contributor-row \{/u,
    'opt-in legacy Wiki template cards keep their styling until those templates migrate');
});

test('Wiki fallback panel never invents Battle Heat or mixes comments with likes and citations', () => {
  const source = read('js/wiki-template-dashboard.js');
  assert.doesNotMatch(source, /Promise\.resolve\(25\)|return 25;|comments\.length \* 5/u);
  assert.match(source, /data\.comments\.length/u);
  assert.match(source, /Loaded approved comments only \(up to 50\)/u);
  assert.match(source, /loaded public comments \(max 50\)/u);
  assert.match(source, /Comment source unavailable; no engagement count inferred/u);
  assert.match(source, /<div class="battle-heat-summary"/u,
    'keep original template structure while removing fictitious percentages');
});

test('duplicate pet titles show signed roster attribution and exact source periods without exposing refs', () => {
  const guide = load(), el = target();
  const firstRef = 'pap_' + 'a'.repeat(24);
  const secondRef = 'pap_' + 'b'.repeat(24);
  const records = [
    {task_id:'first',source_key:'moonpet.weekly-journey',title:'Weekly Journey',
      owner_scope:'pet',source_pet_ref:firstRef,status:'in_progress',source_health:'live',
      period:{kind:'pet_journey_week',key:'2026-W42',origin_timezone:'UTC'}},
    {task_id:'second',source_key:'moonpet.weekly-journey',title:'Weekly Journey',
      owner_scope:'pet',source_pet_ref:secondRef,status:'in_progress',source_health:'live',
      period:{kind:'pet_journey_week',key:'2026-W43',origin_timezone:'UTC'}},
    {task_id:'historic-claim',source_key:'moonpet.seven-of-seven-claim',
      title:'Collect saved Moonpet bonus',status:'claim_ready',
      source_health:'live',owner_scope:'account',source_pet_ref:secondRef,
      period:{kind:'utc_day',key:'2026-10-16',origin_timezone:'UTC'}},
  ];
  guide.renderChecklist(el, records, {
    petLabel: task => task.source_pet_ref === firstRef
      ? 'MoonPet: MoonPet slot 1' : 'Original earning MoonPet: MoonPet slot 3',
  });
  assert.equal((el.innerHTML.match(/<strong>Weekly Journey<\/strong> · /g) || []).length, 2);
  for (const marker of ['MoonPet slot 1', 'MoonPet slot 3',
    'pet journey week · 2026-W42 · UTC', 'pet journey week · 2026-W43 · UTC',
    'utc day · 2026-10-16 · UTC', 'Original earning MoonPet']) {
    assert.ok(el.innerHTML.includes(marker), 'missing signed context: ' + marker);
  }
  assert.doesNotMatch(el.innerHTML, /pap_[a-f0-9]{24}/u,
    'source_pet_ref must not be rendered in DOM or query params');

  guide.renderChecklist(el,[{...records[0],
    period:{kind:'saved_timer',key:'<script>fake</script>',origin_timezone:'UTC'}}],
    {petLabel:() => '<img src=x onerror=alert(1)>'});
  assert.match(el.innerHTML, /&lt;script&gt;fake&lt;\/script&gt;/u);
  assert.match(el.innerHTML, /&lt;img src=x onerror=alert\(1\)&gt;/u);
  assert.doesNotMatch(el.innerHTML, /<script>|<img src=x onerror=/u);
});

test('saved claim and Wiki links have per-row stable focus keys despite sharing destinations', () => {
  const guide = load(), el = target();
  guide.renderChecklist(el, [], {});
  const html = el.innerHTML;
  const saved = [...html.matchAll(/data-mm-focus-link="saved:([a-z_]+)"/gu)]
    .map(x => x[1]);
  const wiki = [...html.matchAll(/data-mm-focus-link="wiki:([a-z-]+)"/gu)]
    .map(x => x[1]);
  const sources = [...html.matchAll(/data-mm-focus-link="source:([a-z0-9.-]+)"/gu)]
    .map(x => x[1]);
  assert.equal(saved.length, 3);
  assert.equal(new Set(saved).size, 3);
  assert.equal(wiki.length, 6);
  assert.equal(new Set(wiki).size, 6);
  assert.equal(sources.length, ids.length);
  assert.equal(new Set(sources).size, ids.length);
  assert.ok(saved.includes('weekly_bounty_claim'));
  assert.ok(wiki.includes('cite'));
  const guideSource = read('js/my-moonboy-mission-guide.js');
  assert.match(guideSource, /getAttribute\('data-mm-focus-link'\)/u);
  assert.match(guideSource, /link\.getAttribute\('data-mm-focus-link'\) === focusedLinkId/u);
  assert.doesNotMatch(guideSource, /link\.getAttribute\('href'\) === focusedHref/u);
  assert.match(read('js/my-moonboy.js'), /petLabel: task => petScopeLabel\(task, directory\)/u);
  assert.doesNotMatch(read('gkniftyheads-incubator.html'), /claim rewards for you/iu,
    'onboarding copy must pass the public trust guard');
});
