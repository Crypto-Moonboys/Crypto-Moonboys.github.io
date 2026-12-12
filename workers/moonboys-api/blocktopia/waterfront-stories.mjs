import { LEADERS } from '../../../js/waterfront-faction-identities.mjs';

export const STORY_TICK = 15 * 60_000;
const DAY = 96;
const MAX_BEATS = 24;
const MAX_RECENT = 24;
const MEMORY_DEPTH = 12;

const duties = {
  patrol: 'Keep the roads open and record disturbances',
  machinery: 'Respond to dock callouts and maintain the street equipment',
  docks: 'Track work shifts and cargo handovers',
  art: 'Check the condition and credits of work on the seawall',
  streets: 'Carry news between their regular stops',
  lookout: 'Watch for changes offshore',
};

const roamerDuties = {
  patrol: 'police-robot police-car police-bike samurai captain riot-cop',
  machinery: 'electric-blue electric-green allcity-bulls-mech blockstars-mech blockchain-furies-mech graffpunks-mech hodl-mech hard-fork-rockers-mech moongirls-mech nomad-bears-block-mech no-ball-games-mech graffiti-kings-mech gregz-robot-chef graffiti-kings-crowned-robot sticker-bot',
  docks: 'sailor-bear burglar-bear camo-bear gentleman-bear',
  art: 'graff-bear charlie-buster bone-idol-ink delicious-again-peter dude-got-game wax-builder',
  streets: 'boombox jamaican-bear posh-bear st-patricks-bear straight-outta-ghetto-bear shamrock-cat basketball-cat red-mask-cat gk-niftyhead joker higher-purpose mypetspace-mascot wuffi wuffi-companion laughing-rat bratty muscle-mascot',
  lookout: 'gold-winged-eyeball purple-winged-eyeball',
};

const actorsByFaction = Object.fromEntries(Object.entries(LEADERS).map(([faction, leader], index) =>
  [faction, { id: 'leader:' + index, name: leader.character, duty: leader.agenda }]));
const factionByActor = new Map(Object.entries(actorsByFaction).map(([faction, { id }]) => [id, faction]));
const id = faction => actorsByFaction[faction].id;
const jimmy = id('rugpull-miners');
const joe = id('nomad-bears');
const zarah = id('crypto-moongirls');
const eddie = id('graffpunks');
const jack = id('all-city-bulls');
const nobby = id('hard-fork-rockers');
const danny = id('blockchain-furies');
const chada = id('crypto-stoned-boys');
const teddy = id('blockstars');
const willingnessToSettle = {
  [jimmy]: 0.01, [joe]: 0.08, [zarah]: 0.07, [eddie]: -0.06, [jack]: -0.04,
  [nobby]: 0.04, [danny]: 0.09, [chada]: 0.03, [teddy]: 0.06,
};

export const STORY_ROSTER = Object.fromEntries([
  ...Object.values(actorsByFaction).map(actor => [actor.id, actor]),
  ...Object.entries(roamerDuties).flatMap(([role, actors]) => actors.split(' ').map(slug =>
    ['roamer:' + slug, { name: slug.split('-').map(word => word[0].toUpperCase() + word.slice(1)).join(' '), duty: duties[role], role }])),
  ...['crew:0', 'crew:1'].map((actor, index) => [actor, { name: 'Harbor crew ' + (index + 1), duty: 'Record arrivals and late handovers', role: 'docks' }]),
  ...[0, 1, 2].map(index => ['artist:' + index, { name: 'Seawall painter ' + (index + 1), duty: duties.art, role: 'art' }]),
  ...[0, 4, 3, 7].map(model => ['freight:' + model, { name: 'Freight robot ' + model, duty: duties.docks, role: 'docks' }]),
  ...[3, 4, 5, 6, 7].map((_, index) => ['patrol:' + index, { name: 'Island patrol ' + (index + 1), duty: duties.patrol, role: 'patrol' }]),
]);

