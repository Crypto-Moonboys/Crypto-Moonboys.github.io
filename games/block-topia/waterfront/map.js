// GK-approved baseline (games/block-topia/AGENTS.md). Keep the top-down camera, zoom behavior, and original harbor framing.
"use strict";
const district = window.waterfrontDistrict;
const { rows: initial, spawn, tiles, tileSize } = district;
const columns = initial[0].length;
const mapWidth = columns * tileSize;
// Render-only sea margin: world coordinates and saves stay unchanged.
const northSeaRows = 6;
const northSeaHeight = northSeaRows * tileSize;
const displayRows = initial.length + northSeaRows;
const mapHeight = displayRows * tileSize;
const directions = { up: [0,-1], left: [-1,0], down: [0,1], right: [1,0] };
const arrows = { ArrowUp: directions.up, ArrowLeft: directions.left, ArrowDown: directions.down, ArrowRight: directions.right };
const storageKey = "block-topia.waterfront.v10";
const viewport = document.querySelector(".viewport");
const mapScroll = document.querySelector(".map-scroll");
const mapSurface = document.querySelector("#map");
const mapView = document.querySelector("#map-view");
const ctx = mapView.getContext("2d");
const edit = document.querySelector("#edit");
const select = document.querySelector("#tile");
const status = document.querySelector("#status");
const kaijuWarning = document.querySelector("#kaiju-warning");
const locationLabel = document.querySelector("#location");
const keyboardStatus = document.querySelector("#map-keyboard-status");
const characterProfiles = document.querySelector("#map-characters");
const characterPick = document.querySelector("#map-character");
const characterDetails = document.querySelector("#map-character-details");
const sandboxNotice = document.querySelector("#map-sandbox-notice");
const taskMarker = document.querySelector("#waterfront-task-marker");
let rows = initial;
let player = { ...spawn };
const playerFaction = document.querySelector("#player-faction");
const factionIds = ["all-city-bulls", "nomad-bears", "hard-fork-rockers", "rugpull-miners",
  "crypto-moongirls", "blockchain-furies", "graffpunks", "crypto-stoned-boys", "blockstars"];
const avatar = document.querySelector("#waterfront-avatar");
waterfrontCharacterNames.forEach((name, index) => avatar.add(new Option(name, String(index))));
let selectedAvatar = null;
let avatarIdleSince = performance.now();
let idleRouteIndex = null;
function resetIdleWalk() {
  avatarIdleSince = performance.now();
  idleRouteIndex = null;
}
viewport.addEventListener("pointerdown", resetIdleWalk, { passive: true });
viewport.addEventListener("keydown", resetIdleWalk);
let browserStorage;
try { browserStorage = window.localStorage; } catch { /* Private browsing can disable storage. */ }
const ambientConversations = window.createWaterfrontConversations(browserStorage);
avatar.addEventListener("change", () => {
  if (!window.waterfrontAccess.canPlay()) return;
  selectedAvatar = avatar.value === "" ? null : Number(avatar.value);
  resetIdleWalk();
  mapSurface.dispatchEvent(new Event("waterfront:leader-clear"));
  draw();
});
let editing = false;
let hasUnsavedMapEdits = false;
let liveView;
let editorCursor;
let walkTimer;

function walkable(tile) {
  return Boolean(tiles[tile]?.walkable);
}

let sandboxRows = window.restoreWaterfrontLayout(browserStorage, district);

for (const [tile, { name }] of Object.entries(tiles)) {
  select.add(new Option(name, tile));
}
select.value = "p";

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
let fxVisible;
const effects = window.waterfrontFx?.createWorldEffects({
  repaint: requestMapPaint,
  inView(x, y) {
    return fxVisible && x >= fxVisible.left * tileSize && x <= fxVisible.right * tileSize &&
      y >= fxVisible.top * tileSize && y <= fxVisible.bottom * tileSize;
  },
});
function tileEffect(id, { x, y }, options) {
  effects?.play(id, x * tileSize + 16, y * tileSize + 22, options);
}
function companionEffect(id, options) {
  if (companionPosition) {
    effects?.play(id, companionPosition.x * tileSize + 16, companionPosition.y * tileSize + 22, { spriteSize: 21, ...options });
  }
}
const companion = window.createWaterfrontCompanion?.({
  findRoute, canWalk: (x, y) => walkable(rows[y]?.[x]),
});
let companionAppearance = null;
let companionPosition = null;
const sharedMotion = window.createWaterfrontSharedMotion(findRoute, (x, y) => walkable(rows[y]?.[x]));
let companionCatchup;
let companionCatchupStalls = 0;
let sceneTime = null;
let publishedDiscussion = "";
let recordedDiscussion = [];
let discussionRequest = 0;

function updateBuildDiscussion(now = new Date()) {
  const briefing = window.waterfrontCrewBriefing(now.getUTCDay());
  const turns = [...briefing.turns, ...recordedDiscussion];
  const current = JSON.stringify(turns);
  if (current === publishedDiscussion) return;
  publishedDiscussion = current;
  window.waterfrontBuildDiscussion = turns;

  const panel = document.querySelector("#build-discussion");
  panel.hidden = false;
  panel.querySelector("#crew-briefing-topic").textContent = briefing.title;
  for (const [id, entries, roles] of [
    ["crew-briefing-lines", briefing.turns, ["Crew planner", "Site checker"]],
    ["recorded-build-lines", recordedDiscussion, ["Builder", "Reviewer"]],
  ]) {
    panel.querySelector("#" + id).replaceChildren(...entries.map(turn => {
      const entry = document.createElement("li");
      entry.textContent = roles[turn.speaker] + " — " + turn.text;
      return entry;
    }));
  }
  panel.querySelector("#recorded-build-discussion").hidden = !recordedDiscussion.length;
  paintMap();
}

