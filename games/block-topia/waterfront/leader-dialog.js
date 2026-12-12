import { listDesktopModels, resolveDesktopDialogue } from './desktop-dialogue.mjs?v=1';
import { mountLeaderMemory } from './leader-memory.js?v=2';
import { LEADERS } from '/js/waterfront-faction-identities.mjs?v=2';
import { waterfrontWorksite } from '/js/waterfront-worksites.mjs?v=1';
import {
  clanLeaderQuestionError, clanLeaderSourceLinks, getClanLeaderBoard, mountClanLeaderDialog, sendClanLeaderQuestion, sendClanLeaderRequest,
} from '/js/clan-leader-dialog.js?lore=8';

const names = new Map(Object.entries(LEADERS).map(([id, profile]) => [id, profile.character]));
const keys = Array.from(names.keys());
const pick = document.querySelector('#map-leader-faction');
const controls = document.querySelector('#map-leader-controls');
for (const [key, name] of names) pick.add(new Option(name, key));
controls.hidden = false;

const map = document.querySelector('#map');
const mapViewport = document.querySelector('.viewport');
const mapScroller = document.querySelector('.map-scroll');
const openSlowdown = mountClanLeaderDialog(mapViewport, refresh);

const details = document.createElement('section');
details.className = 'leader-map-details';
details.setAttribute('aria-labelledby', 'leader-map-name');
details.hidden = true;
details.innerHTML = `
  <button type="button" data-close aria-label="Close character details">×</button>
  <h2 id="leader-map-name" tabindex="-1"></h2>
  <p data-leader-status><span data-role></span> <span data-activity></span></p>
  <section class="leader-map-reply" data-map-reply aria-labelledby="leader-map-reply-title" hidden>
    <details open>
      <summary id="leader-map-reply-title">Latest reply</summary>
      <div data-map-reply-body></div>
    </details>
  </section>
  <div class="leader-world-life" data-world-life hidden>
    <p><span data-world-work-label>Current work</span><br><strong data-world-job></strong><br><span data-world-phase></span></p>
    <details>
      <summary>World journal</summary>
      <p data-world-updated></p>
      <button type="button" data-find-leader hidden>Find them</button>
      <h3>Recent activity</h3>
      <ul data-world-events></ul>
      <h3>Relationships</h3>
      <ul data-world-relationships></ul>
    </details>
  </div>
  <a data-character-page>Character wiki</a>
  <button type="button" data-ask>Ask a question</button>
  <button type="button" data-slow>Leader slowdowns</button>`;

const questionBox = document.createElement('dialog');
questionBox.className = 'clan-leader-dialog';
questionBox.setAttribute('aria-labelledby', 'leader-question-title');
questionBox.innerHTML = `
  <h2 id="leader-question-title"></h2>
  <form class="leader-question-form">
    <p><a data-character-page>Character wiki</a></p>
    <label>Question <textarea rows="3" maxlength="600" required></textarea></label>
    <p data-world-prompt hidden>Try asking about their current work, recent events or relationships.</p>
    <button type="button" data-mic>Use microphone</button>
    <p data-mic-status role="status"></p>
    <p data-memory-indicator hidden></p>
    <details data-memory>
      <summary>Conversation memory</summary>
      <p>Save new conversations for 90 days. Your saved chats are private to this account.</p>
      <label><input type="checkbox" data-memory-save disabled> Save my NPC conversations</label>
      <p data-memory-status role="status"></p>
      <label>Talk as <select data-memory-speaker>
        <option value="player">Myself</option>
        <option value="moonpet" disabled>My selected Moonpet</option>
        <option value="character">My Waterfront character</option>
      </select></label>
      <button type="button" data-memory-read>View conversation history</button>
      <button type="button" data-memory-clear>Clear this conversation</button>
      <button type="button" data-memory-confirm hidden>Confirm clear</button>
      <section data-memory-history hidden aria-label="Conversation history">
        <p data-memory-empty hidden>No saved exchanges yet.</p>
        <button type="button" data-memory-older hidden>Load earlier exchanges</button>
        <ol></ol>
      </section>
    </details>
    <details data-desktop>
      <summary>Ollama on this PC</summary>
      <p>Your PC can answer World Journal questions from public game data. Saved conversations use the usual reply service.</p>
      <p><a href="https://github.com/Crypto-Moonboys/Crypto-Moonboys.github.io/blob/main/games/block-topia/waterfront/README.md#ollama-on-your-pc" target="_blank" rel="noopener">Set up desktop replies</a></p>
      <button type="button" data-desktop-connect>Find local models</button>
      <label data-desktop-options hidden>Model <select data-desktop-model></select></label>
      <label><input type="checkbox" data-desktop-enabled disabled> Use my PC for World Journal replies</label>
      <p data-desktop-status role="status"></p>
    </details>
    <p>10 chat questions total across all faction leaders per UTC day. Use Leader slowdowns for the separate free slowdown.</p>
    <button type="submit">Send</button>
    <button type="button" data-cancel>Cancel</button>
  </form>`;