const stories = [
  {
    key: 'missing-crate', title: 'The Missing Ninth Berth Crate', subject: 'crate', role: 'docks',
    action: 'crate-ledger', checkNote: 'The crews checked the ledger at a visitor’s request.',
    checkDispute: 'The ledger shows what happened. We still disagree on who should finish the handover.',
    lead: jimmy, partner: joe, inspector: zarah, alternate: jack,
    places: [
      { name: 'Ninth Berth approach', x: 22, y: 9 },
      { name: 'Lighthouse entrance', x: 21, y: 12 },
      { name: 'Upper landing', x: 34, y: 10 },
    ],
    opening: 'Someone signed the cargo sheet. The crate still isn’t here.',
    causes: ['A handover entry put it on the wrong shift.', 'A second crew moved it out of the rain without logging it.', 'A porter held it back while waiting on unpaid wages.'],
  },
  {
    key: 'wall-credit', title: 'The Name Under the Paint', subject: 'wall credit', role: 'art',
    action: 'wall-credit-photo', checkNote: 'The crews checked the earlier photograph and credit record at a visitor’s request.',
    checkDispute: 'The credit record shows what happened. We still disagree on how to put the credit back.',
    lead: eddie, partner: teddy, inspector: chada, alternate: danny,
    places: [
      { name: 'Seawall mural viewpoint', x: 22, y: 10 },
      { name: 'Arrival street', x: 22, y: 14 },
      { name: 'Middle dock lane', x: 22, y: 11 },
    ],
    opening: 'Someone painted over a name on the wall. I want to know whose it was.',
    causes: ['The original credit was still legible in a photograph.', 'The crew worked from an older credit list.', 'A painter removed their own name before the handover.'],
  },
  {
    key: 'late-lamp', title: 'The Watch Lamp Went Dark', subject: 'lamp', role: 'machinery',
    action: 'lamp-handover', checkNote: 'The crews checked the spare lamp and shift notes at a visitor’s request.',
    checkDispute: 'The shift notes show what happened. We still disagree on who should handle the next watch.',
    lead: nobby, partner: danny, inspector: jack, alternate: zarah,
    places: [
      { name: 'South Point crossing approach', x: 36, y: 24 },
      { name: 'East Common bridge approach', x: 44, y: 19 },
      { name: 'East Shore crossing approach', x: 45, y: 24 },
    ],
    opening: 'The watch lamp went out before handover. The next shift still needs a way across.',
    causes: ['The spare lamp was logged at the wrong bench.', 'A crew borrowed the spare to light a blocked path.', 'The handover sheet never reached the next shift.'],
  },
];

const name = actor => STORY_ROSTER[actor].name;
const report = (actor, text) => ({ actor, text });

export function newWaterfrontStories(now, seed) {
  const tick = Math.floor(now / STORY_TICK);
  return { seed, tick, nextStory: 1, nextEvent: 1, spawnAt: tick, history: [], active: [],
    recent: [], memories: {}, relationships: {} };
}

function random(world) {
  world.seed = (Math.imul(world.seed, 1664525) + 1013904223) >>> 0;
  return world.seed / 0x100000000;
}

function choose(world, list) {
  return list[Math.floor(random(world) * list.length)];
}

function relationship(world, left, right) {
  return world.relationships[[left, right].sort().join('/')] ?? 0;
}

function relate(world, left, right, change) {
  const key = [left, right].sort().join('/');
  world.relationships[key] = Math.max(-8, Math.min(8, relationship(world, left, right) + change));
}

function available(world, actor, tick, except) {
  return !world.active.some(story => story !== except && story.scene?.endsAt > tick &&
    story.scene.lines.some(line => line.actor === actor));
}

function remember(world, actor, event, belief) {
  const memory = world.memories[actor] ?? { recent: [], summaries: {} };
  memory.recent = [...memory.recent, { event: event.id, story: event.story, tick: event.tick, ...belief }].slice(-MEMORY_DEPTH);
  if (belief.kind === 'witnessed' && event.outcome) {
    // Keep each actor's latest significant outcome by premise, plus durable relationship totals.
    memory.summaries[event.premise] = { event: event.id, tick: event.tick, outcome: event.outcome };
  }
  world.memories[actor] = memory;
}

