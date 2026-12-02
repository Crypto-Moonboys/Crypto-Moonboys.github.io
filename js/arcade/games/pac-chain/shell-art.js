import { createModularFrames, FRAME_COLORS, SHELL_ICONS_URL } from './modular-frames.js';

export const BOOST_ICONS = { score_surge: 0, shielded_start: 1, slow_chaos: 2, risk_bonus: 3, boss_hunter: 4, magnet_luck: 5, recovery_pulse: 6, golden_chance: 7 };
const CONTROL_ICONS = { 'overlay-btn-info': 8, 'cm-mod-header-btn': 22, 'overlay-btn-data': 9, 'overlay-btn-modifiers': 10, 'overlay-btn-faction': 11, 'overlay-btn-fs': 12, 'overlay-btn-start': 13, 'overlay-btn-pause': 14, 'overlay-btn-reset': 15, 'overlay-btn-exit': 18, 'overlay-btn-radio': 23 };
const surfaces = '.arcade-meta-popup, #arcade-meta-near-miss, #arcade-meta-hud, #game-over-modal .game-over-box, #game-over-modal .game-btn, #game-overlay .overlay-side, #game-overlay .fs-card, .cm-mod-item, .cm-mod-active-banner, .pc-modal, .pc-choice';
const controls = '#cm-mod-header-btn, #overlay-ctrl-bar button, #cmz-stats-close, #cmz-stats-open, .panel-close-btn, .pc-modal-close, .cm-mod-clear-btn';

export function popupTone(text, rarity = '') {
  if (/CHAOS|DANGER|SO CLOSE|WARNING|GAME OVER/i.test(text)) return 'red';
  if (/COMPLETE|REWARD|GOLD|AUTO-SUBMITTED/i.test(text)) return 'gold';
  if (/RECOVERY|SHIELD/i.test(text)) return 'green';
  if (/BRANCH|RABBIT|RISK/i.test(text) || /epic|wtf|legendary/.test(rarity)) return 'purple';
  return 'cyan';
}

export function controlIcon(node) {
  if (node.id === 'cmz-stats-close') return 19;
  if (node.id === 'cmz-stats-open') return 9;
  if (node.id === 'overlay-btn-mute') return /turn on|unmute|sound off/i.test(node.getAttribute('aria-label') || '') ? 17 : 16;
  if (node.id === 'overlay-btn-radio') return /pause|stop/i.test(node.getAttribute('aria-label') || '') ? 23 : 17;
  if (node.id === 'overlay-btn-pause' && node.classList.contains('paused')) return 13;
  if (node.matches('.panel-close-btn, .pc-modal-close, .cm-mod-clear-btn')) return 19;
  return CONTROL_ICONS[node.id];
}