const input = questionBox.querySelector('textarea');
const memoryPanel = mountLeaderMemory(questionBox, sendClanLeaderRequest, (owner, npc, speaker) => {
  histories.delete(owner + ':' + npc + ':' + speaker);
});
const microphone = questionBox.querySelector('[data-mic]');
const microphoneStatus = questionBox.querySelector('[data-mic-status]');
let voiceRequest;
const desktop = questionBox.querySelector('[data-desktop]');
const desktopConnect = desktop.querySelector('[data-desktop-connect]');
const desktopOptions = desktop.querySelector('[data-desktop-options]');
const desktopModel = desktop.querySelector('[data-desktop-model]');
const desktopEnabled = desktop.querySelector('[data-desktop-enabled]');
const desktopStatus = desktop.querySelector('[data-desktop-status]');
let desktopRequest;
let replyRequest;

desktopConnect.addEventListener('click', async () => {
  if (!window.waterfrontAccess.canPlay()) return;
  const request = new AbortController();
  desktopRequest = request;
  desktopConnect.disabled = true;
  desktopEnabled.disabled = true;
  desktopStatus.textContent = 'Checking Ollama on this PC…';
  const current = desktopModel.value;
  try {
    const models = await listDesktopModels({ signal: request.signal });
    if (request.signal.aborted) return;
    desktopModel.replaceChildren(...models.map(model => new Option(model, model)));
    if (models.includes(current)) desktopModel.value = current;
    else if (models.includes('qwen3:4b')) desktopModel.value = 'qwen3:4b';
    desktopStatus.textContent = models.length
      ? 'Local models ready. Turn on desktop replies to use one.'
      : 'No local models found. Install a model in Ollama and try again.';
  } catch {
    if (!request.signal.aborted) {
      desktopModel.replaceChildren();
      desktopStatus.textContent = 'Couldn’t connect. Start Ollama and allow this site to access it.';
    }
  } finally {
    if (desktopRequest === request) {
      desktopRequest = null;
      desktopConnect.disabled = false;
      desktopOptions.hidden = desktopEnabled.disabled = desktopModel.options.length === 0;
      if (desktopEnabled.disabled) desktopEnabled.checked = false;
    }
  }
});


const bubble = document.createElement('div');
bubble.className = 'leader-map-bubble';
bubble.hidden = true;
bubble.innerHTML = `
  <a data-character-page></a>
  <span data-speech></span>
  <small data-desktop-reply hidden></small>
  <button type="button" data-more aria-label="More info">ⓘ</button>
  <button type="button" data-dismiss aria-label="Dismiss reply">×</button>`;

const replyBox = document.createElement('dialog');
replyBox.className = 'clan-leader-dialog';
replyBox.setAttribute('aria-labelledby', 'leader-reply-title');
replyBox.innerHTML = `
  <form method="dialog"><button type="submit" aria-label="Close full reply">Close</button></form>
  <h2 id="leader-reply-title"></h2>
  <p><a data-character-page>Character wiki</a></p>
  <div data-full-reply></div>`;

const announcement = document.createElement('p');
announcement.className = 'leader-map-announcement';
announcement.setAttribute('role', 'status');
mapViewport.append(details, questionBox, bubble, replyBox, announcement);

const histories = new Map();
const latestReplies = new Map();
const mapReply = details.querySelector('[data-map-reply]');
const mapReplyDetails = mapReply.querySelector('details');
const mapReplyBody = mapReply.querySelector('[data-map-reply-body]');
const worldLife = details.querySelector('[data-world-life]');
const worldJournal = worldLife.querySelector('details');
const findLeader = worldLife.querySelector('[data-find-leader]');
const worldTime = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
const WORLD_STALE_MS = 30 * 60 * 1000;
let board;
let selected;
let asking;
let reply;
let renderedReply;
let sequence = 0;
let returnTimer;
let detailsOrigin;

function lookup(key) {
  return board?.crews.find(crew => crew.faction_id === key);
}

