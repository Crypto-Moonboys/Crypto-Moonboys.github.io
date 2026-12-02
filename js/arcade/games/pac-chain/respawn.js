// Reposition existing enemies without replacing their combat state or boss identity.
export const GHOST_RESPAWN_DISTANCE = 8;
export function relocateGhosts(maze, player, ghosts, cell) {
  const tiles = [];
  for (let y = 1; y < maze.length - 1; y += 1) {
    for (let x = 1; x < maze[y].length - 1; x += 1) {
      if (maze[y][x] === 0) continue;
      const distance = (x - player.x) ** 2 + (y - player.y) ** 2;
      if (distance > 0) tiles.push({ x, y, distance });
    }
  }
  tiles.sort((a, b) => b.distance - a.distance || a.y - b.y || a.x - b.x);
  const far = tiles.filter(tile => tile.distance >= GHOST_RESPAWN_DISTANCE ** 2);
  // A heavily altered maze may have no eight-cell gap: use its farthest open
  // tile(s), never a wall or the player's cell. Normal layouts have ample room.
  const pool = far.length ? far : tiles.filter(tile => tile.distance === tiles[0]?.distance);
  if (!pool.length) return;
  let available = pool.slice();
  for (const ghost of ghosts) {
    if (ghost.dead) continue;
    if (!available.length) available = pool.slice();
    // Spread across distant corridors, without consuming gameplay randomness.
    const index = (ghosts.indexOf(ghost) * 17) % available.length;
    const tile = available.splice(index, 1)[0];
    ghost.x = tile.x; ghost.y = tile.y;
    ghost.px = (tile.x + 0.5) * cell; ghost.py = (tile.y + 0.5) * cell;
    ghost.dx = 0; ghost.dy = 0;
  }
}
