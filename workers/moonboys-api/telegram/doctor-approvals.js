import { matchSecret, resolveVerifiedWebsiteBug, say, telegram } from './support-cases.js';

import { AUTO_MODE, AUTO_REVISION, WEBSITE_REPO, autoModeButton, doctorMode, setDoctorMode } from './doctor-auto-mode.js';

const ROUTE = '/internal/doctor-approvals';
const SHA = /^[a-f0-9]{40}$/;
const KEY = /^[a-f0-9]{64}$/;
const ID = /^[1-9]\d{0,15}$/;
const SECRET = /^[A-Za-z0-9_-]{32,256}$/;
const REPOS = new Set([
  'hodlkong64/they-call-me-the-daddy', 'hodlkong64/diz-iz-it',
  'hodlkong64/the-brain', 'hodlkong64/hay-mum-im-building-agents-of-change',
  'crypto-moonboys/crypto-moonboys.github.io', 'crypto-moonboys/swarmsy-ai'
]);
const EVENTS = Object.freeze({
  running: 'Repair started', baseline_validation: 'Baseline validation completed',
  local_ai_proposal: 'Local Qwen proposal received', api_error: 'AI provider unavailable',
  api_invalid: 'Invalid AI response; repair retried', api_patch: 'Repair proposal received',
  api_blocked: 'AI provider requested further evidence', api_approved: 'AI review passed',
  codex_only_candidate: 'Passing local candidate; Codex review required',
  codex_patch_requested: 'Requested concrete Codex fixes', codex_patch_validation: 'Codex patch tested',
  validation_passed: 'Isolated tests passed', validation_failed: 'Isolated tests did not pass',
  patch_rejected: 'Proposed patch rejected', pr_head_published: 'Validated PR commit published',
  codex_review_requested: 'Requested review of this exact commit', codex_fix_cycle: 'Applying review findings',
  pr_opened_waiting_review: 'PR waiting for review or merge policy',
  failed_with_reason: 'Repair stopped: investigation required',
  blocked_needs_human_permission: 'Repair blocked: owner intervention required',
  merged: 'GitHub confirmed the merge',
  deployment_deployed: 'Deployment job passed (live smoke test not implied)',
  deployment_failed: 'Deployment job failed', post_merge_passed: 'Post-merge CI passed',
  post_merge_needs_review: 'Post-merge CI requires investigation',
  post_merge_follow_up_queued: 'Post-merge CI follow-up queued',
  live_review_passed: 'Live checks and Codex review passed',
  live_review_needs_review: 'Live release needs attention',
  live_review_rollback_queued: 'Codex flagged the live release; revert queued'
});
const ROUTINE_PROGRESS = new Set([
  'running', 'baseline_validation', 'local_ai_proposal', 'api_patch', 'api_approved',
  'codex_only_candidate', 'validation_passed', 'pr_head_published',
  'codex_review_requested', 'pr_opened_waiting_review', 'post_merge_passed'
]);
const enabled = env => env.DOCTOR_APPROVALS_ENABLED === 'true' && env.DB && env.TELEGRAM_BOT_TOKEN
  && ID.test(env.SUPPORT_OWNER_TELEGRAM_ID || '') && SECRET.test(env.DOCTOR_APPROVAL_TOKEN || '');
const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const get = (db, key) => db.prepare('SELECT * FROM doctor_merge_approvals WHERE job_key = ?').bind(key).first();
const byId = (db, id) => db.prepare('SELECT * FROM doctor_merge_approvals WHERE id = ?').bind(id).first();
const url = (repo, pr) => 'https://github.com/' + repo + '/pull/' + pr;
const identity = (body, row) => row && row.repo === body.repo && row.pr_number === body.pr_number;
const exact = (body, row) => identity(body, row) && row.head_sha === body.head_sha && row.base_sha === body.base_sha;
const autoOffered = row => row.auto_offer_revision === row.revision;
const autoApproved = row => (row.state === 'approved' && row.auto_decision_revision === row.revision)
  || (row.state === 'merged' && row.auto_decision_revision === row.revision - 1);
