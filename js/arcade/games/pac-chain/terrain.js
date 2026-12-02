// Presentation only: never consume gameplay RNG or change maze collision values.
export const TILE_SHEETS = Array.from({ length: 7 }, (_, i) =>
  `/games/chain-maze/art/tiles-${String(i + 1).padStart(2, '0')}-runtime.webp`);
export const TERRAIN_THEMES = ['Brick streets', 'Concrete', 'Industrial steel', 'Cyber', 'Overgrown ruins', 'Volcanic'];
export const CLEAN_BRICK_SHEET = 6;
// Generated sheets have uneven gutters. Square interior crops exclude those gutters
// without stretching the artwork. The original full-resolution masters are retained.
const CENTERS_X = [124, 334, 536, 738, 938, 1138];
const CENTERS_Y = [120, 330, 532, 732, 932, 1130];
export const TILE_SIZE = 168;
export function tileRect(row, column) {
  return [CENTERS_X[column] - TILE_SIZE / 2, CENTERS_Y[row] - TILE_SIZE / 2, TILE_SIZE, TILE_SIZE];
}
export function levelTerrain(level) {
  const index = Math.max(0, Math.floor(level) - 1);
  return { theme: index % 6, sheet: Math.floor(index / 6) % TILE_SHEETS.length };
}
function tileHash(level, x, y) {
  let n = Math.imul(x + 1, 73856093) ^ Math.imul(y + 1, 19349663) ^ Math.imul(level, 83492791);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return (n ^ (n >>> 16)) >>> 0;
}
export function selectTerrainTile(level, x, y, blocked) {
  const { theme, sheet } = levelTerrain(level);
  const hash = tileHash(level, x, y);
  // Mostly clean brick/asphalt; ~15% accents keep every approved variant in use.
  const selectedSheet = theme === 0 && hash % 100 >= 15 ? CLEAN_BRICK_SHEET : sheet;
  return { sheet: selectedSheet, row: theme, column: (blocked ? 0 : 3) + (hash >>> 8) % 3 };
}

export function createMazeTerrain({ createImage = () => new Image(), createCanvas = () => document.createElement('canvas') } = {}) {
  const images = new Map();
  const layer = createCanvas();
  const paint = layer.getContext('2d');
  let revision = 0, lastKey = '', disposed = false;
  function request(sheet) {
    if (images.has(sheet) || disposed) return;
    const entry = { image: createImage(), ready: false };
    images.set(sheet, entry);
    entry.image.onload = () => { if (!disposed) { entry.ready = true; revision += 1; } };
    entry.image.onerror = () => { entry.ready = false; };
    entry.image.src = TILE_SHEETS[sheet];
  }
  return {
    draw(ctx, maze, level, cell) {
      if (disposed || !maze.length || !paint) return;
      const { theme, sheet } = levelTerrain(level);
      request(sheet);
      if (theme === 0) request(CLEAN_BRICK_SHEET);
      // Include topology so unstable walls and glitch events repaint immediately.
      // Pellet consumption does not invalidate terrain; pellets render separately.
      const topology = maze.map(row => row.map(v => v === 0 ? '0' : '1').join('')).join('');
      const key = `${level}:${cell}:${maze.length}:${maze[0].length}:${revision}:${topology}`;
      if (key !== lastKey) {
        layer.width = maze[0].length * cell;
        layer.height = maze.length * cell;
        paint.imageSmoothingEnabled = true;
        for (let y = 0; y < maze.length; y += 1) for (let x = 0; x < maze[y].length; x += 1) {
          const blocked = maze[y][x] === 0;
          const tile = selectTerrainTile(level, x, y, blocked);
          const entry = images.get(tile.sheet);
          const px = x * cell, py = y * cell;
          paint.fillStyle = blocked ? '#344057' : '#08101f';
          paint.fillRect(px, py, cell, cell);
          if (entry?.ready) {
            paint.drawImage(entry.image, ...tileRect(tile.row, tile.column), px, py, cell, cell);
            // Keep actors and gold pellets readable against every floor material.
            if (!blocked) { paint.fillStyle = 'rgba(2,6,14,0.48)'; paint.fillRect(px, py, cell, cell); }
          }
          if (blocked) {
            paint.strokeStyle = 'rgba(0,0,0,0.32)';
            paint.strokeRect(px + 0.5, py + 0.5, cell - 1, cell - 1);
          }
        }
        lastKey = key;
      }
      ctx.drawImage(layer, 0, 0);
    },
    destroy() {
      disposed = true;
      for (const { image } of images.values()) { image.onload = null; image.onerror = null; }
      images.clear();
      layer.width = layer.height = 0;
    },
  };
}
