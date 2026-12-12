import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './lib/telegram-website-auth-fixtures.mjs';
import { handleWaterfrontCompanion } from '../workers/moonboys-api/routes/waterfront-companion.js';

function setup(t) {
  const { sqlite, env } = fixture();
  t.after(() => sqlite.close());
  for (const file of ['131_waterfront_seats.sql', '144_moonpet_devices.sql', '147_community_wiki_access.sql',
    '149_waterfront_companion_profiles.sql', '153_waterfront_companion_art.sql', '155_waterfront_shared_explorers.sql']) {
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
  const share = (owner, x, time) => call(owner, 'share', { x, y: 3, facing: 0, appearance: 'pfp' }, time);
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

test('guest roamers give journal credit for their playable activities', async t => {
  const { call } = setup(t);
  for (const [npc, activity] of [['captain', 'task'], ['basketball-cat', 'spar'], ['gk-niftyhead', 'play']]) {
    const receipt = { npc: 'roamer:' + npc, activity };
    assert.equal((await call(1, 'record', receipt)).saved, true);
    assert.equal((await call(1, 'record', receipt)).saved, false);
  }
  assert.equal((await call(1, 'record', { npc: 'roamer:captain', activity: 'job' })).saved, true);
  assert.equal((await call(1, 'record', { npc: 'roamer:gk-niftyhead', activity: 'spar' })).status, 400);
  assert.equal((await call(1, 'record', { npc: 'roamer:made-up', activity: 'play' })).status, 400);
  const { journal } = await call(1, 'journal');
  assert.deepEqual(journal.skills, { scout: 2, performer: 1, sparring: 1 });
  assert.deepEqual(journal.relationships, { 'roamer:captain': 2, 'roamer:basketball-cat': 1, 'roamer:gk-niftyhead': 1 });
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
  assert.equal((await call(2, 'unshare')).matches[0].id, id);
  assert.equal((await share(1, 1)).players.some(player => player.id === guest.id), false);
  assert.equal((await share(1, 1)).matches[0].id, id);
  assert.equal((await call(2, 'results')).matches[0].id, id);
});

test('both players can recover a last-second result privately and start a new match immediately', async t => {
  const { call, share, leases, now, sqlite } = setup(t);
  sqlite.prepare('UPDATE waterfront_seats SET expires_at = ?').run(now + 600);
  await share(1, 1);
  await share(2, 3);
  const [guest] = (await share(1, 1)).players;
  const { matches: [invite], server_time: serverTime } = await call(1, 'invite', { target: guest.id, game: 'play' });
  assert.equal(invite.expires_at, now + 180);
  assert.equal(serverTime, now);
  const [accepted] = (await call(2, 'accept', { id: invite.id }, now + 1)).matches;
  assert.equal(accepted.expires_at, now + 181);

  await share(1, 1, now + 170);
  await share(2, 3, now + 170);
  const submittedAt = now + 179;
  const submitted = await Promise.all([
    call(1, 'moves', { id: invite.id, moves: [0, 2, 1] }, submittedAt),
    call(2, 'moves', { id: invite.id, moves: [1, 1, 1] }, submittedAt),
  ]);
  assert.ok(submitted.every(result => result.ok));
  const [finished] = (await call(1, 'results', {}, submittedAt)).matches;
  assert.equal(finished.state, 'complete');
  assert.equal(finished.expires_at, submittedAt + 300);
  assert.deepEqual(finished.rounds.map(round => round.result), ['loss', 'win', 'tie']);
  const rematch = await call(2, 'invite', { target: (await share(2, 3, submittedAt)).players[0].id, game: 'spar' }, submittedAt);
  assert.deepEqual(rematch.matches.map(match => match.state), ['pending', 'complete']);
  assert.deepEqual((await call(3, 'results', {}, submittedAt)).matches, []);

  const reconnectAt = submittedAt + 36;
  assert.equal((await share(1, 1, reconnectAt)).players.length, 0);
  assert.deepEqual((await call(1, 'results', {}, reconnectAt)).matches[0].rounds, finished.rounds);
  const oldLease = leases[1];
  leases[1] = '5645fa88-2ac3-4ac6-ae1b-5722ef69243f';
  sqlite.prepare('UPDATE waterfront_seats SET lease_id = ? WHERE telegram_id = ?').run(leases[1], '2');
  assert.equal((await call(2, 'results', { lease_id: oldLease }, reconnectAt)).status, 403);
  const [recovered] = (await call(2, 'results', {}, reconnectAt)).matches;
  assert.equal(recovered.id, invite.id);
  assert.deepEqual(recovered.rounds.map(round => round.result), ['win', 'loss', 'tie']);
  assert.deepEqual((await call(1, 'results', {}, finished.expires_at)).matches, []);
});

test('timed-out encounters stay visible briefly without revealing submitted moves', async t => {
  const { call, share, now, sqlite } = setup(t);
  sqlite.prepare('UPDATE waterfront_seats SET expires_at = ?').run(now + 360);
  await share(1, 1);
  await share(2, 3);
  const [guest] = (await share(1, 1)).players;
  const [{ id }] = (await call(1, 'invite', { target: guest.id, game: 'spar' })).matches;
  await call(2, 'accept', { id });
  await call(1, 'moves', { id, moves: [0, 1, 2] });
  const [waiting] = (await share(2, 3, now + 179)).matches;
  assert.equal(waiting.state, 'accepted');
  assert.equal(waiting.opponent_online, false);
  assert.deepEqual(waiting.rounds, []);
  await share(1, 1, now + 179);
  const [expired] = (await share(2, 3, now + 180)).matches;
  assert.equal(expired.state, 'expired');
  assert.deepEqual(expired.rounds, []);
  assert.equal((await call(2, 'moves', { id, moves: [0, 1, 2] }, now + 180)).status, 409);
  assert.deepEqual((await share(2, 3, now + 225)).matches, []);
});

test('an accepted match survives expired map presence while both original seats remain active', async t => {
  const { call, share, now, sqlite, leases } = setup(t);
  await share(1, 1);
  await share(2, 3);
  const [guest] = (await share(1, 1)).players;
  const [{ id }] = (await call(1, 'invite', { target: guest.id, game: 'spar' })).matches;
  await call(2, 'accept', { id });
  // Both positions have expired, but their accepted match remains open on their actual seats.
  const [{ submitted, opponent_online, rounds }] = (await call(1, 'moves', { id, moves: [0, 1, 2] }, now + 36)).matches;
  assert.equal(submitted, true);
  assert.equal(opponent_online, false);
  assert.deepEqual(rounds, []);

  const freshLease = 'c856798c-e12d-4595-a404-adcd7747251a';
  sqlite.prepare('UPDATE waterfront_seats SET lease_id=? WHERE telegram_id=?').run(freshLease, '1');
  assert.equal((await call(2, 'moves', { id, moves: [0, 1, 2] }, now + 37)).status, 409);
  sqlite.prepare('UPDATE waterfront_seats SET lease_id=? WHERE telegram_id=?').run(leases[0], '1');
  assert.equal((await call(2, 'moves', { id, moves: [0, 1, 2] }, now + 37)).matches[0].state, 'complete');
});

test('withdrawing sharing or cancelling a match closes it privately and frees a rematch', async t => {
  const { call, share, now } = setup(t);
  await share(1, 1);
  await share(2, 3);
  const [guest] = (await share(1, 1)).players;
  const [{ id }] = (await call(1, 'invite', { target: guest.id, game: 'spar' })).matches;
  await call(2, 'accept', { id });
  await call(1, 'moves', { id, moves: [0, 1, 2] });
  const [closed] = (await call(2, 'unshare')).matches;
  assert.equal(closed.id, id);
  assert.equal(closed.state, 'declined');
  assert.deepEqual(closed.rounds, []);
  assert.equal((await call(1, 'results')).matches[0].state, 'declined');
  assert.deepEqual((await call(3, 'results')).matches, []);
  assert.equal((await call(1, 'moves', { id, moves: [2, 2, 2] })).status, 409);
  assert.deepEqual((await call(2, 'results', {}, now + 45)).matches, []);

  const [opponent] = (await share(2, 3)).players;
  const [rematch] = (await call(2, 'invite', { target: opponent.id, game: 'play' })).matches;
  assert.equal(rematch.state, 'pending');
  assert.notEqual(rematch.id, id);
  await call(1, 'accept', { id: rematch.id });
  const [cancelled] = (await call(1, 'decline', { id: rematch.id }, now + 1)).matches;
  assert.equal(cancelled.id, rematch.id);
  assert.equal(cancelled.state, 'declined');
});

test('presence expires independently of the Waterfront seat', async t => {
  const { share, now } = setup(t);
  await share(1, 1);
  assert.equal((await share(2, 2, now + 20)).players.length, 1);
  assert.equal((await share(2, 2, now + 36)).players.length, 0);
});

test('explorer position requires separate opt-in and rejects points outside the live streets', async t => {
  const { call, share } = setup(t);
  const companion = { x: 3, y: 3, facing: 0, appearance: 'pfp' };
  const explorer = { x: 22, y: 14, facing: 2, avatar: 0 };
  await share(1, 3);
  const [privateCompanion] = (await share(2, 2)).players;
  assert.equal(Object.hasOwn(privateCompanion, 'explorer'), false);
  for (const invalid of [{ x: -1 }, { y: 1000 }, { avatar: 9 }, { facing: 4 }]) {
    const result = await call(1, 'share', { ...companion, explorer: { ...explorer, ...invalid } });
    assert.equal(result.status, 400);
    assert.equal(result.error, 'invalid_explorer_position');
  }
  assert.equal((await call(1, 'share', { ...companion, explorer })).status, 200);
  const [visible] = (await share(2, 2)).players;
  assert.deepEqual(visible.explorer, explorer);
  assert.equal(Object.keys(visible).some(key => key.startsWith('explorer_')), false);
  await share(1, 3);
  const [withdrawn] = (await share(2, 2)).players;
  assert.equal(withdrawn.id, visible.id);
  assert.equal(Object.hasOwn(withdrawn, 'explorer'), false);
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
  assert.equal((await call(1, 'share', { ...upload, appearance: 'esp32' })).status, 403);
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
  sqlite.prepare(`INSERT INTO moonpet_devices
    (device_id, token_hash, telegram_id, created_at, pair_expires_at, paired_at)
    VALUES ('paired-board', 'fixture-token', '1', 1, 20, 2)`).run();
  const board = { ...upload, appearance: 'esp32' };
  assert.equal((await call(1, 'share', { ...board, art: { ...newLook, variant: 'face' } })).status, 400);
  assert.equal((await call(1, 'share', { ...board, art: { variant: 'face' } })).status, 200);
  const [boardFace] = (await call(2, 'share', watch)).players;
  assert.deepEqual(boardFace.art, { variant: 'face' });
  assert.equal((await call(1, 'share', { ...board, art: newLook })).status, 200);
  const [boardPet] = (await call(2, 'share', watch)).players;
  assert.notEqual(boardPet.art_revision, boardFace.art_revision);
  assert.equal(boardPet.appearance, 'esp32');
  assert.deepEqual(boardPet.art, newLook);
  await call(1, 'unshare');
  assert.deepEqual((await call(2, 'share', watch)).players, []);
  assert.equal(sqlite.prepare('SELECT art FROM waterfront_companion_presence WHERE owner = ?').get('1'), undefined);
});
