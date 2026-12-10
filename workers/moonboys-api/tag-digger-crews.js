const CREW_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const HANDLE = /^@[A-Za-z][A-Za-z0-9_]{4,31}$/;
const BOT_TOKEN = /^[0-9]+:[A-Za-z0-9_-]+$/;
const CREW_BOT_USERNAME = 'hodlwars_bot';
let publicBot;

const GROUP_ID = /^-[1-9][0-9]{0,15}$/;

function groupReference(value) {
  if (typeof value !== 'string') return null;
  const reference = value.trim();
  if (GROUP_ID.test(reference) || HANDLE.test(reference)) return reference;
  const privateLink = /^https:\/\/t\.me\/c\/([1-9][0-9]{0,12})\/(?:[0-9]+\/)?[0-9]+\/?$/.exec(reference);
  if (privateLink) return '-100' + privateLink[1];
  const publicLink = /^https:\/\/t\.me\/([A-Za-z][A-Za-z0-9_]{4,31})(?:\/[0-9]+)?\/?$/.exec(reference);
  return publicLink ? '@' + publicLink[1] : null;
}

class CrewBotError extends Error {
  constructor(code, diagnostic, method) {
    super(code);
    this.diagnostic = diagnostic;
    this.method = method;
  }
}

async function telegram(token, method, parameters = {}) {
  const identity = method === 'getMe';
  let response;
  try {
    response = await fetch('https://api.telegram.org/bot' + token + '/' + method, {
      ...(identity ? { method: 'GET' } : {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parameters),
      }),
      redirect: 'manual',
      signal: AbortSignal.timeout(identity ? 8000 : 4500),
    });
  } catch (error) {
    // Never expose a provider exception that may include the token in a URL.
    const timeout = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    throw new CrewBotError('crew_telegram_unavailable', timeout ? 'transport_timeout' : 'transport_unavailable', method);
  }
  if ([401, 404].includes(response.status) || (identity && response.status === 400)) {
    throw new CrewBotError('crew_bot_credentials', 'bot_token_rejected', method);
  }
  if (response.status === 400 || response.status === 403) return null;
  if (!response.ok) {
    throw new CrewBotError('crew_telegram_unavailable', 'telegram_http_' + response.status, method);
  }
  const payload = await response.json().catch(() => null);
  if (payload?.ok !== true || !payload.result) {
    throw new CrewBotError('crew_telegram_unavailable', 'telegram_response_invalid', method);
  }
  return payload.result;
}

function isCrewBot(user, botId) {
  return user?.id === botId && user.is_bot === true &&
    user.username?.toLowerCase() === CREW_BOT_USERNAME;
}

function admin(member) {
  return member?.status === 'administrator' || member?.status === 'creator';
}

function isMember(member) {
  return admin(member) || member?.status === 'member' || (member?.status === 'restricted' && member.is_member === true);
}

export async function readCrewBoard(db, start, crewId) {
  if (crewId && !CREW_ID.test(crewId)) return null;
  if (crewId) {
    const crew = await db.prepare('SELECT id, name FROM tag_digger_crews WHERE id = ?').bind(crewId).first();
    if (!crew) return null;
    const { results } = await db.prepare(`
      SELECT COALESCE(NULLIF(u.username, ''), NULLIF(u.first_name, ''), 'Telegram player') AS player,
             MAX(r.score) AS score, c.name AS crewName
      FROM tag_digger_runs r JOIN telegram_users u USING (telegram_id)
      LEFT JOIN telegram_anticheat_state a USING (telegram_id)
      LEFT JOIN tag_digger_crew_choices choice ON choice.telegram_id = r.telegram_id
      LEFT JOIN tag_digger_crews c ON c.id = choice.crew_id
      WHERE r.crew_id = ? AND r.submitted_at >= ? AND COALESCE(a.is_blocked, 0) = 0
      GROUP BY r.telegram_id ORDER BY score DESC, r.telegram_id LIMIT 20
    `).bind(crewId, start).all();
    return { crew, entries: results };
  }
  const { results } = await db.prepare(`
    WITH best AS (
      SELECT r.crew_id, MAX(r.score) AS score
      FROM tag_digger_runs r LEFT JOIN telegram_anticheat_state a USING (telegram_id)
      WHERE r.crew_id IS NOT NULL AND r.submitted_at >= ? AND COALESCE(a.is_blocked, 0) = 0
      GROUP BY r.crew_id, r.telegram_id
    )
    SELECT c.id, c.name, SUM(best.score) AS score, COUNT(best.score) AS players
    FROM best JOIN tag_digger_crews c ON c.id = best.crew_id
    GROUP BY c.id ORDER BY score DESC, c.id LIMIT 20
  `).bind(start).all();
  return { entries: results };
}

