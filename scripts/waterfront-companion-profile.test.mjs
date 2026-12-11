import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './lib/telegram-website-auth-fixtures.mjs';
import { handleWaterfrontCompanion } from '../workers/moonboys-api/routes/waterfront-companion.js';

function setup(t) {
  const { sqlite, env } = fixture();
  t.after(() => sqlite.close());
  for (const file of ['131_waterfront_seats.sql', '144_moonpet_devices.sql', '147_community_wiki_access.sql',
    '149_waterfront_companion_profiles.sql', '153_waterfront_companion_art.sql']) {
    sqlite.exec(readFileSync(new URL('../workers/moonboys-api/migrations/' + file, import.meta.url), 'utf8'));
  }
  const now = 1_800_000_000;
  const seat = sqlite.prepare('INSERT INTO waterfront_seats VALUES (?, ?, ?, ?)');
  const leases = ['01e9c721-3672-4b8d-a74e-8eefc94410ed', '7b881699-852a-4c0a-8ea3-c0de93d45fd7', '72c495b4-6581-45eb-be41-ad5fa662bb93'];
  for (const [index, faction] of ['all-city-bulls', 'nomad-bears', 'hard-fork-rockers'].entries()) {
    seat.run(faction, String(index + 1), leases[index], now + 80);
  }
  async function call(owner, op, body = {}, time = now) {
    const request = new Request('https://api.test/blocktopia/waterfront/companion', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ telegram_auth: String(owner), lease_id: leases[owner - 1], op, ...body }),
    });
    const response = await handleWaterfrontCompanion(request, env, {
      cors: {}, authenticate: body => ({ ok: true, telegramId: body.telegram_auth }),
      requireMembership: () => ({ ok: true }), limitIp: () => null, limitOwner: () => null,
      now: () => time * 1000,
    });
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
    return { status: response.status, ...(await response.json()) };
  }
  const share = (owner, x, time) => call(owner, 'share', { x, y: 3, facing: 0, appearance: 'esp32' }, time);
  return { call, share, leases, now, sqlite };
}

test('an active seat receives only its own linked and published Wiki profile', async t => {
  const { call, sqlite } = setup(t);
  sqlite.prepare('INSERT INTO community_wiki_membership_claims VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run('1', 'Harbor', 'fixture-code', 0, 0, '101', 1);
  const world = (slug, name) => ({ slug, creator: 'Harbor', revision: 'a'.repeat(40), assistant_enabled: false, assistant: null,
    pages: ['profile', 'timeline', 'world', 'gallery', 'sources'].map(kind => ({ kind, title: name,
      url: '/wiki/' + slug + (kind === 'profile' ? '' : '-' + kind) + '.html',
      excerpt: kind === 'profile' ? 'A scout and map maker.' : 'Home district: East Harbor. A story by the docks.' })) });
  const mock = t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url, 'https://cryptomoonboys.com/community-wikis/device-index.json');
    return Response.json({ version: 1, worlds: [world('community-other-202', 'Other World'), world('community-harbor-101', 'Harbor World')] });
  });
  assert.equal((await call(2, 'wiki')).wiki, null);
  assert.equal(mock.mock.callCount(), 0);
  const profile = (await call(1, 'wiki')).wiki;
  assert.equal(profile.name, 'Harbor World');
  assert.equal(profile.bio, 'A scout and map maker.');
  assert.equal(profile.district, 'East Harbor');
});

test('companion journal persists by account, credits each activity once daily and tracks spar training', async t => {
  const { call, leases } = setup(t);
  const record = { npc: 'leader:2', activity: 'spar' };
  assert.equal((await call(1, 'record', { ...record, lease_id: leases[1] })).status, 403);
  assert.equal((await call(1, 'record', { npc: 'made-up', activity: 'spar' })).status, 400);
  assert.equal((await call(1, 'record', { npc: 'roamer:police-robot', activity: 'spar' })).status, 400);
  assert.equal((await call(1, 'record', { npc: 'roamer:police-robot', activity: 'job' })).saved, false);
  assert.equal((await call(1, 'record', record)).saved, true);
  assert.equal((await call(1, 'record', record)).saved, false);
  const { journal } = await call(1, 'journal');
  assert.deepEqual(journal.skills, { scout: 0, performer: 0, sparring: 1 });
  assert.deepEqual(journal.training, { 'leader:2': 1 });
  assert.deepEqual(journal.relationships, { 'leader:2': 1 });
  assert.equal(journal.recent.activity, 'spar');
  assert.deepEqual((await call(2, 'journal')).journal.training, {});
});

