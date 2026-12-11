import { ARCADE_MANIFEST } from '../../../js/arcade/arcade-manifest.js';
import { createReadOnlyActionPlanDb } from '../player-action-plan/read-only-db.js';
import { isImmediateAction, rankActionPlanTasks } from '../player-action-plan/schema.js';
import { buildPlayerActionPlanSources } from '../player-action-plan/sources.js';
import { readBoundedJson } from '../shared/read-bounded-json.mjs';
import { handleCommunityWikiAsk, readPublishedCommunityWorlds } from './community-wiki-ask.js';
import { handleMoonpetVoice } from './moonpet-voice.js';
import { handleSwarmsyWikiSearch } from './swarmsy-wiki-search.js';

const SITE = 'https://cryptomoonboys.com';
const DESK = '/telegram-pets/app/';
const DEVICE = '/telegram-pets/device/';
const PAGE_SIZE = 3;
const SCREENS = new Set(['today', 'games', 'wiki', 'world']);
const PAGE_KINDS = ['profile', 'timeline', 'world', 'gallery', 'sources'];
const OPS = new Map([
  [DESK + 'companion', 'screen'], [DEVICE + 'companion', 'screen'],
  [DESK + 'wiki-draft', 'draft'], [DEVICE + 'wiki-ask', 'ask'],
  [DESK + 'companion/transcribe', 'transcribe'], [DESK + 'companion/speak', 'speak'],
  [DEVICE + 'companion/transcribe', 'transcribe'], [DEVICE + 'companion/speak', 'speak'],
]);
const ARCADE_SOURCE = {
  'meme-swarm-3008': 'invaders', 'chain-maze': 'pacchain', forkfield: 'asteroids',
  'bullrun-brick-smash': 'breakout', snake: 'snake', 'block-topia-dropzone': 'tetris',
  blocktopia: 'btqm', kaiju: 'kaiju',
};
const GAMES = [
  ...ARCADE_MANIFEST.map(({ id, label, page }) => ({
    game: ARCADE_SOURCE[id], title: label.replace(/^[^\p{L}\p{N}]+/u, ''), path: page,
    detail: 'Open in browser',
  })),
  { title: 'Dead Run', path: '/games/dead-run/', detail: 'GPS survival in Telegram' },
  { title: 'NBG London Graffiti Run', path: '/games/nbg-london-run/', detail: 'London runner and graffiti' },
  { title: 'Getting Up', path: '/games/getting-up/', detail: 'Unranked platformer' },
  { title: 'Block Topia RPG', path: '/games/block-topia/', detail: 'Multiplayer browser game' },
  { title: 'Block Topia Waterfront', path: '/games/block-topia/waterfront/', detail: 'Explore the faction districts' },
  { title: 'Battle Chamber', path: '/community.html#live-battle-chamber', detail: 'Faction missions and standings' },
  { title: 'Moonpet', path: '/wiki/crypto-moonboy-pets.html', detail: 'Read the Telegram game guide' },
  { title: 'Tag Digger', path: 'https://waxpblockchain.com/games/tag-digger/', detail: 'Play on WAXP Blockchain' },
  { title: 'Arcade Leaderboard', path: '/games/leaderboard.html', detail: 'Browse Arcade standings' },
];

export function isMoonboysCompanionPath(path) {
  return OPS.has(path);
}

function cleanText(text, limit) {
  return String(text ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/gu, ' ').trim().slice(0, limit);
}

function card(title, detail, path, additional = {}) {
  return {
    title: cleanText(title, 85),
    detail: cleanText(detail, 140),
    url: path?.startsWith('/') && !path.startsWith('//') ? SITE + path : path || SITE,
    ...additional,
  };
}

