const REACH = 2;
const STEP_MS = 135;
const REACTION_MS = 1250;
const COOLDOWN_MS = 8000;
const GAME_ROUNDS = 3;
const NEIGHBORS = [[0, -1], [-1, 0], [0, 1], [1, 0]];

const ROLES = {
  patrol: {
    talk: 'Keep the crossings clear. You two are welcome on the patrol route.',
    task: 'Check the crossing marker',
    thanks: 'Crossing checked. Thanks for keeping the route clear.',
  },
  technician: {
    talk: 'Listen to that hum. A steady signal means the harbor equipment is working.',
    task: 'Check the signal marker',
    thanks: 'Signal checked. That helps me finish my inspection.',
  },
  performer: {
    talk: 'Give your companion a beat to follow. There’s always room for another performer.',
    play: 'Let’s trade three moves. Which one will your companion try first?',
  },
  trainer: {
    talk: 'Watch your footing. Control and timing come first.',
    spar: 'Three practice rounds. Take turns and keep your footing.',
  },
  leader: {
    talk: 'You and your companion can get to know the Waterfront one crossing at a time.',
    task: 'Check the route marker',
    thanks: 'Route checked. I appreciate the report from both of you.',
    spar: 'We can practice three moves here before you head on.',
  },
  neighbor: {
    talk: 'Good to meet you both. Do you know all the paths along the water yet?',
    play: 'How about a quick game? Your companion can choose the first move.',
  },
};

const GAMES = {
  play: [{ id: 'wave', label: 'Wave' }, { id: 'hop', label: 'Hop' }, { id: 'spin', label: 'Spin' }],
  spar: [{ id: 'tap', label: 'Tap' }, { id: 'guard', label: 'Guard' }, { id: 'feint', label: 'Feint' }],
};

// Keep these encounter roles aligned with the roaming cast in harbor-art.js.
const ROAMER_ROLES = new Map(Object.entries({
  patrol: ['police-robot', 'police-car', 'police-bike', 'captain', 'riot-cop', 'sailor-bear'],
  technician: ['electric-blue', 'electric-green', 'allcity-bulls-mech', 'blockstars-mech',
    'blockchain-furies-mech', 'graffpunks-mech', 'hodl-mech', 'hard-fork-rockers-mech', 'moongirls-mech',
    'nomad-bears-block-mech', 'no-ball-games-mech', 'graffiti-kings-mech', 'wax-builder', 'sticker-bot'],
  performer: ['boombox', 'graff-bear', 'charlie-buster', 'bone-idol-ink', 'delicious-again-peter', 'dude-got-game'],
  trainer: ['samurai', 'basketball-cat', 'muscle-mascot', 'camo-bear'],
  neighbor: ['burglar-bear', 'jamaican-bear', 'gentleman-bear', 'posh-bear', 'st-patricks-bear',
    'straight-outta-ghetto-bear', 'shamrock-cat', 'red-mask-cat', 'gk-niftyhead', 'joker', 'higher-purpose',
    'gregz-robot-chef', 'graffiti-kings-crowned-robot', 'mypetspace-mascot', 'wuffi', 'wuffi-companion',
    'laughing-rat', 'bratty', 'gold-winged-eyeball', 'purple-winged-eyeball'],
}).flatMap(([role, ids]) => ids.map(id => ['roamer:' + id, role])));

export function waterfrontCompanionRole(id) {
  if (typeof id !== 'string') return null;
  if (/^leader:[0-8]$/u.test(id)) return 'leader';
  return ROAMER_ROLES.get(id) ?? null;
}

export function waterfrontCompanionOffers(role, action) {
  return Boolean(ROLES[role] && Object.hasOwn(ROLES[role], action === 'job' ? 'task' : action));
}

// A companion encounter is always attached to a hit emitted by the current map cast.
export function waterfrontCompanionTarget(hit) {
  if (!hit || typeof hit.id !== 'string' || !Number.isFinite(hit.x) || !Number.isFinite(hit.y) || hit.pausable === false) return null;
  const role = waterfrontCompanionRole(hit.id);
  if (!role || (role === 'leader' ? hit.index !== Number(hit.id.slice(7)) : !hit.profile?.name)) return null;
  const name = hit.profile?.name ?? hit.name ?? (role === 'leader' ? 'Faction leader' : 'Waterfront neighbor');
  return { id: hit.id, name, role, x: hit.x, y: hit.y };
}

function inReach(target, player, tileSize) {
  if (!target || !player || !Number.isFinite(tileSize) || tileSize <= 0) return false;
  const playerX = (player.x + 0.5) * tileSize;
  const playerY = (player.y + 0.6875) * tileSize;
  return Math.hypot(target.x - playerX, target.y - playerY) <= REACH * tileSize;
}