async function loadBuildDiscussion() {
  const request = ++discussionRequest;
  updateBuildDiscussion();
  try {
    const response = await fetch("build-discussion.json", { cache: "no-cache" });
    if (!response.ok || request !== discussionRequest) return;
    const turns = await response.json();
    if (request !== discussionRequest || !Array.isArray(turns) || !turns.every(turn => turn &&
      (turn.speaker === 0 || turn.speaker === 1) && typeof turn.text === "string")) return;
    recordedDiscussion = turns;
    updateBuildDiscussion();
  } catch {
    // A temporary fetch failure leaves the last published discussion available.
  }
}

let factionHits = [];
let leaderStates = [];
const npcPauseSeconds = 30;
const npcPauses = new Map();
let npcHits = [];
let taskGiverId;
let taskGiverPoint;
let hoverPoint;
let hoveredNpc;
let tappedNpc;
let inspectionTimer;
let compactArtReady = false;
let streamDetailArt = false;
const inspection = {
  hit(actor) { npcHits.push(actor); },
  locate(id, x, y) {
    if (id === taskGiverId) taskGiverPoint = { x: x / tileSize, y: y / tileSize };
  },
  held(id) { return (npcPauses.get(id)?.until ?? 0) > performance.now(); },
  time(id, time) {
    const pause = npcPauses.get(id);
    if (time === null || !pause) return time;
    return Math.max(0, time - pause.previous - Math.min(npcPauseSeconds, Math.max(0, time - pause.scene)));
  },
};

function pauseNpc(id) {
  if (inspection.held(id)) return;
  const previous = npcPauses.has(id) ? npcPauses.get(id).previous + npcPauseSeconds : 0;
  const until = performance.now() + npcPauseSeconds * 1000;
  npcPauses.set(id, { until, scene: sceneTime ?? performance.now() / 1000, previous });
  requestMapPaint();
  scheduleInspectionPaint();
}

function scheduleInspectionPaint() {
  clearTimeout(inspectionTimer);
  const now = performance.now();
  const next = Math.min(...[...npcPauses.values()].map(pause => pause.until).filter(until => until > now));
  if (Number.isFinite(next)) inspectionTimer = setTimeout(() => {
    paintMap();
    scheduleInspectionPaint();
  }, next - now + 5);
}

function npcAt(x, y) {
  return npcHits.findLast(actor => actor.bounds
    ? x >= actor.bounds.left && x <= actor.bounds.right && y >= actor.bounds.top && y <= actor.bounds.bottom
    : Math.abs(actor.x - x) <= actor.spriteSize / 2 &&
    y >= actor.y - actor.spriteSize && y <= actor.y + 3);
}

function nearbyProfiles() {
  if (editing || !window.waterfrontAccess.canPlay()) return [];
  return npcHits.filter(hit => (hit.profile?.name || Number.isInteger(hit.index)) &&
    profileDistance(hit) <= 3 * tileSize);
}

function profileDistance(hit) {
  return Math.hypot(hit.x - (player.x + 0.5) * tileSize, hit.y - (player.y + 0.6875) * tileSize);
}

function profileName(hit) {
  return hit.profile?.name ?? hit.name ?? waterfrontCharacterNames[hit.index];
}

let characterList = "";
function renderNearbyProfiles() {
  if (!characterProfiles.open || characterProfiles.closest("[hidden]")) return;
  const profiles = nearbyProfiles().sort((a, b) => profileName(a).localeCompare(profileName(b)));
  const ids = profiles.map(hit => hit.id).join(",");
  if (ids === characterList && characterPick.options.length) return;
  characterList = ids;
  const selected = characterPick.value;
  characterPick.replaceChildren(...(profiles.length
    ? profiles.map(hit => new Option(profileName(hit), hit.id))
    : [new Option("No profiles within reach", "")]));
  if (profiles.some(hit => hit.id === selected)) characterPick.value = selected;
  characterPick.disabled = characterDetails.disabled = profiles.length === 0;
}

function inspectNpc(hit, touch, focus = null) {
  const open = !touch || (tappedNpc === hit.id && inspection.held(hit.id));
  if (hit.pausable !== false) pauseNpc(hit.id);
  const effect = window.waterfrontFx?.actorEffect(hit.id, hit.index);
  effects?.play(open ? effect : 'npc-pause', hit.x + 10, hit.y, { spriteSize: hit.spriteSize });
  tappedNpc = touch ? hit.id : null;
  if (hit.profile) {
    mapSurface.dispatchEvent(new CustomEvent("waterfront:roamer-select", { detail: { ...hit.profile, focus } }));
  } else if (open && hit.index !== undefined) {
    mapSurface.dispatchEvent(new CustomEvent("waterfront:leader-select", { detail: { index: hit.index, focus } }));
  } else mapSurface.dispatchEvent(new Event("waterfront:leader-clear"));
}

characterProfiles.addEventListener("toggle", renderNearbyProfiles);
characterDetails.addEventListener("click", () => {
  const hit = nearbyProfiles().find(actor => actor.id === characterPick.value);
  if (hit) inspectNpc(hit, false, characterDetails);
  else renderNearbyProfiles();
});

