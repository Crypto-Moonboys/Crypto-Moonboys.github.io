import { mountWaterfrontStoryContribution } from './story-contribution.mjs?v=2';

const MOVE_MS = 680;
const POLL_MS = 30_000;
const LINE_MS = 6_000;
const TRAVEL_MS = 60_000;
const TILE_OFFSETS = [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];

const tile = ({ x, y }) => ({ x: Math.round(x), y: Math.round(y) });
const sceneIsScuffle = scene => scene.kind === 'scuffle';
// Leave time to reach the scene, then play each turn on the server's clock.
const dialogueAt = scene => scene.startsAt + Math.min(TRAVEL_MS,
  Math.max(0, (scene.endsAt - scene.startsAt - scene.lines.length * LINE_MS) / 2));

export function storySceneStatus(scene, now) {
  const begins = dialogueAt(scene);
  const ends = Math.min(scene.endsAt, begins + scene.lines.length * LINE_MS);
  if (now >= ends) return null;
  return { begins, ends, speaking: now >= begins };
}

function destination(place, slot, canWalk) {
  const sites = TILE_OFFSETS.map(([dx, dy]) => ({ x: place.x + dx, y: place.y + dy }))
    .filter(({ x, y }) => canWalk(x, y));
  return sites[slot] ?? sites[0];
}

export function createStoryMotion(findRoute) {
  let assignments = new Map();
  let activeScenes = [];
  const trips = new Map();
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
    activeScenes = scenes.filter(scene => now >= scene.startsAt && now < scene.endsAt &&
      now < dialogueAt(scene) + scene.lines.length * LINE_MS);
    for (const scene of activeScenes) {
      scene.lines.forEach((line, index) => assignments.set(line.actor, { scene, index }));
    }
  }

  function pose(id, base, canWalk, held = false, work = null) {
    if (!base) return base;
    const assignment = assignments.get(id);
    const shared = Boolean(assignment);
    const key = shared ? `scene:${assignment.scene.id}` : work ? `work:${work.x},${work.y},${work.slot}` : null;
    if (key === blocked.get(id)) return base;
    let trip = trips.get(id);
    if (!key && !trip) return base;
    if (held && !shared) {
      if (!trip) return base;
      trip.started += now - trip.previous;
      trip.previous = now;
      return { ...trip.last, dx: 0, dy: 0 };
    }
    if (!trip || trip.key !== key) {
      const from = trip?.last ?? base;
      const origin = tile(from);
      const goal = shared ? destination(assignment.scene.place, assignment.index, canWalk)
        : work ? destination(work, work.slot, canWalk) : tile(base);
      const path = goal && canWalk(origin.x, origin.y) && canWalk(goal.x, goal.y) && findRoute(origin, goal, canWalk);
      if (!path) {
        trips.delete(id);
        if (key) blocked.set(id, key);
        return base;
      }
      const started = shared ? assignment.scene.startsAt : work && !trip ? work.startedAt : now;
      const returningFromScene = !key && trip?.scene;
      trip = {
        key, path: [from, ...path], started, previous: now, last: from, arrived: false,
        scene: shared || returningFromScene,
      };
      if (!path.length && key) trip.path.push(goal);
      trips.set(id, trip);
    }

    trip.previous = now;
    const speaking = shared && now >= dialogueAt(assignment.scene);
    const position = reduced || speaking ? trip.path.length - 1 : Math.max(0, (now - trip.started) / MOVE_MS);
    const step = Math.floor(position);
    if (step >= trip.path.length - 1) {
      if (!key) {
        trips.delete(id);
        return base;
      }
      trip.arrived = true;
      const target = trip.path.at(-1);
      const neighbor = shared && assignment.scene.lines.length > 1
        ? destination(assignment.scene.place, assignment.index === 0 ? 1 : 0, canWalk) : null;
      const dx = neighbor ? Math.sign(neighbor.x - target.x) : work?.slot ? -1 : 1;
      const dy = neighbor ? Math.sign(neighbor.y - target.y) : 0;
      const elapsed = shared ? now - dialogueAt(assignment.scene) : -1;
      const shove = shared && sceneIsScuffle(assignment.scene) && !reduced && elapsed >= 0 && elapsed < 3_000
        ? Math.sin(elapsed / 130) * 0.12 : 0;
      trip.last = { x: target.x + shove * dx, y: target.y + shove * dy, dx, dy, idle: shove === 0 };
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
    for (const scene of activeScenes) {
      const elapsed = now - dialogueAt(scene);
      const line = scene.lines[Math.floor(elapsed / LINE_MS)];
      if (line && trips.get(line.actor)?.arrived && visible.has(line.actor)) {
        result.push({ ...line, scuffle: sceneIsScuffle(scene) && !reduced && elapsed < 3_000 });
      }
    }
    return result;
  }

  return {
    update, pose, turns,
    resetRoutes() { trips.clear(); blocked.clear(); },
    hide(id) { trips.delete(id); },
    assigned: id => assignments.has(id),
    holds: id => assignments.has(id) || Boolean(trips.get(id)?.scene),
    markers: () => activeScenes.map(scene => scene.place),
  };
}