const distance = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const mapKey = (x, y) => `${x},${y}`;

function walkNeighbors(point, canWalk) {
  return NEIGHBORS.map(([dx, dy]) => ({ x: point.x + dx, y: point.y + dy }))
    .filter(({ x, y }) => canWalk(x, y));
}

function findTaskSquare(player, canWalk, avoid) {
  const queue = [{ x: player.x, y: player.y, routeLength: 0 }];
  const seen = new Set([mapKey(player.x, player.y)]);
  for (const tile of queue) {
    if (distance(tile, player) >= 3 && (!avoid || distance(tile, avoid) >= 3)) return { x: tile.x, y: tile.y };
    if (tile.routeLength >= 6) continue;
    for (const next of walkNeighbors(tile, canWalk)) {
      const key = mapKey(next.x, next.y);
      if (seen.has(key)) continue;
      seen.add(key);
      queue.push({ ...next, routeLength: tile.routeLength + 1 });
    }
  }
  return null;
}

function facing(from, to) {
  if (to.x < from.x) return 1;
  if (to.x > from.x) return 2;
  return to.y < from.y ? 3 : 0;
}

function publicEncounter(encounter) {
  if (!encounter) return null;
  return {
    ...encounter,
    target: { ...encounter.target },
    objective: encounter.objective && { ...encounter.objective },
    choices: encounter.choices.map(choice => ({ ...choice })),
  };
}