function journalTime(value) {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? worldTime.format(timestamp) + ' UTC' : '';
}

function leaderLocation(key) {
  const index = keys.indexOf(key);
  const state = leaderStates[index];
  const now = Date.now();
  if (state?.playingUntil > now) return null;
  const hit = factionHits.find(actor => actor.index === index);
  if (hit) return { x: hit.x / tileSize, y: hit.y / tileSize };
  if (index === selectedAvatar || state?.offDutyUntil > now || !(state?.work?.expiresAt > now)) return null;
  return { x: state.work.x + 0.5, y: state.work.y + 0.5 };
}

function showJournal(key) {
  const world = board?.world;
  const character = world?.leaders?.[key];
  const updated = journalTime(world?.updated_at);
  worldLife.hidden = !character?.job || !updated;
  if (worldLife.hidden) return;

  const now = Date.now();
  const stale = now - Date.parse(world.updated_at) > WORLD_STALE_MS;
  const index = keys.indexOf(key);
  const busy = leaderStates[index]?.playingUntil > now || factionHits.some(actor => actor.index === index && actor.sharedScene);
  const workLabel = stale ? 'Last recorded work' : 'Current work';
  worldLife.querySelector('[data-world-work-label]').textContent = !stale && busy ? 'Scheduled work' : workLabel;
  worldLife.querySelector('[data-world-job]').textContent = character.job.title;
  worldLife.querySelector('[data-world-phase]').textContent = [character.job.phase, character.job.location].filter(Boolean).join(' · ');
  worldLife.querySelector('[data-world-updated]').textContent = (stale ? 'Updates delayed. Last recorded ' : 'Updated ') + updated;
  findLeader.hidden = !leaderLocation(key);
  const activity = (character.timeline ?? []).slice(0, 4).flatMap(event => {
    const at = journalTime(event.at);
    return at && event.text ? [at + ' · ' + event.text] : [];
  });
  const relationships = (character.relationships ?? []).slice(0, 8).flatMap(person => {
    const name = names.get(person.id);
    return name && person.label ? [name + ' · ' + person.label] : [];
  });
  for (const [selector, items, empty] of [
    ['[data-world-events]', activity, 'No activity recorded yet.'],
    ['[data-world-relationships]', relationships, 'No relationships recorded yet.'],
  ]) {
    worldLife.querySelector(selector).replaceChildren(...(items.length ? items : [empty]).map(item => {
      const li = document.createElement('li');
      li.textContent = item;
      return li;
    }));
  }
}

function focusDetails(origin) {
  detailsOrigin = origin;
  if (origin) details.querySelector('h2').focus({ preventScroll: true });
}

function showDetails(key, origin) {
  if (selected !== key) worldJournal.open = false;
  selected = key;
  const presence = lookup(key)?.presence;
  details.querySelector('h2').textContent = names.get(key);
  details.querySelector('[data-leader-status]').hidden = false;
  details.querySelector('[data-role]').textContent = LEADERS[key].callSign;
  const playing = presence?.playing_until * 1000 > Date.now();
  const paused = presence?.paused_until * 1000 > Date.now();
  const offDuty = leaderStates[keys.indexOf(key)]?.offDutyUntil > Date.now();
  const sharedScene = factionHits.some(actor => actor.index === keys.indexOf(key) && actor.sharedScene);
  details.querySelector('[data-activity]').textContent = playing ? '· In a training simulation' : sharedScene ? '· In a harbor story'
    : paused ? '· Paused' : offDuty ? '· Off duty' : '· In Waterfront';
  const characterPage = details.querySelector('[data-character-page]');
  characterPage.href = LEADERS[key].bio;
  characterPage.hidden = false;
  details.querySelector('[data-ask]').hidden = !board?.chat_enabled || playing;
  details.querySelector('[data-slow]').hidden = !board?.controls;
  showJournal(key);
  updateMapReply();
  details.hidden = false;
  if (origin !== undefined) focusDetails(origin);
}

function showRoamerDetails({ name, wiki, role, focus }) {
  selected = null;
  details.querySelector('h2').textContent = name;
  const characterPage = details.querySelector('[data-character-page]');
  characterPage.hidden = !wiki;
  if (wiki) characterPage.href = wiki;
  else characterPage.removeAttribute('href');
  details.querySelector('[data-leader-status]').hidden = !role;
  details.querySelector('[data-role]').textContent = role ?? '';
  details.querySelector('[data-activity]').textContent = '';
  details.querySelector('[data-ask]').hidden = true;
  details.querySelector('[data-slow]').hidden = true;
  worldLife.hidden = true;
  updateMapReply();
  details.hidden = false;
  focusDetails(focus);
}

