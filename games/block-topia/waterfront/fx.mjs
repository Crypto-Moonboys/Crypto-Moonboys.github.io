import { sheets } from './fx-catalog.mjs?v=1';

const cell = 96;
const frames = 8;
const frameDuration = 1000;
const stillDuration = 450;
const maxWorldEffects = 16;
const maxUiEffects = 8;
const clipById = new Map();
const images = new Map();
for (const [sheet, { fps, clips }] of Object.entries(sheets)) {
  clips.forEach(([id, intensity, anchor], row) => {
    clipById.set(id, { sheet, fps, intensity, anchor, row });
  });
}

const motion = matchMedia('(prefers-reduced-motion: reduce)');

function load(sheet) {
  if (!images.has(sheet)) {
    const image = new Image();
    image.src = new URL(`./assets/effects/${sheet}-runtime.webp`, import.meta.url).href;
    images.set(sheet, image.decode().then(() => image).catch(() => null));
  }
  return images.get(sheet);
}

function duration(clip) {
  return motion.matches ? stillDuration : frames * frameDuration / clip.fps;
}

function draw(context, clip, image, elapsed, x, y, size) {
  const frame = motion.matches ? 3 : Math.min(frames - 1, Math.floor(elapsed * clip.fps / frameDuration));
  context.drawImage(image, frame * cell, clip.row * cell, cell, cell, x - size / 2, y - size / 2, size, size);
}

export function resultEffect(wins, losses) {
  return wins === losses ? 'match-draw' : wins > losses ? 'match-win' : 'match-loss';
}

const ui = [];
function remove(effect) {
  cancelAnimationFrame(effect.frame);
  effect.canvas.remove();
  const index = ui.indexOf(effect);
  if (index !== -1) ui.splice(index, 1);
}

export async function playUi(id, target, { impact = false, guard } = {}) {
  const clip = clipById.get(id);
  if (!clip || !target?.isConnected || document.hidden) return;
  const requested = performance.now();
  const image = await load(clip.sheet);
  if (!image || document.hidden || !target.isConnected || guard?.() === false ||
      performance.now() - requested > 4000) return;
  const rect = target.getBoundingClientRect();
  if (!rect.width || !rect.height || rect.bottom < 0 || rect.top > innerHeight) return;
  const host = target.closest('dialog[open]') ?? document.fullscreenElement ?? document.body;
  if (ui.length >= maxUiEffects) remove(ui[0]);
  const size = impact ? (clip.intensity === 3 ? 84 : 54) : (clip.intensity === 1 ? 30 : 44);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = cell;
  canvas.className = 'waterfront-fx-ui';
  canvas.dataset.waterfrontFx = id;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.width = canvas.style.height = size + 'px';
  const centerX = impact ? rect.right - Math.min(10, rect.width / 2) : rect.left + rect.width / 2;
  canvas.style.left = Math.max(0, Math.min(innerWidth - size, centerX - size / 2)) + 'px';
  canvas.style.top = Math.max(0, rect.top + rect.height / 2 - size / 2 - (impact ? 12 : 0)) + 'px';
  host.append(canvas);
  const context = canvas.getContext('2d');
  context.imageSmoothingEnabled = false;
  const effect = { canvas, frame: undefined };
  const start = performance.now();
  function tick(now) {
    if (document.hidden || !target.isConnected || guard?.() === false ||
        host instanceof HTMLDialogElement && !host.open || now - start >= duration(clip)) {
      remove(effect);
      return;
    }
    context.clearRect(0, 0, cell, cell);
    draw(context, clip, image, Math.max(0, now - start), cell / 2, cell / 2, cell);
    effect.frame = requestAnimationFrame(tick);
  }
  ui.push(effect);
  effect.frame = requestAnimationFrame(tick);
}

