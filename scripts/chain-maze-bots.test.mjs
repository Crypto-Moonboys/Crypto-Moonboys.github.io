import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { BOT_FRAMES } from '../js/arcade/games/pac-chain/bot-frames.js';
import { BOT_URLS, createBotSprites, directionRow, enemyBotKind } from '../js/arcade/games/pac-chain/bot-sprites.js';

test('directions and enemy families cover player and every enemy archetype', () => {
  assert.deepEqual([[0,-1],[0,1],[-1,0],[1,0]].map(([x,y])=>directionRow(x,y)), [0,1,2,3]);
  assert.equal(directionRow(0,0,2),2);
  for (const archetype of ['chaser','elite']) assert.equal(enemyBotKind({archetype}),'red');
  for (const archetype of ['patrol','splitter','healer']) assert.equal(enemyBotKind({archetype}),'green');
  for (const archetype of ['hunter','ambusher','random','glitch']) assert.equal(enemyBotKind({archetype}),'blue');
  assert.equal(enemyBotKind({archetype:'random',isElite:true}),'red');
});

test('all 96 frames contain transparent margins and intact visible subjects', async () => {
  for (const [kind,url] of Object.entries(BOT_URLS)) {
    const {data,info}=await sharp(url.slice(1)).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    assert.equal(info.width,1536);assert.equal(info.height,1024);
    assert.equal(BOT_FRAMES[kind].anchors.length,24);
    for(let row=0;row<4;row++)for(let col=0;col<6;col++) {
      let visible=0,clear=0,border=0;
      for(let y=0;y<256;y++)for(let x=0;x<256;x++) {
        const a=data[((row*256+y)*1536+col*256+x)*4+3];
        // Generated alpha may retain near-invisible antialiasing (up to 3%).
        if(a>=128)visible++;if(a<=8)clear++;
        if((x===0||y===0||x===255||y===255)&&a>=128)border++;
      }
      assert.ok(visible>5000 && clear>15000,`${kind} frame ${row},${col}`);
      assert.equal(border,0,`${kind} frame clipping`);
    }
  }
});

test('renderer animates motion, freezes stationary/paused poses, keeps square frames, falls back on failures', () => {
  const images=[],draws=[];
  const sprites=createBotSprites(()=>{const image={};images.push(image);return image;});
  const ctx={drawImage(...args){draws.push(args);}};
  const a={px:100,py:100,dx:1,dy:0};
  assert.equal(sprites.draw(ctx,a,'player',28,0,true),false);
  images[0].onload();
  assert.equal(sprites.draw(ctx,a,'player',28,0,true),true);
  a.px=101;sprites.draw(ctx,a,'player',28,0.3,true);
  assert.equal(draws.at(-1)[1],3*256);assert.equal(draws.at(-1)[2],3*256);
  sprites.draw(ctx,a,'player',28,0.4,true);assert.equal(draws.at(-1)[1],3*256);
  a.px=102;sprites.draw(ctx,a,'player',28,0.5,false);assert.equal(draws.at(-1)[1],3*256);
  for(const d of draws){assert.equal(d[3],d[4]);assert.equal(d[7],d[8]);}
  images[1].onerror();assert.equal(sprites.draw(ctx,a,'red',28,1,true),false);
  sprites.destroy();assert.equal(sprites.draw(ctx,a,'player',28,1,true),false);
  assert.ok(images.every(image=>image.onload===null&&image.onerror===null));
});