function openQuestion(key) {
  if (!board?.chat_enabled || lookup(key)?.presence?.playing_until * 1000 > Date.now()) return;
  asking = key;
  questionBox.querySelector('h2').textContent = 'Ask ' + names.get(key);
  questionBox.querySelector('[data-character-page]').href = LEADERS[key].bio;
  questionBox.querySelector('[data-world-prompt]').hidden = !board?.world?.leaders?.[key];
  input.value = '';
  microphoneStatus.textContent = '';
  memoryPanel.open(key);
  if (!questionBox.open) questionBox.showModal();
  input.focus();
}

function positionBubble() {
  if (!reply) return;
  const index = keys.indexOf(reply.key);
  const rendered = factionHits.find(actor => actor.index === index);
  const hit = index === selectedAvatar && !rendered?.sharedScene
    ? { x: player.x * tileSize + 16, y: player.y * tileSize + 22 }
    : rendered;
  const frame = mapScroller.getBoundingClientRect();
  const parent = mapViewport.getBoundingClientRect();
  let x, y;
  if (hit) {
    const gameBounds = map.getBoundingClientRect();
    x = gameBounds.left + hit.x * gameBounds.width / mapWidth;
    y = gameBounds.top + (hit.y - factionSpriteSize + northSeaHeight) * gameBounds.height / mapHeight;
  } else if (leaderStates[index]?.offDutyUntil > Date.now() && !(leaderStates[index]?.playingUntil > Date.now())) {
    const card = selected === reply.key && !details.hidden ? details.getBoundingClientRect() : null;
    x = card ? card.left + card.width / 2 : frame.left + frame.width / 2;
    y = card ? card.top : frame.top + frame.height / 2;
  } else {
    bubble.hidden = true;
    return;
  }
  bubble.hidden = x < frame.left || x > frame.right || y < frame.top || y > frame.bottom;
  if (bubble.hidden) return;
  const half = bubble.offsetWidth / 2;
  bubble.style.left = Math.round(Math.min(parent.width - half - 4, Math.max(half + 4, x - parent.left))) + 'px';
  bubble.style.top = Math.round(Math.max(bubble.offsetHeight + 5, y - parent.top - 8)) + 'px';
}

function renderReply(container, entry) {
  container.replaceChildren();
  if (!entry) return;
  const text = document.createElement('p');
  text.textContent = entry.text;
  container.append(text);
  if (entry.mode) {
    const label = document.createElement('small');
    label.textContent = entry.mode;
    container.append(label);
  }
  if (entry.sources.length || entry.suggestions) {
    container.append(clanLeaderSourceLinks(entry.sources, entry.suggestions));
  }
}

function updateMapReply() {
  const entry = reply?.pending && reply.key === selected ? reply : latestReplies.get(selected);
  if (entry === renderedReply) return;
  renderedReply = entry;
  renderReply(mapReplyBody, entry);
  mapReply.hidden = !entry;
  if (entry) mapReplyDetails.open = true;
}

function showSpeech(key, text, { sources = [], suggestions, mode = '', pending = false } = {}) {
  const bio = LEADERS[key].bio;
  const otherSources = sources.filter(source => source.path !== bio);
  reply = { key, text, sources: otherSources, suggestions, mode, pending };
  if (!pending) latestReplies.set(key, reply);
  updateMapReply();
  const clipped = text.length > 145;
  const cut = text.slice(0, 140);
  const short = clipped ? (cut.replace(/\s+\S*$/u, '') || cut) + '…' : text;
  const profileLink = bubble.querySelector('[data-character-page]');
  profileLink.href = bio;
  profileLink.textContent = names.get(key);
  bubble.querySelector('[data-speech]').textContent = short;
  const modeLabel = bubble.querySelector('[data-desktop-reply]');
  modeLabel.textContent = mode;
  modeLabel.hidden = !mode;
  bubble.querySelector('[data-more]').hidden = !(clipped || otherSources.length || suggestions);
  announcement.textContent = [names.get(key) + ': ' + text, mode].filter(Boolean).join(' · ');
  positionBubble();
}

function clearSelection({ returnFocus = false } = {}) {
  selected = null;
  details.hidden = true;
  updateMapReply();
  if (returnFocus) detailsOrigin?.focus({ preventScroll: true });
  detailsOrigin = null;
}

