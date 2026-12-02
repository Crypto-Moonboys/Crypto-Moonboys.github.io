import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createHudPlacement, findHudBlock, hudPixelRect } from '../js/arcade/games/pac-chain/hud-placement.js';

const source = fs.readFileSync('js/arcade/games/pac-chain/bootstrap.js', 'latin1');
const layouts = vm.runInNewContext(source.slice(source.indexOf('  const MAZE_BASE'), source.indexOf('  const upgradeDefs')) + '\nMAZE_POOL;');
function assertWalls(maze, block) {
  assert.ok(block);
  for (let y = block.y; y < block.y + block.height; y++) {
    for (let x = block.x; x < block.x + block.width; x++) assert.equal(maze[y][x], 0);
  }
  for (const cell of [16, 28, 44, 64]) {
    const r = hudPixelRect(block, cell);
    assert.ok(r.x > block.x * cell && r.y > block.y * cell);
    assert.ok(r.x + r.width < (block.x + block.width) * cell);
    assert.ok(r.y + r.height < (block.y + block.height) * cell);
  }
}

test('HUD uses a central solid wall strip in every built-in level at every display scale', () => {
  for (const maze of layouts) {
    const block = findHudBlock(maze);
    assertWalls(maze, block);
    assert.deepEqual(block, { x:7, y:11, width:6, height:1 });
  }
});

test('pellet collection keeps the HUD steady; opening its walls immediately relocates it', () => {
  const maze = structuredClone(layouts[0]), placement = createHudPlacement();
  const initial = placement.get(maze);
  maze[1][1] = 3; maze[2][1] = 3;
  assert.equal(placement.get(maze), initial);
  for (let x = initial.x; x < initial.x + initial.width; x++) maze[initial.y][x] = 3;
  const moved = placement.get(maze);
  assert.notDeepEqual(moved, initial); assertWalls(maze, moved);
  assert.deepEqual(placement.get(layouts[1]), initial);
});

test('live maze mutations never put the HUD on pellets, power cells or open corridors', () => {
  let seed = 12345;
  const random = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296);
  for (const layout of layouts) {
    const maze = structuredClone(layout), placement = createHudPlacement();
    for (let i = 0; i < 300; i++) {
      maze[1 + Math.floor(random() * 18)][1 + Math.floor(random() * 18)] = Math.floor(random() * 4);
      const block = placement.get(maze);
      if (block) assertWalls(maze, block);
    }
  }
  assert.equal(findHudBlock(Array.from({ length:20 }, () => Array(20).fill(3))), null);
  assert.equal(findHudBlock([]), null); assert.equal(hudPixelRect(null, 28), null);
});

test('HUD rendering clips its frame and glow inside the selected walls and uses the off-board fallback when none fit', () => {
  const clips = [], frames = [], texts = [];
  const ctx = { save(){}, restore(){}, beginPath(){}, clip(){}, rect(...r){ clips.push(r); }, fillRect(){}, fillText(text){texts.push(text);}, measureText(text){return {width:text.length * 6};} };
  const state = { maze:structuredClone(layouts[0]), cell:28, width:560, director:{intensity:74}, lives:3, player:{shieldCharges:2}, levelState:{modifiers:[]} };
  const fallback = { hidden:true, textContent:'' };
  const runtime = { state, ctx, hudPlacement:createHudPlacement(), hudPixelRect, hudFallbackEl:fallback, clamp:(n,min,max)=>Math.max(min,Math.min(n,max)), gameArt:{frame(...args){frames.push(args.slice(2));},draw(){}} };
  vm.runInNewContext(source.slice(source.indexOf('  function panelText('), source.indexOf('  function drawStartOverlay(')) + '\nthis.render=drawHudOverlay;', runtime);
  runtime.render();
  const box = hudPixelRect(findHudBlock(state.maze), 28);
  assert.deepEqual(clips[0], [box.x,box.y,box.width,box.height]);
  assert.deepEqual(frames[0], clips[0]); assert.equal(fallback.hidden, true);
  assert.ok(texts.some(text=>text.includes('Intensity 74')));
  state.cell=8;runtime.render();assert.equal(fallback.hidden,false);assert.equal(frames.length,1);
  state.maze = Array.from({length:20},()=>Array(20).fill(3));
  runtime.render(); assert.equal(frames.length,1); assert.equal(fallback.hidden,false);
  assert.match(fallback.textContent,/Intensity 74\s+Lives 3\s+Shield 2/);
});

test('finishing a notification does not schedule recovery messages or sound, while queued events still display', () => {
  const shown = [], cues = [];
  const state = { floatingTexts:[], feedback:{flash:0,warningDim:0,bossFlash:0}, screenPulse:0,
    activeBanner:null, bannerTimer:0, bannerQueue:[{text:'Golden pellet spawned',kind:'event',ttl:2.1},{text:'Shield absorbed impact',kind:'event',ttl:2.1}] };
  let cleared=0;
  const runtime = { state, setBanner(text){shown.push(text);}, clearBanner(){cleared++;}, cue(name){cues.push(name);}, addBanner(s,text,kind){s.bannerQueue.push({text,kind,ttl:2.1});} };
  vm.runInNewContext(source.slice(source.indexOf('  function updateEffects('), source.indexOf('  function rollUpgradeChoices(')) + '\nthis.tick=(dt)=>{updateEffects(dt);updateBanners(dt);};',runtime);
  for(let i=0;i<2400;i++) runtime.tick(0.05);
  assert.deepEqual(shown,['Golden pellet spawned','Shield absorbed impact']);
  assert.deepEqual(cues,[]);assert.equal(cleared,2);
  assert.equal(state.bannerQueue.length,0);assert.equal(state.activeBanner,null);
});

test('fullscreen scaling reserves the notice strip and applies the same dimensions to board and strip', () => {
  const properties = {}, notice = { offsetHeight:52, style:{} };
  const stage = { clientWidth:1400, clientHeight:900 };
  const card = { querySelector(){return {offsetHeight:0};} };
  const overlay = { classList:{contains(){return true;}}, querySelector(){return stage;} };
  const state = { cell:28, ghosts:[], floatingTexts:[], player:null };
  const canvas = { style:{setProperty(k,v){properties[k]=v;}} };
  const runtime = { state,canvas,noticeEl:notice,COLS:20,ROWS:20,ui:{card},document:{getElementById(){return overlay;}},window:{innerHeight:960} };
  vm.runInNewContext(source.slice(source.indexOf('  function applyScale('), source.indexOf('  function updateDirector(')) + '\nthis.resize=applyScale;',runtime);
  runtime.resize();
  assert.equal(canvas.width,canvas.height);
  assert.ok(canvas.height+notice.offsetHeight+6<=stage.clientHeight);
  assert.equal(properties['--cmz-board-size'],notice.style.width);
  assert.equal(canvas.style.width,notice.style.width);
  stage.clientWidth=360;stage.clientHeight=650;runtime.resize();
  assert.ok(canvas.width<=stage.clientWidth);assert.ok(canvas.height+58<=stage.clientHeight);
  assert.equal(properties['--cmz-board-size'],notice.style.width);
  stage.clientWidth=640;stage.clientHeight=230;runtime.resize();
  assert.ok(canvas.width<=stage.clientWidth);assert.ok(canvas.height+58<=stage.clientHeight);
});
