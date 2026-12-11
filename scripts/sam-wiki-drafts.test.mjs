import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import worker from '../workers/moonboys-api/deployment-entry.js';
import { sha256Content } from './import-website-publish-payloads.mjs';
import { readCanonRevision } from './generate-wiki-content-state.mjs';

const origin = 'https://api.cryptomoonboys.com';
const migration = readFileSync(new URL('../workers/moonboys-api/migrations/135_sam_wiki_drafts.sql', import.meta.url), 'utf8');
const head = '1'.repeat(40);
const payload = { slug: 'nomad-bears', title: 'Nomad Bears', description: 'A proposed lore expansion.',
  publish_mode: 'middle_content_only', article_html: '<section><p>New lore</p></section>' };
const communityKinds = ['profile', 'timeline', 'world', 'gallery', 'sources'];
const communityPayload = {
  type: 'community_wiki_bundle_v1', bundle_id: `alice-moonboy@${'a'.repeat(12)}`,
  source: { repository: 'HODLKONG64/HAY-MUM-IM-BUILDING-AGENTS-OF-CHANGE',
    commit_sha: 'a'.repeat(40), member_dir: 'community-wikis/alice-moonboy' },
  member: { github_login: 'Alice-Builder', slug: 'alice-moonboy' },
  review: { status: 'pending_brain_review', queue: 'existing_private_sam_wiki_queue',
    publisher: 'the-brain', repair_owner: 'doctor' },
  pages: communityKinds.map(kind => {
    const slug = kind === 'profile' ? 'alice-moonboy' : `alice-moonboy-${kind}`;
    return { type: 'wiki_payload_v1', title: `Alice ${kind}`, slug, description: `Alice ${kind}.`,
      category: 'community', content_md: `# Alice ${kind}\n`, blocks: [{ type: 'paragraph', data: { text: kind } }],
      media_refs: [], links: communityKinds.map(linkKind => ({ label: linkKind,
        url: `/wiki/${linkKind === 'profile' ? 'alice-moonboy' : `alice-moonboy-${linkKind}`}.html` })),
      seo_meta: { description: `Alice ${kind}.`, tags: ['community'] }, publish_mode: 'full_width_only',
      community_authored: true, canonical_status: 'community_authored_non_canon',
      owner_github_login: 'Alice-Builder', page_kind: kind,
      source_path: `community-wikis/alice-moonboy/${kind}.md`, source_sha256: 'c'.repeat(64) };
  }),
  asset_manifest: [],
};

