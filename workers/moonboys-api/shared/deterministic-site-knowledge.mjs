import { publicDocument, EDITORIAL_REFERENCE, UNPUBLISHED_OUTCOME } from './published-lore-text.mjs';

export const DETERMINISTIC_KNOWLEDGE_PATH = '/js/waterfront-deterministic-knowledge.json';

const STOP_WORDS = new Set(`
  a an and are as at be been being but by can could did do does for from had has have he her here him
  i if in into is it its me my of on or our she than that the their them then there they this to was
  were what when where which who why how will with would you your about explain please tell show say says
  find list name compare difference versus vs crypto moonboy moonboys cryptomoonboy cryptomoonboys
  wiki universe lore http https www com html md json csv
`.trim().split(/\s+/));

const TOKEN_ALIASES = new Map([
  ['bares', 'bears'], ['bull', 'bulls'], ['bear', 'bears'], ['clan', 'faction'], ['clans', 'factions'],
  ['crew', 'faction'], ['crews', 'factions'], ['stories', 'lore'], ['story', 'lore'], ['history', 'lore'],
  ['locate', 'find'], ['located', 'find'], ['whereabouts', 'find'], ['begin', 'start'], ['started', 'start'],
  ['joining', 'join'], ['joined', 'join'], ['member', 'join'], ['versus', 'compare'], ['difference', 'compare'],
  ['different', 'compare'], ['games', 'game'], ['playing', 'play'], ['characters', 'character'],
]);

export function knowledgeNormal(value) {
  return String(value ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
}

function stemToken(word) {
  const aliased = TOKEN_ALIASES.get(word) ?? word;
  if (aliased.length > 5 && aliased.endsWith('ies')) return aliased.slice(0, -3) + 'y';
  if (aliased.length > 5 && aliased.endsWith('ing')) return aliased.slice(0, -3);
  if (aliased.length > 4 && aliased.endsWith('ed')) return aliased.slice(0, -2);
  if (aliased.length > 4 && aliased.endsWith('s') && !aliased.endsWith('ss')) return aliased.slice(0, -1);
  return aliased;
}

export function knowledgeTerms(value, limit = 32) {
  const result = [];
  const seen = new Set();
  for (const raw of knowledgeNormal(value).split(' ')) {
    if (!raw || STOP_WORDS.has(raw)) continue;
    const word = stemToken(raw);
    if ((word.length < 2 && !/^\d$/.test(word)) || seen.has(word)) continue;
    seen.add(word);
    result.push(word);
    if (result.length >= limit) break;
  }
  return result;
}

function editDistanceWithin(left, right, maximum) {
  if (Math.abs(left.length - right.length) > maximum) return maximum + 1;
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row++) {
    const current = [row];
    let rowMinimum = row;
    for (let column = 1; column <= right.length; column++) {
      current[column] = Math.min(
        current[column - 1] + 1,
        previous[column] + 1,
        previous[column - 1] + (left[row - 1] === right[column - 1] ? 0 : 1),
      );
      rowMinimum = Math.min(rowMinimum, current[column]);
    }
    if (rowMinimum > maximum) return maximum + 1;
    previous = current;
  }
  return previous[right.length];
}

function tokenSimilarity(left, right) {
  if (left === right) return 1;
  if (left.length >= 5 && right.length >= 5 && (left.startsWith(right) || right.startsWith(left))) return 0.84;
  const maximum = Math.min(left.length, right.length) >= 8 ? 2 : 1;
  return Math.min(left.length, right.length) >= 4 && editDistanceWithin(left, right, maximum) <= maximum ? 0.72 : 0;
}

function bestTokenSimilarity(word, candidates) {
  let best = 0;
  for (const candidate of candidates) {
    best = Math.max(best, tokenSimilarity(word, candidate));
    if (best === 1) break;
  }
  return best;
}

function textList(value, limit = 80) {
  if (value instanceof Set) return [...value].slice(0, limit);
  if (!Array.isArray(value)) return [];
  return value.flatMap(item => typeof item === 'string' ? [item] : typeof item?.title === 'string' ? [item.title] : []).slice(0, limit);
}

