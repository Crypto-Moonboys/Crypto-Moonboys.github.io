import { createCompanionVoice, companionIntent } from './companion-voice.mjs?v=2';

const PORTRAIT_SIZE = 160;
const PORTRAIT_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const CHOICES = new Set(['off', 'moonpet', 'pfp', 'esp32', 'walker', 'trainer', 'sprite', 'wiki']);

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

function readImage(src, crossOrigin) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    if (crossOrigin) image.crossOrigin = crossOrigin;
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not read that image.'));
    image.src = src;
  });
}

async function portraitData(file, sheet = false) {
  if (!file || !PORTRAIT_TYPES.has(file.type) || file.size > 5 * 1024 * 1024 || !file.size) {
    throw new Error('Choose a PNG, JPEG or WebP image up to 5 MB.');
  }
  const url = URL.createObjectURL(file);
  try {
    const image = await readImage(url);
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!width || !height || width * height > 20_000_000) throw new Error('Choose a smaller portrait.');
    if (sheet && (width !== height || width < 64 || width % 4 !== 0)) {
      throw new Error('Use a square sprite sheet with four columns and four equally sized rows.');
    }
    const size = Math.min(width, height);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = PORTRAIT_SIZE;
    const context = canvas.getContext('2d');
    context.imageSmoothingEnabled = !sheet;
    context.drawImage(image, (width - size) / 2, (height - size) / 2,
      size, size, 0, 0, PORTRAIT_SIZE, PORTRAIT_SIZE);
    return { data: sheet ? canvas.toDataURL('image/png') : canvas.toDataURL('image/webp', 0.85), image: canvas };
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

function addPortrait(options, image) {
  options.pfp = { id: 'pfp', type: 'pfp', name: 'My PFP', image, description: 'Your imported portrait.' };
  options.walker = { id: 'walker', type: 'walker', name: 'Harbor walker', image, description: 'Your PFP with a harbor walking body.' };
  options.trainer = { id: 'trainer', type: 'walker', outfit: 'trainer', name: 'Street trainer', image, description: 'Your PFP with a trainer walking body.' };
}

function addSprite(options, sheet) {
  const preview = document.createElement('canvas');
  const cell = (sheet.naturalWidth || sheet.width) / 4;
  preview.width = preview.height = cell;
  preview.getContext('2d').drawImage(sheet, 0, 0, cell, cell, 0, 0, cell, cell);
  options.sprite = { id: 'sprite', type: 'sprite', name: 'My walking sprite', image: preview, sheet,
    description: 'Your own four-direction character.' };
}

async function loadWikiArt(wiki) {
  if (!/^community-[a-z0-9-]+$/u.test(wiki.slug) || wiki.url !== '/wiki/' + wiki.slug + '.html') return null;
  const response = await fetch(wiki.url, { credentials: 'same-origin', signal: AbortSignal.timeout(5_000) });
  if (!response.ok) return null;
  const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
  const sameSite = '/images/community-wikis/' + wiki.slug + '/';
  const assetName = '[a-z0-9][a-z0-9_-]*-runtime\\.webp';
  const local = new RegExp('^' + sameSite + assetName + '$', 'u');
  const remote = new RegExp('^https://raw\\.githubusercontent\\.com/Crypto-Moonboys/Crypto-Moonboys\\.github\\.io/[a-f0-9]{40}/community-wikis/' +
    wiki.slug + '/assets/' + assetName + '$', 'u');
  const image = [...doc.querySelectorAll('.community-wiki-mascot, main img')].map(el => el.getAttribute('src'))
    .find(src => src && (local.test(src) || remote.test(src)));
  return image ? readImage(image, remote.test(image) ? 'anonymous' : undefined) : null;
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
    return { options: Object.values(current.options), selected: current.selected,
      sharedArt: current.sharedArt, sharedExplorer: current.sharedExplorer };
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
        egg: data.pet.phase === 'egg', loadImage: () => petImage(data.pet),
      };
    }
    const storedPortrait = readSetting(turn.owner, 'portrait');
    if (isPortrait(storedPortrait)) {
      const image = await readImage(storedPortrait).catch(() => null);
      if (image) addPortrait(options, image);
    }
    const storedSheet = readSetting(turn.owner, 'sprite');
    if (isPortrait(storedSheet)) {
      const sheet = await readImage(storedSheet).catch(() => null);
      if (sheet?.naturalWidth === PORTRAIT_SIZE && sheet.naturalHeight === PORTRAIT_SIZE) addSprite(options, sheet);
    }
    if (data.device?.appearance === 'esp32') {
      const syncedPet = data.device.pet_art === true ? options.moonpet : null;
      options.esp32 = {
        id: 'esp32', type: 'esp32', name: 'My ESP32 companion',
        description: syncedPet ? syncedPet.name + ' is synced to your paired board.' : 'The face from your paired board.',
        egg: data.pet?.phase === 'egg', loadImage: syncedPet?.loadImage,
      };
    }
    const stored = readSetting(turn.owner, 'choice');
    if (stored === 'wiki') {
      const wiki = await operation('wiki', {}, signal).then(data => data.wiki).catch(() => null);
      const image = wiki && await loadWikiArt(wiki).catch(() => null);
      if (image) options.wiki = wikiAppearance(wiki, image);
    }
    check(turn);
    if (request !== generation || signal?.aborted) throw new DOMException('Companion sync cancelled', 'AbortError');
    const previous = current?.owner === turn.owner && current?.lease === turn.lease ? current : null;
    // A browser with disabled storage can still keep a portrait and selection for this visit.
    if (!options.pfp && previous?.options.pfp) addPortrait(options, previous.options.pfp.image);
    if (!options.sprite && previous?.options.sprite) options.sprite = previous.options.sprite;
    const choice = previous?.selected ?? stored ?? (options.moonpet ? 'moonpet' : options.esp32 ? 'esp32' : 'off');
    current = { ...turn, options, selected: Object.hasOwn(options, choice) ? choice : 'off',
      sharedArt: data.shared_art === true, sharedExplorer: data.shared_explorer === true };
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
    addPortrait(current.options, image);
    return select('pfp');
  }

  async function clearPortrait() {
    const turn = active();
    await ensureProfile(turn);
    writeSetting(turn.owner, 'portrait', null);
    for (const id of ['pfp', 'walker', 'trainer']) delete current.options[id];
    if (['pfp', 'walker', 'trainer'].includes(current.selected)) return select('off');
    return profile();
  }

  async function importSprite(file) {
    const turn = active();
    await ensureProfile(turn);
    const { data, image } = await portraitData(file, true);
    check(turn);
    if (!current) throw new DOMException('Companion import cancelled', 'AbortError');
    if (isPortrait(data)) writeSetting(turn.owner, 'sprite', data);
    addSprite(current.options, image);
    return select('sprite');
  }

  async function removeSprite() {
    const turn = active();
    await ensureProfile(turn);
    writeSetting(turn.owner, 'sprite', null);
    delete current.options.sprite;
    return current.selected === 'sprite' ? select('off') : profile();
  }

  function operation(op, body = {}, signal) {
    const turn = active();
    return post('/blocktopia/waterfront/companion', { ...body, op, lease_id: turn.lease }, turn, signal);
  }

  function wikiAppearance(wiki, image) {
    return { id: 'wiki', type: 'wiki', name: wiki.name, image, description: 'Art from your published Wiki Profile.' };
  }

  async function useWiki(wiki) {
    const turn = active();
    await ensureProfile(turn);
    const image = await loadWikiArt(wiki).catch(() => null);
    check(turn);
    if (!image) throw new Error('Add an approved image to your published Profile page to use its art.');
    current.options.wiki = wikiAppearance(wiki, image);
    return select('wiki');
  }

  function draft(instruction) {
    return post('/telegram-pets/app/wiki-draft', { page_kind: 'world', instruction }, active());
  }

  const voice = createCompanionVoice((operation, body, turn, signal) =>
    post('/telegram-pets/app/companion/' + operation, body, turn, signal), active);
  function reset() {
    generation += 1;
    current = null;
    voice.cancelListening();
    voice.stopSpeaking();
  }

  return Object.freeze({ load, select, importPortrait, clearPortrait, importSprite, removeSprite, operation, useWiki, draft, reset,
    listen: voice.listen, stopListening: voice.stopListening, cancelListening: voice.cancelListening,
    speak: voice.speak, stopSpeaking: voice.stopSpeaking, intent: companionIntent });
}
