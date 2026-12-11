import { LEADERS } from '../../../js/waterfront-faction-identities.mjs';

const DAY_MS = 86_400_000;
export const WATERFRONT_RETENTION_DAYS = 90;
const PAGE = 25;
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
const PLAYER = '';
const SPEAKERS = ['player', 'moonpet', 'character'];
const ignored = new Set('what which when where would should could shall will with from have were about this that tell your said remember talk talked promise promised discuss discussed again last time then today before hello recall'.split(' '));

async function selectedPet(db, owner) {
  const row = await db.prepare(`SELECT a.pet_id FROM telegram_pet_active_slots a
    JOIN telegram_pet_season_slots s ON s.pet_id=a.pet_id AND s.telegram_id=a.telegram_id AND s.season_key=a.season_key
    JOIN telegram_pet_instances i ON i.pet_id=s.pet_id AND i.telegram_id=s.telegram_id AND i.season_key=s.season_key
    WHERE a.telegram_id=? AND s.status='active' AND i.status='active' LIMIT 1`).bind(owner).first();
  return row?.pet_id ?? null;
}

async function resolveSpeaker(db, owner, speaker) {
  if (speaker === 'player') return PLAYER;
  if (speaker === 'character') return 'waterfront-character';
  if (speaker === 'moonpet') {
    const pet = await selectedPet(db, owner);
    return pet ? 'pet:' + pet : null;
  }
  return null;
}

const settingsFor = (db, owner) => db.prepare(
  'SELECT enabled,generation FROM waterfront_npc_memory_settings WHERE owner=?',
).bind(owner).first();

export async function handleWaterfrontMemory(db, owner, body, now) {
  if (body.memory_op === 'settings') {
    if (typeof body.enabled === 'boolean') {
      const setting = db.prepare(`INSERT INTO waterfront_npc_memory_settings (owner,enabled,generation) VALUES (?,?,?)
        ON CONFLICT(owner) DO UPDATE SET enabled=excluded.enabled,generation=excluded.generation
        WHERE enabled<>excluded.enabled`).bind(owner, Number(body.enabled), crypto.randomUUID());
      if (body.enabled) await setting.run();
      else await db.batch([setting, db.prepare(`UPDATE waterfront_npc_brain_jobs
        SET messages='[]',reply=NULL,expires_at=MIN(expires_at,?) WHERE memory_thread IN (
          SELECT id FROM waterfront_npc_memory_threads WHERE owner=?)`).bind(now, owner)]);
    }
    const prefs = await settingsFor(db, owner);
    return { ok: true, enabled: prefs?.enabled === 1, moonpet: Boolean(await selectedPet(db, owner)),
      retention_days: WATERFRONT_RETENTION_DAYS };
  }
  if (!Object.hasOwn(LEADERS, body.npc) || !SPEAKERS.includes(body.speaker)) {
    return { error: 'invalid_memory_thread', status: 400 };
  }
  const speaker = await resolveSpeaker(db, owner, body.speaker);
  if (speaker === null) return { error: 'moonpet_required', status: 404 };
  if (body.memory_op === 'clear') {
    await db.batch([db.prepare('UPDATE waterfront_npc_memory_settings SET generation=? WHERE owner=?')
      .bind(crypto.randomUUID(), owner), db.prepare(`UPDATE waterfront_npc_brain_jobs
      SET messages='[]',reply=NULL,expires_at=MIN(expires_at,?) WHERE memory_thread IN (
        SELECT id FROM waterfront_npc_memory_threads WHERE owner=? AND npc=? AND speaker=?)`)
      .bind(now, owner, body.npc, speaker),
    db.prepare('DELETE FROM waterfront_npc_memory_threads WHERE owner=? AND npc=? AND speaker=?')
      .bind(owner, body.npc, speaker)]);
    return { ok: true };
  }
  if (body.memory_op !== 'history' || (body.before != null && (!Number.isSafeInteger(body.before) || body.before < 1))) {
    return { error: 'invalid_memory_request', status: 400 };
  }
  const { results } = await db.prepare(`SELECT u.id,u.question,u.reply,u.at FROM waterfront_npc_memory_turns u
    JOIN waterfront_npc_memory_threads t ON t.id=u.thread
    WHERE t.owner=? AND t.npc=? AND t.speaker=? AND u.at>=? AND u.id<?
    ORDER BY u.id DESC LIMIT ?`).bind(owner, body.npc, speaker, now - WATERFRONT_RETENTION_DAYS * DAY_MS,
    body.before ?? Number.MAX_SAFE_INTEGER, PAGE + 1).all();
  return { ok: true, turns: results.slice(0, PAGE).reverse(), next: results.length > PAGE ? results[PAGE - 1].id : null };
}

