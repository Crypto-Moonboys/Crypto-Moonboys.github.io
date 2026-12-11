import { createCompanionVoice, companionIntent } from './companion-voice.mjs?v=1';

const PORTRAIT_SIZE = 160;
const PORTRAIT_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const CHOICES = new Set(['off', 'moonpet', 'pfp', 'esp32']);

// Each browser keeps preferences and imported PFP artwork under its signed account.
function storageKey(owner, key) {
  return 'waterfront:companion:v1:' + owner + ':' + key;
}

function readSetting(owner, key) {
  try { return localStorage.getItem(storageKey(owner, key)); }
  catch { return null; }
}

function writeSetting(owner, key, value) {
  try {
    if (value == null) localStorage.removeItem(storageKey(owner, key));
    else localStorage.setItem(storageKey(owner, key), value);
  } catch { /* The open session still works without browser storage. */ }
}

function readImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not read that image.'));
    image.src = src;
  });
}

async function portraitData(file) {
  if (!file || !PORTRAIT_TYPES.has(file.type) || file.size > 5 * 1024 * 1024 || !file.size) {
    throw new Error('Choose a PNG, JPEG or WebP image up to 5 MB.');
  }
  const url = URL.createObjectURL(file);
  try {
    const image = await readImage(url);
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!width || !height || width * height > 20_000_000) throw new Error('Choose a smaller portrait.');
    const size = Math.min(width, height);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = PORTRAIT_SIZE;
    canvas.getContext('2d').drawImage(image, (width - size) / 2, (height - size) / 2,
      size, size, 0, 0, PORTRAIT_SIZE, PORTRAIT_SIZE);
    return { data: canvas.toDataURL('image/webp', 0.85), image: canvas };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function isPortrait(data) {
  return typeof data === 'string' && /^data:image\/(webp|png);base64,[A-Za-z0-9+/=]+$/.test(data) && data.length < 250_000;
}

let artLoader;
function loadArtLoader() {
  if (window.MoonpetBotArtLoader) return Promise.resolve(window.MoonpetBotArtLoader);
  artLoader ||= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/js/moonpet-bot-art-loader.js?v=20261211-front-sprite-pipeline';
    script.onload = () => window.MoonpetBotArtLoader ? resolve(window.MoonpetBotArtLoader) : reject(new Error('Pet art unavailable.'));
    script.onerror = () => { script.remove(); reject(new Error('Pet art unavailable.')); };
    document.head.append(script);
  }).catch(error => { artLoader = null; throw error; });
  return artLoader;
}

function petImage(pet) {
  return loadArtLoader().then(loader => loader.loadMoonpetBotArt({
    speciesId: pet.art_identity_id || pet.species_id || '',
    evolutionStage: pet.phase === 'egg' ? 0 : Math.max(1, Number(pet.evolution) || 1),
  })).then(pack => {
    const asset = pack.assetsByRole[pack.roleMap.idle || 'front_idle'];
    const frame = asset?.frames[0];
    if (!frame || !asset.image) return null;
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 160 / Math.max(frame.w, frame.h));
    canvas.width = Math.max(1, Math.round(frame.w * scale));
    canvas.height = Math.max(1, Math.round(frame.h * scale));
    canvas.getContext('2d').drawImage(asset.image, frame.x, frame.y, frame.w, frame.h, 0, 0, canvas.width, canvas.height);
    return canvas;
  }).catch(() => null);
}