const presenceNotices = document.querySelector('#leader-presence-notices');
const lastPlaying = new Map();
const activeNotices = new Map();

function updatePresenceNotices(now) {
  if (!window.waterfrontAccess.canPlay()) return;
  for (const [index, key] of keys.entries()) {
    if (!lookup(key)?.presence) continue;
    const playing = leaderStates[index].playingUntil > now;
    const previous = lastPlaying.get(key);
    lastPlaying.set(key, playing);
    if (previous === undefined || previous === playing) continue;
    activeNotices.get(key)?.remove();
    const notice = document.createElement('p');
    notice.textContent = names.get(key) + (playing ? ' is away for training.' : ' has returned from training.');
    presenceNotices.append(notice);
    activeNotices.set(key, notice);
    setTimeout(() => {
      notice.remove();
      if (activeNotices.get(key) === notice) activeNotices.delete(key);
    }, 6000);
  }
}

function paintPresence() {
  clearTimeout(returnTimer);
  const now = Date.now();
  updatePresenceNotices(now);
  const ends = leaderStates.flatMap(state =>
    [state.playingUntil, state.pausedUntil, state.offDutyUntil, state.work?.expiresAt]).filter(time => time > now);
  if (ends.length) returnTimer = setTimeout(paintPresence, Math.min(...ends) - now + 30);
  paintMap();
  if (selected) showDetails(selected);
}

async function refresh() {
  if (!window.waterfrontAccess.canPlay()) return;
  try {
    const next = await getClanLeaderBoard({ waterfrontLife: true });
    if (!window.waterfrontAccess.canPlay()) return;
    board = next;
    const worldExpires = Date.parse(board?.world?.updated_at) + WORLD_STALE_MS;
    const worksiteSlots = new Map();
    leaderStates = keys.map((key, index) => {
      const presence = lookup(key)?.presence;
      const pausedUntil = (presence?.paused_until ?? 0) * 1000;
      const playingUntil = (presence?.playing_until ?? 0) * 1000;
      const job = board?.world?.leaders?.[key]?.job;
      const point = job?.point ?? waterfrontWorksite(job?.location);
      const startedAt = Date.parse(job?.started_at ?? board?.world?.updated_at);
      let work = null;
      if (point && Number.isFinite(startedAt)) {
        const site = point.x + ',' + point.y;
        const slot = worksiteSlots.get(site) ?? 0;
        worksiteSlots.set(site, slot + 1);
        work = { ...point, startedAt, slot, expiresAt: worldExpires };
      }
      return {
        pausedUntil, playingUntil, talking: presence?.talking, work,
        offDutyUntil: job?.phase === 'Off duty' ? worldExpires : 0,
        sceneTime: leaderStates[index]?.pausedUntil === pausedUntil ? leaderStates[index].sceneTime : sceneTime,
      };
    });
    paintPresence();
  } catch {
    // Keep the last verified board through a temporary connection failure.
    if (selected) showJournal(selected);
  }
}

