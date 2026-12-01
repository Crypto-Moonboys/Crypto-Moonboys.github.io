/**
 * meme-visual-hotfix.js — page-level AUDIO layer for Invaders 3008.
 *
 * HISTORY / IMPORTANT:
 * This file used to monkey-patch CanvasRenderingContext2D.prototype
 * (drawImage / fillText / fillRect / strokeRect / stroke) in order to swap
 * enemy sprites at draw time and paint neon auras, boss glow rings and
 * scanlines over the art. That de-optimised every canvas call on the page and
 * fought the renderer for control of the visuals.
 *
 * All of that is gone. Sprite selection and every visual decision now live in
 * render-system.js, which draws the atlas directly. What remains here is the
 * part that was never visual: pooled sound effects driven by the read-only
 * per-frame state hook.
 *
 * This module must never draw.
 */
(function () {
  if (typeof window === 'undefined' || window.__INVADERS_AUDIO_LAYER__) return;
  window.__INVADERS_AUDIO_LAYER__ = true;
  // Legacy flag: older bundles check this to avoid double-installing.
  window.__INVADERS_RANDOM_ASSET_LAYER__ = true;

  const INVADERS_AUDIO_MASTER_SCALE = 0.3;
  const SOUND_SLOT_COUNT = 7;

  const KILLED_SOUND_SRCS = [
    '/games/invaders-3008/killed%20one.mp3',
    '/games/invaders-3008/killed%20two.mp3',
    '/games/invaders-3008/killed%20three.mp3',
    '/games/invaders-3008/killed%20four.mp3',
    '/games/invaders-3008/killed%20five.mp3',
    '/games/invaders-3008/killed%20six.mp3',
    '/games/invaders-3008/killed%20seven.mp3',
  ];
  const ALIEN_DROP_SOUND_SRC = '/games/invaders-3008/shit%20drop.mp3';
  const RARE_SHIP_SOUND_SRC = '/games/invaders-3008/rare%20ships.mp3';

  const killedSoundPools = KILLED_SOUND_SRCS.map(() => []);
  const alienDropSoundPool = [];
  const rareShipSoundPool = [];

  let currentWave = 1;
  let killedSoundSlots = shuffleSlots(currentWave);
  let killedSoundCursor = 0;
  let alienDropSoundCursor = 0;
  let rareShipSoundCursor = 0;
  let lastKilledSoundAt = 0;
  let lastAlienDropSoundAt = 0;
  let lastRareShipSoundAt = 0;
  let cachedCanvasH = 0;

  // ── Master volume scaling ───────────────────────────────────────────────────

  function clampVolume(value) {
    return Math.max(0, Math.min(1, Number(value) || 0));
  }

  function patchAudioParam(param) {
    if (!param || param.__INVADERS_AUDIO_SCALE_PATCHED__) return;
    Object.defineProperty(param, '__INVADERS_AUDIO_SCALE_PATCHED__', { value: true });
    for (const methodName of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime']) {
      if (typeof param[methodName] !== 'function') continue;
      const original = param[methodName].bind(param);
      param[methodName] = function (value, ...args) {
        return original(clampVolume(value) * INVADERS_AUDIO_MASTER_SCALE, ...args);
      };
    }
  }

  function installInvadersAudioScale() {
    if (window.__INVADERS_AUDIO_MASTER_SCALE_PATCHED__) return;
    window.__INVADERS_AUDIO_MASTER_SCALE_PATCHED__ = true;
    const mediaProto = window.HTMLMediaElement && window.HTMLMediaElement.prototype;
    const volumeDescriptor = mediaProto && Object.getOwnPropertyDescriptor(mediaProto, 'volume');
    if (volumeDescriptor && typeof volumeDescriptor.set === 'function' && typeof volumeDescriptor.get === 'function') {
      Object.defineProperty(mediaProto, 'volume', {
        configurable: true,
        enumerable: volumeDescriptor.enumerable,
        get() { return volumeDescriptor.get.call(this); },
        set(value) { volumeDescriptor.set.call(this, clampVolume(value) * INVADERS_AUDIO_MASTER_SCALE); },
      });
    }
    for (const ContextCtor of [window.AudioContext, window.webkitAudioContext]) {
      if (!ContextCtor || !ContextCtor.prototype || ContextCtor.prototype.__INVADERS_GAIN_SCALE_PATCHED__) continue;
      const originalCreateGain = ContextCtor.prototype.createGain;
      if (typeof originalCreateGain !== 'function') continue;
      Object.defineProperty(ContextCtor.prototype, '__INVADERS_GAIN_SCALE_PATCHED__', { value: true });
      ContextCtor.prototype.createGain = function (...args) {
        const gainNode = originalCreateGain.apply(this, args);
        patchAudioParam(gainNode && gainNode.gain);
        return gainNode;
      };
    }
  }

  // ── Wave-seeded sound rotation ──────────────────────────────────────────────

  function shuffleSlots(wave) {
    const slots = KILLED_SOUND_SRCS.map((_, index) => index);
    let seed = (Math.max(1, Number(wave) || 1) * 2654435761) >>> 0;
    for (let i = slots.length - 1; i > 0; i--) {
      seed = (Math.imul(seed ^ (seed >>> 15), 2246822519) + i) >>> 0;
      const j = seed % (i + 1);
      const tmp = slots[i];
      slots[i] = slots[j];
      slots[j] = tmp;
    }
    return slots;
  }

  function setWave(wave) {
    const next = Math.max(1, Number(wave) || 1);
    if (next === currentWave) return;
    currentWave = next;
    killedSoundSlots = shuffleSlots(currentWave);
  }

  // ── Pooled playback ─────────────────────────────────────────────────────────

  function playPooledSound(src, pool, cursorRef, volume, reset) {
    const arcadeAudio = window.ArcadeAudio;
    if (arcadeAudio?.isMuted?.() || window._arcadeMuted || typeof Audio === 'undefined') return cursorRef;
    if (pool.length < 4) {
      const audio = new Audio(src);
      audio.preload = 'auto';
      pool.push(audio);
    }
    const audio = pool[cursorRef % pool.length];
    try {
      if (reset !== false) {
        audio.pause();
        audio.currentTime = 0;
      }
      audio.volume = volume;
      audio.play().catch(function () {});
    } catch (_) {}
    return cursorRef + 1;
  }

  function playKilledSound(slot) {
    const now = performance.now();
    if (now - lastKilledSoundAt < 22) return;
    lastKilledSoundAt = now;
    const soundIndex = killedSoundSlots[Math.abs(slot) % SOUND_SLOT_COUNT] % KILLED_SOUND_SRCS.length;
    killedSoundCursor = playPooledSound(KILLED_SOUND_SRCS[soundIndex], killedSoundPools[soundIndex], killedSoundCursor, 0.175);
  }

  function playAlienDropSound() {
    const now = performance.now();
    if (now - lastAlienDropSoundAt < 80) return;
    lastAlienDropSoundAt = now;
    alienDropSoundCursor = playPooledSound(ALIEN_DROP_SOUND_SRC, alienDropSoundPool, alienDropSoundCursor, 0.1875);
  }

  function playRareShipSound() {
    const now = performance.now();
    if (now - lastRareShipSoundAt < 900) return;
    lastRareShipSoundAt = now;
    rareShipSoundCursor = playPooledSound(RARE_SHIP_SOUND_SRC, rareShipSoundPool, rareShipSoundCursor, 0.195);
  }

  function stopRareShipSoundLoop() {
    for (const audio of rareShipSoundPool) {
      try { audio.pause(); audio.currentTime = 0; } catch (_) {}
    }
  }

  // ── Frame-state listeners ───────────────────────────────────────────────────

  function looksLikeEnemyDropBullet(item) {
    if (!item || typeof item !== 'object') return false;
    const vy = Number(item.vy), y = Number(item.y), w = Number(item.w), h = Number(item.h);
    if (!Number.isFinite(vy) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h)) return false;
    if (vy <= 0 || w > 6 || h < 8 || h > 16) return false;
    if (!cachedCanvasH) cachedCanvasH = Number(document.getElementById('invCanvas')?.height) || 0;
    const canvasH = cachedCanvasH || 960;
    return y < canvasH - 95;
  }

  function looksLikeRareShip(item) {
    if (!item || typeof item !== 'object') return false;
    // Only the top rogue mini boss gets the custom rare-ships MP3. Normal wave
    // golden invaders are also typed "golden" and made the old loop misfire.
    if (item.type !== 'mini_boss') return false;
    const x = Number(item.x), y = Number(item.y), w = Number(item.w), h = Number(item.h);
    return [x, y, w, h].every(Number.isFinite) && y <= 48 && w >= 24 && h >= 20;
  }

  // Perf: only objects we have not already classified are inspected.
  const seenFrameObjects = new WeakSet();
  function scanNewObjects(list, test) {
    if (!list || !list.length) return false;
    let found = false;
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (!item || typeof item !== 'object' || seenFrameObjects.has(item)) continue;
      seenFrameObjects.add(item);
      if (!found && test(item)) found = true;
    }
    return found;
  }

  // Kill sounds used to be inferred from the hit filter set on the canvas
  // context. The renderer now reports deaths directly in the frame state.
  let lastDeathCount = 0;
  function scanDeaths(state) {
    const count = Number(state.deathCount);
    if (!Number.isFinite(count)) return;
    // A new run restarts the counter; resync instead of going silent.
    if (count < lastDeathCount) lastDeathCount = count;
    if (count > lastDeathCount) {
      const fresh = Math.min(3, count - lastDeathCount);
      for (let i = 0; i < fresh; i++) playKilledSound(lastDeathCount + i);
    }
    lastDeathCount = count;
  }

  window.__INVADERS_FRAME_HOOK__ = function (state) {
    if (!state) return;
    setWave(state.wave);
    scanDeaths(state);
    if (scanNewObjects(state.invBullets, looksLikeEnemyDropBullet)) playAlienDropSound();
    if (scanNewObjects(state.miniEnemies, looksLikeRareShip)) playRareShipSound();
  };

  // ── Warm-up and mute handling ───────────────────────────────────────────────

  function warmEffectAudio() {
    window.removeEventListener('pointerdown', warmEffectAudio, true);
    window.removeEventListener('keydown', warmEffectAudio, true);
    window.removeEventListener('touchstart', warmEffectAudio, true);
    if (typeof Audio === 'undefined') return;
    const warm = (src, pool) => {
      if (pool.length) return;
      const audio = new Audio(src);
      audio.preload = 'auto';
      pool.push(audio);
    };
    KILLED_SOUND_SRCS.forEach((src, index) => warm(src, killedSoundPools[index]));
    warm(ALIEN_DROP_SOUND_SRC, alienDropSoundPool);
    warm(RARE_SHIP_SOUND_SRC, rareShipSoundPool);
  }
  window.addEventListener('pointerdown', warmEffectAudio, true);
  window.addEventListener('keydown', warmEffectAudio, true);
  window.addEventListener('touchstart', warmEffectAudio, { capture: true, passive: true });

  document.addEventListener('arcade-mute-change', (event) => {
    if (!event.detail?.muted) return;
    stopRareShipSoundLoop();
    for (const pool of [...killedSoundPools, alienDropSoundPool]) {
      for (const audio of pool) {
        try { audio.pause(); audio.currentTime = 0; } catch (_) {}
      }
    }
  });
  document.addEventListener('arcade-pause-change', (event) => {
    if (event?.detail?.paused) stopRareShipSoundLoop();
  });

  installInvadersAudioScale();
})();
