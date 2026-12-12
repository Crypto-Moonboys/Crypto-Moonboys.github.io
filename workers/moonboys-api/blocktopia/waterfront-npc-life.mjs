import { LEADERS } from '../../../js/waterfront-faction-identities.mjs';
import { waterfrontWorksite } from '../../../js/waterfront-worksites.mjs';

export const WATERFRONT_LIFE_PERIOD_MS = 15 * 60 * 1000;
const PERIOD_MS = WATERFRONT_LIFE_PERIOD_MS;
const PERIODS_PER_DAY = 96;
export const WATERFRONT_LIFE_CATCH_UP_PERIODS = PERIODS_PER_DAY;
const MAX_CATCH_UP_PERIODS = WATERFRONT_LIFE_CATCH_UP_PERIODS;
const MEMORY_LIMIT = 24;
const PUBLIC_MEMORY_LIMIT = 6;
const MEETING_DEFERRAL_PERIODS = 4;
const LEADER_IDS = Object.keys(LEADERS);

// Shift activities draw on the character profiles. They are game events, independent of published lore.
const SHIFTS = {
  'all-city-bulls': {
    start: 6, duration: 10, base: 'Public results board',
    jobs: [['Set up and time a crew practice', 'Race lane'], ['Check the relief load and update the results board', 'Upper landing']],
    extra: ['Log the setup and cleanup crew’s work', 'Public results board'],
  },
  'nomad-bears': {
    start: 5, duration: 12, base: 'Lighthouse shelter',
    jobs: [['Scout an alternate relief route', 'Service stair'], ['Check which crossings the relief crews can use', 'Lighthouse path']],
    extra: ['Repair a small boat for the relief crew', 'Lighthouse shelter'],
  },
  'hard-fork-rockers': {
    start: 8, duration: 11, base: 'Ninth Berth repair bench',
    jobs: [['Service the reserve lamps', 'Ninth Berth repair bench'], ['Test the alternative exit lamp with the next repair shift', 'Upper landing']],
    extra: ['Sort spare parts for the next shift', 'Ninth Berth repair bench'],
  },
  'rugpull-miners': {
    start: 6, duration: 12, base: 'Salvage yard',
    jobs: [['Inspect the lifting gear and sort salvage', 'Salvage yard'], ['Check the relief shift’s wages and receipts', 'Shift board']],
    extra: ['Write out the next crew’s work terms', 'Shift board'],
  },
  'crypto-moongirls': {
    start: 7, duration: 11, base: 'Waterline service shed',
    jobs: [['Take an independent reading at the waterline', 'Lower walk'], ['Inspect the lamp and reserve gear inventory', 'Waterline service shed']],
    extra: ['Compare two gauge readings before handover', 'Waterline service shed'],
  },
  'blockchain-furies': {
    start: 9, duration: 10, base: 'Fish counter',
    jobs: [['Hear Waterfront workers’ concerns', 'Fish counter'], ['Check the gauge and wage records against the claims', 'Claims table']],
    extra: ['Sort the witness notes for the next hearing', 'Claims table'],
  },
  graffpunks: {
    start: 10, duration: 12, base: 'Corrections board',
    jobs: [['Check the uphill arrows and paint the next wall panel', 'Uphill wall'], ['Review mural credits with the people who made the marks', 'Corrections board']],
    extra: ['Add a corrected credit to the wall catalogue', 'Corrections board'],
  },
  'crypto-stoned-boys': {
    start: 15, duration: 10, base: 'Public listening table',
    jobs: [['Record the berth bells and sort the sound tapes', 'Covered loading lip'], ['Run a session at the public listening table', 'Public listening table']],
    extra: ['Prepare an audio clip for the night library', 'Public listening table'],
  },
  blockstars: {
    start: 14, duration: 10, base: 'Waterfront broadcast desk',
    jobs: [['Prepare the evening programme and sound check', 'Waterfront broadcast desk'], ['Talk to the stagehands and confirm the programme credits', 'Rehearsal space']],
    extra: ['Cut an interview for the evening broadcast', 'Waterfront broadcast desk'],
  },
};

const MEETINGS = new Map([
  [36, ['all-city-bulls', 'rugpull-miners', 'Upper landing', 'checked the relief crew’s shift list']],
  [40, ['nomad-bears', 'hard-fork-rockers', 'Service stair', 'checked spare lighting on a relief route']],
  [50, ['hard-fork-rockers', 'crypto-moongirls', 'Waterline service shed', 'tested a reserve lamp and agreed who would check it at handover']],
  [52, ['rugpull-miners', 'blockchain-furies', 'Claims table', 'compared shift receipts with the recorded wage claims']],
  [56, ['crypto-moongirls', 'blockchain-furies', 'Claims table', 'compared the waterline readings with the inspection record']],
  [62, ['graffpunks', 'blockstars', 'Corrections board', 'checked the names for the wall catalogue and evening programme']],
  [65, ['nomad-bears', 'graffpunks', 'Uphill wall', 'walked the uphill exit and checked the painted directions']],
  [74, ['crypto-stoned-boys', 'rugpull-miners', 'Public listening table', 'played a game of chess and traded workday news']],
  [85, ['crypto-stoned-boys', 'blockstars', 'Waterfront broadcast desk', 'listened to the berth recordings and agreed which clip to play']],
]);

