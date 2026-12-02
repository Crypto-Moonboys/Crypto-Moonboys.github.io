import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import sharp from 'sharp';
import { TILE_SHEETS, tileRect, levelTerrain, selectTerrainTile, createMazeTerrain } from '../js/arcade/games/pac-chain/terrain.js';

test('42-level cycle reaches every approved tile; brick accents stay restrained', () => {
  const used = new Set();
  for (let level = 1; level <= 42; level++) {
    let graffiti = 0;
    for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) for (const wall of [true, false]) {
      const tile = selectTerrainTile(level, x, y, wall);
      used.add(`${tile.sheet}:${tile.row}:${tile.column}`);
      assert.equal(tile.column < 3, wall);
      assert.deepEqual(tile, selectTerrainTile(level, x, y, wall));
      if (tile.row === 0 && tile.sheet !== 6) graffiti++;
    }
    if (levelTerrain(level).theme === 0) assert.ok(graffiti / 800 <= 0.20);
  }
  assert.equal(used.size, 252);
  assert.deepEqual(levelTerrain(43), levelTerrain(1));
});

test('all 252 source crops and runtime files are valid squares without sheet gutters', async () => {
  for (const url of TILE_SHEETS) {
    const file = url.slice(1);
    const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    assert.equal(info.width, 1254); assert.equal(info.height, 1254);
    for (let row = 0; row < 6; row++) for (let col = 0; col < 6; col++) {
      const [x, y, w, h] = tileRect(row, col);
      assert.equal(w, h); assert.ok(x >= 0 && y >= 0 && x + w <= info.width && y + h <= info.height);
      let transparent = 0;
      for (let py = y; py < y + h; py++) for (let px = x; px < x + w; px++) {
        if (data[(py * info.width + px) * 4 + 3] < 128) transparent++;
      }
      assert.ok(transparent / (w * h) < 0.005, `${file} ${row},${col}: crop includes gutter`);
    }
  }
});

test('cached terrain redraws on loads, walls, resize and level; not eaten pellets', () => {
  const requested = [], draws = [];
  const paint = { fillRect() {}, strokeRect() {}, drawImage(...args) { draws.push(args); } };
  const layer = { getContext: () => paint };
  const terrain = createMazeTerrain({ createCanvas: () => layer, createImage: () => { const image = {}; requested.push(image); return image; } });
  const ctx = { drawImage() {} };
  const maze = [[0, 1], [2, 3]];
  terrain.draw(ctx, maze, 1, 28);
  assert.equal(requested.length, 2);
  requested.forEach(image => image.onload());
  terrain.draw(ctx, maze, 1, 28); assert.equal(draws.length, 4);
  terrain.draw(ctx, maze, 1, 28); assert.equal(draws.length, 4);
  maze[0][1] = 3;
  terrain.draw(ctx, maze, 1, 28); assert.equal(draws.length, 4);
  maze[1][1] = 0;
  terrain.draw(ctx, maze, 1, 28); assert.equal(draws.length, 8);
  terrain.draw(ctx, maze, 1, 40); assert.equal(draws.length, 12);
  assert.equal(layer.width, 80);
  terrain.draw(ctx, maze, 2, 40); assert.equal(draws.length, 16);
  for (const args of draws) { assert.equal(args[3], args[4]); assert.equal(args[7], args[8]); }
  terrain.destroy(); assert.equal(layer.width, 0);
  assert.ok(requested.every(image => image.onload === null));
});

test('only approved source sheet hashes are included', async () => {
  const { createHash } = await import('node:crypto');
  const excluded = new Set([
    'exec-26d82c4c-66ef-4010-a8d1-fd534229ad54.png',
    'exec-03975eee-5cbd-474a-870a-bd1147da432d.png',
  ]);
  const provenance = JSON.parse(await fs.readFile('games/chain-maze/art/sources.json', 'utf8'));
  assert.equal(provenance.length, 7);
  for (const entry of provenance) {
    assert.ok(!excluded.has(entry.original));
    const bytes = await fs.readFile(entry.master);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256);
  }
});