function sourceFields(source) {
  const title = String(source?.title ?? '').slice(0, 180);
  const pathTitle = String(source?.path ?? '').split('/').at(-1)?.replace(/\.(?:html|md)$/i, '').replaceAll('-', ' ') ?? '';
  const aliases = textList(source?.aliases, 30);
  const tags = textList(source?.tags, 80);
  const headings = textList(source?.sections?.map(section => section?.title), 80);
  const about = [source?.about, source?.description, ...aliases, ...tags, ...textList(source?.keywords, 160)].filter(Boolean).join(' ');
  return {
    titleText: knowledgeNormal(title + ' ' + pathTitle),
    titleTokens: knowledgeTerms(title + ' ' + pathTitle, 40),
    aliasText: aliases.map(knowledgeNormal).filter(Boolean),
    aliasTokens: knowledgeTerms(aliases.join(' '), 100),
    headingTokens: knowledgeTerms(headings.join(' '), 120),
    aboutTokens: knowledgeTerms(about, 160),
  };
}

export function validateKnowledgePack(value) {
  if (value?.schema_version !== 1 || !Array.isArray(value.records) || value.records.length < 1 || value.records.length > 2000) {
    throw new Error('deterministic_knowledge_invalid');
  }
  const seen = new Set();
  for (const record of value.records) {
    if (typeof record?.path !== 'string' || !publicDocument(record.path) || record.path.length > 240 || seen.has(record.path) ||
        typeof record.title !== 'string' || !record.title || record.title.length > 180 ||
        typeof record.description !== 'string' || record.description.length > 900 ||
        typeof record.category !== 'string' || record.category.length > 80 ||
        !Number.isInteger(record.authority) || record.authority < 0 || record.authority > 10 ||
        !Array.isArray(record.aliases) || record.aliases.length > 40 || !record.aliases.every(item => typeof item === 'string' && item.length <= 160) ||
        !Array.isArray(record.tags) || record.tags.length > 100 || !record.tags.every(item => typeof item === 'string' && item.length <= 120) ||
        !Array.isArray(record.sections) || record.sections.length > 100 || !record.sections.every(section =>
          typeof section?.title === 'string' && section.title.length <= 180 && typeof section.id === 'string' && section.id.length <= 180)) {
      throw new Error('deterministic_knowledge_invalid');
    }
    if (EDITORIAL_REFERENCE.test(record.path) || EDITORIAL_REFERENCE.test(record.title)) throw new Error('deterministic_knowledge_private');
    seen.add(record.path);
  }
  return value.records;
}

