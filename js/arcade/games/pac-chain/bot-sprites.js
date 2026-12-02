import { BOT_FRAMES } from './bot-frames.js';
export const BOT_URLS = Object.fromEntries(Object.keys(BOT_FRAMES).map(kind => [kind, `/games/chain-maze/art/bot-${kind}-sprite-runtime.webp`]));
export function enemyBotKind(ghost, level = 1) {
  if (ghost.isElite || ghost.archetype === 'elite') return ['molten', 'glacier', 'void'][Math.max(0, Math.floor(level / 5) - 1) % 3];
  return { chaser: 'red', hunter: 'blue', patrol: 'camo', splitter: 'pink', healer: 'green', glitch: 'rainbow', ambusher: 'blue', random: 'green' }[ghost.archetype] || 'blue';
}
export function directionRow(dx, dy, previous = 1) {
  if (!dx && !dy) return previous;
  return Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 2 : 3) : (dy < 0 ? 0 : 1);
}
export function createBotSprites(createImage = () => new Image()) {
  const assets = new Map(), poses = new WeakMap();
  let disposed = false;
  for (const [kind, url] of Object.entries(BOT_URLS)) {
    const image = createImage(); const entry = { image, ready: false }; assets.set(kind, entry);
    image.onload = () => { if (!disposed) entry.ready = true; };
    image.onerror = () => { entry.ready = false; };
    image.src = url;
  }
  return {
    draw(ctx, actor, kind, cell, time, animate) {
      const asset = assets.get(kind);
      if (disposed || !asset?.ready) return false;
      const old = poses.get(actor);
      const moved = old && (Math.abs(actor.px - old.x) + Math.abs(actor.py - old.y) > 0.01);
      const row = directionRow(actor.dx, actor.dy, old?.row ?? 1);
      const frame = animate && moved ? Math.floor(time * 10) % 6 : (old?.frame ?? 0);
      poses.set(actor, { x: actor.px, y: actor.py, row, frame });
      const data = BOT_FRAMES[kind], anchor = data.anchors[row * 6 + frame];
      const scale = cell * (actor.isElite ? 1.02 : 0.88) / data.extent;
      ctx.drawImage(asset.image, frame * 256, row * 256, 256, 256,
        actor.px - anchor[0] * scale, actor.py - anchor[1] * scale, 256 * scale, 256 * scale);
      return true;
    },
    destroy() {
      disposed = true;
      for (const { image } of assets.values()) { image.onload = null; image.onerror = null; }
      assets.clear();
    },
  };
}
