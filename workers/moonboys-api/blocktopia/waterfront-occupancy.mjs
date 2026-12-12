import { clanLeaderStart } from '../shared/clan-leader-presence.js';
import { publicStoryAttendees, STORY_TICK } from './waterfront-stories.mjs';

export function hasWaterfrontTraining(env, now) {
  const start = clanLeaderStart(env);
  return env.CLAN_OPERATIONS_ENABLED === 'true' && start !== null && now >= start * 1000;
}

function reserve(periods, period, factions) {
  const assigned = periods.get(period) ?? new Set();
  for (const faction of factions) assigned.add(faction);
  if (assigned.size) periods.set(period, assigned);
}

export async function readWaterfrontTraining(db, firstPeriod, lastPeriod) {
  if (firstPeriod > lastPeriod) return new Map();
  const seconds = STORY_TICK / 1000;
  const { results } = await db.prepare(`SELECT faction_id,slot FROM clan_leader_rounds AS round
    WHERE slot BETWEEN ? AND ? AND slot % ? = 0
      AND NOT EXISTS (SELECT 1 FROM clan_leader_slowdowns AS pause
        WHERE pause.target_faction = round.faction_id AND pause.starts_at < round.slot + 300
          AND pause.ends_at > round.slot)`)
    .bind(firstPeriod * seconds, lastPeriod * seconds, seconds).all();
  const periods = new Map();
  for (const { faction_id, slot } of results) reserve(periods, slot / seconds, [faction_id]);
  return periods;
}

export async function readWaterfrontStoryReservations(db, firstPeriod, lastPeriod) {
  const { results } = await db.prepare(`SELECT tick,event FROM waterfront_story_events
    WHERE tick BETWEEN ? AND ? AND json_type(event,'$.public') = 'object'`)
    .bind(firstPeriod, lastPeriod).all();
  const periods = new Map();
  for (const { tick, event } of results) reserve(periods, tick, publicStoryAttendees(JSON.parse(event)));
  return periods;
}
