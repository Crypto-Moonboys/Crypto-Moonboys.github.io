import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { LEADERS } from '../../../js/waterfront-faction-identities.mjs';
import { createWaterfrontConversations, waterfrontConversationPlaces, waterfrontSpeakerId } from '../waterfront/npc-dialogue.mjs';
import { factionConversationPacks } from '../waterfront/faction-conversations.mjs';
import { crewConversationPacks, streetConversationPacks } from '../waterfront/street-conversation-packs.mjs';
import { localClanCanonReply } from '../../../workers/moonboys-api/shared/clan-leader-canon-library.js';
import { answerClanLeaderLore } from '../../../workers/moonboys-api/shared/clan-leader-lore.js';

test('the nine representatives each have distinct identities, owning pages', () => {
  const roster = Object.entries(LEADERS);
  assert.deepEqual(roster.map(([, voice]) => voice.character), [
    'Jack the Bull', 'Nine Toes Joe', 'Nobby', 'Jimmy Rugpull', 'ZARAH8',
    'Danny Rankz', 'Eddie Stax', 'Chada Boi', 'Teddy Boi Jones',
  ]);
  assert.equal(new Set(roster.map(([, voice]) => voice.callSign)).size, 9);
  for (const [id, voice] of roster) {
    assert.ok(existsSync(new URL('../../..' + voice.wiki, import.meta.url)), voice.wiki);
    assert.ok(existsSync(new URL('../../..' + voice.bio, import.meta.url)), voice.bio);
    assert.ok(existsSync(new URL('../../../battle-chamber/factions/' + id + '.html', import.meta.url)), id);
    assert.equal(localClanCanonReply(voice.name.toLowerCase())?.sources[0].path, voice.wiki);
  }
});

const bears = LEADERS['nomad-bears'];
const guide = '/community.html';

function loreFixture(t, gemini) {
  const calls = [];
  const env = {
    CLAN_LEADER_LORE_PROVIDER: 'gemini', CLAN_LEADER_LORE_ENABLED: 'true',
    CLAN_LEADER_GEMINI_KEY: 'fixture', CLAN_LEADER_GATEWAY_TOKEN: 'fixture',
    CLAN_LEADER_GEMINI_GATEWAY: 'https://gateway.ai.cloudflare.com/v1/' + '1'.repeat(32) + '/fixture',
    CLAN_LEADER_GEMINI_SEARCH: 'false',
    DB: { prepare: () => ({ bind: () => ({ first: async () => ({ questions: 1 }) }) }) },
  };
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const target = new URL(url);
    const { origin, pathname } = target;
    calls.push(target);
    if (origin === 'https://gateway.ai.cloudflare.com') {
      const reply = gemini?.(JSON.parse(init.body));
      return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text:
        JSON.stringify(reply) }] } }] });
    }
    if (origin !== 'https://cryptomoonboys.com') return new Response(null, { status: 404 });
    if (pathname === '/js/wiki-index.json') return Response.json([{ title: 'Nine Toes Joe Wiki', url: bears.bio }]);
    if (pathname === '/js/leader-lore-sources.json') return Response.json([guide]);
    if (pathname === bears.bio) return new Response('<main><p>Nine Toes Joe repairs small boats and keeps a way home open.</p></main>');
    if (pathname === guide) return new Response('<main><p>The guide explains the Battle Chamber and how the crew can find its next destination.</p></main>');
    return new Response(null, { status: 404 });
  });
  const answer = (question, npc = 'nomad-bears') => answerClanLeaderLore(env, '1', { npc, question }, new Date('2026-11-24'));
  return { answer, calls };
}

test('all nine introductions and agendas use biography and faction sources without any fetches', async t => {
  const { answer, calls } = loreFixture(t);
  const identity = await answer('Tell me about your clan');
  assert.match(identity.reply, /Bears scout.*wanderers/);
  assert.deepEqual(identity.sources.map(source => source.path), [bears.bio, bears.wiki, '/battle-chamber/factions/nomad-bears.html']);
  for (const [npc, profile] of Object.entries(LEADERS)) {
    const intro = await answer("What's your name?", npc);
    assert.ok(intro.reply.includes(profile.character));
    assert.ok(intro.reply.includes(profile.intro));
    assert.equal(intro.sources[0].path, profile.bio);
    const plan = await answer('What are you working on?', npc);
    assert.ok(plan.reply.includes(profile.agenda));
    assert.equal(plan.sources[0].path, profile.bio);
  }
  assert.deepEqual(calls, []);
});

