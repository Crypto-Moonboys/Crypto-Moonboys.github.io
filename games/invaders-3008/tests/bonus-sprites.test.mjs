import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import sharp from 'sharp';
import {BONUS_SPRITE,BONUS_ROWS,bonusSourceRect,createBonusSpriteLoader} from '../../../js/arcade/games/invaders/bonus-sprites.js';
import {POWERUP_TYPES,makeDroppedPowerup} from '../../../js/arcade/games/invaders/powerup-system.js';
const root=new URL('../../../',import.meta.url);
assert.deepEqual(Object.keys(BONUS_ROWS),POWERUP_TYPES);
assert.equal(makeDroppedPowerup(10,20).r,10,'pickup radius unchanged');
assert.equal(bonusSourceRect('unknown',0),null);
assert.equal(bonusSourceRect('__proto__',0),null);
for(const type of POWERUP_TYPES) {
 for(let f=0;f<8;f++)assert.deepEqual(bonusSourceRect(type,f/8),[f*100+10,BONUS_ROWS[type]*100+10,80,80]);
 assert.deepEqual(bonusSourceRect(type,1),bonusSourceRect(type,0));
 assert.deepEqual(bonusSourceRect(type,.8,true),bonusSourceRect(type,0));
 for(const t of [undefined,NaN,Infinity,-5])assert.deepEqual(bonusSourceRect(type,t),bonusSourceRect(type,0));
}
class TestImage {
 static all=[];
 constructor(){TestImage.all.push(this);}
 load(w=800,h=500){this.naturalWidth=w;this.naturalHeight=h;this.onload?.();}
}
const loader=createBonusSpriteLoader(TestImage);
assert.equal(TestImage.all.length,0);
const entry=loader.get();assert.equal(entry.status,'loading');entry.image.load();assert.equal(entry.status,'ready');
assert.equal(loader.get(),entry);
const bad=createBonusSpriteLoader(TestImage).get();bad.image.load(1600,1000);assert.equal(bad.status,'error');
const failedLoader=createBonusSpriteLoader(TestImage);const failed=failedLoader.get();failed.image.onerror();assert.equal(failed.status,'error');assert.equal(failedLoader.get(),failed);
assert.equal(createBonusSpriteLoader(null).get().status,'unsupported');

const originalImage=globalThis.Image,originalMatchMedia=globalThis.matchMedia;
try {
 globalThis.Image=TestImage;const motion={matches:false};globalThis.matchMedia=()=>motion;
 const {createRenderer}=await import('../../../js/arcade/games/invaders/render-system.js');
 const draws=[],labels=[],stack=[],props={globalAlpha:1,filter:'none',imageSmoothingEnabled:true};
 const ctx=new Proxy(props,{get(t,k){
  if(k in t)return t[k];
  if(k==='save')return()=>stack.push({...props});
  if(k==='restore')return()=>Object.assign(props,stack.pop());
  if(k==='drawImage')return(...args)=>draws.push({args,smoothing:props.imageSmoothingEnabled});
  if(k==='fillText')return t=>labels.push(t);
  if(k==='measureText')return t=>({width:String(t).length*8});
  if(k==='createLinearGradient'||k==='createRadialGradient')return()=>({addColorStop(){}});
  return()=>{};
 }});
 const items=Object.freeze(POWERUP_TYPES.map((type,i)=>Object.freeze({type,x:80+i*80,y:300,r:10})));
 const state=Object.freeze({running:true,elapsed:0,wave:1,player:{x:250,y:590,w:36,h:20},invaders:[],bunkers:[],stars:[],bullets:[],invBullets:[],miniEnemies:[],asteroids:[],powerupItems:items,particles:[],scoreTexts:[],hitFlashes:[],activePowerups:new Map(),waveIntroTimer:0,streak:0,lives:3});
 const renderer=createRenderer(ctx,540,660);
 renderer.draw(state);assert.ok(labels.includes('SH'),'loading keeps existing readable circles');
 const image=TestImage.all.find(i=>i.src===BONUS_SPRITE.src && i!==entry.image && i!==bad.image && i!==failed.image);
 assert.ok(image); image.load();
 const before=JSON.stringify(items);
 for(let frame=0;frame<8;frame++) {
  draws.length=0;renderer.draw({...state,elapsed:frame/8});
  const orbs=draws.filter(d=>d.args[0]===image);assert.equal(orbs.length,5);
  orbs.forEach((d,i)=>{
   assert.deepEqual(d.args.slice(1,5),bonusSourceRect(items[i].type,frame/8));
   assert.deepEqual(d.args.slice(5),[items[i].x-12,items[i].y-12,24,24]);
   assert.equal(d.smoothing,false);
  });
 }
 motion.matches=true;draws.length=0;renderer.draw({...state,elapsed:.75});
 for(const d of draws.filter(d=>d.args[0]===image))assert.equal(d.args[1],10);
 assert.equal(JSON.stringify(items),before,'rendering never mutates pickup state');
 assert.equal(stack.length,0);assert.equal(props.imageSmoothingEnabled,true);
} finally {globalThis.Image=originalImage;globalThis.matchMedia=originalMatchMedia;}
console.log('PASS: all five bonus types and 40 frames wired through real renderer, immutable hitboxes, reduced motion and loading/error fallbacks');

const manifest=JSON.parse(await readFile(new URL('data/runtime-image-manifest.json',root)));
const asset=manifest.assets.find(a=>a.output===BONUS_SPRITE.src.slice(1).split('?')[0]);
assert.equal(asset.mode,'lossless');assert.deepEqual(asset.sprite,{columns:8,rows:5});
const master=await sharp(new URL(asset.source,root).pathname).metadata();assert.equal(master.width,1600);assert.equal(master.height,1000);
const {data,info}=await sharp(new URL(asset.output,root).pathname).ensureAlpha().raw().toBuffer({resolveWithObject:true});
assert.equal(info.width,800);assert.equal(info.height,500);
const expected=await sharp(new URL(asset.source,root).pathname).resize(800,500,{kernel:'nearest'}).ensureAlpha().raw().toBuffer();
for(let p=0;p<data.length;p+=4){assert.equal(data[p+3],expected[p+3]);if(data[p+3])for(let c=0;c<3;c++)assert.equal(data[p+c],expected[p+c]);}
for(const type of POWERUP_TYPES)for(let f=0;f<8;f++) {
 const [sx,sy,sw,sh]=bonusSourceRect(type,f/8);let visible=0;
 for(let y=BONUS_ROWS[type]*100;y<(BONUS_ROWS[type]+1)*100;y++)for(let x=f*100;x<(f+1)*100;x++) {
  if(!data[(y*800+x)*4+3])continue;visible++;
  assert.ok(x>=sx&&x<sx+sw&&y>=sy&&y<sy+sh,'all art stays inside its frame crop');
 }
 assert.ok(visible>3000,'nonempty orb in every frame');
}
console.log('PASS: exact 8x5 grid, 40 isolated crops, registered lossless runtime and alpha preservation');
