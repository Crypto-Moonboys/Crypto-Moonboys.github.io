import { LEADERS } from '../../../js/waterfront-faction-identities.mjs?v=2';
import { factionConversationPacks } from './faction-conversations.mjs?v=8';
import { crewConversationPacks, streetConversationPacks } from './street-conversation-packs.mjs?v=2';

const STORAGE_KEY = 'waterfront.ambient-conversations.v2';
const SCAN_MS = 250;
const PAIR_REST_MS = 55_000;
const ACTOR_REST_MS = 12_000;
const SCENE_REST_MS = 30 * 60_000;
const INTERRUPTED_REST_MS = 20_000;
const RESUME_MS = 60_000;
const TURN_GRACE_MS = 8_000;

// Zero-based bounds on the production harbor grid. Adjacent zones overlap where
// both places are within earshot. The nature extension preserves these anchors.
const places = {
  arrival: [18, 12, 26, 16],
  landing: [10, 8, 37, 13],
  lighthouse: [19, 9, 25, 16],
  wall: [13, 10, 35, 17],
  yard: [27, 10, 46, 18],
  market: [35, 14, 47, 24],
  garden: [11, 19, 25, 29],
  south: [12, 23, 45, 32],
};

const factionActors = new Map(Object.keys(LEADERS).map((key, index) => [key, 'leader:' + index]));
export const waterfrontSpeakerId = name => factionActors.get(name) ??
  (name.startsWith('crew:') ? name : 'roamer:' + name);
const keyFor = (first, second) => first < second ? first + '/' + second : second + '/' + first;

const scenesByPair = new Map();
const sceneIds = new Set();
const arrivalCrew = keyFor('crew:0', 'crew:1');
for (const [id, speakers, place, , lines, after, event] of [
  ...factionConversationPacks, ...streetConversationPacks, ...crewConversationPacks,
]) {
  const actors = speakers.map(waterfrontSpeakerId);
  const key = keyFor(...actors);
  const scene = {
    id, place, after, event,
    turns: lines.map((text, index) => ({ id: actors[index % 2], text })),
  };
  if (!scenesByPair.has(key)) scenesByPair.set(key, []);
  scenesByPair.get(key).push(scene);
  sceneIds.add(id);
}

export function waterfrontConversationPlaces(x, y, district) {
  const result = new Set(['waterfront']);
  for (const [place, [left, top, right, bottom]] of Object.entries(places)) {
    if (x >= left && x <= right && y >= top && y <= bottom) result.add(place);
  }
  if ((x >= 43 && y >= 18 && y <= 25) || (x >= 34 && x <= 38 && y >= 24 && y <= 37)) {
    result.add('crossing');
  }
  if (district.natureIsland && (x >= district.harborWidth || y >= district.harborHeight)) {
    result.add('island');
  }
  return result;
}

