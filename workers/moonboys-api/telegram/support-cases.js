import { AUTO_MODE, WEBSITE_REPO, autoModeButton, doctorMode } from './doctor-auto-mode.js';

const ROUTE = '/internal/doctor-support';
const ID = /^[1-9]\d{0,15}$/;
const SHA = /^[a-f0-9]{40}$/;
const PR = /^https:\/\/github\.com\/Crypto-Moonboys\/Crypto-Moonboys\.github\.io\/pull\/[1-9]\d*$/;
const SECRET = /^[A-Za-z0-9_-]{32,256}$/;
const WIKI_PATH = /^\/wiki\/[A-Za-z0-9][A-Za-z0-9_-]{0,119}\.html$/;
const WIKI_PREFIX = 'wiki-link:';
const WEBSITE_REPORT_PREFIX = 'web:';
const OWNER_CONSOLE_PREFIX = 'admin-sparky:';
const REQUEST_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const ART = new Set(['moonboy-builder.html', 'js/avatar-builder-core.mjs', 'js/avatar-builder-test.js', 'css/avatar-builder-test.css']);
const POLL_STATES = "'look_requested','approved','tracking'";
const STATUS = new Set(['queued', 'running', 'pr_opened_waiting_review', 'blocked_needs_human_permission', 'failed_with_reason', 'merged', 'merge_ready', 'merge_blocked']);
const config = env => env.SUPPORT_CASES_ENABLED === 'true' && ID.test(env.SUPPORT_OWNER_TELEGRAM_ID || '')
  && SECRET.test(env.SUPPORT_BRAIN_TOKEN || '') && env.DB && env.TELEGRAM_BOT_TOKEN;
const find = (db, id) => db.prepare('SELECT * FROM support_cases WHERE id = ?').bind(id).first();
const text = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export function supportRepairPath(path) {
  return typeof path === 'string' && path.length <= 180 && (ART.has(path) || (
    /^games\/[a-z0-9-]+\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(?:html|css|m?js)$/.test(path)
    && !/(?:auth|admin|token|secret|leaderboard|reward|score|payment|wallet|anti[-_]?cheat|session|login|ranked|payout|progression)/i.test(path)
    && !/\/(?:tests?|test-builds|vendor|node_modules|dist|build)\/|\.(?:test|spec)\.m?js$/i.test(path)
  ));
}

function redact(value) {
  return value.replace(/\b(?:sk-[\w-]{16,}|github_pat_[\w]+|gh[pousr]_[\w]+|\d{8,16}:[\w-]{25,}|Bearer\s+[\w.-]{16,})\b/gi, '[redacted]');
}

export async function telegram(env, method, payload) {
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload), signal: AbortSignal.timeout(10_000)
  });
  if (!response.ok || (await response.json()).ok !== true) throw new Error('support_telegram_delivery_failed');
}

export const say = (env, chat_id, message, inline_keyboard) => telegram(env, 'sendMessage', {
  chat_id, text: message, ...(inline_keyboard ? { reply_markup: { inline_keyboard } } : {})
});
const button = (label, action, row) => ({ text: label, callback_data: `support:${action}:${row.id}:${row.revision}` });

function parseUpdate(update) {
  const callback = update.callback_query;
  if (typeof callback?.data === 'string' && callback.data.startsWith('support:')) {
    const match = /^support:(look|decline|fix|merge):(\d+):(\d+)$/.exec(callback.data);
    return { action: match?.[1], id: match?.[2], revision: match?.[3], actor: callback.from, chat: callback.message?.chat, callback: callback.id };
  }
  const msg = update.message;
  if (typeof msg?.text !== 'string') return null;
  const unblock = /^\/unblock(?:@WIKICOMSBOT)?\s+telegram(?:\s+([\s\S]*))?$/i.exec(msg.text.trim());
  if (unblock) return { action: 'unblock_reporter', value: unblock[1], actor: msg.from, chat: msg.chat };
  const report = /^\/report(?:@WIKICOMSBOT)?(?:\s+([\s\S]*))?$/i.exec(msg.text.trim());
  if (report) return { action: 'report', value: report[1], actor: msg.from, chat: msg.chat, messageId: msg.message_id };
  const details = /^\/bugdetails(?:@WIKICOMSBOT)?\s+([1-9]\d{0,15})\s+([12])(?:\s+([\s\S]*))?$/i.exec(msg.text.trim());
  if (details) return { action: 'bugdetails', id: details[1], round: Number(details[2]), value: details[3], actor: msg.from, chat: msg.chat };
  const command = /^(?:\/|\b)(look|decline|review|fix|resolved)(?:@WIKICOMSBOT)?\s+#?(\d+)(?:\s+([\s\S]*))?$/i.exec(msg.text.trim());
  return command ? { action: command[1].toLowerCase(), id: command[2], value: command[3], actor: msg.from, chat: msg.chat } : null;
}

