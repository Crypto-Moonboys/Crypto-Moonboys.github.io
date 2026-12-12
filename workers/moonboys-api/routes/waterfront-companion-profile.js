import { projectWaterfrontExplorer, validateWaterfrontExplorer } from '../blocktopia/waterfront-shared-explorer.mjs';
import { waterfrontCompanionOffers, waterfrontCompanionRole } from '../../../games/block-topia/waterfront/companion.mjs';
import { normalizeSharedArt } from '../../../games/block-topia/waterfront/companion-shared-art.mjs';
import { creatorClaim } from './moonboys-companion.js';
import { readPublishedCommunityWorlds } from './community-wiki-ask.js';

const SKILL = { task: 'scout', job: 'scout', play: 'performer', spar: 'sparring' };
const LOOKS = new Set(['moonpet', 'esp32', 'pfp', 'sprite', 'walker', 'wiki']);
const ID = /^[a-f0-9-]{36}$/u;
const HEARTBEAT_SECONDS = 35;
const MATCH_SECONDS = 180;
const RESULT_SECONDS = 300;
const EXPIRED_NOTICE_SECONDS = 45;
const CLOSED_NOTICE_SECONDS = 45;
const ALIVE = `JOIN waterfront_seats s ON s.telegram_id = p.owner AND s.lease_id = p.lease AND s.expires_at > ?`;
const MATCH_SEATS_ALIVE = `EXISTS (SELECT 1 FROM waterfront_seats s WHERE s.telegram_id = inviter
    AND s.lease_id = inviter_lease AND s.expires_at > ?)
  AND EXISTS (SELECT 1 FROM waterfront_seats s WHERE s.telegram_id = guest
    AND s.lease_id = guest_lease AND s.expires_at > ?)`;
const CLOSE_MATCH = "state = 'declined', expires_at = ?, pair_key = 'closed:' || id";

async function journal(db, owner) {
  const { results } = await db.prepare(`SELECT npc, activity, COUNT(*) AS count
    FROM waterfront_companion_journal WHERE owner = ? GROUP BY npc, activity`).bind(owner).all();
  const skills = { scout: 0, performer: 0, sparring: 0 };
  const relationships = {};
  const training = {};
  for (const entry of results) {
    skills[SKILL[entry.activity]] += entry.count;
    relationships[entry.npc] = (relationships[entry.npc] || 0) + entry.count;
    if (entry.activity === 'spar') training[entry.npc] = entry.count;
  }
  const recent = await db.prepare(`SELECT npc, activity, day FROM waterfront_companion_journal
    WHERE owner = ? ORDER BY day DESC, completed_at DESC, npc, activity LIMIT 1`).bind(owner).first();
  return { skills, relationships, training, recent };
}

function validActivity(id, activity) {
  const role = waterfrontCompanionRole(id);
  return Boolean(role && Object.hasOwn(SKILL, activity) && waterfrontCompanionOffers(role, activity));
}

async function ownWiki(env, owner) {
  const claim = await creatorClaim(env, owner);
  if (!claim) return null;
  const index = await readPublishedCommunityWorlds(env);
  const world = index.worlds.find(entry => entry.slug === claim.slug);
  if (!world) return null;
  const profile = world.pages.find(page => page.kind === 'profile');
  const setting = world.pages.find(page => page.kind === 'world');
  return {
    slug: world.slug,
    name: profile.title,
    bio: profile.excerpt,
    district: setting.excerpt.match(/\bhome district:\s*([^.!?;\n]{1,90})/iu)?.[1]?.trim() || '',
    world: setting.excerpt,
    url: profile.url,
  };
}

async function presence(db, owner, lease, now) {
  return db.prepare(`SELECT p.*, s.faction_id FROM waterfront_companion_presence p
    ${ALIVE} WHERE p.owner = ? AND p.lease = ? AND p.expires_at > ?`)
    .bind(now, owner, lease, now).first();
}

const nearby = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) <= 8;

function projectMatch(row, owner, now) {
  const host = row.inviter === owner;
  const mine = host ? row.inviter_moves : row.guest_moves;
  const theirs = host ? row.guest_moves : row.inviter_moves;
  const faction = host ? row.guest_faction : row.inviter_faction;
  const active = row.state === 'pending' || row.state === 'accepted';
  return {
    id: row.id, incoming: !host, faction, game: row.game, submitted: mine !== null,
    state: active && (row.expires_at <= now || !faction) ? 'expired' : row.state,
    expires_at: row.expires_at, opponent_online: Boolean(faction && (host ? row.guest_present : row.inviter_present)),
    rounds: row.state === 'complete' ? [...mine].map((move, i) => ({
      mine: Number(move), theirs: Number(theirs[i]),
      result: ['tie', 'win', 'loss'][(Number(move) - Number(theirs[i]) + 3) % 3],
    })) : [],
  };
}

