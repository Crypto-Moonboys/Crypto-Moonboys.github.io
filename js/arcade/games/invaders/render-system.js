import { createEffectSprites } from './effect-sprites.js?v=20261202';
import { createHazardSprites } from './hazard-sprites.js?v=20261202';
/**
 * render-system.js — all canvas drawing for Invaders 3008.
 *
 * Exports createRenderer(ctx, W, H) which returns a renderer object.
 * The renderer is pure canvas writes — it never mutates game state.
 */

import { bonusSourceRect, createBonusSpriteLoader } from './bonus-sprites.js?v=bonus-drops-20261201';
import { POWERUP_COLORS, POWERUP_ICONS, POWERUP_DURATION } from './powerup-system.js';
import { WAVE_BOSS, BUNKER_BLOCK_W, BUNKER_BLOCK_H } from './invader-system.js';
import { UPGRADE_DEFS, UPGRADE_COLORS, RARITY_COLORS } from './upgrade-system.js';
import { createPopupUI } from './popup-ui.js?v=compact-popups-20261202';
import { BOSS_ARCHETYPE_DEFS } from './boss-archetypes.js';
import { FROG_FLEET, frogIdentity, frogFrame, frogSourceRect, createFrogFleetLoader } from './frog-fleet.js?v=frog-fleet-20261201';
import { bossSpriteFrame, bossSpriteSourceRect, createBossSpriteLoader } from './boss-sprites.js?v=boss-fleet-20261201';

// Boss phase colour palette — shared between drawBoss() and the phase label.
const BOSS_PHASE_COLORS = ['#ff4444', '#ff8800', '#ff0055'];

// ── Type system ───────────────────────────────────────────────────────────────
// Meme Swarm 3008 uses the site's retro-16bit pairing:
//   Press Start 2P  — headings, scores, callouts. Blocky, unmistakably arcade.
//   Share Tech Mono — small labels, body copy, anything long or numeric, where
//                     Press Start 2P stops being legible (below ~8px).
// Both are loaded by the game page; the stacks fall back to Courier New.
const FONT_DISPLAY = '"Press Start 2P", "Courier New", monospace';
const FONT_MONO    = '"Share Tech Mono", "Cascadia Code", "Courier New", monospace';
// A glyph-safe stack for currency/astro symbols the pixel faces do not carry.
const FONT_SYMBOL  = '"Segoe UI Symbol", "Apple Symbols", system-ui, sans-serif';
// Upgrade icons are emoji; no pixel face carries them.
const FONT_EMOJI   = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

// Press Start 2P advances a full em per glyph — roughly 1.7x the width of the
// system-ui sizes this renderer was originally laid out against. Scaling down
// keeps every existing panel, card and banner measurement intact.
const PIXEL_SCALE = 0.6;

/** Arcade display face. `px` is the pre-existing system-ui size. */
function displayFont(px) {
  return `${Math.max(6, Math.round(px * PIXEL_SCALE))}px ${FONT_DISPLAY}`;
}
/** Small-text face. Share Tech Mono is narrow, so sizes carry over unchanged. */
function monoFont(px, weight) {
  return `${weight ? weight + ' ' : ''}${px}px ${FONT_MONO}`;
}

// ── Player-ship sprite loader ─────────────────────────────────────────────────
// Loads a transparent PNG asset for the player ship.
// Falls back to full primitive rendering when the asset is missing, still
// loading, or invalid.  No gameplay logic is touched.
//
// PLAYER_SHIP_ASSET_W / _H are the hitbox contract dimensions that must match
// SHIP_W/SHIP_H in bootstrap.js.  The loaded sprite is drawn at its natural
// (visual) dimensions, anchored to the hitbox's bottom-centre, so wider
// artwork (e.g. Bitcoin Cannon) is presented without distortion while keeping
// collision boundaries unchanged.
const PLAYER_SHIP_ASSET_W = 36;
const PLAYER_SHIP_ASSET_H = 20;
const PLAYER_SHIP_VISUAL_H = 40;
const PLAYER_SHIP_ASSET_SRC = '/games/invaders-3008/assets/ships/player-ship.png?v=bitcoin-cannon-level-1-20260711';

const _playerShip = (() => {
  if (typeof Image === 'undefined') return { status: 'unsupported', image: null };
  const entry = { status: 'loading', image: new Image() };
  entry.image.decoding = 'async';
  entry.image.onload = () => {
    const h = entry.image.naturalHeight;
    if (h > 0) {
      entry.status = 'ready';
    } else {
      entry.status = 'error';
      console.warn('[invaders] player-ship asset reported zero height. Using primitive fallback.');
    }
  };
  entry.image.onerror = () => { entry.status = 'error'; };
  entry.image.src = PLAYER_SHIP_ASSET_SRC;
  return entry;
})();

/** Returns the loaded player-ship Image, or null when the primitive should be used. */
function getPlayerShipImage() {
  return _playerShip.status === 'ready' ? _playerShip.image : null;
}

/** Exposed for integration tests only — do not use in gameplay code. */
export const __playerShipLoader = _playerShip;

// ── Bitcoin projectile sprite loader ──────────────────────────────────────────
const BITCOIN_PROJECTILE_SRC = '/art/invaders/generated/invaders-3008-bitcoin-projectile-transparent.png?v=bitcoin-projectile-wtf-20260711';
const _bitcoinProjectile = (() => {
  if (typeof Image === 'undefined') return { status: 'unsupported', image: null };
  const entry = { status: 'loading', image: new Image() };
  entry.image.decoding = 'async';
  entry.image.onload = () => { entry.status = entry.image.naturalWidth > 0 ? 'ready' : 'error'; };
  entry.image.onerror = () => { entry.status = 'error'; };
  entry.image.src = BITCOIN_PROJECTILE_SRC;
  return entry;
})();

// Load only sheets actually encountered; failed images retain procedural fallback.
const frogFleet = createFrogFleetLoader();
const bossSprites = createBossSpriteLoader();
const bonusSprites = createBonusSpriteLoader();
const drawHazard = createHazardSprites();
const drawWeaponEffect = createEffectSprites();
const spriteMotionPreference = typeof matchMedia === 'function'
  ? matchMedia('(prefers-reduced-motion: reduce)') : null;

// ── BTC bunker sprite loader ──────────────────────────────────────────────────
const BTC_BUNKER_ASSET_VERSION = 'btc-bunkers-native-20260722';
const BTC_BUNKER_ASSETS = Array.from({ length: 10 }, (_, index) => {
  if (typeof Image === 'undefined') return { status: 'unsupported', image: null, stage: index + 1 };
  const entry = { status: 'loading', image: new Image(), stage: index + 1 };
  entry.image.decoding = 'async';
  entry.image.onload = () => { entry.status = entry.image.naturalWidth > 0 ? 'ready' : 'error'; };
  entry.image.onerror = () => { entry.status = 'error'; };
  entry.image.src = `/art/invaders/generated/invaders-btc-${index + 1}.png?v=${BTC_BUNKER_ASSET_VERSION}`;
  return entry;
});
const BTC_BUNKER_FALLBACK_RATIO = 1.85;
const _bunkerVisualState = typeof WeakMap === 'undefined' ? null : new WeakMap();

function getBtcBunkerImage(stage) {
  const entry = BTC_BUNKER_ASSETS[stage - 1] || BTC_BUNKER_ASSETS[0];
  return entry && entry.status === 'ready' ? entry.image : null;
}

