import { setupCompanionProfile } from './companion-profile-ui.mjs?v=6-waterfront-followup';

const byId = id => document.getElementById('waterfront-companion-' + id);
const panel = document.getElementById('waterfront-companion');
const trigger = byId('open');
const status = byId('status');
const portrait = byId('portrait');
const source = byId('source');
const target = byId('target');
const picker = byId('picker');
const actions = byId('actions');
const equip = byId('equip');
const settings = byId('settings');
const commandStatus = byId('command-status');
const form = byId('request');
const input = byId('input');
const mic = byId('talk');
const mute = byId('mute');
const custom = byId('custom');
const upload = byId('import');
const clearPortrait = byId('clear');
const sprite = byId('sprite');
const removeSprite = byId('remove-sprite');
const follow = byId('follow');
const stay = byId('stay');
const sync = byId('sync');
const nearby = byId('nearby');
const encounterStatus = byId('encounter-status');
const encounterCard = byId('encounter');
const encounterTitle = byId('encounter-title');
const reaction = byId('reaction');
const companionReply = byId('reply');
const objective = byId('objective');
const track = byId('track');
const findGiver = byId('find-giver');
const choices = byId('choices');
const dismiss = byId('dismiss');
const journalSave = byId('journal-save');
const journalRetry = byId('journal-retry');
const activityTitles = { talk: 'Chat', task: 'Task', job: 'Job', play: 'Game', spar: 'Spar' };
const actionButtons = [...panel.querySelectorAll('[data-companion-action]')];
const map = () => window.waterfrontCompanionMap;
const account = () => window.waterfrontCompanionAccount;
const accountReady = () => Boolean(session && !session.signal.aborted && window.waterfrontAccess?.canPlay());
const inSandbox = () => panel.closest('.viewport').hasAttribute('data-sandbox');

let session;
let profile;
let appearance;
let profileBusy = false;
let voiceRequest;
let recording = false;
let selectedTarget;
let targetPinned = false;
let targetKey = '';
let encounterKey = '';
let muted = false;
try { muted = window.localStorage.getItem('waterfront:companion:muted') === '1'; } catch { /* Session mute still works. */ }

function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

function drawPortrait(image) {
  portrait.hidden = !image;
  const canvas = portrait.getContext('2d');
  canvas.clearRect(0, 0, portrait.width, portrait.height);
  if (!image) return;
  const imageWidth = image.naturalWidth || image.width;
  const imageHeight = image.naturalHeight || image.height;
  const scale = Math.min(portrait.width / imageWidth, portrait.height / imageHeight);
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  canvas.drawImage(image, (portrait.width - width) / 2, portrait.height - height, width, height);
}

function renderProfileControls() {
  const equipped = appearance?.id && appearance.id !== 'off';
  const ready = accountReady();
  const controlsReady = ready && Boolean(equipped) && !profileBusy;
  sync.disabled = !ready || profileBusy;
  source.disabled = !ready || profileBusy || !profile;
  sprite.disabled = removeSprite.disabled = upload.disabled = clearPortrait.disabled = !ready || profileBusy || !profile;
  removeSprite.hidden = !profile?.options.some(option => option.id === 'sprite');
  custom.hidden = typeof account()?.importPortrait !== 'function';
  clearPortrait.hidden = !profile?.options.some(option => option.id === 'pfp') ||
    typeof account()?.clearPortrait !== 'function';
  byId('commands').disabled = !controlsReady;
  byId('encounters').disabled = !ready || profileBusy;
  stay.disabled = follow.disabled = !controlsReady;
  input.disabled = Boolean(voiceRequest);
  form.querySelector('button[type="submit"]').disabled = Boolean(voiceRequest);
  mic.disabled = Boolean(voiceRequest && !recording);
  mic.textContent = recording ? 'Finish talking' : 'Use microphone';
  mic.setAttribute('aria-pressed', String(recording));
  mute.setAttribute('aria-pressed', String(muted));
  setText(mute, muted ? 'Unmute replies' : 'Mute replies');
}

