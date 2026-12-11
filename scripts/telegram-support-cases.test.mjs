import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import worker from '../workers/moonboys-api/deployment-entry.js';
import { authDigest } from '../workers/moonboys-api/telegram-website-auth.js';
import { handleSupportRequest, supportRepairPath } from '../workers/moonboys-api/telegram/support-cases.js';

const schema = readFileSync(new URL('../workers/moonboys-api/migrations/133_support_cases.sql', import.meta.url), 'utf8');
const origin = 'https://api.cryptomoonboys.com';
const sitePr = 'https://github.com/Crypto-Moonboys/Crypto-Moonboys.github.io/pull/999';
const sha = '1'.repeat(40);
const file = 'games/dead-run/styles.css';
const owner = 100;
const player = 200;

function setup(t) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(schema);
  sqlite.exec(schema);
  sqlite.exec(readFileSync(new URL('../workers/moonboys-api/migrations/134_support_merge_approval.sql', import.meta.url), 'utf8'));
  for (const migration of ['137_doctor_telegram_approvals', '138_doctor_approval_audit',
    '139_doctor_auto_release', '140_doctor_standing_auto', '141_website_bug_followups']) {
    sqlite.exec(readFileSync(new URL(`../workers/moonboys-api/migrations/${migration}.sql`, import.meta.url), 'utf8'));
  }
  const result = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, data) => {
    assert.match(String(url), /^https:\/\/api\.telegram\.org\/botfake\//);
    const body = JSON.parse(data.body);
    result.push({ url: String(url), ...body });
    return Response.json({ ok: true, result: { status: body.user_id === player ? 'member' : 'left' } });
  };
  t.after(() => { sqlite.close(); globalThis.fetch = original; });
  const env = {
    SUPPORT_CASES_ENABLED: 'true', SUPPORT_OWNER_TELEGRAM_ID: String(owner),
    SUPPORT_BRAIN_TOKEN: 'A'.repeat(64), TELEGRAM_WEBHOOK_SECRET: 'B'.repeat(64),
    TELEGRAM_BOT_TOKEN: 'fake', TELEGRAM_GROUP_CHAT_ID: '-999',
    DB: { prepare: sql => {
      const bind = (...args) => ({
        first: async () => sqlite.prepare(sql).get(...args),
        all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
        run: async () => ({ meta: { changes: sqlite.prepare(sql).run(...args).changes } }),
      });
      return { ...bind(), bind };
    } },
  };
  const update = (actor, text, options = {}) => worker.fetch(new Request(`${origin}/telegram/webhook`, {
    method: 'POST', headers: options.unsigned ? {} : { 'X-Telegram-Bot-Api-Secret-Token': env.TELEGRAM_WEBHOOK_SECRET },
    body: JSON.stringify(options.callback ? { callback_query: { id: "callback", data: text, from: { id: actor }, message: { chat: { id: actor, type: "private" } } } } : { message: {
      text, from: { id: actor }, chat: { id: options.group ? -999 : actor, type: options.group ? 'group' : 'private' },
      message_id: options.messageId ?? 123,
    } }),
  }), env, {});
  const bridge = (body, token = env.SUPPORT_BRAIN_TOKEN) => worker.fetch(new Request(`${origin}/internal/doctor-support`, {
    method: body ? 'POST' : 'GET', headers: { 'X-Doctor-Support-Token': token }, body: body && JSON.stringify(body),
  }), env, {});
  const row = () => sqlite.prepare('SELECT * FROM support_cases ORDER BY id DESC LIMIT 1').get();
  const move = (action, extra = {}, revision = row().revision) => bridge({ id: row().id, revision, action, ...extra });
  return { env, row, update, bridge, move, result, sqlite };
}

