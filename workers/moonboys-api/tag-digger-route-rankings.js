import { createGame, maxAir, step } from './tag-digger-replay/game.mjs';
import { routes } from './tag-digger-replay/level.mjs';
import { decodeTick, maxReplayTicks, parSeconds, replayVersion, speedBonus } from './tag-digger-replay/ranking-rules.mjs';

const routeById = new Map(routes.map(route => [route.id, route]));
const orderByMetric = {
  points: 'score DESC, submitted_at ASC',
  time: 'elapsed_ticks ASC, score DESC, submitted_at ASC',
  both: 'combined DESC, elapsed_ticks ASC, score DESC, submitted_at ASC',
};

export function verifyTagDiggerReplay({ routeId, version, replay }) {
  const route = routeById.get(routeId);
  if (!route || version !== replayVersion || typeof replay !== 'string' ||
      !replay.length || replay.length > maxReplayTicks || /[^0-9a-j]/.test(replay)) return null;
  // A run cannot last longer than the initial air plus every tank.
  const tanks = (route.track.join('').match(/A/g) || []).length;
  if (replay.length > (maxAir + tanks * 36) * 8) return null;
  const game = createGame(route);
  game.mode = 'playing';
  for (const code of replay) {
    if (game.mode !== 'playing') return null;
    step(game, decodeTick(code));
  }
  if (game.mode === 'playing' || game.score <= 0) return null;
  return {
    score: game.score,
    elapsedTicks: game.ticks,
    // Even a slow clear has a zero bonus. A failed run has no finish bonus.
    bonus: game.mode === 'won' ? speedBonus(routeId, game.ticks) : null,
  };
}

export async function readRouteBoard(db, route, metric, start) {
  if (!routeById.has(route) || !Object.hasOwn(orderByMetric, metric)) return null;
  const order = orderByMetric[metric];
  const { results } = await db.prepare(`
    WITH eligible AS (
      SELECT r.telegram_id, r.run_id, r.submitted_at, r.score, r.elapsed_ticks, r.speed_bonus,
             r.score + r.speed_bonus AS combined
      FROM tag_digger_runs r
      LEFT JOIN telegram_anticheat_state a USING (telegram_id)
      WHERE r.route_id = ? AND r.submitted_at >= ? AND COALESCE(a.is_blocked, 0) = 0
        AND (? = 'points' OR r.speed_bonus IS NOT NULL)
    ), ranked AS (
      SELECT *, ROW_NUMBER() OVER (PARTITION BY telegram_id ORDER BY ${order}, run_id ASC) AS place
      FROM eligible
    )
    SELECT COALESCE(NULLIF(u.username, ''), NULLIF(u.first_name, ''), 'Telegram player') AS player,
           r.score, r.elapsed_ticks AS elapsedTicks, r.speed_bonus AS bonus, r.combined, c.name AS crewName
    FROM ranked r JOIN telegram_users u USING (telegram_id)
    LEFT JOIN tag_digger_crew_choices choice USING (telegram_id)
    LEFT JOIN tag_digger_crews c ON c.id = choice.crew_id
    WHERE r.place = 1 ORDER BY ${order}, r.telegram_id ASC LIMIT 20
  `).bind(route, start, metric).all();
  return { route, metric, parSeconds: parSeconds[route], entries: results };
}