function renderScene() {
  if (!panel.open || !accountReady()) return;
  const snapshot = map().snapshot();
  const equipped = Boolean(appearance?.id && appearance.id !== 'off');
  const available = equipped ? [...snapshot.targets].sort((a, b) => a.name.localeCompare(b.name)) : [];
  const encounter = snapshot.encounter;
  const inProgress = Boolean(encounter && !encounter.complete);
  const focusedAction = actionButtons.includes(document.activeElement);
  if (encounter) targetPinned = true;
  selectedTarget = encounter?.target ?? (targetPinned ? selectedTarget : available[0]);

  const selectedNpc = available.find(npc => npc.id === selectedTarget?.id);
  const roster = available.map(({ id, name }) => [id, name]);
  if (selectedTarget && !selectedNpc) roster.unshift([selectedTarget.id, selectedTarget.name + ' (out of range)']);
  const nextKey = JSON.stringify(roster);
  if (nextKey !== targetKey) {
    targetKey = nextKey;
    target.replaceChildren(...roster.map(([id, name]) => new Option(name, id)));
  }
  if (selectedTarget && target.value !== selectedTarget.id) target.value = selectedTarget.id;
  picker.hidden = !equipped || !roster.length;
  target.disabled = inProgress || !available.length;
  equip.hidden = equipped || !profile;
  progression.target(selectedNpc);

  const allowed = selectedNpc?.actions ?? [];
  for (const button of actionButtons) button.hidden = !allowed.includes(button.dataset.companionAction);
  actions.hidden = inProgress || !allowed.length;

  let hint = '';
  if (!equipped) hint = profile ? 'Choose a companion appearance to interact.' : 'Loading your companion…';
  else if (inProgress) hint = 'Finish this activity or end it to choose another character.';
  else if (selectedTarget && !selectedNpc) hint = available.length
    ? 'Move closer to ' + selectedTarget.name + ' or choose another nearby character.'
    : 'Move closer to ' + selectedTarget.name + ' or walk near someone else.';
  else if (!available.length) hint = 'Walk near a Waterfront character on the map.';
  setText(nearby, hint);

  setText(byId('following'), equipped ? (snapshot.following ? 'Following you' : 'Waiting here') : '');
  follow.setAttribute('aria-pressed', String(equipped && snapshot.following));
  stay.setAttribute('aria-pressed', String(equipped && !snapshot.following));

  renderEncounter(encounter, { inRange: Boolean(selectedNpc), following: snapshot.following,
    giverAvailable: snapshot.taskGiverAvailable, equipped });
  if (inProgress && focusedAction) {
    (choices.querySelector('button:not(:disabled)') ?? encounterTitle).focus({ preventScroll: true });
  }
}

function renderEncounter(encounter, { inRange, following, giverAvailable, equipped }) {
  const marker = encounter?.objective;
  const moves = (encounter?.choices ?? []).map(choice => ({
    ...choice, disabled: Boolean(choice.disabled || !inRange),
  }));
  const previous = encounterKey ? JSON.parse(encounterKey) : null;
  const visible = encounter ? {
    id: encounter.target.id, name: encounter.target.name, action: encounter.action,
    message: encounter.message, reply: encounter.companionMessage,
    companion: appearance?.name ?? 'Companion', round: encounter.round,
    maxRounds: encounter.maxRounds, complete: encounter.complete, marker, inRange, following, giverAvailable, equipped, moves,
  } : null;
  const updated = JSON.stringify(visible);
  if (updated === encounterKey) return;
  encounterKey = updated;
  encounterCard.hidden = !encounter;
  track.hidden = !equipped || !marker || marker.visited || encounter.complete;
  findGiver.hidden = !equipped || !marker?.visited || encounter.complete || inRange;
  findGiver.disabled = !giverAvailable;
  if (!encounter) {
    choices.replaceChildren();
    return;
  }

  if (encounter.action === 'job' && previous?.id === visible.id && previous.action === 'job' &&
      previous.marker && !encounter.complete &&
      (marker?.visited !== previous.marker.visited || marker?.label !== previous.marker.label)) speak(visible.reply);
  setText(encounterTitle, activityTitles[visible.action] + ' with ' + visible.name);
  setText(reaction, visible.message ? visible.name + ' — ' + visible.message : '');
  setText(companionReply, visible.reply ? visible.companion + ' — ' + visible.reply : '');
  setText(dismiss, visible.complete ? 'Clear reply' : 'End interaction');

  let next = '';
  if (visible.complete && visible.action !== 'talk') next = 'Activity complete.';
  else if (!equipped) next = 'Equip a companion to resume this interaction.';
  else if (marker?.visited) next = inRange ? 'Marker checked. Select Report back.' : giverAvailable
    ? 'Marker checked. Return to ' + visible.name + ' to report back.'
    : 'Marker checked. ' + visible.name + ' is away. You can report back when they return.';
  else if (marker) next = following
    ? 'Go together to the marked tile · ' + marker.label + ' · ' + (marker.x + 1) + ', ' + (marker.y + 1)
    : 'Select Follow, then visit the marked tile together.';
  else if (!visible.complete) next = inRange
    ? 'Round ' + (visible.round + 1) + ' of ' + visible.maxRounds + ' · Choose a move.'
    : 'Move closer to ' + visible.name + ' to continue.';
  setText(objective, next);

  if (JSON.stringify(moves) === JSON.stringify(previous?.moves)) return;
  const focusedChoice = document.activeElement?.dataset.companionChoice;
  choices.replaceChildren(...moves.map(choice => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.companionChoice = choice.id;
    button.textContent = choice.label;
    button.disabled = choice.disabled;
    return button;
  }));
  if (focusedChoice) {
    const nextChoice = [...choices.children].find(button => button.dataset.companionChoice === focusedChoice && !button.disabled);
    (nextChoice ?? encounterTitle).focus({ preventScroll: true });
  }
}

