import { handleSwarmsyWikiSearch } from './routes/swarmsy-wiki-search.js';
import { handleSwarmsyWebChat } from './routes/swarmsy-web-chat.js';
import { runCareShadowTick } from './pets/care-shadow.js';
import baseWorker from './worker.js';
import { verifyTelegramWebhookSecret } from './telegram-webhook-auth.js';
import { applyPetRuntimeCommandAward } from './worker.js';
import { recoverPetRuntimeAwards } from './pets/runtime-recovery.js';
import { handleDeadRunRequest, cleanupExpiredSessions } from './routes/dead-run.js';
import { syncCloutPilotForVerifiedOwner } from './championship/clout-pilot.js';
import { verifyTelegramMiniAppInitData } from './pets/mini-app-auth.js';
import { DEAD_RUN_MAX_SESSION_SECONDS } from './routes/dead-run-core.js';
import { checkTelegramGroupMember, handleTelegramGroupMembership, verifyTelegramAuth } from './telegram-group-membership.js';
import { handleTelegramConnectivity } from './telegram-connectivity.js';
import { handleSamWikiRequest, handleSamWikiUpdate } from './telegram/sam-wiki-drafts.js';
import { verifyTelegramIdentityFromBody } from './blocktopia/auth.js';
import { handleSupportRequest, handleSupportUpdate, handleWebsiteBugReport } from './telegram/support-cases.js';
import { handleDoctorApprovalRequest, handleDoctorApprovalUpdate } from './telegram/doctor-approvals.js';
import { isTagRunCommand, isSharedLegacyProfile, handleTagRunCommand, recordTagRunMessage, deliverTagRunRankAnnouncements, draftTagRunWeeklyRewards, postTagRunGroupBulletin } from './tag-run/handler.js';
import { saveYesterdayParticipation } from './tag-run/v2-service.js';
import { MOONBOYS_CRON, phase5CronTasks } from './scheduled/phase5-cron-plan.js';
import { runAutomaticCommunityPot } from './tag-run/v2-automation.js';
import { claimTagRunCommand, runClaimedTagRunCommand } from './tag-run/command-delivery.js';
import { advanceWaterfrontOnSchedule, handleWaterfrontBrain } from './routes/waterfront-npc-brain.js';
import { purgeWaterfrontMemory } from './routes/waterfront-npc-memory.js';
import { handleWaterfrontStories, runWaterfrontStories } from './routes/waterfront-stories.js';
import { hasWaterfrontTraining } from './blocktopia/waterfront-occupancy.mjs';

const PROGRESSION_API_ACTIONS = Object.freeze({
  feed: 'feed',
  play: 'play',
  clean: 'clean',
  sleep: 'sleep',
  train: 'train',
  energy_drink: 'energy_drink',
  dance: 'dance',
  cuddles: 'cuddles',
  work: 'job',
  daily_chest: 'daily_chest',
  adventure: 'explore',
  run_step: 'run_step',
  run_extract: 'run_extract',
});

async function advanceWaterfrontSchedule(env, time, training) {
  let stories = false;
  if (env.WATERFRONT_STORIES_ENABLED !== 'false') {
    try {
      await runWaterfrontStories(env.DB, time, { training });
      stories = true;
    } catch (error) {
      console.warn('[Waterfront] Story tick unavailable', String(error?.message || error));
    }
  }
  await advanceWaterfrontOnSchedule(env, time, { stories })
    .catch(() => console.warn('[Waterfront] World schedule unavailable'));
}

const CORS_ALLOWED_ORIGINS = new Set([
  'https://cryptomoonboys.com',
  'https://www.cryptomoonboys.com',
  'https://crypto-moonboys.github.io',
]);

function corsHeadersFor(request, env) {
  const origin = String(request?.headers?.get('Origin') || '').trim();
  const allowedOrigins = env?.CORS_ALLOWED_ORIGINS
    ? new Set(String(env.CORS_ALLOWED_ORIGINS).split(',').map(value => value.trim()).filter(Boolean))
    : CORS_ALLOWED_ORIGINS;
  return origin && allowedOrigins.has(origin)
    ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' }
    : { Vary: 'Origin' };
}