async function state(env, row, mode) {
  let decision = row.state;
  if (row.state === 'approved' && row.repo === WEBSITE_REPO) {
    if (mode?.mode === 'paused') decision = 'invalidated';
    if (row.standing_mode_revision != null) {
      const ownerCase = mode?.mode === 'auto' && row.standing_mode_revision === mode.revision
        && await env.DB.prepare(`SELECT 1 FROM support_cases WHERE reporter_id=? AND state='tracking'
          AND approved_revision IS NOT NULL AND lower(pr_url)=? LIMIT 1`)
          .bind(env.SUPPORT_OWNER_TELEGRAM_ID, url(row.repo, row.pr_number)).first();
      if (!ownerCase) decision = 'invalidated';
    }
  }
  return { state: decision, head_sha: row.head_sha, base_sha: row.base_sha, revision: row.revision,
    ...(decision === row.state && autoApproved(row) ? { decision_mode: 'auto' } : {}) };
}

async function notify(env, row) {
  if (!row.notice) return;
  const labels = { ready: 'Ready for merge approval', approved: row.standing_mode_revision != null ? 'Auto approved; final checks pending' : 'Merge approved; final checks pending',
    rejected: 'Rejected; automatic merge blocked', fix_requested: 'Further repair requested',
    invalidated: 'Approval invalidated; fresh checks required', merged: 'Merge confirmed' };
  const message = 'DOCTOR · ' + labels[row.state] + '\n' + row.repo + ' #' + row.pr_number
    + '\n' + url(row.repo, row.pr_number) + '\nCommit: ' + row.head_sha
    + (row.state === 'ready' && autoOffered(row)
      ? '\nAuto also authorizes a checked revert if Codex finds a regression after deployment.' : '');
  const keyboard = row.state === 'ready' ? [
    [{ text: 'Approve merge', callback_data: 'doctor:approve:' + row.id + ':' + row.revision }],
    [{ text: 'Request further fix', callback_data: 'doctor:fix:' + row.id + ':' + row.revision },
     { text: 'Reject', callback_data: 'doctor:reject:' + row.id + ':' + row.revision }],
    ...(autoOffered(row) ? [[{ text: 'Approve + rollback', callback_data: 'doctor:auto:' + row.id + ':' + row.revision }]] : [])
  ] : undefined;
  if (row.standing_mode_revision == null || !['approved', 'merged'].includes(row.state)) {
    await say(env, env.SUPPORT_OWNER_TELEGRAM_ID, message, keyboard);
  }
  await env.DB.prepare('UPDATE doctor_merge_approvals SET notice = 0 WHERE id = ? AND revision = ?')
    .bind(row.id, row.revision).run();
}

async function flush(env) {
  const pending = await env.DB.prepare('SELECT * FROM doctor_progress_notices WHERE delivered = 0 ORDER BY created_at, event_key LIMIT 8').all();
  for (const row of pending.results) {
    await say(env, env.SUPPORT_OWNER_TELEGRAM_ID, row.message);
    await env.DB.prepare('UPDATE doctor_progress_notices SET delivered = 1 WHERE event_key = ?').bind(row.event_key).run();
  }
  const approvals = await env.DB.prepare('SELECT * FROM doctor_merge_approvals WHERE notice = 1 ORDER BY updated_at, id LIMIT 8').all();
  for (const row of approvals.results) await notify(env, row);
}