function updateHover() {
  if (!hoverPoint || mousePan || editing) return;
  const rect = mapSurface.getBoundingClientRect();
  const hit = npcAt((hoverPoint.x - rect.left) * mapWidth / rect.width,
    (hoverPoint.y - rect.top) * mapHeight / rect.height - northSeaHeight);
  mapSurface.classList.toggle("is-npc", Boolean(hit));
  if (hit?.id === hoveredNpc) return;
  hoveredNpc = hit?.id;
  if (hit && hit.pausable !== false) pauseNpc(hit.id);
}
function paintMap() {
  if (!window.waterfrontAccess.canPlay()) return;
  const width = mapScroll.clientWidth;
  const height = mapScroll.clientHeight;
  if (!width || !height || !mapSurface.clientWidth || !mapSurface.clientHeight) return;
  // Render the visible window, not a magnified bitmap of the entire island.
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 4096 / Math.max(width, height),
    Math.sqrt(8_000_000 / (width * height)));
  const pixelWidth = Math.round(width * pixelRatio);
  const pixelHeight = Math.round(height * pixelRatio);
  if (mapView.width !== pixelWidth || mapView.height !== pixelHeight) {
    mapView.width = pixelWidth;
    mapView.height = pixelHeight;
  }
  const scaleX = pixelWidth / width;
  const scaleY = pixelHeight / height;
  ctx.resetTransform();
  ctx.clearRect(0, 0, pixelWidth, pixelHeight);
  ctx.setTransform(mapSurface.clientWidth / mapWidth * scaleX, 0, 0,
    mapSurface.clientHeight / mapHeight * scaleY,
    -mapScroll.scrollLeft * scaleX, (northSeaHeight * mapSurface.clientHeight / mapHeight - mapScroll.scrollTop) * scaleY);
  ctx.imageSmoothingEnabled = false;

  npcHits = [];
  fxVisible = visibleTiles();
  const priorMarker = companion?.active?.objective;
  const showCompanion = companion && companionAppearance && !editing && !document.hidden;
  companionPosition = showCompanion
    ? companion.step(player, performance.now(), { reducedMotion: reducedMotion.matches })
    : null;
  const marker = companion?.active?.objective;
  if (showCompanion && priorMarker && marker && !priorMarker.visited) {
    if (priorMarker.x !== marker.x || priorMarker.y !== marker.y) {
      tileEffect('arrive', priorMarker);
      tileEffect('npc-job', marker);
    } else if (marker.visited) tileEffect('arrive', marker);
  }
  const companionView = companionPosition && {
    position: companionPosition, appearance: companionAppearance, encounter: companion.active, shared: sharedMotion.frame(performance.now(), reducedMotion.matches),
  };
  const encounter = companionView?.encounter;
  taskGiverId = encounter?.objective?.visited && !encounter.complete ? encounter.target.id : undefined;
  taskGiverPoint = undefined;
  scheduleCompanionCatchup();
  const renderedFactions = window.drawWaterfront(ctx, rows, { ...player, faction: selectedAvatar }, district, editing ? null : sceneTime,
    null, editing ? [] : leaderStates, selectedAvatar,
    editing || document.hidden ? null : ambientConversations, fxVisible, editing ? null : inspection,
    streamDetailArt ? requestMapPaint : null, companionView,
    editing || document.hidden ? null : harborStories?.frame(rows, sceneTime === null),
    editing || document.hidden ? null : effects) ?? [];
  factionHits = editing ? [] : renderedFactions;
  kaijuWarning.hidden = editing || !window.harborKaijuActive(rows);
  if (compactArtReady && !streamDetailArt) {
    streamDetailArt = true;
    requestMapPaint();
  }
  updateHover();
  renderNearbyProfiles();
  mapSurface.dispatchEvent(new Event('waterfront:map-painted'));
  renderTaskMarker(showCompanion && marker);
  if (editing) {
    ctx.strokeStyle = "#fce5a2";
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, mapWidth - 2, initial.length * tileSize - 2);
    ctx.strokeRect(editorCursor.x * tileSize + 2, editorCursor.y * tileSize + 2, tileSize - 4, tileSize - 4);
  }
}

function draw() {
  paintMap();
  const { x, y } = editing ? editorCursor : player;
  locationLabel.textContent = tiles[rows[y][x]].name + " · " + (x + 1) + ", " + (y + 1);
}

function stopCompanionCatchup() {
  clearTimeout(companionCatchup);
  companionCatchup = undefined;
  companionCatchupStalls = 0;
}

function scheduleCompanionCatchup() {
  if (!reducedMotion.matches || !companionPosition || !companion.following ||
      Math.abs(player.x - companionPosition.x) + Math.abs(player.y - companionPosition.y) <= 1) {
    stopCompanionCatchup();
    return;
  }
  if (companionCatchup !== undefined) return;
  // Reduced motion omits the ambient paint loop. Start each comparison here,
  // so movement from an intervening paint counts even if the next step is cooling down.
  const before = companionPosition;
  companionCatchup = setTimeout(() => {
    companionCatchup = undefined;
    paintMap();
    if (companionCatchup === undefined) return;
    const moved = companionPosition && (companionPosition.x !== before.x || companionPosition.y !== before.y);
    companionCatchupStalls = moved ? 0 : companionCatchupStalls + 1;
    if (companionCatchupStalls >= 3) stopCompanionCatchup();
  }, 150);
}

function findRoute(start, goal, canWalk) {
  const queue = [{ ...start, previous: null }];
  const seen = new Set([start.x + "," + start.y]);
  for (const step of queue) {
    if (step.x === goal.x && step.y === goal.y) {
      const route = [];
      for (let node = step; node.previous; node = node.previous) route.push(node);
      return route.reverse();
    }
    for (const [dx, dy] of Object.values(directions)) {
      const x = step.x + dx;
      const y = step.y + dy;
      const key = x + "," + y;
      if (!seen.has(key) && canWalk(x, y)) {
        seen.add(key);
        queue.push({ x, y, previous: step });
      }
    }
  }
  return null;
}