function publish(world, journal, story, tick, kind, lines, { publicText, place, beliefs = {}, outcome } = {}) {
  const definition = stories[story.template];
  const event = { id: world.nextEvent++, story: story.id, premise: definition.key, related: story.related ?? null, tick, kind,
    place: place?.name ?? null, participants: lines.map(line => line.actor), lines, beliefs, outcome: outcome ?? null };
  if (publicText) {
    event.public = {
      id: event.id, at: tick * STORY_TICK, title: definition.title, text: publicText,
      place: event.place, point: { x: place.x, y: place.y },
      lines: lines.map(({ actor, text }) => ({ speaker: name(actor), text })),
    };
    world.recent = [event.public, ...world.recent].slice(0, MAX_RECENT);
    story.scene = { id: event.id, kind, startsAt: tick, endsAt: tick + 1, place, lines };
  }
  for (const [actor, belief] of Object.entries(beliefs)) remember(world, actor, event, belief);
  for (const line of lines) {
    if (!beliefs[line.actor]) remember(world, line.actor, event, { kind: 'witnessed', confidence: 1, text: lines.map(turn => turn.text).join(' ') });
  }
  journal.push(event);
}

function start(world, journal, tick, training) {
  const recent = world.history.length ? world.history.at(-1) : -1;
  const candidates = stories.map((definition, index) => ({ definition, index })).filter(({ index, definition }) =>
    !world.active.some(story => story.template === index) &&
      available(world, definition.lead, tick) && available(world, definition.partner, tick) &&
      !training(definition.lead, tick) && !training(definition.partner, tick));
  if (!candidates.length) return false;
  const different = candidates.filter(({ index }) => index !== recent);
  const { definition, index } = world.nextStory === 1 ? candidates[0] : choose(world, different.length ? different : candidates);
  const roles = [definition.role, 'streets', 'lookout', 'patrol'];
  const eligible = Object.entries(STORY_ROSTER).filter(([actor, value]) => roles.includes(value.role) && available(world, actor, tick));
  const onDuty = eligible.filter(([, value]) => value.role === definition.role);
  const witness = choose(world, onDuty.length && random(world) < 0.7 ? onDuty : eligible)?.[0] ?? definition.inspector;
  const sharedContact = world.active.find(other => {
    const nearby = stories[other.template];
    return other.stage !== 'closed' && [nearby.lead, nearby.partner, nearby.inspector, nearby.alternate, other.witness]
      .some(actor => actor === witness || actor === definition.inspector || actor === definition.alternate);
  });
  const story = { id: world.nextStory++, template: index, stage: 'inquiry', due: tick + 1, related: sharedContact?.id,
    witness, cause: choose(world, definition.causes), tension: 0, rounds: 0, scene: null };
  world.active.push(story);
  world.history = [...world.history, index].slice(-stories.length);
  const previous = world.memories[definition.lead]?.summaries[definition.key];
  publish(world, journal, story, tick, 'opening', [
    report(definition.lead, previous?.outcome === 'feud' ? 'Same kind of trouble again. Bring someone we both trust this time.' : definition.opening),
    report(definition.partner, 'I’ll check who was there before anybody starts naming names.'),
  ], { place: definition.places[0], publicText: name(definition.lead) + ' raised a new dispute about the ' + definition.subject + '.' });
  return true;
}

function evidenceFor(world, story, actor) {
  return world.memories[actor]?.recent.findLast(item => item.story === story.id && item.kind === 'reported');
}

function checkRequested(story) {
  return story.crossCheck === true || stories[story.template]?.action === 'crate-ledger' && story.crateCrossCheck === true;
}