function job(title, phase, location) {
  return { title, phase, location };
}

function localPeriod(period) {
  return period % PERIODS_PER_DAY;
}

function shiftJob(id, period) {
  const shift = SHIFTS[id];
  const elapsed = (localPeriod(period) - shift.start * 4 + PERIODS_PER_DAY) % PERIODS_PER_DAY;
  const length = shift.duration * 4;
  if (elapsed >= length) return job('Rest between shifts', 'Off duty', 'Away from the harbor');
  if (elapsed === 0) return job('Prepare for the shift', 'Starting shift', shift.base);
  if (elapsed === Math.floor(length / 2)) return job('Take a break', 'On break', shift.base);
  if (elapsed === length - 1) return job('Leave notes for the next shift', 'Handover', shift.base);
  const [title, location] = shift.jobs[elapsed < length / 2 ? 0 : 1];
  return job(title, 'Working', location);
}

function remember(person, at, text) {
  return { ...person, timeline: [{ at, text }, ...person.timeline].slice(0, MEMORY_LIMIT) };
}

function relate(person, id, period, kind) {
  const previous = person.relationships[id] ?? { meetings: 0, help: 0, last_period: period };
  const relationship = { ...previous, [kind]: previous[kind] + 1, last_period: period };
  return { ...person, relationships: { ...person.relationships, [id]: relationship } };
}

function scheduleMeeting(leaders, meeting, at) {
  const [first, second, location] = meeting;
  for (const [id, other] of [[first, second], [second, first]]) {
    const name = LEADERS[other].character;
    const person = { ...leaders[id], job: job(`Meet ${name}`, 'Meeting', location), job_started_at: at };
    leaders[id] = remember(person, at, `Scheduled to meet ${name} at ${location}.`);
  }
}

function finishMeeting(leaders, meeting, period, at) {
  const [first, second, location, subject] = meeting;
  for (const [id, other] of [[first, second], [second, first]]) {
    const name = LEADERS[other].character;
    const person = relate(leaders[id], other, period, 'meetings');
    leaders[id] = remember(person, at, `Met ${name} at ${location} and ${subject}.`);
  }
}

function advancePeriod(previous, period, training, stories) {
  const at = new Date(period * PERIOD_MS).toISOString();
  const due = MEETINGS.get(localPeriod(period));
  const appointments = (previous?.deferred_meetings ?? []).filter(original => period - original <= MEETING_DEFERRAL_PERIODS);
  if (due) appointments.push(period);
  const canAttend = id => !(training.get(period)?.has(id) || stories.get(period)?.has(id));
  const meetingPeriod = appointments.find(original => MEETINGS.get(localPeriod(original))?.slice(0, 2).every(canAttend));
  const meeting = meetingPeriod === undefined ? null : MEETINGS.get(localPeriod(meetingPeriod));
  const [first, second] = meeting ?? [];
  const leaders = {};
  for (const id of LEADER_IDS) {
    const current = previous?.leaders[id];
    const nextJob = shiftJob(id, period);
    const arrived = !current || current.job.title !== nextJob.title ||
      current.job.location !== nextJob.location || current.job.phase !== nextJob.phase;
    let person = {
      ...current, job: nextJob, job_started_at: arrived ? at : current.job_started_at ?? previous.updated_at,
      timeline: current?.timeline ?? [], relationships: current?.relationships ?? {},
    };
    const hasMeeting = id === first || id === second;
    if (arrived && !hasMeeting && current?.job.phase === 'Working' && previous.period + 1 === period) {
      person = remember(person, at, `Finished “${current.job.title}” at ${current.job.location}.`);
    }
    leaders[id] = arrived && !hasMeeting
      ? remember(person, at, nextJob.phase === 'Off duty' ? 'Went off duty until the next shift.' : `${nextJob.title} · ${nextJob.location}.`)
      : person;
  }
  if (previous?.scheduled_meeting !== undefined && previous.period + 1 === period) {
    const completed = MEETINGS.get(localPeriod(previous.scheduled_meeting));
    if (completed) finishMeeting(leaders, completed, period, at);
  }
  if (due && meetingPeriod !== period) {
    const [one, two, location] = due;
    for (const [id, other] of [[one, two], [two, one]]) {
      leaders[id] = remember(leaders[id], at, `Postponed the meeting with ${LEADERS[other].character} at ${location}.`);
    }
  }
  if (meeting) scheduleMeeting(leaders, meeting, at);
  return { ...previous, period, updated_at: at, leaders, scheduled_meeting: meetingPeriod,
    deferred_meetings: appointments.filter(original => original !== meetingPeriod) };
}