function stopWalking() {
  clearTimeout(walkTimer);
  player.frame = 0;
}

function walkTo(x, y, feedback = false) {
  stopWalking();
  const route = findRoute(player, { x, y }, (col, row) => walkable(rows[row]?.[col]));
  if (!route) {
    if (feedback) tileEffect('blocked', { x, y });
    draw();
    locationLabel.textContent += " · No walking route";
    return;
  }
  if (feedback && route.length) tileEffect('waypoint', { x, y });
  function advance(index) {
    const step = route[index];
    if (!step) return;
    const facing = step.x < player.x ? 1 : step.x > player.x ? 2 : step.y < player.y ? 3 : 0;
    if (feedback && !reducedMotion.matches) {
      if (index > 0 && player.facing !== facing) tileEffect('turn', step);
      else if (index % 3 === 0) tileEffect('footstep', step);
    }
    player = { x: step.x, y: step.y, facing, frame: 1 + index % 3 };
    draw();
    walkTimer = setTimeout(() => {
      if (index + 1 < route.length) advance(index + 1);
      else {
        player.frame = 0;
        if (feedback) tileEffect('arrive', player);
        draw();
      }
    }, 180);
  }
  draw();
  advance(0);
}

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(sandboxRows));
    hasUnsavedMapEdits = false;
    status.textContent = "Saved in this browser.";
  } catch {
    hasUnsavedMapEdits = true;
    status.textContent = "Browser storage is unavailable. Download the map to keep your edits.";
  }
}

function setEditing(enabled) {
  if (enabled === editing) return;
  if (enabled) {
    const encounter = companion?.active;
    if (encounter && !encounter.complete || viewport.hasAttribute("data-leader-question-pending")) {
      status.textContent = "Finish your current interaction before editing.";
      return;
    }
    if (!window.dispatchEvent(new Event("waterfront:before-map-sandbox", { cancelable: true }))) {
      status.textContent = "Finish your shared companion match before editing.";
      return;
    }
  }
  stopWalking();
  editing = enabled;
  if (editing) {
    liveView = { player: { ...player }, zoom, left: mapScroll.scrollLeft, top: mapScroll.scrollTop };
    rows = sandboxRows;
    editorCursor = { x: player.x, y: player.y };
    if (!walkable(rows[player.y][player.x])) player = { ...spawn };
    mapSurface.dispatchEvent(new Event("waterfront:leader-clear"));
  } else {
    rows = initial;
    player = liveView.player;
    zoom = liveView.zoom;
    applyZoomSize();
    mapScroll.scrollLeft = liveView.left;
    mapScroll.scrollTop = liveView.top;
    liveView = null;
  }
  clearHover();
  tappedNpc = null;
  resetIdleWalk();
  viewport.toggleAttribute("data-sandbox", editing);
  sandboxNotice.hidden = !editing;
  mapSurface.dataset.editing = String(editing);
  mapSurface.setAttribute("aria-describedby", editing ? "map-editor-help" : "movement-help");
  mapSurface.setAttribute("aria-label", editing ? "Local Waterfront map editor" : "Waterfront map");
  edit.setAttribute("aria-pressed", String(editing));
  status.textContent = editing ? "Select a square to place a tile." : "Live Waterfront resumed.";
  window.dispatchEvent(new Event("waterfront:map-sandbox"));
  syncAnimation();
  draw();
}
edit.addEventListener("click", () => {
  setEditing(!editing);
  if (editing) mapSurface.focus({ preventScroll: true });
});
document.querySelector("#map-sandbox-exit").addEventListener("click", () => {
  setEditing(false);
  mapSurface.focus({ preventScroll: true });
});
document.querySelector("#editor").addEventListener("toggle", event => {
  if (!event.currentTarget.open && editing) setEditing(false);
});
mapSurface.addEventListener("click", event => {
  if (!window.waterfrontAccess.canPlay() || performance.now() < ignoreTapUntil) return;
  const rect = mapSurface.getBoundingClientRect();
  const mapX = (event.clientX - rect.left) * mapWidth / rect.width;
  const mapY = (event.clientY - rect.top) * mapHeight / rect.height - northSeaHeight;
  const x = Math.floor(mapX / tileSize);
  const y = Math.floor(mapY / tileSize);
  if (x < 0 || x >= columns || y < 0 || y >= initial.length) return;
  if (!editing) {
    const hit = npcAt(mapX, mapY);
    if (hit) {
      inspectNpc(hit, event.pointerType === "touch" || event.sourceCapabilities?.firesTouchEvents);
      return;
    }
    tappedNpc = null;
    mapSurface.dispatchEvent(new Event("waterfront:leader-clear"));
    walkTo(x, y, true);
    return;
  }
  editorCursor = { x, y };
  editTile(x, y);
});

