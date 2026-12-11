export const replayVersion = 'tag-digger-v1';
export const maxReplayTicks = 4200;
export const rankedRunBytes = 4600;
export const parSeconds = Object.freeze({
  'last-train': 30,
  'flooded-rails': 40,
  'night-shift': 55,
  'service-shaft': 65,
  'bedrock-line': 75,
  'freight-depths': 85,
  'ghost-terminus': 100,
  'wtf-hard': 120,
});

const directions = [undefined, 'left', 'right', 'up', 'down'];
const alphabet = '0123456789abcdefghij';

export function encodeTick({ direction, action, aimOnly }) {
  const mode = action === 'drill' ? 2 : action === 'tag' ? 3 : aimOnly ? 1 : 0;
  return alphabet[mode * directions.length + directions.indexOf(direction)];
}

export function decodeTick(code) {
  const index = alphabet.indexOf(code);
  if (index < 0) return null;
  const mode = Math.floor(index / directions.length);
  return {
    direction: directions[index % directions.length],
    action: mode === 2 ? 'drill' : mode === 3 ? 'tag' : undefined,
    aimOnly: mode === 1,
  };
}

export function speedBonus(routeId, elapsedTicks) {
  // Each game tick is 100 ms. Count only whole seconds saved.
  return Math.max(0, Math.floor((parSeconds[routeId] * 10 - elapsedTicks) / 10)) * 20;
}

export function formatRunTime(elapsedTicks) {
  const seconds = Math.floor(elapsedTicks / 10);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}.${elapsedTicks % 10}`;
}
