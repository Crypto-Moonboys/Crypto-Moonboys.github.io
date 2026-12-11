/* Keep a running game in its original browsing context. Native anchor
   navigation preserves keyboard activation, context menus and modifier keys. */
(function () {
  'use strict';
  const selector = 'a[href], area[href]';
  const anchorSelector = 'a, area';
  const originals = new WeakMap();

  function isPageLink(link) {
    if (link.hasAttribute('download') || link.hasAttribute('data-telegram-login') ||
        link.hasAttribute('data-telegram-logout') || link.getAttribute('aria-disabled') === 'true') return false;
    const raw = (link.getAttribute('href') || '').trim();
    if (!raw || raw.startsWith('#')) return false;
    let destination;
    try { destination = new URL(raw, document.baseURI); } catch (_) { return false; }
    if (destination.protocol !== 'https:' && destination.protocol !== 'http:') return false;
    const current = new URL(document.URL);
    // Same-document fragments are local controls (skip links, help sections).
    if (destination.hash && destination.origin === current.origin &&
        destination.pathname === current.pathname && destination.search === current.search) return false;
    return true;
  }

  function setLink(link) {
    if (!link || !link.matches(anchorSelector)) return;
    if (!isPageLink(link)) {
      const saved = originals.get(link);
      if (saved) {
        // Restore only attributes that this policy owns, without undoing an
        // explicit change from another component.
        if (link.getAttribute('target') === '_blank') {
          if (saved.target === null) link.removeAttribute('target');
          else link.setAttribute('target', saved.target);
        }
        if (link.getAttribute('rel') === saved.appliedRel) {
          if (saved.rel === null) link.removeAttribute('rel');
          else link.setAttribute('rel', saved.rel);
        }
        originals.delete(link);
      }
      return;
    }
    const target = link.getAttribute('target');
    const rel = link.getAttribute('rel');
    const tokens = (rel || '').split(/\s+/).filter(Boolean);
    const safeTokens = tokens.filter(token => token.toLowerCase() !== 'opener');
    if (!safeTokens.some(token => token.toLowerCase() === 'noopener')) safeTokens.push('noopener');
    const safeRel = safeTokens.join(' ');
    if (target === '_blank' && safeRel === rel) return;
    const saved = originals.get(link) || { target, rel };
    saved.appliedRel = safeRel;
    originals.set(link, saved);
    if (target !== '_blank') link.setAttribute('target', '_blank');
    if (rel !== safeRel) link.setAttribute('rel', safeRel);
  }

  function scan(root) {
    if (root.nodeType !== 1 && root.nodeType !== 9) return;
    if (root.matches && root.matches(selector)) setLink(root);
    root.querySelectorAll(selector).forEach(setLink);
  }

  scan(document);
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'attributes') setLink(record.target);
      else record.addedNodes.forEach(scan);
    }
  });
  observer.observe(document.documentElement, {
    subtree: true, childList: true, attributes: true,
    attributeFilter: ['href', 'target', 'rel', 'download', 'data-telegram-login', 'data-telegram-logout', 'aria-disabled']
  });
  // A link may be created and activated in the same event before the observer
  // runs. Update it before the browser performs its native default action.
  function beforeActivation(event) {
    const link = event.target && event.target.closest && event.target.closest(selector);
    if (link) setLink(link);
  }
  document.addEventListener('click', beforeActivation, true);
  document.addEventListener('auxclick', beforeActivation, true);
}());
