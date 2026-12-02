/** Five bonus types, eight frames each. Visuals only; pickup radius stays in game logic. */
export const BONUS_SPRITE = Object.freeze({
  src: '/art/invaders/bonus-drops/bonus-orbs-runtime.webp?v=bonus-drops-20261201',
  width: 800, height: 500, cell: 100, columns: 8, fps: 8,
});
export const BONUS_ROWS = Object.freeze({ rapid: 0, spread: 1, shield: 2, multiplier: 3, slow: 4 });
export function bonusSourceRect(type, elapsed, reducedMotion = false) {
  if (!Object.hasOwn(BONUS_ROWS,type)) return null;
  const time = Number.isFinite(elapsed) ? Math.max(0,elapsed) : 0;
  const frame = reducedMotion ? 0 : Math.floor(time*BONUS_SPRITE.fps)%BONUS_SPRITE.columns;
  // Drop the transparent cell padding; every orb occupies a centred 80x80 square.
  return [frame*100+10,BONUS_ROWS[type]*100+10,80,80];
}
export function createBonusSpriteLoader(ImageCtor = globalThis.Image) {
  const entry = { image: null, status: ImageCtor ? 'idle' : 'unsupported' };
  return {
    get() {
      if(entry.status === 'idle') {
        entry.status='loading'; entry.image=new ImageCtor(); entry.image.decoding='async';
        entry.image.onload=()=>{entry.status=entry.image.naturalWidth===BONUS_SPRITE.width && entry.image.naturalHeight===BONUS_SPRITE.height?'ready':'error';};
        entry.image.onerror=()=>{entry.status='error';};
        entry.image.src=BONUS_SPRITE.src;
      }
      return entry;
    },
  };
}