test('owner console dispatch shares the support queue and checks the exact review', async t => {
  const { env, row, sqlite, move } = setup(t);
  env.BRAIN_OWNER_DISPATCH_TOKEN = 'D'.repeat(64);
  sqlite.prepare("INSERT INTO doctor_auto_control (revision, mode, actor_telegram_id, recorded_at) VALUES (1, 'auto', ?, 1)")
    .run(String(owner));
  const send = (body, token = env.BRAIN_OWNER_DISPATCH_TOKEN) =>
    handleSupportRequest(new Request(`${origin}/internal/doctor-support`, { method: 'POST',
      headers: { 'X-Brain-Owner-Dispatch-Token': token }, body: JSON.stringify(body) }), env);
  const report = { action: 'create', request_id: 'fae5e6a1-5178-4321-ae3d-578708871234', details: 'Getting Up clips the pause button.' };
  assert.equal((await send(report, env.SUPPORT_BRAIN_TOKEN)).status, 401);
  assert.equal(row(), undefined);
  const first = await send(report);
  assert.equal(first.status, 202);
  assert.deepEqual(await first.json(), { case_id: 1 });
  assert.deepEqual(await (await send(report)).json(), { case_id: 1 });
  assert.equal(row().reporter_id, String(owner));
  assert.equal(row().state, 'look_requested');
  assert.equal((await send({ action: 'merge', id: '1', revision: 1 })).status, 400);
  assert.equal((await move('review', {
    review: 'The pause button clips on the game page.', fix: 'Adjust pause controls', paths: [file], base_sha: sha,
  })).status, 200);
  assert.equal(row().state, 'reviewed');
  const view = await (await send({ action: 'case', id: '1' })).json();
  assert.deepEqual(view.actions, ['fix']);
  assert.deepEqual(view.paths, [file]);
  assert.equal((await send({ action: 'fix', id: '1', revision: 1 })).status, 409);
  assert.equal((await send({ action: 'fix', id: '1', revision: 2 })).status, 200);
  assert.equal(row().state, 'approved');
  assert.equal(row().approved_revision, 3);
  assert.equal((await send({ action: 'fix', id: '1', revision: 2 })).status, 409);
});

test('webhook authentication, membership and duplicate delivery protect intake', async t => {
  const { row, update, bridge, result } = setup(t);
  assert.equal((await update(player, '/report example', { unsigned: true })).status, 401);
  assert.equal(row(), undefined);
  await update(900, '/report example');
  assert.equal(row(), undefined);
  await update(player, '/report example', { group: true });
  assert.equal(row(), undefined);
  await update(player, '/report Games page clips the text. github_pat_abcdefghijklmnopqrstuvwxyz');
  await update(player, '/report same update is retried');
  assert.equal(row().id, 1);
  assert.match(row().report, /\[redacted\]/);
  assert.equal(result.some(item => item.text?.includes('github_pat_')), false);
  assert.equal((await bridge(undefined, 'x'.repeat(64))).status, 401);
  const snapshot = await (await bridge()).json();
  assert.deepEqual(snapshot.cases, []);
  assert.deepEqual(snapshot.notices, [{ id: 1, revision: 1 }]);
});

test('the Brain scanner can only stage deduplicated Wiki link fixes for the owner', async t => {
  const { env, row, update, bridge } = setup(t);
  env.BRAIN_WIKI_SCAN_TOKEN = 'C'.repeat(64);
  const submit = (body, method = 'POST') => worker.fetch(new Request(`${origin}/internal/doctor-support`, {
    method, headers: { 'X-Brain-Wiki-Scan-Token': env.BRAIN_WIKI_SCAN_TOKEN },
    body: method === 'POST' ? JSON.stringify(body) : undefined,
  }), env, {});
  const finding = { action: 'wiki_link', page: 'wiki/index.html', old: '/wiki/Old_Name.html',
    new: '/wiki/old-name.html', base_sha: sha };
  assert.equal((await submit({}, 'GET')).status, 405);
  assert.equal((await submit({ action: 'status', id: 1, revision: 1 })).status, 401);
  assert.equal((await submit({ ...finding, page: 'games/index.html' })).status, 400);
  assert.equal((await submit({ ...finding, new: '/wiki/unrelated.html' })).status, 400);
  assert.equal((await submit(finding)).status, 200);
  assert.equal((await submit({ ...finding, base_sha: '2'.repeat(40) })).status, 200);
  assert.equal(row().id, 1);
  assert.equal(row().base_sha, '2'.repeat(40));
  assert.equal(row().state, 'reviewed');
  assert.equal(row().reporter_notice, 0);
  await update(player, 'FIX #1 1');
  assert.equal(row().state, 'reviewed');
  await update(owner, 'FIX #1 1');
  assert.equal(row().state, 'approved');
  assert.equal((await (await bridge()).json()).cases[0].wiki_scan, 1);
  assert.equal((await submit(finding)).status, 200);
  assert.equal(row().state, 'approved');
  assert.equal(row().base_sha, '2'.repeat(40));

  const sameRelease = { ...finding, base_sha: row().base_sha };
  const firstApproval = row().approved_revision;
  assert.equal((await bridge({ action: 'status', id: row().id, revision: row().revision,
    status: 'failed_with_reason' })).status, 200);
  assert.equal(row().fix, '');
  const failedRevision = row().revision;
  assert.equal((await submit(sameRelease)).status, 200);
  assert.equal(row().revision, failedRevision + 1);
  assert.equal(row().owner_notice, 1);
  assert.equal(row().fix, 'Replace Wiki link /wiki/Old_Name.html with /wiki/old-name.html.');
  await update(owner, `FIX #1 ${failedRevision}`);
  assert.equal(row().state, 'reviewed');
  await update(owner, `FIX #1 ${row().revision}`);
  assert.ok(row().approved_revision > firstApproval);
  assert.equal(row().state, 'approved');
});

