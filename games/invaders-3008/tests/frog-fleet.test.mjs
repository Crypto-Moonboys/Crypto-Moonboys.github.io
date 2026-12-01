import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { FROG_FLEET, FROG_GRID, frogIdentity, frogFrame, frogSourceRect, createFrogFleetLoader } from '../../../js/arcade/games/invaders/frog-fleet.js';

const root = new URL('../../../', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('data/runtime-image-manifest.json', root), 'utf8'));
assert.equal(FROG_FLEET.length, 32, 'all supplied and corrected frog ships must be available');
assert.equal(new Set(FROG_FLEET.map(f => f.id)).size, 32);

// Check the real generated pixels, not just the declared grid. Every frame must
// be nonempty and fit its fixed crop without drawing pixels from a neighbour.
for (const spec of FROG_FLEET) {
  const prefix = `art/invaders/frog-fleet/${spec.id}`;
  const entry = manifest.assets.find(e => e.output === `${prefix}-runtime.webp`);
  assert.ok(entry, `${spec.id}: runtime pipeline registration`);
  assert.equal(entry.source, `${prefix}-master.png`);
  assert.equal(entry.mode, 'lossless');
  assert.equal(entry.resizeKernel, 'nearest');
  assert.deepEqual(entry.sprite, { columns: 4, rows: 4 });
  const masterPath = fileURLToPath(new URL(entry.source, root));
  const runtimePath = fileURLToPath(new URL(entry.output, root));
  const master = await sharp(masterPath).metadata();
  const runtime = await sharp(runtimePath).metadata();
  assert.equal(master.width, 2048);
  assert.equal(master.height, 2048);
  assert.equal(runtime.width, 512);
  assert.equal(runtime.height, 512);
  assert.equal(runtime.hasAlpha, true);
  const pixels = await sharp(runtimePath).ensureAlpha().raw().toBuffer();
  const scaled = await sharp(masterPath).resize(512, 512, { kernel: 'nearest' }).ensureAlpha().raw().toBuffer();
  let opaqueCount = 0;
  for (let p = 0; p < pixels.length; p += 4) {
    assert.equal(pixels[p + 3], scaled[p + 3], `${spec.id}: alpha preserved`);
    assert.ok(pixels[p + 3] === 0 || pixels[p + 3] === 255, `${spec.id}: crisp binary alpha`);
    if (pixels[p + 3]) {
      opaqueCount++;
      for (let c = 0; c < 3; c++) assert.equal(pixels[p + c], scaled[p + c], `${spec.id}: lossless visible RGB`);
    }
  }
  assert.ok(opaqueCount > 0 && opaqueCount < 512 * 512);
  for (let frame = 0; frame < 16; frame++) {
    const [sx, sy, sw, sh] = frogSourceRect(spec, frame);
    const cellX = (frame % 4) * 128, cellY = Math.floor(frame / 4) * 128;
    assert.ok(sx > cellX && sy > cellY && sx + sw < cellX + 128 && sy + sh < cellY + 128);
    let visible = 0;
    for (let y = cellY; y < cellY + 128; y++) {
      for (let x = cellX; x < cellX + 128; x++) {
        if (!pixels[(y * 512 + x) * 4 + 3]) continue;
        visible++;
        assert.ok(x >= sx && x < sx + sw && y >= sy && y < sy + sh, `${spec.id} frame ${frame}: sprite fits fixed crop`);
      }
    }
    assert.ok(visible > 0, `${spec.id} frame ${frame}: nonempty`);
  }
}
console.log('PASS: all 32 masters and 512 runtime frames preserve transparency, colours and cell bounds');

const inv = Object.freeze({ seed: 0.37, row: 2 });
const identity = frogIdentity(inv);
const frames = Array.from({ length: 16 }, (_, i) => frogFrame(inv, i / FROG_GRID.fps));
assert.equal(new Set(frames).size, 16);
assert.equal(frogFrame(inv, 0), frogFrame(inv, 2), 'animation loops every two gameplay seconds');
assert.equal(frogFrame(inv, 0.25), frogFrame(inv, 0.25), 'frozen gameplay time freezes animation');
assert.equal(frogFrame(inv, 1, true), 0, 'reduced motion uses a stable frame');
assert.equal(frogFrame(inv, NaN), frogFrame(inv, 0));
assert.equal(frogIdentity(inv), identity);
const twinA = { seed: 0.25 / 10007, row: 0 };
const twinB = { seed: 32.25 / 10007, row: 0 };
assert.equal(frogIdentity(twinA) % 32, frogIdentity(twinB) % 32);
assert.notEqual(frogFrame(twinA, 0), frogFrame(twinB, 0), 'same variant can animate out of phase');

class TestImage {
  static instances = [];
  constructor() { TestImage.instances.push(this); }
  load(width = 512, height = 512) { this.naturalWidth = width; this.naturalHeight = height; this.onload(); }
}
const loader = createFrogFleetLoader(TestImage);
assert.equal(TestImage.instances.length, 0, 'sheets load only on encounter');
const first = loader.get(0);
assert.equal(first.status, 'loading');
assert.equal(loader.get(0), first);
assert.equal(TestImage.instances.length, 1, 'one image/request per variant');
assert.ok(first.image.src.endsWith('-runtime.webp?v=frog-fleet-20261201'));
first.image.load();
assert.equal(first.status, 'ready');
const invalidSize = loader.get(1);
invalidSize.image.load(2048, 2048);
assert.equal(invalidSize.status, 'error', 'unexpected dimensions must never render as a valid sheet');
const failed = loader.get(2);
failed.image.onerror();
assert.equal(failed.status, 'error');
assert.equal(loader.get(2), failed, 'failure does not cause a request storm');
assert.equal(loader.get(-1), null);
assert.equal(createFrogFleetLoader(null).get(0).status, 'unsupported');
console.log('PASS: deterministic looping, independent phases, reduced motion, lazy load and error handling');

