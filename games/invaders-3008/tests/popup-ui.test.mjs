import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { POPUP_FRAMES, POPUP_SHEETS, createPopupUI, frameContent, cleanPopupText } from '../../../js/arcade/games/invaders/popup-ui.js';
import { BOSS_ARCHETYPE_DEFS } from '../../../js/arcade/games/invaders/boss-archetypes.js';
import { WAVE_MODIFIER_DEFS, SURPRISE_EVENT_DEFS } from '../../../js/arcade/games/invaders/event-system.js';
import { MILESTONE_DEFS } from '../../../js/arcade/games/invaders/meta-system.js';
import { FACTION_DEFS } from '../../../js/arcade/systems/faction-effect-system.js';
import { UPGRADE_DEFS, RISK_REWARD_DEFS } from '../../../js/arcade/games/invaders/upgrade-system.js';
const root = new URL('../../../',import.meta.url);
const manifest=JSON.parse(await readFile(new URL('data/runtime-image-manifest.json',root)));
assert.equal(Object.keys(POPUP_FRAMES).length,18);
const pixels={};
for(const [id,sheet] of Object.entries(POPUP_SHEETS)) {
  const output=sheet.src.split('?')[0].slice(1), entry=manifest.assets.find(a=>a.output===output);
  assert.equal(entry.mode,'lossless');
  const runtime=await sharp(new URL(output,root).pathname).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const master=await sharp(new URL(entry.source,root).pathname).ensureAlpha().raw().toBuffer();
  assert.equal(runtime.info.width,sheet.width); assert.equal(runtime.info.height,sheet.height);
  let transparent=0;
  for(let p=0;p<master.length;p+=4) {
    assert.equal(runtime.data[p+3],master[p+3]);
    if(!master[p+3]) transparent++;
    else for(let c=0;c<3;c++) assert.equal(runtime.data[p+c],master[p+c]);
  }
  assert.ok(transparent>sheet.width*sheet.height*.2,'real transparent gutters');
  pixels[id]=runtime;
}
for(const [id,[sheet,[x,y,w,h],[sx,sy,sw,sh]]] of Object.entries(POPUP_FRAMES)) {
  const {data,info}=pixels[sheet];
  assert.ok(x>=0&&y>=0&&x+w<=info.width&&y+h<=info.height,id+' crop in atlas');
  assert.ok(sx>x&&sy>y&&sx+sw<x+w&&sy+sh<y+h,id+' safe inset');
  let opaque=0;
  for(let py=sy;py<sy+sh;py++) for(let px=sx;px<sx+sw;px++) if(data[(py*info.width+px)*4+3]>=240) opaque++;
  assert.ok(opaque/(sw*sh)>.99,id+' text area is opaque');
}