test('LOOK, revised findings, FIX, PR and verified resolution are separate transitions', async t => {
  const { row, update, move, result } = setup(t);
  await update(player, '/report Dead Run text clips on touchscreen.');
  await move('notify');
  assert.ok(result.some(item => item.chat_id === '100' && item.reply_markup.inline_keyboard[0][0].text === 'Look into it'));
  await update(player, 'LOOK #1');
  assert.equal(row().state, 'submitted');
  await update(owner, 'FIX #1 1');
  assert.equal(row().state, 'submitted');
  await update(owner, 'LOOK #1');
  assert.equal(row().state, 'look_requested');
  assert.equal((await move('review', { review: 'Diagnosis', fix: 'Change styling', paths: ['workers/moonboys-api/worker.js'], base_sha: sha })).status, 400);
  const review = { review: 'Diagnosis', fix: 'Wrap long control text', paths: [file], base_sha: sha };
  assert.equal((await move('review', review)).status, 200);
  const firstReview = row().revision;
  await update(owner, '/review 1 Is the touchscreen layout affected?');
  assert.match(row().feedback, /touchscreen/);
  assert.equal((await move('review', review)).status, 200);
  await update(owner, `FIX #1 ${firstReview}`);
  assert.equal(row().state, 'reviewed');
  await update(owner, `FIX #1 ${row().revision}`);
  assert.equal(row().state, 'approved');
  const approved = row().approved_revision;
  assert.equal((await move('status', { status: 'pr_opened_waiting_review', pr_url: 'https://other.example' })).status, 409);
  assert.equal((await move('status', { status: 'pr_opened_waiting_review', pr_url: sitePr })).status, 200);
  assert.equal(row().approved_revision, approved);
  const ready = { status: 'merge_ready', pr_url: sitePr, merge_head_sha: sha };
  assert.equal((await move('status', { ...ready, merge_head_sha: '' })).status, 409);
  assert.equal((await move('status', ready)).status, 200);
  await move('notify');
  const approval = result.at(-1).reply_markup.inline_keyboard[0][0];
  assert.equal(approval.text, 'Approve merge');
  await update(player, approval.callback_data, { callback: true });
  assert.equal(row().doctor_status, 'merge_ready');
  await move('status', { ...ready, merge_head_sha: '2'.repeat(40) });
  await update(owner, approval.callback_data, { callback: true });
  assert.equal(row().doctor_status, 'merge_ready');
  await update(owner, `support:merge:1:${row().revision}`, { callback: true, unsigned: true });
  assert.equal(row().doctor_status, 'merge_ready');
  await update(owner, `support:merge:1:${row().revision}`, { callback: true });
  assert.equal(row().doctor_status, 'merge_approved');
  assert.equal(row().merge_head_sha, '2'.repeat(40));
  assert.equal((await move('status', ready)).status, 409);
  await update(owner, '/resolved 1');
  assert.equal(row().state, 'tracking');
  assert.equal((await move('status', { status: 'merged', pr_url: sitePr })).status, 200);
  await move('notify');
  assert.equal(result.some(item => item.chat_id === '200' && item.text?.includes('live')), false);
  await update(owner, '/resolved 1');
  await move('notify');
  assert.ok(result.some(item => item.chat_id === '200' && item.text?.includes('live and verified')));
});

