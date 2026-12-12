import { captureSharedArt, renderSharedArt } from './companion-shared-art.mjs?v=2-waterfront-audit';

const byId = id => document.getElementById('waterfront-companion-' + id);
const profilePanel = byId('profile');
const profileStatus = byId('profile-status');
const skills = byId('skills');
const trust = byId('trust');
const wikiBio = byId('wiki-bio');
const wikiLink = byId('wiki-link');
const wikiArt = byId('wiki-art');
const draft = byId('draft');
const draftText = byId('draft-text');
const draftLink = byId('draft-link');
const share = byId('share');
const explorerShare = byId('share-explorer');
const explorerOption = byId('explorer-option');
const sharedPanel = byId('neighbors');
const sharedStatus = byId('shared-status');
const neighbors = byId('shared-list');
const matches = byId('matches');
const MOVES = { play: ['Wave', 'Hop', 'Spin'], spar: ['Tap', 'Guard', 'Feint'] };

function addButton(parent, text, action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = text;
  button.addEventListener('click', action);
  parent.append(button);
  return button;
}

function labelFaction(faction) {
  return faction ? faction.split('-').map(part => part[0]?.toUpperCase() + part.slice(1)).join(' ') : 'another companion';
}

export function setupCompanionProfile({ account, map, isActive, appearance, canShareArt, canShareExplorer, apply, speak }) {
  let journal;
  let wiki;
  let nearbyNPC;
  let epoch = 0;
  let loaded = false;
  let journalRequested = false;
  let savedRecord = 0;
  let heartbeatPending = false;
  let refreshAfterHeartbeat = false;
  let capturedActor;
  let capturedArt;
  let displayArt = new Map();
  let pending = Promise.resolve();
  let interval;
  let presenceKey = '';
  let matchesKey = '';
  let board = [];
  let matchWrites = 0;
  let serverClock;
  let matchTimer;
  let countdowns = [];
  const moveDrafts = new Map();
  let revision = 0;
  let seen = new Set();
  let waveSeen = new Set();

  const serverNow = () => serverClock
    ? serverClock.seconds + (performance.now() - serverClock.observed) / 1000 : Date.now() / 1000;
  const isOpenMatch = match => ['pending', 'accepted'].includes(match.state);
  const hasActiveMatch = () => isActive() && share.checked && (matchWrites > 0 || board.some(match =>
    isOpenMatch(match) && (!Number.isFinite(match.expires_at) || match.expires_at > serverNow())));
  window.waterfrontSharedMatchActive = hasActiveMatch;

  function renderRelationship() {
    const count = nearbyNPC && journal?.relationships[nearbyNPC.id];
    const value = !journal ? '' : count
      ? nearbyNPC.name + ' remembers ' + count + (count === 1 ? ' shared activity' : ' shared activities') + '.'
      : Object.keys(journal.relationships).length + ' Waterfront relationships';
    if (trust.textContent !== value) trust.textContent = value;
  }

  function renderJournal() {
    skills.textContent = journal
      ? 'Scout ' + journal.skills.scout + ' · Performer ' + journal.skills.performer + ' · Sparring ' + journal.skills.sparring : '';
    renderRelationship();
    draft.hidden = !wiki || !journal?.recent;
    map()?.setJournal(journal);
  }

  function renderWiki() {
    wikiBio.textContent = wiki ? [wiki.name, wiki.bio, wiki.district ? 'Home district: ' + wiki.district : wiki.world].filter(Boolean).join('\n') : '';
    wikiLink.hidden = !wiki;
    if (wiki) wikiLink.href = wiki.url;
    else wikiLink.removeAttribute('href');
    wikiArt.hidden = !wiki;
    draft.hidden = !wiki || !journal?.recent;
  }

  async function loadJournal() {
    if (journalRequested || !isActive()) return;
    journalRequested = true;
    const run = epoch;
    const lastRecord = savedRecord;
    try {
      const response = await account().operation('journal');
      if (run !== epoch || !isActive()) return;
      if (response.journal && lastRecord === savedRecord) {
        journal = response.journal;
        renderJournal();
      }
    } catch {
      if (run === epoch) journalRequested = false;
    }
  }

  async function load() {
    if (loaded || !isActive()) return;
    loaded = true;
    const run = epoch;
    profileStatus.textContent = 'Loading your companion profile…';
    const [publicWiki] = await Promise.allSettled([account().operation('wiki'), loadJournal()]);
    if (run !== epoch || !isActive()) return;
    if (publicWiki.status === 'fulfilled') wiki = publicWiki.value.wiki;
    renderJournal();
    renderWiki();
    if (publicWiki.status === 'rejected') {
      loaded = false;
      profileStatus.textContent = 'Some profile details are unavailable. Close and reopen this section to retry.';
    } else {
      profileStatus.textContent = wiki ? '' : 'A published Community Wiki profile can supply your companion bio and art.';
    }
  }

  async function record(encounter) {
    if (!encounter?.complete || !['task', 'job', 'play', 'spar'].includes(encounter.action) || !isActive()) return;
    const run = epoch;
    try {
      const response = await account().operation('record', { activity: encounter.action, npc: encounter.target.id });
      if (run !== epoch || !isActive() || !response.journal) return;
      const previous = journal;
      savedRecord++;
      journal = response.journal;
      renderJournal();
      if (response.saved) {
        const npc = encounter.target.id;
        const firstRematch = previous && npc === 'leader:2' && encounter.action === 'spar' &&
          !previous.training[npc] && journal.training[npc] > 0;
        const firstJob = previous && ['patrol', 'technician'].includes(encounter.target.role) &&
          !previous.relationships[npc] && journal.relationships[npc] > 0;
        const unlocked = firstRematch || firstJob;
        const guard = () => run === epoch && isActive();
        const fx = window.waterfrontFx;
        if (unlocked) fx?.playUi('bonus', byId('name'), { impact: true, guard });
        else fx?.playUi('score-add', skills.getBoundingClientRect().height ? skills : byId('name'), { guard });
      }
      profileStatus.textContent = response.saved ? 'Milestone saved to your companion profile.' : 'Today’s journal already has credit for this activity, or the daily limit is reached.';
    } catch {
      if (run === epoch && isActive()) profileStatus.textContent = 'The activity finished, but the companion journal could not be saved.';
    }
  }

  // Serialize visibility changes with heartbeats so an older update cannot
  // recreate a presence entry after the player switches sharing off.
  function update(op, payload = {}) {
    const run = epoch;
    const write = revision;
    const changesMatch = ['invite', 'accept', 'moves'].includes(op);
    if (changesMatch) matchWrites++;
    pending = pending.catch(() => {}).then(async () => {
      if (run !== epoch || !isActive() || write !== revision) return;
      try {
        const state = await account().operation(op, { ...payload, known_art: [...displayArt.keys()] });
        if (run !== epoch || write !== revision || !isActive()) return;
        if (!share.checked && sharedPanel.open && (op === 'results' || op === 'unshare')) {
          renderMatches(state);
        } else if (share.checked && op !== 'results') {
          if (op === 'share') sharedStatus.textContent = 'Your selected look is shared.';
          else if (op !== 'unshare') sharedStatus.textContent = op === 'wave' ? 'Wave sent.' : 'Encounter updated.';
          renderShared(state);
          if (['share', 'wave', 'invite', 'accept', 'decline', 'moves'].includes(op)) {
            const clip = op === 'wave' ? 'npc-hello' : op === 'decline' ? 'npc-decline' :
              op === 'invite' ? 'npc-offer' : 'sync-done';
            window.waterfrontFx?.playUi(clip, sharedStatus, { guard: () => write === revision && isActive() });
          }
        }
      } catch {
        if (run === epoch && write === revision && isActive()) {
          sharedStatus.textContent = op === 'results' ? 'Recent results are unavailable. Reopen this section to retry.' :
            'That update is unavailable. Try again with both companions nearby.';
        }
      }
    }).finally(() => {
      if (changesMatch && run === epoch && write === revision) matchWrites--;
    });
    return pending;
  }

  function renderShared(state) {
    const { players = [] } = state;
    const currentArt = new Map();
    const drawn = [];
    for (const player of players) {
      if (player.explorer) {
        drawn.push({ ...player.explorer, id: player.id + ':explorer', look: { type: 'explorer', avatar: player.explorer.avatar } });
      }
      if (!player.art_revision) continue;
      const look = displayArt.get(player.art_revision) ?? renderSharedArt(player.appearance, player.art);
      if (!look) continue;
      currentArt.set(player.art_revision, look);
      drawn.push({ ...player, look });
    }
    displayArt = currentArt;
    map()?.setShared(drawn);
    const visible = players.filter(player => player.nearby || player.waving);
    const waves = new Set(visible.filter(player => player.waving).map(player => player.id));
    const newWave = visible.find(player => player.waving && !waveSeen.has(player.id));
    if (newWave) sharedStatus.textContent = labelFaction(newWave.faction) + ' waved to your companion.';
    waveSeen = waves;
    const nextPresence = JSON.stringify(visible.map(({ id, faction, nearby }) => ({ id, faction, nearby })));
    if (nextPresence !== presenceKey) {
      presenceKey = nextPresence;
      neighbors.replaceChildren();
      for (const player of visible) {
        const row = document.createElement('div');
        row.className = 'companion-actions';
        row.append(labelFaction(player.faction));
        if (player.nearby) {
          addButton(row, 'Wave', () => update('wave', { target: player.id }));
          addButton(row, 'Invite to play', () => update('invite', { target: player.id, game: 'play' }));
          addButton(row, 'Invite to spar', () => update('invite', { target: player.id, game: 'spar' }));
        }
        neighbors.append(row);
      }
    }
    renderMatches(state);
  }

  function updateCountdowns() {
    let ticking = false;
    for (const { row, timer, match } of countdowns) {
      const left = Math.max(0, Math.ceil(match.expires_at - serverNow()));
      row.disabled = left === 0;
      const text = left ? 'Time left ' + Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') :
        match.state === 'pending' ? 'Invitation expired.' : 'Encounter expired.';
      if (timer.textContent !== text) timer.textContent = text;
      if (left) ticking = true;
    }
    if (ticking && !matchTimer) matchTimer = setInterval(updateCountdowns, 1000);
    if (!ticking && matchTimer) {
      clearInterval(matchTimer);
      matchTimer = undefined;
    }
  }

  function renderMatches({ matches: nextBoard = [], server_time: serverTime }) {
    if (Number.isFinite(serverTime)) serverClock = { seconds: serverTime, observed: performance.now() };
    const nextMatches = JSON.stringify(nextBoard);
    board = nextBoard;
    if (nextMatches === matchesKey) {
      updateCountdowns();
      return;
    }
    matchesKey = nextMatches;
    countdowns = [];
    const drafting = new Set(board.filter(match => match.state === 'accepted' && !match.submitted).map(match => match.id));
    for (const id of moveDrafts.keys()) if (!drafting.has(id)) moveDrafts.delete(id);
    matches.replaceChildren();
    for (const match of board) {
      const row = document.createElement('fieldset');
      const title = document.createElement('legend');
      title.textContent = (match.game === 'spar' ? 'Spar with ' : 'Play with ') + labelFaction(match.faction);
      row.append(title);
      if (isOpenMatch(match) && Number.isFinite(match.expires_at)) {
        const timer = document.createElement('p');
        countdowns.push({ row, timer, match });
        row.append(timer);
      }
      const online = match.opponent_online !== false;
      if (isOpenMatch(match) && !online) row.append('Waiting for the other companion to reconnect. ');
      let reveal;
      if (match.state === 'pending' && match.incoming) {
        addButton(row, 'Accept', () => update('accept', { id: match.id })).disabled = !online;
        addButton(row, 'Decline', () => update('decline', { id: match.id }));
      } else if (match.state === 'pending') {
        row.append('Invitation sent. ');
        addButton(row, 'Cancel invite', () => update('decline', { id: match.id }));
      } else if (match.state === 'declined') {
        row.append('Invitation closed.');
      } else if (match.state === 'expired') {
        row.append('This invitation or encounter expired.');
      } else if (match.state === 'accepted' && !match.submitted) {
        const picks = moveDrafts.get(match.id) ?? [0, 0, 0];
        moveDrafts.set(match.id, picks);
        const inputs = Array.from({ length: 3 }, (_, i) => {
          const label = document.createElement('label');
          label.textContent = 'Round ' + (i + 1) + ' ';
          const select = document.createElement('select');
          select.append(...MOVES[match.game].map((move, index) => new Option(move, String(index))));
          select.value = String(picks[i]);
          select.addEventListener('change', () => { picks[i] = Number(select.value); });
          label.append(select);
          row.append(label);
          return select;
        });
        const button = addButton(row, 'Send my three moves', async () => {
          button.disabled = true;
          await update('moves', { id: match.id, moves: inputs.map(el => Number(el.value)) });
          button.disabled = false;
        });
        button.disabled = !online;
      } else if (match.state === 'accepted') {
        row.append('Moves saved. Waiting for the other player.');
      } else if (match.state === 'complete') {
        row.append(match.rounds.map((round, index) =>
          'Round ' + (index + 1) + ' · ' + MOVES[match.game][round.mine] + ' vs ' +
          MOVES[match.game][round.theirs] + ' · ' + round.result).join('\n'));
        if (!seen.has(match.id)) {
          const wins = match.rounds.filter(round => round.result === 'win').length;
          const losses = match.rounds.filter(round => round.result === 'loss').length;
          const fx = window.waterfrontFx;
          reveal = () => fx?.playUi(fx.resultEffect(wins, losses), title, { impact: true });
          speak('Encounter finished. We won ' + wins + ' out of three rounds.');
          seen.add(match.id);
          if (seen.size > 48) seen.delete(seen.values().next().value);
        }
      }
      matches.append(row);
      reveal?.();
    }
    updateCountdowns();
  }

  function heartbeat() {
    if (heartbeatPending || !share.checked || document.hidden || !isActive()) return;
    const actor = appearance();
    if (!actor || actor.id === 'off') return;
    if (capturedActor !== actor) {
      capturedActor = actor;
      try { capturedArt = captureSharedArt(actor); }
      catch { capturedArt = null; }
      if (!capturedArt) {
        sharedStatus.textContent = 'Waiting for the selected artwork. Sharing resumes when it is ready.';
        void update('unshare');
      }
    }
    const snapshot = map()?.snapshot();
    const point = snapshot?.position;
    if (!point || !capturedArt) return;
    const explorer = canShareExplorer() && explorerShare?.checked ? snapshot.explorer : null;
    heartbeatPending = true;
    void update('share', { x: point.x, y: point.y, facing: point.facing, appearance: actor.type, art: capturedArt, ...(explorer ? { explorer } : {}) })
      .finally(() => {
        heartbeatPending = false;
        if (refreshAfterHeartbeat) {
          refreshAfterHeartbeat = false;
          heartbeat();
        }
      });
  }

  function stopSharing(notify) {
    clearInterval(interval);
    interval = undefined;
    revision++;
    matchWrites = 0;
    share.checked = false;
    if (explorerShare) {
      explorerShare.checked = false;
      explorerShare.disabled = true;
    }
    refreshAfterHeartbeat = false;
    capturedActor = capturedArt = null;
    displayArt.clear();
    presenceKey = matchesKey = '';
    board = [];
    countdowns = [];
    serverClock = undefined;
    moveDrafts.clear();
    updateCountdowns();
    waveSeen = new Set();
    sharedStatus.textContent = '';
    neighbors.replaceChildren();
    matches.replaceChildren();
    map()?.setShared([]);
    if (notify && isActive()) void update('unshare');
  }

  share.addEventListener('change', () => {
    if (!share.checked) { stopSharing(true); return; }
    if (!canShareArt()) {
      share.checked = false;
      sharedStatus.textContent = 'Sharing is unavailable. Sync your companion and try again.';
      return;
    }
    if (!appearance() || appearance().id === 'off') {
      share.checked = false;
      sharedStatus.textContent = 'Equip a companion to share it.';
      return;
    }
    sharedStatus.textContent = 'Sharing your selected look…';
    if (explorerShare) explorerShare.disabled = !canShareExplorer();
    revision++;
    if (heartbeatPending) refreshAfterHeartbeat = true;
    else heartbeat();
    if (!heartbeatPending) setTimeout(heartbeat, 250);
    interval = setInterval(heartbeat, 11_000);
  });

  explorerShare?.addEventListener('change', () => {
    if (!share.checked || !canShareExplorer()) return;
    if (heartbeatPending) refreshAfterHeartbeat = true;
    else heartbeat();
  });
  sharedPanel.addEventListener('toggle', () => {
    if (sharedPanel.open && !share.checked && isActive()) void update('results');
  });
  profilePanel.addEventListener('toggle', () => { if (profilePanel.open) void load(); });
  wikiArt.addEventListener('click', async () => {
    if (!wiki || !isActive()) return;
    const run = epoch;
    wikiArt.disabled = true;
    try {
      const result = await account().useWiki(wiki);
      if (run === epoch && isActive()) apply(result);
    } catch (error) {
      if (run === epoch) profileStatus.textContent = error.message;
    } finally { if (run === epoch) wikiArt.disabled = false; }
  });
  draft.addEventListener('click', async () => {
    if (!journal?.recent || !wiki || !isActive()) return;
    const run = epoch;
    draft.disabled = true;
    try {
      const { activity, npc, day } = journal.recent;
      const result = await account().draft('Create a private World page draft about a Waterfront companion milestone. On ' +
        day + ' I completed ' + activity + ' with Waterfront character ' + npc + '. Leave details for me to review.');
      if (run !== epoch || !isActive()) return;
      const target = new URL(result.edit_url);
      if (target.origin !== 'https://github.com') throw new Error('Wiki editor unavailable.');
      draftText.value = result.draft;
      draftText.hidden = draftLink.hidden = false;
      profilePanel.querySelector('label[for="waterfront-companion-draft-text"]').hidden = false;
      draftLink.href = target.href;
    } catch {
      if (run === epoch) profileStatus.textContent = 'The private Wiki draft is unavailable.';
    } finally { if (run === epoch) draft.disabled = false; }
  });

  return { load, record, hasActiveMatch,
    unshareForSandbox() {
      if (share.checked) stopSharing(true);
    },
    target(npc) {
      if (nearbyNPC?.id === npc?.id) return;
      nearbyNPC = npc;
      renderRelationship();
    },
    changed(option) {
      if (explorerOption) explorerOption.hidden = !canShareExplorer();
      if (explorerShare) {
        explorerShare.disabled = !share.checked || !canShareExplorer();
        if (!canShareExplorer()) explorerShare.checked = false;
      }
      if (share.checked && (!option || option.id === 'off' || !canShareArt())) stopSharing(true);
      else if (share.checked) {
        if (heartbeatPending) refreshAfterHeartbeat = true;
        else {
          heartbeat();
          if (!heartbeatPending) requestAnimationFrame(heartbeat);
        }
      }
      void loadJournal();
      if (profilePanel.open) void load();
    },
    reset() {
      epoch++;
      loaded = journalRequested = false;
      journal = wiki = nearbyNPC = null;
      seen = new Set();
      stopSharing(false);
      renderJournal();
      renderWiki();
      profileStatus.textContent = '';
      draft.disabled = wikiArt.disabled = false;
      draftText.hidden = draftLink.hidden = true;
      profilePanel.querySelector('label[for="waterfront-companion-draft-text"]').hidden = true;
      draftText.value = '';
      draftLink.removeAttribute('href');
    },
  };
}
