// Spend movement distance centre-to-centre so turns never cut across a wall corner.
export function moveGhostOnGrid(actor, distance, cell, isBlocked, chooseDirection) {
  const epsilon = 1e-8;
  const syncPixels = () => { actor.px = (actor.x + 0.5) * cell; actor.py = (actor.y + 0.5) * cell; };
  let remaining = Math.max(0, distance);
  while (remaining > epsilon) {
    const cx = Math.round(actor.x), cy = Math.round(actor.y);
    if (Math.abs(actor.x - cx) < epsilon && Math.abs(actor.y - cy) < epsilon) {
      actor.x = cx; actor.y = cy; syncPixels();
      chooseDirection(actor);
    }
    if (Math.abs(actor.dx) + Math.abs(actor.dy) !== 1) break;
    // Keep the axis perpendicular to travel exactly on the corridor centreline.
    if (actor.dx) actor.y = Math.round(actor.y);
    else actor.x = Math.round(actor.x);
    const tx = actor.dx > 0 ? Math.floor(actor.x + epsilon) + 1 : actor.dx < 0 ? Math.ceil(actor.x - epsilon) - 1 : actor.x;
    const ty = actor.dy > 0 ? Math.floor(actor.y + epsilon) + 1 : actor.dy < 0 ? Math.ceil(actor.y - epsilon) - 1 : actor.y;
    if (isBlocked(tx, ty)) {
      // A dynamic wall may have appeared during the current segment.
      actor.x = tx - actor.dx; actor.y = ty - actor.dy;
      actor.dx = 0; actor.dy = 0;
      break;
    }
    const toCenter = Math.abs(tx - actor.x) + Math.abs(ty - actor.y);
    const step = Math.min(remaining, toCenter);
    actor.x += actor.dx * step; actor.y += actor.dy * step;
    remaining -= step;
    if (step === toCenter) { actor.x = tx; actor.y = ty; }
  }
  syncPixels();
}