test('job scope excludes protected files, prefixes and hidden paths', () => {
  for (const path of ['games/dead-run/', 'games/dead-run/.hidden.js', 'games/dead-run/auth-client.js', 'games/dead-run/x/../index.html', 'js/avatar-builder-homepage-presets.mjs', '.github/config.yml']) {
    assert.equal(supportRepairPath(path), false, path);
  }
  for (const path of [file, 'games/block-topia/waterfront/faction-conversations.mjs', 'css/avatar-builder-test.css']) {
    assert.equal(supportRepairPath(path), true, path);
  }
});


test('standing Auto only advances the owner’s scoped reports', async t => {
  const { env, update, row, bridge, move, result } = setup(t);
  env.DOCTOR_APPROVALS_ENABLED = 'true';
  env.DOCTOR_APPROVAL_TOKEN = 'D'.repeat(64);
  await update(owner, '/report Block Topia is missing a main landmark');
  assert.equal(row().state, 'submitted');
  assert.equal((await move('notify')).status, 200);
  const auto = result.find(message => message.reply_markup)?.reply_markup.inline_keyboard.flat()
    .find(button => button.text === 'Enable Doctor Auto');
  assert.ok(auto);
  await update(owner, auto.callback_data, { callback: true });
  const snapshot = await (await bridge()).json();
  assert.equal(snapshot.cases[0].state, 'look_requested');
  assert.equal((await move('review', { review: 'One scoped fix.', fix: 'Add a main landmark.', paths: [file], base_sha: sha })).status, 200);
  assert.equal(row().state, 'approved');
  assert.equal(row().approved_revision, row().revision);
  const beforeTracking = result.length;
  assert.equal((await move('notify')).status, 200);
  for (const status of ['queued', 'running']) {
    assert.equal((await move('status', { status })).status, 200);
    assert.equal((await move('notify')).status, 200);
  }
  assert.equal(result.length, beforeTracking);
  assert.equal((await move('status', { status: 'blocked_needs_human_permission', reason: 'Needs your input.' })).status, 200);
  assert.equal((await move('notify')).status, 200);
  assert.match(result.at(-1).text, /Needs your input/);

  await update(player, '/report Page clips the text', { messageId: 124 });
  assert.equal(row().state, 'submitted');
  await update(owner, `/look ${row().id}`);
  assert.equal((await move('review', { review: 'One scoped fix.', fix: 'Fix the title clipping.', paths: [file], base_sha: sha })).status, 200);
  assert.equal(row().state, 'reviewed');
});