mapSurface.addEventListener("keydown", event => {
  if (event.target !== mapSurface || !window.waterfrontAccess.canPlay() || event.isComposing ||
      event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
  const direction = arrows[event.key];
  if (direction) {
    event.preventDefault();
    const point = editing ? editorCursor : player;
    const [dx, dy] = direction;
    const next = { x: point.x + dx, y: point.y + dy };
    if (editing) {
      if (!rows[next.y]?.[next.x]) return;
      editorCursor = next;
      draw();
    } else {
      resetIdleWalk();
      if (!walkable(rows[next.y]?.[next.x])) {
        stopWalking();
        draw();
        keyboardStatus.textContent = "Blocked. " + locationLabel.textContent;
        return;
      }
      mapSurface.dispatchEvent(new Event("waterfront:leader-clear"));
      walkTo(next.x, next.y, !event.repeat);
    }
    keepTileVisible(next);
    keyboardStatus.textContent = locationLabel.textContent;
  } else if (editing && event.key === " ") {
    event.preventDefault();
    if (!event.repeat) editTile(editorCursor.x, editorCursor.y);
  } else if (!editing && event.key === "Enter") {
    event.preventDefault();
    if (event.repeat) return;
    const hit = nearbyProfiles().sort((a, b) => profileDistance(a) - profileDistance(b))[0];
    if (hit) inspectNpc(hit, false, mapSurface);
    else keyboardStatus.textContent = "No character profiles nearby. Move closer and try again.";
  }
});

function editTile(x, y) {
  const tile = select.value;
  if (!Object.hasOwn(tiles, tile)) {
    status.textContent = "Choose a terrain tile first.";
    return;
  }
  if ((x >= district.harborWidth || y >= district.harborHeight) && !"~pmtf".includes(tile)) {
    status.textContent = "Choose water, a trail, meadow, trees or flowers for the island.";
    return;
  }
  if (x === spawn.x && y === spawn.y && !walkable(tile)) {
    status.textContent = "Keep the starting square walkable.";
    return;
  }
  sandboxRows[y] = sandboxRows[y].slice(0, x) + tile + sandboxRows[y].slice(x + 1);
  if (!walkable(rows[player.y][player.x])) player = { ...spawn };
  save();
  draw();
}
document.querySelector("#download").addEventListener("click", () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ name: district.name, rows: sandboxRows }, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "luminas-waterfront.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
document.querySelector("#reset").addEventListener("click", () => {
  if (!window.confirm("Reset your browser’s map to the original layout?")) return;
  sandboxRows = [...initial];
  if (editing) rows = sandboxRows;
  save();
  draw();
});
const compactMap = window.matchMedia("(max-width: 739px)").matches;
const maxZoom = 3;
let zoom = compactMap ? 1.1 : 1.6;
let pinch = null;
let mapTouchActive = false;
let ignoreTapUntil = 0;

function minimumZoom() {
  // Keep the map filling the viewport while either axis can still be panned.
  return Math.min(1, Math.max(0.45, mapScroll.clientWidth / mapWidth, mapScroll.clientHeight / mapHeight));
}

function applyZoomSize() {
  const width = mapScroll.clientWidth;
  const height = mapScroll.clientHeight;
  if (!width || !height) return;
  zoom = Math.max(minimumZoom(), Math.min(maxZoom, zoom));
  mapSurface.style.width = Math.round(mapWidth * zoom) + "px";
  mapSurface.style.height = Math.round(mapHeight * zoom) + "px";
  mapView.style.width = mapScroll.clientWidth + "px";
  mapView.style.height = mapScroll.clientHeight + "px";
  paintMap();
}

function visibleTiles() {
  const tileWidth = mapSurface.clientWidth / columns;
  const tileHeight = mapSurface.clientHeight / displayRows;
  return {
    left: Math.max(0, Math.floor(mapScroll.scrollLeft / tileWidth) - 2),
    top: Math.max(0, Math.floor(mapScroll.scrollTop / tileHeight) - northSeaRows - 2),
    right: Math.min(columns, Math.ceil((mapScroll.scrollLeft + mapScroll.clientWidth) / tileWidth) + 2),
    bottom: Math.min(initial.length, Math.ceil((mapScroll.scrollTop + mapScroll.clientHeight) / tileHeight) - northSeaRows + 2),
  };
}

let scrollPaint;
function requestMapPaint() {
  if (scrollPaint) return;
  scrollPaint = requestAnimationFrame(() => {
    scrollPaint = null;
    paintMap();
  });
}
const harborStories = window.connectWaterfrontStories?.({
  access: () => window.waterfrontAccess.canPlay(),
  api: () => window.MOONBOYS_API?.getApiBase?.(),
  submitContribution: storyId => editing
    ? Promise.resolve({ error: "published_map_required" }) : window.waterfrontAccess.contributeToStory(storyId),
  findRoute,
  log: document.querySelector('#waterfront-stories'),
  repaint: requestMapPaint,
  center: centerWaterEncounter,
});
let kaijuKeyTimer;
function triggerKaiju(landfall) {
  if (!window.waterfrontAccess.canPlay() || editing || viewport.querySelector("dialog[open]")) return;
  const location = landfall ? window.summonHarborLandfall(rows) : window.summonHarborKaiju(rows);
  if (!location) return;
  centerWaterEncounter(location);
}

function centerWaterEncounter(location) {
  mapScroll.scrollLeft = location.x * mapSurface.clientWidth / columns - mapScroll.clientWidth / 2;
  mapScroll.scrollTop = (location.y + northSeaRows) * mapSurface.clientHeight / displayRows - mapScroll.clientHeight / 2;
  requestMapPaint();
}

function screenTile({ x, y }) {
  return {
    x: (x + 0.5) * mapSurface.clientWidth / columns - mapScroll.scrollLeft,
    y: (y + 0.5 + northSeaRows) * mapSurface.clientHeight / displayRows - mapScroll.scrollTop,
  };
}

function keepTileVisible(tile) {
  const { x, y } = screenTile(tile);
  const margin = tileSize * zoom;
  if (x < margin || x > mapScroll.clientWidth - margin || y < margin || y > mapScroll.clientHeight - margin) {
    centerWaterEncounter({ x: tile.x + 0.5, y: tile.y + 0.5 });
  }
}

function renderTaskMarker(marker) {
  const point = marker?.visited && taskGiverPoint
    ? { x: taskGiverPoint.x - 0.5, y: taskGiverPoint.y - 0.5 } : marker;
  if (!point || marker.visited && !taskGiverPoint) {
    taskMarker.hidden = true;
    return;
  }
  const { x, y } = screenTile(point);
  const vertical = y < 0 ? "north" : y > mapScroll.clientHeight ? "south" : "";
  const horizontal = x < 0 ? "west" : x > mapScroll.clientWidth ? "east" : "";
  const direction = vertical + horizontal;
  taskMarker.hidden = !direction;
  const text = (marker.visited ? "Task giver · " : "Task marker · ") + direction;
  if (direction && taskMarker.textContent !== text) taskMarker.textContent = text;
}

function showTaskMarker() {
  const marker = companion?.active?.objective;
  if (editing || !window.waterfrontAccess.canPlay() || !marker || marker.visited) return;
  centerWaterEncounter({ x: marker.x + 0.5, y: marker.y + 0.5 });
  mapSurface.focus({ preventScroll: true });
  keyboardStatus.textContent = marker.label + " · " + (marker.x + 1) + ", " + (marker.y + 1);
}

function showTaskGiver() {
  const encounter = companion?.active;
  if (editing || !window.waterfrontAccess.canPlay() || !taskGiverPoint ||
      !encounter?.objective?.visited || encounter.complete || encounter.target.id !== taskGiverId) return;
  centerWaterEncounter(taskGiverPoint);
  mapSurface.focus({ preventScroll: true });
  keyboardStatus.textContent = "Return to " + encounter.target.name + " to report back.";
}
taskMarker.addEventListener("click", () => {
  if (companion?.active?.objective?.visited) showTaskGiver();
  else showTaskMarker();
});

window.addEventListener("keydown", event => {
  const key = event.key.toLowerCase();
  if ((key !== "k" && key !== "l") || event.defaultPrevented || event.repeat || event.isComposing ||
      event.ctrlKey || event.altKey || event.metaKey || editing || !window.waterfrontAccess.canPlay() ||
      viewport.querySelector("dialog[open]") ||
      event.target instanceof Element && (event.target.isContentEditable ||
        event.target.closest("input, textarea, select, [role='textbox']"))) return;
  event.preventDefault();
  if (key === "l") {
    const location = window.summonHarborNessie(rows, performance.now() / 1000);
    if (location) centerWaterEncounter(location);
    return;
  }
  if (kaijuKeyTimer !== undefined) {
    clearTimeout(kaijuKeyTimer);
    kaijuKeyTimer = undefined;
    triggerKaiju(true);
  } else {
    kaijuKeyTimer = setTimeout(() => {
      kaijuKeyTimer = undefined;
      triggerKaiju(false);
    }, 300);
  }
});
mapScroll.addEventListener("scroll", requestMapPaint, { passive: true });

function zoomMap(scale, fromX, fromY, toX = fromX, toY = fromY) {
  const before = mapSurface.getBoundingClientRect();
  const mapX = (fromX - before.left) / before.width;
  const mapY = (fromY - before.top) / before.height;
  zoom = scale;
  applyZoomSize();
  const after = mapSurface.getBoundingClientRect();
  mapScroll.scrollLeft += after.left + mapX * after.width - toX;
  mapScroll.scrollTop += after.top + mapY * after.height - toY;
  paintMap();
}

const infoButton = document.querySelector("#map-info");
const infoPanel = document.querySelector("#map-tools");
infoButton.addEventListener("click", () => {
  infoPanel.hidden = !infoPanel.hidden;
  infoButton.setAttribute("aria-expanded", String(!infoPanel.hidden));
  renderNearbyProfiles();
});
infoPanel.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    infoButton.click();
    infoButton.focus();
  }
});

