import baseDistrict from './waterfront-district.js';
import { extendWaterfront } from '../../../games/block-topia/waterfront/nature-island.mjs';
import { LEADERS } from '../../../js/waterfront-faction-identities.mjs';

const district = extendWaterfront(baseDistrict);
const avatarCount = Object.keys(LEADERS).length;

export function validateWaterfrontExplorer(value) {
  if (!value || typeof value !== 'object') return null;
  const { x, y, facing, avatar } = value;
  if (!Number.isInteger(x) || !Number.isInteger(y) || !district.tiles[district.rows[y]?.[x]]?.walkable ||
      !Number.isInteger(facing) || facing < 0 || facing > 3 ||
      (avatar !== null && (!Number.isInteger(avatar) || avatar < 0 || avatar >= avatarCount))) return null;
  return { x, y, facing, avatar };
}

export function projectWaterfrontExplorer(row) {
  if (row.explorer_x === null || row.explorer_y === null) return {};
  const explorer = validateWaterfrontExplorer({
    x: row.explorer_x, y: row.explorer_y, facing: row.explorer_facing, avatar: row.explorer_avatar,
  });
  return explorer ? { explorer } : {};
}
