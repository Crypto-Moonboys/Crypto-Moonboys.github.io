import assert from 'node:assert/strict';
import sharp from 'sharp';
import { createWideFrames, WIDE_ART, WIDE_TYPES } from '../../../js/arcade/games/invaders/wide-frames.js';
const images=[];class Image {constructor(){images.push(this)}}
let repaint=0;const art=createWideFrames(Image,()=>repaint++),calls=[];
const ctx={save(){},restore(){},drawImage(...a){calls.push(a)}};
assert.equal(art.draw(ctx,'start',{x:0,y:0,w:456,h:100}),false);
images[0].naturalWidth=WIDE_ART.width;images[0].naturalHeight=WIDE_ART.height;images[0].onload();assert.equal(repaint,1);
globalThis.matchMedia=()=>({matches:true});
for(const id of Object.keys(WIDE_TYPES)){
 calls.length=0;assert.equal(art.draw(ctx,id,{x:0,y:0,w:456,h:100}),true);
 for(const [,x,y,w,h,dx,dy,dw,dh] of calls){assert.ok(x>=0&&x+w<=420,'reduced motion uses first frame');assert.ok(y>=0&&y+h<=504);assert.ok(dx>=0&&dx+dw<=456&&dy>=0&&dy+dh<=100);}
}
const {data,info}=await sharp(new URL('../../../art/invaders/popup-ui/wide-animated-master.png',import.meta.url).pathname).raw().toBuffer({resolveWithObject:true});
assert.equal(info.width,3780);assert.equal(info.height,504);
let changes=0;
for(let row=0;row<4;row++)for(let f=1;f<9;f++)for(let y=70;y<110;y++)for(let x=40;x<380;x++){
 const a=((row*126+y)*3780+x)*4,b=a+f*420*4;
 for(let c=0;c<4;c++)assert.equal(data[a+c],data[b+c],'text area does not move or pulse');
}
for(let i=0;i<420*4;i++)if(data[(30*3780)*4+i]!==data[(30*3780+840)*4+i])changes++;
assert.ok(changes>0,'frog/light animation has distinct frames');
console.log('PASS: wide frame bounds, first-frame reduced motion, load callback and stationary text areas');
