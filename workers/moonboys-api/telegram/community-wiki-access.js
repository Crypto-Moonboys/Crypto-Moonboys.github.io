import { checkTelegramGroupMember } from '../telegram-group-membership.js';
import { say, telegram } from './support-cases.js';

const GITHUB_LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const POSITIVE_ID = /^[1-9]\d{0,15}$/;
const SHA = /^[a-f0-9]{40}$/;
const CODE = /^[a-f0-9]{32}$/;
const BOT = 'WIKICOMSBOT';
const nowSeconds = () => Math.floor(Date.now() / 1000);
const isPrNumber = number => Number.isSafeInteger(number) && number > 0;
const wikiRepository = env => {
  const repo = env.COMMUNITY_WIKI_SOURCE_REPOSITORY;
  return typeof repo === 'string' && /^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(repo) ? repo : '';
};
const githubUrl = env => 'https://github.com/' + wikiRepository(env);
const result = (body, status = 200) => Response.json(body, {
  status, headers: { 'Cache-Control': 'no-store' },
});
const changed = response => response.meta.changes === 1;
const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
const digest = async code => hex(new Uint8Array(
  await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code))
));

async function requireMember(env, chatId, telegramId) {
  const membership = await checkTelegramGroupMember(env, telegramId);
  if (membership.ok && membership.member) return true;
  await say(env, chatId, membership.ok
    ? 'Join the GKniftyHEADS Telegram group to use Community Wiki tools.'
    : 'I couldn’t check group membership. Try again in a moment.');
  return false;
}

async function startClaim(env, chatId, actor, login) {
  if (!GITHUB_LOGIN.test(login)) {
    await say(env, chatId, 'To get your own Community Wiki pages, send /wikijoin YourGitHubName here.');
    return;
  }
  if (!await requireMember(env, chatId, actor)) return;

  const now = nowSeconds();
  const code = hex(crypto.getRandomValues(new Uint8Array(16)));
  const db = env.DB;
  const issued = await db.prepare(`INSERT INTO community_wiki_membership_claims
    (telegram_id, github_login, code_hash, issued_at, expires_at)
    VALUES (?, ?, ?, ?, ?) ON CONFLICT (telegram_id) DO UPDATE SET
      github_login = excluded.github_login, code_hash = excluded.code_hash,
      issued_at = excluded.issued_at, expires_at = excluded.expires_at
    WHERE claim_issue IS NULL AND issued_at <= ?`)
    .bind(actor, login, await digest(code), now, now + 1800, now - 15).run();
  if (!changed(issued)) {
    const verified = await db.prepare('SELECT claim_issue FROM community_wiki_membership_claims WHERE telegram_id = ?')
      .bind(actor).first();
    await say(env, chatId, verified?.claim_issue
      ? 'You already linked a GitHub account for the Community Wiki.'
      : 'I just sent a link. Use your most recent link or try again in 15 seconds.');
    return;
  }
  const url = new URL(githubUrl(env) + '/issues/new');
  url.search = new URLSearchParams({ title: 'Community Wiki account link', body: 'wiki-claim ' + code });
  await say(env, chatId, `Submit the prefilled GitHub issue as @${login} within 30 minutes. That proves you own the account and starts setup for your five Wiki pages.`,
    [[{ text: 'Link GitHub and create my pages', url: url.toString() }]]);
}

async function verifyClaim(env, body) {
  const { code, login, issue, github_user_id: githubUserId } = body;
  if (typeof code !== 'string' || !CODE.test(code) || typeof login !== 'string' || !GITHUB_LOGIN.test(login)
    || typeof githubUserId !== 'string' || !POSITIVE_ID.test(githubUserId) || !isPrNumber(issue)) {
    return result({ error: 'invalid_claim' }, 400);
  }
  const hash = await digest(code);
  const now = nowSeconds();
  const db = env.DB;
  const row = await db.prepare(`SELECT telegram_id, claim_issue, github_user_id FROM community_wiki_membership_claims
    WHERE code_hash = ? AND github_login = ? AND (expires_at >= ? OR claim_issue = ?)`)
    .bind(hash, login, now, issue).first();
  if (!row || (row.claim_issue !== null && (row.claim_issue !== issue || row.github_user_id !== githubUserId))) {
    return result({ error: 'invalid_claim' }, 403);
  }

  const membership = await checkTelegramGroupMember(env, row.telegram_id);
  if (!membership.ok) return result({ error: 'membership_unavailable' }, 503);
  if (!membership.member) return result({ error: 'telegram_membership_required' }, 403);

  if (row.claim_issue === issue) return result({ ok: true });
  const update = await db.prepare(`UPDATE OR IGNORE community_wiki_membership_claims
    SET claim_issue = ?, github_user_id = ?
    WHERE code_hash = ? AND expires_at >= ? AND claim_issue IS NULL`)
    .bind(issue, githubUserId, hash, nowSeconds()).run();
  if (changed(update)) return result({ ok: true });
  const retry = await db.prepare(`SELECT 1 AS verified FROM community_wiki_membership_claims
    WHERE code_hash = ? AND claim_issue = ? AND github_user_id = ?`).bind(hash, issue, githubUserId).first();
  return retry ? result({ ok: true }) : result({ error: 'claim_conflict_or_expired' }, 409);
}

