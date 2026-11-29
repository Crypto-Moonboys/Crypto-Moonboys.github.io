/* My Moonboy PR3 (#1552). Private, read-only client of POST /player/action-plan.
 * No private plan is stored in localStorage, public globals, URLs, or analytics.
 * A task link NEVER invokes a game mutation, award or claim endpoint. */
(function () {
  'use strict';

  const root = document.getElementById('my-moonboy');
  if (!root) return;

  const byId = id => document.getElementById(id);
  const gatePanel = byId('mm-gate');
  const privatePanel = byId('mm-private');
  const tabs = Array.from(root.querySelectorAll('[data-mm-tab]'));
  const TABS = new Set(tabs.map(button => button.dataset.mmTab));
  const READY = new Set(['ready', 'active', 'claim_ready']);
  const DONE = new Set(['complete', 'claimed']);
  // The Mission Guide owns the same verified-completion rule used by its
  // checklist. Never infer a tick from client mirrors or status strings alone.
  function verifiedDone(task) {
    return window.MOONBOYS_MISSION_GUIDE?.verifiedDone?.(task) === true;
  }
  const FAILURE = new Set(['query_failed', 'migration_pending', 'unavailable']);
  const PERIOD_WEEKLY = new Set(['faction_week', 'pet_journey_week']);
  const PERIOD_LONG = new Set(['once', 'permanent', 'pet_age', 'season_lock', 'faction_season', 'utc_competition']);
  const REFRESH_EVENTS = [
    'moonboys:sync-state', 'moonboys:score-updated',
    'moonboys:faction-status', 'moonboys:faction-boost',
    'moonboys:wtf-event-checkin', 'moonboys:wtf-event-complete',
    'moonboys:wiki-mission-complete', 'moonboys:wiki-mission-completed',
    'moonboys:roguelite-options-unlocked', 'battle-chamber:activity-ready',
    'moonpet:action-accepted', 'moonboys:pet-changed',
    'moonboys:player-action-accepted', 'moonboys:player-reconcile-needed',
  ];
  const REQUEST_TIMEOUT_MS = 12500;
  const STALE_AFTER_MS = 45000;
  const VISIBLE_POLL_MS = 120000;
  const PAGE_SIZE = 100;

  // In-memory private state only. Every identity transition increments epoch,
  // aborts old network requests and hides previous-owner DOM immediately.
  const state = {
    epoch: 0, plan: null, tasks: [], nextCursor: null, ownerKey: null,
    requestKey: null, pending: null, paging: null, pagingController: null, controllers: new Set(),
    lastSuccess: 0, lastFailure: null, stale: false, missedXpGeneration: 0, battleController: null,
    serverTime: NaN, clockStart: 0, tab: 'now', status: 'all', search: '',
    refreshTimer: 0, petFilterRef: null, lastUtcDay: new Date().toISOString().slice(0, 10),
    offline: typeof navigator !== 'undefined' && navigator.onLine === false,
  };

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, character => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[character]));
  }

  function getIdentity() { return window.MOONBOYS_IDENTITY || null; }
  function identityKey() {
    const identity = getIdentity();
    if (!identity || typeof identity.isTelegramLinked !== 'function' ||
      !identity.isTelegramLinked() || typeof identity.getTelegramId !== 'function') return null;
    const id = identity.getTelegramId();
    return id == null || id === '' ? null : String(id);
  }

  function getApiBase() {
    const config = window.MOONBOYS_API || {};
    const base = typeof config.getApiBase === 'function'
      ? config.getApiBase({ mode: 'write' }) : config.BASE_URL;
    if (!base || !/^https?:\/\//i.test(String(base))) return null;
    try {
      const url = new URL(String(base));
      return /^https?:$/.test(url.protocol) && !url.username && !url.password
        && !url.search && !url.hash
        ? url.href.replace(/\/+$/u, '') : null;
    } catch (_) { return null; }
  }

  function safeDestination(task) {
    const raw = task && task.destination && task.destination.path;
    if (typeof raw !== 'string' || !raw.startsWith('/') ||
      raw.startsWith('//') || raw.includes('\\')) return null;
    try {
      const parsed = new URL(raw, window.location.origin);
      const forbidden = ['telegram_auth', 'auth_evidence', 'telegram_id', 'pet_id', 'token'];
      if (parsed.origin !== window.location.origin || parsed.username || parsed.password ||
        forbidden.some(key => parsed.searchParams.has(key))) return null;
      return parsed.pathname + parsed.search + parsed.hash;
    } catch (_) { return null; }
  }

  function formatName(value) {
    return String(value == null ? '' : value).replace(/[_-]+/g, ' ').trim();
  }

  function niceCount(value) {
    return Number.isFinite(Number(value)) && value !== null
      ? String(Math.max(0, Math.floor(Number(value)))) : '—';
  }

  function sourceTime(value) {
    const ms = Date.parse(String(value || ''));
    if (!Number.isFinite(ms)) return 'Source time unavailable';
    const date = new Date(ms);
    const local = new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium', timeStyle: 'short',
    }).format(date);
    const utc = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).format(date);
    return local + ' (local) · ' + utc + ' UTC';
  }

  function serverNow() {
    if (!Number.isFinite(state.serverTime)) return NaN;
    const elapsed = typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? Math.max(0, performance.now() - state.clockStart) : 0;
    return state.serverTime + elapsed;
  }

  function remainingText(iso) {
    const until = Date.parse(String(iso || ''));
    const now = serverNow();
    if (!Number.isFinite(now) || !Number.isFinite(until)) return 'Refresh for current time';
    const ms = until - now;
    if (ms <= 0) return 'Boundary reached — refresh for source-confirmed status';
    const mins = Math.ceil(ms / 60000);
    if (mins < 60) return 'In ' + mins + ' min (server clock)';
    const hours = Math.floor(mins / 60);
    const remainder = mins % 60;
    if (hours < 48) return 'In ' + hours + 'h ' + remainder + 'm (server clock)';
    return 'In ' + Math.ceil(mins / 1440) + ' days (server clock)';
  }

  function timedMarkup(label, iso) {
    if (!iso) return '<p><strong>' + esc(label) + ':</strong> No recorded expiry / long-term</p>';
    if (!Number.isFinite(Date.parse(iso))) return '<p class="mm-source-warning">Source time unavailable — refresh</p>';
    return '<p><strong>' + esc(label) + ':</strong> ' + esc(sourceTime(iso)) +
      ' <span class="mm-muted" data-mm-until="' + esc(iso) + '"></span></p>';
  }

  function timeStatus(task) {
    let times = '';
    if (task.expires_at) times += timedMarkup('Expires / window ends', task.expires_at);
    else times += '<p><strong>Deadline:</strong> No recorded expiry / long-term</p>';
    if (task.available_at && task.status === 'waiting')
      times += timedMarkup('Scheduled from', task.available_at);
    if (task.next_ready_at && !READY.has(task.status))
      times += timedMarkup('Source next-ready estimate', task.next_ready_at);
    return times;
  }

  function rewardLabel(task) {
    const evidence = task.reward || {};
    if (evidence.confirmed !== true || !Array.isArray(evidence.items) || !evidence.items.length)
      return 'Reward: not confirmed by this source';
    const parts = evidence.items.map(item => {
      const amount = item.amount == null ? 'Amount not supplied' : niceCount(item.amount);
      return amount + ' ' + formatName(item.unit || item.type || 'units');
    });
    return 'Source reward: ' + parts.join(' · ');
  }

  function costLabel(task) {
    const items = task.cost && Array.isArray(task.cost.items) ? task.cost.items : [];
    if (!items.length) return 'Cost: not specified in this projection';
    return 'Source cost: ' + items.map(item =>
      niceCount(item.amount) + ' ' + formatName(item.unit || item.type || 'units')).join(' · ');
  }

  function progressMarkup(task) {
    const p = task.progress || {};
    const current = p.current == null || !Number.isFinite(Number(p.current)) ? null : Number(p.current);
    const target = p.target == null || !Number.isFinite(Number(p.target)) ? null : Number(p.target);
    const unit = formatName(p.unit || 'actions');
    if (current == null && target == null) return '<p>Progress: source has not supplied a measure</p>';
    const visible = (current == null ? '?' : niceCount(current)) + (target == null ? '' : ' / ' + niceCount(target)) + ' ' + unit;
    return '<p><strong>Progress:</strong> ' + esc(visible) + '</p>' +
      (target > 0 && current != null
        ? '<progress value="' + esc(Math.max(0, Math.min(target, current))) +
          '" max="' + esc(target) + '" aria-label="' + esc('Progress: ' + visible) + '"></progress>'
        : '');
  }

  function evidenceLabel(task) {
    const kind = task.evidence && task.evidence.kind;
    const health = task.source_health;
    if (FAILURE.has(health) || task.status === 'sync_unavailable') return 'Source unavailable — not verified';
    if (health === 'preview' || kind === 'client_mirror' ||
      kind === 'schedule_preview' || kind === 'advisory' || task.status === 'preview')
      return 'Advisory / preview only';
    if (kind === 'server_receipt' && task.evidence.verified_completion === true)
      return 'Accepted server receipt';
    if (kind === 'server_receipt') return 'Receipt-based source; not yet complete';
    if (kind === 'server_projection') return 'Read-only server projection';
    return 'Verification not supplied';
  }

  function taskActionable(task) {
    if (!task || !READY.has(task.status) || task.blocking_reason_code) return false;
    const evidence = task.evidence && task.evidence.kind;
    if (evidence !== 'server_projection' && evidence !== 'server_receipt') return false;
    return task.source_health === 'live' ||
      task.source_health === 'live_empty' &&
      (task.source_key === 'onboarding.faction' || task.source_key === 'telegram.daily-claim');
  }

  function petDirectory() {
    const directory = new Map();
    const roster = state.plan && state.plan.owner && state.plan.owner.pets;
    const rosterKnown = Array.isArray(roster);
    (rosterKnown ? roster : []).forEach((pet, index) => {
      const ref = String(pet.pet_ref || '');
      if (!/^pap_[a-f0-9]{24}$/u.test(ref)) return;
      const number = pet.slot_number == null ? NaN : Number(pet.slot_number);
      const slot = Number.isSafeInteger(number) && number > 0 ? number : null;
      // Do not silently turn missing permanent slot authority into a
      // plausible number from the array index or season-local ordering.
      const label = slot === null
        ? 'MoonPet (permanent slot unknown, roster entry ' + (index + 1) + ')'
        : 'MoonPet slot ' + slot;
      directory.set(ref, { pet, label, membership: 'active' });
    });
    // Preserve original earning pet identity without leaking the opaque ref
    // or claiming that it is archived when the live roster could not be read.
    const others = state.tasks.concat(state.plan && Array.isArray(state.plan.top_actions)
      ? state.plan.top_actions : []);
    others.forEach(task => {
      const ref = String(task && task.source_pet_ref || '');
      if (!/^pap_[a-f0-9]{24}$/u.test(ref) || directory.has(ref)) return;
      // Saved daily 7/7 bonuses are account-scoped for claim authority, but
      // still carry the original earning-pet reference. Do not discard it
      // simply because owner_scope === 'account'.
      const originalEarner = task.owner_scope === 'original_pet' ||
        task.source_key === 'moonpet.seven-of-seven-claim';
      const number = directory.size + 1;
      const title = originalEarner
        ? 'Original-earning MoonPet ' + number : 'Source MoonPet ' + number;
      directory.set(ref, { pet: null,
        label: title + (rosterKnown ? ' (not in active roster)' : ' (membership unknown)'),
        membership: rosterKnown ? 'not_active' : 'unknown' });
    });
    return directory;
  }

  function petScopeLabel(task, directory) {
    if (!task || !/^pap_[a-f0-9]{24}$/u.test(String(task.source_pet_ref || ''))) return null;
    const entry = directory.get(String(task.source_pet_ref));
    const originalEarner = task.owner_scope === 'original_pet' ||
      task.source_key === 'moonpet.seven-of-seven-claim';
    const category = originalEarner ? 'Original earning MoonPet' : 'MoonPet';
    return category + ': ' + (entry ? entry.label : 'source attribution unavailable');
  }

  function journeyProgress(sourceKey, task) {
    const health = state.plan.source_status[sourceKey]?.state;
    if (FAILURE.has(health) || health === 'preview' || FAILURE.has(task?.source_health) ||
      task?.source_health === 'preview' || task?.status === 'sync_unavailable' || task?.status === 'preview')
      return 'Progress unavailable';
    if (!task) return state.nextCursor ? 'Load more verified tasks to check progress' : 'Progress unavailable';
    const progress = task.progress || {};
    const { current, target } = progress;
    if (current == null && Number.isFinite(target)) return 'Progress unavailable';
    if (Number.isFinite(current) && Number.isFinite(target) && target > 0) {
      const unit = progress.unit === 'source_flags' ? 'completion conditions' : formatName(progress.unit || 'objectives');
      return niceCount(current) + '/' + niceCount(target) + ' ' + unit;
    }
    return formatName(task.status || 'sync unavailable');
  }

  function renderJourneySummary(directory) {
    const container = byId('mm-journey');
    const roster = state.plan && state.plan.owner && state.plan.owner.pets;
    const selected = Array.isArray(roster) ? roster.find(pet => pet && pet.selected) : null;
    const ref = String(selected && selected.pet_ref || '');
    if (!selected || !directory.has(ref)) {
      container.innerHTML = '<p class="mm-empty">Selected MoonPet journey unavailable. Open MoonPet to select or restore a pet.</p>';
      return;
    }
    const all = state.tasks.concat(Array.isArray(state.plan.top_actions) ? state.plan.top_actions : []);
    const own = all.filter(task => task && task.source_pet_ref === ref);
    const progressForPet = key => journeyProgress(key, own.find(task => task.source_key === key));
    const next = state.stale || state.offline ? null : (state.plan.top_actions || []).find(task =>
      task && task.source_pet_ref === ref && String(task.source_key || '').startsWith('moonpet.') && taskActionable(task));
    const claims = state.stale || state.offline ? 0 : state.tasks.filter(task =>
      task && String(task.source_key || '').startsWith('moonpet.') &&
      task.status === 'claim_ready' && taskActionable(task)).length;
    const missionsKey = 'moonpet.daily-seven-missions';
    const missions = all.find(task => task && task.source_key === missionsKey &&
      task.owner_scope === 'account' && task.progress?.unit === 'source_flags');
    const egg = (selected.lifecycle_phase || selected.life_stage) === 'egg';
    const finalEvolution = Number(selected.evolution_stage) >= 5;
    const dailyProgress = egg ? 'Hatch required' : progressForPet('moonpet.daily-journey');
    const weeklyProgress = egg ? 'Hatch required' : progressForPet('moonpet.weekly-journey');
    const today = 'Journey ' + dailyProgress + ' · Missions ' + journeyProgress(missionsKey, missions);
    const claimsBounded = state.nextCursor || Object.entries(state.plan.source_status).some(([key, source]) =>
      key.startsWith('moonpet.') && source?.partial === true);
    const claimSummary = claims + ' verified MoonPet claim' + (claims === 1 ? '' : 's') + ' ready' +
      (claimsBounded ? ' in loaded results' : '');
    const current = !state.stale && !state.offline;
    const rows = [
      ['NOW', !current ? 'Refresh required before trusting readiness' : next ? next.title : 'No selected-pet action currently prioritised',
        current ? claimSummary : 'Current claim readiness is hidden'],
      ['TODAY', today, current ? 'Daily progress comes from accepted server evidence' : 'Last-confirmed progress only'],
      ['THIS WEEK', weeklyProgress, current ? 'This pet’s own Journey week' : 'Last-confirmed progress only'],
      [finalEvolution ? 'FINAL EVOLUTION' : 'NEXT EVOLUTION', progressForPet('moonpet.evolution'), current
        ? finalEvolution ? 'Final evolution complete; lifetime progression continues' : 'Open the game for exact blockers and material requirements'
        : finalEvolution ? 'Last-confirmed final evolution state' : 'Refresh before relying on blockers'],
      ['LIFETIME', 'Level ' + niceCount(selected.level) + ' · ' + niceCount(selected.pet_xp) + ' Pet XP', current ? 'Permanent progress continues across competition periods' : 'Last-confirmed progress only'],
    ];
    container.innerHTML = rows.map(row => '<div class="mm-journey-row"><strong>' + esc(row[0]) + '</strong><span>' +
      esc(row[1]) + '<small>' + esc(row[2]) + '</small></span></div>').join('');
  }

  function taskMarkup(task, compact, directory = petDirectory()) {
    const action = safeDestination(task);
    const status = String(task.status || 'sync_unavailable');
    const reason = task.blocking_reason_code
      ? '<p class="mm-source-warning"><strong>Reason:</strong> ' + esc(formatName(task.blocking_reason_code)) + '</p>' : '';
    const period = task.period && task.period.key
      ? ' · ' + formatName(task.period.kind) + ': ' + String(task.period.key)
      : task.period && task.period.kind ? ' · ' + formatName(task.period.kind) : '';
    const sourceState = String(task.source_health || 'unavailable');
    const scopeLabel = petScopeLabel(task, directory);
    const unavailable = FAILURE.has(sourceState) || status === 'sync_unavailable' ||
      sourceState === 'preview' || status === 'preview';
    const completed = !state.stale && !state.offline && verifiedDone(task);
    const tag = completed ? ' mm-tag--completed' :
      !state.stale && !state.offline && taskActionable(task) ? ' mm-tag--action' :
      state.stale || state.offline || unavailable ? ' mm-tag--unknown' : '';
    const readiness = state.stale || state.offline
      ? 'Saved at last successful sync; refresh required'
      : completed ? '✅ Completed' : formatName(status);
    const open = action
      ? '<a class="mm-button" href="' + esc(action) + '" aria-label="' +
        esc('Open source for ' + (task.title || 'task') +
          (scopeLabel ? ' — ' + scopeLabel : '')) + '">OPEN TASK</a>'
      : '<p class="mm-source-warning">Verified destination unavailable — cannot open task</p>';
    return '<article class="mm-task">' +
      '<div class="mm-task-tags"><span class="mm-tag' + tag + '">' + esc(readiness) + '</span>' +
      '<span class="mm-tag">' + esc(task.source_key || 'unknown source') + '</span>' +
      '<span class="mm-tag">' + esc(sourceState) + '</span>' +
      (task.optional ? '<span class="mm-tag">Optional</span>' : '') +
      '</div><h3>' + esc(task.title || 'Unknown task') + '</h3>' +
      (scopeLabel ? '<p class="mm-task-scope"><strong>' + esc(scopeLabel) +
        '</strong> · Open Task navigates only; confirm the original pet inside the game.</p>' : '') +
      '<p class="mm-task-why"><strong>Why:</strong> ' + esc(task.why || 'No reason supplied') + '</p>' +
      (compact ? '' : '<p><strong>What:</strong> ' + esc(task.what || task.description || 'Open the original source') + '</p>') +
      progressMarkup(task) +
      '<p>' + esc(rewardLabel(task)) + '</p>' +
      (compact ? '' : '<p>' + esc(costLabel(task)) + '</p>') +
      timeStatus(task) + reason +
      '<p><strong>Evidence:</strong> ' + esc(evidenceLabel(task)) + esc(period) + '</p>' +
      open + '</article>';
  }

  function sourceWarnings(plan) {
    const health = plan.source_status || {};
    const failed = Object.entries(health).filter(([, status]) => FAILURE.has(status && status.state));
    if (!failed.length) return '';
    return String(failed.length) + ' source(s) unavailable. Missing evidence is not completion; retry to reconcile.';
  }

  function setSync(message, status) {
    const element = byId('mm-sync');
    element.textContent = message;
    element.dataset.state = status || 'ok';
  }

  function showGate(title, description) {
    byId('mm-gate-title').textContent = title;
    byId('mm-gate-description').textContent = description;
    gatePanel.hidden = false;
    privatePanel.hidden = true;
  }

  function cancelPagination() {
    if (state.pagingController) {
      state.pagingController.abort();
      state.controllers.delete(state.pagingController);
    }
    state.pagingController = null;
    state.paging = null;
    // A new account or first-page snapshot must not inherit the previous
    // request's disabled Load more control, even if its finally runs later.
    byId('mm-load-more').disabled = false;
  }

  let bugRequestId;
  let bugReportController;
  let bugPagePrefillApplied = false;

  function resetBugReport() {
    bugReportController?.abort();
    bugReportController = null;
    bugRequestId = undefined;
    bugPagePrefillApplied = false;
    byId('mm-bug-form')?.reset();
    if (byId('mm-bug-report')) byId('mm-bug-report').open = false;
    if (byId('mm-bug-status')) byId('mm-bug-status').textContent = '';
    const submit = byId('mm-bug-form')?.querySelector('button[type="submit"]');
    if (submit) submit.disabled = false;
  }

  function requestedBugPage() {
    const value = new URLSearchParams(window.location.search).get('bug_page') || '';
    return /^\\/wiki\\/[a-z0-9]+(?:-[a-z0-9]+)*\\.html$/.test(value) ? value : '';
  }

  function openRequestedBugReport() {
    if (bugPagePrefillApplied || privatePanel.hidden) return;
    const page = requestedBugPage();
    if (!page) return;
    const field = byId('mm-bug-page');
    const details = byId('mm-bug-report');
    if (!field || !details) return;
    field.value = page;
    details.open = true;
    bugPagePrefillApplied = true;
    if (window.location.hash === '#mm-bug-report') {
      details.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  }

  async function submitBugReport(event) {
    event.preventDefault();
    const owner = identityKey();
    if (!owner || privatePanel.hidden || bugReportController) return;
    const form = event.currentTarget;
    const submit = form.querySelector('button[type="submit"]');
    const status = byId('mm-bug-status');
    const page = byId('mm-bug-page').value.trim();
    const details = byId('mm-bug-details').value.trim();
    const controller = new AbortController();
    bugReportController = controller;
    const isCurrent = () => bugReportController === controller && identityKey() === owner;
    submit.disabled = true;
    status.textContent = 'Sending report…';
    const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const base = getApiBase();
      const auth = await getFreshAuth();
      if (!isCurrent()) return;
      if (!base || !auth || String(auth.id) !== owner) {
        status.textContent = 'Reconnect your Telegram account and try again.';
        return;
      }
      bugRequestId ||= crypto.randomUUID();
      const response = await fetch(base + '/support/bug-report', {
        method: 'POST', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({ telegram_auth: auth, page, details, request_id: bugRequestId }),
      });
      const result = await response.json();
      if (!isCurrent()) return;
      if (response.ok && Number.isInteger(result.case_id)) {
        form.reset();
        bugRequestId = undefined;
        status.textContent = 'Case #' + result.case_id + ' submitted. Check Telegram for updates.';
      } else {
        status.textContent = result.error === 'invalid_page' ? 'Enter a cryptomoonboys.com page link or path.'
          : result.error === 'bug_reporting_blocked' ? 'Bug reporting is paused. Open GKniftyHEADS in Telegram and DM the admin to request an unblock.'
          : response.status === 429 ? 'Wait a minute before sending another report.'
          : response.status === 401 || response.status === 403 ? 'Reconnect your Telegram account and try again.'
          : 'Could not submit your report. Try again.';
      }
    } catch (_) {
      if (isCurrent()) status.textContent = 'Could not confirm submission. Try again.';
    } finally {
      window.clearTimeout(timer);
      if (bugReportController === controller) {
        bugReportController = null;
        submit.disabled = false;
      }
    }
  }

  function clearPrivate(title, description) {
    resetBugReport();
    state.epoch++;
    cancelPagination();
    state.controllers.forEach(controller => controller.abort());
    state.controllers.clear();
    state.pending = null;
    state.plan = null;
    state.petFilterRef = null;
    // Search is owner-private UI state: neither its in-memory query nor the
    // input value may survive logout, account changes or session expiry.
    state.search = '';
    byId('mm-search').value = '';
    state.tasks = [];
    state.nextCursor = null;
    state.ownerKey = null;
    state.requestKey = null;
    state.lastFailure = null;
    state.lastSuccess = 0;
    state.stale = false;
    state.missedXpGeneration++;
    state.serverTime = NaN;
    byId('mm-next').replaceChildren();
    byId('mm-results').replaceChildren();
    byId('mm-pets').replaceChildren();
    byId('mm-journey').replaceChildren();
    // Checklist includes private task titles and status: purge with the other
    // owner-specific DOM synchronously on logout or identity transition.
    byId('mm-checklist').replaceChildren();
    byId('mm-pet-filter').hidden = true;
    byId('mm-pet-filter-label').textContent = '';
    ['mm-ready-count','mm-claim-count','mm-today-count','mm-done-count',
      'mm-unavailable-count'].forEach(id => { byId(id).textContent = '—'; });
    byId('mm-player-name').textContent = 'Linked Moonboy';
    byId('mm-link-state').textContent = 'Telegram credential required';
    byId('mm-arcade-xp').textContent = 'Not confirmed';
    byId('mm-community-xp').textContent = 'Not confirmed';
    for (const id of ['mm-arcade-earned','mm-arcade-spent','mm-blocktopia-xp',
      'mm-blocktopia-gems','mm-faction-xp','mm-wiki-today'])
      byId(id).textContent = 'Not confirmed';
    for (const id of ['mm-arcade-spendable','mm-moon-gold','mm-moon-crystals','mm-style-tokens'])
      byId(id).textContent = 'Not confirmed';
    byId('mm-pet-xp').textContent = 'Not confirmed';
    byId('mm-clout').textContent = 'Not confirmed';
    byId('mm-missed-xp').textContent = 'Not confirmed';
    byId('mm-battle-day').value = '';
    clearBattleHistory('Sign in to view your Battle Chamber checklist.');
    byId('mm-faction').textContent = 'Faction: sign in to view';
    byId('mm-sync').textContent = 'No verified plan loaded.';
    byId('mm-page-count').textContent = '0 tasks loaded';
    byId('mm-ledger-note').textContent = 'Sign in to view the source ledger.';
    byId('mm-claims-badge').hidden = true;
    byId('mm-claims-badge').textContent = '';
    showGate(title || 'Log in to My Moonboy',
      description || 'Verified Telegram login is required. No private plan is shown to visitors.');
  }

  function isRequestCurrent(epoch, id, day) {
    return epoch === state.epoch && identityKey() === id &&
      new Date().toISOString().slice(0, 10) === day;
  }

  async function getFreshAuth() {
    const identity = getIdentity();
    if (!identity || typeof identity.getFreshTelegramAuth !== 'function') return null;
    return identity.getFreshTelegramAuth();
  }

  async function postPlan(auth, cursor, controller, snapshot, historyDay) {
    const base = getApiBase();
    if (!base) throw new Error('Action-plan API not configured for this website');
    const body = historyDay ? { telegram_auth: auth, view: 'battle-history', day: historyDay }
      : { telegram_auth: auth, view: 'tasks', limit: PAGE_SIZE };
    if (cursor) {
      if (!/^pap2_[a-f0-9]{32}$/u.test(String(snapshot || '')))
        throw new Error('Missing verified pagination snapshot — refresh first page');
      body.cursor = cursor;
      body.snapshot = snapshot;
    }
    const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(base + '/player/action-plan', {
        method: 'POST', mode: 'cors', credentials: 'omit',
        cache: 'no-store', referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body), signal: controller.signal,
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const changed = response.status === 409 && data?.error === 'action_plan_snapshot_changed';
        const failure = new Error(changed
          ? 'The source task order changed; restarting the verified list.'
          : response.status === 401 || response.status === 403
            ? 'Telegram login expired. Log in again.'
            : 'Action-plan source failed (HTTP ' + String(response.status) + ').');
        failure.status = response.status;
        failure.code = changed ? 'action_plan_snapshot_changed' : null;
        throw failure;
      }
      if (historyDay) {
        const history = data?.battle_history;
        if (data?.ok !== true || history?.utc_day !== historyDay ||
          !Array.isArray(history.signals) || !Array.isArray(history.missed) || !history.available)
          throw new Error('Battle Chamber history is unavailable.');
        return history;
      }
      if (!data || data.ok !== true || data.schema_version !== 1 ||
        !/^pap2_[a-f0-9]{32}$/u.test(String(data.snapshot || '')) ||
        !data.owner || data.owner.authenticated !== true ||
        !Array.isArray(data.tasks) || !Array.isArray(data.top_actions) ||
        !data.source_status || !data.pagination)
        throw new Error('Action-plan response schema unavailable');
      return data;
    } finally {
      window.clearTimeout(timer);
    }
  }

  function applyPlan(payload, ownerId, append) {
    if (state.offline) return;
    const previous = append ? state.tasks : [];
    const seen = new Set(previous.map(task => task.task_id));
    const newTasks = payload.tasks.filter(task => task && typeof task.task_id === 'string' && !seen.has(task.task_id));
    state.tasks = previous.concat(newTasks);
    if (append && payload.snapshot !== state.plan?.snapshot) {
      invalidate('server_snapshot_changed');
      return;
    }
    if (!append) {
      state.plan = payload;
      state.lastSuccess = Date.now();
      state.lastFailure = null;
      state.stale = false;
      state.serverTime = Date.parse(payload.generated_at);
      state.clockStart = typeof performance !== 'undefined' && performance.now
        ? performance.now() : 0;
    }
    state.ownerKey = ownerId;
    state.lastUtcDay = String(payload.period && payload.period.utc_day || state.lastUtcDay);
    state.nextCursor = payload.pagination.next_cursor || null;
    const wasHidden = privatePanel.hidden;
    gatePanel.hidden = true;
    privatePanel.hidden = false;
    render();
    openRequestedBugReport();
    if (wasHidden) {
      const section = byId(window.location.hash.slice(1));
      if (section?.parentElement === privatePanel && section.matches('section')) {
        section.scrollIntoView({ block: 'start', behavior: 'instant' });
      }
    }
  }

  async function refresh(options) {
    const opts = options || {};
    if (state.offline) {
      if (state.plan) {
        state.stale = true;
        state.lastFailure = 'Offline. Waiting for a fresh verified read after reconnect.';
        render();
      }
      return;
    }
    const ownerId = identityKey();
    if (!ownerId) {
      clearPrivate('Log in to My Moonboy', 'Connect a verified Telegram account to view your private missions.');
      return;
    }
    const day = new Date().toISOString().slice(0, 10);
    const key = ownerId + ':' + day + ':tasks';
    if (state.ownerKey && state.ownerKey !== ownerId ||
      state.pending && state.requestKey && state.requestKey !== key) {
      clearPrivate('Checking another account', 'Private tasks will reload for the newly verified owner.');
    }
    if (state.pending && state.requestKey === key) return state.pending;
    if (!opts.force && state.plan && !state.stale && state.requestKey === key &&
      Date.now() - state.lastSuccess < STALE_AFTER_MS) return;
    // A new signed first-page read supersedes any older missed-XP result,
    // even when neither the identity nor the task pagination epoch changed.
    const missedGeneration = ++state.missedXpGeneration;
    // A fresh first page owns a new immutable pagination snapshot. Quarantine
    // any old cursor response, even if both snapshots use the same cursor.
    if (state.paging) {
      state.epoch++;
      cancelPagination();
    }
    const epoch = state.epoch;
    // Reserve the key BEFORE awaiting a possibly slow cookie discovery;
    // Retry/focus must join this request rather than start a second response
    // that can replace newer source evidence in the same epoch.
    state.requestKey = key;
    const operation = (async () => {
      let auth;
      try { auth = await getFreshAuth(); }
      catch (_) { auth = null; }
      if (epoch !== state.epoch) return;
      if (!auth || String(auth.id || '') !== ownerId || identityKey() !== ownerId) {
        clearPrivate('Fresh Telegram login required',
          'Your signed credential is missing, expired or belongs to another account. Log in again.');
        return;
      }
      const controller = new AbortController();
      state.controllers.add(controller);
      byId('mm-refresh').disabled = true;
      if (state.plan) {
        state.stale = true;
        setSync('Refreshing saved plan — timestamps and readiness are not yet current.', 'stale');
        render(); // Hide stale Top 3 immediately, never leave old readiness live.
      } else {
        showGate('Retrieving verified missions', 'Reading the authenticated source projection. No gameplay actions are being performed.');
      }
      try {
        const payload = await postPlan(auth, null, controller);
        if (!isRequestCurrent(epoch, ownerId, day)) return;
        applyPlan(payload, ownerId, false);
        if (isRequestCurrent(epoch, ownerId, day) && !state.stale && !state.offline) {
          refreshMissedXp(missedGeneration);
          refreshBattleHistory(auth);
        }
      } catch (error) {
        if (!isRequestCurrent(epoch, ownerId, day)) return;
        if (error && (error.status === 401 || error.status === 403)) {
          clearPrivate('Telegram login expired', 'Log in again to reopen your private missions. Old account data has been cleared.');
        } else if (state.plan) {
          state.lastFailure = error.message || 'Action-plan refresh unavailable';
          state.stale = true;
          render();
        } else {
          showGate('Unable to load private mission plan',
            (error.message || 'The authenticated Worker is unavailable.') + ' Use Telegram login or retry a fresh page load.');
        }
      } finally {
        state.controllers.delete(controller);
        if (epoch === state.epoch) byId('mm-refresh').disabled = false;
      }
    })();
    state.pending = operation;
    try { return await operation; }
    finally { if (state.pending === operation) state.pending = null; }
  }

  async function loadMore() {
    if (state.offline) {
      state.stale = Boolean(state.plan);
      state.lastFailure = 'Offline. Pagination waits for a fresh verified read after reconnect.';
      if (state.plan) render();
      return;
    }
    if (!state.plan || !state.nextCursor || state.paging || state.pending) return;
    const ownerId = identityKey();
    const day = new Date().toISOString().slice(0, 10);
    if (!ownerId || ownerId !== state.ownerKey) {
      clearPrivate('Account changed', 'Log in again to continue private pagination.');
      return;
    }
    const epoch = state.epoch;
    const cursor = state.nextCursor;
    const firstPage = state.plan;
    const operation = (async () => {
      let auth;
      try { auth = await getFreshAuth(); } catch (_) { auth = null; }
      if (epoch !== state.epoch) return;
      if (!auth || String(auth.id || '') !== ownerId) {
        clearPrivate('Fresh Telegram login required', 'Refresh your signed Telegram identity before loading more tasks.');
        return;
      }
      const controller = new AbortController();
      state.controllers.add(controller);
      state.pagingController = controller;
      byId('mm-load-more').disabled = true;
      try {
        const payload = await postPlan(auth, cursor, controller, firstPage.snapshot);
        if (!isRequestCurrent(epoch, ownerId, day) || state.nextCursor !== cursor ||
          state.plan !== firstPage) return;
        // A changed source period must restart the list, never append data
        // from another period or a different authenticated account.
        if (payload.period && payload.period.utc_day !== state.plan.period.utc_day) {
          invalidate('source_period_changed');
          return;
        }
        applyPlan(payload, ownerId, true);
      } catch (error) {
        if (isRequestCurrent(epoch, ownerId, day)) {
          if (error?.code === 'action_plan_snapshot_changed') {
            // A claim/job/event can re-rank tasks across the offset boundary.
            // The only safe recovery is to discard the old list and fetch
            // a new first page, never append mismatched source rows.
            invalidate('server_snapshot_changed');
          } else if (error && (error.status === 401 || error.status === 403)) {
            clearPrivate('Telegram login expired', 'Previous owner data cleared; log in again.');
          } else {
            state.lastFailure = 'More tasks unavailable: ' + (error.message || 'retry');
            render();
          }
        }
      } finally {
        state.controllers.delete(controller);
        if (state.pagingController === controller) state.pagingController = null;
      }
    })();
    state.paging = operation;
    try { return await operation; }
    finally {
      if (state.paging === operation) {
        state.paging = null;
        byId('mm-load-more').disabled = false;
      }
    }
  }

  function isNow(task) { return taskActionable(task) && !state.stale && !state.offline; }
  function matchesTab(task) {
    const key = String(task.source_key || '');
    const period = task.period && task.period.kind || '';
    const status = task.status;
    switch (state.tab) {
      case 'now': return isNow(task);
      case 'today': return (period === 'utc_day' || period === 'event_window') &&
        task.period && state.plan && task.period.key === state.plan.period.utc_day;
      case 'claims': return ['claim_ready', 'claimed'].includes(status) ||
        ['moonpet.claimable-rewards', 'moonpet.seven-of-seven-claim',
          'moonpet.season-tier-claims', 'moonpet.finale-claim'].includes(key);
      case 'moonpet': return key.startsWith('moonpet.');
      case 'faction': return key.startsWith('faction.') || key === 'onboarding.faction';
      case 'games': return key.startsWith('games.') || key.startsWith('arcade.');
      case 'weekly': return PERIOD_WEEKLY.has(period) || (period === 'source_defined' && /^\d{4}-W\d{2}$/u.test(String(task.period.key || '')));
      case 'long-term': return PERIOD_LONG.has(period);
      case 'history': return DONE.has(status) || status === 'expired' || period === 'history';
      default: return false;
    }
  }

  function matchesStatus(task) {
    switch (state.status) {
      case 'actionable': return isNow(task);
      case 'waiting': return task.status === 'waiting' || task.status === 'in_progress';
      case 'blocked': return ['blocked', 'sync_unavailable', 'preview', 'expired'].includes(task.status);
      case 'completed': return verifiedDone(task);
      default: return true;
    }
  }

  function filteredTasks() {
    const search = state.search.trim().toLowerCase();
    return state.tasks.filter(task => matchesTab(task) && matchesStatus(task) &&
      (state.tab !== 'moonpet' || !state.petFilterRef ||
        task.source_pet_ref === state.petFilterRef) &&
      (!search || [task.title, task.source_key, task.why, task.what, task.description]
        .some(value => String(value || '').toLowerCase().includes(search))));
  }

  function renderPets(directory) {
    const container = byId('mm-pets');
    const source = state.plan && state.plan.owner && state.plan.owner.pets;
    const rosterKnown = Array.isArray(source);
    const warning = rosterKnown ? '' :
      '<p class="mm-empty mm-source-warning" role="status">' +
      'Owned MoonPet roster unavailable. Saved source-pet claim evidence below ' +
      'does not establish current slot membership, deletion or archival; retry to verify.' +
      '</p>';
    if (!directory.size) {
      container.innerHTML = warning || '<p class="mm-empty">No active MoonPets reported by the verified roster. ' +
        'Any historic saved claims remain in the Claims tab. Open the game for adoption or restoration.</p>';
      return;
    }
    const cards = Array.from(directory.entries()).map(([ref, entry], index) => {
      const pet = entry.pet;
      const assigned = state.tasks.filter(task => task.source_pet_ref === ref);
      // This is a historical last-confirmed count when state.stale is true.
      // Going offline suppresses current readiness elsewhere; it must not
      // rewrite previously verified history to zero without new source evidence.
      const verifiedAvailable = assigned.filter(taskActionable).length;
      const stage = pet ? formatName(pet.life_stage || 'Not supplied') : null;
      const phase = pet ? formatName(pet.lifecycle_phase || 'Not supplied') : null;
      const level = pet && pet.level != null ? ' · Level ' + niceCount(pet.level) : '';
      const marks = pet ? (pet.selected
        ? '<span class="mm-tag mm-tag--action">Selected in game</span>'
        : '<span class="mm-tag">Owned MoonPet</span>')
        : '<span class="mm-tag mm-tag--unknown">' +
          (entry.membership === 'unknown'
            ? 'Active membership unknown' : 'Not in active roster') + '</span>';
      const info = pet
        ? '<p>Life stage: ' + esc(stage) + esc(level) + '</p>' +
          '<p>Lifecycle phase: ' + esc(phase) + '</p>' +
          '<p>Evolution stage: ' + (pet.evolution_stage == null
            ? 'Not supplied' : esc(niceCount(pet.evolution_stage))) +
          ' · Pet XP: ' + esc(niceCount(pet.pet_xp)) + '</p>' +
          '<p>Species identity is kept hidden until the MoonPet reveal stage.</p>'
        : '<p>Saved task attributed to this original MoonPet. ' +
          (entry.membership === 'unknown'
            ? 'The active roster could not be read; membership cannot be determined.'
            : 'This original earning MoonPet is not present in the verified active roster.') +
          ' No claim or pet switch happens here.</p>';
      const list = assigned.slice(0, 5).map(task =>
        '<li>' + esc(task.title) + ' — ' +
        esc(state.stale || state.offline
          ? 'last confirmed: ' + formatName(task.status)
          : verifiedDone(task) ? '✅ Completed' : formatName(task.status)) +
        '</li>').join('');
      const claimReady = state.stale || state.offline ? 0 : assigned.filter(task =>
        task.status === 'claim_ready' && task.source_health === 'live').length;
      const claimBadge = claimReady
        ? '<span class="mm-pet-claim-badge" aria-label="' + esc(claimReady + ' verified claim' +
          (claimReady === 1 ? '' : 's') + ' ready for ' + entry.label) + '">' +
          esc(claimReady + ' claim' + (claimReady === 1 ? '' : 's') + ' ready') + '</span>' : '';
      const availability = state.stale
        ? '<p class="mm-source-warning">Last-confirmed snapshot only. ' + verifiedAvailable +
          ' formerly actionable item(s); current availability unknown until refresh.</p>'
        : '<p>' + verifiedAvailable + ' source-verified action(s) available at last sync</p>';
      return '<article class="mm-pet"><h3>' + esc(entry.label) + '</h3>' +
        marks + claimBadge + info + '<p>' + assigned.length + ' source task(s)</p>' +
        availability +
        (list ? '<ul>' + list + '</ul>' : '<p>No source tasks currently loaded for this MoonPet.</p>') +
        (assigned.length > 5 ? '<p>+' + (assigned.length - 5) +
          ' more tasks. Filter the MoonPet tab to view them all.</p>' : '') +
        '<button type="button" class="mm-button" data-mm-open-moonpet ' +
          'data-mm-pet-index="' + index + '" aria-label="' +
          esc('View source tasks for ' + entry.label) +
          '">View this MoonPet’s tasks</button></article>';
    }).join('');
    // The warning must remain visible even when source-specific pending
    // original-pet claims are independently verified and rendered below it.
    container.innerHTML = warning + cards;
  }

  // One signed daily-loop singleton owns missed XP. Do not borrow the
  // previous account's cached values or convert missed-count into invented XP.
  // Only a successful signed plan reconciliation schedules this secondary
  // Worker read. Search, status filtering, tab switches and pagination render
  // from state without generating extra requests.
  function clearBattleHistory(message) {
    state.battleController?.abort();
    state.battleController = null;
    byId('mm-battle-day').disabled = true;
    byId('mm-battle-status').textContent = message;
    byId('mm-battle-signals').replaceChildren();
    byId('mm-battle-missed').replaceChildren();
  }

  function battleHistoryItem(title, details) {
    const row = document.createElement('li');
    const heading = document.createElement('strong');
    heading.textContent = title;
    const notes = document.createElement('span');
    notes.textContent = details.filter(Boolean).join(' · ');
    row.append(heading, notes);
    return row;
  }

  function renderBattleHistory(history) {
    const labels = {
      scheduled: 'Scheduled', open: 'Open now', checked_in: 'Checked in · finish the action',
      completed: '✓ Completed', missed: 'Missed', closed: 'Closed · no completion saved',
      unconfirmed: 'Completion unconfirmed',
    };
    const actions = {
      play_any_accepted_arcade_run: 'Submit an accepted Arcade run',
      complete_faction_or_battle_action: 'Complete the qualifying faction or Battle Chamber action',
      score_target_any_game: 'Reach the signal’s score target in an accepted Arcade run',
      choose_and_complete_chaos_path: 'Complete the qualifying Chaos Path or Arcade run',
    };
    const utcTime = value => {
      if (!value) return '';
      const date = value.slice(0, 10);
      return (date === history.utc_day ? '' : date + ' ') + value.slice(11, 16) + ' UTC';
    };
    byId('mm-battle-signals').replaceChildren(...history.signals.map(signal =>
      battleHistoryItem(signal.title || 'Daily WTF Signal', [
        labels[signal.status] || labels.unconfirmed,
        signal.starts_at && signal.ends_at ? utcTime(signal.starts_at) + ' to ' + utcTime(signal.ends_at) : '',
        ['scheduled', 'open', 'checked_in'].includes(signal.status) ? actions[signal.required_action] : '',
        signal.sent_at ? 'Posted to the Telegram group at ' + utcTime(signal.sent_at) : '',
        signal.status === 'completed' ? '5 Grinder Points (30 daily cap)' : '',
        signal.bank_community_xp > 0 ? niceCount(signal.bank_community_xp) + ' Community XP from a signal bank' : '',
        ['missed', 'closed'].includes(signal.status) ? 'Up to 5 missed Grinder Points if eligible' : '',
      ])));
    byId('mm-battle-missed').replaceChildren(...history.missed.map(item =>
      battleHistoryItem(item.title || 'Missed opportunity', [
        item.xp == null ? 'XP value unavailable' : niceCount(item.xp) + ' potential XP',
        item.missed_at ? 'Recorded at ' + utcTime(item.missed_at) : '',
      ])));
    const coverage = [
      !history.available.signals ? 'Saved signal status unavailable.' : '',
      !history.available.delivery ? 'Telegram posting history unavailable.' : '',
      !history.available.bank_rewards ? 'Signal bank XP history unavailable.' : '',
      !history.available.missed ? 'Missed rewards unavailable.'
        : !history.missed.length ? 'No missed rewards recorded for this date.' : '',
    ].filter(Boolean);
    const summary = history.signals.length
      ? history.signals.filter(signal => signal.status === 'completed').length + ' completed · ' +
        history.signals.filter(signal => signal.sent_at).length + ' posted to Telegram'
      : history.available.signals && history.available.delivery ? 'No signal records for this date.' : '';
    byId('mm-battle-status').textContent = [summary, ...coverage].filter(Boolean).join(' ');
  }

  async function refreshBattleHistory(auth) {
    if (!state.plan || state.stale || state.offline) return;
    const ownerId = state.ownerKey;
    const epoch = state.epoch;
    const today = state.plan.period.utc_day;
    const picker = byId('mm-battle-day');
    const wasToday = picker.value === picker.max;
    picker.max = today;
    if (!picker.value || wasToday) picker.value = today;
    const day = picker.value;
    clearBattleHistory('Reading verified signal and reward history…');
    picker.disabled = false;
    const controller = new AbortController();
    state.battleController = controller;
    state.controllers.add(controller);
    const current = () => state.battleController === controller && picker.value === day &&
      isRequestCurrent(epoch, ownerId, today) && !state.stale && !state.offline;
    try {
      const credential = auth || await getFreshAuth();
      if (!current()) return;
      if (!credential || String(credential.id || '') !== ownerId) {
        clearPrivate('Fresh Telegram login required', 'Log in again to view private history.');
        return;
      }
      const result = await postPlan(credential, null, controller, null, day);
      if (current()) renderBattleHistory(result);
    } catch (error) {
      if (!current()) return;
      if (error.status === 401 || error.status === 403) {
        clearPrivate('Telegram login expired', 'Log in again to view private history.');
      } else {
        byId('mm-battle-status').textContent = 'Battle Chamber history is unavailable. Refresh verified tasks to retry.';
      }
    } finally {
      state.controllers.delete(controller);
      if (state.battleController === controller) state.battleController = null;
    }
  }

  function refreshMissedXp(generation) {
    const target = byId('mm-missed-xp');
    if (!target || !state.plan || !identityKey() || state.stale || state.offline) return;
    const ownerId = identityKey();
    const epoch = state.epoch;
    const day = new Date().toISOString().slice(0, 10);
    const issuedAt = Date.now();
    const api = window.MOONBOYS_DAILY_LOOP;
    if (!api || typeof api.refreshAfterInflight !== 'function') {
      target.textContent = 'Source unavailable';
      return;
    }
    target.textContent = 'Checking saved missed XP…';
    const stillCurrent = () => generation === state.missedXpGeneration &&
      isRequestCurrent(epoch, ownerId, day) && Boolean(state.plan) &&
      !privatePanel.hidden && !state.stale && !state.offline;
    // refreshAfterInflight guarantees a new signed network read even if a
    // previous session-wide singleton request is already running. This avoids
    // treating its unbounded same-owner/same-day cache as live.
    Promise.resolve(api.refreshAfterInflight({ force: true })).then(loop => {
      if (!stillCurrent()) return;
      const fetchedAt = Date.parse(loop?.fetched_at || '');
      const missed = loop?.missed_opportunities;
      const source = loop?.source_status?.missed_opportunities?.state;
      const sameOwner = loop?.identity?.linked === true &&
        String(loop.identity.telegram_id || '') === ownerId;
      if (!sameOwner || loop?.fetch_status !== 'ok' ||
          loop?.utc_day !== day || !Number.isFinite(fetchedAt) ||
          fetchedAt < issuedAt - 1000 ||
          !['live', 'live_empty'].includes(source)) {
        target.textContent = 'Not confirmed';
      } else if (missed?.xp_source_status === 'migration_pending') {
        target.textContent = 'Source migration required';
      } else if (missed?.xp_source_status === 'verified' &&
          Number.isSafeInteger(missed.xp_total_all_time) && missed.xp_total_all_time >= 0) {
        target.textContent = String(missed.xp_total_all_time) + ' potential XP missed (not a wallet debit)';
      } else {
        target.textContent = 'XP not supplied by deployed Worker';
      }
    }).catch(() => {
      if (stillCurrent()) target.textContent = 'Source unavailable';
    });
  }

  function renderSummary() {
    const plan = state.plan;
    const owner = plan.owner || {};
    const summary = plan.summary || {};
    const ids = {
      'mm-ready-count': summary.ready_count,
      'mm-claim-count': summary.claims_ready,
      'mm-today-count': summary.eligible_today,
      'mm-done-count': summary.completed_today,
      'mm-unavailable-count': summary.unavailable_sources,
    };
    Object.entries(ids).forEach(([id, value]) => { byId(id).textContent = niceCount(value); });
    const claimsBadge = byId('mm-claims-badge');
    const claimsReady = Number(summary.claims_ready);
    const claimsVerified = !state.stale && !state.offline && Number.isFinite(claimsReady) && claimsReady > 0;
    claimsBadge.hidden = !claimsVerified;
    claimsBadge.textContent = claimsVerified ? String(Math.floor(claimsReady)) : '';
    claimsBadge.setAttribute('aria-label', claimsVerified
      ? Math.floor(claimsReady) + ' Action Plan verified claim' + (Math.floor(claimsReady) === 1 ? '' : 's') + ' ready'
      : 'No current Action Plan verified claim count');
    const identity = getIdentity();
    const displayName = identity && typeof identity.getTelegramName === 'function'
      ? identity.getTelegramName() : null;
    byId('mm-player-name').textContent = displayName || 'Linked Moonboy';
    byId('mm-link-state').textContent = state.stale ? 'Linked · refresh pending' : 'Signed Telegram credential verified';
    byId('mm-arcade-xp').textContent = niceCount(owner.lifetime_arcade_xp) === '—'
      ? 'Not confirmed' : niceCount(owner.lifetime_arcade_xp) + ' Arcade XP';
    // Only fresh owner-scoped wallet records may show numeric balances.
    // Missing profiles/migrations and failed reads must not become zero.
    byId('mm-community-xp').textContent = !state.stale && !state.offline &&
      Number.isSafeInteger(owner.community_xp) && owner.community_xp >= 0
      ? niceCount(owner.community_xp) + ' Community XP' : 'Not confirmed';
    // Read-only progression metrics must be fresh and owner-verified.
    // Different games and wallets are separate units, never additive.
    const current = !state.stale && !state.offline;
    const progression = owner.progression || {};
    for (const [id, value, unit] of [
      ['mm-blocktopia-xp', progression.blocktopia_xp, 'BlockTopia XP'],
      ['mm-blocktopia-gems', progression.blocktopia_gems, 'BlockTopia Gems'],
      ['mm-faction-xp', progression.faction_xp, 'Faction XP'],
      ['mm-wiki-today', owner.wiki_accepted_today, 'accepted Wiki missions'],
    ]) {
      byId(id).textContent = current && Number.isSafeInteger(value) && value >= 0
        ? niceCount(value) + ' ' + unit : 'Not confirmed';
    }
    const economy = owner.economy || {};
    for (const [id, value, health, unit] of [
      ['mm-arcade-spendable', economy.arcade_spendable_xp, economy.arcade_wallet_health, 'Arcade XP'],
      ['mm-arcade-earned', economy.arcade_earned_xp, economy.arcade_wallet_health, 'Arcade XP earned'],
      ['mm-arcade-spent', economy.arcade_spent_xp, economy.arcade_wallet_health, 'Arcade XP spent'],
      ['mm-moon-gold', economy.moon_gold, economy.moonpet_wallet_health, 'Moon Gold'],
      ['mm-moon-crystals', economy.moon_crystals, economy.moonpet_wallet_health, 'Moon Crystals'],
      ['mm-style-tokens', economy.style_tokens, economy.moonpet_wallet_health, 'Style Tokens'],
    ]) {
      byId(id).textContent = !state.stale && !state.offline && health === 'live' &&
        Number.isSafeInteger(value) && value >= 0
        ? niceCount(value) + ' ' + unit : 'Not confirmed';
    }
    const active = Array.isArray(owner.pets) ? owner.pets.find(pet => pet.selected) : null;
    byId('mm-pet-xp').textContent = active && active.pet_xp != null
      ? niceCount(active.pet_xp) + ' Pet XP' : 'Not confirmed';
    const clout = state.tasks.find(task => task.source_key === 'championship.verified-clout');
    byId('mm-clout').textContent = clout && clout.source_health === 'live' &&
      clout.progress && clout.progress.current != null
      ? niceCount(clout.progress.current) + ' (saved source projection; production verification separate)'
      : 'Not confirmed';
    const faction = owner.faction;
    const factionNote = byId('mm-faction');
    if (faction === null || faction === undefined) factionNote.textContent = 'Faction: source unavailable; no membership assumed.';
    else if (!faction.joined) factionNote.textContent = 'Faction: not yet assigned. Choose your faction in Battle Chamber.';
    else factionNote.textContent = 'Faction: ' + (faction.name || 'joined, name not supplied') + '. View faction tasks below.';
    const warnings = sourceWarnings(plan);
    const timestamp = sourceTime(plan.generated_at);
    if (state.offline) setSync('OFFLINE / LAST CONFIRMED ' + timestamp +
      '. Ready/claim badges are hidden until a fresh server read after reconnect.', 'stale');
    else if (state.stale) setSync('STALE / LAST CONFIRMED ' + timestamp +
      '. Server readiness must refresh before trusting a countdown. ' + (state.lastFailure || ''), 'stale');
    else setSync('Last verified read: ' + timestamp + (warnings ? ' · ' + warnings : ''), warnings ? 'error' : 'ok');
  }

  function render() {
    if (!state.plan || !privatePanel || privatePanel.hidden) return;
    renderSummary();
    if (state.stale || state.offline) {
      byId('mm-missed-xp').textContent = 'Previous snapshot only — refresh';
      clearBattleHistory('Refresh verified tasks to see current signal history.');
    }
    const plan = state.plan;
    const directory = petDirectory();
    const top = state.stale ? [] : plan.top_actions.filter(taskActionable).slice(0, 3);
    byId('mm-next-note').textContent = state.stale
      ? 'Refresh verified tasks to see current priorities.'
      : 'Verified actions you can open at their source.';
    byId('mm-next').innerHTML = top.length
      ? top.map(task => taskMarkup(task, true, directory)).join('')
      : '<p class="mm-empty">' + (state.stale
        ? 'Top recommendations temporarily unavailable; refresh verified evidence.'
        : 'No immediately eligible verified actions. Check Today, Claims or source availability.') + '</p>';
    renderJourneySummary(directory);
    renderPets(directory);
    // The immutable guide is public; only this private controller supplies
    // verified owner task rows. Never cache them in a public global or storage.
    window.MOONBOYS_MISSION_GUIDE?.renderChecklist(byId('mm-checklist'), state.tasks, {
      topActions: plan.top_actions,
      stale: state.stale,
      offline: state.offline,
      moreAvailable: Boolean(state.nextCursor),
      // Resolve original/source pets against the signed roster's safe labels,
      // without sending opaque pet IDs into the rendered checklist or a URL.
      petLabel: task => petScopeLabel(task, directory),
    });
    const filterEntry = state.petFilterRef && directory.get(state.petFilterRef);
    const petFilterActive = state.tab === 'moonpet' && Boolean(state.petFilterRef);
    byId('mm-pet-filter').hidden = !petFilterActive;
    byId('mm-pet-filter-label').textContent = petFilterActive
      ? 'Showing only ' + (filterEntry ? filterEntry.label : 'the chosen source MoonPet') + '.'
      : '';
    tabs.forEach(button => {
      const selected = button.dataset.mmTab === state.tab;
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
    });
    const filtered = filteredTasks();
    byId('mm-results').innerHTML = filtered.length
      ? filtered.map(task => taskMarkup(task, false, directory)).join('')
      : '<p class="mm-empty">No tasks match this category and filter in the currently loaded source pages. ' +
        'A missing item does not mean completed.</p>';
    byId('mm-page-count').textContent = state.tasks.length +
      ' tasks loaded · ' + filtered.length + ' shown' + (state.nextCursor ? ' · more available' : '');
    byId('mm-ledger-note').textContent = state.lastFailure
      ? state.lastFailure + ' · Previously loaded tasks remain clearly marked as a past snapshot.'
      : 'Statuses, progress and deadlines come from the signed-in Worker; this page never marks a mission completed.';
    byId('mm-load-more').hidden = !state.nextCursor;
    byId('mm-load-more').disabled = Boolean(state.paging);
    renderCountdowns();
  }

  function renderCountdowns() {
    root.querySelectorAll('[data-mm-until]').forEach(node => {
      node.textContent = state.stale
        ? '· Last-confirmed time only — refresh for current source status'
        : '· ' + remainingText(node.getAttribute('data-mm-until'));
    });
  }

  function selectTab(tab, remember) {
    if (!TABS.has(tab)) return;
    state.tab = tab;
    if (remember) {
      const ledgerAnchor = window.location.hash === '#mm-ledger' ? '#mm-ledger' : '';
      const path = window.location.pathname + '?tab=' + encodeURIComponent(tab) + ledgerAnchor;
      window.history.replaceState(null, '', path);
    }
    render();
  }

  function invalidate(reason) {
    if (!identityKey()) {
      clearPrivate('Telegram login required', 'Sign in to see the private plan.');
      return;
    }
    state.epoch++;
    cancelPagination();
    state.controllers.forEach(controller => controller.abort());
    state.controllers.clear();
    state.pending = null;
    state.lastFailure = null;
    state.stale = Boolean(state.plan);
    if (state.stale) render();
    if (state.offline || document.hidden) return;
    window.clearTimeout(state.refreshTimer);
    state.refreshTimer = window.setTimeout(() => refresh({ force: true }), 650);
  }

  function onIdentityChanged() {
    clearPrivate('Checking verified Telegram account', 'Previous owner data has been removed; refreshing identity.');
    window.clearTimeout(state.refreshTimer);
    state.refreshTimer = window.setTimeout(() => refresh({ force: true }), 0);
  }

  async function initialise() {
    const bugForm = byId('mm-bug-form');
    bugForm?.addEventListener('submit', submitBugReport);
    bugForm?.addEventListener('input', () => { bugRequestId = undefined; });
    root.querySelectorAll('[data-mm-tab]').forEach(button => {
      button.addEventListener('click', () => selectTab(button.dataset.mmTab, true));
      button.addEventListener('keydown', event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const index = tabs.indexOf(button);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
          : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
        selectTab(tabs[next].dataset.mmTab, true);
        tabs[next].focus();
      });
    });
    root.addEventListener('click', event => {
      const button = event.target.closest('[data-mm-open-moonpet]');
      if (!button) return;
      const index = Number(button.getAttribute('data-mm-pet-index'));
      const refs = Array.from(petDirectory().keys());
      if (!Number.isInteger(index) || index < 0 || index >= refs.length) return;
      // Filter only local in-memory opaque refs; never send a pet selector or
      // add any pet ID/ref to the URL or to a gameplay action.
      state.petFilterRef = refs[index];
      state.status = 'all';
      state.search = '';
      byId('mm-search').value = '';
      byId('mm-status-filter').value = 'all';
      selectTab('moonpet', true);
      byId('mm-results').focus();
    });
    byId('mm-clear-pet-filter').addEventListener('click', () => {
      state.petFilterRef = null;
      render();
    });
    byId('mm-status-filter').addEventListener('change', event => {
      state.status = event.target.value;
      render();
    });
    byId('mm-search').addEventListener('input', event => {
      state.search = String(event.target.value || '').slice(0, 180);
      render();
    });
    byId('mm-refresh').addEventListener('click', () => refresh({ force: true }));
    byId('mm-gate-retry').addEventListener('click', async () => {
      const button = byId('mm-gate-retry');
      button.disabled = true;
      const epoch = state.epoch;
      try {
        // Identity can still be unknown after the startup website-session
        // capability/cookie probe failed. Retry that gate FIRST: refresh()
        // deliberately refuses to send anonymous/private API requests.
        if (!identityKey()) await getFreshAuth();
        if (epoch === state.epoch) await refresh({ force: true });
      } catch (_) {
        if (epoch === state.epoch) showGate('Telegram session unavailable',
          'Website-session discovery failed. Retry your account connection.');
      } finally { button.disabled = false; }
    });
    byId('mm-load-more').addEventListener('click', loadMore);
    byId('mm-battle-day').addEventListener('change', () => refreshBattleHistory());
    const hintedTab = new URLSearchParams(window.location.search).get('tab');
    if (TABS.has(hintedTab)) selectTab(hintedTab, false);
    window.addEventListener('moonboys:identity-change', onIdentityChanged);
    window.addEventListener('moonboys:telegram-session', onIdentityChanged);
    window.addEventListener('storage', event => {
      if (/^moonboys_tg_/u.test(String(event.key || ''))) onIdentityChanged();
    });
    REFRESH_EVENTS.forEach(name => window.addEventListener(name, () => invalidate(name)));
    window.addEventListener('offline', () => {
      state.offline = true;
      // Retire every read generation before displaying offline state. A late
      // successful response must never restore readiness while disconnected.
      state.epoch++;
      window.clearTimeout(state.refreshTimer);
      state.refreshTimer = 0;
      cancelPagination();
      state.controllers.forEach(controller => controller.abort());
      state.controllers.clear();
      state.pending = null;
      state.stale = Boolean(state.plan);
      state.lastFailure = 'Offline. Waiting for a fresh verified read after reconnect.';
      byId('mm-refresh').disabled = false;
      if (state.plan) render();
    });
    window.addEventListener('online', () => {
      state.offline = false;
      if (identityKey()) invalidate('network_reconnected');
    });
    window.addEventListener('focus', () => {
      if (!state.offline && (state.stale || Date.now() - state.lastSuccess > STALE_AFTER_MS))
        refresh({ force: true });
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !state.offline &&
        (state.stale || Date.now() - state.lastSuccess > STALE_AFTER_MS))
        refresh({ force: true });
    });
    window.addEventListener('pagehide', () => clearPrivate('Session closed', 'Private data cleared.'));
    window.setInterval(() => {
      if (document.hidden) return;
      const utcDay = new Date().toISOString().slice(0, 10);
      if (state.lastUtcDay !== utcDay) {
        // Initial loading may straddle UTC midnight before state.plan exists.
        // Its old-day response is deliberately discarded by isRequestCurrent();
        // a linked player must still get a new signed request on this tick.
        state.lastUtcDay = utcDay;
        if (identityKey()) invalidate('utc_day_rolled_over');
      } else if (state.plan && Date.now() - state.lastSuccess > VISIBLE_POLL_MS &&
        !state.pending && !state.paging) refresh({ force: true });
      renderCountdowns(); // cosmetic only; never changes availability or reward status.
    }, 30000);
    const identity = getIdentity();
    if (identity && identity.ready && typeof identity.ready.then === 'function')
      await identity.ready.catch(() => null);
    refresh({ force: true });
  }

  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', initialise, { once: true });
  else initialise();
}());