// Listen only on the map's own scroll surface. Sibling HUD panels,
// companion dialogs, controls and future overlays retain native scrolling.
mapScroll.addEventListener("wheel", event => {
  if (event.deltaY === 0) return;
  event.preventDefault();
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? mapScroll.clientHeight : 1;
  const delta = Math.max(-160, Math.min(160, event.deltaY * unit));
  zoomMap(zoom * Math.exp(-delta * 0.0025), event.clientX, event.clientY);
}, { capture: true, passive: false });

function zoomFromCenter(factor) {
  const rect = mapScroll.getBoundingClientRect();
  zoomMap(zoom * factor, rect.left + rect.width / 2, rect.top + rect.height / 2);
}
document.querySelector("#zoom-in").addEventListener("click", () => zoomFromCenter(1.25));
document.querySelector("#zoom-out").addEventListener("click", () => zoomFromCenter(0.8));
const fullscreenButton = document.querySelector("#map-fullscreen");
fullscreenButton.hidden = !document.fullscreenEnabled || !viewport.requestFullscreen;
fullscreenButton.addEventListener("click", async () => {
  try {
    if (document.fullscreenElement === viewport) await document.exitFullscreen();
    else await viewport.requestFullscreen();
  } catch {
    locationLabel.textContent = "Fullscreen unavailable";
  }
});
document.addEventListener("fullscreenchange", () => {
  fullscreenButton.textContent = document.fullscreenElement === viewport ? "Exit fullscreen" : "Fullscreen";
});

function pinchPosition(touches) {
  const [a, b] = [touches[0], touches[1]];
  return {
    distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
    x: (a.clientX + b.clientX) / 2,
    y: (a.clientY + b.clientY) / 2
  };
}

