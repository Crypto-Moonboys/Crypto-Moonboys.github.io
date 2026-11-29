import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { handleSwarmsyWikiSearch } from '../workers/moonboys-api/routes/swarmsy-wiki-search.js';

const origin = 'https://cryptomoonboys.com';
const api = 'https://api.cryptomoonboys.com/swarmsy/wiki-search';
const cors = { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
const question = 'Who are the GKniftyHEADS?';
const source = { title: 'GKniftyHEADS Wiki', path: '/wiki/gkniftyheads.html', kind: 'page',
  body: 'The GKniftyHEADS are the underworld good guys in Crypto Moonboys canon.' };

function request(body, method = 'POST') {
  return new Request(api, { method, headers: { Origin: origin, 'Content-Type': 'application/json',
    'CF-Connecting-IP': '192.0.2.1' }, body: body ? JSON.stringify(body) : undefined });
}

function wikiFeed(context, failure, document = source, pack = []) {
  const record = JSON.stringify(document);
  const sha256 = createHash('sha256').update(record).digest('hex');
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === origin + '/brain-feed/index.json') {
      assert.equal(options.cache, 'no-store');
      assert.equal(options.cf?.cacheTtl, undefined, 'Workers reject cacheTtl when cache is no-store');
      if (failure === 'index') return new Response(null, { status: 502 });
      if (failure === 'no-match') return Response.json({
        schema_version: 1, revision: '1'.repeat(40), records: [{
          path: '/wiki/unrelated.html', title: 'Unrelated', kind: 'page', description: '', sha256, bytes: 10,
        }],
      });
      return Response.json({
      schema_version: 1, revision: '1'.repeat(40), records: [{
        path: document.path, title: document.title, kind: document.kind, description: document.body, sha256, bytes: Buffer.byteLength(record),
      }],
      });
    }
    if (url === origin + '/js/waterfront-deterministic-knowledge.json') {
      return pack.length ? Response.json({ schema_version: 1, records: pack }) : new Response(null, { status: 503 });
    }
    assert.equal(url, origin + '/brain-feed/records/' + sha256 + '.json');
    if (failure === 'record') return new Response(null, { status: 502 });
    return new Response(record);
  });
}

test('retrieval failures return 503 without calling Workers AI', async context => {
  const run = context.mock.fn(async () => ({ response: 'Unexpected model call' }));
  const env = environment({ run });
  for (const failure of ['index', 'record']) {
    await context.test(failure, async scenario => {
      wikiFeed(scenario, failure);
      const res = await handleSwarmsyWikiSearch(request({ question }), env, cors);
      assert.equal(res.status, 503);
      assert.deepEqual(await res.json(), { error: 'search_unavailable', wiki_sources: [] });
    });
  }
  assert.equal(run.mock.callCount(), 0);
});

function environment({ allow = true, available = true, run } = {}) {
  const bucket = { limit: async ({ key }) => {
    assert.match(key, /^wiki-search(?::192\.0\.2\.1)?$/);
    return { success: allow };
  } };
  return {
    SWARMSY_USER_LIMIT: bucket, SWARMSY_SITE_LIMIT: bucket, SWARMSY_SEARCH_AI: { run },
    DB: { prepare(query) {
      assert.match(query, /WHERE questions < \?3/);
      return { bind(day, actor, limit) {
        assert.match(day, /^\d{4}-\d{2}-\d{2}$/);
        assert.equal(actor, 'swarmsy-wiki-search-budget');
        assert.equal(limit, 100);
        return { first: async () => available ? { questions: 1 } : null };
      } };
    } },
  };
}

test('anonymous search sends only the question and published Wiki references to Workers AI', async context => {
  wikiFeed(context);
  const text = 'The GKniftyHEADS are the underworld good guys.';
  let calls = 0;
  const env = environment({ run: async (model, body, options) => {
    calls += 1;
    assert.equal(model, '@cf/meta/llama-3.1-8b-instruct-fast');
    assert.equal(options, undefined);
    assert.equal(body.tools, undefined);
    const input = JSON.parse(body.messages[1].content);
    assert.equal(input.question, question);
    assert.equal(input.publicWiki[0].excerpt, source.body);
    assert.deepEqual(Object.keys(input), ['question', 'publicWiki']);
    return { response: text };
  } });
  const res = await handleSwarmsyWikiSearch(request({ question }), env, cors);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.equal(calls, 1);
  assert.deepEqual(await res.json(), { answer: text,
    wiki_sources: [{ title: source.title, url: origin + source.path }],
  });
});

