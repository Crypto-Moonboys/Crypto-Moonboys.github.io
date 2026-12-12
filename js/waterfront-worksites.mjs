// Named workplaces use the same tile coordinates as the Waterfront map.
const WORKSITES = {
  'Public results board': [39, 14],
  'Race lane': [40, 14],
  'Upper landing': [34, 10],
  'Lighthouse shelter': [21, 12],
  'Service stair': [22, 10],
  'Lighthouse path': [21, 10],
  'Ninth Berth repair bench': [22, 9],
  'Salvage yard': [16, 17],
  'Shift board': [15, 17],
  'Waterline service shed': [23, 12],
  'Lower walk': [36, 24],
  'Fish counter': [33, 17],
  'Claims table': [26, 14],
  'Corrections board': [36, 14],
  'Uphill wall': [22, 7],
  'Public listening table': [13, 17],
  'Covered loading lip': [13, 9],
  'Waterfront broadcast desk': [32, 14],
  'Rehearsal space': [30, 17],
};

export function waterfrontWorksite(location) {
  if (!Object.hasOwn(WORKSITES, location)) return null;
  const [x, y] = WORKSITES[location];
  return { x, y };
}
