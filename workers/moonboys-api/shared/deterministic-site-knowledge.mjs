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
    // X distinguishes published identities such as HODL X Warriors.
    if ((word.length < 2 && !/^[x\d]$/.test(word)) || seen.has(word)) continue;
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
  const namedPath = namedKnowledgePath(question);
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
  if (/\b(?:compare|versus|vs|difference between|different from|differ)\b/.test(value)) return 'compare';
  if (/^how many\b/.test(value)) return 'count';
  if (/^how much\b/.test(value) || /\b(?:price|cost|fee|fare)\b/.test(value)) return 'price';
  if (/^(?:where|which page|how do i find|where can i find)\b/.test(value)) return 'where';
  if (/^(?:list|name|which|what are)\b/.test(value)) return 'list';
  if (/^(?:how|can i|could i|what do i do|steps?\b)\b/.test(value)) return 'how';
  if (/^(?:when|what (?:year|date|time))\b/.test(value)) return 'when';
  if (/^(?:who|whose)\b/.test(value)) return 'who';
  return 'what';
}

export function namedKnowledgePath(question) {
  return String(question).match(/(?:^|[\s(])(?:https:\/\/(?:www\.)?cryptomoonboys\.com)?(\/(?:[\w.~-]+\/)*(?:[\w.~-]+\.(?:html|md|json|csv))?)(?=$|[?#\s),.!])/i)?.[1];
}

function comparisonSubjects(question) {
  const value = knowledgeNormal(question);
  return value.match(/^(?:please )?(?:compare|(?:what (?:is|s) the )?difference between) (.+?) (?:and|with|to|versus|vs) (.+)$/)?.slice(1) ??
    value.match(/^how (?:do|does) (.+?) (?:and (.+?) differ|differ from (.+))$/)?.slice(1).filter(Boolean) ??
    value.match(/^(.+?) (?:versus|vs) (.+)$/)?.slice(1) ?? [];
}

function subjectKey(value) {
  return knowledgeTerms(value).join('');
}

function sourceNames(source) {
  const parts = source.path.replace(/\/index\.html$/i, '/').split('/').filter(Boolean);
  const slug = parts.at(-1)?.replace(/\.[a-z]+$/i, '').replaceAll('-', ' ');
  const names = [source.title, slug, ...textList(source.aliases, 30)].filter(Boolean);
  // Character profiles use both a harbor-qualified name and the short name
  // used in the story. Only derive these aliases for the owning harbor page.
  if (source.path.startsWith('/wiki/harbor-') && /^harbor \w+$/i.test(slug ?? '')) {
    names.push(slug.slice('harbor '.length));
  }
  return names;
}

export function matchesKnowledgeSubject(source, subject) {
  const key = subjectKey(subject);
  return !!key && sourceNames(source).some(name => subjectKey(name) === key);
}

export function mentionsKnowledgeSubject(catalog, question) {
  const normalized = ' ' + knowledgeNormal(question) + ' ';
  return catalog.some(source => sourceNames(source).some(name => {
    const words = knowledgeNormal(name).replace(/^the /, '');
    // Ignore short labels and generic navigation titles, which also occur in open chat.
    return words.length >= 5 && (words.includes(' ') || source.path.startsWith('/wiki/')) &&
      !/^(?:about|home|search|wiki|games|community|story|help|contact|market|computer|welcome|information)$/.test(words) &&
      normalized.includes(' ' + words + ' ');
  }));
}

const QUESTION_FILLER = /\b(?:many|much|exactly|actually|currently|latest|now|there|take place|look like|different|differ|write a summary of|give me a summary of|summari[sz]e)\b/g;
const MONTH_NAME = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DAY_MONTH = `(?:${MONTH_NAME} \\d{1,2}|\\d{1,2} ${MONTH_NAME})\\b`;
const ISO_DATE = '\\d{4}-\\d{2}-\\d{2}\\b';
const STATED_YEAR = '\\d{4}\\b(?![./:-]\\d)';
const DATE_INTRO = '\\b(?:in|on|by|since|before|after|as of|scheduled for) ';
const TIME_EVIDENCE = {
  year: new RegExp(`${DATE_INTRO}(?:${ISO_DATE}|${DAY_MONTH},? ${STATED_YEAR}|(?:the year )?${STATED_YEAR})`, 'i'),
  date: new RegExp(`${DATE_INTRO}(?:${ISO_DATE}|${DAY_MONTH})`, 'i'),
  time: /\b(?:at|by|after|before) (?:\d{1,2}:\d{2}|\d{1,2} ?[ap]\.?m|midnight|noon)\b/i,
};
const STATED_PRICE = /\b(?:costs?|priced at|charge[sd]?|(?:price|fee|fare) (?:is|was|of))\s+(?:[$£€]\s*\d+(?:[.,]\d+)*|\d+(?:[.,]\d+)*\s*(?:WAX|USD|GBP|EUR|dollars?|pounds?|credits?|coins?)\b)|\b(?:is|are|was|were) (?:free(?: of charge| to play)?|without (?:a )?charge)\b/i;
const COUNT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const COMPLETE_COUNT = /\b(all|(?:a )?total of|there (?:are|were)|has|have|had|contains?|lists?|features?|comprises?|counts?|is home to|consists? of) (?:exactly )?(\d{1,9}(?:,\d{3})*|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?=[a-z])/gi;
const FACT_CLAUSE_BREAK = /;|,\s*and\s+|,?\s+(?:but|while|whereas|although|even though)\s+/i;

function completeCounts(clause, nouns, acceptsRosterContext) {
  return [...clause.matchAll(COMPLETE_COUNT)].flatMap(match => {
    const [, marker, number] = match;
    const words = knowledgeNormal(clause.slice(match.index + match[0].length)).split(' ');
    if (!nouns.every((noun, index) => stemToken(words[index] ?? '') === noun)) return [];
    // A bare total may use its owning roster for the setting. A qualified
    // subgroup, such as "all three roamers aboard", needs its own scope.
    const qualifier = words[nouns.length] ?? '';
    if (/^(?:aboard|assigned|of|that|who|with)$/.test(qualifier)) return [];
    if (acceptsRosterContext && (marker.toLowerCase() !== 'all' || /^(?:at|from|in|on)$/.test(qualifier))) return [];
    const count = /^\d/.test(number) ? Number(number.replace(/,/g, '')) : COUNT_WORDS.indexOf(number.toLowerCase());
    return Number.isSafeInteger(count) && count >= 0 ? [count] : [];
  });
}

export function describeKnowledgeQuestion(question, previous = []) {
  const intent = detectKnowledgeIntent(question);
  const path = namedKnowledgePath(question);
  const value = knowledgeNormal(question);
  const offset = path ? question.indexOf(path, question.includes('://') ? question.indexOf('://') + 3 : 0) : -1;
  const document = !!path && /^(?:what does|what is (?:on|in)|explain|summari[sz]e|describe|tell me about)\s*$/i.test(
    question.slice(0, offset).replace(/https:\/\/(?:www\.)?cryptomoonboys\.com$/i, '').trim(),
  ) && /^(?:\s*[?.!]?\s*|\s+(?:say|about)\s*[?.!]?\s*)$/i.test(question.slice(offset + path.length).replace(/^[?#]\S+/, ''));
  const shortFollowUp = /^(?:why|how so|tell me more(?: about (?:him|her|it|them))?)$/.test(value);
  const pronounQuestion = /^(?:(?:(?:what|who|where|when|why|how) )?(?:is|are|was|were|did|do|does|can|could|will|would) (?:he|she|it|they)\b|(?:what|who|where) (?:is|are|was|were) (?:his|her|its|their)\b)/.test(value);
  const followUp = shortFollowUp || pronounQuestion;
  const context = followUp ? previous.at(-1) : '';
  const request = path ? question.slice(0, offset) + ' ' + question.slice(offset + path.length) : question;
  let wanted = knowledgeTerms(knowledgeNormal(request).replace(QUESTION_FILLER, ' '));
  const timeDetail = intent === 'when' ? value.match(/^what (year|date|time)\b/)?.[1] : undefined;
  if (timeDetail) wanted = wanted.filter(word => word !== timeDetail);
  if (intent === 'price') wanted = wanted.filter(word => !['cost', 'price', 'fee', 'fare'].includes(word));
  if (context) wanted = [...new Set([...knowledgeTerms(context), ...(shortFollowUp ? [] : wanted)])];
  const subjects = intent === 'compare' ? comparisonSubjects(question) : [];
  const nounPhrase = intent === 'count' ? value.match(/^how many (.+?)(?= (?:are|were|do|does|did|can|roam|appear|live|exist|in|on|at|take)\b|$)/)?.[1] : '';
  let nouns = knowledgeTerms(nounPhrase);
  if (intent === 'count' && /\bwaterfront\b/.test(value) && /^(?:npc|character)s?$/.test(nouns.join(' '))) {
    nouns = ['roamer'];
    wanted = wanted.filter(word => !/^(?:npcs?|character|roam)$/.test(word));
  } else {
    wanted = wanted.filter(word => !nouns.includes(word));
  }
  const role = /^what do(?:es)? .+ do(?: (?:for work|for a living|here|on the waterfront))?$/.test(value);
  const contact = /\b(?:phone number|telephone|email address)\b/.test(value);
  const game = value.match(/^where (?:can|do|could) (?:i|we) play (?:the )?(.+)$/)?.[1];
  return { intent, path, document, followUp, wanted, nouns, subjects, role, contact, game, request, timeDetail };
}

function sentenceCandidates(text) {
  const lines = String(text ?? '').split(/\n+/).map(line => line.replace(/^\s{0,3}(?:#{1,6}|[-*+] |\d+\. )/u, '')
    .replace(/\[([^\]]+)]\([^)]+\)/g, '$1').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(line => line.length >= 25 && !EDITORIAL_REFERENCE.test(line) && !UNPUBLISHED_OUTCOME.test(line));
  return lines.flatMap((line, lineIndex) => line.split(/(?<=[.!?])\s+/u)
    .map(sentence => ({ sentence: sentence.trim(), lineIndex })).filter(({ sentence }) =>
      sentence.length >= 18 && sentence.length <= 620 && !/^(?:read|see also|related pages?|in this article|start with)\b/i.test(sentence)));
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
  const query = options.query ?? describeKnowledgeQuestion(question, previous);
  const { intent, path, document, followUp, nouns, subjects, role, contact, timeDetail } = query;
  const timeEvidence = intent === 'when' ? (timeDetail ? [TIME_EVIDENCE[timeDetail]] : Object.values(TIME_EVIDENCE)) : [];
  const side = subjects.findIndex(subject => matchesKnowledgeSubject(source, subject));
  if ((intent === 'compare' && side < 0) || (path && path !== source.path)) return [];
  const names = sourceNames(source).map(name => knowledgeTerms(name).join(' ')).filter(Boolean);
  if (side >= 0) names.push(knowledgeTerms(subjects[side]).join(' '));
  const questionWords = knowledgeNormal(query.request).replace(QUESTION_FILLER, ' ');
  const harborAlias = !path && source.path.startsWith('/wiki/harbor-') &&
    names.find(name => name.startsWith('harbor ') && (' ' + questionWords + ' ').includes(' ' + name + ' '));
  const wanted = side >= 0 ? [] : harborAlias
    ? knowledgeTerms((' ' + questionWords + ' ').replace(' ' + harborAlias + ' ', ' ')) : query.wanted;
  const requiresName = side >= 0 || !!harborAlias;
  const allowOverviewFallback = options.overview === true;
  const summary = document || allowOverviewFallback;
  const fields = sourceFields(source);
  const titleTokens = fields.titleTokens;
  const rosterScope = intent === 'count' && nouns.every(noun => titleTokens.includes(noun))
    ? new Set([...titleTokens, ...fields.aliasTokens, ...knowledgeTerms(source.description)]) : null;
  const titlePhrase = knowledgeNormal(source.title).replace(/^the /, '').replace(/ crypto moonboys(?: wiki)?$/, '');
  const candidates = sentenceCandidates(text).flatMap(({ sentence, lineIndex }) => {
    const plain = knowledgeNormal(sentence);
    const tokens = knowledgeTerms(sentence, 100);
    const exact = new Set(tokens);
    if (source.sections?.some(section => knowledgeNormal(section.title) === plain) || sentence.includes(' · ')) return [];
    const named = requiresName && names.some(name => (' ' + tokens.join(' ') + ' ').includes(' ' + name + ' '));
    if (requiresName && !named) return [];
    const counts = [];
    if (intent === 'count' || intent === 'when' || intent === 'price') {
      let verified = false;
      for (const clause of sentence.split(FACT_CLAUSE_BREAK)) {
        const clauseWords = knowledgeTerms(clause, 100);
        const clauseTerms = new Set(clauseWords);
        const owner = !requiresName || names.some(name => (' ' + clauseWords.join(' ') + ' ').includes(' ' + name + ' '));
        const scoped = wanted.every(word => clauseTerms.has(word));
        if (!owner) continue;
        if (intent === 'count' && nouns.length &&
            (scoped || (rosterScope && wanted.every(word => clauseTerms.has(word) || rosterScope.has(word))))) {
          counts.push(...completeCounts(clause, nouns, !scoped));
        }
        if (intent === 'when' && scoped && wanted.length && timeEvidence.some(pattern => pattern.test(clause))) verified = true;
        if (intent === 'price' && scoped && wanted.length && STATED_PRICE.test(clause)) verified = true;
      }
      if (intent === 'count' ? !counts.length : !verified) return [];
    }
    if (role && !/\b(?:works? as|serves? as|job is|duties include|responsible for|earns? (?:a living|money) by)\b/i.test(sentence)) return [];
    if (contact && !/(?:\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b|(?:\+?\d[\d ()-]{7,}\d)|\b(?:no|does not have a) (?:phone number|telephone|email address)\b)/i.test(sentence)) return [];
    if ((intent === 'how' || intent === 'where') && !INTENT_CUES[intent].test(sentence)) return [];
    if (/^(?:why|how so)\b/i.test(question) && !/\b(?:because|since|so that|in order to)\b/i.test(sentence)) return [];
    const coverage = wanted.filter(word => exact.has(word) || rosterScope?.has(word)).length;
    if (!summary && ((!wanted.length && !named && intent !== 'count') || coverage !== wanted.length)) return [];
    if (summary && !/[.!?]$/.test(sentence)) return [];
    if (followUp && !wanted.length && !summary) return [];
    let score = coverage * 6;
    const titleMatch = titleTokens.reduce((sum, word) => sum + bestTokenSimilarity(word, tokens), 0);
    score += Math.min(12, titleMatch * 2.5);
    const compactSentence = knowledgeNormal(sentence).replace(/\s+/g, '');
    if (titlePhrase.length >= 6 && compactSentence.includes(titlePhrase.replace(/\s+/g, ''))) score += 10;
    if (INTENT_CUES[intent]?.test(sentence)) score += 4;
    if (summary || intent === 'who' || intent === 'what') score += Math.max(0, 8 - lineIndex * 0.35);
    if (side >= 0) {
      // A name or cross-reference by itself makes for a poor comparison.
      if (/\b(?:is the name|takes its name|shares its name)\b/i.test(sentence)) return [];
      score += Math.min(12, tokens.length) + Math.max(0, 6 - lineIndex * 0.3);
    }
    if (side >= 0 && subjects.some((subject, index) => index !== side && plain.includes(knowledgeNormal(subject)))) score -= 12;
    return [{ sentence, score, lineIndex, source, side, counts }];
  });

  candidates.sort((left, right) => right.score - left.score || left.lineIndex - right.lineIndex);
  // Keep a conflicting count visible to the composer even if the same
  // repeated figure would otherwise occupy every top-ranked slot.
  if (intent === 'count' && candidates.length) {
    const best = candidates[0];
    const alternative = candidates.find(candidate => candidate.counts.some(count => !best.counts.includes(count)));
    return alternative ? [best, alternative] : [best];
  }
  return candidates.slice(0, 4);
}

function evidenceKey(sentence) {
  return knowledgeNormal(sentence).replace(/\b(?:the|a|an|and|of|to|in|is|are)\b/g, '').replace(/\s+/g, ' ').trim();
}

function selectEvidence(groups, intent) {
  const ranked = groups.flat().sort((left, right) => right.score - left.score || left.source.path.localeCompare(right.source.path));
  if (intent === 'compare') {
    const first = ranked.find(candidate => candidate.side === 0);
    const second = ranked.find(candidate => candidate.side === 1 && candidate.source.path !== first?.source.path);
    return first && second ? [first, second] : [];
  }
  if (intent === 'count') {
    return new Set(ranked.flatMap(candidate => candidate.counts)).size === 1 ? ranked.slice(0, 1) : [];
  }
  if (intent === 'when' || intent === 'price') return ranked.slice(0, 1);
  const selected = [];
  const seen = [];
  const perSource = new Map();
  const preferredPath = groups.find(group => group.length)?.[0]?.source.path;
  for (const candidate of ranked) {
    const key = evidenceKey(candidate.sentence);
    if (seen.some(previous => previous.includes(key) || key.includes(previous))) continue;
    const used = perSource.get(candidate.source.path) ?? 0;
    if (used >= 2) continue;
    if (['who', 'what', 'how', 'where'].includes(intent) && preferredPath && candidate.source.path !== preferredPath) continue;
    selected.push(candidate);
    seen.push(key);
    perSource.set(candidate.source.path, used + 1);
    if (selected.length >= (intent === 'list' ? 3 : 2)) break;
  }
  return selected;
}

export function composeKnowledgeReply(opening, groups, intent, { inlineSource = true } = {}) {
  const selected = selectEvidence(groups, intent);
  if (!selected.length || (intent === 'compare' && new Set(selected.map(item => item.source.path)).size < 2)) return null;
  let evidence;
  if (intent === 'compare') {
    evidence = selected.map(item => `${item.source.title}: ${item.sentence}`).join(' ');
  } else if (inlineSource && selected.length === 1) {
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