export function parseKnowledgePack(raw) {
  try {
    return validateKnowledgePack(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function enrichKnowledgeCatalog(catalog, records = []) {
  const metadata = new Map(records.map(record => [record.path, record]));
  return catalog.map(source => {
    const record = metadata.get(source.path);
    if (!record) return source;
    return {
      ...source,
      description: record.description,
      aliases: record.aliases,
      tags: record.tags,
      sections: record.sections,
      authority: Math.max(Number(source.authority) || 0, Number(record.authority) || 0),
    };
  });
}

export function rankKnowledgeSources(catalog, question, previous = [], limit = 6) {
  const namedPath = String(question).match(/(?:^|\s)(?:https:\/\/cryptomoonboys\.com)?(\/[\w./~-]+(?:\.html|\.md|\.json|\.csv|\/))(?=$|[?#\s),.!])/i)?.[1];
  const wanted = knowledgeTerms(question, 28);
  const context = knowledgeTerms(previous.join(' '), 20).filter(word => !wanted.includes(word));
  const normalizedQuestion = knowledgeNormal(question)
    .replace(/^(?:(?:tell me|show me) about|(?:what|who|where) (?:is|are)|explain|describe) (?:the )?/, '')
    .replace(/^(?:compare|difference between) (?:the )?/, '');
  const normalizedSubject = knowledgeTerms(normalizedQuestion, 24).join(' ');
  const compactQuestion = normalizedQuestion.replace(/\s+/g, '');
  const intent = detectKnowledgeIntent(question);
  const ranked = [];

  for (const source of catalog) {
    const fields = sourceFields(source);
    let score = namedPath === source.path ? 1200 : 0;
    let matches = 0;
    let contextMatches = 0;
    for (const word of wanted) {
      const title = bestTokenSimilarity(word, fields.titleTokens);
      const alias = bestTokenSimilarity(word, fields.aliasTokens);
      const heading = bestTokenSimilarity(word, fields.headingTokens);
      const about = bestTokenSimilarity(word, fields.aboutTokens);
      const contribution = Math.max(title * 14, alias * 12, heading * 8, about * 4);
      if (contribution >= 2.8) matches++;
      score += contribution;
    }
    score += Math.min(16, context.reduce((sum, word) => {
      const contribution = Math.max(
        bestTokenSimilarity(word, fields.titleTokens) * 5,
        bestTokenSimilarity(word, fields.aliasTokens) * 4,
        bestTokenSimilarity(word, fields.aboutTokens) * 2,
      );
      if (contribution >= 2) contextMatches++;
      return sum + contribution;
    }, 0));
    const titleCore = knowledgeNormal(source.title).replace(/^the /, '').replace(/ crypto moonboys(?: wiki)?$/, '');
    if (normalizedSubject && knowledgeTerms(titleCore, 24).join(' ') === normalizedSubject) score += 80;
    else if (titleCore.length >= 6 && compactQuestion.includes(titleCore.replace(/\s+/g, ''))) score += 64;
    else if (fields.titleText && (` ${fields.titleText} `).includes(` ${normalizedQuestion} `)) score += 24;
    if (normalizedSubject && fields.aliasText.some(alias => knowledgeTerms(alias.replace(/^the /, ''), 24).join(' ') === normalizedSubject)) score += 72;
    else if (fields.aliasText.some(alias => alias.length >= 6 && compactQuestion.includes(alias.replace(/^the /, '').replace(/\s+/g, '')))) score += 58;
    else if (fields.aliasText.some(alias => alias && (` ${alias} `).includes(` ${normalizedQuestion} `))) score += 28;
    if ((intent === 'how' || intent === 'where') && !String(source.path).startsWith('/wiki/')) score += 8;
    if (intent === 'how' && /(?:^|\/)how-to(?:-|\.|\/)/.test(String(source.path))) score += 10;
    score += Math.min(5, Number(source.authority) || 0);
    const minimumMatches = wanted.length >= 4 ? 2 : 1;
    const groundedByQuestion = wanted.length > 0 && matches >= minimumMatches && score >= 8;
    const groundedByContext = wanted.length === 0 && contextMatches > 0 && score >= 6;
    if (namedPath === source.path || groundedByQuestion || groundedByContext) {
      ranked.push({ source, score, matches: matches + contextMatches });
    }
  }

  ranked.sort((left, right) => right.score - left.score || right.matches - left.matches ||
    (Number(right.source.authority) || 0) - (Number(left.source.authority) || 0) || left.source.path.localeCompare(right.source.path));
  return ranked.slice(0, limit).map(({ source }) => source);
}

export function detectKnowledgeIntent(question) {
  const value = knowledgeNormal(question);
  if (/\b(?:compare|versus|vs|difference between|different from)\b/.test(value)) return 'compare';
  if (/^(?:list|name|which|what are)\b/.test(value) || /\bhow many\b/.test(value)) return 'list';
  if (/^(?:where|which page|how do i find|where can i find)\b/.test(value)) return 'where';
  if (/^(?:how|can i|could i|what do i do|steps?\b)\b/.test(value)) return 'how';
  if (/^(?:when|what year|what date)\b/.test(value)) return 'when';
  if (/^(?:who|whose)\b/.test(value)) return 'who';
  return 'what';
}

function sentenceCandidates(text) {
  const lines = String(text ?? '').split(/\n+/).map(line => line.replace(/^\s{0,3}(?:#{1,6}|[-*+] |\d+\. )/u, '')
    .replace(/\[([^\]]+)]\([^)]+\)/g, '$1').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(line => line.length >= 25 && !EDITORIAL_REFERENCE.test(line) && !UNPUBLISHED_OUTCOME.test(line));
  return lines.flatMap((line, lineIndex) => (line.match(/[^.!?]+[.!?]+|[^.!?]+$/g) ?? [line])
    .map(sentence => ({ sentence: sentence.trim(), lineIndex })).filter(({ sentence }) => sentence.length >= 35 && sentence.length <= 620));
}

const INTENT_CUES = {
  who: /\b(?:is|are|was|were|leads?|leader|founded|created|represents?|known as)\b/i,
  where: /\b(?:at|in|inside|on|near|under|route|page|open|located|find)\b/i,
  how: /\b(?:use|open|choose|join|start|select|click|must|can|requires?|works?|through|by)\b/i,
  when: /\b(?:\d{4}|before|after|during|year|date|daily|weekly|utc)\b/i,
  list: /(?:,|\band\b|\binclude[sd]?\b|\bconsists?\b)/i,
  compare: /\b(?:different|distinct|not|unlike|while|whereas|separate)\b/i,
  what: /\b(?:is|are|means?|describes?|refers? to)\b/i,
};

export function extractKnowledgeEvidence(source, text, question, previous = [], options = {}) {
  const intent = detectKnowledgeIntent(question);
  const wanted = knowledgeTerms([question, ...previous.slice(-2)].join(' '), 36);
  const allowOverviewFallback = options.overview === true && wanted.length === 0;
  const fields = sourceFields(source);
  const titleTokens = fields.titleTokens;
  const titlePhrase = knowledgeNormal(source.title).replace(/^the /, '').replace(/ crypto moonboys(?: wiki)?$/, '');
  const candidates = sentenceCandidates(text).map(({ sentence, lineIndex }) => {
    const tokens = knowledgeTerms(sentence, 100);
    let matched = 0;
    let score = 0;
    for (const word of wanted) {
      const similarity = bestTokenSimilarity(word, tokens);
      if (similarity >= 0.7) matched++;
      score += similarity * 6;
    }
    const titleMatch = titleTokens.reduce((sum, word) => sum + bestTokenSimilarity(word, tokens), 0);
    score += Math.min(12, titleMatch * 2.5);
    const compactSentence = knowledgeNormal(sentence).replace(/\s+/g, '');
    if (titlePhrase.length >= 6 && compactSentence.includes(titlePhrase.replace(/\s+/g, ''))) score += 10;
    if (INTENT_CUES[intent]?.test(sentence)) score += 4;
    if (intent === 'who' || intent === 'what') score += Math.max(0, 8 - lineIndex * 0.35);
    if (source.sections?.some(section => knowledgeNormal(section.title) === knowledgeNormal(sentence))) score -= 10;
    return { sentence, score, matched, lineIndex, source, intent };
  }).filter(item => (allowOverviewFallback || item.matched >= (wanted.length >= 5 ? 2 : 1)) && item.score >= 8);

  candidates.sort((left, right) => right.score - left.score || left.lineIndex - right.lineIndex);
  return candidates.slice(0, 4);
}

function evidenceKey(sentence) {
  return knowledgeNormal(sentence).replace(/\b(?:the|a|an|and|of|to|in|is|are)\b/g, '').replace(/\s+/g, ' ').trim();
}

function selectEvidence(groups, intent) {
  const ranked = groups.flat().sort((left, right) => right.score - left.score || left.source.path.localeCompare(right.source.path));
  if (intent === 'compare') {
    const compared = [];
    const paths = new Set();
    for (const group of groups) {
      const candidate = [...group].sort((left, right) => right.score - left.score || left.lineIndex - right.lineIndex)[0];
      if (!candidate || paths.has(candidate.source.path)) continue;
      paths.add(candidate.source.path);
      compared.push(candidate);
      if (compared.length === 2) break;
    }
    return compared;
  }
  const selected = [];
  const seen = [];
  const perSource = new Map();
  const preferredPath = groups.find(group => group.length)?.[0]?.source.path;
  for (const candidate of ranked) {
    const key = evidenceKey(candidate.sentence);
    if (seen.some(previous => previous.includes(key) || key.includes(previous))) continue;
    const used = perSource.get(candidate.source.path) ?? 0;
    if (used >= (intent === 'compare' ? 1 : 2)) continue;
    if (['who', 'what', 'how', 'where', 'when'].includes(intent) && preferredPath && candidate.source.path !== preferredPath) continue;
    if (intent === 'compare' && selected.length && selected.every(item => item.source.path === candidate.source.path)) continue;
    selected.push(candidate);
    seen.push(key);
    perSource.set(candidate.source.path, used + 1);
    if (selected.length >= (intent === 'compare' || intent === 'list' ? 3 : 2)) break;
  }
  return selected;
}

export function composeKnowledgeReply(opening, groups, intent) {
  const selected = selectEvidence(groups, intent);
  if (!selected.length || (intent === 'compare' && new Set(selected.map(item => item.source.path)).size < 2)) return null;
  let evidence;
  if (intent === 'compare') {
    evidence = selected.map(item => `${item.source.title}: ${item.sentence}`).join(' ');
  } else if (selected.length === 1) {
    evidence = `${selected[0].source.title} records this: ${selected[0].sentence}`;
  } else {
    evidence = selected.map(item => item.sentence).join(' ');
  }
  const reply = `${opening} ${evidence}`.replace(/\s+/g, ' ').trim();
  if (reply.length > 900) return null;
  const sources = [];
  const paths = new Set();
  for (const item of selected) {
    if (paths.has(item.source.path)) continue;
    paths.add(item.source.path);
    sources.push({ path: item.source.path, title: item.source.title });
  }
  return { ok: true, reply, sources, local: true };
}
