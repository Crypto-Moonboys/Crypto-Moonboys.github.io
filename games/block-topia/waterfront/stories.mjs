const MOVE_MS = 680;
const POLL_MS = 30_000;
const TILE_OFFSETS = [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];

const tile = ({ x, y }) => ({ x: Math.round(x), y: Math.round(y) });
const sceneIsScuffle = scene => scene.kind === 'scuffle';
const same = (left, right) => left.x === right.x && left.y === right.y;

export function createStoryMotion(findRoute) {
  let assignments = new Map();
  let trips = new Map();
  const seen = new Map();
  const blocked = new Map();
  let rows;
  let now = 0;
  let reduced = false;

  function update(scenes, at, activeRows, reducedMotion) {
    if (rows !== activeRows) {
      rows = activeRows;
      trips.clear();
      blocked.clear();
    }
    now = at;
    reduced = reducedMotion;
    assignments = new Map();
    for (const scene of scenes) {
      if (now < scene.startsAt || now >= scene.endsAt) continue;
      scene.lines.forEach((line, index) => assignments.set(line.actor, { scene, index }));
    }
  }

  function pose(id, base, canWalk, held = false) {
    if (!base) return base;
    const assignment = assignments.get(id);
    const key = assignment?.scene.id;
    if (assignment && blocked.get(id) === key) return base;
    let trip = trips.get(id);
    if (!assignment && !trip) return base;
    if (held) {
      if (!trip) return base;
      trip.started += now - trip.previous;
      trip.previous = now;
      return { ...trip.last, dx: 0, dy: 0 };
    }
    const nextTile = trip?.path[Math.min(trip.path.length - 1, Math.max(0, Math.floor((now - trip.started) / MOVE_MS) + 1))];
    if (!trip || trip.key !== key || !canWalk(Math.round(nextTile.x), Math.round(nextTile.y))) {
      const from = trip?.last ?? base;
      const origin = tile(from);
      if (!canWalk(origin.x, origin.y)) {
        trips.delete(id);
        if (assignment) blocked.set(id, key);
        return base;
      }
      const destinations = assignment
        ? [...TILE_OFFSETS.slice(assignment.index), ...TILE_OFFSETS.slice(0, assignment.index)]
          .map(([dx, dy]) => ({ x: assignment.scene.place.x + dx, y: assignment.scene.place.y + dy }))
        : [tile(base)];
      let path;
      for (const goal of destinations) {
        if (!canWalk(goal.x, goal.y)) continue;
        if (assignment && [...trips.entries()].some(([actor, journey]) =>
          actor !== id && journey.key === key && same(journey.path.at(-1), goal))) continue;
        path = findRoute(origin, goal, canWalk);
        if (path) break;
      }
      if (!path) {
        trips.delete(id);
        if (assignment) blocked.set(id, key);
        return base;
      }
      trip = { key, path: [from, ...path], started: now, previous: now, last: from, arrived: false };
      if (!path.length && assignment) trip.path.push(origin);
      trips.set(id, trip);
    }

    trip.previous = now;
    const position = reduced ? trip.path.length - 1 : Math.max(0, (now - trip.started) / MOVE_MS);
    const step = Math.floor(position);
    if (step >= trip.path.length - 1) {
      if (!assignment) {
        trips.delete(id);
        return base;
      }
      trip.arrived = true;
      const target = trip.path.at(-1);
      const partner = assignment.index ? -1 : 1;
      const elapsed = now - (seen.get(key) ?? -Infinity);
      const shove = sceneIsScuffle(assignment.scene) && !reduced && elapsed < 3_000
        ? Math.sin(elapsed / 130) * 0.12 * partner : 0;
      trip.last = { ...target, x: target.x + shove, dx: partner, dy: 0 };
      return trip.last;
    }

    const from = trip.path[step];
    const next = trip.path[step + 1];
    const dx = next.x - from.x;
    const dy = next.y - from.y;
    const fraction = position - step;
    trip.last = { x: from.x + fraction * dx, y: from.y + fraction * dy, dx, dy };
    return trip.last;
  }

  function turns(visible) {
    const result = [];
    const scenes = new Set([...assignments.values()].map(({ scene }) => scene));
    for (const key of seen.keys()) if (![...scenes].some(scene => scene.id === key)) seen.delete(key);
    for (const scene of scenes) {
      // A spectator hears a beat only when both NPCs have arrived and are in view.
      if (!scene.lines.every(({ actor }) => trips.get(actor)?.arrived && visible.has(actor))) continue;
      if (!seen.has(scene.id)) seen.set(scene.id, now);
      const elapsed = now - seen.get(scene.id);
      const index = reduced ? 0 : Math.floor(elapsed / 6_000);
      const line = scene.lines[index];
      if (line) result.push({ ...line, scuffle: sceneIsScuffle(scene) && !reduced && elapsed < 3_000 });
    }
    return result;
  }

  return {
    update, pose, turns,
    resetRoutes() { trips.clear(); blocked.clear(); },
    holds: id => trips.has(id) || (assignments.has(id) && blocked.get(id) !== assignments.get(id).scene.id),
  };
}

export function connectWaterfrontStories({ access, api, findRoute, log, repaint, center }) {
  const motion = createStoryMotion(findRoute);
  const status = log.querySelector('[data-story-status]');
  const list = log.querySelector('ol');
  let snapshot;
  let unavailable = false;
  let clockOffset = 0;
  let pending = false;
  let wanted = false;
  let generation = 0;
  let timer;

  function renderLog() {
    status.textContent = snapshot.recent.length ? 'Recent public activity' : 'Waiting for the next harbor report.';
    list.replaceChildren(...snapshot.recent.map(event => {
      const item = document.createElement('li');
      const time = document.createElement('time');
      time.dateTime = new Date(event.at).toISOString();
      time.textContent = new Date(event.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
      item.append(time, document.createTextNode(' · ' + event.title + '. ' + event.text + ' '));
      if (event.point) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = event.place;
        button.addEventListener('click', () => center(event.point));
        item.append(button);
      }
      return item;
    }));
  }

  async function poll() {
    if (!wanted || pending) return;
    const epoch = generation;
    pending = true;
    try {
      const base = api();
      if (!base) return;
      const response = await fetch(base + '/blocktopia/waterfront/stories', {
        credentials: 'omit', signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) throw new Error('Story feed unavailable');
      const next = await response.json();
      if (epoch !== generation || !Number.isInteger(next.revision) ||
          !Number.isFinite(next.serverTime) || !Array.isArray(next.recent) || !Array.isArray(next.scenes) ||
          next.revision < (snapshot?.revision ?? 0)) return;
      const changed = unavailable || next.revision !== snapshot?.revision;
      unavailable = false;
      snapshot = next;
      clockOffset = next.serverTime - Date.now();
      if (changed) renderLog();
      repaint();
    } catch {
      if (epoch === generation) {
        unavailable = true;
        status.textContent = 'Harbor reports are temporarily unavailable.';
      }
    } finally {
      pending = false;
      if (wanted) timer = setTimeout(poll, epoch === generation ? POLL_MS : 0);
    }
  }

  function sync() {
    const allowed = access() && !document.hidden;
    if (allowed === wanted) return;
    wanted = allowed;
    generation++;
    clearTimeout(timer);
    if (wanted) void poll();
  }

  window.addEventListener('waterfront:access', sync);
  document.addEventListener('visibilitychange', sync);
  sync();
  return {
    ...motion,
    frame(rows, reduced) {
      motion.update(snapshot?.scenes ?? [], Date.now() + clockOffset, rows, reduced);
      return motion;
    },
  };
}