async function announce(env, body, kind) {
  const { pr, sha, login } = body;
  if (!isPrNumber(pr) || typeof sha !== 'string' || !SHA.test(sha)
    || typeof login !== 'string' || !GITHUB_LOGIN.test(login)) {
    return result({ error: 'invalid_pull_request' }, 400);
  }
  const db = env.DB;
  const merged = kind === 'merged';
  const destination = merged
    ? { chat_id: env.COMMUNITY_WIKI_COMPLETION_CHAT_ID, topic_id: Number(env.COMMUNITY_WIKI_COMPLETION_TOPIC_ID) }
    : await db.prepare('SELECT chat_id, topic_id FROM community_wiki_review_destination WHERE singleton = 1').first();
  if (merged && (!destination.chat_id || !isPrNumber(destination.topic_id))) {
    return result({ error: 'completion_topic_not_configured' }, 503);
  }
  if (!destination) return result({ error: 'review_topic_not_configured' }, 503);

  const now = nowSeconds();
  const receipt = db.prepare('SELECT sent_at FROM community_wiki_pr_notices WHERE pr_number = ? AND head_sha = ? AND kind = ?').bind(pr, sha, kind);
  const claim = await db.prepare(`INSERT INTO community_wiki_pr_notices (pr_number, head_sha, kind, lease_until)
    VALUES (?, ?, ?, ?) ON CONFLICT (pr_number, head_sha, kind) DO UPDATE SET lease_until = excluded.lease_until
    WHERE sent_at IS NULL AND lease_until <= ?`).bind(pr, sha, kind, now + 30, now).run();
  if (!changed(claim)) {
    return (await receipt.first())?.sent_at
      ? result({ ok: true, duplicate: true }) : result({ error: 'delivery_in_progress' }, 503);
  }

  try {
    await telegram(env, 'sendMessage', {
      chat_id: destination.chat_id,
      ...(destination.topic_id ? { message_thread_id: destination.topic_id } : {}),
      text: merged
        ? `Community Wiki PR #${pr} merged\nGitHub author: ${login}\nQueued for website review.`
        : `Community Wiki PR #${pr}\nGitHub author: ${login}\nRevision: ${sha.slice(0, 12)}`,
      reply_markup: {
        inline_keyboard: [[
          merged
            ? { text: 'View merged PR', url: `${githubUrl(env)}/pull/${pr}` }
            : { text: 'Review changes', url: `${githubUrl(env)}/pull/${pr}/files` },
          { text: 'Report abuse privately', url: `https://t.me/${BOT}?start=wiki_pr_${pr}_${sha.slice(0, 12)}` },
        ]],
      },
    });
  } catch {
    await db.prepare('UPDATE community_wiki_pr_notices SET lease_until = 0 WHERE pr_number = ? AND head_sha = ? AND kind = ? AND lease_until = ?')
      .bind(pr, sha, kind, now + 30).run();
    return result({ error: 'notification_failed' }, 503);
  }
  await db.prepare('UPDATE community_wiki_pr_notices SET sent_at = ? WHERE pr_number = ? AND head_sha = ? AND kind = ?')
    .bind(nowSeconds(), pr, sha, kind).run();
  return result({ ok: true });
}

