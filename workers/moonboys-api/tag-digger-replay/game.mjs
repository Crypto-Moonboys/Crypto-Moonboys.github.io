import { columns, routes } from './level.mjs';

export const tickMs = 100;
export const maxAir = 100;
export const maxPaint = 5;
const palette = 'rtypg';
const rubbleWarning = 4;
const lowAirThreshold = 25;

const offset = {
  left: [-1, 0],
  right: [1, 0],
  down: [0, 1],
  up: [0, -1],
};

function cellFrom(mark) {
  if (palette.includes(mark)) {
    return { kind: 'block', color: mark, tagged: false, hits: mark === 'g' ? 2 : 1 };
  }
  if (mark === '#') return { kind: 'wall' };
  if (mark === '@') return { kind: 'panel', tagged: false };
  if (mark === 'A') return { kind: 'air' };
  if (mark === 'P') return { kind: 'paint' };
  if (mark === 'E') return { kind: 'exit' };
  return null;
}

export function createGame(route = routes[0]) {
  return {
    route,
    board: route.track.map((row) => Array.from(row, cellFrom)),
    player: { x: 4, y: 0, facing: 'down' },
    mode: 'ready',
    air: maxAir,
    paint: route.startingPaint,
    panels: 0,
    depth: 0,
    score: 0,
    ticks: 0,
    warningCells: [],
    notice: '',
    noticeTicks: 0,
    finishReason: '',
    impact: null,
    sounds: [],
  };
}

function inside(board, x, y) {
  return x >= 0 && x < columns && y >= 0 && y < board.length;
}

function solid(cell) {
  return cell && ['block', 'wall', 'panel'].includes(cell.kind);
}

function announce(game, message) {
  game.notice = message;
  game.noticeTicks = 17;
}

function finish(game, mode, message) {
  if (game.mode !== 'playing') return;
  game.mode = mode;
  game.finishReason = message;
  game.sounds.push(mode === 'won' ? 'win' : 'lose');
}

function collect(game) {
  const { x, y } = game.player;
  const cell = game.board[y][x];
  if (!cell) return;
  if (cell.kind === 'air') {
    game.air = Math.min(maxAir, game.air + 36);
    game.board[y][x] = null;
    game.score += 100;
    game.sounds.push('air');
    announce(game, 'Air refilled');
  } else if (cell.kind === 'paint' && game.paint < maxPaint) {
    game.paint += 1;
    game.board[y][x] = null;
    game.score += 50;
    game.sounds.push('paint');
    announce(game, 'Spray can collected');
  } else if (cell.kind === 'exit') {
    const totalPanels = game.route.crownRows.length;
    if (game.panels === totalPanels) {
      game.score += 500 + game.air * 5;
      finish(game, 'won', `All ${totalPanels} crowns are up. You caught the last train.`);
    } else {
      finish(game, 'lost', `You reached the train with ${game.panels}/${totalPanels} crowns tagged.`);
    }
  }
}

function target(player) {
  const [dx, dy] = offset[player.facing];
  return [player.x + dx, player.y + dy];
}

function drill(game) {
  const [x, y] = target(game.player);
  const cell = game.board[y]?.[x];
  if (cell?.kind !== 'block') {
    game.sounds.push('empty');
    return;
  }
  game.sounds.push(cell.color === 'g' ? 'steel' : 'drill');
  game.impact = { x, y, color: cell.color };
  cell.hits -= 1;
  if (cell.hits > 0) {
    game.air = Math.max(0, game.air - 3);
    return;
  }
  game.board[y][x] = null;
  game.score += cell.color === 'g' ? 35 : 20;
}

function tag(game) {
  const [x, y] = target(game.player);
  const cell = game.board[y]?.[x];
  if (!cell || !['block', 'panel'].includes(cell.kind) || cell.tagged) {
    game.sounds.push('empty');
    announce(game, 'Aim at an unpainted block or a crown');
    return;
  }
  if (game.paint === 0) {
    game.sounds.push('empty');
    announce(game, 'Find a spray can');
    return;
  }
  game.paint -= 1;
  cell.tagged = true;
  game.sounds.push('spray');
  if (cell.kind === 'panel') {
    game.sounds.push('crown');
    game.panels += 1;
    game.score += 300;
    announce(game, `Crown tagged · ${game.panels}/${game.route.crownRows.length}`);
  } else {
    game.sounds.push('brace');
    game.score += 25;
    announce(game, 'Block group braced');
  }
}

function move(game, direction) {
  const { player, board } = game;
  player.facing = direction;
  if (direction === 'up' || direction === 'down') return;
  const [x, y] = target(player);
  if (!inside(board, x, y) || solid(board[y][x])) return;
  player.x = x;
  player.y = y;
}

function settlePlayer(game) {
  const { player, board } = game;
  collect(game);
  if (game.mode !== 'playing') return;
  const nextRow = player.y + 1;
  if (nextRow < board.length && !solid(board[nextRow][player.x])) {
    player.y = nextRow;
    collect(game);
  }
}

