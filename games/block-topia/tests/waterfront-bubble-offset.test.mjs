import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../waterfront/leader-dialog.js', import.meta.url), 'utf8');
const fn = source.slice(source.indexOf('function positionBubble()'), source.indexOf('\nfunction showSpeech'));
for (const zoom of [0.45, 1.6, 3]) test(`reply follows north sea translation at zoom ${zoom}`, () => {
  const bubble = { hidden: true, style: {}, offsetWidth: 100, offsetHeight: 30 };
  const context = { reply: { key: 'leader' }, keys: ['leader'], selectedAvatar: null,
    leaderStates: [{ offDutyUntil: 0, playingUntil: 0 }], selected: 'leader',
    details: { hidden: false, getBoundingClientRect: () => ({ left: 100, top: 120, width: 200 }) },
    factionHits: [{ index: 0, x: 200, y: 100 }], player: {x: 6,y: 3}, tileSize: 32,
    factionSpriteSize: 34, northSeaHeight: 192, mapWidth: 1000, mapHeight: 2000,
    map: { getBoundingClientRect: () => ({left: 0,top: -70*zoom,width: 1000*zoom,height: 2000*zoom}) },
    mapScroller: { getBoundingClientRect: () => ({left: 0,right: 2000,top: 0,bottom: 1500}) },
    mapViewport: { getBoundingClientRect: () => ({left: 0,top: 0,width: 2000}) }, bubble };
  vm.createContext(context);vm.runInContext(fn+';positionBubble()',context);
  assert.equal(bubble.hidden,false); // Without the offset this visible speaker's reply is hidden.
  assert.equal(bubble.style.top,Math.round((100-34+192-70)*zoom-8)+'px');
  context.selectedAvatar=0;vm.runInContext('positionBubble()',context);
  assert.equal(bubble.style.top,Math.round((3*32+22-34+192-70)*zoom-8)+'px');
  context.selectedAvatar=null;context.factionHits=[];vm.runInContext('positionBubble()',context);
  assert.equal(bubble.hidden,true);
  context.leaderStates[0].offDutyUntil = Date.now() + 60_000;
  vm.runInContext('positionBubble()', context);
  assert.equal(bubble.hidden, false);
  assert.equal(bubble.style.left, '200px');
  assert.equal(bubble.style.top, '112px');
});
