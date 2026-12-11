import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { handleSwarmsyWebChat } from '../workers/moonboys-api/routes/swarmsy-web-chat.js';
import { publishBrainFeed } from './publish-brain-feed.mjs';
import { answerClanLeaderLore } from '../workers/moonboys-api/shared/clan-leader-lore.js';

const origin = 'https://cryptomoonboys.com';
const cors = { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
const conversation = '01234567-0123-4123-8123-012345678901';
const nextConversation = '11234567-0123-4123-8123-012345678901';
const botToken = '123:test-token';
const token = 'T'.repeat(64);

function signedTelegram(id) {
  const auth_date = String(Math.floor(Date.now() / 1000));
  const key = createHash('sha256').update(botToken).digest();
  const hash = createHmac('sha256', key).update(`auth_date=${auth_date}\nid=${id}`).digest('hex');
  return { id, auth_date, hash };
}

function env(overrides = {}) {
  const allowance = { limit: async () => ({ success: true }) };
  return {
    TELEGRAM_BOT_TOKEN: botToken,
    SWARMSY_WEB_TOKEN: token,
    SWARMSY_WEB_SESSION_KEY: 'K'.repeat(64),
    SWARMSY_USER_LIMIT: allowance,
    SWARMSY_SITE_LIMIT: allowance,
    ...overrides,
  };
}

function request(body, method = 'POST', requestOrigin = origin) {
  return new Request('https://api.cryptomoonboys.com/swarmsy/chat', {
    method,
    headers: { Origin: requestOrigin, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function chat(overrides = {}) {
  return {
    telegram_auth: signedTelegram('123'),
    conversation_id: conversation,
    message: 'Plan a campaign.',
    ...overrides,
  };
}

test('only verified Telegram users reach the dedicated SPARKY server', async context => {
  const upstream = context.mock.method(globalThis, 'fetch', async () => Response.json({ reply: 'Ready' }));
  const unsigned = await handleSwarmsyWebChat(request(chat({ telegram_auth: { id: '123' } })), env(), cors);
  assert.equal(unsigned.status, 401);
  const forged = await handleSwarmsyWebChat(request(chat({
    telegram_auth: { ...signedTelegram('123'), id: '999' },
  })), env(), cors);
  assert.equal(forged.status, 401);
  assert.equal(upstream.mock.callCount(), 0);
  const notConfigured = await handleSwarmsyWebChat(request(chat()), env({ SWARMSY_WEB_SESSION_KEY: token }), cors);
  assert.equal(notConfigured.status, 503);
  const rateLimited = await handleSwarmsyWebChat(request(chat()), env({
    SWARMSY_USER_LIMIT: { limit: async () => ({ success: false }) },
  }), cors);
  assert.equal(rateLimited.status, 429);
  assert.equal(upstream.mock.callCount(), 0);
});

test('allows expected CORS preflight and rejects other origins and oversized bodies', async () => {
  const preflight = await handleSwarmsyWebChat(request(undefined, 'OPTIONS'), env(), cors);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin);
  const foreign = await handleSwarmsyWebChat(request(chat(), 'POST', 'https://other.example'), env(), {});
  assert.equal(foreign.status, 403);
  const large = await handleSwarmsyWebChat(request(chat({ extra: 'x'.repeat(17_000) })), env(), cors);
  assert.equal(large.status, 400);
});

test('website sign-in maps the verified ID and denies revoked or blocked sessions', async context => {
  const upstream = context.mock.method(globalThis, 'fetch', async () => Response.json({ reply: 'Ready' }));
  const websiteAuth = { id: '123', hash: 's1_' + 'A'.repeat(43) };
  function db(row) {
    return { prepare: () => ({ bind: () => ({ first: async () => row }) }) };
  }
  const valid = await handleSwarmsyWebChat(request(chat({ telegram_auth: websiteAuth })), env({
    DB: db({ telegram_id: '123' }),
  }), cors);
  assert.equal(valid.status, 200);
  const revoked = await handleSwarmsyWebChat(request(chat({ telegram_auth: websiteAuth })), env({ DB: db(null) }), cors);
  assert.equal(revoked.status, 401);
  const blocked = await handleSwarmsyWebChat(request(chat({ telegram_auth: websiteAuth })), env({
    DB: db({ telegram_id: '123', is_blocked: 1 }),
  }), cors);
  assert.equal(blocked.status, 403);
  assert.equal(upstream.mock.callCount(), 1);
});

test('uses opaque, account-bound sessions and never shares Telegram credentials or upstream extras', async context => {
  const sessions = [];
  const upstream = context.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://swarmsy.cryptomoonboys.com/api/sparky-web/chat');
    assert.equal(options.redirect, 'manual');
    assert.equal(options.headers.Authorization, `Bearer ${token}`);
    const payload = JSON.parse(options.body);
    assert.deepEqual(Object.keys(payload).sort(), ['message', 'searchCanon', 'session', 'sources']);
    assert.equal(payload.searchCanon, false);
    assert.deepEqual(payload.sources, []);
    assert.match(payload.session, /^[0-9a-f]{64}$/);
    sessions.push(payload.session);
    return Response.json({ reply: 'Ready', sources: ['https://brain.cryptomoonboys.com/api/context'], token });
  });
  for (const body of [
    chat({ workspace: 'admin' }), chat(), chat({ telegram_auth: signedTelegram('999') }),
    chat({ conversation_id: nextConversation }),
  ]) {
    const response = await handleSwarmsyWebChat(request(body), env(), cors);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { reply: 'Ready', sources: [], canon: 'off' });
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
  }
  assert.equal(upstream.mock.callCount(), 4);
  assert.equal(sessions[0], sessions[1]);
  assert.equal(new Set(sessions).size, 3);
});

test('does not follow upstream redirects with the bridge token', async context => {
  const upstream = context.mock.method(globalThis, 'fetch', async (_url, options) => {
    assert.equal(options.redirect, 'manual');
    return Response.redirect('https://example.com/redirected', 307);
  });
  const response = await handleSwarmsyWebChat(request(chat()), env(), cors);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'chat_unavailable' });
  assert.equal(upstream.mock.callCount(), 1);
});

