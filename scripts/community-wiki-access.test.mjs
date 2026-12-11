import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { handleSamWikiRequest, handleSamWikiUpdate } from '../workers/moonboys-api/telegram/sam-wiki-drafts.js';

const migration = readFileSync(new URL('../workers/moonboys-api/migrations/147_community_wiki_access.sql', import.meta.url), 'utf8');
const repo = 'MoonboysWiki/community-wiki';
const head = 'b'.repeat(40);

function setup(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec(migration);
  sql.exec(migration);
  const out = [];
  const members = new Set([100, 101, 102]);
  let failedChat = null;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.match(url, /^https:\/\/api\.telegram\.org\/botfake\/(getChatMember|sendMessage)$/);
    const { user_id, ...body } = JSON.parse(options.body);
    if (url.endsWith('/getChatMember')) {
      assert.equal(body.chat_id, '-1001');
      return Response.json({ ok: true, result: { status: members.has(user_id) ? 'member' : 'left' } });
    }
    if (String(body.chat_id) === failedChat) return Response.json({ ok: false }, { status: 429 });
    out.push(body);
    return Response.json({ ok: true });
  });
  const env = {
    SAM_WIKI_DRAFTS_ENABLED: 'true', SUPPORT_OWNER_TELEGRAM_ID: '100',
    SUPPORT_BRAIN_TOKEN: 'A'.repeat(64), SAM_WIKI_DRAFT_TOKEN: 'B'.repeat(64),
    TELEGRAM_BOT_TOKEN: 'fake', TELEGRAM_GROUP_CHAT_ID: '-1001', COMMUNITY_WIKI_SOURCE_REPOSITORY: repo,
    COMMUNITY_WIKI_COMPLETION_CHAT_ID: '@gkniftyheads', COMMUNITY_WIKI_COMPLETION_TOPIC_ID: '47790',
    DB: { prepare: query => {
      const bind = (...args) => ({
        first: async () => sql.prepare(query).get(...args) ?? null,
        all: async () => ({ results: sql.prepare(query).all(...args) }),
        run: async () => ({ meta: { changes: sql.prepare(query).run(...args).changes } }),
      });
      return { ...bind(), bind };
    } },
  };
  const send = (id, text, group = {}) => handleSamWikiUpdate({ message: {
    text, from: { id }, chat: { id, type: 'private' }, ...group,
  } }, env);
  const post = (data, headers = { 'X-SAM-Wiki-Draft-Token': env.SAM_WIKI_DRAFT_TOKEN }) => handleSamWikiRequest(
    new Request('https://api.cryptomoonboys.com/internal/sam-wiki-drafts', {
      method: 'POST', headers, body: JSON.stringify({ repository: repo, ...data }),
    }), env,
  );
  return { env, sql, out, members, send, post, fail: chat => { failedChat = chat; } };
}

test('one Telegram member can link one verified GitHub account', async t => {
  const { sql, out, members, send, post } = setup(t);
  const linkCode = () => new URL(out.at(-1).reply_markup.inline_keyboard[0][0].url).searchParams.get('body').split(' ')[1];
  await send(103, '/wikijoin Someone');
  assert.match(out.at(-1).text, /Join the GKniftyHEADS/);
  await send(101, '/wikijoin Example');
  const code = linkCode();
  assert.match(code, /^[a-f0-9]{32}$/);
  assert.notEqual(sql.prepare('SELECT code_hash FROM community_wiki_membership_claims').get().code_hash, code);
  const claim = { community_wiki_event: 'verify_membership', code, issue: 4, login: 'example', github_user_id: '422' };
  assert.equal((await post(claim, {})).status, 401);
  assert.equal((await post({ ...claim, login: 'somebody-else' })).status, 403);
  assert.equal((await post({ ...claim, repository: 'Other/repo' })).status, 403);
  members.delete(101);
  assert.equal((await post(claim)).status, 403);
  members.add(101);
  assert.equal((await post(claim)).status, 200);
  assert.equal((await post(claim)).status, 200);
  assert.equal((await post({ ...claim, issue: 5 })).status, 403);
  await send(101, '/wikijoin OtherAccount');
  assert.match(out.at(-1).text, /already linked/);
  await send(102, '/wikijoin eXAMple');
  assert.equal((await post({ ...claim, code: linkCode(), issue: 6 })).status, 409);
});

