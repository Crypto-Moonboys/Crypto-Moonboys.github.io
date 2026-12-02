// Only zero-valued cells are walls. Pellets, power cells and empty corridors
// must never be treated as available display space.
export function findHudBlock(maze) {
  const rows = maze.length, cols = maze[0]?.length || 0;
  if (rows < 3 || cols < 3) return null;
  const cx = cols / 2, cy = rows / 2;
  const left = Math.max(1, Math.floor(cols * 0.2)), right = Math.min(cols - 1, Math.ceil(cols * 0.8));
  const top = Math.max(1, Math.floor(rows * 0.2)), bottom = Math.min(rows - 1, Math.ceil(rows * 0.8));
  let best = null, score = Infinity;
  for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
    if (maze[y]?.[x] !== 0) continue;
    for (let h = 1; h <= 3 && y + h <= bottom; h++) for (let w = 2; w <= 6 && x + w <= right; w++) {
      if (h === 1 && w < 4) continue;
      let solid = true;
      for (let yy = y; yy < y + h && solid; yy++) for (let xx = x; xx < x + w; xx++) {
        if (maze[yy]?.[xx] !== 0) { solid = false; break; }
      }
      if (!solid) continue;
      const distance = (x + w / 2 - cx) ** 2 + (y + h / 2 - cy) ** 2;
      // A nearby wide strip keeps all three values readable; use a narrow
      // stack only when the central walls cannot provide one.
      const rank = distance + (w < 4 ? 4 : 0) + (6 - w) * 1.5;
      if (rank < score) { score = rank; best = { x, y, width:w, height:h }; }
    }
  }
  return best;
}

export function createHudPlacement() {
  let signature = null, block = null;
  return {
    get(maze) {
      const next = maze.map(row => row.map(cell => cell === 0 ? '0' : '1').join('')).join('/');
      if (signature !== next) { signature = next; block = findHudBlock(maze); }
      return block;
    },
  };
}

export function hudPixelRect(block, cell) {
  if (!block) return null;
  const inset = Math.max(1, cell * 0.06);
  return { x:block.x * cell + inset, y:block.y * cell + inset,
    width:block.width * cell - inset * 2, height:block.height * cell - inset * 2 };
}