map.addEventListener('waterfront:leader-select', ({ detail: { index, focus } }) => showDetails(keys[index], focus ?? null));
map.addEventListener('waterfront:roamer-select', ({ detail }) => showRoamerDetails(detail));
map.addEventListener('waterfront:leader-clear', clearSelection);
map.addEventListener('waterfront:map-painted', positionBubble);
mapScroller.addEventListener('scroll', positionBubble, { passive: true });
mapViewport.addEventListener('fullscreenchange', positionBubble);
document.querySelector('#map-leader-talk').addEventListener('click', event => showDetails(pick.value, event.currentTarget));
details.querySelector('[data-close]').addEventListener('click', () => clearSelection({ returnFocus: true }));
details.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    clearSelection({ returnFocus: true });
  }
});
findLeader.addEventListener('click', () => {
  const location = leaderLocation(selected);
  if (location) centerWaterEncounter(location);
});
details.querySelector('[data-ask]').addEventListener('click', () => openQuestion(selected));
details.querySelector('[data-slow]').addEventListener('click', () => {
  const leader = lookup(selected);
  if (leader && board.controls) openSlowdown(names.get(selected), leader, board.controls, false);
});
questionBox.querySelector('[data-cancel]').addEventListener('click', () => questionBox.close());
questionBox.addEventListener('close', () => voiceRequest?.abort());
microphone.addEventListener('click', async () => {
  const account = window.waterfrontCompanionAccount;
  if (!account) return;
  if (voiceRequest) {
    account.stopListening();
    return;
  }
  const request = new AbortController();
  voiceRequest = request;
  microphone.textContent = 'Finish talking';
  try {
    const text = await account.listen({ signal: request.signal, onStatus(message) {
      if (!request.signal.aborted) microphoneStatus.textContent = message;
    } });
    if (!request.signal.aborted) {
      input.value = text.slice(0, 600);
      microphoneStatus.textContent = 'Check the transcript, then select Send.';
      input.focus();
    }
  } catch {
    if (!request.signal.aborted) microphoneStatus.textContent = 'Couldn’t transcribe that. Try again or type your question.';
  } finally {
    voiceRequest = null;
    microphone.textContent = 'Use microphone';
  }
});
questionBox.querySelector('form').addEventListener('submit', async event => {
  event.preventDefault();
  const question = input.value.trim();
  if (!question || !asking) return;
  const key = asking;
  const ticket = ++sequence;
  const owner = window.MOONBOYS_IDENTITY?.getTelegramId?.();
  const memory = memoryPanel.snapshot();
  const historyKey = owner + ':' + key + ':' + memory.speaker;
  const previous = histories.get(historyKey) ?? [];
  questionBox.close();
  mapViewport.setAttribute('data-leader-question-pending', '');
  showSpeech(key, 'Thinking…', { pending: true });
  if (selected === key) details.scrollTop = 0;
  window.waterfrontFx?.playUi('npc-think', bubble, { impact: true });
  replyRequest?.abort();
  const request = new AbortController();
  replyRequest = request;
  const model = desktopEnabled.checked && !desktopEnabled.disabled ? desktopModel.value : '';
  let result = await sendClanLeaderQuestion(key, question, previous, memory, { preferDesktop: Boolean(model) });
  if (ticket !== sequence || owner !== window.MOONBOYS_IDENTITY?.getTelegramId?.() ||
      !window.waterfrontAccess.canPlay()) return;
  if (result.desktop_dialogue) {
    result = await resolveDesktopDialogue(result, { model, signal: request.signal });
  }
  if (ticket !== sequence || owner !== window.MOONBOYS_IDENTITY?.getTelegramId?.() ||
      !window.waterfrontAccess.canPlay()) return;
  replyRequest = null;
  if (result.ok && !result.memory_turn && !result.waterfront_life) {
    histories.set(historyKey, [...previous, { question, reply: result.reply }].slice(-2));
  }
  mapViewport.removeAttribute('data-leader-question-pending');
  const replyMode = result.desktop_generated ? 'On this PC' : result.desktop_dialogue ? 'Recorded journal' : '';
  if (result.ok) showSpeech(key, result.reply, {
    sources: result.sources, suggestions: result.search_suggestions, mode: replyMode,
  });
  else showSpeech(key, clanLeaderQuestionError(result.error));
  const fx = window.waterfrontFx;
  fx?.playUi(result.ok ? fx.actorEffect('', keys.indexOf(key)) : 'blocked', bubble, { impact: true });
});
bubble.querySelector('[data-dismiss]').addEventListener('click', () => {
  replyRequest?.abort();
  replyRequest = null;
  sequence++;
  mapViewport.removeAttribute('data-leader-question-pending');
  reply = null;
  bubble.hidden = true;
  updateMapReply();
});
bubble.querySelector('[data-more]').addEventListener('click', () => {
  if (!reply) return;
  replyBox.querySelector('h2').textContent = names.get(reply.key) + ' · Reply';
  replyBox.querySelector('[data-character-page]').href = LEADERS[reply.key].bio;
  renderReply(replyBox.querySelector('[data-full-reply]'), reply);
  replyBox.showModal();
});

window.addEventListener('waterfront:access', () => {
  if (window.waterfrontAccess.canPlay()) {
    refresh();
  } else {
    clearTimeout(returnTimer);
    desktopRequest?.abort();
    replyRequest?.abort();
    replyRequest = null;
    lastPlaying.clear();
    activeNotices.clear();
    presenceNotices.replaceChildren();
    sequence++;
    mapViewport.removeAttribute('data-leader-question-pending');
    histories.clear();
    latestReplies.clear();
    memoryPanel.reset();
    if (questionBox.open) questionBox.close();
    if (replyBox.open) replyBox.close();
    clearSelection();
    reply = null;
    bubble.hidden = true;
    announcement.textContent = '';
  }
});
setInterval(() => { if (!document.hidden) refresh(); }, 30_000);
