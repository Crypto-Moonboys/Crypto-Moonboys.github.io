(() => {
  const REQUEST_TIMEOUT_MS = 20000;
  const apiOrigin = window.MOONBOYS_API?.getApiBase?.() || 'https://api.cryptomoonboys.com';
  const panel = document.querySelector('[data-community-wiki-assistant]');
  if (!panel) return;

  const form = panel.querySelector('form');
  const question = form.elements.question;
  const submit = form.querySelector('button[type="submit"]');
  const status = panel.querySelector('[role="status"]');
  const sources = panel.querySelector('ul');
  panel.hidden = false;

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled || question.value.trim().length < 2) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    submit.disabled = true;
    status.textContent = 'Reading the published pages…';
    sources.replaceChildren();
    try {
      const response = await fetch(apiOrigin + '/wiki/community/ask', {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ world: panel.dataset.communityWikiAssistant, question: question.value.trim() }),
        signal: controller.signal,
      });
      const payload = await response.json();
      if (response.status === 429) {
        status.textContent = payload.error === 'daily_limit' ? 'The assistant has reached its daily limit. Try again tomorrow.' :
          'Too many questions at once. Try again in a minute.';
        return;
      }
      if (!response.ok || typeof payload.answer !== 'string' || !Array.isArray(payload.sources)) throw new Error();
      status.textContent = payload.answer;
      for (const source of payload.sources) {
        if (!/^\/wiki\/[a-z0-9-]+\.html$/u.test(source?.url || '') || typeof source.title !== 'string') continue;
        const item = document.createElement('li');
        const link = document.createElement('a');
        link.href = source.url;
        link.textContent = source.title;
        item.append(link);
        sources.append(item);
      }
    } catch {
      status.textContent = 'The Wiki assistant is unavailable. You can still browse the pages above.';
    } finally {
      window.clearTimeout(timeout);
      submit.disabled = false;
    }
  });
})();
