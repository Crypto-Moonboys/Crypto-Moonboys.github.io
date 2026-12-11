import { readBoundedJson } from '../shared/read-bounded-json.mjs';
import { handleMoonpetVoice } from './moonpet-voice.js';

const PREFIX = '/telegram-pets/device';
const OPERATIONS = new Set(['state', 'transcribe', 'speak', 'plan', 'confirm', 'remaining']);
const DAILY_TASKS = [
  { action: 'feed', label: 'Feed' },
  { action: 'play', label: 'Play' },
  { action: 'clean', label: 'Clean' },
  { action: 'daily_chest', label: 'Daily Cache' },
];
const PLAN_TTL_SECONDS = 120;
const REVIEW_AGAIN = 'Ask for daily care again to review a fresh plan.';
const PET_CHANGED = 'The selected Moonpet or UTC day changed. ' + REVIEW_AGAIN;

export function isMoonpetDevicePath(path) {
  return path.startsWith(PREFIX + '/') && OPERATIONS.has(path.slice(PREFIX.length + 1));
}

function utcDay() {
  return new Date().toISOString().slice(0, 10);
}

function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

function percent(value) {
  return Math.round(Math.max(0, Math.min(100, Number(value) || 0)));
}

function projectPet(snapshot) {
  if (!snapshot?.adopted || !snapshot.pet?.pet_id) return null;
  const pet = snapshot.pet;
  const phase = snapshot.lifecycle?.phase;
  const name = String(pet.display_name || pet.name || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  return {
    id: pet.pet_id,
    name: phase === 'egg' ? 'Moonpet Egg' : (name && name !== 'UNKNOWN' ? name.slice(0, 80) : 'Moonpet'),
    phase: phase || 'unknown',
    level: Math.max(0, Math.floor(Number(pet.level) || 0)),
    health: percent(pet.health), energy: percent(pet.energy), fullness: 100 - percent(pet.hunger),
    fun: percent(pet.happiness), cleanliness: percent(pet.cleanliness),
  };
}

function petSummary(pet) {
  if (!pet) return 'Open Moonpet in Telegram to set up or select your pet.';
  if (pet.phase === 'egg') return 'I am still in my egg. Daily care unlocks after I hatch.';
  return `I am ${pet.name}, level ${pet.level}. My health is ${pet.health} percent, energy ${pet.energy} percent, fullness ${pet.fullness} percent, fun ${pet.fun} percent, and cleanliness ${pet.cleanliness} percent.`;
}

function careAvailable(snapshot) {
  return Boolean(snapshot?.adopted && snapshot.pet?.pet_id && snapshot.lifecycle?.phase && snapshot.lifecycle.phase !== 'egg' &&
    snapshot.pocket_care?.utc_day === utcDay() && Array.isArray(snapshot.pocket_care.completed) &&
    Array.isArray(snapshot.cooldowns?.entries));
}

function readiness(snapshot, task) {
  if (task.action === 'daily_chest') {
    const cache = snapshot.guidance?.daily_cache;
    if (cache?.claimed === true) return 'done';
    return cache?.available === true ? 'ready' : 'unavailable';
  }
  if (snapshot.pocket_care.completed.includes(task.action)) return 'done';
  const onCooldown = snapshot.cooldowns.entries.some(entry => entry?.key === 'action:' + task.action &&
    Date.parse(entry.expires_at) > Date.now());
  return onCooldown ? 'cooldown' : 'ready';
}

function reviewCare(snapshot) {
  if (!snapshot?.adopted || snapshot.lifecycle?.phase === 'egg') {
    return { tasks: [], notes: '', summary: petSummary(projectPet(snapshot)) };
  }
  if (!careAvailable(snapshot)) return { tasks: [], notes: '', summary: 'Daily care is temporarily unavailable. Try again after syncing.' };
  const tasks = [];
  const cooling = [];
  const unavailable = [];
  for (const task of DAILY_TASKS) {
    const ready = readiness(snapshot, task);
    if (ready === 'ready') tasks.push(task);
    else if (ready === 'cooldown') cooling.push(task.label);
    else if (ready === 'unavailable') unavailable.push(task.label);
  }
  const notes = (cooling.length ? ` ${cooling.join(', ')} on cooldown.` : '') +
    (unavailable.length ? ` ${unavailable.join(', ')} unavailable.` : '');
  const summary = tasks.length ? `You still have ${tasks.map(task => task.label).join(', ')} left today.${notes}`
    : notes ? 'No daily care tasks are ready.' + notes : 'Today’s daily care is already complete.';
  return { tasks, notes, summary };
}

async function servePlan(env, device, snapshot, respond) {
  const { tasks, notes, summary } = reviewCare(snapshot);
  if (!tasks.length) return respond({ ok: true, plan_id: null, summary, tasks });
  const id = crypto.randomUUID();
  const petId = snapshot.pet.pet_id;
  const day = snapshot.pocket_care.utc_day;
  const expires = Math.min(nowSeconds() + PLAN_TTL_SECONDS, Date.parse(day + 'T00:00:00Z') / 1000 + 86400);
  const saved = await env.DB.prepare(`INSERT INTO moonpet_device_care_plans
    (device_id, plan_id, owner_telegram_id, pet_id, utc_day, actions, expires_at, claimed_at)
    SELECT device_id, ?, telegram_id, ?, ?, ?, ?, NULL FROM moonpet_devices
    WHERE device_id = ? AND telegram_id = ? AND paired_at IS NOT NULL
    ON CONFLICT(device_id) DO UPDATE SET plan_id = excluded.plan_id, pet_id = excluded.pet_id,
      utc_day = excluded.utc_day, actions = excluded.actions, expires_at = excluded.expires_at, claimed_at = NULL
    RETURNING plan_id`).bind(id, petId, day, JSON.stringify(tasks.map(task => task.action)), expires,
    device.deviceId, device.telegramId).first();
  if (saved?.plan_id !== id) return respond({ ok: false, error: 'device_unauthorized' }, 401);
  return respond({ ok: true, plan_id: id, pet_id: petId, tasks,
    summary: `Ready for daily care are ${tasks.map(task => task.label).join(', ')}. Confirm to do these for your current Moonpet.${notes}` });
}

function validatePlanActions(serialized) {
  const actions = JSON.parse(serialized);
  if (!Array.isArray(actions) || !actions.length || new Set(actions).size !== actions.length) throw new Error('invalid stored plan');
  const tasks = DAILY_TASKS.filter(task => actions.includes(task.action));
  if (tasks.length !== actions.length) throw new Error('invalid stored plan');
  return tasks;
}

async function confirmPlan(request, env, device, planId, options, respond) {
  // A replay or a second device cannot claim this consent, and old days cannot reach gameplay.
  const plan = await env.DB.prepare(`UPDATE moonpet_device_care_plans SET claimed_at = ?
    WHERE device_id = ? AND owner_telegram_id = ? AND plan_id = ? AND claimed_at IS NULL
      AND utc_day = ? AND expires_at > ?
      AND EXISTS (SELECT 1 FROM moonpet_devices WHERE device_id = ? AND telegram_id = ? AND paired_at IS NOT NULL)
    RETURNING pet_id, utc_day, actions, expires_at`).bind(nowSeconds(), device.deviceId, device.telegramId, planId,
    utcDay(), nowSeconds(), device.deviceId, device.telegramId).first();
  if (!plan) return respond({ ok: false, error: 'care_plan_unavailable', summary: REVIEW_AGAIN }, 409);
  const tasks = validatePlanActions(plan.actions);
  const saved = [];
  const skipped = [];
  let stopped = '';
  for (const task of tasks) {
    let writeStarted = false;
    try {
      const snapshot = await options.readState(device.telegramId);
      if (!careAvailable(snapshot) || snapshot.pet.pet_id !== plan.pet_id || snapshot.pocket_care.utc_day !== plan.utc_day ||
          plan.expires_at <= nowSeconds()) {
        stopped = PET_CHANGED;
        break;
      }
      const ready = readiness(snapshot, task);
      if (ready !== 'ready') {
        skipped.push(task.label);
        continue;
      }
      // Recheck revocation immediately before each action, including later actions in a partial batch.
      const identity = await options.authenticate(request, env);
      if (!identity?.ok || identity.telegramId !== device.telegramId || identity.deviceId !== device.deviceId) {
        stopped = 'The device is no longer paired.';
        break;
      }
      writeStarted = true;
      const result = await options.execute(device.telegramId, {
        action: task.action, displayed_pet_id: plan.pet_id, pocket_care_day: plan.utc_day,
        request_id: `pocket-${plan.utc_day}-${plan.pet_id}`,
        response_mode: 'result_only',
      });
      if (typeof result?.accepted !== 'boolean') throw new Error('unconfirmed care action');
      if (result.accepted && !result.duplicate) saved.push(task.label);
      else skipped.push(task.label);
      if (result.refresh_state || (result.pet?.pet_id && result.pet.pet_id !== plan.pet_id)) {
        stopped = PET_CHANGED;
        break;
      }
    } catch {
      stopped = writeStarted ? `I could not confirm ${task.label}. It may have saved. Check your live pet before trying again.`
        : 'I could not read the live pet. Daily care stopped.';
      break;
    }
  }
  if (stopped && !saved.length && !skipped.length && stopped === PET_CHANGED) {
    return respond({ ok: false, error: 'care_plan_stale', summary: stopped }, 409);
  }
  const summary = [saved.length && `Saved ${saved.join(', ')}.`, skipped.length && `Skipped ${skipped.join(', ')}.`, stopped]
    .filter(Boolean).join(' ') || 'No daily care changes were needed.';
  return respond({ ok: true, summary, saved, skipped });
}

export async function handleMoonpetDevice(request, env, path, cors, options) {
  const headers = { ...cors, 'Cache-Control': 'no-store' };
  const respond = (payload, status = 200, extra = {}) => Response.json(payload, { status, headers: { ...headers, ...extra } });
  if (!isMoonpetDevicePath(path)) return respond({ ok: false, error: 'device_route_not_found' }, 404);
  if (request.headers.has('Origin') && !cors['Access-Control-Allow-Origin']) {
    return respond({ ok: false, error: 'origin_not_allowed' }, 403);
  }
  if (request.method !== 'POST') return respond({ ok: false, error: 'method_not_allowed' }, 405, { Allow: 'POST, OPTIONS' });
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return respond({ ok: false, error: 'invalid_content_type' }, 415);
  }
  const operation = path.slice(PREFIX.length + 1);
  if (operation === 'transcribe' || operation === 'speak') {
    return handleMoonpetVoice(request, env, '/telegram-pets/app/' + operation, cors, {
      authenticate: () => options.authenticate(request, env),
      limitIp: (voiceRequest, voiceHeaders) => options.limitIp(voiceRequest, voiceHeaders, PREFIX + '/voice', 60),
      requireMembership: options.requireMembership,
      speechEncoding: 'linear16',
    });
  }
  const limited = options.limitIp(request, headers, path, 90);
  if (limited) return limited;
  try {
    const device = await options.authenticate(request, env);
    if (!device?.ok) return respond({ ok: false, error: device?.error || 'device_unauthorized' }, device?.status || 401);
    const ownerLimit = options.limitOwner(request, headers, path, device.telegramId, 30);
    if (ownerLimit) return ownerLimit;
    const membership = await options.requireMembership(request, env, device.telegramId);
    if (!membership?.ok) return respond({ ok: false, error: membership?.error || 'membership_unavailable' }, membership?.status || 503);
    const body = await readBoundedJson(request, 1024);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return respond({ ok: false, error: 'invalid_device_request' }, 400);
    if (operation === 'confirm') {
      if (Object.keys(body).length !== 1 || typeof body.plan_id !== 'string' || !/^[0-9a-f-]{36}$/.test(body.plan_id)) {
        return respond({ ok: false, error: 'invalid_care_plan' }, 400);
      }
      return await confirmPlan(request, env, device, body.plan_id, options, respond);
    }
    if (Object.keys(body).length) return respond({ ok: false, error: 'invalid_device_request' }, 400);
    const snapshot = await options.readState(device.telegramId);
    if (operation === 'state') {
      const pet = projectPet(snapshot);
      return respond({ ok: true, pet, summary: petSummary(pet) });
    }
    if (operation === 'plan') return await servePlan(env, device, snapshot, respond);
    const { tasks, summary } = reviewCare(snapshot);
    return respond({ ok: true, tasks, summary });
  } catch {
    return respond({ ok: false, error: 'device_service_unavailable', summary: 'Moonpet is temporarily unavailable.' }, 503);
  }
}