test('two active seats opt in, wave, consent to a spar and see moves only after both submit', async t => {
  const { call, share } = setup(t);
  assert.deepEqual((await share(1, 1)).players, []);
  assert.equal((await share(2, 30)).players[0].nearby, false);
  const [guest] = (await share(1, 1)).players;
  assert.equal((await call(1, 'invite', { target: guest.id, game: 'spar' })).status, 409);
  await share(2, 3);
  assert.equal(guest.owner, undefined);
  assert.equal(guest.lease, undefined);
  assert.equal((await call(1, 'wave', { target: guest.id })).ok, true);
  assert.equal((await share(2, 3)).players[0].waving, 1);

  const invitation = await call(1, 'invite', { target: guest.id, game: 'spar' });
  const id = invitation.matches[0].id;
  assert.equal(invitation.matches[0].state, 'pending');
  assert.equal((await call(1, 'accept', { id })).status, 409);
  await share(3, 4);
  assert.equal((await call(3, 'accept', { id })).status, 409);
  assert.equal((await call(2, 'accept', { id })).matches[0].state, 'accepted');
  assert.equal((await call(1, 'moves', { id, moves: [0, 1] })).status, 409);
  assert.equal((await call(1, 'moves', { id, moves: [0, 1, 2] })).matches[0].submitted, true);
  assert.equal((await call(1, 'moves', { id, moves: [1, 1, 1] })).status, 409);
  assert.deepEqual((await share(2, 3)).matches[0].rounds, []);
  const finished = (await call(2, 'moves', { id, moves: [2, 1, 0] })).matches[0];
  assert.equal(finished.state, 'complete');
  assert.deepEqual(finished.rounds.map(round => round.result), ['loss', 'tie', 'win']);
  assert.deepEqual((await share(1, 1)).matches[0].rounds.map(round => round.result), ['win', 'tie', 'loss']);
  await call(2, 'unshare');
  assert.equal((await share(1, 1)).players.some(player => player.id === guest.id), false);
  assert.deepEqual((await share(1, 1)).matches, []);
});

test('presence expires independently of the Waterfront seat', async t => {
  const { share, now } = setup(t);
  await share(1, 1);
  assert.equal((await share(2, 2, now + 20)).players.length, 1);
  assert.equal((await share(2, 2, now + 36)).players.length, 0);
});

test('shared artwork is bounded, versioned and available only to active opted-in seats', async t => {
  const { call, sqlite } = setup(t);
  const upload = { x: 1, y: 3, facing: 0, appearance: 'pfp', art: {
    width: 1, height: 1, pixels: Buffer.from([20, 40, 60, 255]).toString('base64'),
    source: 'https://private.example/original.png',
  } };
  const watch = { x: 2, y: 3, facing: 0, appearance: 'moonpet', known_art: [] };
  assert.equal((await call(1, 'share', { ...upload, art: { ...upload.art, width: 49 } })).status, 400);
  assert.equal((await call(1, 'share', { ...upload, art: { ...upload.art, pixels: 'broken' } })).status, 400);
  assert.equal((await call(1, 'share', { ...upload, appearance: 'esp32', art: { variant: 'egg' } })).status, 403);
  assert.deepEqual((await call(1, 'share', upload)).players, []);
  const [first] = (await call(2, 'share', watch)).players;
  assert.deepEqual(first.art, { width: 1, height: 1, pixels: upload.art.pixels });
  assert.equal(first.owner, undefined);
  assert.equal((await call(3, 'wave', { target: first.id, known_art: [] })).status, 409);
  await call(1, 'share', { ...upload, x: 3 });
  const [cached] = (await call(2, 'share', { ...watch, known_art: [first.art_revision] })).players;
  assert.equal(cached.art, undefined);
  assert.equal(cached.art_revision, first.art_revision);
  const newLook = { width: 1, height: 1, pixels: Buffer.from([4, 5, 6, 255]).toString('base64') };
  await call(1, 'share', { ...upload, appearance: 'moonpet', art: newLook });
  const [updated] = (await call(2, 'share', { ...watch, known_art: [first.art_revision] })).players;
  assert.notEqual(updated.art_revision, first.art_revision);
  assert.deepEqual(updated.art, newLook);
  await call(1, 'unshare');
  assert.deepEqual((await call(2, 'share', watch)).players, []);
  assert.equal(sqlite.prepare('SELECT art FROM waterfront_companion_presence WHERE owner = ?').get('1'), undefined);
});