async function intakeReport(db, intakeKey, actor, report, investigate) {
  const now = Math.floor(Date.now() / 1000);
  await db.prepare(`INSERT OR IGNORE INTO support_cases (intake_key, reporter_id, report, created_at, state, owner_notice)
    SELECT ?, ?, ?, ?, CASE WHEN ? OR (${AUTO_MODE}='auto' AND ?) THEN 'look_requested' ELSE 'submitted' END, ?
    WHERE NOT EXISTS (SELECT 1 FROM support_cases WHERE reporter_id = ? AND created_at > ?)
      AND NOT EXISTS (SELECT 1 FROM support_bug_report_blocks WHERE reporter_id=? AND blocked_case_id IS NOT NULL)`)
    .bind(intakeKey, actor, report, now, investigate.web ? 1 : 0, investigate.owner ? 1 : 0,
      investigate.web ? 0 : 1, actor, now - 60, actor).run();
  return db.prepare('SELECT id FROM support_cases WHERE intake_key = ?').bind(intakeKey).first();
}

const BUG_REPORT_PAUSED = 'Bug reporting is paused. Open the GKniftyHEADS Telegram group and DM the admin to request an unblock.';
const reportBlocked = (db, actor) => db.prepare(
  'SELECT 1 FROM support_bug_report_blocks WHERE reporter_id=? AND blocked_case_id IS NOT NULL'
).bind(actor).first();

async function unblockReporter(db, target) {
  let actor = target;
  if (/^@[a-z0-9_]{1,32}$/i.test(target)) {
    const matches = await db.prepare('SELECT telegram_id FROM telegram_users WHERE lower(username)=? LIMIT 2')
      .bind(target.slice(1).toLowerCase()).all();
    if (matches.results.length !== 1) return 'Username could not be matched to one player. Use /unblock telegram followed by the Telegram user ID from the alert.';
    actor = String(matches.results[0].telegram_id);
  }
  if (!ID.test(actor)) return 'Use /unblock telegram @username or /unblock telegram followed by their Telegram user ID.';
  const result = await db.prepare(`UPDATE support_bug_report_blocks SET blocked_case_id=NULL,
    resumed_after_outcome=COALESCE((SELECT MAX(id) FROM support_website_report_outcomes WHERE reporter_id=?), 0)
    WHERE reporter_id=? AND blocked_case_id IS NOT NULL`).bind(actor, actor).run();
  return result.meta.changes === 1 ? 'Bug reporting restored for ' + target + '.' : 'Bug reporting is already available for ' + target + '.';
}

export async function handleWebsiteBugReport(request, env, cors, verifyIdentity) {
  const headers = { ...cors, 'Cache-Control': 'no-store' };
  const reply = (body, status) => Response.json(body, { status, headers });
  if (!cors['Access-Control-Allow-Origin']) return reply({ error: 'origin_not_allowed' }, 403);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: {
    ...headers, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type'
  } });
  if (request.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);
  if (!config(env)) return reply({ error: 'support_unavailable' }, 503);
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') || '')) {
    return reply({ error: 'invalid_body' }, 415);
  }
  let body;
  try {
    const raw = await request.text();
    if (raw.length > 6000) return reply({ error: 'body_too_large' }, 413);
    body = JSON.parse(raw);
  } catch {
    return reply({ error: 'invalid_body' }, 400);
  }
  const identity = await verifyIdentity(body?.telegram_auth);
  if (!identity || identity.error) return reply({ error: identity?.error || 'website_session_required' }, identity?.status || 401);
  const page = typeof body.page === 'string' ? body.page.trim() : '';
  const details = typeof body.details === 'string' ? body.details.trim() : '';
  if ((typeof body.request_id !== 'string' || !REQUEST_ID.test(body.request_id)) || page.length > 400 || !details || details.length > 1300) {
    return reply({ error: 'invalid_report' }, 400);
  }
  let path;
  try {
    if (!(page.startsWith('/') && !page.startsWith('//')) && !page.startsWith('https://')) throw new Error();
    const url = new URL(page, 'https://cryptomoonboys.com');
    if (!['https://cryptomoonboys.com', 'https://www.cryptomoonboys.com'].includes(url.origin)
        || url.username || url.password || page.includes('\\')) throw new Error();
    path = url.pathname;
  } catch {
    return reply({ error: 'invalid_page' }, 400);
  }
  const actor = identity.telegramId;
  if (!ID.test(actor)) return reply({ error: 'invalid_telegram_identity' }, 403);
  const row = await intakeReport(env.DB, `${WEBSITE_REPORT_PREFIX}${actor}:${body.request_id.toLowerCase()}`, actor,
    redact(`Page: https://cryptomoonboys.com${path}\nBug: ${details}`), { web: true });
  if (row) return reply({ case_id: row.id }, 202);
  if (await reportBlocked(env.DB, actor)) return reply({ error: 'bug_reporting_blocked' }, 403);
  return reply({ error: 'report_rate_limited' }, 429);
}

