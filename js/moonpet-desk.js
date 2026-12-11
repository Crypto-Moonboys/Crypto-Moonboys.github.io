(function () {
  'use strict';

  const desk = window.MoonpetDeskSession;
  const navigation = document.getElementById('moonpet-desk-nav');
  if (!desk || !navigation) return;

  const root = document.documentElement;
  const panel = document.getElementById('moonpet-desk-content');
  const heading = document.getElementById('moonpet-desk-heading');
  const notice = document.getElementById('moonpet-desk-notice');
  const items = document.getElementById('moonpet-desk-items');
  const previous = document.getElementById('moonpet-desk-previous');
  const next = document.getElementById('moonpet-desk-next');
  const wikiAsk = document.getElementById('moonpet-desk-wiki-ask');
  const worldSelect = document.getElementById('moonpet-desk-wiki-world');
  const wikiStatus = document.getElementById('moonpet-desk-wiki-status');
  const wikiSources = document.getElementById('moonpet-desk-wiki-sources');
  const draftForm = document.getElementById('moonpet-desk-draft-form');
  const draftPage = document.getElementById('moonpet-desk-draft-page');
  const draftInstruction = document.getElementById('moonpet-desk-draft-instruction');
  const draftStatus = document.getElementById('moonpet-desk-draft-status');
  const draftPreview = document.getElementById('moonpet-desk-draft-preview');
  const draftText = document.getElementById('moonpet-desk-draft-text');
  const draftEditor = document.getElementById('moonpet-desk-draft-editor');
  const draftCopy = document.getElementById('moonpet-desk-draft-copy');

  const screens = {
    today: { title: 'Today', empty: 'There are no recommendations to show right now.' },
    moonpet: { title: 'Moonpet' },
    games: { title: 'Games', empty: 'No game activity is available right now.' },
    wiki: { title: 'Wiki', empty: 'No Wiki shortcuts are available right now.' },
    world: { title: 'My World', empty: 'Your Community Wiki pages will appear here when setup is complete.' },
  };
  const trustedOrigins = new Set([
    window.location.origin, 'https://cryptomoonboys.com', 'https://www.cryptomoonboys.com',
    'https://github.com', 'https://t.me', 'https://waxpblockchain.com',
  ]);
  let screen = 'today';
  let page = 0;
  let session;
  let read;
  let loadWikiIndex;
  let reconcile = 0;
  let asking = false;
  let drafting = false;

  function safeUrl(value) {
    if (typeof value !== 'string' || !value) return '';
    try {
      const url = new URL(value, window.location.origin);
      return trustedOrigins.has(url.origin) && !url.username && !url.password ? url.href : '';
    } catch (_) {
      return '';
    }
  }

  function linkTo(element, url) {
    const href = safeUrl(url);
    element.hidden = !href;
    if (href) element.href = href;
    else element.removeAttribute('href');
  }

  function renderItems(list, rows) {
    list.replaceChildren();
    if (!Array.isArray(rows)) return;
    for (const row of rows.slice(0, 5)) {
      if (!row || typeof row.title !== 'string' || !row.title.trim()) continue;
      const item = document.createElement('li');
      const href = safeUrl(row.url);
      const title = document.createElement(href ? 'a' : 'strong');
      title.textContent = row.title;
      if (href) {
        title.href = href;
        title.target = '_blank';
        title.rel = 'noopener noreferrer';
      }
      item.append(title);
      if (typeof row.detail === 'string' && row.detail.trim()) {
        const detail = document.createElement('p');
        detail.textContent = row.detail;
        item.append(detail);
      }
      const editHref = safeUrl(row.edit_url);
      if (editHref && new URL(editHref).hostname === 'github.com') {
        const edit = document.createElement('a');
        edit.href = editHref;
        edit.target = '_blank';
        edit.rel = 'noopener noreferrer';
        edit.textContent = 'Edit ' + row.title;
        item.append(edit);
      }
      list.append(item);
    }
    list.dispatchEvent(new Event('moonpet:desk-rows-rendered', { bubbles: true }));
  }

  function resetDraft() {
    draftPreview.hidden = true;
    draftText.value = '';
    linkTo(draftEditor, '');
  }

  function stopSession() {
    session?.abort();
    read?.abort();
    window.clearTimeout(reconcile);
    session = read = loadWikiIndex = null;
    panel.hidden = navigation.hidden = true;
    delete root.dataset.moonpetDeskScreen;
    delete root.dataset.moonpetDeskPet;
    items.replaceChildren();
    notice.textContent = wikiStatus.textContent = draftStatus.textContent = '';
    wikiSources.replaceChildren();
    wikiAsk.reset();
    wikiAsk.hidden = true;
    wikiAsk.querySelector('button').disabled = asking = false;
    worldSelect.disabled = false;
    worldSelect.replaceChildren();
    draftForm.reset();
    draftForm.hidden = true;
    draftForm.querySelector('button').disabled = drafting = false;
    resetDraft();
  }

  function syncDeskMode() {
    const enabled = root.hasAttribute('data-moonpet-desk') && desk.available();
    root.toggleAttribute('data-moonpet-desk-pet', enabled && desk.hasPet());
    if (enabled && !session) {
      session = new AbortController();
      navigation.hidden = false;
      choose('today');
    } else if (!enabled && session) {
      stopSession();
    }
  }

  function choose(name, selectedPage = 0) {
    if (!session || !Object.hasOwn(screens, name)) return;
    screen = name;
    page = selectedPage;
    root.dataset.moonpetDeskScreen = name;
    for (const button of navigation.querySelectorAll('[data-desk-screen]')) {
      if (button.dataset.deskScreen === name) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    panel.hidden = name === 'moonpet';
    heading.textContent = screens[name].title;
    draftForm.hidden = true;
    draftPreview.hidden = name !== 'world' || !draftText.value;
    wikiAsk.hidden = name !== 'wiki' || worldSelect.options.length === 0;
    previous.hidden = next.hidden = true;
    notice.textContent = '';
    items.replaceChildren();
    read?.abort();
    if (name === 'moonpet') return;
    if (name === 'wiki') void getWikiWorlds();
    void refreshScreen();
  }

  async function refreshScreen() {
    if (!session || screen === 'moonpet') return;
    read?.abort();
    const current = read = new AbortController();
    const requested = screen;
    const requestedPage = page;
    notice.textContent = 'Syncing…';
    try {
      const result = await desk.companion(requested, requestedPage, current.signal);
      if (current.signal.aborted || !desk.available()) return;
      if (result?.ok !== true || result.screen !== requested) throw new Error('invalid companion response');
      renderItems(items, result.items);
      previous.hidden = requestedPage === 0;
      next.hidden = result.more !== true;
      if (requested === 'world') draftForm.hidden = result.connected !== true;
      notice.textContent = result.notice || (items.childElementCount ? '' : screens[requested].empty);
    } catch (_) {
      if (current.signal.aborted || !desk.available()) return;
      notice.textContent = 'Couldn’t sync this screen. Try Refresh.';
      previous.hidden = requestedPage === 0;
    }
  }

  function reconcileProgress() {
    if (!session || document.hidden || (screen !== 'today' && screen !== 'games')) return;
    window.clearTimeout(reconcile);
    reconcile = window.setTimeout(() => {
      if (!session || document.hidden || (screen !== 'today' && screen !== 'games')) return;
      void refreshScreen();
    }, 1000);
  }

  function getWikiWorlds() {
    if (loadWikiIndex) return loadWikiIndex;
    const current = session;
    loadWikiIndex = (async () => {
      try {
        const response = await fetch('/community-wikis/device-index.json', {
          signal: AbortSignal.any([current.signal, AbortSignal.timeout(15000)]),
        });
        if (!response.ok) throw new Error('wiki index unavailable');
        const index = await response.json();
        if (current.signal.aborted) return false;
        if (index.version !== 1 || !Array.isArray(index.worlds)) throw new Error('invalid wiki index');
        for (const world of index.worlds) {
          if (world?.assistant_enabled !== true || typeof world.slug !== 'string' || typeof world.creator !== 'string') continue;
          worldSelect.add(new Option(world.creator, world.slug));
        }
        wikiAsk.hidden = screen !== 'wiki' || worldSelect.options.length === 0;
        return worldSelect.options.length > 0;
      } catch (_) {
        if (!current.signal.aborted) loadWikiIndex = null;
        return false;
      }
    })();
    return loadWikiIndex;
  }

  async function askWiki(question) {
    if (!session || asking) return 'A Wiki question is already in progress.';
    const api = window.MOONBOYS_API?.getApiBase?.();
    if (!api || !worldSelect.value) return 'Choose an available Community Wiki world first.';
    if (!question || question.length > 240) return 'Use up to 240 characters for a Wiki question.';
    const current = session;
    const submit = wikiAsk.querySelector('button');
    asking = submit.disabled = true;
    worldSelect.disabled = true;
    wikiStatus.textContent = 'Checking published Wiki pages…';
    wikiSources.replaceChildren();
    try {
      const response = await fetch(api + '/wiki/community/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'omit',
        body: JSON.stringify({ world: worldSelect.value, question }),
        signal: AbortSignal.any([current.signal, AbortSignal.timeout(20000)]),
      });
      if (current.signal.aborted) return '';
      if (response.status === 429) return wikiStatus.textContent = 'Wiki questions are busy. Try again in a moment.';
      if (!response.ok) throw new Error('wiki question unavailable');
      const result = await response.json();
      if (current.signal.aborted) return '';
      if (typeof result.answer !== 'string' || !result.answer.trim()) throw new Error('invalid wiki answer');
      renderItems(wikiSources, result.sources);
      return wikiStatus.textContent = result.answer;
    } catch (_) {
      return current.signal.aborted ? '' : wikiStatus.textContent = 'The Wiki answer is unavailable. Try again.';
    } finally {
      if (!current.signal.aborted) asking = submit.disabled = worldSelect.disabled = false;
    }
  }

  async function composeDraft(kind, instruction) {
    if (!session || drafting) return 'A draft is already in progress.';
    if (!instruction || instruction.length > 400) return 'Give me an idea in 400 characters or fewer.';
    const current = session;
    const submit = draftForm.querySelector('button');
    drafting = submit.disabled = true;
    resetDraft();
    draftStatus.textContent = 'Writing a draft for your review…';
    try {
      const result = await desk.draft(kind, instruction, current.signal);
      if (current.signal.aborted || !desk.available()) return '';
      if (result?.ok !== true || typeof result.draft !== 'string' || !result.draft.trim()) throw new Error('invalid draft');
      draftText.value = result.draft;
      draftPreview.hidden = screen !== 'world';
      linkTo(draftEditor, result.edit_url);
      return draftStatus.textContent = 'Your private draft is ready to review and copy.';
    } catch (error) {
      if (current.signal.aborted || !desk.available()) return '';
      return draftStatus.textContent = error?.status === 403
        ? 'Set up your Community Wiki through My Moonboy before drafting a page.'
        : 'Couldn’t make a draft. Try again in a moment.';
    } finally {
      if (!current.signal.aborted) drafting = submit.disabled = false;
    }
  }

  async function reviewCommand(text) {
    if (!session) return null;
    const current = session;
    const draft = /^draft (?:an? |my |the )?(?:wiki )?(profile|timeline|world|gallery|sources)\b(?: wiki)?(?: page)?(?:\s+(?:about|with|from))?\s*(?::\s*)?(.*)$/is.exec(text);
    if (draft) {
      choose('world');
      draftPage.value = draft[1].toLowerCase();
      draftInstruction.value = draft[2].trim();
      if (!draftInstruction.value) return 'Tell me what to include, for example “Draft my world page about an underground art crew.”';
      return composeDraft(draftPage.value, draftInstruction.value);
    }
    const ask = /^ask (?:the )?wiki(?::\s*|\s+)(.+)$/is.exec(text);
    if (ask) {
      choose('wiki');
      if (await getWikiWorlds() && current === session) return askWiki(ask[1].trim());
      return 'There are no available Community Wiki worlds right now.';
    }
    return null;
  }

  navigation.addEventListener('click', (event) => {
    const button = event.target.closest('[data-desk-screen]');
    if (button) choose(button.dataset.deskScreen);
  });
  window.addEventListener('moonboys:player-action-accepted', reconcileProgress);
  window.addEventListener('moonboys:player-reconcile-needed', reconcileProgress);
  document.addEventListener('visibilitychange', reconcileProgress);
  previous.addEventListener('click', () => { if (page > 0) choose(screen, page - 1); });
  next.addEventListener('click', () => choose(screen, page + 1));
  document.getElementById('moonpet-desk-refresh').addEventListener('click', () => choose(screen, page));
  document.getElementById('canvas-tools').querySelector('[data-utility="sync"]').addEventListener('click', () => {
    if (session && screen === 'today') void refreshScreen();
  });
  draftForm.addEventListener('submit', (event) => {
    event.preventDefault();
    void composeDraft(draftPage.value, draftInstruction.value.trim());
  });
  wikiAsk.addEventListener('submit', (event) => {
    event.preventDefault();
    void askWiki(wikiAsk.elements.question.value.trim());
  });
  worldSelect.addEventListener('change', () => {
    wikiStatus.textContent = '';
    wikiSources.replaceChildren();
  });
  draftCopy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(draftText.value);
      if (session) draftStatus.textContent = 'Draft copied.';
    } catch (_) {
      if (!session) return;
      draftText.focus();
      draftText.select();
      draftStatus.textContent = 'Draft selected. Use your device’s Copy command.';
    }
  });

  window.MoonpetDesk = Object.freeze({ reviewCommand });
  new MutationObserver(syncDeskMode).observe(root, { attributes: true, attributeFilter: ['data-moonpet-desk'] });
  window.addEventListener('moonpet:pocket-status', syncDeskMode);
  window.addEventListener('pagehide', () => { if (session) stopSession(); });
  window.addEventListener('pageshow', syncDeskMode);
  syncDeskMode();
}());
