import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { ART_ASSETS, ART_SPRITES, ART_FRAMES } from '../js/arcade/games/pac-chain/game-art-data.js';
import { createGameArt, animationFrame, pulseAt, UPGRADE_ART } from '../js/arcade/games/pac-chain/game-art.js';
function harness(reduced = false) {
  const images = [], draws = [], stack = [];
  const ctx = { globalAlpha: 1, shadowBlur: 0,
    save(){stack.push([this.globalAlpha,this.shadowBlur]);},restore(){[this.globalAlpha,this.shadowBlur]=stack.pop();},
    drawImage(...args){draws.push({args,alpha:this.globalAlpha,blur:this.shadowBlur});},clearRect(){} };
  const art=createGameArt({createImage(){const image={};images.push(image);return image;},reducedMotion:()=>reduced});
  return {art,images,draws,ctx,load(){images.forEach(i=>i.onload?.());}};
}

test('all 183 sprite crops and five panel crops stay inside registered transparent runtime atlases',async()=>{
  const decoded={};for(const [key,url] of Object.entries(ART_ASSETS))decoded[key]=await sharp(url.slice(1)).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  let count=0;
  for(const sprite of Object.values(ART_SPRITES))for(const [x,y,w,h,ax,ay] of sprite.frames){
    const {info,data}=decoded[sprite.asset];
    assert.ok(x>=0&&y>=0&&x+w<=info.width&&y+h<=info.height);
    assert.ok(ax>=0&&ay>=0&&ax<=w&&ay<=h&&sprite.extent>0);
    let visible=0,clear=0;
    for(let py=y;py<y+h;py++)for(let px=x;px<x+w;px++){const a=data[(py*info.width+px)*4+3];if(a>=128)visible++;if(a<=8)clear++;}
    assert.ok(visible>0);assert.ok(clear>0);count++;
  }
  assert.equal(count,183);assert.equal(UPGRADE_ART.length,7);
  for(const key of UPGRADE_ART)assert.equal(ART_SPRITES[key].frames.length,16);
  const info=decoded.frames.info;
  for(const [x,y,w,h] of Object.values(ART_FRAMES))assert.ok(x>=0&&y>=0&&x+w<=info.width&&y+h<=info.height);
});

test('world frames freeze paused while upgrade cards animate, with bounded local glow and preserved aspect ratio',()=>{
  const h=harness();assert.equal(h.images.length,0);
  assert.equal(h.art.draw(h.ctx,'power',20,20,24),false);h.load();h.art.draw(h.ctx,'power',20,20,24);
  const first=h.draws.at(-1);h.art.tick(.2,true,false);h.art.draw(h.ctx,'power',20,20,24);assert.notEqual(h.draws.at(-1).args[1],first.args[1]);
  const paused=h.draws.at(-1);h.art.tick(.4,true,true);h.art.draw(h.ctx,'power',20,20,24);assert.equal(h.draws.at(-1).args[1],paused.args[1]);assert.equal(h.draws.at(-1).alpha,paused.alpha);
  h.art.draw(h.ctx,'speed',64,64,96,{ui:true});h.load();h.art.draw(h.ctx,'speed',64,64,96,{ui:true});const card=h.draws.at(-1);
  h.art.tick(.2,true,true);h.art.draw(h.ctx,'speed',64,64,96,{ui:true,selected:true});assert.notEqual(h.draws.at(-1).args[1],card.args[1]);assert.ok(h.draws.at(-1).blur>card.blur);
  for(const {args:a,alpha,blur} of h.draws){assert.ok(Math.abs(a[7]/a[8]-a[3]/a[4])<1e-9);assert.ok(alpha>=0.75&&alpha<=1);assert.ok(blur<=10);}
  assert.equal(h.ctx.globalAlpha,1);assert.equal(h.ctx.shadowBlur,0);
});

test('reduced motion freezes frames and pulse; failed upgrade sheet uses static icon',()=>{
  const h=harness(true);h.art.draw(h.ctx,'speed',0,0,80);h.load();h.art.draw(h.ctx,'speed',0,0,80);const first=h.draws.at(-1);
  h.art.tick(5,true,false);h.art.draw(h.ctx,'speed',0,0,80);assert.deepEqual(h.draws.at(-1),first);
  h.images[0].onerror();assert.equal(h.art.draw(h.ctx,'speed',0,0,80),true);assert.ok(h.draws.at(-1).args[0].src.includes('icons-runtime'));
  assert.equal(animationFrame(16,9,8,true),0);assert.equal(pulseAt(9,true),1);
});

test('one-shot effects deduplicate rapid hits, expire, reset and clean up on destroy',()=>{
  const h=harness();h.art.emit('hit',3,4);h.art.emit('hit',3,4);h.load();h.art.drawEffects(h.ctx,44);assert.equal(h.draws.length,1);
  h.art.tick(.2,true,false);h.art.drawEffects(h.ctx,44);assert.equal(h.draws.length,2);assert.notEqual(h.draws[0].args[1],h.draws[1].args[1]);
  h.art.tick(.3,true,false);h.art.drawEffects(h.ctx,44);assert.equal(h.draws.length,2);
  for(let i=0;i<60;i++)h.art.emit('burst',i,1);h.draws.length=0;h.art.drawEffects(h.ctx,22);assert.equal(h.draws.length,48);
  h.art.reset();h.draws.length=0;h.art.drawEffects(h.ctx,22);assert.equal(h.draws.length,0);
  h.art.destroy();assert.equal(h.art.draw(h.ctx,'power',0,0,10),false);assert.ok(h.images.every(i=>i.onload===null&&i.onerror===null));
});
