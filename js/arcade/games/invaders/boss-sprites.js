/** Presentation-only boss animation sheets; gameplay owns all boss state. */
export const BOSS_SPRITE_GRID = Object.freeze({ columns: 4, rows: 4, cell: 256, frames: 16, fps: 8 });
export const BOSS_SPRITES = Object.freeze([
  Object.freeze({ archetypeId: 'theWall', id: 'cyber-troll', crop: Object.freeze([17, 77, 221, 102]) }),
  Object.freeze({ archetypeId: 'theSplitter', id: 'corrupt-ape', crop: Object.freeze([37, 72, 182, 112]) }),
  Object.freeze({ archetypeId: 'theSniper', id: 'laser-cat', crop: Object.freeze([27, 74, 202, 108]) }),
  Object.freeze({ archetypeId: 'theSwarmKing', id: 'shiba-warlord', crop: Object.freeze([27, 72, 202, 112]) }),
  Object.freeze({ archetypeId: 'theGlitchCore', id: 'glitch-unicorn', crop: Object.freeze([27, 82, 202, 92]) }),
  Object.freeze({ archetypeId: 'theBomber', id: 'shiba-doom-rider', crop: Object.freeze([27, 78, 202, 99]) }),
]);
const specsByArchetype = new Map(BOSS_SPRITES.map(spec => [spec.archetypeId, spec]));

export function bossSpriteFrame(elapsed, reducedMotion = false) {
  if (reducedMotion) return 0;
  const time = Number.isFinite(elapsed) ? Math.max(0, elapsed) : 0;
  return Math.floor(time * BOSS_SPRITE_GRID.fps) % BOSS_SPRITE_GRID.frames;
}

// One fixed crop encloses every frame of a boss, so animation cannot move its anchor.
export function bossSpriteSourceRect(spec, frame) {
  const [x, y, w, h] = spec.crop;
  return [(frame % BOSS_SPRITE_GRID.columns) * BOSS_SPRITE_GRID.cell + x,
    Math.floor(frame / BOSS_SPRITE_GRID.columns) * BOSS_SPRITE_GRID.cell + y, w, h];
}

export function createBossSpriteLoader(ImageType = globalThis.Image) {
  const entries = new Map();
  return {
    get(archetypeId) {
      if (entries.has(archetypeId)) return entries.get(archetypeId);
      const spec = specsByArchetype.get(archetypeId);
      if (!spec) return null;
      const entry = { spec, status: 'unsupported', image: null };
      entries.set(archetypeId, entry);
      if (typeof ImageType !== 'function') return entry;
      entry.image = new ImageType();
      entry.status = 'loading';
      entry.image.decoding = 'async';
      entry.image.onload = () => {
        entry.status = entry.image.naturalWidth === BOSS_SPRITE_GRID.columns * BOSS_SPRITE_GRID.cell
          && entry.image.naturalHeight === BOSS_SPRITE_GRID.rows * BOSS_SPRITE_GRID.cell ? 'ready' : 'error';
      };
      entry.image.onerror = () => { entry.status = 'error'; };
      entry.image.src = `/art/invaders/boss-fleet/${spec.id}-runtime.webp?v=boss-fleet-20261201`;
      return entry;
    },
  };
}
