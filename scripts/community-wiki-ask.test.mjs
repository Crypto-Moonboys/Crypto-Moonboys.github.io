import assert from 'node:assert/strict';
import test from 'node:test';
import { handleCommunityWikiAsk, readPublishedCommunityWorlds } from '../workers/moonboys-api/routes/community-wiki-ask.js';

const origin = 'https://cryptomoonboys.com';
const url = 'https://api.cryptomoonboys.com/wiki/community/ask';
const cors = { 'Access-Control-Allow-Origin': origin };
const world = 'community-alice-1';
const token = 'f'.repeat(64);
const pages = ['profile', 'timeline', 'world', 'gallery', 'sources'].map(kind => ({
  kind, title: 'Alice ' + kind, url: '/wiki/' + world + (kind === 'profile' ? '' : '-' + kind) + '.html',
  excerpt: kind === 'world' ? 'The clubhouse is at Blackwater Pier.' : 'Published material about Alice.',
}));
const corpus = { version: 1, slug: world, assistant: 'sparky', pages };
const request = (values = {}) => new Request(url, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin },
  body: JSON.stringify({ world, question: 'Where is the clubhouse?', ...values }),
});

function environment(t, { allow = true, quota = true, answer = 'The clubhouse is at Blackwater Pier.' } = {}) {
  const limit = t.mock.fn(async () => ({ success: allow }));
  const run = t.mock.fn(async () => ({ response: answer }));
  const prepare = t.mock.fn(() => ({
    bind(day, owner, limit) {
      assert.match(day, /^\d{4}-\d{2}-\d{2}$/u);
      assert.equal(owner, 'swarmsy-wiki-search-budget');
      assert.equal(limit, 100);
      return { first: async () => quota ? { questions: 1 } : null };
    },
  }));
  return {
    SWARMSY_USER_LIMIT: { limit }, SWARMSY_SITE_LIMIT: { limit }, SWARMSY_SEARCH_AI: { run },
    DB: { prepare }, MOONBOYS_SITE_READER_TOKEN: token,
  };
}

test('a scoped question passes only published excerpts to the selected assistant and returns verified links', async t => {
  const env = environment(t);
  const read = t.mock.fn(async (address, options) => {
    assert.equal(address, origin + '/community-wikis/answers/' + world + '.json');
    assert.equal(options.headers.get('X-Moonboys-Site-Reader'), token);
    assert.equal(options.redirect, 'manual');
    return Response.json(corpus);
  });
  const response = await handleCommunityWikiAsk(request(), env, cors, read);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await response.json(), {
    answer: 'The clubhouse is at Blackwater Pier.', assistant: 'sparky',
    sources: [{ title: 'Alice world', url: '/wiki/' + world + '-world.html' }],
  });
  const model = env.SWARMSY_SEARCH_AI.run.mock.calls[0].arguments[1];
  assert.match(model.messages[0].content, /SPARKY/);
  assert.deepEqual(JSON.parse(model.messages[1].content), {
    question: 'Where is the clubhouse?', publishedPages: [{ title: 'Alice world', excerpt: pages[2].excerpt }],
  });
  assert.equal(env.SWARMSY_USER_LIMIT.limit.mock.callCount(), 2);
  assert.equal(read.mock.callCount(), 1);
});

test('rejected origins, paths, limit, unavailable worlds and unsafe source links never reach the model', async t => {
  const env = environment(t);
  const get = t.mock.fn(async () => Response.json(corpus));
  assert.equal((await handleCommunityWikiAsk(request(), env, {}, get)).status, 403);
  assert.equal((await handleCommunityWikiAsk(request({ world: '../admin' }), env, cors, get)).status, 400);
  const limited = environment(t, { allow: false });
  assert.equal((await handleCommunityWikiAsk(request(), limited, cors, get)).status, 429);
  assert.equal(get.mock.callCount(), 0);

  const missing = await handleCommunityWikiAsk(request(), env, cors, async () => new Response(null, { status: 404 }));
  assert.equal(missing.status, 404);
  const otherPersona = await handleCommunityWikiAsk(request({ assistant: 'swarmsy' }), env, cors, get);
  assert.equal(otherPersona.status, 400);
  assert.equal((await otherPersona.json()).error, 'assistant_not_available');
  const wrongPage = { ...corpus, pages: [{ ...pages[0], url: 'https://example.net/phish' }, ...pages.slice(1)] };
  const rejected = await handleCommunityWikiAsk(request(), env, cors, async () => Response.json(wrongPage));
  assert.equal(rejected.status, 503);
  assert.equal(env.SWARMSY_SEARCH_AI.run.mock.callCount(), 0);

  const exhausted = environment(t, { quota: false });
  const exhaustedResponse = await handleCommunityWikiAsk(request(), exhausted, cors, get);
  assert.equal(exhaustedResponse.status, 429);
  assert.equal((await exhaustedResponse.json()).error, 'daily_limit');
  assert.equal(exhausted.SWARMSY_SEARCH_AI.run.mock.callCount(), 0);
});

test('the index uses the published artifact contract and distinguishes a valid empty index from an outage', async () => {
  const payload = { version: 1, worlds: [{
    slug: world, creator: 'Alice', revision: 'f'.repeat(40), assistant_enabled: true, assistant: 'sparky', pages,
  }] };
  assert.deepEqual(await readPublishedCommunityWorlds({}, async address => {
    assert.equal(address, origin + '/community-wikis/device-index.json');
    return Response.json(payload);
  }), payload);
  const empty = { version: 1, worlds: [] };
  assert.deepEqual(await readPublishedCommunityWorlds({}, async () => Response.json(empty)), empty);
  await assert.rejects(readPublishedCommunityWorlds({}, async () => new Response(null, { status: 401 })), /unavailable/u);
  await assert.rejects(readPublishedCommunityWorlds({}, async () => Response.json(payload, {
    headers: { 'Content-Length': (2 * 1024 * 1024 + 1).toString() },
  })), /invalid/u);
});
