import assert from 'node:assert/strict';
const images = [];
globalThis.Image = class {
  constructor() { images.push(this); }
  set src(value) { this.url = value; }
};
const { createRenderer } = await import('../../../js/arcade/games/invaders/render-system.js');
let artworkDraws = 0;
const ctx = new Proxy({
  measureText: text => ({ width: String(text).length * 12 }),
  drawImage: () => { artworkDraws++; },
  createLinearGradient: () => ({ addColorStop() {} }),
  createRadialGradient: () => ({ addColorStop() {} }),
}, { get: (obj,key) => key in obj ? obj[key] : () => {} });
const renderer = createRenderer(ctx,480,720);
renderer.draw({running:false,gameOver:false,elapsed:0,wave:1,stars:[],particles:[],scoreTexts:[],hitFlashes:[]});
const sheet = images.find(image => image.url?.includes('popup-ui/wide-animated-runtime'));
assert.ok(sheet, 'idle screen requests its artwork');
const before = artworkDraws;
sheet.naturalWidth = 2520; sheet.naturalHeight = 336;
sheet.onload();
assert.ok(artworkDraws > before, 'loading artwork repaints idle screen without a game tick');
console.log('PASS: delayed artwork replaces Press Start fallback without starting gameplay');