export async function resolveVerifiedWebsiteBug(env, repo, pullNumber, headSha) {
  await env.DB.prepare(`UPDATE support_cases
    SET state='resolved', doctor_status='merged', doctor_reason='', revision=revision+1, reporter_notice=1
    WHERE intake_key LIKE ? AND reporter_id<>? AND approved_revision>0 AND state IN ('tracking', 'merged')
      AND lower(pr_url)=? AND EXISTS (SELECT 1 FROM doctor_merge_approvals
        WHERE repo=? AND pr_number=? AND head_sha=? AND state='merged')`)
    .bind(WEBSITE_REPORT_PREFIX + '%', env.SUPPORT_OWNER_TELEGRAM_ID,
      'https://github.com/' + repo + '/pull/' + pullNumber, repo, pullNumber, headSha).run();
}

async function advanceOwnerCase(db, row, next, feedback) {
  const result = await db.prepare(`UPDATE support_cases
    SET state = ?, revision = revision + 1, feedback = ?, owner_notice = ?, reporter_notice = CASE WHEN ? THEN 1 ELSE reporter_notice END,
    approved_revision = CASE WHEN ? = 'approved' THEN revision + 1 ELSE approved_revision END, polled_at = 0
    WHERE id = ? AND revision = ? AND state = ?`)
    .bind(next, feedback, Number(['look_requested', 'approved', 'declined', 'resolved'].includes(next)),
      Number(['declined', 'resolved'].includes(next)), next, row.id, row.revision, row.state).run();
  return result.meta.changes === 1;
}