// Exercise the actual renderer. Assert 9-argument frame cropping on both normal
// and hit-flash draws, stable placement, and that gameplay state is read-only.
const previousImage = globalThis.Image, previousMatchMedia = globalThis.matchMedia;
const motion = { matches: false };
try {
  globalThis.Image = TestImage;
  globalThis.matchMedia = () => motion;
  TestImage.instances = [];
  const { createRenderer } = await import('../../../js/arcade/games/invaders/render-system.js');
  const draws = [];
  const stack = [];
  const properties = { globalAlpha: 1, filter: 'none', imageSmoothingEnabled: true };
  const ctx = new Proxy(properties, {
    get(target, name) {
      if (name in target) return target[name];
      if (name === 'save') return () => stack.push({ ...properties });
      if (name === 'restore') return () => Object.assign(properties, stack.pop());
      if (name === 'drawImage') return (...args) => draws.push({ args, smoothing: properties.imageSmoothingEnabled });
      if (name === 'measureText') return text => ({ width: String(text).length * 8 });
      if (name === 'createLinearGradient' || name === 'createRadialGradient') return () => ({ addColorStop() {} });
      return () => {};
    },
  });
  const renderer = createRenderer(ctx, 480, 640);
  const invaders = Object.freeze(FROG_FLEET.map((_, i) => Object.freeze({
    seed: (i + 0.25) / 10007, row: 0, alive: true, type: 'basic',
    x: 20 + (i % 8) * 50, y: 50 + Math.floor(i / 8) * 44, w: 36, h: 28,
    hp: 2, maxHp: 4, hitTimer: 0.06, shieldHp: 0, maxShieldHp: 0,
  })));
  const state = Object.freeze({ running: true, paused: false, gameOver: false, elapsed: 0.25, wave: 1,
    player: Object.freeze({ x: 220, y: 570, w: 36, h: 20 }), invaders, bunkers: [], stars: [],
    bullets: [], invBullets: [], miniEnemies: [], asteroids: [], powerupItems: [], particles: [],
    scoreTexts: [], hitFlashes: [], activePowerups: new Map(), waveIntroTimer: 0, streak: 0,
    mutationFlash: 0, empActive: false, panicMode: false, lives: 3,
  });
  const before = JSON.stringify(state);
  renderer.draw(state);
  const fleetImages = TestImage.instances.filter(image => image.src.includes('/frog-fleet/'));
  assert.equal(fleetImages.length, 32, 'every variant reachable by the real renderer');
  assert.equal(draws.length, 0, 'procedural fallback draws while sheets load');
  for (const image of fleetImages) image.load();
  renderer.draw(state);
  assert.equal(draws.length, 64, '32 sprites plus 32 hit flashes');
  for (let i = 0; i < 32; i++) {
    const sprite = draws[i * 2], flash = draws[i * 2 + 1];
    assert.equal(sprite.args.length, 9);
    assert.deepEqual(flash.args, sprite.args, 'hit flash uses identical frame crop and placement');
    assert.deepEqual(sprite.args.slice(1, 5), frogSourceRect(FROG_FLEET[i], frogFrame(invaders[i], state.elapsed)));
    assert.equal(sprite.smoothing, false);
    const [, , , , , x, y, w, h] = sprite.args;
    assert.ok(Math.abs(x + w / 2 - (invaders[i].x + invaders[i].w / 2)) < 1e-10);
    assert.ok(Math.abs(y + h / 2 - (invaders[i].y + invaders[i].h / 2)) < 1e-10);
    assert.ok(w <= 48 && h <= 28 * 1.42);
  }
  assert.equal(JSON.stringify(state), before, 'rendering must not mutate hitboxes or health');
  const firstDraw = draws[0].args;
  draws.length = 0;
  renderer.draw({ ...state, elapsed: state.elapsed + 0.125 });
  assert.notDeepEqual(draws[0].args.slice(1, 5), firstDraw.slice(1, 5), 'next animation frame');
  assert.deepEqual(draws[0].args.slice(5), firstDraw.slice(5), 'frame changes cannot shift ship placement');
  motion.matches = true;
  draws.length = 0;
  renderer.draw(state);
  assert.deepEqual(draws[0].args.slice(1, 5), frogSourceRect(FROG_FLEET[0], 0));
  fleetImages[0].onerror();
  draws.length = 0;
  renderer.draw(state);
  assert.equal(draws.length, 62, 'failed sheet falls back without hiding the remaining fleet');
  assert.equal(stack.length, 0, 'canvas state restored after each frame');
} finally {
  if (previousImage === undefined) delete globalThis.Image; else globalThis.Image = previousImage;
  if (previousMatchMedia === undefined) delete globalThis.matchMedia; else globalThis.matchMedia = previousMatchMedia;
}
console.log('PASS: real renderer crops all 32 ships and hit flashes without changing gameplay state');