export async function handleCrewAction({ env, action, data, session, request, week, now, json }) {
  const token = env.TAG_DIGGER_CREW_BOT_TOKEN?.trim();
  if (!token) return json({ error: 'crew_bot_unavailable' }, 503);
  const botId = Number(token.split(':', 1)[0]);
  if (!BOT_TOKEN.test(token) || !Number.isSafeInteger(botId) || botId <= 0) {
    return json({ error: 'crew_bot_credentials', diagnostic: 'invalid_bot_token_format' }, 503);
  }
  const setup = action === 'crew-setup';
  if (setup && publicBot?.token === token && publicBot.expiresAt > now) return json(publicBot.data);
  try {
    if (env.TAG_DIGGER_CREW_LIMIT) {
      const key = setup ? 'setup:' + (request.headers.get('CF-Connecting-IP') || 'unknown') : session.telegram_id;
      const { success } = await env.TAG_DIGGER_CREW_LIMIT.limit({ key });
      if (!success) return json({ error: 'crew_rate_limited' }, 429);
    }
    if (setup) {
      const bot = await telegram(token, 'getMe');
      if (!isCrewBot(bot, botId)) {
        throw new CrewBotError('crew_bot_credentials', 'unexpected_bot', 'getMe');
      }
      if (bot.can_join_groups === false) return json({ error: 'crew_bot_groups_disabled' }, 503);
      const info = { addBotUrl: 'https://t.me/' + bot.username + '?startgroup=tag_digger' };
      publicBot = { token, data: info, expiresAt: now + 300 };
      return json(info);
    }
    return await mutateCrew({ db: env.DB, token, botId, action, data, session, week, now, json });
  } catch (error) {
    if (error instanceof CrewBotError) {
      console.warn('tag_digger_crew_telegram_failure', { action, method: error.method, diagnostic: error.diagnostic });
      return json({ error: error.message, diagnostic: error.diagnostic }, 503);
    }
    throw error;
  }
}

async function mutateCrew({ db, token, botId, action, data, session, week, now, json }) {
  if (action === 'crew-register') {
    const chatId = groupReference(data?.group);
    if (!chatId) return json({ error: 'invalid_group' }, 400);
    const chat = await telegram(token, 'getChat', { chat_id: chatId.startsWith('-') ? Number(chatId) : chatId });
    if (!chat || !['group', 'supergroup'].includes(chat.type)) return json({ error: 'group_unavailable' }, 404);
    const [botRole, playerRole] = await Promise.all([
      telegram(token, 'getChatMember', { chat_id: chat.id, user_id: botId }),
      telegram(token, 'getChatMember', { chat_id: chat.id, user_id: Number(session.telegram_id) }),
    ]);
    if (botRole?.user && !isCrewBot(botRole.user, botId)) {
      throw new CrewBotError('crew_bot_credentials', 'unexpected_bot', 'getChatMember');
    }
    if (!botRole?.user || !admin(botRole)) return json({ error: 'crew_bot_not_admin' }, 403);
    if (!admin(playerRole)) return json({ error: 'crew_admin_required' }, 403);
    const crew = await db.prepare(`
      INSERT INTO tag_digger_crews (id, telegram_chat_id, name) VALUES (?, ?, ?)
      ON CONFLICT (telegram_chat_id) DO UPDATE SET name = excluded.name
      RETURNING id, name
    `).bind(crypto.randomUUID(), String(chat.id), chat.title.trim().slice(0, 128)).first();
    return json({ crew });
  }

  if (typeof data?.crewId !== 'string' || !CREW_ID.test(data.crewId)) return json({ error: 'crew_not_found' }, 404);
  const crew = await db.prepare('SELECT id, name, telegram_chat_id FROM tag_digger_crews WHERE id = ?').bind(data.crewId).first();
  if (!crew) return json({ error: 'crew_not_found' }, 404);
  const existing = await db.prepare('SELECT crew_id, chosen_at FROM tag_digger_crew_choices WHERE telegram_id = ?')
    .bind(session.telegram_id).first();
  if (existing?.crew_id === crew.id) return json({ crew: { id: crew.id, name: crew.name } });
  if (existing && existing.chosen_at >= week) return json({ error: 'crew_locked' }, 409);
  const member = await telegram(token, 'getChatMember', { chat_id: Number(crew.telegram_chat_id), user_id: Number(session.telegram_id) });
  if (!isMember(member)) return json({ error: 'crew_membership_required' }, 403);
  const choice = await db.prepare(`
    INSERT INTO tag_digger_crew_choices (telegram_id, crew_id, chosen_at)
    SELECT ?, ?, ? WHERE NOT EXISTS (
      SELECT 1 FROM tag_digger_runs
      WHERE telegram_id = ? AND submitted_at >= ? AND crew_id <> ?
    )
    ON CONFLICT (telegram_id) DO UPDATE SET crew_id = excluded.crew_id, chosen_at = excluded.chosen_at
    WHERE tag_digger_crew_choices.chosen_at < ? OR tag_digger_crew_choices.crew_id = excluded.crew_id
    RETURNING crew_id
  `).bind(session.telegram_id, crew.id, now, session.telegram_id, week, crew.id, week).first();
  if (!choice) return json({ error: 'crew_locked' }, 409);
  return json({ crew: { id: crew.id, name: crew.name } });
}