export function advanceWaterfrontLife(previous, nowMs, { training = new Map(), stories = new Map() } = {}) {
  if (!Number.isFinite(nowMs) || nowMs < 0) throw new RangeError('A valid world clock is required.');
  const latest = Math.floor(nowMs / PERIOD_MS);
  if (!previous) return advancePeriod(null, latest, training, stories);
  if (latest <= previous.period) return previous;

  let state = previous;
  const first = Math.max(previous.period + 1, latest - MAX_CATCH_UP_PERIODS + 1);
  for (let period = first; period <= latest; period++) state = advancePeriod(state, period, training, stories);
  return state;
}

function relationshipLabel(relationship) {
  const { meetings, help } = relationship;
  const title = meetings + help >= 8 ? 'Trusted colleague' : meetings + help >= 3 ? 'Working together' : 'Getting acquainted';
  const notes = [meetings && `${meetings} ${meetings === 1 ? 'meeting' : 'meetings'}`, help && `${help} ${help === 1 ? 'favour' : 'favours'}`].filter(Boolean);
  return [title, ...notes].join(' · ');
}

export function projectWaterfrontLife(state, storyActivity = () => []) {
  if (!state) return null;
  return {
    updated_at: state.updated_at,
    leaders: Object.fromEntries(LEADER_IDS.map(id => {
      const { job, job_started_at, timeline, relationships } = state.leaders[id];
      const point = waterfrontWorksite(job.location);
      const connections = Object.entries(relationships).sort((a, b) => b[1].last_period - a[1].last_period || a[0].localeCompare(b[0]));
      return [id, {
        job: { ...job, ...(point && { point, started_at: job_started_at ?? state.updated_at }) },
        timeline: [...timeline, ...storyActivity(id)].sort((left, right) => right.at.localeCompare(left.at))
          .slice(0, PUBLIC_MEMORY_LIMIT).map(event => ({ ...event })),
        relationships: connections.map(([other, relationship]) => ({ id: other, label: relationshipLabel(relationship) })),
      }];
    })),
  };
}

function canPlanWork(person, period) {
  return person?.job.phase === 'Working' && person.planned_period !== period;
}

export function waterfrontPlanOptions(state, npc) {
  if (!state || !Object.hasOwn(LEADERS, npc)) return [];
  const person = state.leaders[npc];
  const options = [{ id: 'continue', label: 'Continue the current routine' }];
  if (!canPlanWork(person, state.period)) return options;
  options.push({ id: 'extra-work', label: SHIFTS[npc].extra[0] });
  for (const id of Object.keys(person.relationships)) {
    if (canPlanWork(state.leaders[id], state.period)) {
      options.push({ id: `help:${id}`, label: `Help ${LEADERS[id].character} with their current work` });
    }
  }
  return options;
}

export function applyWaterfrontPlan(state, npc, choiceId, nowMs) {
  if (choiceId === 'continue' || !waterfrontPlanOptions(state, npc).some(option => option.id === choiceId) ||
      Math.floor(nowMs / PERIOD_MS) !== state.period) return state;

  const at = new Date(nowMs).toISOString();
  const leaders = { ...state.leaders };
  const person = { ...leaders[npc], planned_period: state.period };
  if (choiceId === 'extra-work') {
    const [title, location] = SHIFTS[npc].extra;
    leaders[npc] = remember({ ...person, job: job(title, 'Working', location), job_started_at: at }, at, `${title} · ${location}.`);
  } else {
    const peer = choiceId.slice('help:'.length);
    const other = leaders[peer];
    const name = LEADERS[peer].character;
    const help = job(`Help ${name}`, 'Helping', other.job.location);
    leaders[npc] = remember({ ...relate(person, peer, state.period, 'help'), job: help, job_started_at: at }, at,
      `Helped ${name} at ${help.location}.`);
    leaders[peer] = remember(relate(other, npc, state.period, 'help'), at,
      `${LEADERS[npc].character} helped with the work at ${help.location}.`);
  }
  return { ...state, updated_at: at, leaders };
}

export function waterfrontNextPlanner(state, nowMs) {
  if (!state || !Number.isFinite(nowMs) || state.period !== Math.floor(nowMs / PERIOD_MS)) return null;
  const hour = Math.floor(nowMs / (60 * 60 * 1000));
  const index = Math.floor((nowMs % (60 * 60 * 1000)) * LEADER_IDS.length / (60 * 60 * 1000));
  return { npc: LEADER_IDS[index], slot: hour * LEADER_IDS.length + index };
}