test('SPARKY uses its backup after an upstream outage and preserves the bridge rate limit', async context => {
  let status = 503;
  context.mock.method(globalThis, 'fetch', async () => new Response(null, { status }));
  const run = context.mock.fn(async (_model, options) => {
    assert.deepEqual(JSON.parse(options.messages[1].content), { question: 'Plan a campaign.', publishedExcerpts: [] });
    return { response: 'Start with a single wall and a crew brief.' };
  });
  const config = env({ SWARMSY_SEARCH_AI: { run }, DB: { prepare: () => ({ bind: () => ({ first: async () => ({ questions: 1 }) }) }) } });
  const fallback = await handleSwarmsyWebChat(request(chat()), config, cors);
  assert.equal(fallback.status, 200);
  assert.match((await fallback.json()).reply, /^Start with a single wall/);
  status = 429;
  const limited = await handleSwarmsyWebChat(request(chat()), config, cors);
  assert.equal(limited.status, 429);
  assert.equal(run.mock.callCount(), 1);
});

test('an NPC finishes in character through the backup after a provider failure', async context => {
  let primaryCalls = 0;
  context.mock.method(globalThis, 'fetch', async url => {
    if (String(url).includes('hermes.example')) primaryCalls++;
    return new Response(null, { status: 503 });
  });
  let sawCharacter = false;
  const config = env({ CLAN_LEADER_LORE_ENABLED: 'true', CLAN_LEADER_HERMES_TOKEN: 'fixture',
    CLAN_LEADER_HERMES_URL: 'https://hermes.example/v1/chat/completions',
    DB: { prepare: () => ({ bind: () => ({ first: async () => ({ questions: 1 }) }) }) },
    SWARMSY_SEARCH_AI: { run: async (_model, options) => {
      sawCharacter = /Jack the Bull/i.test(options.messages[0].content);
      return { response: JSON.stringify({ mode: 'chat', reply: 'Pull up a crate.', sources: [] }) };
    } },
  });
  const result = await answerClanLeaderLore(config, 'player', { npc: 'all-city-bulls', question: 'What is your favourite colour?' }, new Date());
  assert.equal(primaryCalls, 1);
  assert.equal(sawCharacter, true);
  assert.equal(result.reply, 'Pull up a crate.');
});