const stack=[], textDraws=[], imageDraws=[];
const props={font:'12px monospace'};
const ctx=new Proxy(props,{get(t,k){
  if(k in t)return t[k];
  if(k==='save')return()=>stack.push({...props});
  if(k==='restore')return()=>Object.assign(props,stack.pop());
  if(k==='measureText')return v=>({width:String(v).length*parseFloat(props.font)*.75});
  if(k==='fillText')return(text,x,y)=>textDraws.push({text,x,y,width:ctx.measureText(text).width,size:parseFloat(props.font)});
  if(k==='drawImage')return(...args)=>imageDraws.push(args);
  return()=>{};
}});
class TestImage {
  static instances=[];
  constructor(){TestImage.instances.push(this);}
  load(sheet){Object.assign(this,{naturalWidth:sheet.width,naturalHeight:sheet.height});this.onload();}
}
const ui=createPopupUI(TestImage);
const bootstrap=await readFile(new URL('js/arcade/games/invaders/bootstrap.js',root),'utf8');
const events=await readFile(new URL('js/arcade/games/invaders/event-system.js',root),'utf8');
const fixed=[...new Set([...bootstrap.matchAll(/addFloatingText\('([^']+)'/g),...events.matchAll(/addFloatingText\('([^']+)'/g)].map(m=>m[1]))];
const notices=[...BOSS_ARCHETYPE_DEFS.map(d=>['boss',d.warningText]),...WAVE_MODIFIER_DEFS.map(d=>['modifier',d.label]),
  ...SURPRISE_EVENT_DEFS.map(d=>['event','CHAOS: '+d.label]),...fixed.map(t=>['warning',t]),
  ...Object.values(FACTION_DEFS).filter(d=>d.bonusText).map(d=>['warning',d.bonusText]),
  ...MILESTONE_DEFS.map(d=>['milestone',d.text])];
assert.equal(notices.length,51);
for(const width of [320,540,1024]) for(const [id,value] of [...notices,['combo','COMBO x99999999'],['score','+999999999999'],['wave','WAVE 10000'],['boss','BOSS WAVE 10000\nIncoming threat!']]) {
  textDraws.length=0;
  const box=ui.message(ctx,id,value,{x:width/2,y:0,maxWidth:width-24,size:12});
  const safe=frameContent(id,box);
  for(const t of textDraws) {
    assert.ok(t.x-t.width/2>=safe.x-.01&&t.x+t.width/2<=safe.x+safe.w+.01,id+' horizontal fit');
    assert.ok(t.y-t.size/2>=safe.y-.01&&t.y+t.size/2<=safe.y+safe.h+.01,id+' vertical fit');
  }
  assert.equal(textDraws.map(t=>t.text).join('').replace(/\s/g,''),cleanPopupText(value).replace(/\s/g,''),'no dropped text');
}
for(const image of TestImage.instances) image.load(POPUP_SHEETS[image.src.includes('notifications')?'notifications':'panels']);
for(const id of Object.keys(POPUP_FRAMES)) ui.panel(ctx,id,{x:0,y:0,w:450,h:280});
assert.ok(imageDraws.length>=18*9,'all 18 frames draw loaded artwork');
for(const [image,sx,sy,sw,sh,dx,dy,dw,dh] of imageDraws) {
  assert.ok(sx>=0&&sy>=0&&sx+sw<=image.naturalWidth+.001&&sy+sh<=image.naturalHeight+.001);
  assert.ok(dw>0&&dh>0);
}
// All existing card copy fits the reserved slots, including the narrow layout.
for(const W of [320,540]) {
  const cardW=(W-52)/3, area=frameContent('upgradeCard',{x:0,y:0,w:cardW,h:330},.20);
  for(const def of UPGRADE_DEFS) {
    assert.equal(ui.text(ctx,def.label,{...area,h:48},{size:14,minSize:11}).overflow,false,def.id+' label');
    assert.equal(ui.text(ctx,def.desc,{...area,h:76},{size:12,minSize:10}).overflow,false,def.id+' description');
  }
  const risk=frameContent('riskCard',{x:0,y:0,w:(W-54)/2,h:280},.24);
  for(const def of RISK_REWARD_DEFS) {
    assert.equal(ui.text(ctx,def.label,{...risk,h:48},{size:16,minSize:12}).overflow,false,def.id+' risk label');
    assert.equal(ui.text(ctx,def.desc,{...risk,h:90},{size:13,minSize:11}).overflow,false,def.id+' risk description');
  }
}
let y=410;
for(const m of MILESTONE_DEFS) {
  const box=ui.message(ctx,'milestone',m.text,{x:270,y,maxWidth:508,size:11,scale:.04,padding:8});
  y+=box.h+3;
}
assert.ok(y<=632,'six milestones fit above restart instruction');
const missing=createPopupUI(null);assert.doesNotThrow(()=>missing.message(ctx,'warning','Still readable',{x:270,y:0,maxWidth:500}));
// An unavailable decorative icon must behave exactly like no icon: no draw,
// no reserved gap, and unchanged text. Model the browser's failed-image throw.
const iconContext = new Proxy(ctx, { get(target,key) {
  if (key === 'drawImage') return (image,...args) => {
    assert.ok(image.complete && image.naturalWidth > 0 && image.naturalHeight > 0,
      'browser would throw InvalidStateError for a broken image');
    imageDraws.push([image,...args]);
  };
  return target[key];
} });
const iconUI = createPopupUI(null);
const iconMessage = 'Blockchain Furies: Speed and revenge chain active';
const iconOptions = {x:270,y:64,maxWidth:516,size:12};
textDraws.length=0;
const noIconBox=iconUI.message(iconContext,'warning',iconMessage,iconOptions);
const noIconText=textDraws.map(t=>({...t}));
for (const icon of [null,
  {complete:false,naturalWidth:0,naturalHeight:0},
  {complete:false,naturalWidth:32,naturalHeight:32},
  {complete:true,naturalWidth:0,naturalHeight:0},
  {complete:true,naturalWidth:32,naturalHeight:0}]) {
  textDraws.length=0; imageDraws.length=0;
  assert.deepEqual(iconUI.message(iconContext,'warning',iconMessage,{...iconOptions,icon}),noIconBox);
  assert.equal(imageDraws.length,0,'unavailable icon never reaches drawImage');
  assert.deepEqual(textDraws,noIconText,'unavailable icon reserves no space');
}
const readyIcon={complete:true,naturalWidth:32,naturalHeight:32};
textDraws.length=0; imageDraws.length=0;
const readyBox=iconUI.message(iconContext,'warning',iconMessage,{...iconOptions,icon:readyIcon});
assert.equal(imageDraws.length,1,'loaded icon renders once');
assert.equal(imageDraws[0][0],readyIcon);
const readyArea=frameContent('warning',readyBox);
for(const t of textDraws) assert.ok(t.x-t.width/2>=readyArea.x+22-.01 &&
  t.x+t.width/2<=readyArea.x+readyArea.w+.01,'loaded icon retains its text-safe gap');
console.log('PASS: pending, broken and zero-size faction icons fall back to full-width text; ready icon renders');
assert.equal(stack.length,0);
console.log('PASS: 18 alpha/crop-safe frames; 51 notices + dynamic numbers; 17 upgrades + 6 risks; six-toast stack; image fallback');
