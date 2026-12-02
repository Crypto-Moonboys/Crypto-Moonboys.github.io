import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { BOSS_SPRITES, BOSS_SPRITE_GRID, bossSpriteFrame, bossSpriteSourceRect, createBossSpriteLoader } from '../../../js/arcade/games/invaders/boss-sprites.js';
import { BOSS_ARCHETYPE_DEFS, spawnBossArchetype } from '../../../js/arcade/games/invaders/boss-archetypes.js';

const root = new URL('../../../', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('data/runtime-image-manifest.json', root), 'utf8'));
assert.equal(BOSS_SPRITES.length, 6);
assert.equal(new Set(BOSS_SPRITES.map(s => s.id)).size, 6);
assert.deepEqual(BOSS_SPRITES.map(s => s.archetypeId).sort(), BOSS_ARCHETYPE_DEFS.map(a => a.id).sort(), 'every current archetype has exactly one sheet');

for (const spec of BOSS_SPRITES) {
  const prefix = `art/invaders/boss-fleet/${spec.id}`;
  const entry = manifest.assets.find(e => e.output === `${prefix}-runtime.webp`);
  assert.ok(entry, `${spec.id}: registered in required image pipeline`);
  assert.equal(entry.source, `${prefix}-master.png`);
  assert.equal(entry.mode, 'lossless');
  assert.equal(entry.resizeKernel, 'nearest');
  assert.deepEqual(entry.sprite, { columns: 4, rows: 4 });
  const masterPath = fileURLToPath(new URL(entry.source, root));
  const runtimePath = fileURLToPath(new URL(entry.output, root));
  const master = await sharp(masterPath).metadata();
  const runtime = await sharp(runtimePath).metadata();
  assert.equal(master.width, 2048); assert.equal(master.height, 2048);
  assert.equal(runtime.width, 1024); assert.equal(runtime.height, 1024);
  assert.equal(runtime.hasAlpha, true);
  const pixels = await sharp(runtimePath).ensureAlpha().raw().toBuffer();
  const scaled = await sharp(masterPath).resize(1024, 1024, { kernel: 'nearest' }).ensureAlpha().raw().toBuffer();
  for (let p = 0; p < pixels.length; p += 4) {
    assert.equal(pixels[p + 3], scaled[p + 3], `${spec.id}: alpha preserved`);
    assert.ok(pixels[p + 3] === 0 || pixels[p + 3] === 255, `${spec.id}: binary alpha`);
    if (pixels[p + 3]) for (let c = 0; c < 3; c++) assert.equal(pixels[p + c], scaled[p + c], `${spec.id}: lossless visible RGB`);
  }
  for (let frame = 0; frame < 16; frame++) {
    const [sx, sy, sw, sh] = bossSpriteSourceRect(spec, frame);
    const cellX = frame % 4 * 256, cellY = Math.floor(frame / 4) * 256;
    assert.ok(sx > cellX && sy > cellY && sx + sw < cellX + 256 && sy + sh < cellY + 256);
    let visible = 0;
    for (let y = cellY; y < cellY + 256; y++) for (let x = cellX; x < cellX + 256; x++) {
      if (!pixels[(y * 1024 + x) * 4 + 3]) continue;
      visible++;
      assert.ok(x >= sx && x < sx + sw && y >= sy && y < sy + sh, `${spec.id} frame ${frame}: all artwork inside fixed crop`);
    }
    assert.ok(visible > 0, `${spec.id} frame ${frame}: nonempty`);
  }
}
console.log('PASS: all six boss sheets / 96 frames match the pipeline, alpha, colours and crop boundaries');

assert.deepEqual(Array.from({ length: 16 }, (_, i) => bossSpriteFrame(i / BOSS_SPRITE_GRID.fps)), Array.from({ length: 16 }, (_, i) => i));
assert.equal(bossSpriteFrame(2), 0, 'two-second animation loop');
assert.equal(bossSpriteFrame(0.5), bossSpriteFrame(0.5), 'frozen gameplay time freezes facial animation');
assert.equal(bossSpriteFrame(0.9, true), 0, 'reduced motion stays on frame zero');
for (const time of [undefined, NaN, Infinity, -1]) assert.equal(bossSpriteFrame(time), 0);