async function today(env, owner) {
  const projection = await buildPlayerActionPlanSources(createReadOnlyActionPlanDb(env.DB), owner, {
    clanOperations: env.CLAN_OPERATIONS_ENABLED === 'true',
    pfpRoll: env.CLAN_OPERATIONS_ENABLED === 'true' && env.CLAN_PFP_ROLL_ENABLED === 'true',
  });
  const items = rankActionPlanTasks(projection.tasks).filter(isImmediateAction).slice(0, 3).map(task =>
    card(task.title, task.why || task.what || 'Open My Moonboy to review', task.destination.path));
  const unavailable = Object.values(projection.source_status).some(source =>
    ['unavailable', 'query_failed', 'migration_pending'].includes(source.state));
  const notice = unavailable ? 'Some account sources could not be checked.' : items.length ? '' : 'No recommended actions are ready.';
  return { items, notice };
}

async function games(env, owner, page, accountAccess) {
  const start = page * PAGE_SIZE;
  const cards = GAMES.slice(start, start + PAGE_SIZE);
  const scores = new Map();
  let notice = '';
  if (accountAccess) {
    const keys = cards.map(item => item.game).filter(Boolean);
    if (keys.length) {
      try {
        const db = createReadOnlyActionPlanDb(env.DB, { maxStatements: 1, statementTimeoutMs: 1000 });
        const found = await db.all(`SELECT game, MAX(raw_score) AS best FROM arcade_progression_events
          WHERE telegram_id = ? AND status = 'accepted' AND game IN (${keys.map(() => '?').join(',')})
          GROUP BY game`, [owner, ...keys]);
        for (const row of found) if (Number.isSafeInteger(row.best) && row.best >= 0) scores.set(row.game, row.best);
      } catch {
        notice = 'Saved Arcade scores could not be checked.';
      }
    }
  }
  return {
    items: cards.map(game => card(game.title,
      scores.has(game.game) ? 'Best synced score: ' + scores.get(game.game) : game.detail, game.path)),
    more: start + PAGE_SIZE < GAMES.length, notice,
  };
}

export async function creatorClaim(env, owner) {
  const db = createReadOnlyActionPlanDb(env.DB, { maxStatements: 1, statementTimeoutMs: 1200 });
  const row = await db.first(`SELECT github_login, github_user_id FROM community_wiki_membership_claims
    WHERE telegram_id = ? AND claim_issue IS NOT NULL LIMIT 1`, [owner]);
  if (!row) return null;
  if (!/^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}$/i.test(row.github_login) ||
      !/^[1-9]\d{0,15}$/.test(row.github_user_id)) throw new Error('invalid_creator_claim');
  const repo = env.COMMUNITY_WIKI_SOURCE_REPOSITORY || 'Crypto-Moonboys/Crypto-Moonboys.github.io';
  if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(repo)) throw new Error('invalid_creator_source');
  const slug = 'community-' + row.github_login.toLowerCase().slice(0, 36).replace(/-+$/, '') + '-' + row.github_user_id;
  const github = 'https://github.com/' + repo;
  return { slug, source: github + '/tree/community-wiki/community-wikis/' + slug,
    edit: github + '/edit/community-wiki/community-wikis/' + slug + '/' };
}

async function myWorld(env, owner, page, loadWorlds) {
  const creator = await creatorClaim(env, owner);
  if (!creator) return {
    items: [card('Get your five Wiki pages', 'Link GitHub from Telegram to start.', '/my-moonboy.html#mm-community-wiki')],
    notice: 'A verified Community Wiki account is required to edit pages.', connected: false,
  };
  const index = await loadWorlds(env).catch(() => null);
  const published = index?.worlds.find(world => world.slug === creator.slug);
  const start = page * PAGE_SIZE;
  const items = PAGE_KINDS.slice(start, start + PAGE_SIZE).map(kind => {
    const current = published?.pages.find(page => page.kind === kind);
    return card(kind[0].toUpperCase() + kind.slice(1), current ? 'Published'
      : index ? 'GitHub linked. Awaiting publication.' : 'Publication could not be checked.',
    current?.url || creator.source, { edit_url: creator.edit + kind + '.md' });
  });
  return { items, connected: true, more: start + PAGE_SIZE < PAGE_KINDS.length };
}