test('SAM drafts require a separate intake credential, current Codex review and the owner’s private approval', async t => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(migration);
  sqlite.exec(migration);
  const deliveries = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.match(String(url), /^https:\/\/api\.telegram\.org\/botfake\//);
    deliveries.push(JSON.parse(options.body));
    return Response.json({ ok: true });
  });
  t.after(() => sqlite.close());
  const env = {
    SAM_WIKI_DRAFTS_ENABLED: 'true', SUPPORT_OWNER_TELEGRAM_ID: '100',
    SUPPORT_BRAIN_TOKEN: 'A'.repeat(64), TELEGRAM_WEBHOOK_SECRET: 'B'.repeat(64),
    SAM_WIKI_DRAFT_TOKEN: 'C'.repeat(64), TELEGRAM_BOT_TOKEN: 'fake',
    DB: { prepare: sql => {
      const bind = (...args) => ({ first: async () => sqlite.prepare(sql).get(...args),
        all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
        run: async () => ({ meta: { changes: sqlite.prepare(sql).run(...args).changes } }) });
      return { ...bind(), bind };
    } },
  };
  const queue = (body, intake = false, suffix = '') => worker.fetch(new Request(origin + '/internal/sam-wiki-drafts' + suffix, {
    method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
    headers: intake ? { 'X-SAM-Wiki-Draft-Token': env.SAM_WIKI_DRAFT_TOKEN }
      : { 'X-Doctor-Support-Token': env.SUPPORT_BRAIN_TOKEN },
  }), env, {});
  const row = () => sqlite.prepare('SELECT * FROM sam_wiki_drafts WHERE id = 1').get();
  const move = (action, extra = {}) => queue({ id: 1, revision: row().revision, action, ...extra });
  const telegram = (data, actor = 100, options = {}) => worker.fetch(new Request(origin + '/telegram/webhook', {
    method: 'POST', headers: options.unsigned ? {} : { 'X-Telegram-Bot-Api-Secret-Token': env.TELEGRAM_WEBHOOK_SECRET },
    body: JSON.stringify(options.command
      ? { message: { text: data, from: { id: actor }, chat: { id: actor, type: 'private' } } }
      : { callback_query: { id: 'callback', data, from: { id: actor }, message: { chat: { id: actor, type: 'private' } } } }),
  }), env, {});
  const draft = { base_sha: '2'.repeat(40), payload };
  assert.equal((await queue(undefined, true)).status, 405);
  assert.equal((await queue(draft)).status, 400);
  assert.equal((await queue(draft, true)).status, 200);
  assert.equal((await queue(draft, true)).status, 200);
  assert.equal((await (await queue()).json()).cases.length, 1);
  assert.equal((await move('status', { state: 'ready' })).status, 409);
  assert.equal((await move('status', { state: 'reviewing', pr_number: 999, head_sha: head, review_id: 888 })).status, 200);
  assert.equal((await telegram('samwiki:merge:1:2', 100, { unsigned: true })).status, 401);
  await telegram('samwiki:close:1:2', 200);
  await telegram('samwiki:merge:1:2');
  assert.equal(row().state, 'reviewing');
  assert.equal((await move('status', { state: 'ready', head_sha: 'a'.repeat(40) })).status, 400);
  assert.equal((await move('status', { state: 'ready' })).status, 200);
  await move('notify');
  assert.deepEqual(deliveries.at(-1).reply_markup.inline_keyboard[0].map(button => button.text), ['Merge', 'Edit', 'Leave', 'Close']);
  assert.equal(deliveries.at(-1).chat_id, '100');
  await telegram('samwiki:edit:1:3');
  await telegram('/sam_edit 1 3 Make the scene longer.', 100, { command: true });
  assert.equal(row().feedback, 'Make the scene longer.');
  assert.equal(row().state, 'editing');
  const revised = { ...payload, article_html: '<section><p>Revised lore</p></section>' };
  assert.equal((await move('prepare_edit', { payload: revised })).status, 200);
  assert.equal((await move('status', { state: 'reviewing', head_sha: '3'.repeat(40), review_id: 889 })).status, 200);
  await telegram('samwiki:merge:1:3');
  assert.equal(row().state, 'reviewing');
  assert.equal(JSON.parse(row().payload).article_html, revised.article_html);
  assert.equal((await move('status', { state: 'ready' })).status, 200);
  await telegram(`samwiki:leave:1:${row().revision}`);
  assert.equal(row().state, 'left');
  await telegram(`samwiki:merge:1:${row().revision}`);
  assert.equal(row().state, 'merging');
  const preRefresh = row().revision;
  assert.equal((await move('refresh_base', { base_sha: '4'.repeat(40) })).status, 200);
  assert.equal(row().state, 'queued');
  assert.equal(row().reviewed, 0);
  await telegram(`samwiki:merge:1:${preRefresh}`);
  assert.equal(row().state, 'queued');
  assert.equal((await move('status', { state: 'reviewing', head_sha: '5'.repeat(40), review_id: 890 })).status, 200);
  assert.equal((await move('status', { state: 'ready' })).status, 200);
  await telegram(`samwiki:merge:1:${row().revision}`);
  assert.equal((await move('status', { state: 'merge_queued', pr_number: 111 })).status, 400);
  assert.equal((await move('status', { state: 'merge_queued' })).status, 200);
  assert.equal((await move('status', { state: 'merged', review_id: 999 })).status, 400);
  assert.equal((await move('status', { state: 'merged' })).status, 200);
  assert.equal(row().state, 'merged');
  await move('notify');
  const deliveryTest = { delivery_test: '987654-1' };
  const status = () => queue(undefined, true, '?delivery_test=987654-1');
  assert.equal((await status()).status, 404);
  assert.equal((await queue({ ...deliveryTest, payload }, true)).status, 400);
  assert.equal((await queue(deliveryTest, true)).status, 200);
  assert.equal((await queue(deliveryTest, true)).status, 200);
  assert.deepEqual(await (await status()).json(), { ok: true, delivered: false });
  const poll = await (await queue()).json();
  assert.deepEqual(poll.cases, []);
  assert.equal(poll.notices.length, 1);
  const notice = poll.notices[0];
  assert.equal((await queue({ ...notice, action: 'status', state: 'ready', pr_number: 500 })).status, 409);
  await telegram(`samwiki:merge:${notice.id}:${notice.revision}`);
  const beforeTest = deliveries.length;
  await queue({ ...notice, action: 'notify' });
  await queue({ ...notice, action: 'notify' });
  assert.equal(deliveries.length, beforeTest + 1);
  assert.match(deliveries.at(-1).text, /SAM Wiki delivery test.*987654-1/);
  assert.equal(deliveries.at(-1).chat_id, '100');
  assert.equal(deliveries.at(-1).reply_markup, undefined);
  assert.deepEqual(await (await status()).json(), { ok: true, delivered: true });

  const communityDraft = { base_sha: '6'.repeat(40), payload: communityPayload };
  assert.equal((await queue(communityDraft, true)).status, 200);
  assert.equal((await queue(communityDraft, true)).status, 200);
  const communityCase = (await (await queue()).json()).cases[0];
  assert.equal((await queue({ id: communityCase.id, revision: communityCase.revision, action: 'status',
    state: 'reviewing', pr_number: 1001, head_sha: '7'.repeat(40), review_id: 1002 })).status, 200);
  const reviewing = sqlite.prepare('SELECT * FROM sam_wiki_drafts WHERE id = ?').get(communityCase.id);
  assert.equal((await queue({ id: reviewing.id, revision: reviewing.revision, action: 'status', state: 'ready',
    pr_number: reviewing.pr_number, head_sha: reviewing.head_sha, review_id: reviewing.review_id })).status, 200);
  const ready = sqlite.prepare('SELECT * FROM sam_wiki_drafts WHERE id = ?').get(communityCase.id);
  await telegram(`/sam_edit ${ready.id} ${ready.revision} Rewrite this.`, 100, { command: true });
  assert.equal(sqlite.prepare('SELECT state FROM sam_wiki_drafts WHERE id = ?').get(ready.id).state, 'ready');
  await queue({ id: ready.id, revision: ready.revision, action: 'notify' });
  assert.match(deliveries.at(-1).text, /Community Wiki bundle.*Five non-canon pages/s);
  assert.deepEqual(deliveries.at(-1).reply_markup.inline_keyboard[0].map(button => button.text), ['Merge', 'Leave', 'Close']);

  const publicBundle = structuredClone(communityPayload);
  env.COMMUNITY_WIKI_SOURCE_REPOSITORY = 'Crypto-Moonboys/Crypto-Moonboys.github.io';
  publicBundle.source.repository = env.COMMUNITY_WIKI_SOURCE_REPOSITORY;
  assert.equal((await queue({ base_sha: '8'.repeat(40), payload: publicBundle }, true)).status, 200);
  assert.equal((await queue({ base_sha: '9'.repeat(40), payload: publicBundle }, true)).status, 200);
  const publicCases = sqlite.prepare('SELECT * FROM sam_wiki_drafts WHERE payload = ?')
    .all(JSON.stringify(publicBundle));
  assert.deepEqual(publicCases.map(item => item.base_sha), ['8'.repeat(40)]);
  const automatic = { action: 'publish_community', pr_number: 1003, head_sha: '4'.repeat(40) };
  assert.equal((await queue({ ...automatic, id: ready.id, revision: ready.revision })).status, 409);
  const [entry] = publicCases;
  assert.equal((await queue({ ...automatic, id: entry.id, revision: entry.revision })).status, 200);
  const publishing = sqlite.prepare('SELECT * FROM sam_wiki_drafts WHERE id = ?').get(entry.id);
  assert.equal(publishing.state, 'merging');
  assert.equal(publishing.review_id, 0);
  assert.equal(publishing.reviewed, 0);
  assert.equal(publishing.head_sha, automatic.head_sha);
  assert.equal((await queue({ ...automatic, id: entry.id, revision: entry.revision })).status, 409);
  assert.equal((await queue({ action: 'status', state: 'merged', id: entry.id,
    revision: publishing.revision, head_sha: 'e'.repeat(40) })).status, 400);
});