test('standalone greetings go to Workers AI within the same daily budget', async context => {
  const fetch = context.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected Wiki lookup'); });
  const greeting = 'Hello, SWARMSY!';
  const text = 'Hey! Ask me anything about the Crypto Moonboys Wiki.';
  const run = context.mock.fn(async (model, body) => {
    assert.equal(model, '@cf/meta/llama-3.1-8b-instruct-fast');
    assert.match(body.messages[0].content, /Acknowledge greetings/);
    assert.deepEqual(JSON.parse(body.messages[1].content), { question: greeting, publicWiki: [] });
    return { response: text };
  });
  const res = await handleSwarmsyWikiSearch(request({ question: greeting }), environment({ run }), cors);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { answer: text, wiki_sources: [] });

  const limited = await handleSwarmsyWikiSearch(request({ question: 'hello' }), environment({ available: false, run }), cors);
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).error, 'daily_limit');
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(run.mock.callCount(), 1);
});

test('Telegram selects SPARKY’s community voice without changing the website prompt or Wiki sources', async context => {
  wikiFeed(context);
  const text = 'You’re in the right room. The GKniftyHEADS are the underground good guys.';
  const run = context.mock.fn(async (_model, body) => ({ response: text }));
  const env = environment({ run });
  const telegram = await handleSwarmsyWikiSearch(request({ question, surface: 'sparky_telegram' }), env, cors);
  const website = await handleSwarmsyWikiSearch(request({ question }), env, cors);
  assert.equal(telegram.status, 200);
  assert.deepEqual(await telegram.json(), await website.json());
  const [, telegramInput] = run.mock.calls[0].arguments;
  const [, websiteInput] = run.mock.calls[1].arguments;
  assert.match(telegramInput.messages[0].content, /SPARKY, the community fixer in GKniftyHEADS/);
  assert.match(websiteInput.messages[0].content, /SWARMSY, the Crypto Moonboys Wiki assistant/);
  assert.deepEqual(telegramInput.messages[1], websiteInput.messages[1]);

  await handleSwarmsyWikiSearch(request({ question: 'Yo SPARKY!', surface: 'sparky_telegram' }), env, cors);
  assert.deepEqual(JSON.parse(run.mock.calls[2].arguments[1].messages[1].content).publicWiki, []);
});

test('broad Moonboys questions send the official overview to Workers AI', async context => {
  const overview = {
    title: 'Crypto Moonboys — The Story, Realms and Timeline',
    path: '/wiki/crypto-moonboys.html',
    kind: 'page',
    body: 'The Crypto Moonboys Wiki introduces the project and chronicles its fictional world.',
  };
  wikiFeed(context, null, overview);
  const run = context.mock.fn(async (_model, body) => {
    const input = JSON.parse(body.messages[1].content);
    assert.equal(input.publicWiki[0].excerpt, overview.body);
    return { response: 'The Wiki introduces the Crypto Moonboys project and its fictional world.' };
  });
  for (const question of ['who are the moonboys?', 'What is Crypto Moonboys?']) {
    const res = await handleSwarmsyWikiSearch(request({ question }), environment({ run }), cors);
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).wiki_sources, [{ title: overview.title, url: origin + overview.path }]);
  }
  assert.equal(run.mock.callCount(), 2);
});

test('unmatched visitor questions get AI guidance within the existing budget', async context => {
  wikiFeed(context, 'no-match');
  const replies = new Map([
    ['what is this?', 'I’m SWARMSY, your guide to the Crypto Moonboys Wiki. Ask me about a story, person, NFT or game.'],
    ['how does that work?', 'Which part do you mean: a game, an NFT, or something else you saw on the site?'],
    ['Zyzzyva?', 'I couldn’t find a Wiki source for that. Is it a character, collection or game name?'],
  ]);
  const run = context.mock.fn(async (model, body) => {
    assert.equal(model, '@cf/meta/llama-3.1-8b-instruct-fast');
    assert.match(body.messages[0].content, /introduce the chat/);
    assert.match(body.messages[0].content, /Do not invent facts/);
    const input = JSON.parse(body.messages[1].content);
    assert.deepEqual(input.publicWiki, []);
    return { response: replies.get(input.question) };
  });
  for (const [message, answer] of replies) {
    const res = await handleSwarmsyWikiSearch(request({ question: message }), environment({ run }), cors);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { answer, wiki_sources: [] });
  }
  const limited = await handleSwarmsyWikiSearch(request({ question: 'what is this?' }),
    environment({ available: false, run }), cors);
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).error, 'daily_limit');
  assert.equal(run.mock.callCount(), replies.size);
});

