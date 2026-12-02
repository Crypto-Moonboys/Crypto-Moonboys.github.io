import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import sharp from 'sharp';
import { drawModularFrame, createModularFrames, FRAME_TONES, FRAME_PARTS, FRAME_PARTS_URL, SHELL_ICONS_URL } from '../js/arcade/games/pac-chain/modular-frames.js';
import { BOOST_ICONS, popupTone, controlIcon } from '../js/arcade/games/pac-chain/shell-art.js';

test('every panel size repeats rails without stretching corners or final edge pieces', () => {
  for (const [w,h,u] of [[216,340,22],[420,73,18],[320,210,22],[123,47,10],[129,154,12],[17,9,4],[680,500,24]]) {
    const calls=[]; drawModularFrame({drawImage(...a){calls.push(a);}}, {}, 'gold', 3, 7, w, h, u);
    const scale=Math.min(u,w/2,h/2)/128;
    assert.ok(calls.length>=4);
    for(const [,sx,sy,sw,sh,dx,dy,dw,dh] of calls){
      assert.ok(Math.abs(dw/sw-scale)<1e-9 && Math.abs(dh/sh-scale)<1e-9,'one uniform scale for every piece');
      assert.ok(dx>=3 && dy>=7 && dx+dw<=w+3+1e-8 && dy+dh<=h+7+1e-8,'nothing exceeds panel bounds');
      assert.ok(sx>=0&&sy>=0&&sx+sw<=2048&&sy+sh<=1536);
    }
    assert.equal(calls[0][7],Math.min(u,w/2,h/2));
    assert.equal(calls[1][7],calls[0][7]);
  }
  const calls=[];drawModularFrame({drawImage(...a){calls.push(a);}}, {}, 'cyan', 0,0,123,47,10);
  assert.ok(calls.some(a=>a[3]!==128&&a[3]!==256),'last horizontal rail is cropped, not squeezed');
});

test('all 48 packed parts exactly preserve the source frame pixels and all 24 icons have alpha margins', async () => {
  const packed=FRAME_PARTS_URL.slice(1), source='games/chain-maze/art/shell-frame-source-master.png';
  const original={tl:[0,0,128,128],tr:[384,0,128,128],bl:[0,384,128,128],br:[384,384,128,128],top:[128,0,256,128],bottom:[128,384,256,128],left:[0,128,128,256],right:[384,128,128,256]};
  for(let row=0;row<FRAME_TONES.length;row++)for(const [key,[x,y,width,height]] of Object.entries(FRAME_PARTS)){
    const [ox,oy]=original[key];
    const expected=await sharp(source).extract({left:(row%3)*512+ox,top:Math.floor(row/3)*512+oy,width,height}).raw().toBuffer();
    const actual=await sharp(packed).extract({left:x,top:y+row*256,width,height}).raw().toBuffer();
    // Transparent RGB may be normalized by lossless WebP; visible pixels and alpha must match.
    for(let i=0;i<actual.length;i+=4){assert.equal(actual[i+3],expected[i+3]);if(actual[i+3])assert.deepEqual(actual.subarray(i,i+3),expected.subarray(i,i+3));}
  }
  for(let i=0;i<24;i++){
    const {data,info}=await sharp(SHELL_ICONS_URL.slice(1)).extract({left:(i%6)*256,top:Math.floor(i/6)*256,width:256,height:256}).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    let visible=0,clear=0;for(let p=3;p<data.length;p+=info.channels){if(data[p]>128)visible++;if(data[p]===0)clear++;}
    assert.ok(visible>300&&clear>300,`icon ${i} has a visible object and transparent gutter`);
  }
});

test('loading and failure keep fallback UI available; disposal detaches image callbacks', () => {
  const images=[],ctx={drawImage(){}};let loads=0;
  const frames=createModularFrames({createImage(){const image={};images.push(image);return image;},onLoad(){loads++;}});
  assert.equal(frames.draw(ctx,'red',0,0,320,210),false);assert.equal(images.length,1);
  images[0].onload();assert.equal(frames.draw(ctx,'red',0,0,320,210),true);assert.equal(loads,1);
  images[0].onerror();assert.equal(frames.draw(ctx,'red',0,0,320,210),false);
  frames.destroy();assert.equal(images[0].onload,null);assert.equal(frames.draw(ctx,'red',0,0,320,210),false);
});

test('notice colours and dynamic control icons represent their real UI state', () => {
  assert.equal(popupTone('CHAOS MODE'),'red');assert.equal(popupTone('QUEST COMPLETE'),'gold');
  assert.equal(popupTone('BRANCH PATHS OPEN'),'purple');assert.equal(popupTone('QUEST ACTIVE'),'cyan');
  assert.equal(Object.keys(BOOST_ICONS).length,8);
  const node=(id,label,paused=false)=>({id,getAttribute(){return label;},classList:{contains(){return paused;}},matches(){return false;}});
  assert.equal(controlIcon(node('overlay-btn-mute','Turn on game sound')),17);
  assert.equal(controlIcon(node('overlay-btn-mute','Turn off game sound')),16);
  assert.equal(controlIcon(node('overlay-btn-pause','Pause/Resume',true)),13);
  assert.equal(controlIcon(node('overlay-btn-pause','Pause/Resume',false)),14);
});

test('skin is page-scoped, preserves widths and includes reduced-motion and cleanup paths', () => {
  const css=fs.readFileSync('css/chain-maze-shell-art.css','utf8'), code=fs.readFileSync('js/arcade/games/pac-chain/shell-art.js','utf8');
  assert.match(css,/prefers-reduced-motion:reduce/);assert.match(css,/max-width:320px/);assert.match(css,/width:216px/);
  assert.match(code,/getElementById\('pacCanvas'\)/);assert.match(code,/observer\.disconnect\(\)/);assert.match(code,/resize\.disconnect\(\)/);
  assert.doesNotMatch(code,/setActiveModifier|clearActiveModifier|unlockModifier/);
});