export function createWorldEffects({ repaint, inView }) {
  let active = [];
  const seen = new Map();
  const limitTime = new Map();
  function play(id, x, y, { delay = 0, key = id, ambient = false, spriteSize = 0 } = {}) {
    const clip = clipById.get(id);
    if (!clip || document.hidden || !inView(x, y)) return;
    if (clip.anchor === 'head') y -= spriteSize;
    if (clip.anchor === 'body') y -= spriteSize / 2;
    const now = performance.now();
    if (ambient && (now - (limitTime.get(key) ?? -Infinity) < 3200 ||
        active.filter(item => item.ambient).length >= 5)) return;
    if (ambient) limitTime.set(key, now);
    if (active.length >= maxWorldEffects) active.shift();
    const effect = { clip, x, y, ambient, requested: now, start: null, image: null };
    active.push(effect);
    void load(clip.sheet).then(image => {
      if (!image || !active.includes(effect) || document.hidden || performance.now() - now > 4000) return;
      effect.image = image;
      effect.start = performance.now() + (motion.matches ? 0 : delay);
      if (motion.matches) {
        // The harbor skips its animation loop in reduced motion. Paint the still and clear it once.
        setTimeout(() => {
          if (active.includes(effect)) repaint();
        }, stillDuration + 40);
      }
      repaint();
    });
  }
  function observe(key, state, id, x, y) {
    const prior = seen.get(key);
    seen.set(key, state);
    if (prior !== undefined && prior !== state && id) play(id, x, y, { key, ambient: true });
  }
  function paint(context) {
    const now = performance.now();
    active = active.filter(effect => effect.start === null
      ? now - effect.requested < 4000 : now - effect.start < duration(effect.clip));
    for (const { clip, image, start, x, y } of active) {
      if (!image || now < start || !inView(x, y)) continue;
      draw(context, clip, image, now - start, x, y, [0, 24, 36, 50][clip.intensity]);
    }
  }
  function clear() {
    active = [];
    seen.clear();
    limitTime.clear();
  }
  return { play, observe, paint, clear };
}

const leaderIds = ['jack-the-bull', 'nine-toes-joe', 'nobby', 'jimmy-rugpull', 'zarah8',
  'danny-rankz', 'eddie-stax', 'chada-boi', 'teddy-boi-jones'];

export function actorEffect(id, index) {
  if (Number.isInteger(index)) return leaderIds[index] ?? 'npc-notice';
  if (id === 'roamer:sailor-bear') return 'bear-salute';
  if (id === 'roamer:burglar-bear') return 'bear-sneak';
  if (id === 'roamer:graff-bear') return 'bear-tag';
  if (id === 'roamer:camo-bear') return 'bear-brace';
  if (id.includes('bear')) return 'bear-greet';
  if (id.startsWith('roamer:police') || id.startsWith('patrol:')) return 'bot-patrol';
  if (id.includes('boombox')) return 'bot-boombox';
  if (id.startsWith('bot-fish-')) return 'bot-fish';
  if (/^(crew|freight|artist):/.test(id) || /^roamer:(electric-|.*-mech$|.*-bot$|.*-robot$|gregz-robot-|wax-builder$)/.test(id)) return 'bot-scan';
  return 'npc-notice';
}

const buttonEffects = {
  'zoom-in': 'zoom-in', 'zoom-out': 'zoom-out',
  'map-info': 'panel-open', 'waterfront-companion-open': 'panel-open',
  'waterfront-companion-close': 'panel-close',
};

function connect() {
  document.addEventListener('click', event => {
    const control = event.target instanceof Element && event.target.closest('button, summary, select, input[type=checkbox], input[type=file], a[href]');
    if (!control || control.matches(':disabled, [aria-disabled=true]')) return;
    // Read a disclosure's open state before the browser performs its default toggle.
    const clip = control.matches('summary')
      ? (control.parentElement.open ? 'panel-close' : 'panel-open')
      : buttonEffects[control.id] ?? 'button-press';
    void playUi(clip, control);
  }, { capture: true });
  document.addEventListener('fullscreenchange', () => {
    void playUi('fullscreen', document.getElementById('map-fullscreen'));
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) for (const item of [...ui]) remove(item);
  });
}

window.waterfrontFx = { playUi, createWorldEffects, resultEffect, actorEffect };
connect();