class TestImage {
  static instances = [];
  constructor() { TestImage.instances.push(this); }
  load(width = 1024, height = 1024) { this.naturalWidth = width; this.naturalHeight = height; this.onload(); }
}
const loader = createBossSpriteLoader(TestImage);
assert.equal(TestImage.instances.length, 0, 'no boss downloads before encounter');
assert.equal(loader.get('unknown'), null);
assert.equal(loader.get('__proto__'), null);
const first = loader.get('theWall');
assert.equal(first.status, 'loading');
assert.equal(loader.get('theWall'), first);
assert.equal(TestImage.instances.length, 1, 'only one request per boss');
assert.ok(first.image.src.endsWith('/cyber-troll-runtime.webp?v=boss-fleet-20261201'));
first.image.load(); assert.equal(first.status, 'ready');
const bad = loader.get('theSniper'); bad.image.load(2048, 2048); assert.equal(bad.status, 'error');
const failed = loader.get('theBomber'); failed.image.onerror(); assert.equal(failed.status, 'error');
assert.equal(loader.get('theBomber'), failed, 'failed sheets are not requested every frame');
assert.equal(createBossSpriteLoader(null).get('theWall').status, 'unsupported');
console.log('PASS: looping, reduced motion, archetype mapping, lazy loading and error fallback');