async function sharedMatches(db, owner, lease, now, sharing = false) {
  const { results } = await db.prepare(`SELECT m.*, a.faction_id AS inviter_faction, b.faction_id AS guest_faction,
      p.public_id AS inviter_present, q.public_id AS guest_present
    FROM waterfront_companion_matches m
    LEFT JOIN waterfront_seats a ON a.telegram_id = m.inviter AND a.lease_id = m.inviter_lease AND a.expires_at > ?
    LEFT JOIN waterfront_seats b ON b.telegram_id = m.guest AND b.lease_id = m.guest_lease AND b.expires_at > ?
    LEFT JOIN waterfront_companion_presence p ON p.owner = m.inviter AND p.lease = m.inviter_lease AND p.expires_at > ?
    LEFT JOIN waterfront_companion_presence q ON q.owner = m.guest AND q.lease = m.guest_lease AND q.expires_at > ?
    WHERE (m.inviter = ? OR m.guest = ?) AND (
      (m.state = 'complete' AND m.expires_at > ?) OR
      (((m.inviter = ? AND m.inviter_lease = ?) OR (m.guest = ? AND m.guest_lease = ?))
        AND (? OR m.state = 'declined')
        AND (m.expires_at > ? OR (m.state IN ('pending', 'accepted') AND m.expires_at > ?)))
    )
    ORDER BY CASE WHEN m.state IN ('pending', 'accepted') AND m.expires_at > ? THEN 0 ELSE 1 END,
      m.expires_at DESC, m.id LIMIT 48`)
    .bind(now, now, now, now, owner, owner, now, owner, lease, owner, lease, Number(sharing),
      now, now - EXPIRED_NOTICE_SECONDS, now).all();
  return { matches: results.map(row => projectMatch(row, owner, now)), server_time: now };
}

async function sharedState(db, me, now, knownArt) {
  const wantsArt = Array.isArray(knownArt);
  const known = new Set(wantsArt ? knownArt.slice(0, 9).filter(id => typeof id === 'string' && ID.test(id)) : []);
  const cast = await db.prepare(`SELECT p.public_id AS id, s.faction_id AS faction, p.x, p.y, p.facing, p.appearance,
      p.art, p.art_revision, p.explorer_x, p.explorer_y, p.explorer_facing, p.explorer_avatar,
      p.wave_to = ? AND p.wave_until > ? AS waving
    FROM waterfront_companion_presence p ${ALIVE}
    WHERE p.owner <> ? AND p.expires_at > ? ORDER BY faction`).bind(me.public_id, now, now, me.owner, now).all();
  return {
    players: cast.results.map(({ art, art_revision, explorer_x, explorer_y, explorer_facing, explorer_avatar, ...row }) => ({
      ...row, nearby: nearby(me, row),
      ...projectWaterfrontExplorer({ explorer_x, explorer_y, explorer_facing, explorer_avatar }),
      ...(wantsArt && art_revision ? { art_revision, ...(!known.has(art_revision) ? { art: JSON.parse(art) } : {}) } : {}),
    })),
    ...await sharedMatches(db, me.owner, me.lease, now, true),
  };
}

async function openMatch(db, body, me, now) {
  if (!ID.test(body.target || '') || !['play', 'spar'].includes(body.game)) return false;
  const other = await db.prepare(`SELECT p.* FROM waterfront_companion_presence p ${ALIVE}
    WHERE p.public_id = ? AND p.owner <> ? AND p.expires_at > ?`)
    .bind(now, body.target, me.owner, now).first();
  if (!other || !nearby(me, other)) return false;
  const pair = [me.owner, other.owner].sort().join(':');
  const result = await db.prepare(`INSERT INTO waterfront_companion_matches
    (pair_key,id,inviter,guest,inviter_lease,guest_lease,game,state,expires_at)
    SELECT ?,?,?,?,?,?,?,'pending',? WHERE (
      SELECT COUNT(*) FROM waterfront_companion_presence p ${ALIVE}
      WHERE p.public_id IN (?,?) AND p.expires_at > ?
    ) = 2
    ON CONFLICT(pair_key) DO UPDATE SET id=excluded.id, inviter=excluded.inviter, guest=excluded.guest,
      inviter_lease=excluded.inviter_lease, guest_lease=excluded.guest_lease, game=excluded.game,
      state='pending', inviter_moves=NULL, guest_moves=NULL, expires_at=excluded.expires_at
    WHERE waterfront_companion_matches.expires_at <= ?
       OR NOT EXISTS (SELECT 1 FROM waterfront_seats s WHERE s.telegram_id = waterfront_companion_matches.inviter
         AND s.lease_id = waterfront_companion_matches.inviter_lease AND s.expires_at > ?)
       OR NOT EXISTS (SELECT 1 FROM waterfront_seats s WHERE s.telegram_id = waterfront_companion_matches.guest
         AND s.lease_id = waterfront_companion_matches.guest_lease AND s.expires_at > ?)`)
    .bind(pair, crypto.randomUUID(), me.owner, other.owner, me.lease, other.lease, body.game, now + MATCH_SECONDS,
      now, me.public_id, other.public_id, now, now, now, now).run();
  return result.meta.changes === 1;
}

