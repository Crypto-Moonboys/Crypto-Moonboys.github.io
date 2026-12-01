// Nine frames per colour; immutable rims and blank centres, animated faces/lamps.
export const WIDE_ART = {src:'/art/invaders/popup-ui/wide-animated-runtime.webp?v=wide-20261201',width:2520,height:336,cellW:280,cellH:84,frames:9};
export const WIDE_TYPES = {wave:0,start:0,pause:0,boss:1,warning:1,gameOver:1,event:2,emp:3,panic:3,modifier:3};
export function createWideFrames(ImageCtor, repaint = () => {}, animate = () => {}) {
  let image,ready=false,timer=null;
  const reduced=()=>globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  function draw(ctx,id,box) {
    if (!(id in WIDE_TYPES)) return false;
    if (!image && ImageCtor) {
      image=new ImageCtor();
      image.onload=()=>{ready=image.naturalWidth===WIDE_ART.width&&image.naturalHeight===WIDE_ART.height;repaint();};
      image.src=WIDE_ART.src;
    }
    if (!ready) return false;
    const frame=reduced()?0:Math.floor(performance.now()/140)%9;
    const sx=frame*420,sy=WIDE_TYPES[id]*126;
    // Fixed-width ends and crest: only empty centre/rim strips can extend.
    const edge=Math.min(24,box.w/6),top=52,bottom=26;
    const xs=[0,30,170,250,390,420],dx=[0,edge,box.w/2-32.5,box.w/2+32.5,box.w-edge,box.w];
    const ys=[0,64,[114,108,108,100][WIDE_TYPES[id]],126],dy=[0,top,box.h-bottom,box.h];
    ctx.save();ctx.imageSmoothingEnabled=false;
    for(let y=0;y<3;y++)for(let x=0;x<5;x++)if(dx[x+1]>dx[x]&&dy[y+1]>dy[y])ctx.drawImage(image,(sx+xs[x])*2/3,(sy+ys[y])*2/3,(xs[x+1]-xs[x])*2/3,(ys[y+1]-ys[y])*2/3,box.x+dx[x],box.y+dy[y],dx[x+1]-dx[x],dy[y+1]-dy[y]);
    ctx.restore();
    if(!reduced()&&timer===null&&typeof window!=='undefined')timer=setTimeout(()=>{timer=null;if(!document.hidden)animate();},140);
    return true;
  }
  return {draw};
}