function findBlockGroups(board) {
  const height = board.length;
  const groupAt = Array.from({ length: height }, () => Array(columns).fill(null));
  const groups = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < columns; x += 1) {
      const cell = board[y][x];
      if (cell?.kind !== 'block' || groupAt[y][x]) continue;
      const group = { cells: [{ x, y }], fixed: false, above: new Set() };
      groups.push(group);
      groupAt[y][x] = group;
      for (const point of group.cells) {
        if (board[point.y][point.x].tagged) group.fixed = true;
        for (const [dx, dy] of Object.values(offset)) {
          const nx = point.x + dx;
          const ny = point.y + dy;
          if (!inside(board, nx, ny) || groupAt[ny][nx] || board[ny][nx]?.color !== cell.color) continue;
          groupAt[ny][nx] = group;
          group.cells.push({ x: nx, y: ny });
        }
      }
    }
  }
  for (const group of groups) {
    for (const { x, y } of group.cells) {
      const below = board[y + 1]?.[x];
      if (y + 1 === height || (below && below.kind !== 'block')) {
        group.fixed = true;
      } else {
        const support = groupAt[y + 1]?.[x];
        if (support && support !== group) support.above.add(group);
      }
    }
  }
  const fixed = groups.filter((group) => group.fixed);
  for (const group of fixed) {
    for (const supported of group.above) {
      if (supported.fixed) continue;
      supported.fixed = true;
      fixed.push(supported);
    }
  }
  return groups;
}

function settleBlocks(game) {
  const { board, ticks } = game;
  const groups = findBlockGroups(board);
  const waiting = new Set();
  let newWarning = false;
  for (const group of groups) {
    for (const { x, y } of group.cells) {
      const cell = board[y][x];
      if (group.fixed) {
        cell.fallAt = null;
      } else {
        if (cell.fallAt == null) {
          cell.fallAt = ticks + rubbleWarning;
          newWarning = true;
        }
        if (cell.fallAt > ticks) waiting.add(group);
      }
    }
  }
  // A group cannot descend into another group that is still warning underneath it.
  for (const group of waiting) {
    for (const supported of group.above) {
      if (!supported.fixed) waiting.add(supported);
    }
  }
  game.warningCells = Array.from(waiting).flatMap((group) => group.cells);
  if (newWarning) game.sounds.push('warning');
  const moving = groups
    .filter((group) => !group.fixed && !waiting.has(group))
    .flatMap((group) => group.cells.map(({ x, y }) => ({ x, y, cell: board[y][x] })));
  if (moving.length) game.sounds.push('rubble');
  for (const { x, y } of moving) board[y][x] = null;
  for (const { x, y, cell } of moving) {
    board[y + 1][x] = cell;
    if (x === game.player.x && y + 1 === game.player.y) {
      finish(game, 'lost', 'Falling masonry crushed your run.');
    }
  }
}

export function step(game, { direction, action, aimOnly } = {}) {
  game.sounds.length = 0;
  if (game.mode !== 'playing') return;
  game.ticks += 1;
  if (game.noticeTicks > 0) game.noticeTicks -= 1;
  game.impact = null;
  const { x, y, facing, airborne } = game.player;
  const previousAir = game.air;
  if (Object.hasOwn(offset, direction)) {
    if (action || aimOnly) game.player.facing = direction;
    else move(game, direction);
  }
  if (action === 'drill') drill(game);
  if (action === 'tag') {
    tag(game);
    game.player.sprayTick = game.ticks;
  }
  settlePlayer(game);
  const moved = game.player.x !== x;
  const dropped = game.player.y !== y;
  const below = game.board[game.player.y + 1];
  const falling = Boolean(below && !solid(below[game.player.x]));
  game.player.airborne = falling;
  if (!action) {
    if (moved) game.sounds.push('move');
    else if (!aimOnly && (direction === 'left' || direction === 'right')) game.sounds.push('bump');
    else if (facing !== game.player.facing) game.sounds.push('aim');
  }
  if (action !== 'drill') {
    if (dropped && falling && !airborne) game.sounds.push('drop');
    if (!falling && (airborne || dropped)) game.sounds.push('land');
  }
  game.player.pose = action === 'drill' ? 'drill'
    : game.player.y !== y ? 'fall'
    : game.player.x !== x ? 'walk' : 'idle';
  game.depth = Math.max(game.depth, game.player.y * 2);
  if (game.mode !== 'playing') return;
  const nextCrownRow = game.route.crownRows[game.panels];
  // The player can still aim up and tag from one row below.
  if (nextCrownRow !== undefined && game.player.y > nextCrownRow + 1) {
    finish(game, 'lost', `You passed the crown at ${nextCrownRow * 2} m. Tag it before digging deeper.`);
    return;
  }
  settleBlocks(game);
  if (game.ticks % 8 === 0) game.air = Math.max(0, game.air - 1);
  if (game.air <= 0 && game.mode === 'playing') finish(game, 'lost', 'You ran out of air.');
  if (game.mode === 'playing' && previousAir > lowAirThreshold && game.air <= lowAirThreshold) {
    game.sounds.push('lowAir');
  }
}