async function changeMatch(db, body, owner, lease, now, me) {
  if (!ID.test(body.id || '')) return false;
  const row = await db.prepare(`SELECT * FROM waterfront_companion_matches WHERE id = ? AND expires_at > ?
    AND ((inviter = ? AND inviter_lease = ?) OR (guest = ? AND guest_lease = ?))`)
    .bind(body.id, now, owner, lease, owner, lease).first();
  if (!row) return false;
  const host = row.inviter === owner;
  if (body.op === 'accept') {
    if (host || !me) return false;
    const other = await presence(db, row.inviter, row.inviter_lease, now);
    if (!other || !nearby(me, other)) return false;
    const result = await db.prepare(`UPDATE waterfront_companion_matches SET state = 'accepted', expires_at = ?
      WHERE id = ? AND state = 'pending' AND expires_at > ?`)
      .bind(now + MATCH_SECONDS, row.id, now).run();
    return result.meta.changes === 1;
  }
  if (body.op === 'decline') {
    const result = await db.prepare(`UPDATE waterfront_companion_matches SET ${CLOSE_MATCH}
      WHERE id = ? AND state IN ('pending', 'accepted') AND expires_at > ?`)
      .bind(now + CLOSED_NOTICE_SECONDS, row.id, now).run();
    return result.meta.changes === 1;
  }
  if (!Array.isArray(body.moves) || body.moves.length !== 3 ||
      !body.moves.every(move => Number.isInteger(move) && move >= 0 && move <= 2)) return false;
  const own = host ? 'inviter_moves' : 'guest_moves';
  const theirs = host ? 'guest_moves' : 'inviter_moves';
  // Both seats must still be active. A short map-presence timeout cannot undo the accepted encounter.
  const result = await db.prepare(`UPDATE waterfront_companion_matches SET ${own} = ?,
    state = CASE WHEN ${theirs} IS NOT NULL THEN 'complete' ELSE state END,
    expires_at = CASE WHEN ${theirs} IS NOT NULL THEN ? ELSE expires_at END,
    pair_key = CASE WHEN ${theirs} IS NOT NULL THEN 'result:' || id ELSE pair_key END
    WHERE id = ? AND expires_at > ? AND state = 'accepted' AND ${own} IS NULL AND ${MATCH_SEATS_ALIVE}`)
    .bind(body.moves.join(''), now + RESULT_SECONDS, row.id, now, now, now).run();
  return result.meta.changes === 1;
}