export async function handleDoctorApprovalRequest(request, env) {
  if (new URL(request.url).pathname !== ROUTE) return null;
  if (!enabled(env)) return json({ error: 'doctor_approvals_unavailable' }, 503);
  if (!await matchSecret(request.headers.get('X-Doctor-Approval-Token'), env.DOCTOR_APPROVAL_TOKEN)) return json({ error: 'unauthorized' }, 401);
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  let body;
  try {
    const raw = await request.text();
    if (raw.length > 4096) return json({ error: 'body_too_large' }, 413);
    body = JSON.parse(raw);
  } catch { return json({ error: 'invalid_body' }, 400); }
  if (!body || typeof body !== 'object') return json({ error: 'invalid_body' }, 400);
  if (body.action === 'flush') {
    await flush(env);
    return json({ ok: true });
  }
  if (body.action === 'mode') return json(await doctorMode(env.DB));
  if (!REPOS.has(body.repo)) return json({ error: 'invalid_repo' }, 400);
  const now = Date.now();
  if (body.action === 'event') {
    if (!KEY.test(body.event_key || '') || !Object.hasOwn(EVENTS, body.event)
        || !Number.isSafeInteger(body.pr_number) || body.pr_number < 0
        || (body.head_sha !== '' && !SHA.test(body.head_sha || ''))) return json({ error: 'invalid_event' }, 400);
    if (body.repo === WEBSITE_REPO && body.pr_number && ROUTINE_PROGRESS.has(body.event)) {
      const standing = await env.DB.prepare(`SELECT 1 FROM support_cases
        WHERE lower(pr_url)=? AND reporter_id=? AND approved_revision IS NOT NULL
          AND state IN ('tracking', 'merged') AND (${AUTO_MODE}='auto' OR EXISTS (
            SELECT 1 FROM doctor_merge_approvals WHERE repo=? AND pr_number=? AND head_sha=?
              AND standing_mode_revision IS NOT NULL AND state IN ('approved', 'merged')
          ))`).bind(url(body.repo, body.pr_number), env.SUPPORT_OWNER_TELEGRAM_ID,
        body.repo, body.pr_number, body.head_sha).first();
      if (standing) return json({ ok: true });
    }
    let completion = '';
    if (body.repo === WEBSITE_REPO && body.pr_number
        && ['merged', 'deployment_deployed', 'live_review_passed'].includes(body.event)) {
      const support = await env.DB.prepare(`SELECT c.id FROM support_cases c
        JOIN doctor_merge_approvals a ON a.repo=? AND a.pr_number=? AND a.head_sha=?
          AND a.standing_mode_revision IS NOT NULL AND a.state='merged'
        WHERE lower(c.pr_url)=? AND c.reporter_id=? AND c.state IN ('tracking', 'merged')`)
        .bind(body.repo, body.pr_number, body.head_sha, url(body.repo, body.pr_number), env.SUPPORT_OWNER_TELEGRAM_ID).first();
      if (support) {
        if (body.event !== 'live_review_passed') return json({ ok: true });
        completion = `\nCase #${support.id} · Send /resolved ${support.id} to close it.`;
      }
    }
    const message = 'DOCTOR · ' + EVENTS[body.event] + '\n' + body.repo
      + (body.pr_number ? '\n' + url(body.repo, body.pr_number) : '')
      + (body.head_sha ? '\nCommit: ' + body.head_sha.slice(0, 12) : '') + completion;
    await env.DB.prepare('INSERT OR IGNORE INTO doctor_progress_notices(event_key,message,created_at) VALUES(?,?,?)')
      .bind(body.event_key, message, now).run();
    if (body.event === 'live_review_passed' && body.repo === WEBSITE_REPO && body.pr_number && body.head_sha) {
      await resolveVerifiedWebsiteBug(env, body.repo, body.pr_number, body.head_sha);
    }
    return json({ ok: true });
  }
  if (!KEY.test(body.job_key || '') || !Number.isSafeInteger(body.pr_number) || body.pr_number < 1
      || !SHA.test(body.head_sha || '') || !SHA.test(body.base_sha || '')) return json({ error: 'invalid_identity' }, 400);
  if (body.action === 'merged' && body.merge_sha !== undefined
      && (typeof body.merge_sha !== 'string' || !SHA.test(body.merge_sha))) return json({ error: 'invalid_merge_sha' }, 400);
  const db = env.DB;
  let row = await get(db, body.job_key);
  if (row && !identity(body, row)) return json({ error: 'identity_changed' }, 409);
  const mode = body.repo === WEBSITE_REPO ? await doctorMode(db) : undefined;
  if (body.action === 'read') return json(exact(body, row) ? await state(env, row, mode) : { state: 'missing' });
  if (body.action === 'ready') {
    const allowAuto = body.allow_auto === true && body.repo === WEBSITE_REPO;
    if (mode?.mode === 'paused') return json(exact(body, row) ? await state(env, row, mode) : { state: 'missing' });
    if (!row) {
      await db.prepare("INSERT OR IGNORE INTO doctor_merge_approvals(job_key,repo,pr_number,head_sha,base_sha,state,updated_at,auto_offer_revision) VALUES(?,?,?,?,?,'ready',?,?)")
        .bind(body.job_key, body.repo, body.pr_number, body.head_sha, body.base_sha, now, allowAuto ? 1 : null).run();
    } else if (!exact(body, row) || row.state === 'invalidated' ||
        (row.state === 'approved' && (await state(env, row, mode)).state === 'invalidated')) {
      // Never revive a rejected or already merged job. Only a new commit can satisfy a further-fix request.
      if (row.state === 'rejected' || row.state === 'merged') return json({ error: 'terminal_decision' }, 409);
      if (row.state === 'fix_requested' && row.head_sha === body.head_sha) {
        return json({ error: 'new_repair_head_required' }, 409);
      }
      await db.prepare("UPDATE doctor_merge_approvals SET head_sha=?,base_sha=?,state='ready',auto_offer_revision=?,standing_mode_revision=NULL,revision=revision+1,notice=1,updated_at=? WHERE id=? AND revision=?")
        .bind(body.head_sha, body.base_sha, allowAuto ? row.revision + 1 : null, now, row.id, row.revision).run();
    } else if (row.state === 'ready' && autoOffered(row) !== allowAuto) {
      await db.prepare("UPDATE doctor_merge_approvals SET auto_offer_revision=?,revision=revision+1,notice=1,updated_at=? WHERE id=? AND revision=? AND state='ready'")
        .bind(allowAuto ? row.revision + 1 : null, now, row.id, row.revision).run();
    }
    row = await get(db, body.job_key);
    if (!exact(body, row)) return json({ error: 'stale_job' }, 409);
    if (allowAuto && body.allow_standing === true && row.state === 'ready'
        && ID.test(body.support_case || '') && ID.test(body.support_revision || '')) {
      // Bind the approval to the exact candidate and the owner control record
      // atomically. A stop that commits first wins this race.
      await db.prepare(`UPDATE doctor_merge_approvals SET state='approved',auto_decision_revision=revision+1,
        standing_mode_revision=${AUTO_REVISION},decision_actor=(SELECT actor_telegram_id FROM doctor_auto_control
          ORDER BY revision DESC LIMIT 1),revision=revision+1,notice=1,updated_at=?
        WHERE id=? AND revision=? AND state='ready' AND auto_offer_revision=revision AND ${AUTO_MODE}='auto'
          AND EXISTS (SELECT 1 FROM support_cases WHERE id=? AND approved_revision=? AND state='tracking'
            AND reporter_id=? AND lower(pr_url)=?)`)
        .bind(now, row.id, row.revision, body.support_case, body.support_revision, env.SUPPORT_OWNER_TELEGRAM_ID, url(body.repo, body.pr_number)).run();
      row = await get(db, body.job_key);
    }
    if (!exact(body, row)) return json({ error: 'stale_job' }, 409);
    return json(await state(env, row, body.repo === WEBSITE_REPO ? await doctorMode(db) : undefined));
  }
  if (!exact(body, row)) return json({ state: 'missing' });
  if (body.action === 'invalidate' && ['ready','approved'].includes(row.state)) {
    await db.prepare("UPDATE doctor_merge_approvals SET state='invalidated',revision=revision+1,notice=1,updated_at=? WHERE id=? AND revision=? AND state IN ('ready','approved')")
      .bind(now, row.id, row.revision).run();
  } else if (body.action === 'merged') {
    if (row.state === 'approved') {
      await db.prepare("UPDATE doctor_merge_approvals SET state='merged',merge_sha=?,revision=revision+1,notice=1,updated_at=? WHERE id=? AND revision=? AND state='approved'")
        .bind(body.merge_sha ?? null, now, row.id, row.revision).run();
    }
    if (body.merge_sha) {
      await db.prepare("UPDATE doctor_merge_approvals SET merge_sha=?,updated_at=? WHERE id=? AND head_sha=? AND base_sha=? AND state='merged' AND merge_sha IS NULL")
        .bind(body.merge_sha, now, row.id, body.head_sha, body.base_sha).run();
      row = await get(db, body.job_key);
      if (!exact(body, row)) return json({ state: 'missing' });
      if (row.state === 'merged' && row.merge_sha !== body.merge_sha) return json({ error: 'merge_sha_changed' }, 409);
    }
  } else if (!['invalidate','merged'].includes(body.action)) return json({ error: 'invalid_action' }, 400);
  row = await get(db, body.job_key);
  if (!exact(body, row)) return json({ state: 'missing' });
  return json(body.action === 'merged' ? { ...await state(env, row, mode), merge_sha: row.merge_sha } : await state(env, row, mode));
}