mapScroll.addEventListener("touchstart", event => {
  mapTouchActive = true;
  if (event.touches.length !== 2) return;
  event.preventDefault();
  pinch = pinchPosition(event.touches);
  ignoreTapUntil = Infinity;
}, { passive: false });

mapScroll.addEventListener("touchmove", event => {
  if (!pinch || event.touches.length !== 2) return;
  event.preventDefault();
  const next = pinchPosition(event.touches);
  if (pinch.distance > 0 && next.distance > 0) {
    zoomMap(zoom * next.distance / pinch.distance, pinch.x, pinch.y, next.x, next.y);
  }
  pinch = next;
}, { passive: false });

for (const name of ["touchend", "touchcancel"]) {
  mapScroll.addEventListener(name, event => {
    if (event.touches.length < 2) pinch = null;
    if (event.touches.length === 0) mapTouchActive = false;
    if (ignoreTapUntil === Infinity && event.touches.length === 0) {
      ignoreTapUntil = performance.now() + 350;
    }
  });
}

let mousePan = null;
mapSurface.addEventListener("pointerdown", event => {
  if (!window.waterfrontAccess.canPlay() || event.pointerType !== "mouse" || event.button !== 0 || editing) return;
  mousePan = {
    id: event.pointerId, x: event.clientX, y: event.clientY,
    left: mapScroll.scrollLeft, top: mapScroll.scrollTop, active: false
  };
  mapSurface.setPointerCapture(event.pointerId);
});
function clearHover() {
  hoverPoint = null;
  hoveredNpc = null;
  mapSurface.classList.remove("is-npc");
}
mapSurface.addEventListener("pointerleave", clearHover);
mapSurface.addEventListener("pointermove", event => {
  if (!mousePan || mousePan.id !== event.pointerId) {
    if (event.pointerType === "mouse" && window.waterfrontAccess.canPlay() && !editing) {
      hoverPoint = { x: event.clientX, y: event.clientY };
      updateHover();
    }
    return;
  }
  const dx = event.clientX - mousePan.x;
  const dy = event.clientY - mousePan.y;
  if (!mousePan.active && Math.hypot(dx, dy) < 6) return;
  mousePan.active = true;
  clearHover();
  mapSurface.classList.add("is-panning");
  mapScroll.scrollLeft = mousePan.left - dx;
  mapScroll.scrollTop = mousePan.top - dy;
});
for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) {
  mapSurface.addEventListener(name, event => {
    if (mousePan?.id !== event.pointerId) return;
    if (mousePan.active) ignoreTapUntil = performance.now() + 150;
    mousePan = null;
    mapSurface.classList.remove("is-panning");
  });
}

window.addEventListener("resize", applyZoomSize);
document.addEventListener("fullscreenchange", applyZoomSize);
let centered = false;
window.addEventListener("waterfront:access", () => {
  if (window.waterfrontAccess.canPlay()) {
    const name = waterfrontCharacterNames[factionIds.indexOf(window.waterfrontAccess.faction())];
    playerFaction.textContent = "Your representative · " + name;
    applyZoomSize();
    if (!centered) {
      const spawnCenter = (spawn.x + 0.5) * mapSurface.clientWidth / columns;
      mapScroll.scrollLeft = Math.max(0, spawnCenter - mapScroll.clientWidth / 2);
      const waterfrontCenter = (spawn.y - 1 + northSeaRows) * mapSurface.clientHeight / displayRows;
      mapScroll.scrollTop = Math.max(0, waterfrontCenter - mapScroll.clientHeight / 2);
      centered = true;
    }
    draw();
    loadBuildDiscussion();
  } else {
    if (editing) setEditing(false);
    taskMarker.hidden = true;
    keyboardStatus.textContent = "";
    stopWalking();
    harborStories?.resetRoutes();
    clearTimeout(kaijuKeyTimer);
    kaijuKeyTimer = undefined;
    selectedAvatar = null;
    avatar.value = "";
    clearHover();
    tappedNpc = null;
    npcPauses.clear();
    clearTimeout(inspectionTimer);
    stopCompanionCatchup();
    companion?.reset();
    companionAppearance = companionPosition = null;
    sharedMotion.clear();
    companion?.setJournal(null);
  }
  syncAnimation();
});
window.loadWaterfrontSprites().then(() => {
  compactArtReady = true;
  requestMapPaint();
});

let frameId;
function animateHarbor(now) {
  if (sceneTime === null || now / 1000 - sceneTime >= 1 / 18) {
    sceneTime = now / 1000;
    paintMap();
  }
  frameId = requestAnimationFrame(animateHarbor);
}

function syncAnimation() {
  cancelAnimationFrame(frameId);
  if (!window.waterfrontAccess.canPlay() || document.hidden || editing) effects?.clear();
  if (!window.waterfrontAccess.canPlay() || document.hidden || editing || reducedMotion.matches) {
    sceneTime = null;
    paintMap();
    return;
  }
  frameId = requestAnimationFrame(animateHarbor);
}
setInterval(() => {
  if (selectedAvatar === null || !window.waterfrontAccess.canPlay() || document.hidden || editing ||
      reducedMotion.matches || performance.now() - avatarIdleSince < 25_000 ||
      player.frame || ambientConversations.holds("leader:" + selectedAvatar) || !infoPanel.hidden ||
      viewport.querySelector("dialog[open], .leader-map-details:not([hidden])") ||
      viewport.hasAttribute("data-leader-question-pending")) return;
  const route = natureRoute(rows, district);
  if (idleRouteIndex === null) {
    const distance = point => Math.abs(player.x - point.x) + Math.abs(player.y - point.y);
    idleRouteIndex = route.reduce((nearest, point, index) =>
      distance(point) < distance(route[nearest]) ? index : nearest, 0);
  }
  const next = route[idleRouteIndex];
  if (next.x === player.x && next.y === player.y) idleRouteIndex = (idleRouteIndex + 1) % route.length;
  const target = route[idleRouteIndex];
  walkTo(target.x, target.y);
}, 1_800);
document.addEventListener("visibilitychange", syncAnimation);
reducedMotion.addEventListener("change", syncAnimation);
syncAnimation();