export async function companionProfileOperation(env, { owner, lease, body, now, respond }) {
  const db = env.DB;
  const { op } = body;
  if (op === 'journal') return respond({ ok: true, journal: await journal(db, owner) });
  if (op === 'wiki') return respond({ ok: true, wiki: await ownWiki(env, owner) });
  if (op === 'results') return respond({ ok: true, ...await sharedMatches(db, owner, lease, now) });
  if (op === 'record') {
    if (!validActivity(body.npc, body.activity)) return respond({ error: 'invalid_activity' }, 400);
    const day = new Date(now * 1000).toISOString().slice(0, 10);
    // Encounters run in browsers. Their receipt only advances the companion journal.
    const result = await db.prepare(`INSERT INTO waterfront_companion_journal (owner,day,npc,activity,completed_at)
      SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM waterfront_companion_journal WHERE owner=? AND day=?) < 20
        AND (? <> 'job' OR EXISTS (SELECT 1 FROM waterfront_companion_journal WHERE owner=? AND npc=?))
      ON CONFLICT DO NOTHING`).bind(owner, day, body.npc, body.activity, now, owner, day, body.activity, owner, body.npc).run();
    return respond({ ok: true, saved: result.meta.changes === 1, journal: await journal(db, owner) });
  }
  if (op === 'unshare') {
    await db.batch([
      db.prepare('DELETE FROM waterfront_companion_presence WHERE owner = ? AND lease = ?').bind(owner, lease),
      db.prepare(`UPDATE waterfront_companion_matches SET ${CLOSE_MATCH}
        WHERE state IN ('pending', 'accepted') AND expires_at > ?
          AND ((inviter = ? AND inviter_lease = ?) OR (guest = ? AND guest_lease = ?))`)
        .bind(now + CLOSED_NOTICE_SECONDS, now, owner, lease, owner, lease),
    ]);
    return respond({ ok: true, players: [], ...await sharedMatches(db, owner, lease, now) });
  }
  if (op === 'share') {
    const { x, y, facing, appearance } = body;
    if (!Number.isInteger(x) || x < 0 || x >= 84 || !Number.isInteger(y) || y < 0 || y >= 60 ||
        !Number.isInteger(facing) || facing < 0 || facing > 3 || !LOOKS.has(appearance)) return respond({ error: 'invalid_position' }, 400);
    const art = normalizeSharedArt(appearance, body.art);
    if (Object.hasOwn(body, 'art') && !art) return respond({ error: 'invalid_companion_art' }, 400);
    const explorer = validateWaterfrontExplorer(body.explorer);
    if (Object.hasOwn(body, 'explorer') && !explorer) return respond({ error: 'invalid_explorer_position' }, 400);
    await db.batch([
      db.prepare('DELETE FROM waterfront_companion_presence WHERE expires_at <= ?').bind(now),
      db.prepare(`DELETE FROM waterfront_companion_matches WHERE expires_at <= ?
        AND (state NOT IN ('pending', 'accepted') OR expires_at <= ?)`).bind(now, now - EXPIRED_NOTICE_SECONDS),
      db.prepare(`INSERT INTO waterfront_companion_presence (owner,public_id,lease,x,y,facing,appearance,expires_at,art,art_revision,
          explorer_x,explorer_y,explorer_facing,explorer_avatar)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(owner) DO UPDATE SET
          public_id=CASE WHEN lease=excluded.lease THEN public_id ELSE excluded.public_id END,
          wave_to=CASE WHEN lease=excluded.lease THEN wave_to ELSE NULL END,
          wave_until=CASE WHEN lease=excluded.lease THEN wave_until ELSE NULL END,
          art_revision=CASE WHEN lease=excluded.lease AND appearance=excluded.appearance AND art IS excluded.art
            THEN art_revision ELSE excluded.art_revision END,
          art=excluded.art,
          explorer_x=excluded.explorer_x, explorer_y=excluded.explorer_y,
          explorer_facing=excluded.explorer_facing, explorer_avatar=excluded.explorer_avatar,
          lease=excluded.lease,x=excluded.x,y=excluded.y,facing=excluded.facing,appearance=excluded.appearance,
          expires_at=excluded.expires_at`).bind(owner, crypto.randomUUID(), lease, x, y, facing, appearance,
        now + HEARTBEAT_SECONDS, art ? JSON.stringify(art) : null, art ? crypto.randomUUID() : null,
        explorer?.x ?? null, explorer?.y ?? null, explorer?.facing ?? null, explorer?.avatar ?? null),
    ]);
    const me = await presence(db, owner, lease, now);
    return respond({ ok: true, ...(me ? await sharedState(db, me, now, body.known_art) : { players: [], matches: [] }) });
  }
  if (!['wave', 'invite', 'accept', 'decline', 'moves'].includes(op)) return respond({ error: 'invalid_operation' }, 400);
  const sharingRequired = ['wave', 'invite', 'accept'].includes(op);
  const me = await presence(db, owner, lease, now);
  if (!me && sharingRequired) return respond({ error: 'share_required' }, 409);
  if (op === 'wave') {
    if (!ID.test(body.target || '')) return respond({ error: 'invalid_target' }, 400);
    const target = await db.prepare(`SELECT p.* FROM waterfront_companion_presence p ${ALIVE}
      WHERE p.public_id = ? AND p.owner <> ? AND p.expires_at > ?`).bind(now, body.target, owner, now).first();
    if (!target || !nearby(me, target)) return respond({ error: 'encounter_unavailable' }, 409);
    await db.prepare(`UPDATE waterfront_companion_presence SET wave_to = ?, wave_until = ?
      WHERE owner = ? AND lease = ? AND COALESCE(wave_until, 0) <= ?`)
      .bind(target.public_id, now + 18, owner, lease, now).run();
    return respond({ ok: true, ...await sharedState(db, me, now, body.known_art) });
  }
  const changed = op === 'invite' ? await openMatch(db, body, me, now) : await changeMatch(db, body, owner, lease, now, me);
  if (!changed) return respond({ error: 'encounter_unavailable' }, 409);
  const state = me ? await sharedState(db, me, now, body.known_art) : {
    players: [], ...await sharedMatches(db, owner, lease, now, true),
  };
  return respond({ ok: true, ...state });
}
