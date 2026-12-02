import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { relocateGhosts } from '../js/arcade/games/pac-chain/respawn.js';
const source = fs.readFileSync('js/arcade/games/pac-chain/bootstrap.js', 'latin1');
const layouts = vm.runInNewContext(source.slice(source.indexOf('  const MAZE_BASE'), source.indexOf('  const upgradeDefs')) + '\nMAZE_POOL;');
const player = { x: 10, y: 16 };

test('every layout places a full 19-ghost pack on distinct open tiles at least 8 cells away', () => {
  for (const maze of layouts) {
    const ghosts = Array.from({length:19}, (_,i)=>({x:10,y:16,dx:1,dy:0,id:i,eliteHp:80,mutationData:{phaseTimer:2}}));
    const boss = ghosts[18];
    relocateGhosts(maze, player, ghosts, 28);
    assert.equal(new Set(ghosts.map(g=>`${g.x},${g.y}`)).size,19);
    for (const g of ghosts) {
      assert.notEqual(maze[g.y][g.x],0);
      assert.ok(Math.hypot(g.x-player.x,g.y-player.y)>=8);
      assert.equal(g.px,(g.x+0.5)*28); assert.equal(g.py,(g.y+0.5)*28);
      assert.equal(g.dx,0);assert.equal(g.dy,0);assert.equal(g.eliteHp,80);
      assert.deepEqual(g.mutationData,{phaseTimer:2});
    }
    assert.equal(ghosts[18],boss);
  }
});

test('modified walls stay blocked, dead ghosts stay dead, short maze uses farthest legal tile',()=>{
  const maze=Array.from({length:5},()=>Array(5).fill(0));maze[1][1]=3;maze[1][2]=3;maze[3][3]=3;
  const dead={x:1,y:1,dead:true},live={x:1,y:1};
  relocateGhosts(maze,{x:1,y:1},[dead,live],40);
  assert.deepEqual(dead,{x:1,y:1,dead:true});assert.equal(live.x,3);assert.equal(live.y,3);assert.equal(live.px,140);
  assert.doesNotThrow(()=>relocateGhosts([[0,0,0],[0,3,0],[0,0,0]],{x:1,y:1},[live],28));
});

test('life loss calls relocation and collision processing stops after respawn',()=>{
  const begin=source.indexOf('  function onPlayerHit()');const end=source.indexOf('  function updateGhosts',begin);
  const hit=source.slice(begin,end);
  const state={player:{shieldCharges:0},run:{shieldCharges:0,revives:0},lives:3,feedback:{},ghosts:[{x:10,y:16}],maze:layouts[0],cell:28};
  const context={state,gameArt:{emit(){}},relocateGhosts,playGameSound(){},addBanner(){},cue(){},onGameOver(){state.isGameOver=true;},spawnPlayer(){state.player={...player,shieldCharges:0};}};
  vm.runInNewContext(hit+'\nonPlayerHit();',context);
  assert.equal(state.lives,2);assert.ok(Math.hypot(state.ghosts[0].x-10,state.ghosts[0].y-16)>=8);
  assert.match(source,/if \(state.isGameOver \|\| respawned\) return;/);
  state.player.shieldCharges=1;const before={...state.ghosts[0]};vm.runInNewContext(hit+'\nonPlayerHit();',context);
  assert.equal(state.lives,2);assert.deepEqual(state.ghosts[0],before);
  state.lives=1;state.run.revives=1;vm.runInNewContext(hit+'\nonPlayerHit();',context);
  assert.equal(state.lives,1);assert.equal(state.run.revives,0);
  assert.ok(Math.hypot(state.ghosts[0].x-10,state.ghosts[0].y-16)>=8);
});