const oldImage = globalThis.Image, oldMatchMedia = globalThis.matchMedia;
const motion = { matches: false };
try {
  globalThis.Image = TestImage; globalThis.matchMedia = () => motion; TestImage.instances = [];
  const { createRenderer } = await import('../../../js/arcade/games/invaders/render-system.js');
  const draws = [], labels = [], rectangles = [], stack = [];
  let primitivePaths = 0;
  const properties = { globalAlpha: 1, filter: 'none', imageSmoothingEnabled: true };
  const ctx = new Proxy(properties, { get(target, name) {
    if (name in target) return target[name];
    if (name === 'save') return () => stack.push({ ...properties });
    if (name === 'restore') return () => Object.assign(properties, stack.pop());
    if (name === 'drawImage') return (...args) => draws.push({ args, filter: properties.filter, alpha: properties.globalAlpha, smoothing: properties.imageSmoothingEnabled });
    if (name === 'fillText') return text => labels.push(text);
    if (name === 'fillRect') return (...args) => rectangles.push(args);
    if (name === 'fill') return () => { primitivePaths++; };
    if (name === 'measureText') return text => ({ width: String(text).length * 8 });
    if (name === 'createLinearGradient' || name === 'createRadialGradient') return () => ({ addColorStop() {} });
    return () => {};
  } });
  const renderer = createRenderer(ctx, 540, 660);
  const state = Object.freeze({ running: true, paused: false, gameOver: false, elapsed: 0.375, wave: 5,
    player: Object.freeze({ x: 250, y: 590, w: 36, h: 20 }), invaders: [], bunkers: [], stars: [],
    bullets: [], invBullets: [], miniEnemies: [], asteroids: [], powerupItems: [], particles: [],
    scoreTexts: [], hitFlashes: [], activePowerups: new Map(), waveIntroTimer: 0, streak: 0,
    mutationFlash: 0, empActive: false, panicMode: false, lives: 3,
  });
  function draw(boss, phase, elapsed = state.elapsed) {
    draws.length = 0; labels.length = 0; rectangles.length = 0; primitivePaths = 0;
    renderer.draw({ ...state, boss, bossPhase: phase, elapsed });
    assert.equal(stack.length, 0);
    assert.equal(properties.filter, 'none'); assert.equal(properties.globalAlpha, 1);
  }
  for (const spec of BOSS_SPRITES) {
    const def = BOSS_ARCHETYPE_DEFS.find(a => a.id === spec.archetypeId);
    const spawned = spawnBossArchetype(def, 5, 540);
    assert.deepEqual([spawned.w, spawned.h], def.id === 'theWall' ? [120, 54] : [80, 44]);
    const boss = Object.freeze({ ...spawned, y: 80, hp: spawned.maxHp / 2, hpDisplay: spawned.maxHp / 2, hitTimer: 0.06, flashTimer: 0.1 });
    const before = JSON.stringify(boss);
    draw(boss, 1);
    assert.equal(draws.length, 0, 'loading state uses procedural boss');
    const fallbackPaths = primitivePaths;
    const image = TestImage.instances.find(i => i.src.includes(`/boss-fleet/${spec.id}-runtime.webp`));
    assert.ok(image); image.load();
    let fixedTarget;
    for (const phase of [1, 2, 3]) {
      draw(boss, phase);
      assert.equal(draws.length, 2, 'one current-frame draw and one current-frame hit flash');
      assert.ok(primitivePaths < fallbackPaths, 'loaded art replaces procedural body and eyes');
      assert.equal(draws[0].args[0], image, 'correct archetype image');
      assert.equal(draws[0].args.length, 9);
      assert.deepEqual(draws[0].args.slice(1, 5), bossSpriteSourceRect(spec, 3));
      assert.deepEqual(draws[1].args, draws[0].args, 'hit flash cannot draw the whole atlas or move the ship');
      assert.equal(draws[0].filter, 'brightness(1.35)', 'firing cue remains');
      assert.equal(draws[1].filter, 'brightness(0) invert(1)'); assert.equal(draws[1].alpha, 0.4);
      assert.equal(draws[0].smoothing, false);
      const [x, y, w, h] = draws[0].args.slice(5);
      assert.ok(x >= boss.x && y >= boss.y && x + w <= boss.x + boss.w + 1e-9 && y + h <= boss.y + boss.h + 1e-9);
      assert.ok(Math.abs(x + w / 2 - boss.x - boss.w / 2) < 1e-9);
      assert.ok(Math.abs(y + h / 2 - boss.y - boss.h / 2) < 1e-9);
      assert.ok(Math.abs(w / h - spec.crop[2] / spec.crop[3]) < 1e-9, 'aspect ratio preserved');
      assert.ok(labels.includes(def.label));
      if (phase > 1) assert.ok(labels.includes(phase === 2 ? def.phase2Text : def.phase3Text));
      assert.ok(rectangles.some(r => r[0] === boss.x && r[1] === boss.y - 10 && r[2] === boss.w / 2 && r[3] === 6), 'health bar remains accurate');
      fixedTarget = draws[0].args.slice(5);
    }
    draw(boss, 3, 0.5);
    assert.deepEqual(draws[0].args.slice(1, 5), bossSpriteSourceRect(spec, 4));
    assert.deepEqual(draws[0].args.slice(5), fixedTarget, 'frame changes cannot move or resize the art');
    draw({ ...boss, hitTimer: 0, flashTimer: 0 }, 1);
    assert.equal(draws.length, 1); assert.equal(draws[0].filter, 'none');
    motion.matches = true; draw(boss, 3, 1.5);
    assert.deepEqual(draws[0].args.slice(1, 5), bossSpriteSourceRect(spec, 0)); motion.matches = false;
    image.onerror(); draw(boss, 2);
    assert.equal(draws.length, 0); assert.ok(labels.includes(def.label));
    assert.ok(primitivePaths >= fallbackPaths, 'load failure retains the existing visible boss');
    assert.equal(JSON.stringify(boss), before, 'rendering never changes health, attacks, geometry or other boss state');
  }
  assert.equal(TestImage.instances.filter(i => i.src.includes('/boss-fleet/')).length, 6, 'one request per archetype across all phases and errors');
  const generic = Object.freeze({ ...spawnBossArchetype(BOSS_ARCHETYPE_DEFS[0], 5, 540), archetypeId: 'unknown', y: 80 });
  draw(generic, 1); assert.equal(draws.length, 0); assert.ok(labels.includes('BOSS '));
} finally {
  if (oldImage === undefined) delete globalThis.Image; else globalThis.Image = oldImage;
  if (oldMatchMedia === undefined) delete globalThis.matchMedia; else globalThis.matchMedia = oldMatchMedia;
}
console.log('PASS: real renderer maps all six bosses through three phases with stable crops, flashes, labels, HP bars and immutable gameplay state');