test('deeper lookup sends published wiki excerpts and rejects private, redirect and noindex sources', async context => {
  const title = 'The Ninth Berth';
  const wiki = '/wiki/the-ninth-berth.html';
  const noindex = '/wiki/the-ninth-berth-hidden.html';
  const redirect = '/wiki/the-ninth-berth-redirect.html';
  const privatePath = '/admin/the-ninth-berth.html';
  const text = 'The Ninth Berth is in the Waterfront. The old gate is listed in the public record.';
  const contacts = [];
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    const { origin: host, pathname } = new URL(url);
    contacts.push(url);
    if (host !== origin) {
      const payload = JSON.parse(options.body);
      assert.equal(payload.searchCanon, true);
      assert.deepEqual(payload.sources, [{ title, url: origin + wiki, excerpt: text }]);
      return Response.json({ reply: 'It is in the Waterfront.' });
    }
    if (pathname === '/brain-feed/index.json') return new Response(null, { status: 404 });
    if (pathname === '/js/wiki-index.json') {
      return Response.json([
        { title, url: wiki }, { title, url: noindex }, { title, url: redirect }, { title, url: privatePath },
      ]);
    }
    if (pathname === '/sitemap.xml') return new Response('<urlset></urlset>');
    if (pathname === '/js/leader-lore-sources.json') return Response.json([wiki, noindex, redirect, privatePath]);
    if (pathname === wiki) return new Response(`<html><main><p>${text}</p></main></html>`);
    if (pathname === noindex) return new Response(`<html><main><p>${text}</p></main></html>`, {
      headers: { 'X-Robots-Tag': 'noindex' },
    });
    if (pathname === redirect) return Response.redirect('https://brain.cryptomoonboys.com/');
    throw new Error('unexpected request: ' + url);
  });
  const response = await handleSwarmsyWebChat(request(chat({ message: 'Where is the Ninth Berth?' })), env(), cors);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    reply: 'It is in the Waterfront.',
    canon: 'found',
    sources: [{ title, url: origin + wiki }],
  });
  assert.ok(contacts.includes(origin + noindex));
  assert.ok(contacts.includes(origin + redirect));
  assert.ok(contacts.every(url => !url.includes('brain.cryptomoonboys.com') && !url.includes(privatePath)));
});