export async function handleSupportUpdate(update, env, checkMember) {
  if (!config(env)) return false;
  const command = parseUpdate(update);
  if (!command) return false;
  const actor = String(command.actor?.id || '');
  if (command.chat?.type !== 'private' || String(command.chat.id) !== actor || !ID.test(actor) || command.actor?.is_bot) return false;
  const db = env.DB;
  if (command.action === 'unblock_reporter') {
    if (actor === env.SUPPORT_OWNER_TELEGRAM_ID) {
      await say(env, actor, await unblockReporter(db, text(command.value, 100)));
    } else {
      await say(env, actor, 'Only the admin can unblock bug reporting.');
    }
    return true;
  }
  if (command.action === 'report') {
    const report = text(redact(text(command.value, 4096)), 1800);
    if (!report) {
      await say(env, actor, 'Send /report followed by what happened, the page or game, and what you expected. Keep keys and wallet recovery phrases private.');
      return true;
    }
    const membership = actor === env.SUPPORT_OWNER_TELEGRAM_ID ? { ok: true } : await checkMember(actor);
    if (!membership.ok) {
      await say(env, actor, membership.status === 403 ? 'Support is available to community members.' : 'Membership could not be checked. Please retry shortly.');
      return true;
    }
    if (!Number.isSafeInteger(command.messageId) || command.messageId < 1) return true;
    const intakeKey = `${actor}:${command.messageId}`;
    const row = await intakeReport(db, intakeKey, actor, report, { owner: actor === env.SUPPORT_OWNER_TELEGRAM_ID });
    if (!row) await say(env, actor, await reportBlocked(db, actor) ? BUG_REPORT_PAUSED
      : 'Wait a minute before sending another report.');
    // The Brain drains the durable receipt and owner notice on its next poll.
    return true;
  }
  if (command.action === 'bugdetails') {
    const answer = text(redact(text(command.value, 2000)), 560);
    const changed = answer && (await db.prepare(`UPDATE support_cases
      SET state='look_requested', revision=revision+1, polled_at=0, reporter_notice=0,
        feedback=substr(feedback || ?, -1200)
      WHERE id=? AND reporter_id=? AND intake_key LIKE ? AND state='awaiting_reporter'
        AND reporter_followup_round=?`)
      .bind(`\nReporter follow-up ${command.round}: ${answer}`, command.id, actor, WEBSITE_REPORT_PREFIX + '%', command.round).run()).meta.changes === 1;
    await say(env, actor, changed ? `Case #${command.id}: Details received. Brain will check again.`
      : 'No matching question is waiting for an answer. Use the command in your latest private case message and add your details.');
    return true;
  }
  if (actor !== env.SUPPORT_OWNER_TELEGRAM_ID || !command.action || !ID.test(command.id || '')) {
    if (command.callback) await telegram(env, 'answerCallbackQuery', { callback_query_id: command.callback, text: 'Owner only.' });
    return true;
  }
  const row = await find(db, command.id);
  const revision = command.revision || (command.action === 'fix' ? command.value : String(row?.revision));
  const state = row?.state;
  let next, feedback = row?.feedback || '';
  if (command.action === 'look' && state === 'submitted') next = 'look_requested';
  if (command.action === 'decline' && ['submitted', 'look_requested', 'awaiting_reporter', 'reviewed'].includes(state)) next = 'declined';
  if (command.action === 'review' && state === 'reviewed' && !row.intake_key.startsWith(WIKI_PREFIX) && text(command.value, 1200)) {
    next = 'look_requested';
    feedback = text(redact(text(command.value, 4096)), 1200);
  }
  if (command.action === 'fix' && state === 'reviewed' && row.fix && SHA.test(row.base_sha)) next = 'approved';
  if (command.action === 'resolved' && state === 'merged') next = 'resolved';
  if (command.action === 'merge' && state === 'tracking'
      && row.doctor_status === 'merge_ready' && SHA.test(row.merge_head_sha)
      && PR.test(row.pr_url) && revision === String(row.revision)) {
    const approval = await db.prepare(`UPDATE support_cases SET doctor_status = 'merge_approved',
      revision = revision + 1, owner_notice = 0, polled_at = 0
      WHERE id = ? AND revision = ? AND state = 'tracking' AND doctor_status = 'merge_ready'`)
      .bind(row.id, row.revision).run();
    if (approval.meta.changes === 1) {
      await telegram(env, 'answerCallbackQuery', {
        callback_query_id: command.callback, text: 'Approved. The Brain will recheck the PR before merging.'
      });
      return true;
    }
  }
  const changed = next && revision === String(row.revision) && await advanceOwnerCase(db, row, next, feedback);
  const reply = changed ? `Case #${row.id}: ${next.replaceAll('_', ' ')}.`
    : 'Case state or review revision changed. Use the latest case message. To approve a fix by text, use FIX #case revision.';
  if (command.callback) await telegram(env, 'answerCallbackQuery', { callback_query_id: command.callback, text: reply });
  else await say(env, actor, reply);
  return true;
}

export async function matchSecret(candidate, secret) {
  if (!candidate || !SECRET.test(candidate)) return false;
  const encoder = new TextEncoder();
  const [left, right] = await Promise.all([secret, candidate].map(value => crypto.subtle.digest('SHA-256', encoder.encode(value))));
  if (typeof crypto.subtle.timingSafeEqual === 'function') return crypto.subtle.timingSafeEqual(left, right);
  const a = new Uint8Array(left), b = new Uint8Array(right);
  return a.reduce((difference, byte, i) => difference | (byte ^ b[i]), 0) === 0;
}