test('SAM stages canon prose inside the existing ownership block and advances its revision', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'sam-wiki-stage-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const target = 'wiki/the-finance-guild.html';
  const before = readFileSync(new URL(`../${target}`, import.meta.url), 'utf8');
  mkdirSync(join(cwd, 'wiki'));
  mkdirSync(join(cwd, 'brand-canon'));
  writeFileSync(join(cwd, 'brand-canon/wiki-content-state.json'), JSON.stringify({ pages: [{ path: target }] }));
  writeFileSync(join(cwd, target), before);
  const draft = { ...payload, slug: 'the-finance-guild', category: 'Factions', expected_content_hash: sha256Content(before),
    article_html: '<section><h2 id="sam-lore-test">Further lore</h2><p>A proposed passage.</p></section>' };
  writeFileSync(join(cwd, 'draft.json'), JSON.stringify(draft));
  execFileSync(process.execPath, [fileURLToPath(new URL('./stage-sam-wiki-draft.mjs', import.meta.url)), 'draft.json'], { cwd });
  const after = readFileSync(join(cwd, target), 'utf8');
  assert.equal(readCanonRevision(after).revision, readCanonRevision(before).revision + 1);
  assert(after.indexOf('id="sam-lore-test"') < after.indexOf('<!-- CANONICAL_CONTENT:END -->'));
  const normalizeRevision = value => value.replace(/data-canon-revision="\d+"/g, 'data-canon-revision="*"');
  assert.equal(normalizeRevision(after.replace(`\n${draft.article_html}\n`, '')), normalizeRevision(before));
});