test('uses the current published Brain snapshot on each request, including NFT sources', async context => {
  const route = '/data/gkniftyheads/live-template-supply.json';
  const urls = [];
  let update = 1;
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    urls.push(url);
    const title = 'Ninth Berth NFT template supply';
    const kind = 'nft';
    const body = JSON.stringify({ supplies: [
      { template_id: 999999, live_supply: 88, source_url: 'https://example.com/nft' },
      { template_id: 773225, issued_supply: 20, live_supply: update },
    ] }, null, 2);
    const expected = `template_id: 773225; issued_supply: 20; live_supply: ${update}`;
    const record = JSON.stringify({ path: route, title, kind, body }) + '\n';
    const sha256 = createHash('sha256').update(record).digest('hex');
    if (url.endsWith('/brain-feed/index.json')) {
      assert.equal(options.cache, 'no-store');
      return Response.json({
        schema_version: 1, revision: String(update).repeat(40),
        records: [{ path: route, title, description: body, kind, sha256, bytes: Buffer.byteLength(record) }],
      });
    }
    if (url.endsWith('/brain-feed/records/' + sha256 + '.json')) return new Response(record);
    assert.equal(url, 'https://swarmsy.cryptomoonboys.com/api/sparky-web/chat');
    const sent = JSON.parse(options.body);
    assert.deepEqual(sent.sources, [{ title, url: origin + route, excerpt: expected }]);
    return Response.json({ reply: expected });
  });
  for (update of [1, 2]) {
    const result = await handleSwarmsyWebChat(request(chat({ message: 'How many copies are in template 773225? https://cryptomoonboys.com/data/gkniftyheads/live-template-supply.json' })), env(), cors);
    assert.equal(result.status, 200);
    const value = await result.json();
    assert.equal(value.canon, 'found');
    assert.equal(value.reply, `template_id: 773225; issued_supply: 20; live_supply: ${update}`);
    assert.deepEqual(value.sources, [{ title: 'Ninth Berth NFT template supply', url: origin + route }]);
  }
  assert.equal(new Set(urls.filter(url => url.includes('/brain-feed/records/'))).size, 2);
});

test('answers an exact NFT supply question from the verified snapshot without relying on the model', async context => {
  const path = '/data/gkniftyheads/live-template-supply.json';
  const title = 'GKniftyHEADS template supply';
  const kind = 'nft';
  const checkedAt = '2026-11-26T12:45:07.298Z';
  let live = 20;
  let status = 'ok';
  let tampered = false;
  let record;
  let sha256;
  const fetched = context.mock.method(globalThis, 'fetch', async url => {
    if (url === origin + '/brain-feed/index.json') {
      record = JSON.stringify({ path, title, kind, body: JSON.stringify({
        collection: 'gkniftyheads',
        supplies: [
          { template_id: 999999, issued_supply: 91, live_supply: 88, live_supply_status: 'ok' },
          { template_id: 773225, issued_supply: 20, live_supply: live, live_supply_status: status, last_checked_at: checkedAt },
        ],
      }) });
      sha256 = createHash('sha256').update(record).digest('hex');
      return Response.json({
        schema_version: 1, revision: sha256.slice(0, 40),
        records: [{ path, title, description: '', kind, sha256, bytes: Buffer.byteLength(record) }],
      });
    }
    assert.equal(url, origin + '/brain-feed/records/' + sha256 + '.json');
    return new Response(tampered ? record.replace('gkniftyheads', 'xxxxxxxxxxxx') : record);
  });
  const message = 'How many issued and live copies does GKniftyHEADS template 773225 have';
  const send = (question = message, template_context) =>
    handleSwarmsyWebChat(request(chat({ message: question, template_context })), env(), cors);
  const unsigned = await handleSwarmsyWebChat(request(chat({ message, telegram_auth: {} })), env(), cors);
  assert.equal(unsigned.status, 401);
  assert.equal(fetched.mock.callCount(), 0);

  assert.deepEqual(await (await send()).json(), {
    reply: 'The published supply for GKniftyHEADS template 773225 is **20 issued and 20 live** (checked 2026-11-26 UTC).',
    sources: [{ title, url: origin + path }],
    canon: 'found',
    template_context: { collection: 'gkniftyheads', id: '773225' },
  });
  const subject = { collection: 'gkniftyheads', id: '773225' };
  assert.match((await (await send('How many were minted?', subject)).json()).reply, /20 issued/);
  assert.match((await (await send('What’s the supply for template 773225?')).json()).reply, /20 issued and 20 live/);
  live = 0;
  assert.match((await (await send()).json()).reply, /20 issued and 0 live/);
  assert.match((await (await send('And how many are still live?', subject)).json()).reply, /0 live/);
  status = 'unavailable';
  assert.match((await (await send()).json()).reply, /no verified value for live/);
  assert.equal((await (await send('How many are left?', subject)).json()).canon, 'unavailable');
  assert.match((await (await send('What is the issued supply for GKniftyHEADS template #773225?')).json()).reply, /20 issued/);
  assert.equal((await (await send(message.replace('773225', '111111'))).json()).canon, 'unavailable');
  tampered = true;
  assert.equal((await (await send()).json()).canon, 'unavailable');
});

