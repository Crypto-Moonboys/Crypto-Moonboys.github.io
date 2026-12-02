import { ART_ASSETS, ART_SPRITES } from './game-art-data.js';
import { createModularFrames, FRAME_COLORS } from './modular-frames.js';
export const UPGRADE_ART = ['speed', 'pelletValue', 'powerDuration', 'shield', 'ghostSlow', 'chainBonus', 'revive'];
export function animationFrame(count, time, fps = 8, reduced = false) {
  return reduced ? 0 : Math.floor(Math.max(0, time) * fps) % count;
}
export function pulseAt(time, reduced = false) { return reduced ? 1 : 0.88 + 0.12 * Math.sin(time * 3); }

export function createGameArt({ createImage = () => new Image(), reducedMotion } = {}) {
  const motionPreference = reducedMotion ? null : globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  reducedMotion ||= () => motionPreference?.matches || false;
  const assets = new Map(), widgets = new Set(), effects = [];
  const panels = createModularFrames({ createImage });
  let worldTime = 0, uiTime = 0, effectTime = 0, disposed = false, style = null;
  function getImage(key) {
    if (disposed) return null;
    if (!assets.has(key)) {
      const image = createImage(), entry = { image, ready: false };
      image.onload = () => { if (!disposed) entry.ready = true; };
      image.onerror = () => { entry.ready = false; };
      assets.set(key, entry); image.src = ART_ASSETS[key];
    }
    const asset = assets.get(key);
    return asset?.ready ? asset.image : null;
  }
  function draw(ctx, key, x, y, size, { ui = false, frame, glow = true, selected = false } = {}) {
    const data = ART_SPRITES[key];
    if (!data) return false;
    const image = getImage(data.asset);
    if (!image) return UPGRADE_ART.includes(key) ? draw(ctx, key + 'Icon', x, y, size, { ui, glow, selected }) : false;
    const time = ui ? uiTime : worldTime, reduced = reducedMotion();
    const index = frame ?? animationFrame(data.frames.length, time, 8, reduced);
    const [sx, sy, sw, sh, ax, ay] = data.frames[Math.min(data.frames.length - 1, Math.max(0, index))];
    const scale = size / data.extent;
    ctx.save();
    ctx.globalAlpha *= glow ? pulseAt(time, reduced) : 1;
    // Ordinary chips keep their baked glow; larger pickups and status art get a soft halo.
    if (glow && size >= 12) {
      ctx.shadowColor = data.color;
      ctx.shadowBlur = Math.min(10, size * (selected ? 0.12 : 0.055)) * pulseAt(time, reduced);
    }
    ctx.drawImage(image, sx, sy, sw, sh, x - ax * scale, y - ay * scale, sw * scale, sh * scale);
    ctx.restore();
    return true;
  }
  function frame(ctx, key, x, y, width, height) {
    const tone = { hud:'cyan', boss:'red', banner:'purple', start:'cyan', over:'red', warning:'red', risk:'gold', event:'cyan' }[key];
    if (!tone) return false;
    ctx.save(); ctx.shadowColor = FRAME_COLORS[tone];
    ctx.shadowBlur = 3 * pulseAt(uiTime, reducedMotion());
    const ready = panels.draw(ctx, tone, x, y, width, height, key === 'boss' ? 4 : key === 'hud' ? Math.min(12, height * 0.18) : key === 'start' || key === 'over' ? 24 : 18);
    ctx.restore(); return ready;
  }
  function addCanvas(parent, kind, key) {
    const canvas = document.createElement('canvas'); canvas.setAttribute('aria-hidden', 'true');
    canvas.className = kind === 'banner' ? 'pc-art-banner' : 'pc-art-choice';
    canvas.width = 128; canvas.height = 128;
    parent.prepend(canvas); widgets.add({ canvas, parent, kind, key });
  }
  return {
    draw, frame,
    tick(dt, running, paused) {
      if (disposed) return;
      uiTime += dt;
      if (running && !paused) worldTime += dt;
      if (!paused) effectTime += dt;
      for (let i = effects.length - 1; i >= 0; i--) if (effectTime - effects[i].start >= effects[i].duration) effects.splice(i, 1);
    },
    emit(key, x, y) {
      if (disposed) return;
      if (effects.some(fx => fx.key === key && Math.hypot(fx.x - x, fx.y - y) < 0.2 && effectTime - fx.start < 0.12)) return;
      getImage('effects');
      if (effects.length >= 48) effects.shift();
      effects.push({ key, x, y, start: effectTime, duration: key === 'burst' ? 0.7 : 0.4 });
    },
    drawEffects(ctx, cell) {
      for (const fx of effects) {
        const age = (effectTime - fx.start) / fx.duration;
        draw(ctx, fx.key, (fx.x + 0.5) * cell, (fx.y + 0.5) * cell, cell * (fx.key === 'burst' ? 1.1 : 0.65), {
          frame: reducedMotion() ? 3 : Math.min(5, Math.floor(age * 6)), glow: !reducedMotion(),
        });
      }
    },
    choice(parent, id) { addCanvas(parent, 'choice', UPGRADE_ART.includes(id) ? id : 'risk'); },
    banner(parent, kind = 'event') { addCanvas(parent, 'banner', kind); },
    drawUI() {
      for (const widget of widgets) {
        const { canvas, parent, kind, key } = widget;
        if (!canvas.isConnected) { widgets.delete(widget); continue; }
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;
        if (kind === 'banner') {
          const w = Math.max(1, parent.clientWidth), h = Math.max(1, parent.clientHeight);
          if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
          ctx.clearRect(0, 0, w, h);
          parent.classList.toggle('pc-art-loaded', frame(ctx, key, 0, 0, w, h));
        } else {
          ctx.clearRect(0, 0, 128, 128);
          const selected = parent.matches(':hover, :focus-visible');
          draw(ctx, key, 64, 64, selected ? 106 : 96, { ui: true, selected });
        }
      }
    },
    installStyles(parent) {
      style = document.createElement('style');
      style.textContent = `
.pc-art-choice{display:block;width:64px;height:64px;float:left;margin:0 10px 4px 0;pointer-events:none}
.pc-choice:focus-visible{outline:2px solid #7eeaff;outline-offset:3px}
.pc-choice:hover{box-shadow:inset 0 0 18px #39cfff22}
.pc-modal{max-height:90%;overflow:auto}
.pc-art-banner{position:absolute;inset:0;width:100%;height:100%;z-index:-1;pointer-events:none}
.pc-banner{isolation:isolate;white-space:normal;text-align:center;width:max-content;max-width:80%;box-sizing:border-box;padding:16px 32px}
.pc-banner.pc-art-loaded{background:rgba(7,13,23,.94);border-color:transparent;border-radius:0;text-shadow:0 1px 3px #000}
@media(max-width:480px){.pc-art-choice{width:46px;height:46px}.pc-banner{font-size:.72rem;padding:14px 25px}}
@media(prefers-reduced-motion:reduce){.pc-banner{transition:none}.pc-choice{transition:none}}
`;
      parent.appendChild(style);
    },
    reset() { effects.length = 0; worldTime = 0; effectTime = 0; },
    destroy() {
      disposed = true; effects.length = 0;
      panels.destroy();
      for (const { image } of assets.values()) { image.onload = null; image.onerror = null; }
      assets.clear(); for (const { canvas } of widgets) canvas.remove(); widgets.clear();
      style?.remove();
    },
  };
}