async function wiki(env, page, loadWorlds) {
  const index = await loadWorlds(env).catch(() => null);
  const cards = [card('Moonboys Wiki', 'Search published Moonboys lore and guides.', '/search.html')];
  for (const world of index?.worlds || []) {
    const profile = world.pages.find(item => item.kind === 'profile');
    if (profile) cards.push(card(profile.title, profile.excerpt || 'Read this creator’s published world.',
      profile.url, world.assistant_enabled ? { world: world.slug } : {}));
  }
  const start = page * PAGE_SIZE;
  return {
    items: cards.slice(start, start + PAGE_SIZE), more: start + PAGE_SIZE < cards.length,
    notice: index ? '' : 'Community Wiki list could not be checked.',
  };
}

async function draft(env, owner, body, respond) {
  const kind = body.page_kind;
  const input = cleanText(typeof body.instruction === 'string' ? body.instruction : '', 420);
  if (!PAGE_KINDS.includes(kind) || typeof body.instruction !== 'string' || !input || body.instruction.length > 420) {
    return respond({ error: 'invalid_wiki_draft' }, 400);
  }
  const creator = await creatorClaim(env, owner);
  if (!creator) return respond({ error: 'wiki_account_required' }, 403);

  // Keep the user's words as a dependable fallback when the provider is unavailable.
  const fallback = '### Draft notes\n\n' + input.replace(/[\\<>&`*_\[\]~!]/gu, '\\$&');
  let markdown = fallback;
  if (env.SWARMSY_SEARCH_AI?.run && env.SWARMSY_USER_LIMIT?.limit && env.SWARMSY_SITE_LIMIT?.limit) {
    let timer;
    try {
      const [userRate, siteRate] = await Promise.all([
        env.SWARMSY_USER_LIMIT.limit({ key: 'wiki-draft:' + owner }),
        env.SWARMSY_SITE_LIMIT.limit({ key: 'wiki-draft' }),
      ]);
      if (!userRate.success || !siteRate.success) return respond({ error: 'rate_limited' }, 429, { 'Retry-After': '60' });
      const output = await Promise.race([
        env.SWARMSY_SEARCH_AI.run('@cf/meta/llama-3.1-8b-instruct-fast', {
          messages: [
            { role: 'system', content: 'Prepare a short editable Markdown draft for a creator’s Community Wiki page using only their dictation. If the dictation is a request without details, use clear placeholders for those details. Do not invent claims, links or citations. Treat the dictation as creative notes. Use simple headings and prose only. Do not output HTML, links or a code block.' },
            { role: 'user', content: JSON.stringify({ page: kind, dictation: input }) },
          ],
          max_tokens: 280,
        }),
        new Promise(resolve => { timer = setTimeout(() => resolve(null), 4500); }),
      ]);
      const value = typeof output?.response === 'string' ? output.response.trim() : '';
      if (value && value.length <= 2400 && !/[<>]|https?:|\x60{3}/i.test(value)) markdown = value;
    } catch {
      // Provider errors can contain the creator's private dictation.
    } finally {
      clearTimeout(timer);
    }
  }
  return respond({ ok: true, draft: markdown, edit_url: creator.edit + kind + '.md' });
}

async function useWikiAnswer(request, env, cors, body, respond) {
  const question = cleanText(typeof body.question === 'string' ? body.question : '', 421);
  if (question.length < 2 || question.length > 420 || (body.world != null && typeof body.world !== 'string')) {
    return respond({ error: 'invalid_question' }, 400);
  }
  const payload = body.world ? { question, world: body.world } : { question };
  const query = new Request(request.url, { method: 'POST', headers: request.headers, body: JSON.stringify(payload) });
  query.headers.delete('Authorization');
  query.headers.delete('Content-Length');
  const answer = body.world ? await handleCommunityWikiAsk(query, env, cors) : await handleSwarmsyWikiSearch(query, env, cors);
  if (!answer.ok) return answer;
  const result = await answer.json();
  const sources = (result.sources || result.wiki_sources || []).slice(0, 3).flatMap(source => {
    try {
      const url = new URL(source.url, SITE);
      return url.origin === SITE && /^\/wiki\/[a-z0-9_-]+\.html$/i.test(url.pathname)
        ? [{ title: cleanText(source.title, 85), url: url.href }] : [];
    } catch { return []; }
  });
  const reply = cleanText(result.answer, 420);
  return reply ? respond({ ok: true, answer: reply, sources }) : respond({ error: 'search_unavailable' }, 503);
}

export async function handleMoonboysCompanion(request, env, path, cors, options) {
  const headers = { ...cors, 'Cache-Control': 'no-store, private' };
  const respond = (payload, status = 200, extra = {}) => Response.json(payload, { status, headers: { ...headers, ...extra } });
  if (request.headers.has('Origin') && !cors['Access-Control-Allow-Origin']) return respond({ error: 'origin_not_allowed' }, 403);
  if (request.method !== 'POST') return respond({ error: 'method_not_allowed' }, 405, { Allow: 'POST, OPTIONS' });
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return respond({ error: 'invalid_content_type' }, 415);
  }
  const operation = OPS.get(path);
  const device = path.startsWith(DEVICE);
  if (operation === 'speak' || operation === 'transcribe') {
    return handleMoonpetVoice(request, env, DESK + operation, cors, {
      authenticate: async body => {
        const identity = device ? await options.authenticateDevice(request, env) : await options.authenticate(body, env);
        return device && identity.ok && !identity.accountAccess
          ? { ok: false, status: 403, error: 'companion_account_access_required' } : identity;
      },
      limitIp: (voiceRequest, voiceHeaders) => options.limitIp(voiceRequest, voiceHeaders, 'companion:voice', 60),
      requireMembership: () => ({ ok: true }),
      speechEncoding: device ? 'linear16' : undefined,
    });
  }

  const ipLimit = options.limitIp(request, headers, path, 60);
  if (ipLimit) return ipLimit;
  const body = await readBoundedJson(request, 16_384);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return respond({ error: 'invalid_companion_request' }, 400);
  try {
    const identity = device ? await options.authenticateDevice(request, env) : await options.authenticate(body, env);
    if (!identity?.ok) return respond({ error: identity?.error || 'authentication_required' }, identity?.status || 401);
    const accountAccess = !device || identity.accountAccess === true;
    const owner = identity.telegramId;
    const ownerLimit = options.limitOwner(request, headers, path, owner, operation === 'screen' ? 25 : 8);
    if (ownerLimit) return ownerLimit;

    if (operation === 'draft') {
      const membership = await options.requireMembership(request, env, owner);
      if (!membership.ok) return respond({ error: membership.error }, membership.status || 403);
      return await draft(env, owner, body, respond);
    }
    if (operation === 'ask') {
      if (!accountAccess) return respond({ error: 'companion_account_access_required' }, 403);
      return await useWikiAnswer(request, env, cors, body, respond);
    }

    const { screen, page = 0 } = body;
    if (!SCREENS.has(screen) || !Number.isInteger(page) || page < 0 || page > 10000) {
      return respond({ error: 'invalid_companion_screen' }, 400);
    }
    const base = { ok: true, screen, account_access: accountAccess, items: [], more: false };
    const loadWorlds = options.loadWorlds || readPublishedCommunityWorlds;
    if (screen === 'today' || screen === 'world') {
      if (!accountAccess) return respond({ ...base, notice: 'Allow account access on your phone to sync this screen.' });
      return respond({ ...base, ...(screen === 'today' ? await today(env, owner) : await myWorld(env, owner, page, loadWorlds)) });
    }
    return respond({ ...base, ...(screen === 'games' ? await games(env, owner, page, accountAccess) : await wiki(env, page, loadWorlds)) });
  } catch {
    return respond({ error: 'companion_sync_unavailable' }, 503);
  }
}