async function reportAbuse(env, chatId, actor, args) {
  const match = /^([1-9]\d{0,15}) ([a-f0-9]{12}) ([\s\S]+)$/.exec(args);
  if (!match || !isPrNumber(Number(match[1])) || match[3].length > 1000) {
    await say(env, chatId, 'Use the Report abuse button on the review message, then send the command it gives you with a brief reason.');
    return;
  }
  if (!await requireMember(env, chatId, actor)) return;
  const [, prText, prefix, reason] = match;
  const pr = Number(prText);
  const db = env.DB;
  const entries = await db.prepare(`SELECT DISTINCT head_sha FROM community_wiki_pr_notices
    WHERE pr_number = ? AND head_sha GLOB ? AND sent_at IS NOT NULL LIMIT 2`).bind(pr, prefix + '*').all();
  if (entries.results.length !== 1) {
    await say(env, chatId, 'I couldn’t find that review message. Open the latest Review message and use its report button.');
    return;
  }

  const sha = entries.results[0].head_sha;
  const now = nowSeconds();
  const claim = await db.prepare(`INSERT INTO community_wiki_abuse_reports
    (pr_number, head_sha, reporter_id, lease_until)
    SELECT ?, ?, ?, ?
    WHERE NOT EXISTS (SELECT 1 FROM community_wiki_abuse_reports
      WHERE reporter_id = ? AND (sent_at > ? OR lease_until > ?))
    ON CONFLICT (pr_number, head_sha, reporter_id) DO UPDATE SET lease_until = excluded.lease_until
    WHERE sent_at IS NULL AND lease_until <= ?`).bind(pr, sha, actor, now + 30, actor, now - 60, now, now).run();
  if (!changed(claim)) {
    await say(env, chatId, 'You’ve already reported this revision, or sent a report in the last minute.');
    return;
  }

  try {
    await say(env, env.SUPPORT_OWNER_TELEGRAM_ID, `Community Wiki abuse report\n${githubUrl(env)}/pull/${pr}\nRevision: ${sha}\n\n${reason}`);
  } catch {
    await db.prepare('UPDATE community_wiki_abuse_reports SET lease_until = 0 WHERE pr_number = ? AND head_sha = ? AND reporter_id = ? AND lease_until = ?')
      .bind(pr, sha, actor, now + 30).run();
    throw new Error('community_wiki_report_delivery_failed');
  }
  await db.prepare('UPDATE community_wiki_abuse_reports SET sent_at = ? WHERE pr_number = ? AND head_sha = ? AND reporter_id = ?')
    .bind(nowSeconds(), pr, sha, actor).run();
  await say(env, chatId, 'Report sent privately to the Wiki moderator.');
}

export async function handleCommunityWikiUpdate(update, env) {
  const msg = update.message;
  if (typeof msg?.text !== 'string' || msg.from?.is_bot) return false;
  const match = /^\/(wikijoin|wikireviewchannel|wikiabuse|start)(?:@WIKICOMSBOT)?(?:\s+([\s\S]+))?$/i.exec(msg.text.trim());
  if (!match) return false;
  const command = match[1].toLowerCase();
  const args = match[2]?.trim() ?? '';
  const reportLink = /^wiki_pr_([1-9]\d{0,15})_([a-f0-9]{12})$/.exec(args);
  if (command === 'start' && !reportLink && args !== 'community_wiki') return false;
  const actor = String(msg.from?.id ?? '');
  if (!POSITIVE_ID.test(actor) || !wikiRepository(env)) return false;
  if (command === 'wikireviewchannel') {
    if (actor !== env.SUPPORT_OWNER_TELEGRAM_ID || msg.sender_chat
      || !['group', 'supergroup'].includes(msg.chat?.type)) return true;
    const topicId = msg.is_topic_message && isPrNumber(msg.message_thread_id) ? msg.message_thread_id : null;
    await telegram(env, 'sendMessage', {
      chat_id: msg.chat.id,
      ...(topicId ? { message_thread_id: topicId } : {}),
      text: 'Community Wiki pull requests will be posted here. GKniftyHEADS members can link GitHub to get their own five Wiki pages.',
      reply_markup: { inline_keyboard: [[{ text: 'Get my Wiki pages', url: `https://t.me/${BOT}?start=community_wiki` }]] },
    });
    await env.DB.prepare(`INSERT INTO community_wiki_review_destination (singleton, chat_id, topic_id)
      VALUES (1, ?, ?) ON CONFLICT (singleton) DO UPDATE SET chat_id = excluded.chat_id, topic_id = excluded.topic_id`)
      .bind(String(msg.chat.id), topicId).run();
    return true;
  }
  if (msg.chat?.type !== 'private' || String(msg.chat.id) !== actor) return true;
  if (command === 'wikijoin' || (command === 'start' && !reportLink)) {
    await startClaim(env, msg.chat.id, actor, command === 'wikijoin' ? args : '');
  }
  if (command === 'wikiabuse') await reportAbuse(env, msg.chat.id, actor, args);
  if (command === 'start' && reportLink) {
    await say(env, msg.chat.id, `To report this revision, send /wikiabuse ${reportLink[1]} ${reportLink[2]} followed by your reason.`);
  }
  return true;
}

export async function handleCommunityWikiRequest(env, body) {
  if (!wikiRepository(env) || body.repository !== wikiRepository(env)) {
    return result({ error: 'community_wiki_repository_unavailable' }, 403);
  }
  if (body.community_wiki_event === 'verify_membership') return verifyClaim(env, body);
  if (body.community_wiki_event === 'announce_pr') return announce(env, body, 'revision');
  if (body.community_wiki_event === 'announce_merged_pr') return announce(env, body, 'merged');
  return result({ error: 'unknown_community_wiki_event' }, 400);
}
