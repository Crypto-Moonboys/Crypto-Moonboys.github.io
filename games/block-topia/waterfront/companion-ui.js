import { setupCompanionProfile } from './companion-profile-ui.mjs?v=1';

const byId = id => document.getElementById('waterfront-companion-' + id);
const panel = document.getElementById('waterfront-companion');
const trigger = byId('open');
const status = byId('status');
const portrait = byId('portrait');
const source = byId('source');
const target = byId('target');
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
const reaction = byId('reaction');
const companionReply = byId('reply');
const objective = byId('objective');
const choices = byId('choices');
const dismiss = byId('dismiss');
const actionButtons = [...panel.querySelectorAll('[data-companion-action]')];
const map = () => window.waterfrontCompanionMap;
const account = () => window.waterfrontCompanionAccount;
const accountReady = () => Boolean(session && !session.signal.aborted && window.waterfrontAccess?.canPlay());

let session;
let profile;
let appearance;
let profileBusy = false;
let voiceRequest;
let recording = false;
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
  byId('encounters').disabled = !controlsReady;
  stay.disabled = follow.disabled = !controlsReady;
  input.disabled = Boolean(voiceRequest);
  form.querySelector('button[type="submit"]').disabled = Boolean(voiceRequest);
  mic.disabled = Boolean(voiceRequest && !recording);
  mic.textContent = recording ? 'Finish talking' : 'Talk';
  mic.setAttribute('aria-pressed', String(recording));
  mute.setAttribute('aria-pressed', String(muted));
}

function renderScene() {
  if (!panel.open || !accountReady()) return;
  const snapshot = map().snapshot();
  const equipped = appearance?.id && appearance.id !== 'off';
  const available = equipped ? snapshot.targets.sort((a, b) => a.name.localeCompare(b.name)) : [];
  const nextKey = JSON.stringify(available.map(({ id, name }) => [id, name]));
  if (nextKey !== targetKey) {
    targetKey = nextKey;
    const retained = target.value;
    target.replaceChildren(...available.map(npc => new Option(npc.name, npc.id)));
    if (available.some(npc => npc.id === retained)) target.value = retained;
  }

  const selectedNpc = available.find(npc => npc.id === target.value);
  progression.target(selectedNpc);
  const actions = selectedNpc?.actions ?? [];
  const encounter = snapshot.encounter;
  for (const button of actionButtons) {
    if (button.dataset.companionAction === 'job') button.hidden = !actions.includes('job');
    button.disabled = !actions.includes(button.dataset.companionAction) || Boolean(encounter && !encounter.complete);
  }
  target.disabled = available.length === 0;
  setText(nearby, available.length || encounter ? '' : 'Walk near a Waterfront character to interact.');
  follow.setAttribute('aria-pressed', String(Boolean(equipped && snapshot.following)));
  stay.setAttribute('aria-pressed', String(Boolean(equipped && !snapshot.following)));

  const updatedEncounter = JSON.stringify(encounter);
  if (updatedEncounter === encounterKey) return;
  const previousEncounter = encounterKey ? JSON.parse(encounterKey) : null;
  encounterKey = updatedEncounter;
  if (encounter?.action === 'job' && previousEncounter?.objective &&
      (encounter.objective?.visited !== previousEncounter.objective.visited ||
        encounter.objective?.label !== previousEncounter.objective.label)) speak(encounter.companionMessage);
  const round = encounter && ['play', 'spar'].includes(encounter.action)
    ? ' · ' + (encounter.complete ? 'Finished' : 'Round ' + (encounter.round + 1) + ' of ' + encounter.maxRounds) : '';
  const line = encounter ? encounter.target.name + round + ' — ' + encounter.message : '';
  setText(reaction, line);
  setText(companionReply, encounter?.companionMessage
    ? (appearance?.name ?? 'Companion') + ' — ' + encounter.companionMessage : '');
  const marker = encounter?.objective;
  setText(objective, marker
    ? marker.visited
      ? 'Marker checked. Return to ' + encounter.target.name + ' to report back.'
      : marker.label + ' · ' + (marker.x + 1) + ', ' + (marker.y + 1)
    : '');

  const focusedChoice = document.activeElement?.dataset.companionChoice;
  choices.replaceChildren(...(encounter?.choices ?? []).map(choice => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.companionChoice = choice.id;
    button.textContent = choice.label;
    button.disabled = Boolean(choice.disabled);
    return button;
  }));
  dismiss.hidden = !encounter;
  if (focusedChoice) {
    const nextChoice = [...choices.children].find(button => button.dataset.companionChoice === focusedChoice && !button.disabled);
    (nextChoice ?? dismiss).focus({ preventScroll: true });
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
    }).catch(() => { /* The map uses its companion fallback drawing. */ });
  }
}

async function updateProfile(operation, busyText, successText) {
  if (!accountReady() || profileBusy) return;
  const current = session;
  profileBusy = true;
  setText(status, busyText);
  renderProfileControls();
  try {
    const result = await operation(current.signal);
    if (session !== current || !accountReady()) return;
    applyProfile(result, current);
    setText(status, successText(appearance));
  } catch (error) {
    if (session === current && accountReady()) {
      setText(status, error?.message || 'Couldn’t sync your companion. Try Sync Now.');
      source.value = appearance?.id ?? '';
    }
  } finally {
    if (session === current) {
      profileBusy = false;
      renderProfileControls();
    }
  }
}

