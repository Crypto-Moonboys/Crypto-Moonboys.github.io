const CREW_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const HANDLE = /^@[A-Za-z][A-Za-z0-9_]{4,31}$/;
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

async function telegram(env, method, parameters = {}) {
  if (!env.TAG_DIGGER_CREW_BOT_TOKEN) throw new Error('Tag Digger crew bot unavailable');
  const response = await fetch('https://api.telegram.org/bot' + env.TAG_DIGGER_CREW_BOT_TOKEN + '/' + method, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(parameters),
    redirect: 'error',
    signal: AbortSignal.timeout(4000),
  }).catch(() => { throw new Error('Telegram crew verification unavailable'); });
  if (response.status === 400 || response.status === 403) return null;
  if (!response.ok) throw new Error('Telegram crew verification unavailable');
  const payload = await response.json();
  return payload.ok ? payload.result : null;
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
             MAX(r.score) AS score
      FROM tag_digger_runs r JOIN telegram_users u USING (telegram_id)
      LEFT JOIN telegram_anticheat_state a USING (telegram_id)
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

export async function handleCrewAction({ env, action, data, session, week, now, json }) {
  const db = env.DB;
  if (env.TAG_DIGGER_CREW_LIMIT) {
    const { success } = await env.TAG_DIGGER_CREW_LIMIT.limit({ key: session.telegram_id });
    if (!success) return json({ error: 'crew_rate_limited' }, 429);
  }
  if (!env.TAG_DIGGER_CREW_BOT_TOKEN) return json({ error: 'crew_bot_unavailable' }, 503);
  if (action === 'crew-setup') {
    const bot = await telegram(env, 'getMe');
    if (!bot?.username || !HANDLE.test('@' + bot.username)) return json({ error: 'crew_bot_unavailable' }, 503);
    return json({ addBotUrl: 'https://t.me/' + bot.username + '?startgroup=tag_digger' });
  }
  if (action === 'crew-register') {
    const chatId = groupReference(data?.group);
    if (!chatId) return json({ error: 'invalid_group' }, 400);
    const [bot, chat] = await Promise.all([telegram(env, 'getMe'), telegram(env, 'getChat', { chat_id: chatId.startsWith('-') ? Number(chatId) : chatId })]);
    if (!bot?.id || !chat || !['group', 'supergroup'].includes(chat.type)) return json({ error: 'group_unavailable' }, 404);
    const [botRole, playerRole] = await Promise.all([
      telegram(env, 'getChatMember', { chat_id: chat.id, user_id: bot.id }),
      telegram(env, 'getChatMember', { chat_id: chat.id, user_id: Number(session.telegram_id) }),
    ]);
    if (!admin(botRole)) return json({ error: 'crew_bot_not_admin' }, 403);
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
  const member = await telegram(env, 'getChatMember', { chat_id: Number(crew.telegram_chat_id), user_id: Number(session.telegram_id) });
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