function jsonError(request, message, status = 400, env) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...corsHeadersFor(request, env),
    },
  });
}

function stableEventKey(parts = []) {
  return parts.map((part) => String(part || '').trim()).filter(Boolean).join(':').slice(0, 120);
}

function telegramIdFromPetBody(body) {
  return String(body?.telegram_id || body?.user?.id || '').trim();
}

async function readJsonSafe(request) {
  try {
    return await request.clone().json();
  } catch {
    return null;
  }
}

async function runtimeSource(db, telegramId, eventKey, action) {
  if (action === 'run_step') {
    return db.prepare(`SELECT s.pet_id, r.season_key, date(s.created_at) AS day_key
      FROM telegram_pet_run_steps s JOIN telegram_pet_runs r
        ON r.run_id=s.run_id AND r.telegram_id=s.telegram_id AND r.pet_id=s.pet_id
      JOIN telegram_pet_instances p ON p.pet_id=s.pet_id AND p.telegram_id=s.telegram_id AND p.season_key=r.season_key
      WHERE s.telegram_id=? AND s.event_key=? LIMIT 1`).bind(telegramId, eventKey).first();
  }
  const eventType = action === 'job' ? 'work' : action;
  return db.prepare(`SELECT e.pet_id, e.season_key, e.day_key, e.id AS source_event_id,
      json_extract(CASE WHEN json_valid(e.metadata) THEN e.metadata ELSE '{}' END, '$.context.runtime_event_key') AS runtime_event_key,
      json_extract(CASE WHEN json_valid(e.metadata) THEN e.metadata ELSE '{}' END, '$.context.source') AS source_surface,
      json_extract(CASE WHEN json_valid(e.metadata) THEN e.metadata ELSE '{}' END, '$.context.equipment_snapshot') AS equipment_snapshot
    FROM telegram_pet_events e
    JOIN telegram_pet_instances p ON p.pet_id=e.pet_id AND p.telegram_id=e.telegram_id AND p.season_key=e.season_key
    WHERE e.telegram_id=? AND e.event_key=? AND e.event_type=? AND e.status='accepted' LIMIT 1`)
    .bind(telegramId, eventKey, eventType).first();
}

async function applyRuntimeAward(env, telegramId, eventKey, runtimeAction, primaryEventKey, requireStoredKey = false) {
  if (!env?.DB || !telegramId || !eventKey || !runtimeAction) return null;
  try {
    const source = await runtimeSource(env.DB, telegramId, primaryEventKey, runtimeAction);
    // Legacy unscoped events and settlement-only responses cannot name a new pet.
    if (!source?.pet_id || !source?.season_key || !source?.day_key) return null;
    const apiExtractionReceipt = runtimeAction === 'run_extract' && source.source_surface === 'telegram_pets_api';
    if ((requireStoredKey || apiExtractionReceipt) && source.runtime_event_key !== eventKey) {
      if (source.runtime_event_key || source.source_surface !== 'telegram_pets_api') return null;
      // Old API receipts did not retain their client key. Recover only when no
      // unlinked API extraction award could already belong to this receipt.
      const legacyAward = await env.DB.prepare(`SELECT 1 FROM telegram_pet_specialist_events
        WHERE pet_id=? AND telegram_id=? AND season_key=? AND action='run_extract'
          AND event_key LIKE 'runtime:api:%' LIMIT 1`)
        .bind(source.pet_id, telegramId, source.season_key).first();
      if (legacyAward) return null;
    }
    return await applyPetRuntimeCommandAward(env.DB, telegramId, eventKey, runtimeAction, source);
  } catch (error) {
    console.log('[moonboys-api]', JSON.stringify({
      event: 'runtime_api_award_failed', telegramId, action: runtimeAction, eventKey,
      message: error?.message || String(error), timestamp: new Date().toISOString(),
    }));
    return null;
  }
}