const syncProfile = () => updateProfile(signal => account().load({ signal }), 'Syncing your companion…',
  option => option && option.id !== 'off' ? option.name + ' is ready.' : 'Choose a companion appearance to start.');

const progression = setupCompanionProfile({
  account, map, isActive: accountReady, appearance: () => appearance,
  apply: result => applyProfile(result, session), speak,
});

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
  trigger.hidden = !enabled;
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
    targetKey = encounterKey = '';
    setText(reaction, '');
    setText(companionReply, '');
    setText(objective, '');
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
  setText(status, reply);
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

function respond(result) {
  if (!result.ok) {
    const text = result.code === 'cooldown'
      ? 'Try this interaction again in ' + Math.ceil(result.retryAfterMs / 1000) + ' seconds.'
      : responseMessages[result.code] || 'That interaction is unavailable now.';
    setText(status, text);
    speak(text);
    return;
  }
  setText(status, '');
  renderScene();
  const encounter = result.encounter;
  if (!encounter) return;
  void progression.record(encounter);
  const lines = [encounter.message && encounter.target.name + ': ' + encounter.message,
    encounter.companionMessage && (appearance?.name ?? 'Companion') + ': ' + encounter.companionMessage];
  speak(lines.filter(Boolean).join(' ').slice(0, 420));
}

function runCommand(text) {
  if (!accountReady()) return;
  const { action } = account().intent(text);
  if (action === 'follow' || action === 'stay') {
    changeFollowing(action === 'follow');
  } else if (actionButtons.some(button => button.dataset.companionAction === action)) {
    respond(map().perform(action, target.value));
  } else {
    const help = 'Try “follow me” or “stay here”. Choose a nearby character before asking to talk, do a task, play or spar.';
    setText(status, help);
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
        if (voiceRequest === current && accountReady()) setText(status, message);
      },
    });
    if (voiceRequest === current && accountReady()) runCommand(text);
  } catch (error) {
    if (voiceRequest === current && accountReady()) setText(status, error?.message || 'Try the microphone again or type a command.');
  } finally {
    if (voiceRequest === current) {
      voiceRequest = null;
      recording = false;
      renderProfileControls();
    }
  }
}

trigger.addEventListener('click', () => {
  if (!accountReady()) return;
  if (panel.open) return panel.close();
  panel.show();
  trigger.setAttribute('aria-expanded', 'true');
  renderProfileControls();
  renderScene();
});
byId('close').addEventListener('click', () => panel.close());
panel.addEventListener('close', () => {
  trigger.setAttribute('aria-expanded', 'false');
  cancelVoice();
  if (accountReady()) trigger.focus({ preventScroll: true });
});
panel.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !event.isComposing) {
    event.preventDefault();
    panel.close();
  }
});
sync.addEventListener('click', syncProfile);
source.addEventListener('change', () => {
  const id = source.value;
  void updateProfile(signal => account().select(id, { signal }), 'Changing companion…',
    option => option?.id === 'off' ? 'Companion turned off.' : option.name + ' is ready.');
});
upload.addEventListener('change', () => {
  const [file] = upload.files;
  upload.value = '';
  if (file) void updateProfile(() => account().importPortrait(file), 'Preparing portrait…', () => 'Avatar Builder portrait ready.');
});
clearPortrait.addEventListener('click', () => {
  void updateProfile(() => account().clearPortrait(), 'Removing portrait…', () => 'Portrait removed from this browser.');
});
sprite.addEventListener('change', () => {
  const [file] = sprite.files;
  sprite.value = '';
  if (file) void updateProfile(() => account().importSprite(file), 'Preparing sprite…', () => 'Walking sprite ready.');
});
removeSprite.addEventListener('click', () => {
  void updateProfile(() => account().removeSprite(), 'Removing sprite…', () => 'Sprite sheet removed from this browser.');
});
follow.addEventListener('click', () => changeFollowing(true));
stay.addEventListener('click', () => changeFollowing(false));
target.addEventListener('change', renderScene);
for (const button of actionButtons) {
  button.addEventListener('click', () => respond(map().perform(button.dataset.companionAction, target.value)));
}
choices.addEventListener('click', event => {
  const button = event.target.closest('[data-companion-choice]');
  if (button && !button.disabled) respond(map().advance(button.dataset.companionChoice));
});
dismiss.addEventListener('click', () => {
  map().dismiss();
  renderScene();
  target.focus();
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
  if (muted) account()?.stopSpeaking();
  try { window.localStorage.setItem('waterfront:companion:muted', muted ? '1' : '0'); } catch { /* Session mute still works. */ }
  renderProfileControls();
});
document.getElementById('map').addEventListener('waterfront:map-painted', renderScene);
window.addEventListener('waterfront:access', syncAccess);
window.addEventListener('waterfront:companion-map-ready', syncAccess);
document.addEventListener('visibilitychange', () => { if (document.hidden) cancelVoice(); });
syncAccess();