test('validates public requests and preserves Wiki discovery if the AI budget or provider fails', async context => {
  wikiFeed(context);
  const run = () => { throw new Error('provider unavailable'); };
  const env = environment({ run });
  assert.equal((await handleSwarmsyWikiSearch(request(null, 'OPTIONS'), env, cors)).status, 204);
  assert.equal((await handleSwarmsyWikiSearch(request(null, 'GET'), env, cors)).status, 405);
  assert.equal((await handleSwarmsyWikiSearch(request({ question }), env, {})).status, 403);
  assert.equal((await handleSwarmsyWikiSearch(request({ question: 'a'.repeat(601) }), env, cors)).status, 400);
  assert.equal((await handleSwarmsyWikiSearch(request({ question, padding: 'x'.repeat(5_000) }), env, cors)).status, 400);
  const rate = await handleSwarmsyWikiSearch(request({ question }), environment({ allow: false, run }), cors);
  assert.equal(rate.status, 429);
  assert.equal(rate.headers.get('Retry-After'), '60');
  const daily = await handleSwarmsyWikiSearch(request({ question }), environment({ available: false, run }), cors);
  assert.equal(daily.status, 429);
  assert.equal((await daily.json()).error, 'daily_limit');
  const failure = await handleSwarmsyWikiSearch(request({ question }), env, cors);
  assert.equal(failure.status, 503);
  assert.deepEqual(await failure.json(), { error: 'search_unavailable',
    wiki_sources: [{ title: source.title, url: origin + source.path }] });
});

test('website and Telegram answer pack facts without using the AI budget', async context => {
  const roster = {
    title: 'Waterfront Roamers', path: '/wiki/waterfront-roamers.html', kind: 'page',
    body: 'There are 26 roamers on the Waterfront. Three roamers were injured during the storm.',
  };
  wikiFeed(context, null, roster, [{ ...roster, description: '', aliases: ['Waterfront Roster'], tags: [],
    category: 'Lore', authority: 2, sections: [] }]);
  const run = context.mock.fn(async () => ({ response: 'Can you say what you mean?' }));
  for (const surface of [undefined, 'sparky_telegram']) {
    const res = await handleSwarmsyWikiSearch(request({
      question: 'How many roamers are on the Waterfront?', surface,
    }), environment({ available: false, run }), cors);
    assert.equal(res.status, 200);
    const answer = await res.json();
    assert.equal(answer.answer, 'There are 26 roamers on the Waterfront.');
    assert.doesNotMatch(answer.answer, /injured/);
    assert.deepEqual(answer.wiki_sources, [{ title: roster.title, url: origin + roster.path }]);

    const unsupported = await handleSwarmsyWikiSearch(request({
      question: 'How much does a Waterfront Roster ticket cost?', surface,
    }), environment({ available: false, run }), cors);
    assert.equal(unsupported.status, 200);
    const unknown = await unsupported.json();
    assert.match(unknown.answer, /couldn’t verify/);
    assert.deepEqual(unknown.wiki_sources, []);
  }
  assert.equal(run.mock.callCount(), 0);
  const clarification = await handleSwarmsyWikiSearch(request({ question: 'What is this?' }), environment({ run }), cors);
  assert.equal(clarification.status, 200);
  assert.equal((await clarification.json()).answer, 'Can you say what you mean?');
  assert.equal(run.mock.callCount(), 1);
});

test('published HODL Warriors and HODL X Warriors stay distinct in direct comparisons', async context => {
  const first = '/wiki/hodl-warriors.html';
  const second = '/wiki/hodl-x-warriors.html';
  const pack = JSON.parse(await readFile(new URL('../js/waterfront-deterministic-knowledge.json', import.meta.url), 'utf8'));
  const records = pack.records.filter(({ path }) => path === first || path === second);
  const pages = new Map(await Promise.all(records.map(async ({ path }) =>
    [path, await readFile(new URL('..' + path, import.meta.url), 'utf8')])));
  context.mock.method(globalThis, 'fetch', async url => {
    switch (new URL(url).pathname) {
      case '/brain-feed/index.json': return new Response(null, { status: 404 });
      case '/js/waterfront-deterministic-knowledge.json': return Response.json({ schema_version: 1, records });
      case '/js/wiki-index.json': return Response.json(records.map(({ path, title }) => ({ url: path, title })));
      case '/sitemap.xml': return new Response('<urlset></urlset>');
      case '/js/leader-lore-sources.json': return Response.json([]);
      default: return new Response(pages.get(new URL(url).pathname) ?? null);
    }
  });
  const run = context.mock.fn(async () => ({ response: 'Unexpected AI call' }));
  const res = await handleSwarmsyWikiSearch(request({
    question: 'What is the difference between HODL Warriors and HODL X Warriors?',
  }), environment({ available: false, run }), cors);
  assert.equal(res.status, 200);
  const result = await res.json();
  assert.deepEqual(result.wiki_sources.map(({ url }) => url), [origin + first, origin + second]);
  assert.match(result.answer, /HODL Warriors:/);
  assert.match(result.answer, /HODL X Warriors:/);
  assert.equal(run.mock.callCount(), 0);
});