test('finds a template among 6,000 records by reading only its verified shard', async context => {
  const dir = await mkdtemp(join(tmpdir(), 'sparky-template-test-'));
  context.after(() => rm(dir, { recursive: true, force: true }));
  const path = 'data/new-collection/template-metadata-cache.json';
  const rarityPath = 'data/new-collection/template-rarity.json';
  await mkdir(join(dir, 'data/new-collection'), { recursive: true });
  const templates = Array.from({ length: 6000 }, (_, i) => ({
    template_id: 800000 + i, title: 'NFT ' + i, schema_name: 'street-art',
    max_supply: 0, unrelated_data: 'x'.repeat(360),
  }));
  const raw = JSON.stringify({ collection: 'new-collection', templates });
  assert.ok(Buffer.byteLength(raw) > 2_000_000);
  await writeFile(join(dir, path), raw);
  await writeFile(join(dir, rarityPath), JSON.stringify({
    collection: 'new-collection',
    ranked_templates: [{ template_id: 805999, band: 'Legendary', rarity_trait: 'Rare', variation_trait: 'Silver' }],
  }));
  const catalog = await publishBrainFeed(dir);
  assert.equal(catalog.records.length, 33);
  const shard = catalog.records.find(record => record.path === '/data/sparky-nft/new-collection/15.json');
  assert.ok(shard);
  const entry = await readFile(join(dir, 'brain-feed', 'records', shard.sha256 + '.json'));
  const read = context.mock.method(globalThis, 'fetch', async url => {
    if (url === origin + '/brain-feed/index.json') return Response.json(catalog);
    assert.equal(url, origin + '/brain-feed/records/' + shard.sha256 + '.json');
    return new Response(entry);
  });
  const response = await handleSwarmsyWebChat(request(chat({
    message: 'What is the name, mint cap, rarity and traits for new collection template 805999?',
  })), env(), cors);
  const data = await response.json();
  assert.equal(data.canon, 'found');
  assert.match(data.reply, /NFT 5999/);
  assert.match(data.reply, /uncapped/);
  assert.match(data.reply, /Published rarity: \*\*Legendary\*\*/);
  assert.match(data.reply, /Schema: \*\*street-art\*\*/);
  assert.match(data.reply, /Rarity trait: \*\*Rare\*\*/);
  assert.match(data.reply, /Variation: \*\*Silver\*\*/);
  const metadataSource = { title: 'new-collection template metadata', url: origin + '/' + path };
  const raritySource = { title: 'new-collection template rarity', url: origin + '/' + rarityPath };
  assert.deepEqual(data.sources, [metadataSource, raritySource]);
  assert.equal(read.mock.callCount(), 2);
  const followUp = await handleSwarmsyWebChat(request(chat({
    message: 'What are its traits?', template_context: data.template_context,
  })), env(), cors);
  assert.match((await followUp.json()).reply, /Silver/);
  const variation = await handleSwarmsyWebChat(request(chat({
    message: 'What is its variation?', template_context: data.template_context,
  })), env(), cors);
  const variationReply = await variation.json();
  assert.match(variationReply.reply, /Variation: \*\*Silver\*\*/);
  assert.doesNotMatch(variationReply.reply, /Schema:/);
  assert.deepEqual(variationReply.sources, [raritySource]);
  const missing = await handleSwarmsyWebChat(request(chat({
    message: 'What is the variation for new collection template 805967?',
  })), env(), cors);
  assert.equal((await missing.json()).canon, 'unavailable');
});