export function createWaterfrontCompanionAccount(session) {
  let current;
  let generation = 0;

  function active() {
    const value = session();
    if (!value || !value.telegramAuth || !value.lease) throw new Error('Join Waterfront to use your companion.');
    return value;
  }

  function check(turn) {
    const value = session();
    if (!value || value.owner !== turn.owner || value.lease !== turn.lease) throw new DOMException('Waterfront session changed', 'AbortError');
  }

  async function post(path, body, turn, signal) {
    check(turn);
    const api = window.MOONBOYS_API?.getApiBase?.({ mode: 'write' });
    if (!api) throw new Error('Companion service unavailable.');
    const deadline = AbortSignal.timeout(12_000);
    const response = await fetch(api + path, {
      method: 'POST', credentials: 'omit', cache: 'no-store',
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, telegram_auth: turn.telegramAuth }),
    });
    const data = await response.json();
    check(turn);
    if (!response.ok || !data.ok) throw new Error(data.error === 'seat_lost'
      ? 'Your Waterfront seat expired. Join again.' : 'The companion service could not complete the request.');
    return data;
  }

  function profile() {
    return { options: Object.values(current.options), selected: current.selected };
  }

  function setPortrait(image) {
    current.options.pfp = { id: 'pfp', type: 'pfp', name: 'My PFP', image, description: 'Your imported portrait.' };
  }

  async function load({ signal } = {}) {
    const turn = active();
    const request = ++generation;
    const data = await post('/blocktopia/waterfront/companion', { lease_id: turn.lease }, turn, signal);
    if (request !== generation || signal?.aborted) throw new DOMException('Companion sync cancelled', 'AbortError');

    const options = { off: { id: 'off', type: 'off', name: 'No companion' } };
    if (data.pet) {
      options.moonpet = {
        id: 'moonpet', type: 'moonpet', name: data.pet.name,
        description: 'Your selected Telegram Moonpet.', image: null,
        egg: data.pet.phase === 'egg',
      };
      // Load the already-approved Moonpet atlas and leave the game responsive during sync.
      const option = options.moonpet;
      option.loadImage = () => petImage(data.pet);
    }
    const storedPortrait = readSetting(turn.owner, 'portrait');
    if (isPortrait(storedPortrait)) {
      const image = await readImage(storedPortrait).catch(() => null);
      if (image) options.pfp = { id: 'pfp', type: 'pfp', name: 'My PFP', image, description: 'Your imported portrait.' };
    }
    if (data.device?.appearance === 'esp32') {
      options.esp32 = { id: 'esp32', type: 'esp32', name: 'My ESP32 companion', description: 'The face from your paired board.', egg: data.pet?.phase === 'egg' };
    }
    check(turn);
    if (request !== generation || signal?.aborted) throw new DOMException('Companion sync cancelled', 'AbortError');
    const stored = readSetting(turn.owner, 'choice');
    const previous = current?.owner === turn.owner && current?.lease === turn.lease ? current : null;
    // A browser with disabled storage can still keep a portrait and selection for this visit.
    if (!options.pfp && previous?.options.pfp) options.pfp = previous.options.pfp;
    const choice = previous?.selected ?? stored ?? (options.moonpet ? 'moonpet' : options.esp32 ? 'esp32' : 'off');
    current = { ...turn, options, selected: Object.hasOwn(options, choice) ? choice : 'off' };
    return profile();
  }

  async function ensureProfile(turn) {
    if (current?.owner !== turn.owner || current.lease !== turn.lease) await load();
    check(turn);
    if (!current) throw new DOMException('Companion sync cancelled', 'AbortError');
  }

  async function select(id, { signal } = {}) {
    const turn = active();
    await ensureProfile(turn);
    if (signal?.aborted) throw new DOMException('Selection cancelled', 'AbortError');
    if (!CHOICES.has(id) || !Object.hasOwn(current.options, id)) throw new Error('That companion is unavailable.');
    current.selected = id;
    writeSetting(turn.owner, 'choice', id);
    return profile();
  }

  async function importPortrait(file) {
    const turn = active();
    await ensureProfile(turn);
    const { data, image } = await portraitData(file);
    check(turn);
    if (!current) throw new DOMException('Companion import cancelled', 'AbortError');
    if (isPortrait(data)) writeSetting(turn.owner, 'portrait', data);
    setPortrait(image);
    return select('pfp');
  }

  async function clearPortrait() {
    const turn = active();
    await ensureProfile(turn);
    writeSetting(turn.owner, 'portrait', null);
    delete current.options.pfp;
    if (current.selected === 'pfp') return select('off');
    return profile();
  }

  const voice = createCompanionVoice((operation, body, turn, signal) =>
    post('/telegram-pets/app/companion/' + operation, body, turn, signal), active);
  function reset() {
    generation += 1;
    current = null;
    voice.cancelListening();
    voice.stopSpeaking();
  }

  return Object.freeze({ load, select, importPortrait, clearPortrait, reset,
    listen: voice.listen, stopListening: voice.stopListening, cancelListening: voice.cancelListening,
    speak: voice.speak, stopSpeaking: voice.stopSpeaking, intent: companionIntent });
}