// Players choose when to release their seat and load the latest build.
const refreshInterval = 20 * 60 * 1000;
const refreshDeadline = Date.now() + refreshInterval;
const refreshButton = document.querySelector('#waterfront-refresh');
const refreshStatus = document.querySelector('#waterfront-refresh-status');
let refreshing = false;
function refreshWaterfront() {
  if (!refreshButton || Date.now() < refreshDeadline || !refreshButton.hidden) return;
  refreshButton.hidden = false;
  if (refreshStatus) refreshStatus.hidden = false;
  refreshStatus.textContent = 'You can reload Waterfront when you’re ready for the latest build.';
}
refreshButton?.addEventListener('click', async () => {
  if (!window.waterfrontAccess.canPlay() || refreshing) return;
  const encounter = companion?.active;
  if (hasUnsavedMapEdits || editing || mapTouchActive || mousePan || player.frame ||
      encounter && !encounter.complete || window.waterfrontSharedMatchActive?.() ||
      viewport.querySelector('dialog[open]') || viewport.hasAttribute('data-leader-question-pending')) {
    refreshStatus.textContent = 'Finish your movement, activity, match or edit before reloading.';
    return;
  }
  const journal = window.waterfrontJournalSaveStatus?.();
  if (journal?.saving) {
    refreshStatus.textContent = 'Wait for your companion journal to finish saving before reloading.';
    return;
  }
  if (journal?.failed && !window.confirm('You have unsaved companion activities. Reload anyway?')) {
    refreshStatus.textContent = 'Open Companion to retry the journal save.';
    return;
  }
  refreshing = true;
  refreshButton.disabled = true;
  await window.waterfrontAccess.reload();
});
setTimeout(refreshWaterfront, refreshInterval);
window.addEventListener('pageshow', refreshWaterfront);
setInterval(() => {
  if (window.waterfrontAccess.canPlay() && !document.hidden) loadBuildDiscussion();
}, 60000);
document.addEventListener("visibilitychange", () => {
  if (window.waterfrontAccess.canPlay() && !document.hidden) loadBuildDiscussion();
});

window.waterfrontMapLoaded = true;
if (companion) {
  const available = () => Boolean(companionAppearance && !editing && window.waterfrontAccess.canPlay());
  function nearbyCompanionTargets() {
    if (!available()) return [];
    return npcHits.flatMap(hit => {
      const actions = companion.actionsFor(hit, player, tileSize);
      const target = actions.length ? companion.targetFor(hit) : null;
      return target ? [{ ...target, actions }] : [];
    });
  }

  window.waterfrontCompanionMap = Object.freeze({
    setAppearance(option) {
      if (!window.waterfrontAccess.canPlay()) return;
      companionAppearance = option?.id && option.id !== "off" ? option : null;
      if (!companionAppearance) companionPosition = null;
      requestMapPaint();
    },
    setFollowing(following) {
      if (!available()) return false;
      companion.setFollowing(following);
      companionEffect(following ? 'follow' : 'stay');
      requestMapPaint();
      return true;
    },
    setJournal(journal) {
      companion.setJournal(journal);
      requestMapPaint();
    },
    setShared(players) {
      sharedMotion.update(window.waterfrontAccess.canPlay() && !editing ? players : [], performance.now());
      requestMapPaint();
    },
    snapshot() {
      return {
        following: companion.following, encounter: editing ? null : companion.active,
        taskGiverAvailable: Boolean(taskGiverPoint),
        position: companionPosition ? { ...companionPosition } : null,
        explorer: editing || !window.waterfrontAccess.canPlay() ? null
          : { x: player.x, y: player.y, facing: player.facing ?? 0, avatar: selectedAvatar },
        targets: nearbyCompanionTargets(),
      };
    },
    showTaskMarker, showTaskGiver,
    perform(action, id) {
      if (!available()) return { ok: false, code: "companion_unavailable" };
      const hit = npcHits.find(actor => actor.id === id);
      const result = companion.interact(action, hit, player, tileSize, performance.now());
      if (result.ok) {
        if (action === "play" || action === "spar") pauseNpc(hit.id);
        if (result.encounter.objective) tileEffect('npc-job', result.encounter.objective);
        if (action === "talk") companionEffect('npc-hello');
        if (action === "play" || action === "spar") companionEffect('npc-offer');
      }
      requestMapPaint();
      return result;
    },
    advance(choice) {
      if (!available()) return { ok: false, code: "companion_unavailable" };
      const before = companion.active;
      const hit = npcHits.find(actor => actor.id === before?.target.id);
      const result = companion.advance(choice, player, tileSize, performance.now(), hit);
      if (result.ok) {
        const { encounter } = result;
        if (choice === 'report') companionEffect('task-complete');
        else {
          if (!reducedMotion.matches) companionEffect('move-' + choice);
          const verdict = encounter.wins > before.wins ? 'win' : encounter.losses > before.losses ? 'loss' : 'draw';
          companionEffect('round-' + verdict, { delay: 230 });
        }
      }
      requestMapPaint();
      return result;
    },
    dismiss() {
      companion.cancel();
      requestMapPaint();
    },
  });
  window.dispatchEvent(new Event("waterfront:companion-map-ready"));
}
