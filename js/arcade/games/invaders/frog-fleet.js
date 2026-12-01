/** Presentation-only frog fleet. Masters: 2048px; lossless runtime sheets: 512px. */
export const FROG_GRID = Object.freeze({ columns: 4, rows: 4, cell: 128, frames: 16, fps: 8 });
export const FROG_FLEET = Object.freeze([
  Object.freeze({ id: 'beetle-armoured-frog', crop: Object.freeze([18, 18, 92, 79]) }),
  Object.freeze({ id: 'bone-white-frog', crop: Object.freeze([18, 20, 92, 77]) }),
  Object.freeze({ id: 'cosmic-frog', crop: Object.freeze([18, 25, 92, 72]) }),
  Object.freeze({ id: 'crimson-frog', crop: Object.freeze([18, 30, 92, 67]) }),
  Object.freeze({ id: 'crystal-toad', crop: Object.freeze([18, 26, 92, 71]) }),
  Object.freeze({ id: 'cyber-frog', crop: Object.freeze([18, 20, 92, 77]) }),
  Object.freeze({ id: 'dark-green-frog', crop: Object.freeze([18, 36, 92, 61]) }),
  Object.freeze({ id: 'deep-sea-frog', crop: Object.freeze([18, 28, 92, 69]) }),
  Object.freeze({ id: 'desert-toad', crop: Object.freeze([18, 25, 92, 72]) }),
  Object.freeze({ id: 'frost-toad', crop: Object.freeze([18, 21, 92, 76]) }),
  Object.freeze({ id: 'gladiator-frog', crop: Object.freeze([18, 20, 92, 77]) }),
  Object.freeze({ id: 'ice-blue-frog', crop: Object.freeze([18, 30, 92, 67]) }),
  Object.freeze({ id: 'jungle-shaman-frog', crop: Object.freeze([18, 29, 92, 68]) }),
  Object.freeze({ id: 'lava-frog', crop: Object.freeze([18, 28, 92, 69]) }),
  Object.freeze({ id: 'mushroom-toad', crop: Object.freeze([19, 18, 90, 79]) }),
  Object.freeze({ id: 'mutant-frog', crop: Object.freeze([18, 18, 92, 79]) }),
  Object.freeze({ id: 'original-green-frog', crop: Object.freeze([21, 18, 86, 79]) }),
  Object.freeze({ id: 'pirate-frog', crop: Object.freeze([19, 18, 90, 79]) }),
  Object.freeze({ id: 'plague-doctor-frog', crop: Object.freeze([18, 20, 92, 77]) }),
  Object.freeze({ id: 'prison-bruiser', crop: Object.freeze([18, 19, 92, 78]) }),
  Object.freeze({ id: 'purple-battle-toad', crop: Object.freeze([18, 28, 92, 69]) }),
  Object.freeze({ id: 'royal-warlord', crop: Object.freeze([19, 18, 90, 79]) }),
  Object.freeze({ id: 'samurai-frog', crop: Object.freeze([18, 28, 92, 69]) }),
  Object.freeze({ id: 'scrapyard-brute', crop: Object.freeze([18, 27, 92, 70]) }),
  Object.freeze({ id: 'space-miner-toad', crop: Object.freeze([18, 19, 92, 78]) }),
  Object.freeze({ id: 'stealth-assassin-frog', crop: Object.freeze([18, 20, 92, 77]) }),
  Object.freeze({ id: 'storm-frog', crop: Object.freeze([18, 21, 92, 76]) }),
  Object.freeze({ id: 'swamp-brute', crop: Object.freeze([20, 18, 88, 79]) }),
  Object.freeze({ id: 'toxic-scientist-frog', crop: Object.freeze([21, 18, 86, 79]) }),
  Object.freeze({ id: 'toxic-yellow-frog', crop: Object.freeze([18, 28, 92, 69]) }),
  Object.freeze({ id: 'turquoise-frog', crop: Object.freeze([23, 18, 82, 79]) }),
  Object.freeze({ id: 'vampire-toad', crop: Object.freeze([18, 29, 92, 68]) }),
]);

export function frogIdentity(inv) {
  const seed = Number.isFinite(inv.seed) ? inv.seed : 0;
  const row = Number.isFinite(inv.row) ? inv.row : 0;
  return Math.abs(Math.floor(seed * 10007 + row * 97));
}

export function frogFrame(inv, elapsed, reducedMotion = false) {
  if (reducedMotion) return 0;
  const time = Number.isFinite(elapsed) ? Math.max(0, elapsed) : 0;
  // Use different identity bits from the variant index, so two ships with
  // the same artwork do not always blink together (32 variants, 16 frames).
  const phase = Math.floor(frogIdentity(inv) / FROG_FLEET.length) % FROG_GRID.frames;
  return (Math.floor(time * FROG_GRID.fps) + phase) % FROG_GRID.frames;
}

// Each sheet uses one fixed union of all frame bounds, never a per-frame trim.
// This excludes padding without causing facial animation to move the ship.
export function frogSourceRect(spec, frame) {
  const [x, y, w, h] = spec.crop;
  return [(frame % FROG_GRID.columns) * FROG_GRID.cell + x,
    Math.floor(frame / FROG_GRID.columns) * FROG_GRID.cell + y, w, h];
}

export function createFrogFleetLoader(ImageType = globalThis.Image) {
  const entries = new Map();
  return {
    get(index) {
      if (entries.has(index)) return entries.get(index);
      const spec = FROG_FLEET[index];
      if (!spec) return null;
      const entry = { spec, status: 'unsupported', image: null };
      entries.set(index, entry);
      if (typeof ImageType !== 'function') return entry;
      entry.image = new ImageType();
      entry.status = 'loading';
      entry.image.decoding = 'async';
      entry.image.onload = () => {
        entry.status = entry.image.naturalWidth === FROG_GRID.columns * FROG_GRID.cell
          && entry.image.naturalHeight === FROG_GRID.rows * FROG_GRID.cell ? 'ready' : 'error';
      };
      entry.image.onerror = () => { entry.status = 'error'; };
      entry.image.src = `/art/invaders/frog-fleet/${spec.id}-runtime.webp?v=frog-fleet-20261201`;
      return entry;
    },
  };
}