const isPrivateOwner = (entry, chat, env) => String(entry?.id || '') === env.SUPPORT_OWNER_TELEGRAM_ID
  && !entry?.is_bot && chat?.type === 'private' && String(chat.id) === String(entry.id);

export async function handleDoctorApprovalUpdate(update, env) {
  const msg = update.message;
  const command = typeof msg?.text === 'string' && /^\/(doctor|doctorstop|doctorwakeup)(?:@WIKICOMSBOT)?$/i.exec(msg.text.trim());
  if (command) {
    if (!enabled(env) || !isPrivateOwner(msg.from, msg.chat, env)) return true;
    const action = command[1].toLowerCase();
    if (action !== 'doctor' && Number.isSafeInteger(msg.message_id) && msg.message_id > 0) {
      await setDoctorMode(env.DB, action === 'doctorstop' ? 'paused' : 'auto',
        String(msg.from.id), { messageId: msg.message_id });
    }
    const current = await doctorMode(env.DB);
    const labels = { manual: 'Manual approval is active.', paused: 'Doctor Website is paused. Send /doctorwakeup to resume.',
      auto: 'Doctor Auto is on for eligible website repairs. Send /doctorstop to pause.' };
    await say(env, msg.chat.id, labels[current.mode], current.mode === 'manual' ? [[autoModeButton(current)]] : undefined);
    return true;
  }
  const cb = update.callback_query;
  if (typeof cb?.data !== 'string' || !cb.data.startsWith('doctor:')) return false;
  if (!enabled(env)) return true;
  const match = /^doctor:(approve|auto|fix|reject):([1-9]\d{0,15}):([1-9]\d{0,15})$/.exec(cb.data);
  const actor = String(cb.from?.id || '');
  const privateOwner = isPrivateOwner(cb.from, cb.message?.chat, env);
  const standing = /^doctor:standing:(0|[1-9]\d{0,15})$/.exec(cb.data);
  if (standing) {
    const mode = privateOwner ? await doctorMode(env.DB) : null;
    const accepted = mode?.mode === 'manual' && await setDoctorMode(env.DB, 'auto', actor, { revision: Number(standing[1]) });
    await telegram(env, 'answerCallbackQuery', { callback_query_id: cb.id,
      text: accepted ? 'Doctor Auto is on. Send /doctorstop to pause.' : 'Owner only, or this control is no longer current.' });
    return true;
  }
  let accepted = false;
  if (match && privateOwner) {
    const [, action, id, revision] = match;
    const row = await byId(env.DB, id);
    if (row?.state === 'ready' && String(row.revision) === revision && (action !== 'auto' || autoOffered(row))) {
      const next = { approve: 'approved', auto: 'approved', fix: 'fix_requested', reject: 'rejected' }[action];
      const result = await env.DB.prepare(`UPDATE doctor_merge_approvals SET state=?,auto_decision_revision=?,decision_actor=?,revision=revision+1,notice=1,updated_at=? WHERE id=? AND revision=? AND state='ready'
        AND (repo<>? OR COALESCE(${AUTO_MODE}, 'manual')<>'paused') RETURNING id`)
        .bind(next, action === 'auto' ? row.revision + 1 : null, actor, Date.now(), row.id, row.revision, WEBSITE_REPO).first();
      accepted = result?.id === row.id;
    }
  }
  await telegram(env, 'answerCallbackQuery', { callback_query_id: cb.id,
    text: accepted ? 'Decision recorded for this commit.' : 'Owner only, or this approval is no longer current.' });
  return true;
}
