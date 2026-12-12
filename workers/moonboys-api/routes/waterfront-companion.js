import { companionProfileOperation } from './waterfront-companion-profile.js';
import { MOONPET_IDENTITY_REVEAL_STAGE, MOONPET_SPECIES } from '../pets/species-lifecycle.js';
import { readBoundedJson } from '../shared/read-bounded-json.mjs';

const PATH = '/blocktopia/waterfront/companion';
const LEASE_ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const PET_SQL = `
  SELECT l.phase, l.species_id,
    COALESCE((SELECT MAX(e.stage) FROM telegram_pet_evolutions_by_pet e
      WHERE e.pet_id = s.pet_id AND e.telegram_id = s.telegram_id), 0) AS evolution
  FROM telegram_pet_active_slots a
  JOIN telegram_pet_season_slots s ON s.pet_id = a.pet_id
    AND s.telegram_id = a.telegram_id AND s.season_key = a.season_key
  JOIN telegram_pet_instances i ON i.pet_id = s.pet_id AND i.telegram_id = s.telegram_id
    AND i.season_key = s.season_key AND i.slot_number = s.slot_number
  JOIN telegram_pet_lifecycle_by_pet l ON l.pet_id = s.pet_id AND l.telegram_id = s.telegram_id
  WHERE a.telegram_id = ? AND s.status = 'active' AND i.status = 'active'
  LIMIT 1
`;

function projectPet(row) {
  if (!row) return null;
  if (row.phase === 'egg') {
    return { name: 'Moonpet Egg', species_id: null, art_identity_id: null, evolution: 0, phase: 'egg' };
  }
  const evolution = row.evolution;
  // Match the Moonpet renderer's stage-two art handoff and stage-three reveal.
  const artId = evolution >= 2 && Object.hasOwn(MOONPET_SPECIES, row.species_id) ? row.species_id : null;
  const speciesId = evolution >= MOONPET_IDENTITY_REVEAL_STAGE ? artId : null;
  return {
    name: speciesId ? MOONPET_SPECIES[speciesId].name : 'Moonpet',
    species_id: speciesId, art_identity_id: artId, evolution, phase: row.phase,
  };
}

export async function handleWaterfrontCompanion(request, env, {
  cors, authenticate, requireMembership, limitIp, limitOwner, now = Date.now,
}) {
  const headers = { ...cors, 'Cache-Control': 'private, no-store' };
  const respond = (payload, status = 200, extra = {}) => Response.json(payload, { status, headers: { ...headers, ...extra } });
  if (request.headers.has('Origin') && !cors['Access-Control-Allow-Origin']) return respond({ error: 'origin_not_allowed' }, 403);
  if (request.method !== 'POST') return respond({ error: 'method_not_allowed' }, 405, { Allow: 'POST, OPTIONS' });
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return respond({ error: 'invalid_content_type' }, 415);
  }
  const ipLimited = await limitIp(request, headers, PATH, 60);
  if (ipLimited) return ipLimited;
  // The largest shared look is a 64 x 64 RGBA sheet encoded as base64.
  const body = await readBoundedJson(request, 40_960);
  if (!body || typeof body.lease_id !== 'string' || !LEASE_ID.test(body.lease_id) || Object.hasOwn(body, 'telegram_id')) {
    return respond({ error: 'invalid_companion_request' }, 400);
  }

  try {
    const identity = await authenticate(body, env);
    if (!identity?.ok || !identity.telegramId) {
      return respond({ error: identity?.error || 'connect_telegram' }, identity?.status || 401);
    }
    const owner = String(identity.telegramId);
    const ownerLimited = await limitOwner(request, headers, PATH, owner, 16);
    if (ownerLimited) return ownerLimited;

    const currentTime = Math.floor(now() / 1000);
    const seat = await env.DB.prepare(`
      SELECT EXISTS (
        SELECT 1 FROM moonpet_devices d WHERE d.telegram_id = s.telegram_id AND d.paired_at IS NOT NULL
      ) AS paired_device
      FROM waterfront_seats s WHERE s.telegram_id = ? AND s.lease_id = ? AND s.expires_at > ?
    `).bind(owner, body.lease_id, currentTime).first();
    if (!seat) return respond({ error: 'seat_lost' }, 403);
    if (body.op === 'share' && body.art && body.appearance === 'esp32' && seat.paired_device !== 1) {
      return respond({ error: 'device_not_paired' }, 403);
    }
    if (body.op !== undefined) return await companionProfileOperation(env, { owner, lease: body.lease_id, body, now: currentTime, respond });

    const membership = env.MOONPET_PAUSED === 'true'
      ? { ok: false, status: 503 }
      : await requireMembership(request, env, owner);
    const petEligible = membership?.ok === true;
    const pet = petEligible ? projectPet(await env.DB.prepare(PET_SQL).bind(owner).first()) : null;
    const petStatus = pet ? 'available' : petEligible ? 'none' : membership?.status === 403 ? 'membership_required' : 'unavailable';
    return respond({
      ok: true, pet_eligible: petEligible, pet_status: petStatus, pet,
      shared_art: true,
      shared_explorer: true,
      device: seat.paired_device === 1 ? { appearance: 'esp32', pet_art: Boolean(pet) } : null,
    });
  } catch {
    return respond({ error: 'companion_unavailable' }, 503);
  }
}