test('explicit factual questions use only the named public page and abstain when it lacks evidence', async t => {
  const { answer, calls } = loreFixture(t);
  const published = await answer('What is explained at /community.html?');
  assert.equal(published.ok, true);
  assert.equal(published.local, true);
  assert.match(published.reply, /explains the Battle Chamber/);
  assert.deepEqual(published.sources.map(source => source.path), [guide]);

  const missing = await answer('What is the dishwasher warranty at /community.html?');
  assert.equal(missing.local, true);
  assert.match(missing.reply, /can.t pin that down/);
  assert.deepEqual(missing.sources, []);
  assert.ok(calls.every(url => url.origin === 'https://cryptomoonboys.com'), 'factual questions never call Gemini');
  assert.deepEqual([...new Set(calls.map(url => url.pathname).filter(path => path.endsWith('.html')))], [guide]);
});

test('Gemini receives the leader persona for open chat and approved excerpts only for labeled fiction', async t => {
  const prompts = [];
  let reply = { mode: 'chat', reply: 'Ask someone what they enjoyed this week.', sources: [] };
  const { answer } = loreFixture(t, payload => {
    prompts.push(payload);
    return reply;
  });
  const openQuestion = 'What are some fun conversation starters?';
  const open = await answer(openQuestion);
  assert.equal(open.reply, reply.reply);
  assert.deepEqual(open.sources, []);

  reply = { mode: 'fiction', reply: 'Joe repaired the little boat by lantern light.', sources: [1] };
  const fictionQuestion = 'Write a short story about repairing small boats based on ' + bears.bio;
  const fiction = await answer(fictionQuestion);
  assert.equal(fiction.reply, 'Non-canon fiction\n\n' + reply.reply);
  assert.deepEqual(fiction.sources, [{ path: bears.bio, title: 'Nine Toes Joe Wiki' }]);

  reply = { mode: 'canon', reply: 'Joe repaired the little boat by lantern light.', sources: [1] };
  const unsupported = await answer(fictionQuestion);
  assert.match(unsupported.reply, /can.t pin that down/);
  assert.deepEqual(unsupported.sources, []);

  assert.equal(prompts.length, 3);
  for (const payload of prompts) assert.match(payload.systemInstruction.parts[0].text, /Nine Toes Joe, the Bears scout/);
  const request = payload => JSON.parse(payload.contents[0].parts[0].text);
  assert.equal(request(prompts[0]).question, openQuestion);
  assert.deepEqual(request(prompts[0]).publicReferences, []);
  assert.equal(request(prompts[1]).question, fictionQuestion);
  assert.deepEqual(request(prompts[1]).publicReferences, [{
    id: 1, title: 'Nine Toes Joe Wiki', excerpt: 'Nine Toes Joe repairs small boats and keeps a way home open.',
  }]);
});

const packs = [...factionConversationPacks, ...streetConversationPacks, ...crewConversationPacks];
const district = { tileSize: 32, natureIsland: true, harborWidth: 56, harborHeight: 34 };
const epoch = Date.UTC(2026, 11, 11);

function actors(left, right, x = 28, y = 20) {
  return [left, right].map((name, index) => ({
    id: waterfrontSpeakerId(name), x: (x + 0.3) * district.tileSize + index * 8,
    y: (y + 0.6) * district.tileSize,
  }));
}

function play(engine, pair, start = epoch, options = {}) {
  const lines = [0, 6_000, 12_000, 18_000].map(offset => engine.tick(pair, start + offset, { district, ...options })[0]);
  assert.deepEqual(engine.tick(pair, start + 24_000, { district, ...options }), []);
  assert.ok(pair.every(actor => !engine.holds(actor.id)));
  return lines;
}

function browserStorage() {
  const data = new Map();
  return { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) };
}