const turnTime = text => Math.max(3_000, Math.min(6_000, 1_350 + text.length * 29));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export function createWaterfrontConversations(storage) {
  const heard = new Map();
  try {
    for (const [id, time] of Object.entries(JSON.parse(storage?.getItem(STORAGE_KEY)) ?? {})) {
      if (sceneIds.has(id) && Number.isSafeInteger(time) && time >= 0) heard.set(id, time);
    }
  } catch { /* Blocked or obsolete storage still allows this visit's exchanges. */ }

  const active = new Map();
  const pairRest = new Map();
  const actorRest = new Map();
  const interrupted = new Map();
  const held = new Set();
  let nextScan = 0;

  function finish(pair, now, heardAll) {
    active.delete(pair.key);
    for (const actor of pair.actors) held.delete(actor);
    if (!heardAll) {
      interrupted.set(pair.scene.id, now + INTERRUPTED_REST_MS);
      return;
    }
    for (const actor of pair.actors) actorRest.set(actor, now + ACTOR_REST_MS);
    pairRest.set(pair.key, now + PAIR_REST_MS);
    heard.set(pair.scene.id, now);
    try { storage?.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(heard))); }
    catch { /* The current visit still remembers. */ }
  }

  function choose(scenes, locations, events, position, now) {
    return scenes.filter(scene => {
      if (!locations.has(scene.place)) return false;
      if (scene.event && !events?.(scene.event, position)) return false;
      if (now < (interrupted.get(scene.id) ?? 0)) return false;
      const previous = heard.get(scene.id);
      if (previous !== undefined && Math.max(0, now - previous) < SCENE_REST_MS) return false;
      return !scene.after || (heard.has(scene.after) && now - heard.get(scene.after) >= RESUME_MS);
    }).sort((a, b) => priority(a) - priority(b) ||
      (heard.get(a.id) ?? -1) - (heard.get(b.id) ?? -1))[0];
  }

  function priority(scene) {
    if (scene.event) return 0;
    if (heard.has(scene.id)) return 4;
    if (scene.after) return 1;
    return scene.place === 'waterfront' ? 3 : 2;
  }

  return {
    holds: id => held.has(id),
    staticCrewLine() {
      const scenes = scenesByPair.get(arrivalCrew);
      return (scenes.find(scene => !scene.after && !heard.has(scene.id)) ?? scenes[0]).turns[0];
    },
    tick(actors, now, { district, events }) {
      const byId = new Map(actors.map(actor => [actor.id, actor]));
      const visibleTurns = [];
      const occupiedSpeakers = [];
      const size = district.tileSize;

      for (const pair of active.values()) {
        const [left, right] = pair.actors.map(id => byId.get(id));
        if (!left || !right || distance(left, right) > pair.range || now > pair.nextAt + TURN_GRACE_MS) {
          finish(pair, now, false);
          continue;
        }
        if (now >= pair.nextAt) {
          pair.turn++;
          if (pair.turn === pair.scene.turns.length) {
            finish(pair, now, true);
            continue;
          }
          pair.nextAt = now + turnTime(pair.scene.turns[pair.turn].text);
        }
        visibleTurns.push(pair.scene.turns[pair.turn]);
        occupiedSpeakers.push(left, right);
      }

      if (now < nextScan) return visibleTurns;
      nextScan = now + SCAN_MS;
      const available = actors.filter(actor => !held.has(actor.id) && now >= (actorRest.get(actor.id) ?? 0));
      const candidates = [];
      for (const [index, left] of available.entries()) {
        for (let other = index + 1; other < available.length; other++) {
          const right = available[other];
          const key = keyFor(left.id, right.id);
          const scenes = scenesByPair.get(key);
          if (!scenes || now < (pairRest.get(key) ?? 0)) continue;
          const crew = left.id.startsWith('crew:') && right.id.startsWith('crew:');
          const proximity = size * (crew ? 6.5 : 1.2);
          if (distance(left, right) > proximity) continue;
          const position = midpoint(left, right);
          const tile = { x: Math.floor(position.x / size), y: Math.floor(position.y / size) };
          const locations = waterfrontConversationPlaces(tile.x, tile.y, district);
          const scene = choose(scenes, locations, events, tile, now);
          if (scene) candidates.push({ key, scene, actors: [left.id, right.id],
            range: crew ? proximity : size * 2.1 });
        }
      }

      candidates.sort((a, b) => priority(a.scene) - priority(b.scene) ||
        (heard.get(a.scene.id) ?? -1) - (heard.get(b.scene.id) ?? -1));
      for (const pair of candidates) {
        if (pair.actors.some(id => held.has(id))) continue;
        const speakers = pair.actors.map(id => byId.get(id));
        // Allow either partner to take the next turn without crossing a nearby bubble.
        if (speakers.some(speaker => occupiedSpeakers.some(other =>
          Math.abs(speaker.x - other.x) < 192 && Math.abs(speaker.y - other.y) < 64))) continue;
        for (const id of pair.actors) held.add(id);
        const first = pair.scene.turns[0];
        active.set(pair.key, { ...pair, turn: 0, nextAt: now + turnTime(first.text) });
        occupiedSpeakers.push(...speakers);
        visibleTurns.push(first);
      }
      return visibleTurns;
    },
  };
}