async function repairEquippedProgressionRows(db, telegramId) {
  const pet = await db.prepare(`
    SELECT equipped_food, equipped_toy, equipped_outfit,
           equipped_armor, equipped_weapon, equipped_charm
    FROM telegram_pet_profiles
    WHERE telegram_id = ?
  `).bind(telegramId).first().catch(() => null);
  if (!pet) return;

  for (const slot of ['food', 'toy', 'outfit', 'armor', 'weapon', 'charm']) {
    const itemKey = String(pet[`equipped_${slot}`] || '').trim();
    if (!itemKey) continue;
    await db.prepare(`
      INSERT OR IGNORE INTO telegram_pet_equipment_progression
        (telegram_id, item_key, slot)
      VALUES (?, ?, ?)
    `).bind(telegramId, itemKey, slot).run();
  }
}

async function upsertPurchasedEquipment(db, telegramId, itemKey) {
  const key = String(itemKey || '').trim();
  if (!key) return;
  const pet = await db.prepare(`
    SELECT equipped_food, equipped_toy, equipped_outfit,
           equipped_armor, equipped_weapon, equipped_charm
    FROM telegram_pet_profiles
    WHERE telegram_id = ?
  `).bind(telegramId).first().catch(() => null);
  if (!pet) return;

  const slot = ['food', 'toy', 'outfit', 'armor', 'weapon', 'charm']
    .find((candidate) => String(pet[`equipped_${candidate}`] || '') === key);
  if (!slot) return;

  await db.prepare(`
    INSERT INTO telegram_pet_equipment_progression (telegram_id, item_key, slot)
    VALUES (?, ?, ?)
    ON CONFLICT (telegram_id, item_key) DO UPDATE SET
      slot = excluded.slot,
      updated_at = CURRENT_TIMESTAMP
  `).bind(telegramId, key, slot).run();
}

function telegramMessageFromUpdate(update) {
  return update?.message || update?.edited_message || null;
}

function telegramCommandFromUpdate(update) {
  const text = String(telegramMessageFromUpdate(update)?.text || '').trim();
  if (!text.startsWith('/')) return '';
  return text.slice(1).split(/[@\s]/, 1)[0].toLowerCase();
}

async function preparePetGearRead(env, body) {
  if (telegramCommandFromUpdate(body) !== 'petgear') return;
  const message = telegramMessageFromUpdate(body);
  const telegramId = String(message?.from?.id || '').trim();
  if (!telegramId || !env?.DB) return;
  await repairEquippedProgressionRows(env.DB, telegramId).catch(() => {});
}

async function handlePetApiPostProcessing(env, body, response) {
  if (!env?.DB || !body) return;
  let payload;
  try {
    payload = await response.clone().json();
  } catch {
    return;
  }
  if (!payload?.accepted) return;
  if (body.action === 'run_extract' && payload.reason === 'daily_run_completed') return;

  const telegramId = telegramIdFromPetBody(body);
  if (!telegramId) return;

  if (body.action === 'buy') {
    await upsertPurchasedEquipment(env.DB, telegramId, body.item_key).catch(() => {});
  }

  const runtimeAction = PROGRESSION_API_ACTIONS[String(body.action || '').trim().toLowerCase()];
  if (!runtimeAction) return;

  if (runtimeAction === 'run_extract' && payload.run) {
    if (payload.daily_run || payload.run.status !== 'extracted') return;
    const sourceKey = stableEventKey(['pet_run_extract', telegramId, payload.run.run_id]);
    // Every new Standard extraction stores one runtime identity with its primary
    // receipt. Different request keys and surfaces must share that same claim.
    await applyRuntimeAward(env, telegramId, `runtime:run-extract:${sourceKey}`, runtimeAction, sourceKey, true);
    return;
  }

  if (runtimeAction === 'explore') {
    await recoverPetRuntimeAwards(env.DB, telegramId, applyPetRuntimeCommandAward, { action: 'explore' });
    return;
  }
  if (runtimeAction === 'run_step') {
    if (payload.run?.run_id) await recoverPetRuntimeAwards(env.DB, telegramId, applyPetRuntimeCommandAward,
      { run_id: payload.run.run_id, action: 'run_step', event_key: String(body.event_key || '') });
    return;
  }
  if (payload.settlement_recovered || payload.daily_run) return;
  await recoverPetRuntimeAwards(env.DB, telegramId, applyPetRuntimeCommandAward, { action: runtimeAction });
}