test('the packs cover every ambient speaker with complete, distinct exchanges and public sources', () => {
  const source = readFileSync(new URL('../waterfront/harbor-art.js', import.meta.url), 'utf8');
  const residents = source.slice(source.indexOf('const waterfrontRoamers = ['), source.indexOf('{ file: "roamers-guest'));
  const expected = new Set([
    ...Object.keys(LEADERS),
    ...[...residents.matchAll(/\["([a-z0-9-]+)", "[^"]+", \d+/g)].map(match => match[1]),
    'crew:0', 'crew:1',
  ]);
  assert.equal(expected.size, 37);
  const zones = new Set(['waterfront', 'arrival', 'landing', 'lighthouse', 'wall', 'yard', 'market',
    'garden', 'south', 'crossing', 'island']);
  const byId = new Map(packs.map(pack => [pack[0], pack]));
  const counts = new Map();
  const lines = new Set();
  const greetings = new Set();
  const records = new Map();
  const salutation = /\b(?:yoo?|oi|yes|easy|morning|evening|afternoon|hello|hey|hi(?:ya)?|alright|what’s (?:happening|good)|you good|safe|mate|my man|checking in|how’s you|good to see you|you about|you on)\b/i;
  assert.equal(byId.size, packs.length);
  for (const [id, cast, zone, wikiSource, dialogue, preceding, event] of packs) {
    assert.equal(cast.length, 2, id);
    assert.notEqual(cast[0], cast[1], id);
    for (const name of cast) {
      assert.ok(expected.has(name), id + ': ' + name);
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    assert.ok(zones.has(zone), id);
    assert.equal(dialogue.length, 4, id);
    const greeting = dialogue[0].match(/^.*?[.!?]/)?.[0] ?? '';
    assert.match(greeting, salutation, id);
    greetings.add(greeting.toLowerCase());
    assert.match(dialogue[3], /[.!]$/, id);
    for (const line of dialogue) {
      assert.ok(line.trim() && line.length <= 125 && !lines.has(line), id + ': ' + line);
      lines.add(line);
    }
    const [slug, anchor] = wikiSource.split('#');
    assert.match(slug, /^[a-z0-9-]+$/);
    if (!records.has(slug)) {
      records.set(slug, readFileSync(new URL('../../../wiki/' + slug + '.html', import.meta.url), 'utf8'));
    }
    if (anchor) assert.ok(records.get(slug).includes('id="' + anchor + '"'), wikiSource);
    if (preceding) {
      const original = byId.get(preceding);
      assert.ok(original, preceding);
      assert.deepEqual([...original[1]].sort(), [...cast].sort(), id);
      assert.ok(!original[5] && !original[6], 'Follow-ups have an independent, non-event opener');
    }
    if (event) assert.ok(['kaiju', 'nessie'].includes(event), id);
  }
  assert.ok(greetings.size >= 100);
  assert.ok(greetings.has('you good, fam?'));
  assert.ok(greetings.has('yes yes.'));
  for (const name of expected) assert.ok(counts.get(name) >= 4, name + ' has multiple scenes');
  const leaders = Object.keys(LEADERS);
  for (const [index, first] of leaders.entries()) {
    for (const second of leaders.slice(index + 1)) {
      assert.ok(factionConversationPacks.some(([, cast, , , , previous, event]) =>
        cast.includes(first) && cast.includes(second) && !previous && !event), first + '/' + second);
    }
  }
});

test('leaders play the authored exchange in order and choose a different scene when they meet again', t => {
  t.mock.method(globalThis, 'fetch', () => { throw Error('Ambient dialogue must work locally'); });
  const memory = browserStorage();
  const pair = actors('all-city-bulls', 'nomad-bears');
  const original = factionConversationPacks.find(([id]) => id === 'the-slowest-crossing')[4];
  const engine = createWaterfrontConversations(memory);
  const first = engine.tick(pair, epoch, { district })[0];
  assert.equal(first.text, original[0]);
  assert.ok(pair.every(actor => engine.holds(actor.id)));
  const lines = play(engine, pair);
  assert.deepEqual(lines.map(line => line.text), original);
  assert.deepEqual(lines.map(line => line.id), [pair[0].id, pair[1].id, pair[0].id, pair[1].id]);
  assert.match(lines[0].text, /^YOO, Joe\. You good\?/);
  assert.match(lines[3].text, /^Safe, Jack\. See you at the board\.$/);
  const restored = createWaterfrontConversations(memory);
  assert.notEqual(restored.tick(pair, epoch + 80_000, { district })[0].text, first.text);
});

test('the map can play a scene from every expanded section for all nine leaders', () => {
  const location = {
    waterfront: [28, 21], wall: [28, 12], market: [41, 21], landing: [22, 11],
    lighthouse: [22, 12], garden: [20, 22], crossing: [45, 19], south: [29, 27],
    yard: [35, 12], island: [59, 25],
  };
  for (const [key, leader] of Object.entries(LEADERS)) {
    const path = leader.bio.replace(/^\/wiki\//, '').replace(/\.html$/, '');
    const html = readFileSync(new URL('../../..' + leader.bio, import.meta.url), 'utf8');
    const biography = html.split('<h2 id="sources">', 1)[0];
    const expanded = [...biography.matchAll(/<h2 id="([^"]+)">([^<]+)<\/h2>/g)].slice(-6);
    assert.equal(expanded.length, 6, key);
    assert.equal(expanded.filter(([, , title]) => title.startsWith('Short lore · ')).length, 2, key);
    for (const [, section] of expanded) {
      const scene = factionConversationPacks.find(([, cast, , source]) =>
        cast.includes(key) && source === path + '#' + section);
      assert.ok(scene, key + ': ' + section);
      const [id, names, place, , lines] = scene;
      const memory = browserStorage();
      memory.setItem('waterfront.ambient-conversations.v2', JSON.stringify(
        Object.fromEntries(packs.filter(pack => pack[0] !== id).map(pack => [pack[0], epoch])),
      ));
      const pair = actors(...names, ...location[place]);
      const actual = play(createWaterfrontConversations(memory), pair);
      assert.deepEqual(actual.map(turn => turn.text), lines);
      assert.equal(actual[0].id, waterfrontSpeakerId(key));
    }
  }
});

test('location tags select a landmark scene and prevent it at a distant spot', () => {
  const create = () => createWaterfrontConversations();
  const text = create().tick(actors('all-city-bulls', 'nomad-bears', 22, 12), epoch, { district })[0].text;
  assert.match(text, /bend I meant for the shelter/);
  const elsewhere = create().tick(actors('all-city-bulls', 'nomad-bears', 59, 25), epoch, { district })[0].text;
  assert.match(elsewhere, /slowest crossing time/);
  assert.deepEqual([...waterfrontConversationPlaces(59, 25, district)].sort(),
    ['crossing', 'island', 'waterfront']);
});

test('follow-ups require the preceding exchange to finish and survive a reload', () => {
  const memory = browserStorage();
  const names = ['all-city-bulls', 'crypto-moongirls'];
  const initial = createWaterfrontConversations(memory);
  const pair = actors(...names);
  const opener = initial.tick(pair, epoch, { district })[0];
  assert.match(opener.text, /paid for one shift/);
  assert.deepEqual(initial.tick(pair.slice(1), epoch + 1000, { district }), []);
  assert.ok(pair.every(actor => !initial.holds(actor.id)));
  assert.notEqual(initial.tick(pair, epoch + 1500, { district })[0]?.text, opener.text,
    'an interrupted opener does not loop');
  assert.equal(memory.getItem('waterfront.ambient-conversations.v2'), undefined);
  const afterReload = createWaterfrontConversations(memory);
  const landing = actors(...names, 22, 12);
  assert.match(play(afterReload, landing, epoch + 80_000)[0].text, /paid for one shift/);
  const completed = createWaterfrontConversations(memory);
  assert.match(play(completed, landing, epoch + 180_000)[0].text, /found room on the crossing sheet/);
});

test('sea sightings use matching actors and event context, with independent scenes farther apart', () => {
  const engine = createWaterfrontConversations();
  const sailors = actors('sailor-bear', 'police-robot', 21, 10);
  const guides = actors('nomad-bears', 'police-bike', 42, 22);
  const both = sailors.concat(guides);
  const report = engine.tick(both, epoch, { district, events: (event, tile) =>
    event === 'nessie' && tile.x === 21 || event === 'kaiju' && tile.x === 42 });
  assert.equal(report.length, 2);
  assert.match(report[0].text, /dark line moving past the marker/);
  assert.match(report[1].text, /raised the Kaiju warning/);
  const ordinary = createWaterfrontConversations().tick(sailors, epoch, { district })[0].text;
  assert.match(ordinary, /one animal/);
});

test('arrival crew can speak across spawn and silently rest between complete exchanges', () => {
  const engine = createWaterfrontConversations();
  const crew = actors('crew:0', 'crew:1', 20, 14);
  crew[1].x = crew[0].x + 6.25 * district.tileSize;
  crew[1].y += 6;
  assert.match(engine.staticCrewLine().text, /Lumina’s blue lantern/);
  assert.match(play(engine, crew)[0].text, /Lumina’s blue lantern/);
  assert.deepEqual(engine.tick(crew, epoch + 30_000, { district }), []);
  assert.match(play(engine, crew, epoch + 80_000)[0].text, /chipped nine/);
});

test('ambient conversations reserve space around both speakers and can still start farther apart', () => {
  const first = actors('all-city-bulls', 'nomad-bears', 24, 20);
  const second = actors('hard-fork-rockers', 'rugpull-miners', 29, 20);
  const engine = createWaterfrontConversations();
  assert.equal(engine.tick([...first, ...second], epoch, { district }).length, 1);
  assert.equal(second.some(actor => engine.holds(actor.id)), false);
  for (const actor of second) actor.x += 3 * district.tileSize;
  assert.equal(engine.tick([...first, ...second], epoch + 1_000, { district }).length, 2);
});

test('pairs with no suitable authored scene stay silent and cameras release actors who leave', () => {
  const engine = createWaterfrontConversations({ getItem() { throw Error('optional storage'); } });
  const unmatched = actors('electric-blue', 'sailor-bear');
  assert.deepEqual(engine.tick(unmatched, epoch, { district }), []);
  const pair = actors('electric-blue', 'electric-green');
  assert.match(engine.tick(pair, epoch + 500, { district })[0].text, /fitting buzz/);
  assert.deepEqual(engine.tick([], epoch + 600, { district }), []);
  assert.ok(pair.every(actor => !engine.holds(actor.id)));
});