test('signed-in SPARKY answers pack facts locally and carries the question to upstream follow-ups', async context => {
  const path = '/wiki/waterfront-roamers.html';
  const title = 'Waterfront Roamers';
  const kind = 'page';
  const record = JSON.stringify({ path, title, kind, body: 'There are 26 roamers on the Waterfront.' });
  const sha256 = createHash('sha256').update(record).digest('hex');
  const upstream = context.mock.fn(async options => {
    const body = JSON.parse(options.body);
    assert.equal(body.message, 'Tell me more about them.\n\nPrevious question in this chat: How many roamers are on the Waterfront?');
    assert.equal(body.searchCanon, true);
    assert.deepEqual(body.sources, [{ title, url: origin + path, excerpt: 'There are 26 roamers on the Waterfront.' }]);
    return Response.json({ reply: 'The roster has 26 roamers.' });
  });
  const fetch = context.mock.method(globalThis, 'fetch', async (url, options) => {
    if (new URL(url).origin === 'https://swarmsy.cryptomoonboys.com') return upstream(options);
    if (url === origin + '/js/waterfront-deterministic-knowledge.json') return Response.json({
      schema_version: 1,
      records: [{ path, title, description: '', aliases: ['Waterfront Roster'], tags: [],
        category: 'Lore', authority: 2, sections: [] }],
    });
    if (url === origin + '/brain-feed/index.json') return Response.json({
      schema_version: 1, revision: '1'.repeat(40),
      records: [{ path, title, description: '', kind, sha256, bytes: Buffer.byteLength(record) }],
    });
    if (url === origin + '/brain-feed/records/' + sha256 + '.json') return new Response(record);
    throw new Error('Unexpected upstream fetch');
  });
  const message = 'How many roamers are on the Waterfront?';
  const unsigned = await handleSwarmsyWebChat(request(chat({ message, telegram_auth: {} })), env(), cors);
  assert.equal(unsigned.status, 401);
  assert.equal(fetch.mock.callCount(), 0);
  const response = await handleSwarmsyWebChat(request(chat({ message })), env(), cors);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.match(data.reply, /26 roamers/);
  assert.equal(data.canon, 'found');
  assert.equal(data.local, true);
  assert.deepEqual(data.sources, [{ title, url: origin + path }]);
  assert.equal(upstream.mock.callCount(), 0);
  const followUp = await handleSwarmsyWebChat(request(chat({
    message: 'Tell me more about them.', local_question: message,
  })), env(), cors);
  assert.equal(followUp.status, 200);
  assert.equal((await followUp.json()).reply, 'The roster has 26 roamers.');
  assert.equal(upstream.mock.callCount(), 1);
});


test('website identity questions never echo an AnythingLLM desktop onboarding prompt', async context => {
  const upstream = context.mock.method(globalThis, 'fetch', async () => Response.json({ reply: 'Wrong desktop introduction' }));
  for (const message of ['WHAT IS THIS WEBSITE', 'What is this site?', 'Am I inside AnythingLLM?']) {
    const result = await handleSwarmsyWebChat(request(chat({ message })), env(), cors);
    assert.equal(result.status, 200);
    const json = await result.json();
    assert.match(json.reply, /Crypto Moonboys/);
    assert.match(json.reply, /not an AnythingLLM application installed on your computer/i);
    assert.match(json.reply, /cryptomoonboys.com\/ai-user.html/);
    assert.equal(json.canon, 'off');
  }
  assert.equal(upstream.mock.callCount(), 0, 'identity reply should not call the upstream model');
  const forged = await handleSwarmsyWebChat(request(chat({
    message: 'WHAT IS THIS WEBSITE',
    telegram_auth: { id: '123' }
  })), env(), cors);
  assert.equal(forged.status, 401, 'the stable answer must keep Telegram sign-in');
});