export async function startWaterfrontMemory(db, owner, npc, request, now) {
  if (!request || typeof request.turn !== 'string' || !UUID.test(request.turn) ||
      !SPEAKERS.includes(request.speaker)) return null;
  const prefs = await settingsFor(db, owner);
  if (prefs?.enabled !== 1) return null;
  const speaker = await resolveSpeaker(db, owner, request.speaker);
  if (speaker === null) return null;
  await db.prepare(`INSERT OR IGNORE INTO waterfront_npc_memory_threads (id,owner,npc,speaker)
    SELECT ?,?,?,? FROM waterfront_npc_memory_settings WHERE owner=? AND enabled=1 AND generation=?`)
    .bind(crypto.randomUUID(), owner, npc, speaker, owner, prefs.generation).run();
  const row = await db.prepare(`SELECT t.id FROM waterfront_npc_memory_threads t
    JOIN waterfront_npc_memory_settings s ON s.owner=t.owner
    WHERE t.owner=? AND t.npc=? AND t.speaker=? AND s.enabled=1 AND s.generation=?`)
    .bind(owner, npc, speaker, prefs.generation).first();
  return row ? { id: row.id, generation: prefs.generation, turn: request.turn,
    after: now - WATERFRONT_RETENTION_DAYS * DAY_MS } : null;
}

export async function replayWaterfrontTurn(db, memory) {
  if (!memory) return null;
  const row = await db.prepare(`SELECT u.answer FROM waterfront_npc_memory_turns u
    JOIN waterfront_npc_memory_threads t ON t.id=u.thread
    JOIN waterfront_npc_memory_settings s ON s.owner=t.owner
    WHERE u.thread=? AND u.request_id=? AND u.at>=? AND s.enabled=1 AND s.generation=?`)
    .bind(memory.id, memory.turn, memory.after, memory.generation).first();
  return row ? JSON.parse(row.answer) : null;
}

export async function readWaterfrontRecall(db, memory, question) {
  if (!memory) return [];
  const terms = [...new Set(question.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])]
    .filter(word => !ignored.has(word)).slice(0, 6);
  const relevance = terms.length ? terms.map(() => '(instr(lower(question),?)>0)').join('+') : '0';
  const { results } = await db.prepare(`SELECT u.id,u.question,u.reply,u.at,(${relevance}) AS relevance
    FROM waterfront_npc_memory_turns u
    JOIN waterfront_npc_memory_threads t ON t.id=u.thread
    JOIN waterfront_npc_memory_settings s ON s.owner=t.owner
    WHERE u.thread=? AND u.at>=? AND s.enabled=1 AND s.generation=?
      AND json_extract(u.answer,'$.memory_turn') IS NULL
    ORDER BY relevance DESC,u.id DESC LIMIT 4`)
    .bind(...terms, memory.id, memory.after, memory.generation).all();
  return results.map(({ id, question, reply, at, relevance }) => ({ id, at, relevance,
    player_claim: question.slice(0, 300), npc_reply: reply.slice(0, 300) }));
}

export async function readWaterfrontRecentTurns(db, memory) {
  const { results } = await db.prepare(`SELECT u.id,u.at,u.question,u.reply FROM waterfront_npc_memory_turns u
    JOIN waterfront_npc_memory_threads t ON t.id=u.thread
    JOIN waterfront_npc_memory_settings s ON s.owner=t.owner
    WHERE u.thread=? AND u.at>=? AND s.enabled=1 AND s.generation=?
      AND json_extract(u.answer,'$.memory_turn') IS NULL
    ORDER BY u.id DESC LIMIT 2`).bind(memory.id, memory.after, memory.generation).all();
  return results.reverse();
}

export function isWaterfrontRecallQuestion(question) {
  return /\b(?:remember (?:me|our|what)|what (?:did|have) (?:we|i) (?:say|promise|discuss|talk|ask|tell)|what (?:did|have) you (?:tell|promise|say)|where (?:were|did) we (?:at|leave)|pick up where we left off|last conversation)\b/iu.test(question);
}

export function recordedWaterfrontReply(recall) {
  const prior = recall[0];
  if (!prior) return null;
  return { ok: true, local: true, sources: [], memory_turn: prior.id,
    reply: `In your saved conversation on ${new Date(prior.at).toISOString().slice(0, 10)}, you said: “${prior.player_claim}”\n\nI replied: “${prior.npc_reply}”` };
}

export async function memoryStillCurrent(db, memory) {
  if (!memory) return false;
  return Boolean(await db.prepare(`SELECT 1 FROM waterfront_npc_memory_threads t
    JOIN waterfront_npc_memory_settings s ON s.owner=t.owner
    WHERE t.id=? AND s.enabled=1 AND s.generation=?`).bind(memory.id, memory.generation).first());
}

export async function saveWaterfrontTurn(db, memory, question, answer, now) {
  if (!memory || !answer?.ok || !answer.reply) return;
  const { ok, reply, sources, local, waterfront_life, paused_until, memory_turn } = answer;
  const saved = JSON.stringify({ ok, reply, sources, local, waterfront_life, paused_until, memory_turn });
  await db.prepare(`INSERT OR IGNORE INTO waterfront_npc_memory_turns (thread,request_id,question,reply,answer,at)
    SELECT t.id,?,?,?,?,? FROM waterfront_npc_memory_threads t
    JOIN waterfront_npc_memory_settings s ON s.owner=t.owner
    WHERE t.id=? AND s.enabled=1 AND s.generation=?`)
    .bind(memory.turn, question, reply, saved, now, memory.id, memory.generation).run();
}

export async function purgeWaterfrontMemory(db, now) {
  await db.prepare(`DELETE FROM waterfront_npc_memory_turns WHERE id IN (
    SELECT id FROM waterfront_npc_memory_turns WHERE at<? ORDER BY at LIMIT 1000)`)
    .bind(now - WATERFRONT_RETENTION_DAYS * DAY_MS).run();
}