function applyProfile(result, current) {
  if (!Array.isArray(result?.options)) throw new Error('Companion choices could not be loaded.');
  profile = result;
  appearance = result.options.find(option => option.id === result.selected) ?? null;
  source.replaceChildren(...result.options.map(option => new Option(option.name, option.id)));
  source.value = appearance?.id ?? '';
  const description = byId('description');
  description.hidden = !appearance?.description;
  setText(description, appearance?.description ?? '');
  setText(byId('name'), appearance?.name ?? 'Your companion');
  drawPortrait(appearance?.image);
  map().setAppearance(appearance);
  progression.changed(appearance);
  renderScene();
  const selected = appearance;
  if (typeof selected?.loadImage === 'function' && !selected.image) {
    Promise.resolve().then(() => selected.loadImage()).then(image => {
      if (!image || session !== current || !accountReady() || appearance !== selected) return;
      appearance = { ...selected, image };
      drawPortrait(image);
      map().setAppearance(appearance);
      progression.changed(appearance);
    }).catch(() => { /* The map uses its companion fallback drawing. */ });
  }
}

async function updateProfile(operation, busyText, successText, feedbackTarget, removingCompanion = false) {
  if (!accountReady() || profileBusy) return;
  const encounter = map().snapshot().encounter;
  const endingActivity = removingCompanion && (encounter && !encounter.complete || progression.hasActiveMatch());
  if (endingActivity && !window.confirm('Removing your companion will end your current activity. Continue?')) {
    source.value = appearance?.id ?? '';
    return;
  }
  const current = session;
  profileBusy = true;
  setText(status, busyText);
  renderProfileControls();
  window.waterfrontFx?.playUi('sync-wait', feedbackTarget, {
    guard: () => session === current && profileBusy,
  });
  try {
    const result = await operation(current.signal);
    if (session !== current || !accountReady()) return;
    if (endingActivity && result?.selected === 'off') map().dismiss();
    applyProfile(result, current);
    setText(status, successText(appearance));
    window.waterfrontFx?.playUi('sync-done', feedbackTarget, { guard: accountReady });
  } catch (error) {
    if (session === current && accountReady()) {
      setText(status, error?.message || 'Couldn’t sync your companion. Try Sync Now.');
      source.value = appearance?.id ?? '';
      window.waterfrontFx?.playUi('blocked', feedbackTarget, { guard: accountReady });
    }
  } finally {
    if (session === current) {
      profileBusy = false;
      renderProfileControls();
    }
  }
}

const syncProfile = (manual = false) => updateProfile(signal => account().load({ signal }), 'Syncing your companion…',
  () => manual ? 'Companion synced.' : '', manual ? sync : null);

const progression = setupCompanionProfile({
  account, map, isActive: accountReady, appearance: () => appearance,
  canShareArt: () => profile?.sharedArt === true,
  canShareExplorer: () => profile?.sharedExplorer === true,
  apply: result => applyProfile(result, session), speak,
  onJournalSave({ saving, failed, text }) {
    setText(journalSave, text);
    journalRetry.hidden = !failed;
    journalRetry.disabled = saving;
  },
});
window.waterfrontJournalSaveStatus = progression.saveStatus;
journalRetry.addEventListener('click', progression.retryJournalSave);

function cancelVoice() {
  voiceRequest?.abort();
  voiceRequest = null;
  recording = false;
  account()?.cancelListening();
  account()?.stopSpeaking();
  renderProfileControls();
}