export function installChainMazeShellArt({ doc = document, win = window } = {}) {
  if (!doc.getElementById('pacCanvas') || doc.body.classList.contains('cmz-shell-art')) return { destroy() {} };
  doc.body.classList.add('cmz-shell-art');
  let disposed = false, scheduled = 0, revision = 0, iconsReady = false;
  const entries = new Map(), iconNodes = new Set();
  const docked = new Map();
  let statsHud = null, statsClose = null, statsOpen = null, originalHudHidden = false;
  const frames = createModularFrames({ createImage: () => new win.Image(), onLoad: () => { revision++; schedule(); } });
  const icons = new win.Image();
  icons.onload = () => { if (!disposed) { iconsReady = true; scan(doc.body); } };
  icons.src = SHELL_ICONS_URL;
  const resize = new win.ResizeObserver(schedule);

  // Shared Arcade UI keeps its existing live values and notification timers.
  // Only Chain Maze's placement and dismiss controls are changed here.
  function stopButtonShortcut(event) {
    if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
  }
  function setStatsClosed(closed, focus = false) {
    statsHud.hidden = closed;
    statsOpen.hidden = !closed;
    statsOpen.setAttribute('aria-expanded', String(!closed));
    syncLayout();
    if (focus) (closed ? statsOpen : statsClose).focus({ preventScroll: true });
    schedule();
  }
  function syncLayout() {
    const hud = doc.getElementById('arcade-meta-hud');
    if (hud && !statsHud) {
      statsHud = hud; originalHudHidden = hud.hidden;
      statsClose = doc.createElement('button');
      statsClose.id = 'cmz-stats-close'; statsClose.type = 'button';
      statsClose.setAttribute('aria-label', 'Close stats panel');
      statsClose.innerHTML = '<span class="btn-icon" aria-hidden="true">\u00d7</span>';
      statsOpen = doc.createElement('button');
      statsOpen.id = 'cmz-stats-open'; statsOpen.type = 'button';
      statsOpen.setAttribute('aria-label', 'Open stats panel'); statsOpen.title = 'Open stats panel';
      statsOpen.setAttribute('aria-controls', hud.id);
      statsOpen.setAttribute('aria-expanded', String(!hud.hidden));
      statsOpen.innerHTML = '<span class="btn-icon" aria-hidden="true">Stats</span>';
      statsOpen.hidden = !hud.hidden;
      statsClose.addEventListener('click', () => setStatsClosed(true, true));
      statsOpen.addEventListener('click', () => setStatsClosed(false, true));
      [statsClose, statsOpen].forEach(button => button.addEventListener('keydown', stopButtonShortcut));
      hud.prepend(statsClose);
    }
    if (statsOpen) {
      const toolbar = doc.querySelector('#game-overlay.active #overlay-ctrl-bar');
      const parent = toolbar || doc.body;
      if (statsOpen.parentElement !== parent) parent.appendChild(statsOpen);
    }
    const notices = doc.querySelector('.pc-notices');
    if (!notices) return;
    for (const id of ['arcade-meta-popup-root', 'arcade-meta-near-miss']) {
      const node = doc.getElementById(id);
      if (node && node.parentElement !== notices) {
        if (!docked.has(node)) docked.set(node, { parent: node.parentNode, next: node.nextSibling });
        notices.appendChild(node);
      }
    }
    const popup = !!notices.querySelector('.arcade-meta-popup');
    const hint = !!notices.querySelector('#arcade-meta-near-miss.active');
    for (const [name, enabled] of [['cmz-has-popup', popup], ['cmz-has-notice', popup || hint]]) {
      if (notices.classList.contains(name) !== enabled) notices.classList.toggle(name, enabled);
    }
  }

  function schedule() { if (!disposed && !scheduled) scheduled = win.requestAnimationFrame(paint); }
  function addIcon(node, index, kind = 'boost') {
    if (!iconsReady || index === undefined) return;
    let icon = Array.from(node.children).find(child => child.classList.contains('cmz-ui-icon'));
    if (!icon) {
      icon = doc.createElement('span'); icon.className = 'cmz-ui-icon'; icon.setAttribute('aria-hidden', 'true');
      node.prepend(icon); iconNodes.add(icon);
    }
    icon.dataset.cmzIcon = String(index);
    icon.style.backgroundPosition = `${(index % 6) * 20}% ${Math.floor(index / 6) * 100 / 3}%`;
    const className = kind === 'control' ? 'cmz-art-control' : 'cmz-art-boost';
    if (!node.classList.contains(className)) node.classList.add(className);
  }
  function decorate(node) {
    if (!node?.matches || node.id === 'overlay-modifier-panel-host') return;
    if (node.matches(controls)) addIcon(node, controlIcon(node), 'control');
    if (!node.matches(surfaces)) return;
    if (!entries.has(node)) { entries.set(node, { canvas: doc.createElement('canvas'), key: '', originalBackground: node.style.backgroundImage }); resize.observe(node); }
    let tone = 'silver', size = 22;
    if (node.matches('.arcade-meta-popup, #arcade-meta-near-miss')) { tone = popupTone(node.textContent, node.className); size = 18; }
    else if (node.id === 'arcade-meta-hud') tone = 'cyan';
    else if (node.matches('.game-over-box')) tone = 'red';
    else if (node.matches('.game-btn')) { tone = node.id === 'game-over-play-again' ? 'green' : 'red'; size = 10; }
    else if (node.matches('.pc-modal')) tone = /Risk/i.test(node.querySelector('h2')?.textContent || '') ? 'purple' : 'gold';
    else if (node.matches('.pc-choice')) { tone = node.classList.contains('legendary') ? 'gold' : node.classList.contains('rare') ? 'purple' : node.classList.contains('uncommon') ? 'green' : 'cyan'; size = 14; }
    else if (node.matches('.cm-mod-item')) {
      tone = node.classList.contains('cm-mod-selected') ? 'gold' : node.disabled ? 'silver' : 'cyan'; size = 12;
      addIcon(node, BOOST_ICONS[node.dataset.modId]);
      node.dataset.cmzLocked = String(node.disabled && /Locked/.test(node.textContent));
      const badgeIndex = node.dataset.cmzLocked === 'true' ? 20 : node.classList.contains('cm-mod-selected') ? 21 : null;
      let badge = node.querySelector('.cmz-state-icon');
      if (iconsReady && badgeIndex !== null) {
        if (!badge) { badge = doc.createElement('span'); badge.className = 'cmz-ui-icon cmz-state-icon'; badge.setAttribute('aria-hidden', 'true'); node.appendChild(badge); iconNodes.add(badge); }
        badge.style.backgroundPosition = `${(badgeIndex % 6) * 20}% ${Math.floor(badgeIndex / 6) * 100 / 3}%`;
      } else badge?.remove();
    } else if (node.matches('.cm-mod-active-banner')) {
      tone = 'gold'; size = 14;
      addIcon(node, BOOST_ICONS[doc.querySelector('.cm-mod-selected')?.dataset.modId]);
    } else if (node.id === 'overlay-side-modifiers') tone = 'gold';
    else if (node.id === 'overlay-side-faction') tone = 'purple';
    else if (node.matches('.overlay-side')) tone = 'cyan';
    else if (node.matches('.fs-card')) size = 12;
    const entry = entries.get(node); entry.tone = tone; entry.size = size;
    schedule();
  }
  function scan(node) {
    if (node.nodeType === 3) { decorate(node.parentElement?.closest(surfaces + ', ' + controls)); return; }
    if (node.nodeType !== 1 || node.classList.contains('cmz-ui-icon')) return;
    decorate(node.closest(surfaces + ', ' + controls));
    node.querySelectorAll(surfaces + ', ' + controls).forEach(decorate);
  }
  function paint() {
    scheduled = 0;
    for (const [node, entry] of entries) {
      if (!node.isConnected) { resize.unobserve(node); entries.delete(node); continue; }
      const w = node.offsetWidth, h = node.offsetHeight;
      if (!w || !h) continue;
      const dpr = Math.min(2, win.devicePixelRatio || 1);
      const key = `${w}:${h}:${dpr}:${entry.tone}:${entry.size}:${revision}`;
      if (key === entry.key) continue;
      const canvas = entry.canvas; canvas.width = Math.ceil(w * dpr); canvas.height = Math.ceil(h * dpr);
      const ctx = canvas.getContext('2d'); if (!ctx) continue;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!frames.draw(ctx, entry.tone, 0, 0, w, h, entry.size)) continue;
      node.style.backgroundImage = `url("${canvas.toDataURL()}")`;
      // Exact measured CSS dimensions: no stretched background or border-image.
      node.style.backgroundSize = `${w}px ${h}px`;
      node.style.setProperty('--cmz-glow', FRAME_COLORS[entry.tone]);
      node.classList.add('cmz-shell-frame'); entry.key = key;
    }
    for (const icon of iconNodes) if (!icon.isConnected) iconNodes.delete(icon);
  }
  const observer = new win.MutationObserver(records => {
    syncLayout();
    for (const record of records) {
      if (record.type === 'attributes') decorate(record.target);
      else if (record.type === 'characterData') scan(record.target);
      else { decorate(record.target); record.addedNodes.forEach(scan); }
    }
    schedule();
  });
  observer.observe(doc.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'aria-label', 'aria-pressed'] });
  syncLayout(); scan(doc.body); doc.fonts?.ready.then(schedule);
  win.addEventListener('resize', schedule); doc.addEventListener('visibilitychange', schedule);
  return { destroy() {
    disposed = true; observer.disconnect(); resize.disconnect(); win.cancelAnimationFrame(scheduled);
    frames.destroy(); icons.onload = icons.onerror = null;
    win.removeEventListener('resize', schedule); doc.removeEventListener('visibilitychange', schedule);
    for (const [node, entry] of entries) {
      node.classList.remove('cmz-shell-frame'); node.style.backgroundImage = entry.originalBackground;
      node.style.removeProperty('background-size'); node.style.removeProperty('--cmz-glow'); delete node.dataset.cmzLocked;
    }
    for (const icon of iconNodes) { icon.parentElement?.classList.remove('cmz-art-boost', 'cmz-art-control'); icon.remove(); }
    statsClose?.remove(); statsOpen?.remove();
    if (statsHud) statsHud.hidden = originalHudHidden;
    for (const [node, { parent, next }] of docked) {
      if (parent?.isConnected) parent.insertBefore(node, next?.parentNode === parent ? next : null);
    }
    docked.clear();
    doc.querySelector('.pc-notices')?.classList.remove('cmz-has-popup', 'cmz-has-notice');
    entries.clear(); iconNodes.clear(); doc.body.classList.remove('cmz-shell-art');
  } };
}