test('verified website bug reports reach Brain and return private Telegram outcomes', async t => {
  const { env, row, update, bridge, move, result, sqlite } = setup(t);
  sqlite.exec(`
    CREATE TABLE telegram_users (telegram_id TEXT PRIMARY KEY, username TEXT, first_name TEXT, last_name TEXT);
    CREATE TABLE telegram_anticheat_state (telegram_id TEXT PRIMARY KEY, is_blocked INTEGER);
    CREATE TABLE telegram_website_sessions (session_hash TEXT PRIMARY KEY, telegram_id TEXT,
      revoked_at INTEGER, expires_at INTEGER, last_seen_at INTEGER);
    CREATE TABLE telegram_website_credentials (token_hash TEXT PRIMARY KEY, session_hash TEXT, expires_at INTEGER);
  `);
  const hash = 's1_' + 'a'.repeat(43);
  const now = Math.floor(Date.now() / 1000);
  sqlite.prepare('INSERT INTO telegram_users(telegram_id) VALUES (?)').run(String(player));
  sqlite.prepare('INSERT INTO telegram_website_sessions VALUES (?, ?, NULL, ?, ?)').run('test', String(player), now + 60, now);
  sqlite.prepare('INSERT INTO telegram_website_credentials VALUES (?, ?, ?)').run(await authDigest(hash), 'test', now + 60);
  const web = (body, siteOrigin = 'https://cryptomoonboys.com') => worker.fetch(new Request(`${origin}/support/bug-report`, {
    method: 'POST', headers: { Origin: siteOrigin, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }), env, {});
  const draft = { page: '/games/dead-run/?private=123#screen', details: 'The canvas is blank.',
    request_id: crypto.randomUUID(), telegram_auth: { id: String(player), hash } };
  assert.equal((await web(draft, 'https://unrelated.example')).status, 403);
  assert.equal((await web({ ...draft, telegram_auth: null })).status, 401);
  assert.equal((await web({ ...draft, telegram_auth: { ...draft.telegram_auth, id: String(owner) } })).status, 403);
  assert.equal((await web({ ...draft, page: '//unrelated.example/path' })).status, 400);
  assert.equal(row(), undefined);
  const accepted = await web({ ...draft, telegram_id: String(owner) });
  assert.equal(accepted.status, 202);
  assert.equal(accepted.headers.get('Access-Control-Allow-Origin'), 'https://cryptomoonboys.com');
  assert.deepEqual(await accepted.json(), { case_id: 1 });
  assert.deepEqual(await (await web(draft)).json(), { case_id: 1 });
  assert.equal((await web({ ...draft, request_id: crypto.randomUUID() })).status, 429);
  assert.equal(row().reporter_id, String(player));
  assert.equal(row().report, 'Page: https://cryptomoonboys.com/games/dead-run/\nBug: The canvas is blank.');
  const inbox = await (await bridge()).json();
  assert.equal(inbox.cases[0].state, 'look_requested');
  assert.equal(inbox.cases[0].report, row().report);
  assert.equal((await move('notify')).status, 200);
  assert.equal(result.at(-1).chat_id, String(player));
  assert.match(result.at(-1).text, /report was received/);
  assert.equal((await move('review', { review: 'Could not reproduce.' })).status, 200);
  assert.equal((await move('notify')).status, 200);
  assert.equal(result.at(-1).chat_id, String(player));
  assert.match(result.at(-1).text, /\/bugdetails 1 1/);
  assert.equal(row().state, 'awaiting_reporter');
  await update(owner, '/decline 1');
  assert.equal((await move('notify')).status, 200);
  assert.equal(result.at(-1).chat_id, String(player));
  assert.match(result.at(-1).text, /closed without a fix/);

  sqlite.prepare('UPDATE support_cases SET created_at = ? WHERE id = 1').run(now - 61);
  sqlite.prepare('UPDATE telegram_users SET username=? WHERE telegram_id=?').run('TestPlayer', String(player));
  sqlite.prepare('INSERT INTO support_bug_report_blocks(reporter_id, blocked_case_id) VALUES (?, 1)').run(String(player));
  const newReport = { ...draft, request_id: crypto.randomUUID() };
  const blocked = await web(newReport);
  assert.equal(blocked.status, 403);
  assert.deepEqual(await blocked.json(), { error: 'bug_reporting_blocked' });
  await update(player, '/report New report via Telegram', { messageId: 125 });
  assert.match(result.at(-1).text, /Bug reporting is paused/);
  await update(player, '/unblock telegram @TestPlayer');
  await update(owner, '/unblock telegram @TestPlayer', { group: true });
  assert.equal((await web(newReport)).status, 403);
  await update(owner, '/unblock telegram @TESTPLAYER');
  assert.match(result.at(-1).text, /Bug reporting restored/);
  assert.equal(sqlite.prepare('SELECT blocked_case_id FROM support_bug_report_blocks').get().blocked_case_id, null);

  assert.equal((await web({ ...draft, request_id: crypto.randomUUID() })).status, 202);
  assert.equal((await move('notify')).status, 200);
  assert.equal((await move('review', { review: 'Confirmed.', fix: 'Fix the canvas.', paths: [file], base_sha: sha })).status, 200);
  assert.equal(row().state, 'reviewed');
  assert.equal(row().approved_revision, 0);
  await update(owner, '/fix 2 ' + row().revision);
  assert.equal((await move('status', { status: 'merged', pr_url: sitePr })).status, 200);
  env.DOCTOR_APPROVALS_ENABLED = 'true';
  env.DOCTOR_APPROVAL_TOKEN = 'D'.repeat(64);
  const repo = 'crypto-moonboys/crypto-moonboys.github.io';
  sqlite.prepare(`INSERT INTO doctor_merge_approvals (job_key, repo, pr_number, head_sha, base_sha, state, updated_at)
    VALUES (?, ?, 999, ?, ?, 'merged', ?)`).run('a'.repeat(64), repo, sha, 'b'.repeat(40), now);
  const liveReview = (head_sha, event, event_key) => worker.fetch(new Request(`${origin}/internal/doctor-approvals`, {
    method: 'POST', headers: { 'X-Doctor-Approval-Token': env.DOCTOR_APPROVAL_TOKEN },
    body: JSON.stringify({ action: 'event', repo, pr_number: 999, head_sha, event, event_key }),
  }), env, {});
  assert.equal((await liveReview(sha, 'deployment_deployed', 'c'.repeat(64))).status, 200);
  assert.equal((await liveReview('f'.repeat(40), 'live_review_passed', 'd'.repeat(64))).status, 200);
  assert.equal(row().state, 'merged');
  assert.equal((await liveReview(sha, 'live_review_passed', 'e'.repeat(64))).status, 200);
  assert.equal(row().state, 'resolved');
  const resolvedRevision = row().revision;
  assert.equal((await liveReview(sha, 'live_review_passed', 'e'.repeat(64))).status, 200);
  assert.equal(row().revision, resolvedRevision);
  assert.equal((await move('notify')).status, 200);
  assert.equal(result.at(-1).chat_id, String(player));
  assert.match(result.at(-1).text, /Case #2: The change is live and verified/);
});


test('website reports get two private follow-ups before closure and escalate on the third consecutive no-fix case', async t => {
  const { row, move, result, sqlite, update, bridge } = setup(t);
  const addReport = sqlite.prepare(`INSERT INTO support_cases (intake_key, reporter_id, report, state, owner_notice, created_at)
    VALUES (?, ?, 'Page: https://cryptomoonboys.com/games/dead-run/ The game is blank.', 'look_requested', 0, ?)`);
  for (let caseId = 1; caseId <= 3; caseId += 1) {
    addReport.run('web:200:' + caseId, String(player), Date.now());
    assert.equal((await move('notify')).status, 200);
    for (let round = 1; round <= 2; round += 1) {
      assert.equal((await move('review', { review: 'Could not find a correction.' })).status, 200);
      assert.equal(row().state, 'awaiting_reporter');
      assert.equal((await move('notify')).status, 200);
      assert.match(result.at(-1).text, new RegExp(`/bugdetails ${caseId} ${round}`));
      assert.equal(result.at(-1).chat_id, String(player));
      await update(201, `/bugdetails ${caseId} ${round} Wrong reporter.`);
      await update(player, `/bugdetails ${caseId} ${round} Wrong chat.`, { group: true });
      assert.equal(row().state, 'awaiting_reporter');
      if (round === 2) {
        await update(player, `/bugdetails ${caseId} 1 Stale answer.`);
        assert.equal(row().state, 'awaiting_reporter');
      }
      const answer = round === 1 ? 'Press Start and expect a game.' : 'Chrome on Android shows a blank page.';
      await update(player, `/bugdetails ${caseId} ${round} ${answer}`);
      assert.equal(row().state, 'look_requested');
      assert.match((await (await bridge()).json()).cases[0].feedback, new RegExp(answer));
      const revision = row().revision;
      await update(player, `/bugdetails ${caseId} ${round} ${answer}`);
      assert.equal(row().revision, revision);
    }
    assert.match(row().feedback, /Press Start.+[\s\S]+Chrome on Android/);
    assert.equal((await move('review', { review: 'Still no correction supported.' })).status, 200);
    assert.equal(row().state, 'no_fix');
    assert.equal(row().reporter_followup_round, 2);
    const before = result.length;
    await move('notify');
    assert.equal(result.length, before + 2);
    assert.equal(result.at(-2).chat_id, String(owner));
    assert.equal(result.at(-1).chat_id, String(player));
    assert.match(result.at(-2).text, /Closed without a fix/);
    assert.match(result.at(-1).text, /sent to the admin/);
    if (caseId === 3) {
      assert.match(result.at(-2).text, /Three consecutive reports/);
      assert.equal(sqlite.prepare('SELECT blocked_case_id FROM support_bug_report_blocks WHERE reporter_id=?')
        .get(String(player)).blocked_case_id, caseId);
      assert.match(result.at(-1).text, /GKniftyHEADS Telegram group and DM the admin/);
    } else {
      assert.doesNotMatch(result.at(-2).text, /Three consecutive reports/);
      assert.doesNotMatch(result.at(-1).text, /DM the admin/);
    }
    await move('notify');
    assert.equal(result.length, before + 2);
  }

  // A supported fix after the first answer still follows normal owner review.
  addReport.run('web:200:4', String(player), Date.now());
  await move('review', { review: 'Need steps.' });
  await update(player, '/bugdetails 4 1 Press Start on mobile.');
  assert.equal((await move('review', { review: 'Confirmed.', fix: 'Correct the canvas.', paths: [file], base_sha: sha })).status, 200);
  assert.equal(row().state, 'reviewed');
  assert.equal(row().approved_revision, 0);
  assert.equal(row().reporter_followup_round, 1);
});