function telegramRunCallbackContext(update) {
  const query = update?.callback_query;
  const data = String(query?.data || '').trim();
  const telegramId = String(query?.from?.id || '').trim();
  if (!telegramId || !data.startsWith('pet:run:')) return null;

  const parts = data.slice('pet:run:'.length).split(':');
  const runId = String(parts.shift() || '').trim();
  const action = String(parts.shift() || '').trim();
  if (!runId) return null;

  if (action === 'step') {
    const stepIndex = String(parts.shift() || '').trim();
    const choiceKey = String(parts.shift() || '').trim();
    if (!stepIndex || !choiceKey) return null;
    const primaryEventKey = stableEventKey(['pet_run_step', telegramId, runId, stepIndex, choiceKey]);
    return {
      telegramId,
      runId,
      primaryEventKey,
      runtimeEventKey: `runtime:run-step:${primaryEventKey}`,
      runtimeAction: 'run_step',
    };
  }

  if (action === 'extract') {
    const primaryEventKey = stableEventKey(['pet_run_extract', telegramId, runId]);
    return {
      telegramId,
      runId,
      primaryEventKey,
      runtimeEventKey: `runtime:run-extract:${primaryEventKey}`,
      runtimeAction: 'run_extract',
    };
  }

  return null;
}

async function repairTelegramRunRuntimeAward(env, update) {
  if (!env?.DB) return;
  const context = telegramRunCallbackContext(update);
  if (!context) return;

  if (context.runtimeAction === 'run_step') {
    await recoverPetRuntimeAwards(env.DB, context.telegramId, applyPetRuntimeCommandAward,
      { run_id: context.runId, action: 'run_step', event_key: context.primaryEventKey });
    return;
  }
  await applyRuntimeAward(env, context.telegramId, context.runtimeEventKey, context.runtimeAction, context.primaryEventKey);
}

// PR2: only an authenticated Telegram webhook may trigger this receipt-only
// projection. The authenticated identity comes from the Telegram update after
// verifyTelegramWebhookSecret, never from an arbitrary browser/HTTP owner field.
// Off until a later separately approved release toggles both pilot settings.
async function projectCloutForAuthenticatedWebhook(env, update, response) {
  if (!response?.ok || env?.CHAMPIONSHIP_CLOUT_PILOT_ENABLED !== 'true' || !env?.DB) return;
  const command = telegramCommandFromUpdate(update);
  const callback = String(update?.callback_query?.data || '');
  if (command !== 'daily' && !command.startsWith('pet') && !callback.startsWith('pet:')) return;
  const owner = String(telegramMessageFromUpdate(update)?.from?.id ||
    update?.callback_query?.from?.id || '').trim();
  if (!/^\d{1,20}$/.test(owner)) return;
  try {
    await syncCloutPilotForVerifiedOwner(env.DB, owner, {
      enabled: true, startAt: env.CHAMPIONSHIP_CLOUT_PILOT_START_AT,
      deadRunEnabled: env.CHAMPIONSHIP_CLOUT_DEAD_RUN_ENABLED === 'true',
    });
  } catch (error) {
    // Never turn a successful source award into a second XP/pet award or
    // reject an already accepted command due to a Clout-only outage.
    console.log('[moonboys-api]', JSON.stringify({
      event: 'clout_pilot_source_sync_failed', reason: String(error?.message || error),
    }));
  }
}

// Signed Moonpet Mini App actions are another receipt-owning entry point.
// Recheck Telegram's signed init_data independently; do NOT read telegram_id
// from the action body. The existing base handler still owns game acceptance.
async function projectCloutForAuthenticatedMiniApp(env, body, response) {
  if (!response?.ok || env?.CHAMPIONSHIP_CLOUT_PILOT_ENABLED !== 'true' ||
      !env?.DB || !env?.TELEGRAM_BOT_TOKEN || !body) return;
  const verified = await verifyTelegramMiniAppInitData(
    body.init_data, env.TELEGRAM_BOT_TOKEN, { max_age_seconds: 3600 }
  );
  if (!verified.ok) return;
  try {
    await syncCloutPilotForVerifiedOwner(env.DB, verified.telegramId, {
      enabled: true, startAt: env.CHAMPIONSHIP_CLOUT_PILOT_START_AT,
      deadRunEnabled: env.CHAMPIONSHIP_CLOUT_DEAD_RUN_ENABLED === 'true',
    });
  } catch (error) {
    console.log('[moonboys-api]', JSON.stringify({
      event: 'clout_pilot_mini_app_sync_failed', reason: String(error?.message || error),
    }));
  }
}

