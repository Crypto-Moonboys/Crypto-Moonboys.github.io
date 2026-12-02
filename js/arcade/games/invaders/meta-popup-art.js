import { createPopupUI, frameInsets } from './popup-ui.js?v=compact-popups-20261202';

// The shared Arcade overlay is DOM UI, separate from the canvas renderer.
// This decorator runs only on the two Invaders/Meme Swarm entry pages.
export function metaPopupFrame(text, hint = false) {
  if (hint) return /COMBO/i.test(text) ? 'event' : 'warning';
  if (/CHAOS/i.test(text)) return 'panic';
  if (/INVERT/i.test(text)) return 'modifier';
  if (/SLOW TIME/i.test(text)) return 'emp';
  if (/QUEST COMPLETE/i.test(text)) return 'event';
  if (/QUEST ACTIVE/i.test(text)) return 'start';
  if (/AUTO-SUBMITTED/i.test(text)) return 'event';
  if (/BRANCH|RABBIT/i.test(text)) return 'event';
  return 'warning';
}

export function installMemeMetaArtwork() {
  if (!document.getElementById('invCanvas') || document.body.classList.contains('meme-meta-art-enabled')) return;
  document.body.classList.add('meme-meta-art-enabled');
  const selector = '.arcade-meta-popup, #arcade-meta-near-miss, #arcade-meta-hud, #game-over-modal .game-over-box, #game-over-modal .game-btn, #game-overlay .overlay-side, #game-overlay .cm-mod-item, #game-overlay .cm-mod-active-banner';
  const entries = new Map();
  let scheduled = false;
  let artRevision = 0;
  const ui = createPopupUI(globalThis.Image, { onLoad: () => { artRevision++; schedule(); }, onAnimate: schedule });
  const resize = new ResizeObserver(schedule);
  const gameCanvas = document.getElementById('invCanvas');
  const sizeToGame = () => {
    const rect=gameCanvas.getBoundingClientRect();
    const width=Math.min(rect.width, rect.height * 540 / gameCanvas.height);
    if(width>0) document.body.style.setProperty('--meme-canvas-width',`${Math.max(240,width-24)}px`);
    schedule();
  };
  new ResizeObserver(sizeToGame).observe(gameCanvas);
  sizeToGame();
  document.addEventListener('visibilitychange',schedule);
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(paint);
  }
  function addHudToggle(hud) {
    if (hud.querySelector('.meme-info-close')) return;
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'meme-info-close';
    close.textContent = 'X';
    close.setAttribute('aria-label', 'Close game info');
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'meme-info-open';
    open.textContent = 'Info';
    open.setAttribute('aria-label', 'Open game info');
    open.setAttribute('aria-controls', hud.id);
    open.setAttribute('aria-expanded', 'true');
    open.hidden = true;
    function setOpen(value) {
      hud.hidden = !value;
      open.hidden = value;
      open.setAttribute('aria-expanded', String(value));
      (value ? close : open).focus({preventScroll:true});
      schedule();
    }
    close.addEventListener('click', event => { event.stopPropagation(); setOpen(false); });
    open.addEventListener('click', event => { event.stopPropagation(); setOpen(true); });
    // Only activation presses belong to the buttons. Always bubble releases
    // so keys held before focus moved here cannot remain stuck in the engine.
    for (const button of [close,open]) {
      button.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
      });
    }
    hud.appendChild(close);
    hud.parentElement.appendChild(open);
  }
  function decorate(node) {
    if (!node?.matches?.(selector)) return;
    if (node.id === 'arcade-meta-hud') addHudToggle(node);
    let entry = entries.get(node);
    if (!entry) {
      const canvas = document.createElement('canvas');
      canvas.className = 'meme-meta-art-canvas';
      canvas.setAttribute('aria-hidden','true');
      entry = { canvas }; entries.set(node,entry); resize.observe(node);
    }
    const frame = node.id === 'overlay-side-left' ? 'start'
      : node.id === 'overlay-side-right' ? 'summary'
      : node.id === 'overlay-side-modifiers' ? 'upgrade'
      : node.id === 'overlay-side-faction' ? 'risk'
      : node.classList.contains('cm-mod-item') ? 'upgradeCard'
      : node.classList.contains('cm-mod-active-banner') ? 'combo'
      : node.id === 'arcade-meta-hud' ? 'summary'
      : node.classList.contains('game-over-box') ? 'gameOver'
      : node.id === 'game-over-play-again' ? 'combo'
      : node.id === 'game-over-exit-btn' ? 'warning'
      : metaPopupFrame(node.textContent,node.id === 'arcade-meta-near-miss');
    node.dataset.memeFrame = frame;
    const wide = node.matches('.arcade-meta-popup, #arcade-meta-near-miss');
    node.dataset.memeWide = String(wide);
    const i = wide ? {top:52,right:24,bottom:26,left:24} : frameInsets(frame,0.20);
    node.style.setProperty('--meme-top',`${Math.ceil(i.top+12)}px`);
    node.style.setProperty('--meme-right',`${Math.ceil(i.right+16)}px`);
    node.style.setProperty('--meme-bottom',`${Math.ceil(i.bottom+12)}px`);
    node.style.setProperty('--meme-left',`${Math.ceil(i.left+16)}px`);
    // showNearMiss replaces textContent each time, which removes its old canvas.
    if (!node.contains(entry.canvas)) node.appendChild(entry.canvas);
    schedule();
  }
  function paint() {
    scheduled = false;
    for (const [node,entry] of entries) {
      const {canvas} = entry;
      if (!node.isConnected) { resize.unobserve(node); entries.delete(node); continue; }
      const w = node.offsetWidth, h = node.offsetHeight;
      if (!w || !h) continue;
      const ratio = Math.min(2,window.devicePixelRatio || 1);
      const drawerKey = `${w}:${h}:${ratio}:${artRevision}:${node.dataset.memeFrame}`;
      if (node.classList.contains('overlay-side') && entry.drawerKey === drawerKey) continue;
      canvas.width = Math.ceil(w*ratio); canvas.height = Math.ceil(h*ratio);
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      ctx.setTransform(ratio,0,0,ratio,0,0);
      if (node.dataset.memeWide === 'true') ui.widePanel(ctx,node.dataset.memeFrame,{x:0,y:0,w,h});
      else ui.panel(ctx,node.dataset.memeFrame,{x:0,y:0,w,h},0.20);
      if (node.classList.contains('overlay-side')) {
        // A background stays attached to the drawer viewport while its content scrolls.
        node.style.backgroundImage = `url("${canvas.toDataURL()}")`;
        entry.drawerKey = drawerKey;
      }
    }
  }
  function scan(node) {
    if (node.nodeType === 3) { decorate(node.parentElement?.closest(selector)); return; }
    if (node.nodeType !== 1 || node.classList.contains('meme-meta-art-canvas')) return;
    decorate(node.closest(selector));
    node.querySelectorAll(selector).forEach(decorate);
  }
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'characterData') scan(record.target);
      else {
        // Only text replacement inside an existing popup needs its parent scanned.
        if (record.target.matches?.(selector) &&
            [...record.addedNodes,...record.removedNodes].some(n=>n.nodeType===3 || !n.classList?.contains('meme-meta-art-canvas'))) decorate(record.target);
        record.addedNodes.forEach(scan);
      }
    }
    schedule(); // removes expired popup references and ResizeObserver subscriptions
  });
  observer.observe(document.body,{childList:true,subtree:true,characterData:true});
  document.querySelectorAll(selector).forEach(decorate);
  document.fonts?.ready.then(schedule);
}