async function intakeWikiLink(body, env) {
  const { page, old, new: target, base_sha: base } = body;
  const normalized = path => path.toLowerCase().replaceAll('_', '-');
  if (typeof page !== 'string' || !WIKI_PATH.test('/' + page)
      || typeof old !== 'string' || !WIKI_PATH.test(old)
      || typeof target !== 'string' || !WIKI_PATH.test(target)
      || old === target || normalized(old) !== normalized(target)
      || typeof base !== 'string' || !SHA.test(base)) {
    return json({ error: 'invalid_scope' }, 400);
  }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([page, old, target])));
  const key = WIKI_PREFIX + Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
  const fix = `Replace Wiki link ${old} with ${target}.`;
  const db = env.DB;
  const result = await db.prepare(`INSERT INTO support_cases
    (intake_key, reporter_id, report, state, review, fix, paths, base_sha, reporter_notice, created_at)
    SELECT ?, ?, ?, 'reviewed', ?, ?, ?, ?, 0, ?
    WHERE EXISTS (SELECT 1 FROM support_cases WHERE intake_key = ?)
      OR (SELECT COUNT(*) FROM support_cases WHERE intake_key LIKE 'wiki-link:%'
          AND state IN ('reviewed', 'approved', 'tracking')) < 5
    ON CONFLICT(intake_key) DO UPDATE SET
      fix = excluded.fix, base_sha = excluded.base_sha,
      revision = revision + CASE WHEN fix = '' THEN 1 ELSE 0 END,
      owner_notice = CASE WHEN fix = '' THEN 1 ELSE owner_notice END,
      doctor_status = '', doctor_reason = '', pr_url = '', merge_head_sha = ''
    WHERE state = 'reviewed' AND (fix = '' OR base_sha <> excluded.base_sha)`)
    .bind(key, env.SUPPORT_OWNER_TELEGRAM_ID, fix,
      `The Brain found a Wiki link on /${page} with no matching tracked page. The proposed link matches a single published Wiki path.`,
      fix, JSON.stringify([page]), base, Math.floor(Date.now() / 1000), key).run();
  if (result.meta.changes === 0 && !await db.prepare('SELECT id FROM support_cases WHERE intake_key = ?').bind(key).first()) {
    return json({ error: 'wiki_queue_full' }, 429);
  }
  return json({ ok: true });
}

