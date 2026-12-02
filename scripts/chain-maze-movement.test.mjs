import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { moveGhostOnGrid } from '../js/arcade/games/pac-chain/ghost-movement.js';
const source = fs.readFileSync('js/arcade/games/pac-chain/bootstrap.js', 'latin1');
const layouts = vm.runInNewContext(source.slice(source.indexOf('  const MAZE_BASE'), source.indexOf('  const upgradeDefs')) + '\nMAZE_POOL;');
const epsilon = 1e-7;
const close = (a,b) => assert.ok(Math.abs(a-b)<epsilon, `${a} != ${b}`);
const actor = (x,y,dx=0,dy=0) => ({x,y,px:(x+0.5)*44,py:(y+0.5)*44,dx,dy,mutationData:{},targetPatrolIndex:0,frightened:0});
function runtime(maze, ghost) {
  const state={maze,cell:44,dt:0.025,player:{x:3,y:3,dx:1,dy:0},ghosts:[ghost],levelState:{teleportTunnels:false},director:{intensity:100}};
  let seed=12345;
  const math=Object.create(Math); math.random=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296);
  const context={state,COLS:20,ROWS:20,TUNNEL_ROW:10,Math:math,moveGhostOnGrid,tileCenter:(t,c)=>(t+0.5)*c,randomOpenTile:()=>({x:1,y:1}),spawnGhost(){},addBanner(){}};
  const wall=source.slice(source.indexOf('  function isWall('),source.indexOf('  function recountPellets'));
  const movement=source.slice(source.indexOf('  function moveActor('),source.indexOf('  function updatePlayer('));
  vm.runInNewContext(wall+movement+'\nthis.move=moveActor;this.decide=ghostDecision;this.abilities=updateGhostAbilities;',context);
  return context;
}

test('turn waits for the junction centre and uses the remaining distance after turning',()=>{
  const g=actor(1.65,1,1,0);const decisions=[];
  const open=new Set(['1,1','2,1','2,2','2,3']);
  moveGhostOnGrid(g,0.6,44,(x,y)=>!open.has(`${x},${y}`),g=>{decisions.push([g.x,g.y]);g.dx=0;g.dy=1;});
  assert.deepEqual(decisions,[[2,1]]);close(g.x,2);close(g.y,1.25);close(g.px,110);close(g.py,77);
  moveGhostOnGrid(g,0.2,44,()=>false,()=>assert.fail('mid-segment turn'));
  close(g.x,2);close(g.y,1.45);
});

test('large steps cross multiple centres without cutting corners or dropping travel distance',()=>{
  const g=actor(1,1);const points=[];
  moveGhostOnGrid(g,3.4,44,()=>false,g=>{points.push([g.x,g.y]);g.dx=g.y===1&&g.x<3?1:0;g.dy=g.dx?0:1;});
  assert.deepEqual(points,[[1,1],[2,1],[3,1],[3,2]]);close(g.x,3);close(g.y,2.4);
});

test('blocked routes stop at the last open centre; a dead end can reverse',()=>{
  const g=actor(1,1,1,0);
  moveGhostOnGrid(g,2.2,44,(x)=>x>=2,()=>{});close(g.x,1);close(g.y,1);assert.equal(g.dx,0);
  moveGhostOnGrid(g,0.3,44,()=>false,g=>{g.dx=-1;g.dy=0;});close(g.x,0.7);close(g.y,1);
});

test('all enemy types stay on corridor centrelines across every layout and high-speed turns',()=>{
  for(const maze of layouts)for(const archetype of ['chaser','ambusher','patrol','random','hunter','splitter','healer','glitch','elite']) {
    const g={...actor(1,1),archetype,isElite:archetype==='elite',eliteHp:30,eliteMaxHp:100};
    const r=runtime(maze,g);
    for(let i=0;i<600;i++) {
      r.state.player={x:i%18+1,y:Math.floor(i/18)%18+1,dx:1,dy:0};
      r.move(g,i%2?4.2:22,0.05,false,r.decide);
      assert.ok(Math.abs(g.x-Math.round(g.x))<epsilon || Math.abs(g.y-Math.round(g.y))<epsilon,`${archetype}: ${g.x},${g.y}`);
      const x=Math.round(g.x),y=Math.round(g.y);
      if(x>=0&&x<20)assert.notEqual(maze[y][x],0,`${archetype} entered wall ${x},${y}`);
      if(g.dx)close(g.y,Math.round(g.y));if(g.dy)close(g.x,Math.round(g.x));
      close(g.px,(g.x+0.5)*44);close(g.py,(g.y+0.5)*44);
    }
  }
});

test('ability timers tick once per update, independently of the number of junctions crossed',()=>{
  for(const [archetype,key] of [['splitter','splitCd'],['healer','healCd'],['glitch','teleportCd']]) {
    const g={...actor(1,1),archetype,[key]:5,tempSpeedMult:1};const r=runtime(layouts[0],g);
    r.abilities(g);close(g[key],4.975);
    r.move(g,50,0.05,false,r.decide);close(g[key],4.975);
  }
  const g={...actor(1,1),archetype:'elite',isElite:true,eliteHp:30,eliteMaxHp:100,tempSpeedMult:1};const r=runtime(layouts[0],g);
  r.abilities(g);close(g.tempSpeedMult,1.35);r.move(g,50,0.05,false,r.decide);close(g.tempSpeedMult,1.35);
});

test('tunnel wrap, teleport destinations, resize and intentional phasing retain aligned coordinates',()=>{
  const g={...actor(0,10,-1,0),archetype:'chaser'};const r=runtime(layouts[0],g);
  r.move(g,4,0.05,false,()=>{});close(g.x,19);close(g.py,10.5*44);
  g.x=1;g.y=1;g.px=66;g.py=66;r.state.levelState.teleportTunnels=true;
  r.move(g,0,0,false,r.decide);close(g.x,18);close(g.y,18);
  r.state.cell=20;g.px=(g.x+0.5)*20;g.py=(g.y+0.5)*20;r.state.levelState.teleportTunnels=false;
  g.mutationData.isPhasing=true;
  r.move(g,4,0.05,true,r.decide);close(g.px,(g.x+0.5)*20);close(g.py,(g.y+0.5)*20);
});