export function connectWaterfrontStories({ access, api, findRoute, log, repaint, center, submitContribution }) {
  const motion = createStoryMotion(findRoute);
  const status = log.querySelector('[data-story-status]');
  const list = log.querySelector('ol');
  const liveScenes = log.querySelector('[data-live-scenes]');
  const sceneList = liveScenes?.querySelector('ul');
  const sceneCards = new Map();
  const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' });
  let snapshot;
  let unavailable = false;
  let clockOffset = Date.now() - performance.now();
  let pending = false;
  let wanted = false;
  let generation = 0;
  let timer;
  let sceneTimer;
  const contribution = mountWaterfrontStoryContribution({
    log, submit: submitContribution, refresh() { clearTimeout(timer); void poll(); },
  });

  function renderScenes(now) {
    if (!sceneList) return;
    const shown = new Set();
    for (const scene of snapshot?.scenes ?? []) {
      if (!scene.lines?.length || !Number.isInteger(scene.place?.x) || !Number.isInteger(scene.place?.y)) continue;
      const phase = storySceneStatus(scene, now);
      if (!phase) continue;
      shown.add(scene.id);
      let card = sceneCards.get(scene.id);
      if (!card) {
        const item = document.createElement('li');
        const title = snapshot.recent.find(event => event.id === scene.id)?.title ?? 'Harbor scene';
        const phaseLabel = document.createElement('span');
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = 'Show scene on map';
        button.setAttribute('aria-label', 'Show scene on map at ' + scene.place.name);
        button.addEventListener('click', () => center({ x: scene.place.x + 0.5, y: scene.place.y + 0.5 }));
        item.append(document.createTextNode(title + ' · ' + scene.place.name + ' · '), phaseLabel, ' ', button);
        sceneList.append(item);
        card = { item, phaseLabel };
        sceneCards.set(scene.id, card);
      }
      const text = phase.speaking ? 'Happening now' : 'Dialogue starts at ' + timeFormat.format(phase.begins);
      if (card.phaseLabel.textContent !== text) card.phaseLabel.textContent = text;
    }
    for (const [id, card] of sceneCards) {
      if (shown.has(id)) continue;
      if (card.item.contains(document.activeElement)) log.querySelector('summary')?.focus();
      card.item.remove();
      sceneCards.delete(id);
    }
    liveScenes.hidden = shown.size === 0;
  }

  function scheduleScenePaint() {
    clearTimeout(sceneTimer);
    if (!wanted || !snapshot) return;
    const now = performance.now() + clockOffset;
    renderScenes(now);
    const changes = snapshot.scenes.flatMap(scene => [
      scene.startsAt, ...Array.from({ length: scene.lines.length + 1 }, (_, index) =>
        Math.min(scene.endsAt, dialogueAt(scene) + index * LINE_MS)),
    ]);
    const next = Math.min(...changes.filter(at => at > now));
    if (Number.isFinite(next)) sceneTimer = setTimeout(() => {
      repaint();
      scheduleScenePaint();
    }, next - now + 5);
  }

  function renderLog() {
    status.textContent = snapshot.recent.length ? 'Recent public activity' : 'Waiting for the next harbor report.';
    const openRecaps = new Set([...list.querySelectorAll('details[open]')].map(item => item.dataset.eventId));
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
      if (event.lines?.length) {
        const recap = document.createElement('details');
        recap.dataset.eventId = String(event.id);
        recap.open = openRecaps.has(recap.dataset.eventId);
        const summary = document.createElement('summary');
        summary.textContent = 'Scene recap';
        const lines = document.createElement('ul');
        for (const { speaker, text } of event.lines) {
          const line = document.createElement('li');
          line.textContent = `${speaker} · ${text}`;
          lines.append(line);
        }
        recap.append(summary, lines);
        item.append(recap);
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
        credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(8_000),
      });
      const receivedAt = performance.now();
      if (!response.ok) throw new Error('Story feed unavailable');
      const next = await response.json();
      if (epoch !== generation || !Number.isInteger(next.revision) ||
          !Number.isFinite(next.serverTime) || !Array.isArray(next.recent) || !Array.isArray(next.scenes) ||
          next.revision < (snapshot?.revision ?? 0)) return;
      const changed = unavailable || next.revision !== snapshot?.revision;
      unavailable = false;
      snapshot = next;
      clockOffset = next.serverTime - receivedAt;
      if (changed) renderLog();
      contribution.render(next.contributions ?? next.contribution);
      repaint();
      scheduleScenePaint();
    } catch {
      if (epoch === generation) {
        unavailable = true;
        contribution.render(null);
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
    clearTimeout(sceneTimer);
    if (wanted) void poll();
    else contribution.render(null);
  }

  window.addEventListener('waterfront:access', sync);
  document.addEventListener('visibilitychange', sync);
  sync();
  return {
    ...motion,
    frame(rows, reduced) {
      motion.update(snapshot?.scenes ?? [], performance.now() + clockOffset, rows, reduced);
      return motion;
    },
  };
}