async function deliver(env, row) {
  const db = env.DB;
  const prefix = `Case #${row.id}`;
  const escalated = row.state === 'no_fix' && (await db.prepare(
    'SELECT escalated FROM support_website_report_outcomes WHERE case_id = ?'
  ).bind(row.id).first())?.escalated === 1;
  if (row.owner_notice) {
    let message = `${prefix}: ${row.state.replaceAll('_', ' ')}`;
    let keyboard;
    if (row.state === 'submitted') {
      message += `\n\n${row.report}`;
      keyboard = [[button('Look into it', 'look', row), button('Decline', 'decline', row)]];
      if (env.DOCTOR_APPROVALS_ENABLED === 'true' && row.reporter_id === env.SUPPORT_OWNER_TELEGRAM_ID) {
        const mode = await doctorMode(db);
        if (mode.mode === 'manual') keyboard.push([autoModeButton(mode)]);
      }
    }
    if (row.state === 'no_fix') {
      message = `${prefix}: Closed without a fix after two follow-ups.\n\n${row.report}\n\n${row.feedback.slice(0, 1100)}\n\nBrain: ${row.review.slice(0, 700)}`;
      if (escalated) message += `\n\nThree consecutive reports from this player closed without a fix. Bug reporting is paused. They were asked to DM you via GKniftyHEADS. If you approve, send /unblock telegram @username or /unblock telegram ${row.reporter_id}.`;
    }
    if (row.state === 'reviewed') {
      message += ` · review ${row.revision}\n\n${row.review}\n\n/review ${row.id} your follow-up question`;
      if (row.fix) {
        message += `\n\nProposed fix: ${row.fix}\nFiles: ${JSON.parse(row.paths).join(', ')}\nFIX #${row.id} ${row.revision}`;
        keyboard = [[button('Approve fix', 'fix', row), button('Decline', 'decline', row)]];
      } else keyboard = [[button('Decline', 'decline', row)]];
    }
    if (row.doctor_status) message += `\nDoctor: ${row.doctor_status.replaceAll('_', ' ')}`;
    if (row.doctor_reason) message += `\n${row.doctor_reason}`;
    if (row.pr_url) message += `\n${row.pr_url}`;
    if (row.state === 'tracking' && row.doctor_status === 'merge_ready' && SHA.test(row.merge_head_sha)) {
      message += `\nReviewed commit: ${row.merge_head_sha.slice(0, 12)}`;
      keyboard = [[button('Approve merge', 'merge', row)]];
    }
    if (row.state === 'merged') message += `\nAfter the change is live and verified, send /resolved ${row.id}.`;
    let quiet = false;
    if (row.reporter_id === env.SUPPORT_OWNER_TELEGRAM_ID && env.DOCTOR_APPROVALS_ENABLED === 'true') {
      if (['look_requested', 'approved'].includes(row.state)
          || (row.state === 'tracking' && ['queued', 'running', 'pr_opened_waiting_review'].includes(row.doctor_status))) {
        quiet = (await doctorMode(db)).mode === 'auto';
      } else if (row.state === 'merged' && PR.test(row.pr_url || '')) {
        const pr = Number(row.pr_url.split('/').at(-1));
        quiet = !!await db.prepare(`SELECT 1 FROM doctor_merge_approvals WHERE repo=? AND pr_number=?
          AND state='merged' AND standing_mode_revision IS NOT NULL`).bind(WEBSITE_REPO, pr).first();
      }
    }
    if (!quiet) await say(env, env.SUPPORT_OWNER_TELEGRAM_ID, message, keyboard);
    await db.prepare('UPDATE support_cases SET owner_notice = 0 WHERE id = ? AND revision = ?').bind(row.id, row.revision).run();
  }
  if (row.reporter_notice) {
    const websiteReport = row.intake_key.startsWith(WEBSITE_REPORT_PREFIX);
    let receipt = 'Your report was received.';
    if (row.state === 'resolved') receipt = 'The change is live and verified.';
    else if (row.state === 'declined') receipt = websiteReport ? 'Your report was closed without a fix.' : 'Your report was closed.';
    else if (row.state === 'awaiting_reporter') {
      const round = row.reporter_followup_round;
      const question = round === 1
        ? 'Brain couldn’t confirm the issue. What steps reproduce it, and what did you expect to happen?'
        : 'Brain still couldn’t confirm the issue. What device and browser were you using, and what exactly appeared on screen? Include any visible error.';
      receipt = `${question}\n\nSend /bugdetails ${row.id} ${round} followed by your answer. Keep passwords, codes and wallet recovery phrases private.`;
    } else if (row.state === 'no_fix') {
      receipt = 'Brain couldn’t confirm a fix after two follow-ups. Your report was sent to the admin.';
      if (escalated) receipt += ' Three reports closed without a fix. ' + BUG_REPORT_PAUSED;
    }
    else if (websiteReport && row.state === 'reviewed' && !row.fix) {
      receipt = 'Your report was reviewed. A fix hasn’t been confirmed.';
    }
    await say(env, row.reporter_id, `${prefix}: ${receipt}`);
    await db.prepare('UPDATE support_cases SET reporter_notice = 0 WHERE id = ? AND revision = ?').bind(row.id, row.revision).run();
  }
}

async function handleOwnerConsoleAction(db, env, body) {
  if (body?.action === 'create') {
    const report = text(body.details, 1300);
    if (!REQUEST_ID.test(body.request_id ?? '') || !report || report !== body.details.trim()) {
      return json({ error: 'invalid_report' }, 400);
    }
    const who = env.SUPPORT_OWNER_TELEGRAM_ID;
    const row = await intakeReport(db, `${OWNER_CONSOLE_PREFIX}${who}:${body.request_id.toLowerCase()}`, who,
      redact(report), { web: true, owner: true });
    return row ? json({ case_id: row.id }, 202) : json({ error: 'report_rate_limited' }, 429);
  }
  if (!['case', 'look', 'fix'].includes(body?.action) || !ID.test(String(body.id))) {
    return json({ error: 'invalid_case_action' }, 400);
  }
  const row = await find(db, body.id);
  if (!row) return json({ error: 'case_not_found' }, 404);
  const canFix = row.state === 'reviewed' && Boolean(row.fix) && SHA.test(row.base_sha);
  if (body.action === 'case') {
    return json({ case_id: row.id, revision: row.revision, state: row.state, report: row.report,
      proposed_fix: canFix ? row.fix : '', paths: canFix ? JSON.parse(row.paths) : [],
      doctor_status: row.doctor_status, actions: row.state === 'submitted' ? ['look'] : canFix ? ['fix'] : [] });
  }
  const look = body.action === 'look';
  if (!Number.isSafeInteger(body.revision) || body.revision !== row.revision ||
      (look ? row.state !== 'submitted' : !canFix)) return json({ error: 'stale_case' }, 409);
  const next = look ? 'look_requested' : 'approved';
  const changed = await advanceOwnerCase(db, row, next, row.feedback);
  return changed ? json({ case_id: row.id, revision: row.revision + 1, state: next }) : json({ error: 'stale_case' }, 409);
}