test('only the owner selects a review topic, receipts deduplicate PRs and reports go privately to the owner', async t => {
  const { out, send, post, fail } = setup(t);
  const group = { chat: { id: -1002, type: 'supergroup' }, is_topic_message: true, message_thread_id: 82 };
  const pr = { community_wiki_event: 'announce_pr', pr: 7, sha: head, login: 'Example' };
  await send(101, '/wikireviewchannel', group);
  assert.equal((await post(pr)).status, 503);
  await send(100, '/wikireviewchannel', group);
  fail('-1002');
  assert.equal((await post(pr)).status, 503);
  fail(null);
  assert.equal((await post(pr)).status, 200);
  assert.equal(out.at(-1).message_thread_id, 82);
  const buttons = out.at(-1).reply_markup.inline_keyboard[0];
  assert.equal(buttons[0].url, 'https://github.com/' + repo + '/pull/7/files');
  assert.equal((await (await post(pr)).json()).duplicate, true);
  assert.equal(out.filter(entry => entry.text.startsWith('Community Wiki PR')).length, 1);
  const merged = { ...pr, community_wiki_event: 'announce_merged_pr' };
  assert.equal((await post(merged, {})).status, 401);
  fail('@gkniftyheads');
  assert.equal((await post(merged)).status, 503);
  fail(null);
  assert.equal((await post(merged)).status, 200);
  const completion = out.at(-1);
  assert.equal(completion.chat_id, '@gkniftyheads');
  assert.equal(completion.message_thread_id, 47790);
  assert.match(completion.text, /PR #7 merged[\s\S]*Queued for automatic website publication/);
  assert.equal(completion.reply_markup.inline_keyboard[0][0].url, 'https://github.com/' + repo + '/pull/7');
  assert.equal((await (await post(merged)).json()).duplicate, true);
  assert.equal(out.filter(entry => entry.text.includes('PR #7 merged')).length, 1);
  assert.equal(completion.reply_markup.inline_keyboard[0][1].url, 'https://t.me/gkniftyheads');
  const deepLink = 'wiki_pr_7_' + head.slice(0, 12);
  await send(101, '/start ' + deepLink);
  assert.match(out.at(-1).text, /\/wikiabuse 7 b{12}/);
  const reportCommand = '/wikiabuse 7 ' + head.slice(0, 12) + ' Please look at this edit.';
  await send(101, reportCommand, group);
  assert.equal(out.filter(entry => entry.chat_id === '100').length, 0);
  await send(103, reportCommand);
  assert.equal(out.filter(entry => entry.chat_id === '100').length, 0);
  await send(101, reportCommand);
  assert.equal(out.at(-2).chat_id, '100');
  assert.match(out.at(-2).text, /Please look at this edit/);
  await send(101, reportCommand);
  assert.match(out.at(-1).text, /already reported/);
});

test('My Moonboy signup opens the bot onboarding flow without a dashboard session', async t => {
  const page = readFileSync(new URL('../my-moonboy.html', import.meta.url), 'utf8');
  const card = page.match(/<section[^>]+id="mm-community-wiki"[\s\S]+?<\/section>/)?.[0];
  assert.ok(card);
  assert.ok(page.indexOf(card) < page.indexOf('<div id="mm-private" hidden>'));
  assert.match(card, /GKniftyHEADS Telegram group members get five Community Wiki pages when they link their GitHub account/);
  assert.match(card, /href="https:\/\/t\.me\/gkniftyheads"/);
  const href = card.match(/href="(https:\/\/t\.me\/WIKICOMSBOT[^"]+)"/)?.[1];
  const signup = new URL(href);
  assert.equal(signup.origin + signup.pathname, 'https://t.me/WIKICOMSBOT');

  const { send, out } = setup(t);
  await send(101, '/start ' + signup.searchParams.get('start'));
  assert.match(out.at(-1).text, /\/wikijoin YourGitHubName/);
});