// PR3A: /api/dead-run/session/finish is already HMAC-verified by Dead Run's
// source handler. Check its accepted ranked result and reverify that signed
// actor here. A body session_id alone, claimed score or GPS payload never
// confers ownership; a separate D1 finished-session read binds actor and run.
async function projectCloutForAcceptedDeadRunFinish(env, clonedRequest, response) {
  const saved = await response.clone().json().catch(() => null);
  if (!saved?.ok || saved?.result?.ranked !== true) return;
  const body = await clonedRequest.json().catch(() => null);
  // Match handleFinish's canonical session-id normalization exactly.
  const sessionId = String(body?.session_id || '').trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sessionId))
    return;
  if (!env?.TELEGRAM_BOT_TOKEN || !env?.DB) return;
  const signed = String(body?.init_data || body?.telegram_init_data || '').trim();
  const verified = await verifyTelegramMiniAppInitData(signed, env.TELEGRAM_BOT_TOKEN, {
    max_age_seconds: DEAD_RUN_MAX_SESSION_SECONDS + 900,
  });
  if (!verified.ok) return;
  const settled = await env.DB.prepare([
    'SELECT telegram_id, ended_at FROM dead_run_sessions',
    "WHERE session_id=? AND telegram_id=? AND status='finished' AND ranked=1 LIMIT 1",
  ].join(' ')).bind(sessionId, verified.telegramId).first();
  if (!settled || String(settled.telegram_id) !== verified.telegramId) return;
  // The persisted server finish timestamp owns UTC attribution. A waitUntil
  // invocation crossing midnight must not silently credit tomorrow.
  // The Clout projector separately bounds any after-midnight grace and keeps
  // verified_at_ms at its real execution time.
  if (typeof settled.ended_at !== 'string') return;
  await syncCloutPilotForVerifiedOwner(env.DB, verified.telegramId, {
    enabled: true, deadRunEnabled: true,
    startAt: env.CHAMPIONSHIP_CLOUT_PILOT_START_AT,
    deadRunFinishAt: settled.ended_at,
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/$/, '');
    if (path === '/blocktopia/waterfront/stories') {
      const cors = corsHeadersFor(request, env);
      const respond = (value, status = 200) => Response.json(value, { status, headers: {
        ...cors,
        'Cache-Control': request.method === 'GET' && status === 200 ? 'public, max-age=15' : 'no-store',
      } });
      try {
        return await handleWaterfrontStories(request, env, {
          respond, cors, authenticate: body => verifyTelegramIdentityFromBody(body, env, verifyTelegramAuth),
        });
      } catch {
        return respond({ error: 'unavailable' }, 503);
      }
    }
    if (path === '/blocktopia/waterfront/brain') return handleWaterfrontBrain(request, env);
    if (url.pathname === '/internal/sam-wiki-drafts') {
      try {
        return await handleSamWikiRequest(request, env);
      } catch {
        return jsonError(request, 'sam_wiki_unavailable', 503);
      }
    }
    if (url.pathname === '/internal/doctor-approvals') {
      try { return await handleDoctorApprovalRequest(request, env); }
      catch { return jsonError(request, 'doctor_approvals_unavailable', 503); }
    }
    if (url.pathname === '/internal/doctor-support') {
      try {
        return await handleSupportRequest(request, env);
      } catch {
        return jsonError(request, 'support_unavailable', 503);
      }
    }
    if (path === '/support/bug-report') {
      try {
        return await handleWebsiteBugReport(request, env, corsHeadersFor(request, env),
          auth => verifyTelegramIdentityFromBody({ telegram_auth: auth }, env, verifyTelegramAuth));
      } catch {
        return jsonError(request, 'support_unavailable', 503, env);
      }
    }
    if (path === '/swarmsy/wiki-search') return handleSwarmsyWikiSearch(request, env, corsHeadersFor(request, env));
    if (path === '/swarmsy/chat') return handleSwarmsyWebChat(request, env, corsHeadersFor(request, env));
    // MoonPet uses JSON POSTs across the website/API origins. A rejected
    // preflight or a response lacking CORS makes Telegram WebView report only
    // "Failed to fetch", hiding the real HTTP error from the player.
    const isMoonpetMiniAppRoute = path === '/telegram-pets/app/state' ||
      path === '/telegram-pets/app/action';
    const petCors = corsHeadersFor(request, env);
    if (isMoonpetMiniAppRoute && request.method === 'OPTIONS') {
      if (!petCors['Access-Control-Allow-Origin']) {
        return jsonError(request, 'origin_not_allowed', 403, env);
      }
      return new Response(null, { status: 204, headers: {
        ...petCors,
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '300',
      } });
    }
    const isTelegramWebhook = path === '/telegram/webhook' && request.method === 'POST';
    // Fixed public connectivity check; no secrets, D1 or Telegram auth used.
    const connectivityResponse = await handleTelegramConnectivity(request);
    if (connectivityResponse) return connectivityResponse;
    const groupMembershipResponse = await handleTelegramGroupMembership(request, env);
    if (groupMembershipResponse) return groupMembershipResponse;
    // This wrapper reads gear and repairs rewards around the base handler.
    // Its own gate must precede even cloning/parsing the request body.
    if (isTelegramWebhook) {
      const verification = await verifyTelegramWebhookSecret(request, env);
      if (!verification.ok) return jsonError(request, verification.error, verification.status);
    }
    // Clone before Dead Run's trusted handler consumes the stream. The clone
    // is used only when both Clout and its independently gated game source
    // are enabled. Never hold the existing gameplay response for Clout work.
    const cloutDeadRunFinish = path === '/api/dead-run/session/finish' &&
      request.method === 'POST' && env?.CHAMPIONSHIP_CLOUT_PILOT_ENABLED === 'true' &&
      env?.CHAMPIONSHIP_CLOUT_DEAD_RUN_ENABLED === 'true' &&
      typeof ctx?.waitUntil === 'function' ? request.clone() : null;
    const deadRunResponse = await handleDeadRunRequest(request, env, ctx);
    if (deadRunResponse) {
      if (cloutDeadRunFinish && deadRunResponse.ok) {
        ctx.waitUntil(projectCloutForAcceptedDeadRunFinish(env, cloutDeadRunFinish, deadRunResponse)
          .catch((error) => console.log('[moonboys-api]', JSON.stringify({
            event: 'clout_dead_run_projection_failed',
            reason: String(error?.message || error),
          }))));
      }
      return deadRunResponse;
    }

    const moonpetPaused = env.MOONPET_PAUSED === 'true';
    const isPetAction = !moonpetPaused && url.pathname === '/telegram-pets/action' && request.method === 'POST';
    const isMiniAppPetAction = !moonpetPaused && path === '/telegram-pets/app/action' && request.method === 'POST';
    const body = (isPetAction || isMiniAppPetAction || isTelegramWebhook) ? await readJsonSafe(request) : null;

    if (isTelegramWebhook && body) {
      try {
        if (await handleDoctorApprovalUpdate(body, env)) return Response.json({ ok: true });
        if (await handleSamWikiUpdate(body, env)) return Response.json({ ok: true });
      } catch {
        return jsonError(request, 'sam_wiki_unavailable', 503);
      }
    }

    if (isTelegramWebhook && body && env.SUPPORT_CASES_ENABLED === 'true') {
      try {
        const handled = await handleSupportUpdate(body, env, async id => {
          const membership = await checkTelegramGroupMember(env, id);
          return { ok: membership.ok && membership.member === true, status: membership.ok ? 403 : 503 };
        });
        if (handled) return Response.json({ ok: true });
      } catch {
        return jsonError(request, 'support_unavailable', 503);
      }
    }

    if (isPetAction && body) {
      const runtimeAction = PROGRESSION_API_ACTIONS[String(body.action || '').trim().toLowerCase()];
      if (runtimeAction && !String(body.event_key || '').trim()) {
        return jsonError(request, 'event_key required for progression-bearing pet actions', 400);
      }
      if (runtimeAction && String(body.event_key).length > 120) {
        return jsonError(request, 'event_key must be at most 120 characters', 400);
      }
    }

    // TAG RUN operates only after the existing Telegram secret verification.
    // Its own commands are intentionally isolated from MoonPet /daily and the
    // existing website login. All unrelated updates retain the base handler.
    if (isTelegramWebhook && body && isTagRunCommand(body, env)) {
      let claimed;
      try {
        claimed = await claimTagRunCommand(body, env);
      } catch {
        // No command or send starts without a confirmed durable claim.
        const retry = jsonError(request, 'tag_run_command_claim_unavailable', 503, env);
        retry.headers.set('Retry-After', '5');
        return retry;
      }
      if (claimed) {
        const work = runClaimedTagRunCommand(body, env, async () => {
          await handleTagRunCommand(body, env);
          // /profile intentionally has two established profile responses.
          // Both are covered by the same claim; unrelated commands never
          // fall through to the base handler.
          if (isSharedLegacyProfile(body, env)) {
            await baseWorker.fetch(request, env, ctx);
          }
        });
        if (typeof ctx?.waitUntil === 'function') ctx.waitUntil(work);
        else await work;
      }
      return new Response(JSON.stringify({ ok: true }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }
    // Persist authenticated group scoring BEFORE acknowledging Telegram.
    // A transient DB failure returns non-2xx so Telegram retries this update;
    // the (chat_id,message_id) receipt makes replays idempotent.
    if (isTelegramWebhook && body && env?.TAG_RUN_ENABLED === 'true') {
      let accepted;
      try {
        accepted = await recordTagRunMessage(body, env);
      } catch (error) {
        console.warn('[TAG RUN] scoring unavailable; Telegram should retry',
          String(error?.message || error));
        const retry = jsonError(request, 'tag_run_scoring_unavailable', 503, env);
        retry.headers.set('Retry-After', '5');
        return retry;
      }
      // Only Telegram announcement delivery is best-effort background work.
      // If waitUntil is unavailable, cron drains still-pending notices.
      if (accepted && typeof ctx?.waitUntil === 'function') {
        ctx.waitUntil(deliverTagRunRankAnnouncements(env, { limit: 3 })
          .catch((error) => console.warn('[TAG RUN] announcement queued for cron',
            String(error?.message || error))));
      }
    }
    if (isTelegramWebhook && body && !moonpetPaused) {
      await preparePetGearRead(env, body);
    }

    const baseResponse = await baseWorker.fetch(request, env, ctx);
    // Normalize browser-visible CORS even on auth, membership and D1 errors.
    // The base Worker remains the only authority for identity and pet saves.
    let response = baseResponse;
    if (isMoonpetMiniAppRoute && petCors['Access-Control-Allow-Origin']) {
      const headers = new Headers(baseResponse.headers);
      headers.set('Access-Control-Allow-Origin', petCors['Access-Control-Allow-Origin']);
      if (!headers.get('Vary')?.split(',').some(value => value.trim().toLowerCase() === 'origin')) {
        headers.append('Vary', 'Origin');
      }
      response = new Response(baseResponse.body, {
        status: baseResponse.status,
        statusText: baseResponse.statusText,
        headers,
      });
    }

    if (isPetAction && body) {
      await handlePetApiPostProcessing(env, body, response);
    }
    if (isTelegramWebhook && body && response.ok && !moonpetPaused) {
      await repairTelegramRunRuntimeAward(env, body);
    }
    // Clout is an optional, non-economic projection. Do not hold up the
    // accepted game /daily or Mini App response to reverify its actor, read D1,
    // or reproject a daily leaderboard. Cloudflare keeps this task alive after
    // the response via waitUntil; a missing execution context fails closed.
    if (response.ok && env?.CHAMPIONSHIP_CLOUT_PILOT_ENABLED === 'true' &&
        typeof ctx?.waitUntil === 'function') {
      if (isTelegramWebhook && body &&
          (!moonpetPaused || telegramCommandFromUpdate(body) === 'daily')) {
        ctx.waitUntil(projectCloutForAuthenticatedWebhook(env, body, response));
      } else if (isMiniAppPetAction && body) {
        ctx.waitUntil(projectCloutForAuthenticatedMiniApp(env, body, response)
          .catch((error) => console.log('[moonboys-api]', JSON.stringify({
            event: 'clout_pilot_mini_app_sync_failed', reason: String(error?.message || error),
          }))));
      }
    }

    return response;
  },

  async scheduled(event, env, ctx) {
    const tasks = phase5CronTasks(event, env);
    const waterfrontTick = event?.cron === MOONBOYS_CRON.timed;
    const waterfrontTime = Number(event?.scheduledTime) || Date.now();
    const training = waterfrontTick && hasWaterfrontTraining(env, waterfrontTime);
    if (waterfrontTick) {
      ctx.waitUntil(purgeWaterfrontMemory(env.DB, waterfrontTime).catch(() => {}));
      if (!training) ctx.waitUntil(advanceWaterfrontSchedule(env, waterfrontTime, false));
    }
    if (event?.cron === "*/30 * * * *" && env.MOONPET_PAUSED !== 'true') {
      ctx.waitUntil(runCareShadowTick(event, env));
    }
    // Do not run cleanup on every unrelated cron. The 5-minute base tick
    // remains untouched for timed events; GPS cleanup runs every 10 minutes
    // (falls back to every 5 if scheduledTime is unavailable).
    if (tasks.maintenance) {
      ctx.waitUntil(cleanupExpiredSessions(env.DB, Date.now()).catch((error) => {
        console.warn('[DEAD RUN] scheduled session cleanup unavailable',
          String(error?.message || error));
      }));
    }
    // The authenticated Telegram webhook also triggers the first immediate
    // notification drain. The 5-minute cron remains a bounded retry for
    // pending-only rank announcements; dedicated bulletin/digest/capture
    // cron events no longer redundantly recheck the same outbox.
    if (tasks.rankNotices) {
      ctx.waitUntil(deliverTagRunRankAnnouncements(env, { limit: 10 })
        .catch((error) => console.warn('[TAG RUN] rank notice queue unavailable',
          String(error?.message || error))));
    }
    if (tasks.bulletin) {
      ctx.waitUntil(postTagRunGroupBulletin(env).catch((error) => {
        console.warn('[TAG RUN] daily 18:00 UTC bulletin unavailable',
          String(error?.message || error));
      }));
    }
    // The daily boundary first freezes yesterday's participation, then starts
    // the automatic snapshot/commit cycle when its explicit release is live.
    if (tasks.participation) {
      const automatic = env?.TAG_RUN_V2_AUTOMATION_ENABLED === 'true' &&
        env?.TAG_RUN_V2_AUTOMATION_RELEASE_APPROVED === 'true';
      const work = automatic
        ? runAutomaticCommunityPot(env, {
            dailyStart: true, nowMs: Number(event?.scheduledTime) || Date.now()
          })
        : saveYesterdayParticipation(env);
      ctx.waitUntil(work.catch((error) => {
        console.warn('[TAG RUN V2] daily cycle unavailable',
          String(error?.message || error));
      }));
    }
    // Thirty-minute Community Pot ticks advance only persisted state: reveal
    // after LIB, review, reserve, same-ID broadcast and irreversible reconciliation.
    if (tasks.automationTick) {
      ctx.waitUntil(runAutomaticCommunityPot(env, {
        dailyStart: false, nowMs: Number(event?.scheduledTime) || Date.now()
      }).catch((error) => {
        console.warn('[TAG RUN V2] automatic payout tick unavailable',
          String(error?.message || error));
      }));
    }
    // Review-only weekly plans are disabled in production. A future separate
    // activation runs once daily rather than on every 5-minute cron.
    if (tasks.weeklyDraft) {
      ctx.waitUntil(draftTagRunWeeklyRewards(env).catch((error) => {
        console.warn('[TAG RUN] weekly review draft unavailable',
          String(error?.message || error));
      }));
    }
    const scheduled = typeof baseWorker.scheduled === 'function' ? baseWorker.scheduled(event, env, ctx) : undefined;
    // The base tick awaits leader round writes before returning. Read those
    // recorded slots before choosing who can attend each Waterfront scene.
    if (training) ctx.waitUntil(Promise.resolve(scheduled).catch(() => {})
      .then(() => advanceWaterfrontSchedule(env, waterfrontTime, true)));
    return scheduled;
  },
};