export async function handleSupportRequest(request, env) {
  if (new URL(request.url).pathname !== ROUTE) return null;
  if (!config(env)) return json({ error: 'support_unavailable' }, 503);
  const wikiToken = request.headers.get('X-Brain-Wiki-Scan-Token');
  const ownerToken = request.headers.get('X-Brain-Owner-Dispatch-Token');
  const ownerConsole = ownerToken !== null;
  if (ownerConsole && (!SECRET.test(env.BRAIN_OWNER_DISPATCH_TOKEN || '') ||
      env.BRAIN_OWNER_DISPATCH_TOKEN === env.SUPPORT_BRAIN_TOKEN || env.BRAIN_OWNER_DISPATCH_TOKEN === env.BRAIN_WIKI_SCAN_TOKEN ||
      !await matchSecret(ownerToken, env.BRAIN_OWNER_DISPATCH_TOKEN))) return json({ error: 'unauthorized' }, 401);
  const scanner = !ownerConsole && wikiToken !== null && SECRET.test(env.BRAIN_WIKI_SCAN_TOKEN || '')
    && await matchSecret(wikiToken, env.BRAIN_WIKI_SCAN_TOKEN);
  if (!ownerConsole && !scanner && !await matchSecret(request.headers.get('X-Doctor-Support-Token'), env.SUPPORT_BRAIN_TOKEN)) {
    return json({ error: 'unauthorized' }, 401);
  }
  if ((ownerConsole || scanner) && request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const db = env.DB;
  if (request.method === 'GET') {
    await db.prepare(`UPDATE support_cases SET state='look_requested', revision=revision+1, polled_at=0
      WHERE reporter_id=? AND state='submitted' AND ${AUTO_MODE}='auto'`)
      .bind(env.SUPPORT_OWNER_TELEGRAM_ID).run();
    const [work, notices] = await Promise.all([
      db.prepare(`SELECT id, state, revision, approved_revision,
        CASE WHEN state = 'look_requested' THEN report ELSE '' END AS report,
        CASE WHEN state = 'look_requested' THEN feedback ELSE '' END AS feedback,
        CASE WHEN state = 'look_requested' THEN review ELSE '' END AS review,
        fix, paths, base_sha, doctor_status, pr_url, merge_head_sha,
        intake_key LIKE 'wiki-link:%' AS wiki_scan
        FROM support_cases WHERE state IN (${POLL_STATES}) ORDER BY polled_at, id LIMIT 12`).all(),
      db.prepare('SELECT id, revision FROM support_cases WHERE owner_notice = 1 OR reporter_notice = 1 ORDER BY polled_at, id LIMIT 12').all()
    ]);
    return json({ cases: work.results, notices: notices.results });
  }
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  let body;
  try {
    const raw = await request.text();
    if (raw.length > 12_000) return json({ error: 'body_too_large' }, 413);
    body = JSON.parse(raw);
  } catch { return json({ error: 'invalid_body' }, 400); }
  if (ownerConsole) return handleOwnerConsoleAction(db, env, body);
  if (scanner) return body?.action === 'wiki_link'
    ? intakeWikiLink(body, env) : json({ error: 'unauthorized' }, 401);
  if (!ID.test(String(body?.id)) || !ID.test(String(body?.revision))) return json({ error: 'invalid_case' }, 400);
  const row = await find(db, body.id);
  if (!row || row.revision !== Number(body.revision)) return json({ error: 'stale_case' }, 409);
  const now = Date.now();
  await db.prepare('UPDATE support_cases SET polled_at = ? WHERE id = ?').bind(now, row.id).run();
  if (body.action === 'notify') {
    await deliver(env, row);
    return json({ ok: true });
  }
  if (body.action === 'defer') return json({ ok: true });
  if (body.action === 'review' && row.state === 'look_requested' && text(body.review, 1300)) {
    const paths = Array.isArray(body.paths) ? [...new Set(body.paths)] : [];
    const fix = text(body.fix, 700);
    if (paths.length > 5 || !paths.every(supportRepairPath) ||
      (fix ? !SHA.test(body.base_sha || '') || !paths.length : paths.length !== 0)) return json({ error: 'invalid_scope' }, 400);
    if (!fix && row.intake_key.startsWith(WEBSITE_REPORT_PREFIX)) {
      const exhausted = row.reporter_followup_round >= 2;
      const result = await db.prepare(`UPDATE support_cases SET state=?, revision=revision+1,
        review=?, reporter_followup_round=?, reporter_notice=1, owner_notice=?
        WHERE id=? AND revision=? AND state='look_requested'`)
        .bind(exhausted ? 'no_fix' : 'awaiting_reporter', redact(text(body.review, 1300)),
          exhausted ? row.reporter_followup_round : row.reporter_followup_round + 1, Number(exhausted),
          row.id, row.revision).run();
      return result.meta.changes === 1 ? json({ ok: true }) : json({ error: 'stale_case' }, 409);
    }
    // SPARKY submissions ask for investigation. The owner approves the proposed repair separately.
    const standing = Number(Boolean(fix) && row.reporter_id === env.SUPPORT_OWNER_TELEGRAM_ID
      && !row.intake_key.startsWith(OWNER_CONSOLE_PREFIX));
    const result = await db.prepare(`UPDATE support_cases
      SET state = CASE WHEN ? AND ${AUTO_MODE}='auto' THEN 'approved' ELSE 'reviewed' END,
      approved_revision = CASE WHEN ? AND ${AUTO_MODE}='auto' THEN revision+1 ELSE approved_revision END,
      revision = revision + 1, review = ?, fix = ?, paths = ?, base_sha = ?, doctor_status = '',
      doctor_reason = '', pr_url = '', owner_notice = 1
      WHERE id = ? AND revision = ? AND state = 'look_requested'`)
      .bind(standing, standing, text(body.review, 1300), fix, JSON.stringify(paths), fix ? body.base_sha : '', row.id, row.revision).run();
    return result.meta.changes === 1 ? json({ ok: true }) : json({ error: 'stale_case' }, 409);
  }
  if (body.action === 'status' && ['approved', 'tracking'].includes(row.state) && STATUS.has(body.status)
      && (body.pr_url ? PR.test(body.pr_url) : !['merged', 'pr_opened_waiting_review', 'merge_ready'].includes(body.status))
      && (body.status !== 'merge_ready' || (row.state === 'tracking' && row.pr_url === body.pr_url && SHA.test(body.merge_head_sha || '')))) {
    const mergeHead = body.status === 'merge_ready' ? body.merge_head_sha : '';
    if (row.doctor_status === 'merge_approved' && !['merged', 'merge_blocked'].includes(body.status)) {
      return json({ error: 'stale_case' }, 409);
    }
    const reason = redact(text(body.reason, 300));
    if (row.doctor_status === body.status && row.pr_url === (body.pr_url || '') && row.doctor_reason === reason && row.merge_head_sha === mergeHead) return json({ ok: true });
    const next = body.status === 'merged' ? 'merged'
      : ['blocked_needs_human_permission', 'failed_with_reason'].includes(body.status) ? 'reviewed' : 'tracking';
    // A blocked job needs a fresh investigation before any further approval.
    const result = await db.prepare(`UPDATE support_cases SET state = ?, revision = revision + 1, doctor_status = ?, doctor_reason = ?, pr_url = ?, merge_head_sha = ?,
      owner_notice = 1, reporter_notice = CASE WHEN ? THEN 1 ELSE reporter_notice END,
      fix = CASE WHEN ? = 'reviewed' THEN '' ELSE fix END
      WHERE id = ? AND revision = ? AND state = ?`).bind(next, body.status, reason, body.pr_url || '', mergeHead,
      Number(next === 'reviewed' && row.intake_key.startsWith(WEBSITE_REPORT_PREFIX)), next, row.id, row.revision, row.state).run();
    return result.meta.changes === 1 ? json({ ok: true }) : json({ error: 'stale_case' }, 409);
  }
  return json({ error: 'invalid_transition' }, 409);
}
