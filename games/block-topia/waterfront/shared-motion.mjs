const MAX_STEPS = 12;
const STALE_MS = 35_000;

function sameTile(a, b) {
  return a.x === b.x && a.y === b.y;
}

function facing(from, to) {
  if (to.x !== from.x) return to.x < from.x ? 1 : 2;
  return to.y < from.y ? 3 : 0;
}

function display(track, now, reducedMotion) {
  const { player, path, started, duration } = track;
  if (reducedMotion || !path || now >= started + duration) return player;
  const step = Math.max(0, (now - started) / duration) * (path.length - 1);
  const index = Math.floor(step);
  const from = path[index];
  const to = path[index + 1];
  const fraction = step - index;
  return {
    ...player,
    x: from.x + (to.x - from.x) * fraction,
    y: from.y + (to.y - from.y) * fraction,
    facing: facing(from, to),
    frame: 1 + Math.floor((now - started) / 120) % 3,
  };
}

export function createSharedMotion(findRoute, canWalk) {
  let tracks = new Map();

  function update(players, now) {
    tracks = new Map(players.map(player => {
      const previous = tracks.get(player.id);
      if (previous && sameTile(previous.player, player)) {
        return [player.id, { ...previous, player, received: now }];
      }
      const track = { player, received: now };
      if (previous && now - previous.received < STALE_MS && canWalk(player.x, player.y)) {
        const drawn = display(previous, now, false);
        const start = { x: Math.round(drawn.x), y: Math.round(drawn.y) };
        const distance = Math.abs(start.x - player.x) + Math.abs(start.y - player.y);
        if (distance > 0 && distance <= MAX_STEPS && canWalk(start.x, start.y)) {
          const path = findRoute(start, player, canWalk);
          if (path?.length && path.length <= MAX_STEPS) {
            track.path = [start, ...path];
            track.started = now;
            track.duration = Math.max(220, path.length * 100);
          }
        }
      }
      return [player.id, track];
    }));
  }

  function frame(now, reducedMotion) {
    for (const [id, track] of tracks) {
      if (now - track.received >= STALE_MS) tracks.delete(id);
    }
    return [...tracks.values()].map(track => display(track, now, reducedMotion));
  }

  return { update, frame, clear: () => tracks.clear() };
}
