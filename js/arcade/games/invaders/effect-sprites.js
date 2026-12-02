/** Six weapon/effect designs, six animation cells per row; collision geometry unchanged. */
export function createEffectSprites(ImageCtor = globalThis.Image) {
  let image, ready = false;
  return function draw(ctx,row,time,x,y,w,h) {
    if (!image && ImageCtor) {
      image = new ImageCtor();
      image.onload = () => { ready = image.naturalWidth === 600 && image.naturalHeight === 600; };
      image.src = '/art/invaders/effects/effect-atlas-runtime.webp?v=20261202';
    }
    if (!ready) return false;
    const frame = Math.floor(Math.max(0,time || 0)*8)%6;
    ctx.save();ctx.imageSmoothingEnabled=false;
    ctx.drawImage(image,frame*100+10,row*100+10,80,80,x,y,w,h);
    ctx.restore();return true;
  };
}