export function createWaterfrontCompanion({ findRoute, canWalk }) {
  let follower = null;
  let lastPlayer = null;
  let following = true;
  let stepAt = 0;
  let reactUntil = 0;
  let encounter = null;
  let nextObjective = null;
  let relationships = {};
  let training = {};
  const cooldowns = new Map();

  function result() {
    return { ok: true, encounter: publicEncounter(encounter) };
  }

  function complete(now) {
    encounter.complete = true;
    encounter.choices = [];
    cooldowns.set(encounter.target.id + '/' + encounter.action, now + COOLDOWN_MS);
  }

  function actionsFor(hit, player, tileSize) {
    const target = waterfrontCompanionTarget(hit);
    if (!inReach(target, player, tileSize)) return [];
    const actions = ['talk', 'task', 'play', 'spar'].filter(action => waterfrontCompanionOffers(target.role, action));
    if (actions.includes('task') && relationships[target.id] > 0) actions.push('job');
    return actions;
  }

  function interact(action, hit, player, tileSize, now) {
    const target = waterfrontCompanionTarget(hit);
    if (!target) return { ok: false, code: 'no_target' };
    if (!inReach(target, player, tileSize)) return { ok: false, code: 'out_of_reach' };
    if (!actionsFor(hit, player, tileSize).includes(action)) return { ok: false, code: 'unsupported_action' };
    if (encounter && !encounter.complete) return { ok: false, code: 'encounter_active' };
    const retryAfterMs = (cooldowns.get(target.id + '/' + action) ?? 0) - now;
    if (retryAfterMs > 0) return { ok: false, code: 'cooldown', retryAfterMs };

    const role = ROLES[target.role];
    const work = action === 'task' || action === 'job';
    const objective = work ? findTaskSquare(player, canWalk) : null;
    nextObjective = action === 'job' && objective ? findTaskSquare(objective, canWalk, player) : null;
    if (work && !following) return { ok: false, code: 'companion_waiting' };
    if (work && !objective || action === 'job' && !nextObjective) return { ok: false, code: 'no_route' };
    const rematch = action === 'spar' && target.id === 'leader:2' && training[target.id] > 0;
    encounter = {
      action, target, message: rematch ? 'Good to see you back. Let’s try a five-round rematch with a new rhythm.' : role[action], companionMessage: '', choices: [],
      round: 0, maxRounds: rematch ? 5 : GAMES[action] ? GAME_ROUNDS : 1, complete: false,
      wins: 0, ties: 0, losses: 0,
    };
    reactUntil = now + REACTION_MS;

    if (action === 'talk') {
      if (relationships[target.id] > 0) encounter.message = 'Good to see you both again. ' + encounter.message;
      encounter.companionMessage = 'Hello! I’m exploring with my friend.';
      complete(now);
    } else if (work) {
      encounter.objective = { ...objective, label: role.task, visited: false };
      encounter.message = action === 'job'
        ? `Start at ${objective.x + 1}, ${objective.y + 1}. Your companion can guide you to the second stop.`
        : `${role.task} at ${objective.x + 1}, ${objective.y + 1}, then come back and report.`;
      encounter.companionMessage = 'I’ll check it when we get there.';
      encounter.choices = [{ id: 'report', label: 'Report back', disabled: true }];
    } else {
      encounter.companionMessage = 'Pick my next move.';
      encounter.choices = GAMES[action];
    }
    return result();
  }

  function advance(choiceId, player, tileSize, now, hit) {
    if (!encounter || encounter.complete) return { ok: false, code: 'no_active_encounter' };
    const choice = encounter.choices.find(candidate => candidate.id === choiceId);
    if (!choice) return { ok: false, code: 'invalid_choice' };
    if (choice.disabled) return { ok: false, code: 'objective_pending' };
    const target = waterfrontCompanionTarget(hit);
    if (target?.id !== encounter.target.id || !inReach(target, player, tileSize)) return { ok: false, code: 'out_of_reach' };

    encounter.target = target;
    encounter.round += 1;
    reactUntil = now + REACTION_MS;
    if (encounter.action === 'task' || encounter.action === 'job') {
      encounter.message = ROLES[target.role].thanks;
      encounter.companionMessage = encounter.action === 'job'
        ? 'Both stops checked. The route report is ready.'
        : 'We checked the marker and brought back the report.';
      complete(now);
      return result();
    }

    const moves = GAMES[encounter.action];
    const seed = [...target.id].reduce((sum, letter) => sum + letter.charCodeAt(0), 0);
    const rhythm = encounter.maxRounds === 5 ? encounter.losses * 2 + encounter.ties + 1 : 0;
    const opponent = (seed + encounter.round + encounter.wins + rhythm) % moves.length;
    const outcome = (moves.indexOf(choice) - opponent + moves.length) % moves.length;
    encounter[['ties', 'wins', 'losses'][outcome]] += 1;
    const verdict = ['Even round.', 'You took the round.', 'I took the round.'][outcome];
    encounter.message = `${moves[opponent].label}. ${verdict}`;
    encounter.companionMessage = outcome === 1 ? 'Nice timing!' : 'That was good practice.';
    if (encounter.round === encounter.maxRounds) {
      encounter.message += ` Finished with ${encounter.wins} wins, ${encounter.ties} ties and ${encounter.losses} losses.`;
      complete(now);
    }
    return result();
  }

  function step(player, now, { reducedMotion = false } = {}) {
    if (!player || !canWalk(player.x, player.y)) return null;
    if (!follower || !canWalk(follower.x, follower.y)) {
      const start = walkNeighbors(player, canWalk)[0] ?? player;
      follower = { x: start.x, y: start.y, facing: facing(start, player), frame: 0 };
    }
    if (following && now >= stepAt) {
      const separation = distance(player, follower);
      let next;
      if (separation === 0) {
        const neighbors = walkNeighbors(player, canWalk);
        next = neighbors.find(tile => lastPlayer && distance(tile, lastPlayer) === 0) ?? neighbors[0];
      } else if (separation > 1) {
        next = findRoute(follower, player, canWalk)?.[0];
      }
      if (next && distance(follower, next) === 1 && canWalk(next.x, next.y)) {
        follower = { x: next.x, y: next.y, facing: facing(follower, next), frame: follower.frame % 3 + 1 };
      } else {
        follower.frame = 0;
      }
      stepAt = now + STEP_MS;
    }
    lastPlayer = { x: player.x, y: player.y };

    const objective = encounter?.objective;
    if (objective && !objective.visited && distance(player, objective) === 0 && distance(follower, objective) <= 1) {
      if (nextObjective) {
        encounter.objective = { ...nextObjective, label: encounter.target.role === 'technician' ? 'Recover the spare signal part' : 'Inspect the second crossing', visited: false };
        encounter.message = 'First stop checked. Continue to the second marker.';
        encounter.companionMessage = `The second stop is at ${nextObjective.x + 1}, ${nextObjective.y + 1}.`;
        nextObjective = null;
      } else {
        objective.visited = true;
        encounter.choices[0].disabled = false;
        encounter.message = 'Marker checked. Return to the same Waterfront character and report back.';
        encounter.companionMessage = 'I’ve checked it. Let’s report back.';
      }
      reactUntil = now + REACTION_MS;
    }
    const pose = now < reactUntil && encounter ? encounter.action : follower.frame ? 'walk' : 'idle';
    return { ...follower, pose, frame: reducedMotion ? 0 : follower.frame };
  }

  function setFollowing(next) {
    following = Boolean(next);
    if (!following && follower) follower.frame = 0;
  }

  function cancel() {
    encounter = null;
    nextObjective = null;
    reactUntil = 0;
  }

  function reset() {
    follower = null;
    lastPlayer = null;
    stepAt = 0;
    following = true;
    cooldowns.clear();
    cancel();
  }

  return {
    step, setFollowing, actionsFor, interact, advance, cancel, reset,
    setJournal(journal) {
      relationships = journal?.relationships || {};
      training = journal?.training || {};
    },
    targetFor: waterfrontCompanionTarget,
    get following() { return following; },
    get active() { return publicEncounter(encounter); },
  };
}