function syncAccess() {
  const enabled = Boolean(window.waterfrontAccess?.canPlay() && map() && account());
  trigger.hidden = !enabled || inSandbox();
  if (enabled && !session) {
    session = new AbortController();
    void syncProfile();
  } else if (!enabled && session) {
    session.abort();
    session = profile = appearance = null;
    progression.reset();
    profileBusy = false;
    cancelVoice();
    if (panel.open) panel.close();
    input.value = upload.value = '';
    source.replaceChildren();
    target.replaceChildren();
    choices.replaceChildren();
    selectedTarget = null;
    targetPinned = false;
    targetKey = encounterKey = '';
    encounterCard.hidden = true;
    setText(encounterStatus, '');
    setText(commandStatus, '');
    setText(byId('name'), 'Your companion');
    setText(byId('following'), '');
    settings.open = byId('voice').open = false;
    setText(byId('description'), '');
    setText(status, 'Checking your companion…');
    drawPortrait(null);
  }
}

function speak(text) {
  if (text && panel.open && accountReady() && !muted) {
    void account().speak(text).catch(() => { /* The written reply remains available. */ });
  }
}

function changeFollowing(following) {
  if (!map().setFollowing(following)) return;
  const reply = following ? 'I’ll stay close and follow you.' : 'I’ll wait here.';
  setText(status, '');
  renderScene();
  speak(reply);
}

const responseMessages = {
  no_target: 'Walk near a Waterfront character and choose their name.',
  out_of_reach: 'Move closer to the same Waterfront character and try again.',
  unsupported_action: 'Choose an action available for this character.',
  encounter_active: 'Finish this interaction or end it before starting another.',
  companion_waiting: 'Choose Follow so your companion can check the marker with you.',
  no_route: 'There’s no reachable marker nearby. Try another area.',
  objective_pending: 'Visit the marked square with your companion first.',
  companion_unavailable: 'Choose a companion appearance and return to the map.',
};

function respond(result, fromCommand = false) {
  if (!result.ok) {
    const text = result.code === 'cooldown'
      ? 'Try this interaction again in ' + Math.ceil(result.retryAfterMs / 1000) + ' seconds.'
      : responseMessages[result.code] || 'That interaction is unavailable now.';
    const feedback = fromCommand ? commandStatus : encounterStatus;
    setText(feedback, text);
    window.waterfrontFx?.playUi('blocked', feedback);
    speak(text);
    return;
  }
  setText(encounterStatus, '');
  renderScene();
  const encounter = result.encounter;
  if (!encounter) return;
  if (fromCommand) encounterTitle.focus();
  const fx = window.waterfrontFx;
  if (encounter.complete && (encounter.action === 'play' || encounter.action === 'spar')) {
    fx?.playUi(fx.resultEffect(encounter.wins, encounter.losses), encounterTitle, { impact: true });
  } else if (encounter.complete && (encounter.action === 'task' || encounter.action === 'job')) {
    fx?.playUi('task-complete', encounterTitle, { impact: true });
  }
  void progression.record(encounter);
  const lines = [encounter.message && encounter.target.name + ': ' + encounter.message,
    encounter.companionMessage && (appearance?.name ?? 'Companion') + ': ' + encounter.companionMessage];
  speak(lines.filter(Boolean).join(' ').slice(0, 420));
}

function runCommand(text) {
  if (!accountReady()) return;
  setText(commandStatus, '');
  const { action } = account().intent(text);
  if (action === 'follow' || action === 'stay') {
    changeFollowing(action === 'follow');
  } else if (actionButtons.some(button => button.dataset.companionAction === action)) {
    respond(map().perform(action, target.value), true);
  } else {
    const help = 'Try “follow me” or “stay here”. Choose a nearby character before asking to talk, do a task, play or spar.';
    setText(commandStatus, help);
    speak(help);
  }
}

async function toggleTalk() {
  if (recording) {
    recording = false;
    account().stopListening();
    renderProfileControls();
    return;
  }
  if (!accountReady() || voiceRequest) return;
  const current = new AbortController();
  voiceRequest = current;
  recording = true;
  renderProfileControls();
  try {
    const text = await account().listen({
      signal: current.signal,
      onStatus(message) {
        if (voiceRequest !== current || !accountReady()) return;
        setText(commandStatus, message);
        if (message.startsWith('Listening.')) {
          window.waterfrontFx?.playUi('mic-listening', mic, { guard: () => recording && voiceRequest === current });
        }
      },
    });
    if (voiceRequest === current && accountReady()) runCommand(text);
  } catch (error) {
    if (voiceRequest === current && accountReady()) setText(commandStatus, error?.message || 'Try the microphone again or type a command.');
  } finally {
    if (voiceRequest === current) {
      voiceRequest = null;
      recording = false;
      renderProfileControls();
    }
  }
}