function storyContribution(story, now) {
  const definition = story && stories[story.template];
  if (!definition) return null;
  const requested = checkRequested(story);
  const closesAt = (story.due + (story.stage === 'inquiry' ? 1 : 0)) * STORY_TICK;
  const open = !requested && story.rounds === 0 && story.stage !== 'closed' && now < closesAt;
  if (!open && !requested) return null;
  return { storyId: story.id, title: definition.title, action: definition.action, open, closesAt, requested };
}

export function requestStoryCrossCheck(world, storyId, now) {
  const story = world.active.find(candidate => candidate.id === storyId);
  const choice = storyContribution(story, now);
  if (!choice) return null;
  if (!choice.requested) story.crossCheck = true;
  return { ...choice, open: false, requested: true };
}

function advanceStory(world, journal, story, tick, training) {
  const { lead, partner, inspector, alternate, subject, places, checkNote, checkDispute } = stories[story.template];
  if (story.stage === 'inquiry') {
    const reliable = random(world) < 0.65;
    const text = reliable ? story.cause : 'Someone on the last shift reckons a rival crew had a hand in it.';
    const related = world.active.find(other => other.id === story.related);
    const contact = related && stories[related.template].lead;
    // Someone already committed to a dispute can miss this verification. Both
    // story IDs remain attached to the consequence for later replay.
    if (!reliable && contact && !available(world, contact, tick, story)) story.tension++;
    publish(world, journal, story, tick, 'report', [], {
      beliefs: {
        [story.witness]: { kind: reliable ? 'witnessed' : 'overheard', confidence: reliable ? 1 : 0.35, text },
        [partner]: { kind: 'reported', source: story.witness, confidence: reliable ? 0.85 : 0.35, text },
      },
    });
    story.stage = 'meeting';
    story.due = tick + (random(world) < 0.55 ? 1 : 5 + Math.floor(random(world) * 16));
    return;
  }

  const other = available(world, partner, tick, story) ? partner : alternate;
  const crossCheck = checkRequested(story) && story.rounds === 0;
  const attendees = crossCheck ? [lead, other, inspector] : [lead, other];
  if (!attendees.every(actor => available(world, actor, tick, story) && !training(actor, tick))) {
    story.due = tick + 1;
    return;
  }
  const evidence = evidenceFor(world, story, partner);
  let verifiedCause = other === partner && evidence?.confidence >= 0.8 ? evidence.text : null;
  if (crossCheck) {
    // The inspector verifies the incident's public records before the meeting.
    verifiedCause = story.cause;
    publish(world, journal, story, tick, 'verification', [report(inspector, verifiedCause)], {
      place: places[1],
      beliefs: {
        [inspector]: { kind: 'witnessed', confidence: 1, text: verifiedCause },
        [other]: { kind: 'reported', confidence: 0.95, source: inspector, text: verifiedCause },
      },
    });
  }
  const trust = relationship(world, lead, other);
  const resolveChance = Math.min(0.93, (verifiedCause ? 0.65 : 0.15) + trust * 0.035 + story.rounds * 0.13 +
    (willingnessToSettle[lead] ?? 0) + (crossCheck ? 0.2 : 0));
  const roll = random(world);
  const visitorNote = crossCheck ? ' ' + checkNote : '';
  if (roll < resolveChance) {
    const ally = story.rounds > 0 && (trust >= 1 || random(world) < 0.35);
    const outcome = ally ? 'alliance' : 'settled';
    relate(world, lead, other, ally ? 3 : 1);
    publish(world, journal, story, tick, outcome, [
      report(other, verifiedCause ?? 'We have enough to sort the handover. We can leave the argument here.'),
      report(lead, ally ? 'Come with me. Next time we check it together.' : 'Put it on the board so the next shift knows.'),
    ], { place: places[2], outcome, publicText: name(lead) + (ally ? ' and ' + name(other) + ' agreed to work the next handover together.' : ' settled the dispute over the ' + subject + '.') + visitorNote });
    story.stage = 'closed';
    return;
  }

  const fight = !verifiedCause && story.tension > 0 && roll > 0.72;
  story.tension++;
  story.rounds++;
  relate(world, lead, other, fight ? -3 : -1);
  const dispute = crossCheck ? checkDispute
    : 'That still doesn’t explain what happened. I’ll wait for a second account.';
  publish(world, journal, story, tick, fight ? 'scuffle' : 'feud', [
    report(lead, fight ? 'Back off. Everyone clear the lane.' : dispute),
    report(other, fight ? 'I’m leaving. We can talk again when people cool off.' : 'I’m taking the long way round until we get this straight.'),
  ], { place: places[1], outcome: 'feud',
    publicText: (fight ? 'A brief scuffle broke out. The crews separated and the dispute is still open.'
      : name(lead) + ' and ' + name(other) + ' left the meeting without an agreement.') + visitorNote });

  if (story.rounds % 2 === 0) {
    // Independent verification is a new memory, not a rewrite of the old rumour.
    publish(world, journal, story, tick, 'verification', [], {
      beliefs: {
        [inspector]: { kind: 'witnessed', confidence: 1, text: story.cause },
        [partner]: { kind: 'reported', confidence: 0.95, source: inspector, text: story.cause },
      },
    });
  }
  story.due = tick + (fight ? DAY : 20) + Math.floor(random(world) * DAY);
}