function getBunkerVisualState(bunker) {
  if (!_bunkerVisualState || !bunker) return null;

  let state = _bunkerVisualState.get(bunker);
  const remainingMaxHp = bunker.reduce((sum, blk) => sum + Math.max(0, Number(blk.maxHp) || 0), 0);
  const remainingHp = bunker.reduce((sum, blk) => sum + Math.max(0, Number(blk.hp) || 0), 0);
  if (!state) {
    state = { maxHp: remainingMaxHp, minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    _bunkerVisualState.set(bunker, state);
  }

  state.maxHp = Math.max(state.maxHp || 0, remainingMaxHp, remainingHp);
  for (const blk of bunker) {
    const x = Number(blk.x);
    const y = Number(blk.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    state.minX = Math.min(state.minX, x);
    state.minY = Math.min(state.minY, y);
    state.maxX = Math.max(state.maxX, x + BUNKER_BLOCK_W);
    state.maxY = Math.max(state.maxY, y + BUNKER_BLOCK_H);
  }

  return state;
}

/** Exposed for integration tests only — do not use in gameplay code. */
export const __btcBunkerLoader = BTC_BUNKER_ASSETS;

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} W  canvas logical width
 * @param {number} H  canvas logical height
 */
export function createRenderer(ctx, W, H) {
  let upgradeScreenEventOpen = false;
  let lastDrawState = null;
  const popupUI = createPopupUI(globalThis.Image, {
    onAnimate: () => {
      if (lastDrawState && (!lastDrawState.running || lastDrawState.paused || lastDrawState.gameOver) &&
          (!ctx.canvas || ctx.canvas.isConnected !== false)) draw(lastDrawState);
    },
    // Idle/paused screens have no engine tick to replace the loading fallback.
    onLoad: () => { if (lastDrawState && (!ctx.canvas || ctx.canvas.isConnected !== false)) draw(lastDrawState); },
  });

  // ── Internal helpers ────────────────────────────────────────────────────────

  function clamp(v, mn, mx) { return Math.max(mn, Math.min(mx, v)); }

  function drawHitTint(x, y, w, h, hitFrac) {
    if (hitFrac <= 0) return;
    ctx.save();
    ctx.globalAlpha = Math.min(0.42, hitFrac * 0.42);
    ctx.fillStyle = '#fff';
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  }

  // ── Ship ─────────────────────────────────────────────────────────────────────

  function drawShipPrimitive(x, y, w, h) {
    ctx.fillStyle = '#2ec5ff';
    ctx.beginPath();
    ctx.moveTo(x + w / 2, y);
    ctx.lineTo(x + w,     y + h);
    ctx.lineTo(x,         y + h);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#a8eaff';
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h * 0.55, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f7c948';
    ctx.fillRect(x + w / 2 - 4, y + h - 6, 8, 6);
    ctx.fillStyle = '#1a9acc';
    ctx.fillRect(x,         y + h - 8, 8, 4);
    ctx.fillRect(x + w - 8, y + h - 8, 8, 4);
  }

  function drawShip(player) {
    const { x, y, w, h, shielded } = player;
    const shipImg = getPlayerShipImage();
    if (shipImg) {
      // Asset path: draw sprite at its natural visual dimensions, anchored to
      // the hitbox bottom-centre.  This lets wider artwork (e.g. Bitcoin Cannon)
      // render without distortion while gameplay hitbox stays at w×h.
      const natW = shipImg.naturalWidth;
      const natH = shipImg.naturalHeight;
      // Scale visual height to match the hitbox height; scale width proportionally.
      const scale   = PLAYER_SHIP_VISUAL_H / natH;
      const visualW = natW * scale;
      const visualH = PLAYER_SHIP_VISUAL_H;
      // Anchor: bottom-centre of hitbox; artwork rises above the collision box.
      const drawX = x + w / 2 - visualW / 2;
      const drawY = y + h - visualH;
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(shipImg, drawX, drawY, visualW, visualH);
      ctx.restore();
    } else {
      // Primitive fallback — always safe
      drawShipPrimitive(x, y, w, h);
    }
    if (shielded) {
      ctx.save();
      ctx.strokeStyle = 'rgba(63,185,80,0.7)';
      ctx.lineWidth   = 2;
      ctx.shadowBlur  = 12;
      ctx.shadowColor = '#3fb950';
      ctx.beginPath();
      ctx.arc(x + w / 2, y + h / 2, w * 0.8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.restore();
    }
  }

  // ── Invader type renderers ────────────────────────────────────────────────────

  function drawInvaderBasic(x, y, w, h, hitFrac) {
    ctx.fillStyle = hitFrac > 0 ? '#ffbbee' : '#ff4fd1';
    ctx.fillRect(x + 3, y + 4, w - 6, h - 6);
    ctx.fillStyle = '#090c16';
    ctx.fillRect(x + 8,      y + 8, 5, 5);
    ctx.fillRect(x + w - 13, y + 8, 5, 5);
    ctx.strokeStyle = '#ff4fd1';
    ctx.lineWidth   = 2;
    ctx.beginPath(); ctx.moveTo(x + 5,     y + h - 2); ctx.lineTo(x,     y + h + 4); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + w - 5, y + h - 2); ctx.lineTo(x + w, y + h + 4); ctx.stroke();
  }

  function drawInvaderFast(x, y, w, h, hitFrac) {
    ctx.fillStyle = hitFrac > 0 ? '#ffe0a0' : '#f7c948';
    ctx.beginPath();
    ctx.moveTo(x + w / 2, y + 2);
    ctx.lineTo(x + w - 2, y + h - 2);
    ctx.lineTo(x + 2,     y + h - 2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(x + w / 2 - 5, y + 3, 2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(x + w / 2 + 5, y + 3, 2, 0, Math.PI * 2); ctx.fill();
  }

  function drawInvaderTank(x, y, w, h, hitFrac, hpRatio) {
    ctx.fillStyle = hitFrac > 0 ? '#b0ffb0' : '#3fb950';
    ctx.fillRect(x + 2, y + 3, w - 4, h - 5);
    ctx.fillStyle = '#2a8040';
    ctx.fillRect(x,         y + 6, 5, h - 10);
    ctx.fillRect(x + w - 5, y + 6, 5, h - 10);
    ctx.fillStyle = '#090c16';
    ctx.fillRect(x + 7,      y + 7, 7, 7);
    ctx.fillRect(x + w - 14, y + 7, 7, 7);
    if (hpRatio < 1) {
      ctx.fillStyle = '#222';
      ctx.fillRect(x, y + h + 1, w, 3);
      ctx.fillStyle = hpRatio > 0.5 ? '#3fb950' : '#f7c948';
      ctx.fillRect(x, y + h + 1, w * hpRatio, 3);
    }
  }

  function drawInvaderShooter(x, y, w, h, hitFrac) {
    ctx.fillStyle = hitFrac > 0 ? '#ddc0ff' : '#bc8cff';
    ctx.fillRect(x + 3, y + 3, w - 6, h - 7);
    ctx.fillStyle = '#090c16';
    ctx.fillRect(x + 9,      y + 7, 5, 5);
    ctx.fillRect(x + w - 14, y + 7, 5, 5);
    ctx.fillStyle = '#9060cc';
    ctx.fillRect(x + w / 2 - 2, y + h - 4, 4, 7);
  }

  function drawInvaderShield(x, y, w, h, hitFrac, shieldFrac) {
    ctx.fillStyle = hitFrac > 0 ? '#aaddff' : '#2ec5ff';
    ctx.fillRect(x + 3, y + 4, w - 6, h - 6);
    ctx.fillStyle = '#090c16';
    ctx.fillRect(x + 8,      y + 8, 5, 5);
    ctx.fillRect(x + w - 13, y + 8, 5, 5);
    if (shieldFrac > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(46,197,255,' + (0.35 + shieldFrac * 0.45) + ')';
      ctx.lineWidth   = 2;
      ctx.shadowBlur  = 8;
      ctx.shadowColor = '#2ec5ff';
      const cx = x + w / 2;
      const cy = y + h / 2;
      const r  = w * 0.65;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 - Math.PI / 6;
        if (k === 0) ctx.moveTo(cx + r * Math.cos(a), cy + r * Math.sin(a));
        else         ctx.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a));
      }
      ctx.closePath();
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.restore();
    }
  }

  function drawInvaderBomber(x, y, w, h, hitFrac) {
    ctx.fillStyle = hitFrac > 0 ? '#ffd4a0' : '#ff8c00';
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, w / 2 - 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#cc5500';
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = hitFrac > 0 ? '#fff' : '#ffcc44';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + w / 2, y + 5);
    ctx.lineTo(x + w / 2, y - 2);
    ctx.stroke();
  }

  function drawInvaderHunter(x, y, w, h, hitFrac) {
    ctx.fillStyle = hitFrac > 0 ? '#ffaaaa' : '#cc1111';
    ctx.beginPath();
    ctx.ellipse(x + w / 2, y + h / 2, w / 2 - 2, h / 2 - 2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff0000';
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ff4444';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 4,     y + h - 4);
    ctx.lineTo(x,         y + h + 4);
    ctx.moveTo(x + w - 4, y + h - 4);
    ctx.lineTo(x + w,     y + h + 4);
    ctx.stroke();
  }

  function drawInvaderZigzag(x, y, w, h, hitFrac) {
    ctx.fillStyle = hitFrac > 0 ? '#ffffaa' : '#ffff00';
    ctx.beginPath();
    ctx.moveTo(x + w / 2, y + 2);
    ctx.lineTo(x + w - 2, y + h / 2);
    ctx.lineTo(x + w / 2, y + h - 2);
    ctx.lineTo(x + 2,     y + h / 2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawInvaderSplitter(x, y, w, h, hitFrac, hpRatio) {
    ctx.fillStyle = hitFrac > 0 ? '#aaffff' : '#00cccc';
    ctx.beginPath();
    ctx.arc(x + w / 2 - 6, y + h / 2, w / 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x + w / 2 + 6, y + h / 2, w / 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#006666';
    ctx.fillRect(x + w / 2 - 4, y + h / 2 - 3, 8, 6);
    if (hpRatio < 1) {
      ctx.fillStyle = '#111';
      ctx.fillRect(x, y + h + 1, w, 3);
      ctx.fillStyle = hpRatio > 0.5 ? '#00cccc' : '#f7c948';
      ctx.fillRect(x, y + h + 1, w * hpRatio, 3);
    }
  }

  function drawInvaderHealer(x, y, w, h, hitFrac) {
    ctx.save();
    ctx.fillStyle = hitFrac > 0 ? '#aaffaa' : '#00cc44';
    ctx.shadowBlur  = 8;
    ctx.shadowColor = '#00ff44';
    ctx.fillRect(x + w / 2 - 4, y + 3,     8,     h - 6);
    ctx.fillRect(x + 3,          y + h / 2 - 4, w - 6, 8);
    ctx.shadowBlur = 0;
    ctx.restore();
  }

  function drawInvaderSniper(x, y, w, h, hitFrac) {
    ctx.fillStyle = hitFrac > 0 ? '#ffbbbb' : '#aa0000';
    ctx.fillRect(x + 4, y + 4, w - 8, h - 8);
    // Targeting reticle
    ctx.strokeStyle = hitFrac > 0 ? '#fff' : '#ff4444';
    ctx.lineWidth = 1;
    const cx = x + w / 2;
    const cy = y + h / 2;
    const r  = 7;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - r - 3, cy); ctx.lineTo(cx + r + 3, cy); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx, cy - r - 3); ctx.lineTo(cx, cy + r + 3); ctx.stroke();
  }

  function drawInvaderKamikaze(x, y, w, h, hitFrac) {
    ctx.fillStyle = hitFrac > 0 ? '#ffddb0' : '#ff6600';
    ctx.beginPath();
    ctx.moveTo(x + w / 2, y + h);      // tip pointing down
    ctx.lineTo(x + 2,     y + 2);
    ctx.lineTo(x + w - 2, y + 2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffcc00';
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h * 0.45, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawInvaderCloaked(x, y, w, h, hitFrac, cloakAlpha) {
    const alpha = cloakAlpha !== undefined ? cloakAlpha : 1;
    ctx.save();
    ctx.globalAlpha = alpha * (hitFrac > 0 ? 0.9 : 1);
    ctx.fillStyle = hitFrac > 0 ? '#ddbbff' : '#9933ff';
    ctx.beginPath();
    ctx.moveTo(x + w / 2, y + 2);
    ctx.lineTo(x + w - 2, y + h - 2);
    ctx.lineTo(x + 2,     y + h - 2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#cc00ff';
    ctx.lineWidth   = 1.5;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function drawInvaderGolden(x, y, w, h, hitFrac, elapsed) {
    const t   = elapsed || 0;
    const spins = 5;
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2);
    ctx.rotate(t * 1.2);
    ctx.fillStyle = hitFrac > 0 ? '#ffffaa' : '#f7c948';
    ctx.shadowBlur  = 12;
    ctx.shadowColor = '#f7c948';
    for (let k = 0; k < spins; k++) {
      const a0 = (k / spins) * Math.PI * 2 - Math.PI / 2;
      const a1 = a0 + Math.PI / spins;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a0) * (w / 2 - 3), Math.sin(a0) * (h / 2 - 3));
      ctx.lineTo(Math.cos(a1) * (w / 4),     Math.sin(a1) * (h / 4));
      ctx.closePath();
      ctx.fill();
    }
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(0, 0, 4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function drawInvaderCursed(x, y, w, h, hitFrac) {
    ctx.fillStyle = hitFrac > 0 ? '#ffbbff' : '#cc00cc';
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, w / 2 - 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ff00ff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#ffaaff';
    ctx.font = displayFont(12);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `bold 14px ${FONT_SYMBOL}`;
    ctx.fillText('☠', x + w / 2, y + h / 2);
    ctx.textBaseline = 'alphabetic';
  }

  // Meme Mode keeps the original lightweight procedural renderer, but replaces
  // anonymous alien geometry with recognisable coin-culture silhouettes.  The
  // seed makes a formation varied yet stable from frame to frame.
  const MEME_STYLE = {
    basic:    ['frog', '#55d94b', '#173b1a'], fast:     ['doge', '#f7b955', '#6b3515'],
    tank:     ['ape', '#a97858', '#241a18'], shooter:  ['wojak', '#d9d9d9', '#4a4a55'],
    shield:   ['cat', '#8c5cff', '#21174d'], bomber:   ['poop', '#9b552f', '#3c1d10'],
    hunter:   ['pepe', '#42c957', '#112f17'], zigzag:  ['unicorn', '#f7f7ff', '#6f3cff'],
    splitter: ['twins', '#25d9df', '#083b48'], healer: ['moon', '#ffe66d', '#735800'],
    sniper:   ['skull', '#eeeeee', '#321020'], kamikaze:['rocket', '#ff7043', '#501010'],
    cloaked:  ['ghost', '#bd68ff', '#321055'], golden: ['coin', '#ffd43b', '#6b3d00'],
    cursed:   ['rug', '#ff3bd4', '#4a123e'],
  };

  function memeEye(cx, cy, r, angry, laser) {
    ctx.fillStyle = laser ? '#ff284c' : '#fff';
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = laser ? '#fff' : '#080b12';
    ctx.beginPath(); ctx.arc(cx + (angry ? 1 : 0), cy, Math.max(1.2, r * 0.42), 0, Math.PI * 2); ctx.fill();
    if (laser) {
      ctx.strokeStyle = 'rgba(255,25,70,.55)'; ctx.lineWidth = 1; ctx.shadowBlur = 7; ctx.shadowColor = '#ff1744';
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx, cy + 13); ctx.stroke(); ctx.shadowBlur = 0;
    }
  }

  function drawMemeEnemy(inv, hf, hpRatio, elapsed) {
    const [kind, color, dark] = MEME_STYLE[inv.type] || MEME_STYLE.basic;
    const x = inv.x, y = inv.y, w = inv.w, h = inv.h;
    const cx = x + w / 2, cy = y + h / 2;
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 5 + inv.seed);
    // These are hostile corrupted memes, never friendly emoji faces.
    const angry = true;
    ctx.save();
    if (kind === 'ghost') ctx.globalAlpha = Math.max(.22, inv.cloakAlpha ?? 1);
    ctx.shadowBlur = 5 + pulse * 5; ctx.shadowColor = color;
    ctx.fillStyle = hf > 0 ? '#fff' : color; ctx.strokeStyle = dark; ctx.lineWidth = 2;

    if (kind === 'rocket') {
      ctx.beginPath(); ctx.moveTo(cx, y); ctx.lineTo(x + w - 5, y + h - 6); ctx.lineTo(cx, y + h - 2); ctx.lineTo(x + 5, y + h - 6); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#58e7ff'; ctx.beginPath(); ctx.arc(cx, cy - 3, 4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = pulse > .5 ? '#fff42d' : '#ff3b21'; ctx.fillRect(cx - 4, y + h - 3, 8, 6);
    } else if (kind === 'coin' || kind === 'moon') {
      ctx.beginPath(); ctx.arc(cx, cy, h * .46, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = dark; ctx.font = `bold 16px ${FONT_SYMBOL}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(kind === 'coin' ? '₿' : '☾', cx, cy + 1);
    } else if (kind === 'poop') {
      ctx.beginPath(); ctx.moveTo(x + 4, y + h - 3); ctx.quadraticCurveTo(cx, y - 8, x + w - 4, y + h - 3); ctx.closePath(); ctx.fill(); ctx.stroke();
      memeEye(cx - 6, cy + 2, 3, true, angry); memeEye(cx + 6, cy + 2, 3, true, angry);
    } else {
      // Face base plus type-specific ears/horns/crowns.
      if (kind === 'cat' || kind === 'doge') { ctx.beginPath(); ctx.moveTo(x + 3,y + 8); ctx.lineTo(x + 7,y); ctx.lineTo(x + 13,y + 7); ctx.moveTo(x+w-13,y+7); ctx.lineTo(x+w-7,y); ctx.lineTo(x+w-3,y+8); ctx.fill(); ctx.stroke(); }
      if (kind === 'unicorn') { ctx.fillStyle='#ffd43b'; ctx.beginPath(); ctx.moveTo(cx,y-7); ctx.lineTo(cx+4,y+5); ctx.lineTo(cx-4,y+5); ctx.closePath(); ctx.fill(); }
      ctx.fillStyle = hf > 0 ? '#fff' : color; ctx.beginPath(); ctx.ellipse(cx, cy, w * .43, h * .43, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      if (kind === 'twins') { ctx.strokeStyle='#fff'; ctx.beginPath(); ctx.moveTo(cx,y+3); ctx.lineTo(cx,y+h-3); ctx.stroke(); }
      memeEye(cx - 7, cy - 2, kind === 'frog' || kind === 'pepe' ? 4.5 : 3.4, true, hf > 0 || kind === 'skull');
      memeEye(cx + 7, cy - 2, kind === 'frog' || kind === 'pepe' ? 4.5 : 3.4, true, hf > 0 || kind === 'skull');
      // Thick inward-sloping brows instantly remove the emoji/smiley read.
      ctx.shadowBlur = 0; ctx.strokeStyle = dark; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(cx-13,cy-9); ctx.lineTo(cx-3,cy-5); ctx.moveTo(cx+13,cy-9); ctx.lineTo(cx+3,cy-5); ctx.stroke();
      // Black snarl with bright uneven teeth and corner fangs.
      ctx.fillStyle = dark; ctx.beginPath(); ctx.moveTo(cx-12,cy+5); ctx.quadraticCurveTo(cx,cy-1,cx+12,cy+5); ctx.quadraticCurveTo(cx,cy+15,cx-12,cy+5); ctx.fill();
      ctx.fillStyle = '#fff2cf';
      for (let tooth = -2; tooth <= 2; tooth++) {
        const tx = cx + tooth * 4;
        ctx.beginPath(); ctx.moveTo(tx-2,cy+5); ctx.lineTo(tx+2,cy+5); ctx.lineTo(tx,cy+9+(Math.abs(tooth)%2)); ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = '#ff3158'; ctx.fillRect(cx-5,cy+11,10,2);
      if (kind === 'skull') { ctx.fillStyle=dark; ctx.fillRect(cx-6,cy+8,3,4); ctx.fillRect(cx+3,cy+8,3,4); }
      if (kind === 'rug') { ctx.strokeStyle='#ffe65c'; for(let i=0;i<4;i++){ctx.beginPath();ctx.moveTo(x+5+i*8,y+h-3);ctx.lineTo(x+3+i*8,y+h+4);ctx.stroke();} }
    }
    ctx.restore();
    // The pulsing selection brackets and orbiting coin pixel that used to ring
    // every invader are gone — they boxed each sprite in and read as UI noise
    // across a 40-strong grid. Damage state is the only overlay left.
    if (hpRatio < 1) drawEnemyHealthBar(x, y + h + 2, w, hpRatio);
  }

  function drawFrogEnemy(inv, hf, hpRatio, elapsed) {
    const entry = frogFleet.get(frogIdentity(inv) % FROG_FLEET.length);
    if (!entry || entry.status !== 'ready') {
      drawMemeEnemy(inv, hf, hpRatio, elapsed);
      return;
    }
    const { x, y, w, h } = inv;
    const cx = x + w / 2, cy = y + h / 2;
    const frame = frogFrame(inv, elapsed, spriteMotionPreference?.matches);
    const source = frogSourceRect(entry.spec, frame);
    const scale = Math.min(48 / source[2], Math.max(34, h * 1.42) / source[3]);
    const visualW = source[2] * scale, visualH = source[3] * scale;
    const target = [cx - visualW / 2, cy - visualH / 2, visualW, visualH];
    const damage = 1 - hpRatio;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    if (hf > 0) {
      const squash = 1 + hf * 0.1;
      ctx.translate(cx, cy);
      ctx.scale(squash, 2 - squash);
      ctx.translate(-cx, -cy);
    }
    if (damage > 0.02) ctx.filter = `saturate(${Math.max(0.35, 1 - damage * 0.65)})`;
    ctx.drawImage(entry.image, ...source, ...target);
    // Flash exactly the current cropped frame, never the whole 16-frame sheet.
    if (hf > 0) {
      ctx.globalAlpha *= Math.min(0.85, hf);
      ctx.filter = 'brightness(0) invert(1)';
      ctx.drawImage(entry.image, ...source, ...target);
    }
    ctx.restore();
    if (hpRatio < 1) drawEnemyHealthBar(x, y + h + 3, w, hpRatio);
  }

  /** Flat two-tone damage bar. Chunky enough to read at arcade scale. */
  function drawEnemyHealthBar(x, y, w, hpRatio) {
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(4,8,16,0.9)';
    ctx.fillRect(x, y, w, 3);
    ctx.fillStyle = hpRatio > 0.5 ? '#39ff14' : hpRatio > 0.25 ? '#ffd600' : '#ff2d78';
    ctx.fillRect(x, y, Math.max(0, w * hpRatio), 3);
    ctx.restore();
  }

  function drawInvader(inv, elapsed) {
    const hf      = clamp(inv.hitTimer / 0.12, 0, 1);
    const sf      = inv.maxShieldHp > 0 ? inv.shieldHp / inv.maxShieldHp : 0;
    if (inv.shieldHitTimer > 0) drawWeaponEffect(ctx,5,elapsed,inv.x-6,inv.y-6,inv.w+12,inv.h+12);
    const hpRatio = clamp(inv.hp / inv.maxHp, 0, 1);
    drawFrogEnemy(inv, hf, hpRatio, elapsed || 0);
    drawHitTint(inv.x, inv.y, inv.w, inv.h, hf);
    if (sf > 0 && inv.type !== 'shield') {
      ctx.save();
      ctx.strokeStyle = 'rgba(46,197,255,' + (0.35 + sf * 0.45) + ')';
      ctx.lineWidth   = 2;
      ctx.shadowBlur  = 8;
      ctx.shadowColor = '#2ec5ff';
      ctx.beginPath();
      ctx.arc(inv.x + inv.w / 2, inv.y + inv.h / 2, inv.w * 0.65, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    // Mutation indicator: small coloured ring
    if (inv.mutations && inv.mutations.length > 0) {
      ctx.save();
      ctx.strokeStyle = '#bc8cff';
      ctx.lineWidth   = 1;
      ctx.globalAlpha = 0.7;
      ctx.beginPath();
      ctx.arc(inv.x + inv.w / 2, inv.y + inv.h / 2, inv.w * 0.58, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.restore();
    }
  }

  // ── Boss ──────────────────────────────────────────────────────────────────────

  function drawBossSprite(b, elapsed) {
    const entry = bossSprites.get(b.archetypeId);
    if (!entry || entry.status !== 'ready') return false;
    const frame = bossSpriteFrame(elapsed, spriteMotionPreference?.matches);
    const source = bossSpriteSourceRect(entry.spec, frame);
    // Fit the artwork inside the existing collision body without stretching it.
    const scale = Math.min(b.w / source[2], b.h / source[3]);
    const w = source[2] * scale, h = source[3] * scale;
    const target = [b.x + (b.w - w) / 2, b.y + (b.h - h) / 2, w, h];
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    if (b.flashTimer > 0) ctx.filter = 'brightness(1.35)';
    ctx.drawImage(entry.image, ...source, ...target);
    if (b.hitTimer > 0) {
      ctx.globalAlpha *= 0.8 * clamp(b.hitTimer / 0.12, 0, 1);
      ctx.filter = 'brightness(0) invert(1)';
      ctx.drawImage(entry.image, ...source, ...target);
    }
    ctx.restore();
    return true;
  }

  function drawBoss(b, phase, elapsed) {
    const isShooting = b.flashTimer > 0;
    const isHit      = b.hitTimer > 0;
    const cx         = b.x + b.w / 2;
    const cut        = 10;

    // Determine colour from archetype if available, else fall back to phase colours
    const archetype   = b.archetypeId
      ? BOSS_ARCHETYPE_DEFS.find(a => a.id === b.archetypeId)
      : null;
    const phaseColors = BOSS_PHASE_COLORS;
    const baseColor   = archetype ? archetype.color : phaseColors[(phase || 1) - 1];
    const bodyColor   = isHit ? '#ffd3d3' : isShooting ? '#ff2f2f' : baseColor;

    // Preserve the existing procedural boss if its sheet is unavailable.
    if (!drawBossSprite(b, elapsed)) {
      ctx.save();
      ctx.shadowBlur  = phase === 3 ? 28 : 18;
      ctx.shadowColor = baseColor;
      ctx.fillStyle   = bodyColor;

      // theWall: heavier rectangular shape
      if (b.archetypeId === 'theWall') {
        ctx.beginPath();
        ctx.rect(b.x, b.y, b.w, b.h);
        ctx.fill();
        ctx.fillStyle = isHit ? '#ffd3d3' : '#555';
        ctx.fillRect(b.x + 6, b.y + 6, b.w - 12, b.h - 12);
      } else if (b.archetypeId === 'theGlitchCore') {
        // Glitch: jittery polygon
        ctx.beginPath();
        const jitter = () => (Math.random() - 0.5) * 6;
        ctx.moveTo(cx + jitter(),         b.y + jitter());
        ctx.lineTo(b.x + b.w + jitter(),  b.y + b.h / 2 + jitter());
        ctx.lineTo(cx + jitter(),         b.y + b.h + jitter());
        ctx.lineTo(b.x + jitter(),        b.y + b.h / 2 + jitter());
        ctx.closePath();
        ctx.fill();
      } else {
        // Default hexagonal body
        ctx.beginPath();
        ctx.moveTo(cx - b.w / 2 + cut, b.y);
        ctx.lineTo(cx + b.w / 2 - cut, b.y);
        ctx.lineTo(cx + b.w / 2,       b.y + cut);
        ctx.lineTo(cx + b.w / 2,       b.y + b.h - cut);
        ctx.lineTo(cx + b.w / 2 - cut, b.y + b.h);
        ctx.lineTo(cx - b.w / 2 + cut, b.y + b.h);
        ctx.lineTo(cx - b.w / 2,       b.y + b.h - cut);
        ctx.lineTo(cx - b.w / 2,       b.y + cut);
        ctx.closePath();
        ctx.fill();
      }
      ctx.shadowBlur = 0;

      // Eyes
      ctx.fillStyle  = '#fff';
      ctx.beginPath(); ctx.arc(cx - 16, b.y + 14, 7, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(cx + 16, b.y + 14, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle  = archetype ? archetype.color : '#ff0000';
      ctx.beginPath(); ctx.arc(cx - 16, b.y + 14, 3.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(cx + 16, b.y + 14, 3.5, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      drawHitTint(b.x, b.y, b.w, b.h, isHit ? 1 : 0);
      if (isShooting) {
        ctx.save();
        ctx.globalAlpha = 0.25;
        ctx.fillStyle = '#ff2f2f';
        ctx.fillRect(b.x, b.y - 3, b.w, b.h + 6);
        ctx.restore();
      }
    }

    // HP bar
    ctx.fillStyle   = '#333';
    ctx.fillRect(b.x, b.y - 10, b.w, 6);
    ctx.fillStyle   = archetype ? archetype.color : '#f7c948';
    ctx.fillRect(b.x, b.y - 10, b.w * clamp(b.hpDisplay / b.maxHp, 0, 1), 6);
    ctx.strokeStyle = '#555';
    ctx.lineWidth   = 1;
    ctx.strokeRect(b.x, b.y - 10, b.w, 6);

    // Label (archetype or generic)
    const bossLabel  = archetype ? archetype.label : ('BOSS ' + (phase === 3 ? '⚡' : ''));
    const phaseText  = archetype
      ? (phase === 3 ? archetype.phase3Text : phase === 2 ? archetype.phase2Text : null)
      : ['P1', 'P2', '⚡P3'][(phase || 1) - 1];
    const labelColor = archetype ? archetype.color : phaseColors[(phase || 1) - 1];
    ctx.fillStyle   = labelColor;
    ctx.font        = monoFont(9, 'bold');
    ctx.textAlign   = 'center';
    ctx.fillText(bossLabel, b.x + b.w / 2, b.y - 14);
    if (phaseText) {
      ctx.fillStyle = phaseColors[(phase || 1) - 1];
      ctx.font      = monoFont(8, 'bold');
      ctx.fillText(phaseText, b.x + b.w / 2, b.y - 23);
    }
  }

  // ── Background ────────────────────────────────────────────────────────────────

  function drawBackground(elapsed, wave, stars) {
    const glow = 8 + Math.sin(elapsed * 0.8) * 3;
    const bg   = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#090c16');
    bg.addColorStop(1, '#060912');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    for (const s of stars) {
      const alpha = 0.2 + s.z * 0.6;
      const r     = 0.8 + s.z * 1.4;
      ctx.fillStyle = 'rgba(90,170,255,' + alpha + ')';
      ctx.fillRect(s.x, s.y, r, r);
    }
    ctx.strokeStyle = 'rgba(63,185,80,0.06)';
    ctx.lineWidth   = 1;
    const yOffset = (elapsed * 18) % 40;
    for (let x = 0; x < W; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x + Math.sin((elapsed + x) * 0.01) * 2, 0);
      ctx.lineTo(x + Math.sin((elapsed + x) * 0.01) * 2, H);
      ctx.stroke();
    }
    for (let y = -40; y < H + 40; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y + yOffset);
      ctx.lineTo(W, y + yOffset);
      ctx.stroke();
    }
    ctx.shadowBlur  = glow;
    ctx.shadowColor = 'rgba(63,185,80,0.2)';
    ctx.strokeStyle = 'rgba(63,185,80,0.25)';
    ctx.lineWidth   = 2;
    ctx.beginPath();
    ctx.moveTo(0, H - 30);
    ctx.lineTo(W, H - 30);
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  // ── Bunkers ───────────────────────────────────────────────────────────────────

  function drawBunkers(bunkers) {
    for (const bunker of bunkers) {
      if (!bunker || bunker.length === 0) continue;

      const state = getBunkerVisualState(bunker);
      const remainingHp = bunker.reduce((sum, blk) => sum + Math.max(0, Number(blk.hp) || 0), 0);
      const maxHp = Math.max(0, Number(state && state.maxHp) || 0);
      if (remainingHp <= 0 || maxHp <= 0) continue;

      const damageRatio = clamp(1 - remainingHp / maxHp, 0, 1);
      const stage = clamp(Math.floor(damageRatio * BTC_BUNKER_ASSETS.length) + 1, 1, BTC_BUNKER_ASSETS.length);
      const image = getBtcBunkerImage(stage);
      if (!image) continue;

      const oldW = Math.max(BUNKER_BLOCK_W, state.maxX - state.minX);
      const oldH = Math.max(BUNKER_BLOCK_H, state.maxY - state.minY);
      const sourceRatio = image.naturalWidth > 0 && image.naturalHeight > 0
        ? image.naturalWidth / image.naturalHeight
        : BTC_BUNKER_FALLBACK_RATIO;
      const targetH = Math.max(oldH + 18, Math.min(72, oldW * 0.72));
      const targetW = Math.min(oldW + 48, targetH * sourceRatio);
      const cx = state.minX + oldW / 2;
      const bottom = state.maxY + 10;

      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(image, cx - targetW / 2, bottom - targetH, targetW, targetH);
      ctx.restore();
    }
  }

  // ── Effects ───────────────────────────────────────────────────────────────────

  function drawEffects(particles, scoreTexts, hitFlashes) {
    for (const f of hitFlashes) {
      const a = f.life / f.maxLife;
      if (drawWeaponEffect(ctx,4,Math.min(5,Math.floor((1-a)*6))/8,f.x-f.r,f.y-f.r,f.r*2,f.r*2)) continue;
      ctx.fillStyle = 'rgba(255,255,255,' + (a * 0.35) + ')';
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r * (1 + (1 - a) * 0.8), 0, Math.PI * 2);
      ctx.fill();
    }
    for (const p of particles) {
      const a = clamp(p.life / p.maxLife, 0, 1);
      ctx.fillStyle   = p.color;
      ctx.globalAlpha = a;
      ctx.fillRect(p.x, p.y, p.size, p.size);
      ctx.globalAlpha = 1;
    }
    ctx.font      = displayFont(16);
    ctx.textAlign = 'center';
    for (const s of scoreTexts) {
      const a = clamp(s.life / s.maxLife, 0, 1);
      ctx.globalAlpha = a;
      ctx.fillStyle   = s.color;
      const boxWidth = Math.min(W-16, Math.max(68,ctx.measureText(s.text).width+24));
      popupUI.message(ctx,'score',s.text,{x:clamp(s.x,boxWidth/2+4,W-boxWidth/2-4),
        y:clamp(s.y-14,0,H-40),maxWidth:boxWidth,width:boxWidth,size:10,scale:0.06,color:s.color});
      ctx.globalAlpha = 1;
    }
  }

  // ── Powerup items ──────────────────────────────────────────────────────────────

  function drawPowerupItems(powerupItems, elapsed) {
    const sprite = powerupItems.length ? bonusSprites.get() : null;
    for (const p of powerupItems) {
      const source = bonusSourceRect(p.type,elapsed,spriteMotionPreference?.matches);
      if (sprite?.status === 'ready' && source) {
        ctx.save(); ctx.shadowBlur=0; ctx.imageSmoothingEnabled=false;
        // 24px artwork around the unchanged 20px-diameter pickup hitbox.
        ctx.drawImage(sprite.image,...source,p.x-12,p.y-12,24,24);
        ctx.restore();
        continue;
      }
      const col = POWERUP_COLORS[p.type] || '#fff';
      ctx.save();
      ctx.fillStyle    = col;
      ctx.strokeStyle  = '#fff';
      ctx.lineWidth    = 1.5;
      ctx.shadowBlur   = 8;
      ctx.shadowColor  = col;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.shadowBlur   = 0;
      ctx.fillStyle    = '#111';
      ctx.font         = monoFont(8, 'bold');
      ctx.textAlign    = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(POWERUP_ICONS[p.type] || '?', p.x, p.y);
      ctx.textBaseline = 'alphabetic';
      ctx.restore();
    }
  }

  // ── Active powerup pills ──────────────────────────────────────────────────────

  function drawActivePowerupOverlay(activePowerups) {
    if (activePowerups.size === 0) return;
    let px     = 12;
    const py   = H - 60;
    const sprite = bonusSprites.get();
    for (const [type, data] of activePowerups) {
      const col = POWERUP_COLORS[type] || '#fff';
      const source = bonusSourceRect(type, 0, true);
      if (sprite.status === 'ready' && source) {
        ctx.save();ctx.imageSmoothingEnabled=false;
        ctx.drawImage(sprite.image,...source,px+3,py,24,24);ctx.restore();
      } else {
        ctx.fillStyle=col;ctx.font=monoFont(8,'bold');ctx.textAlign='left';
        ctx.fillText(POWERUP_ICONS[type] || type,px+3,py+16);
      }
      if (data.timer !== Infinity) {
        const ratio = clamp(data.timer / POWERUP_DURATION, 0, 1);
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        ctx.fillRect(px, py + 26, 30, 3);
        ctx.fillStyle = col;
        ctx.fillRect(px, py + 26, 30 * ratio, 3);
      }
      px += 34;
    }
  }

  // ── Combo overlay ─────────────────────────────────────────────────────────────

  function drawComboOverlay(streak, streakTimer) {
    if (streak < 3) return;
    ctx.save(); ctx.globalAlpha = Math.min(1, streakTimer / 1.8);
    popupUI.message(ctx, 'combo', 'COMBO x' + streak, {
      x: W * 0.82, y: 2, maxWidth: W * 0.34, size: 10, scale: 0.12, color: '#ffe17c',
    });
    ctx.restore();
  }

  // ── Wave intro ────────────────────────────────────────────────────────────────

  function drawWaveIntro(waveIntroTimer, wave, waveDuration) {
    if (waveIntroTimer <= 0) return;
    const fade = Math.min(1, waveIntroTimer / 0.4, (waveDuration-waveIntroTimer)/0.4+0.1);
    const isBoss = wave % WAVE_BOSS === 0;
    ctx.save(); ctx.globalAlpha = clamp(fade,0,1);
    popupUI.message(ctx, isBoss ? 'boss' : 'wave',
      (isBoss ? 'BOSS WAVE ' : 'WAVE ') + wave + (isBoss ? '\nIncoming threat!' : ''),
      { x: W/2, y: H*0.34, maxWidth: W-24, width: W*0.86, size: 20,
        color: isBoss ? '#ffb4b4' : '#a6ffad' });
    ctx.restore();
  }

  // ── Drone companion ───────────────────────────────────────────────────────────

  function drawDrone(player, droneAngle) {
    const cx = player.x + player.w / 2 + Math.cos(droneAngle) * 44;
    const cy = player.y + player.h / 2 + Math.sin(droneAngle) * 28;
    if (drawWeaponEffect(ctx,1,droneAngle,cx-12,cy-12,24,24)) return;
    ctx.save();
    ctx.shadowBlur  = 10;
    ctx.shadowColor = '#f7c948';
    ctx.fillStyle   = '#f7c948';
    ctx.beginPath();
    ctx.arc(cx, cy, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#090c16';
    ctx.beginPath();
    ctx.arc(cx, cy, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.restore();
  }

  // ── Upgrade screen ────────────────────────────────────────────────────────────

  function noteUpgradeScreenOpen() {
    if (upgradeScreenEventOpen) return;
    upgradeScreenEventOpen = true;
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent('invaders-upgrade-screen', {
        detail: { visibleUntil: performance.now() + 8000 },
      }));
    }
  }

  function drawUpgradeScreen(choices, upgrades, selectedChoice = 0) {
    ctx.save(); ctx.fillStyle = 'rgba(3,5,15,0.97)'; ctx.fillRect(0,0,W,H);
    const header = popupUI.panel(ctx,'upgrade',{x:12,y:12,w:W-24,h:118});
    popupUI.text(ctx,'PERK DROP UNLOCKED\nWAVE COMPLETE\nMOVE TO CHOOSE - FIRE OR 1 / 2 / 3',header,{size:14});
    const gap = 10, count = Math.max(1,choices.length);
    const cardW = (W-32-gap*(count-1))/count;
    const cardH = Math.min(330,H-202), cardY = 146;
    choices.forEach((def,i) => {
      const x = 16+i*(cardW+gap), top = cardY-(i===selectedChoice?3:0);
      const level = upgrades[def.id] || 0, atMax = level >= def.maxLevel;
      const accent = RARITY_COLORS[def.rarity || 'common'] || '#fff';
      const box = {x,y:top,w:cardW,h:cardH};
      const area = popupUI.panel(ctx,'upgradeCard',box,0.20);
      // Selection and rarity stay explicit, independent of decorative artwork.
      ctx.strokeStyle = i===selectedChoice ? '#ffffff' : accent;
      ctx.lineWidth = i===selectedChoice ? 3 : 1;
      ctx.strokeRect(x+2,top+2,cardW-4,cardH-4);
      let y = area.y;
      popupUI.text(ctx,(i+1)+' / '+(atMax?'MAXED':def.rarity.toUpperCase()),
        {x:area.x,y,w:area.w,h:32},{size:10,color:accent}); y+=34;
      ctx.font = `26px ${FONT_EMOJI}`; ctx.textAlign='center'; ctx.textBaseline='middle';
      ctx.fillStyle='#fff'; ctx.fillText(def.icon,area.x+area.w/2,y+18); y+=42;
      popupUI.text(ctx,def.label,{x:area.x,y,w:area.w,h:48},{size:14,minSize:11}); y+=50;
      popupUI.text(ctx,atMax?'MAXED OUT':def.desc,{x:area.x,y,w:area.w,h:76},{size:12,minSize:10,color:'#cbd4e4'});
      const pipY = area.y+area.h-38, pipStep=area.w/def.maxLevel;
      for(let lv=0;lv<def.maxLevel;lv++) {
        ctx.fillStyle=lv<level?accent:'#293449';
        ctx.fillRect(area.x+lv*pipStep,pipY,Math.max(2,pipStep-3),6);
      }
      popupUI.text(ctx,atMax?'MAX':'LV '+level+' > '+(level+1),
        {x:area.x,y:area.y+area.h-24,w:area.w,h:22},{size:11,color:'#ffe17c'});
    });
    popupUI.text(ctx,'MOVE TO CHOOSE - FIRE CONFIRMS\nNEXT WAVE STARTS AT ONCE',
      {x:16,y:H-48,w:W-32,h:38},{size:11,color:'#cbd4e4'});
    ctx.restore();
  }

  // ── Warning / event banners ────────────────────────────────────────────────────

  function drawWarningBanner(banner) {
    if (!banner || banner.timer <= 0) return;
    ctx.save(); ctx.globalAlpha = clamp(Math.min(1,banner.timer/0.5,banner.timer),0,1);
    const isBoss = Object.values(BOSS_ARCHETYPE_DEFS).some(b => b.warningText === banner.text);
    popupUI.message(ctx, isBoss ? 'boss' : 'warning', banner.text, {
      x: W/2, y: 64, maxWidth: W-24, size: 12, color: '#ffffff',
      icon: banner.factionIcon || null,
    });
    ctx.restore();
  }

  function drawEventBanner(banner) {
    if (!banner || banner.timer <= 0) return;
    ctx.save(); ctx.globalAlpha = clamp(Math.min(1,banner.timer/0.3,banner.timer),0,1);
    popupUI.message(ctx, 'event', banner.text, {
      x: W/2, y: H*0.55, maxWidth: W-24, size: 14, color: '#ffe4ff',
    });
    ctx.restore();
  }

  function drawMutationFlash(intensity) {
    if (!intensity || intensity <= 0) return;
    ctx.save();
    ctx.globalAlpha = clamp(intensity * 0.4, 0, 0.4);
    ctx.fillStyle   = '#bc8cff';
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  // ── Asteroids ──────────────────────────────────────────────────────────────────

  function drawAsteroids(asteroids, elapsed) {
    if (!asteroids || !asteroids.length) return;
    for (const [index,a] of asteroids.entries()) {
      if (drawHazard(ctx,2+index%2,elapsed,a.x-a.r,a.y-a.r,a.r*2,a.r*2)) continue;
      ctx.save();
      ctx.fillStyle   = '#555566';
      ctx.shadowBlur  = 4;
      ctx.shadowColor = '#888';
      ctx.beginPath();
      ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      // Crack lines
      ctx.strokeStyle = '#333';
      ctx.lineWidth   = 1;
      ctx.beginPath();
      ctx.moveTo(a.x - a.r * 0.3, a.y - a.r * 0.2);
      ctx.lineTo(a.x + a.r * 0.2, a.y + a.r * 0.4);
      ctx.moveTo(a.x + a.r * 0.1, a.y - a.r * 0.5);
      ctx.lineTo(a.x - a.r * 0.3, a.y + a.r * 0.1);
      ctx.stroke();
      ctx.restore();
    }
  }

  // ── Laser warning ──────────────────────────────────────────────────────────────

  function drawLaserWarning(laserWarning) {
    if (!laserWarning) return;
    if (!laserWarning.fired) {
      drawWeaponEffect(ctx,2,laserWarning.chargeTimer,laserWarning.x-18,H-62,36,36);
      for (let y=0;y<H;y+=80) drawWeaponEffect(ctx,3,laserWarning.chargeTimer,laserWarning.x-3,y,6,Math.min(80,H-y));
    }
    const alpha = laserWarning.fired ? 0 : Math.min(1, laserWarning.chargeTimer * 0.8);
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.strokeStyle = laserWarning.fired ? '#ff0000' : '#ff8800';
    ctx.lineWidth   = laserWarning.fired ? 6 : 2;
    ctx.shadowBlur  = laserWarning.fired ? 20 : 8;
    ctx.shadowColor = '#ff4400';
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(laserWarning.x, 0);
    ctx.lineTo(laserWarning.x, H);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.shadowBlur  = 0;
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  // ── Mini enemies ───────────────────────────────────────────────────────────────

  function drawMiniEnemies(miniEnemies, elapsed) {
    if (!miniEnemies || !miniEnemies.length) return;
    for (const [index,m] of miniEnemies.entries()) {
      if (drawHazard(ctx,4+index%2,elapsed,m.x,m.y,m.w,m.h)) continue;
      ctx.save();
      ctx.fillStyle   = m.hitTimer > 0 ? '#ffd0a0' : '#ff8c00';
      ctx.shadowBlur  = 10;
      ctx.shadowColor = '#ff8c00';
      ctx.beginPath();
      const cx = m.x + m.w / 2;
      ctx.moveTo(cx,         m.y);
      ctx.lineTo(m.x + m.w, m.y + m.h / 2);
      ctx.lineTo(cx,         m.y + m.h);
      ctx.lineTo(m.x,        m.y + m.h / 2);
      ctx.closePath();
      ctx.fill();
      ctx.shadowBlur  = 0;
      // HP bar
      ctx.fillStyle = '#333';
      ctx.fillRect(m.x, m.y - 8, m.w, 4);
      ctx.fillStyle = '#ff8c00';
      ctx.fillRect(m.x, m.y - 8, m.w * clamp(m.hp / m.maxHp, 0, 1), 4);
      ctx.restore();
    }
  }

  // ── EMP overlay ────────────────────────────────────────────────────────────────

  function drawEmpOverlay(empActive, empTimer) {
    if (!empActive) return;
    popupUI.message(ctx, 'emp', 'EMP ACTIVE ' + (empTimer || 0).toFixed(1) + 's',
      {x: W/2, y: H-166, maxWidth: W-24, size: 11, scale: 0.16, color: '#b5f7ff'});
  }

  // ── Panic mode indicator ──────────────────────────────────────────────────────

  function drawPanicMode(panicMode, panicTimer, elapsed) {
    if (!panicMode) return;
    popupUI.message(ctx, 'panic', 'PANIC MODE ' + (panicTimer || 0).toFixed(1) + 's',
      {x: W/2, y: H-110, maxWidth: W-24, size: 11, scale: 0.16, color: '#ffffff'});
  }

  // ── Active modifier pill ──────────────────────────────────────────────────────

  function drawActiveModifier(activeModifier) {
    if (!activeModifier) return;
    popupUI.message(ctx, 'modifier', activeModifier.label,
      {x: W*0.30, y: 2, maxWidth: W*0.56, size: 10, scale: 0.12, color: '#f4dbff'});
  }

  // ── Risk/reward screen ────────────────────────────────────────────────────────

  function drawRiskRewardScreen(choices, selectedChoice = 0) {
    ctx.save(); ctx.fillStyle='rgba(20,4,12,0.97)'; ctx.fillRect(0,0,W,H);
    const header=popupUI.panel(ctx,'risk',{x:12,y:12,w:W-24,h:122});
    popupUI.text(ctx,'CHOOSE YOUR FATE\nMOVE TO CHOOSE - FIRE OR 1 / 2',header,{size:15});
    const gap=14, count=Math.max(1,choices.length), cardW=(W-40-gap*(count-1))/count;
    choices.forEach((def,i)=>{
      const x=20+i*(cardW+gap), top=153-(i===selectedChoice?3:0);
      const box={x,y:top,w:cardW,h:Math.min(280,H-210)};
      const area=popupUI.panel(ctx,'riskCard',box,0.24);
      const col={high:'#ff849e',medium:'#ffd173',none:'#a1ffb6'}[def.risk] || '#fff';
      ctx.strokeStyle=i===selectedChoice?'#ffffff':col; ctx.lineWidth=i===selectedChoice?3:1;
      ctx.strokeRect(x+2,top+2,cardW-4,box.h-4);
      popupUI.text(ctx,String(i+1),{x:area.x,y:area.y,w:area.w,h:20},{size:12});
      popupUI.text(ctx,def.label,{x:area.x,y:area.y+24,w:area.w,h:48},{size:16,minSize:12});
      popupUI.text(ctx,def.desc,{x:area.x,y:area.y+76,w:area.w,h:90},{size:13,minSize:11,color:'#d2dbe9'});
      popupUI.text(ctx,'RISK: '+(def.risk || '?').toUpperCase(),
        {x:area.x,y:area.y+area.h-24,w:area.w,h:24},{size:12,color:col});
    });
    ctx.restore();
  }

  // ── Screen flash ──────────────────────────────────────────────────────────────

  function drawScreenFlash(flashTimer) {
    if (flashTimer <= 0) return;
    const MAX_FLASH = 0.35;
    ctx.fillStyle   = 'rgba(255, 255, 255, ' + Math.min(0.55, (flashTimer / MAX_FLASH) * 0.55) + ')';
    ctx.fillRect(0, 0, W, H);
  }

  // ── Intensity feedback ────────────────────────────────────────────────────────

  /** Red vignette overlay that grows with intensity above 30. */
  function drawIntensityFeedback(intensity, elapsed) {
    if (intensity < 30) return;
    const t     = (intensity - 30) / 70;            // 0 at intensity 30, 1 at 100
    const pulse = 0.7 + 0.3 * Math.sin(elapsed * (2 + t * 8)); // faster at high intensity
    const alpha = t * 0.32 * pulse;
    const grad  = ctx.createRadialGradient(W / 2, H / 2, H * 0.15, W / 2, H / 2, H * 0.85);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(180,20,20,${alpha.toFixed(3)})`);
    ctx.save();
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  /** Brief full-screen flash when intensity crosses a threshold (30 / 60 / 80). */
  function drawIntensityPulse(pulseTimer, pulseColor) {
    if (pulseTimer <= 0) return;
    ctx.save();
    ctx.globalAlpha = clamp(pulseTimer * 0.55, 0, 0.55);
    ctx.fillStyle   = pulseColor || '#ff4444';
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  /** Cool blue tint during the post-chaos recovery moment. */
  function drawRecoveryOverlay(recoveryTimer) {
    if (recoveryTimer <= 0) return;
    ctx.save();
    ctx.globalAlpha = clamp(recoveryTimer * 0.28, 0, 0.28);
    ctx.fillStyle   = '#2ec5ff';
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  /** Stack of brief milestone unlock toasts in the top-centre area. */
  function drawMilestoneToasts(toasts, summaryScreen = false) {
    if (!toasts || !toasts.length) return;
    ctx.save();
    let y = summaryScreen ? Math.max(418,H-250) : 145;
    for (const t of toasts) {
      ctx.globalAlpha=clamp(t.timer/0.6,0,1);
      const box=popupUI.message(ctx,'milestone',t.text,
        {x:W/2,y,maxWidth:W-32,size:11,scale:0.04,padding:8,color:'#ffe17c'});
      y+=box.h+3;
    }
    ctx.restore();
  }

  /** Full run-summary screen drawn over the game-over state. */
  function drawRunSummary(summary) {
    ctx.save(); ctx.fillStyle='rgba(5,8,20,0.97)'; ctx.fillRect(0,0,W,H);
    const header=popupUI.message(ctx,'gameOver','GAME OVER',
      {x:W/2,y:4,maxWidth:W-24,width:W*0.8,size:22,scale:0.22});
    const summaryY=header.y+header.h+8;
    const area=popupUI.panel(ctx,'summary',{x:18,y:summaryY,w:W-36,h:408-summaryY},0.24);
    popupUI.text(ctx,summary.rating,{x:area.x,y:area.y,w:area.w,h:32},
      {size:26,color:summary.ratingColor});
    const stats=[['SCORE',summary.score.toLocaleString()],['WAVE',String(summary.wave)],
      ['BOSSES',String(summary.bossesDefeated)],['UPGRADES',String(summary.upgradeCount)],
      ['MAX CHAOS',summary.highestIntensity+'%'],['SURVIVED',summary.survival+'s']];
    const colW=(area.w-12)/2;
    stats.forEach(([label,value],i)=> {
      popupUI.text(ctx,label+'\n'+value,
        {x:area.x+(i%2)*(colW+12),y:area.y+36+Math.floor(i/2)*42,w:colW,h:40},
        {size:12,minSize:10,color:'#ffe6a3'});
    });
    popupUI.text(ctx,'PERSONAL BESTS\nScore '+summary.bestScore.toLocaleString()+' / Wave '+summary.bestWave+
      ' / '+summary.bestSurvival+'s\nRun #'+summary.totalRuns,
      {x:area.x,y:area.y+166,w:area.w,h:area.h-166},{size:11,minSize:10,color:'#cbd4e4'});
    popupUI.text(ctx,'Press Start to play again',{x:12,y:H-28,w:W-24,h:24},{size:12});
    ctx.restore();
  }

  function drawBitcoinProjectile(b, elapsed) {
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    const pulse = 1 + Math.sin((elapsed || 0) * 18 + b.y * 0.08) * 0.12;
    const size = 15 * pulse;

    ctx.save();
    // WTF energy trail: stacked gold plasma fading behind the rising projectile.
    for (let i = 1; i <= 5; i++) {
      const alpha = (6 - i) * 0.055;
      const radius = Math.max(1, 4.5 - i * 0.55);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = i % 2 ? '#ff9d00' : '#fff06a';
      ctx.shadowBlur = 12;
      ctx.shadowColor = '#ffb000';
      ctx.beginPath();
      ctx.arc(cx + Math.sin((elapsed || 0) * 22 + i) * 1.8, cy + i * 5, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalAlpha = 0.32;
    ctx.strokeStyle = '#ffd43b';
    ctx.lineWidth = 2.5;
    ctx.shadowBlur = 18;
    ctx.shadowColor = '#ffb000';
    ctx.beginPath();
    ctx.moveTo(cx, cy + 4);
    ctx.lineTo(cx, cy + 27);
    ctx.stroke();

    ctx.globalAlpha = 1;
    ctx.translate(cx, cy);
    ctx.rotate(Math.sin((elapsed || 0) * 10 + b.y * 0.03) * 0.08);
    ctx.shadowBlur = 24;
    ctx.shadowColor = '#ffd43b';
    if (_bitcoinProjectile.status === 'ready') {
      ctx.drawImage(_bitcoinProjectile.image, -size / 2, -size / 2, size, size);
    } else {
      // Gold fallback remains unmistakably Bitcoin if the PNG is unavailable.
      ctx.fillStyle = '#ffd43b';
      ctx.strokeStyle = '#6b3500';
      ctx.lineWidth = 1.5;
      ctx.font = `bold 15px ${FONT_SYMBOL}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeText('₿', 0, 0);
      ctx.fillText('₿', 0, 0);
    }
    ctx.restore();
  }

  // ── Main draw ─────────────────────────────────────────────────────────────────

  /**
   * Render a full frame.
   * @param {object} s  full game snapshot (read-only from renderer's perspective)
   */
  function draw(s) {
    lastDrawState = s;
    // Optional page-level visual/audio layer hook (see meme-visual-hotfix.js).
    // Read-only: it inspects the frame state, never mutates gameplay.
    const frameHook = typeof window !== 'undefined' ? window.__INVADERS_FRAME_HOOK__ : null;
    if (typeof frameHook === 'function') {
      try { frameHook(s); } catch (_) {}
    }
    ctx.save();
    if (s.shakeTime > 0 && s.shakeIntensity > 0) {
      ctx.translate(
        (Math.random() * 2 - 1) * s.shakeIntensity,
        (Math.random() * 2 - 1) * s.shakeIntensity,
      );
    }

    drawBackground(s.elapsed, s.wave, s.stars);

    if (!s.running && !s.gameOver) {
      drawEffects(s.particles, s.scoreTexts, s.hitFlashes);
      ctx.fillStyle = '#3fb950';
      ctx.font      = displayFont(28);
      ctx.textAlign = 'center';
      popupUI.message(ctx,'start','Press Start',{x:W/2,y:H/2-60,maxWidth:W-24,width:W*0.8,size:24});
      ctx.restore();
      return;
    }
    if (s.paused) {
      ctx.fillStyle = '#f7c948';
      ctx.font      = displayFont(32);
      ctx.textAlign = 'center';
      popupUI.message(ctx,'pause','PAUSED',{x:W/2,y:H/2-60,maxWidth:W-24,width:W*0.8,size:24});
      ctx.restore();
      return;
    }
    if (s.gameOver) {
      drawEffects(s.particles, s.scoreTexts, s.hitFlashes);
      if (s.runSummary) {
        drawRunSummary(s.runSummary);
        drawMilestoneToasts(s.milestoneToasts || [], true);
      } else {
        popupUI.message(ctx,'gameOver','GAME OVER\nScore: '+s.score+'\nPress Start to play again',
          {x:W/2,y:H/2-90,maxWidth:W-24,width:W*0.86,size:18});
      }
      ctx.restore();
      return;
    }

    drawBunkers(s.bunkers);
    drawShip(s.player);
    if (s.upgrades && s.upgrades.drone > 0) drawDrone(s.player, s.droneAngle);
    for (const inv of s.invaders) { if (inv.alive) drawInvader(inv, s.elapsed); }
    if (s.boss) drawBoss(s.boss, s.bossPhase, s.elapsed);
    drawMiniEnemies(s.miniEnemies, s.elapsed);
    drawAsteroids(s.asteroids, s.elapsed);

    // Player bullets — Bitcoin ₿ projectiles with WTF gold plasma effects.
    for (const b of s.bullets) {
      if (b.isBomb) continue;
      drawBitcoinProjectile(b, s.elapsed);
    }
    for (const b of s.bullets) {
      if (!b.isBomb) continue;
      if (drawWeaponEffect(ctx,0,s.elapsed,b.x-3,b.y-3,b.w+6,b.h+6)) continue;
      ctx.save();
      ctx.fillStyle   = '#ff6b2b';
      ctx.shadowBlur  = 22;
      ctx.shadowColor = '#ff6b2b';
      ctx.beginPath();
      ctx.arc(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.restore();
    }

    // Enemy ammunition: toxic animated poop drops. Collision geometry is
    // unchanged; only the visual identity is gloriously less dignified.
    for (const b of s.invBullets) {
      if (drawHazard(ctx,s.boss ? 1 : 0,s.elapsed,b.x+b.w/2-8,b.y+b.h/2-8,16,16)) continue;
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      ctx.save(); ctx.translate(cx,cy); ctx.rotate(Math.sin(s.elapsed*9+b.y*.04)*.16);
      ctx.shadowBlur=10; ctx.shadowColor='#80ff35'; ctx.fillStyle='#8a4b27'; ctx.strokeStyle='#32170c'; ctx.lineWidth=1;
      ctx.beginPath(); ctx.moveTo(-5,5); ctx.quadraticCurveTo(0,-8,5,5); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle='#fff'; ctx.fillRect(-3,-1,2,2); ctx.fillRect(2,-1,2,2); ctx.restore();
    }

    drawPowerupItems(s.powerupItems, s.elapsed);
    drawEffects(s.particles, s.scoreTexts, s.hitFlashes);
    drawWaveIntro(s.waveIntroTimer, s.wave, s.WAVE_INTRO_DURATION);
    drawComboOverlay(s.streak, s.streakTimer);
    drawActivePowerupOverlay(s.activePowerups);
    drawLaserWarning(s.laserWarning);
    drawActiveModifier(s.activeModifier);
    drawWarningBanner(s.warningBanner);
    drawEventBanner(s.eventBanner);
    drawMutationFlash(s.mutationFlash);
    drawEmpOverlay(s.empActive, s.empTimer);
    drawPanicMode(s.panicMode, s.panicTimer, s.elapsed);

    // Intensity feedback layer (drawn above gameplay, below HUD)
    drawIntensityFeedback(s.intensity || 0, s.elapsed);
    drawIntensityPulse(s.intensityPulseTimer || 0, s.intensityPulseColor);
    drawRecoveryOverlay(s.recoveryTimer || 0);

    // Bomb cooldown indicator (canvas HUD only — no DOM)
    if (s.upgrades && s.upgrades.bombShot > 0) {
      const ready = (s.bombCooldown || 0) <= 0;
      ctx.fillStyle = ready ? '#ff6b2b' : '#555';
      ctx.font      = displayFont(12);
      ctx.textAlign = 'left';
      drawWeaponEffect(ctx,0,s.elapsed,10,H-27,22,22);
      ctx.fillText(ready ? '[B] READY' : '[B] ' + (s.bombCooldown || 0).toFixed(1) + 's', 38, H - 14);
      ctx.fillStyle='#263044';ctx.fillRect(38,H-9,62,3);
      ctx.fillStyle=ready ? '#70ef4c' : '#ff9a32';
      ctx.fillRect(38,H-9,62*clamp(1-(s.bombCooldown || 0)/5,0,1),3);
    }

    ctx.fillStyle = '#2ec5ff';
    ctx.font      = displayFont(16);
    ctx.textAlign = 'right';
    for (let i = 0; i < s.lives; i++) {
      const image=getPlayerShipImage();
      const x=W-30-i*26;
      if(image) {
        const scale=Math.min(22/image.naturalWidth,20/image.naturalHeight);
        ctx.drawImage(image,x+(22-image.naturalWidth*scale)/2,H-25,image.naturalWidth*scale,image.naturalHeight*scale);
      } else drawShipPrimitive(x,H-23,20,14);
    }

    // Upgrade screen overlay (drawn on top of the frozen game state)
    if (s.upgradePhase === 'picking') {
      noteUpgradeScreenOpen();
      drawUpgradeScreen(s.upgradeChoices, s.upgrades, s.choiceCursor);
    } else {
      upgradeScreenEventOpen = false;
    }

    // Risk/reward screen (shown before upgrade screen)
    if (s.riskRewardPhase === 'picking') {
      drawRiskRewardScreen(s.riskRewardChoices, s.choiceCursor);
    }

    // Screen flash (drawn above everything)
    drawScreenFlash(s.screenFlashTimer || 0);

    // Milestone toasts (live in-game notifications)
    drawMilestoneToasts(s.milestoneToasts || []);

    ctx.restore();
  }

  return { draw };
}