trigger.addEventListener('click', () => {
  if (!accountReady() || inSandbox()) return;
  if (panel.open) return panel.close();
  panel.returnValue = '';
  panel.show();
  panel.scrollTop = 0;
  trigger.setAttribute('aria-expanded', 'true');
  renderProfileControls();
  renderScene();
});
byId('close').addEventListener('click', () => panel.close());
panel.addEventListener('close', () => {
  trigger.setAttribute('aria-expanded', 'false');
  cancelVoice();
  if (!accountReady() || inSandbox()) return;
  if (panel.returnValue === 'task-map') map().showTaskMarker();
  else if (panel.returnValue === 'task-giver') map().showTaskGiver();
  else trigger.focus({ preventScroll: true });
});
panel.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !event.isComposing) {
    event.preventDefault();
    panel.close();
  }
});
sync.addEventListener('click', () => { void syncProfile(true); });
source.addEventListener('change', () => {
  const id = source.value;
  void updateProfile(signal => account().select(id, { signal }), 'Changing companion…',
    () => '', source, id === 'off');
});
upload.addEventListener('change', () => {
  const [file] = upload.files;
  upload.value = '';
  if (file) void updateProfile(() => account().importPortrait(file), 'Preparing portrait…', () => 'Avatar Builder portrait ready.');
});
clearPortrait.addEventListener('click', () => {
  void updateProfile(() => account().clearPortrait(), 'Removing portrait…', () => 'Portrait removed from this browser.',
    clearPortrait, ['pfp', 'walker', 'trainer'].includes(appearance?.id));
});
sprite.addEventListener('change', () => {
  const [file] = sprite.files;
  sprite.value = '';
  if (file) void updateProfile(() => account().importSprite(file), 'Preparing sprite…', () => 'Walking sprite ready.');
});
removeSprite.addEventListener('click', () => {
  void updateProfile(() => account().removeSprite(), 'Removing sprite…', () => 'Sprite sheet removed from this browser.',
    removeSprite, appearance?.id === 'sprite');
});
follow.addEventListener('click', () => changeFollowing(true));
stay.addEventListener('click', () => changeFollowing(false));
equip.addEventListener('click', () => {
  settings.open = true;
  source.focus();
});
target.addEventListener('change', () => {
  const snapshot = map().snapshot();
  const next = snapshot.targets.find(npc => npc.id === target.value);
  if (next && next.id !== selectedTarget?.id) {
    if (snapshot.encounter?.complete) map().dismiss();
    selectedTarget = next;
    targetPinned = true;
    setText(encounterStatus, '');
  }
  renderScene();
});
for (const button of actionButtons) {
  button.addEventListener('click', () => respond(map().perform(button.dataset.companionAction, target.value)));
}
choices.addEventListener('click', event => {
  const button = event.target.closest('[data-companion-choice]');
  if (button && !button.disabled) respond(map().advance(button.dataset.companionChoice));
});
track.addEventListener('click', () => panel.close('task-map'));
findGiver.addEventListener('click', () => panel.close('task-giver'));
dismiss.addEventListener('click', () => {
  map().dismiss();
  setText(encounterStatus, '');
  renderScene();
  (target.disabled ? byId('close') : target).focus({ preventScroll: true });
});
form.addEventListener('submit', event => {
  event.preventDefault();
  if (!input.value.trim()) return;
  const text = input.value.trim();
  input.value = '';
  runCommand(text);
});
mic.addEventListener('click', () => { void toggleTalk(); });
mute.addEventListener('click', () => {
  muted = !muted;
  window.waterfrontFx?.playUi(muted ? 'toggle-off' : 'toggle-on', mute);
  if (muted) account()?.stopSpeaking();
  try { window.localStorage.setItem('waterfront:companion:muted', muted ? '1' : '0'); } catch { /* Session mute still works. */ }
  renderProfileControls();
});
document.getElementById('map').addEventListener('waterfront:map-painted', renderScene);
window.addEventListener('waterfront:access', syncAccess);
window.addEventListener('waterfront:companion-map-ready', syncAccess);
window.addEventListener('waterfront:before-map-sandbox', event => {
  if (progression.hasActiveMatch()) event.preventDefault();
  else progression.unshareForSandbox();
});
window.addEventListener('waterfront:map-sandbox', () => {
  if (inSandbox() && panel.open) panel.close();
  syncAccess();
});
document.addEventListener('visibilitychange', () => { if (document.hidden) cancelVoice(); });
syncAccess();