export function advanceWaterfrontStories(previous, now, trainingSlots = new Map()) {
  const latest = Math.floor(now / STORY_TICK);
  const world = structuredClone(previous);
  const journal = [];
  const training = (actor, tick) => trainingSlots.get(tick)?.has(factionByActor.get(actor)) ?? false;
  for (let iteration = 0; iteration < MAX_BEATS; iteration++) {
    const due = Math.min(world.active.length < 2 ? Math.max(world.tick, world.spawnAt) : Infinity, ...world.active.map(story => story.due));
    if (due > latest) break;
    world.tick = due;
    for (const story of world.active) if (story.stage !== 'closed' && story.due <= due) advanceStory(world, journal, story, due, training);
    world.active = world.active.filter(story => story.stage !== 'closed' || story.scene?.endsAt > due);
    if (!world.active.length) world.spawnAt = Math.min(world.spawnAt, due);
    for (const story of world.active) if (story.stage === 'closed') story.due = story.scene.endsAt;
    if (world.active.length < 2 && world.spawnAt <= due) {
      const opened = start(world, journal, due, training);
      world.spawnAt = due + (opened ? 6 + Math.floor(random(world) * 24) : 1);
    }
  }
  return { world, journal };
}

export function publicWaterfrontStories(world, revision, now) {
  const tick = Math.floor(now / STORY_TICK);
  const contributions = world.active.map(story => storyContribution(story, now)).filter(Boolean);
  const contribution = contributions.find(choice => choice.action === 'crate-ledger');
  return { revision, serverTime: now, recent: world.recent, ...(contribution && { contribution }), scenes: world.active.flatMap(story => {
    const { scene } = story;
    if (!scene || tick < scene.startsAt || tick >= scene.endsAt) return [];
    return [{ ...scene, startsAt: scene.startsAt * STORY_TICK, endsAt: scene.endsAt * STORY_TICK }];
  }), contributions };
}

export function publicWitnessedStoryActivity(world, faction, now) {
  const actor = actorsByFaction[faction]?.id;
  const witnessed = new Set(world?.memories?.[actor]?.recent.filter(entry => entry.kind === 'witnessed').map(entry => entry.event));
  return (world?.recent ?? []).filter(event => event.at <= now && witnessed.has(event.id))
    .map(event => ({ at: new Date(event.at).toISOString(), text: `${event.title}: ${event.text}`, source: 'harbor-log' }));
}

export function publicStoryAttendees(event) {
  return event.public ? event.participants.flatMap(actor => factionByActor.has(actor) ? [factionByActor.get(actor)] : []) : [];
}
