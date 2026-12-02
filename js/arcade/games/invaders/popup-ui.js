import { createWideFrames, WIDE_TYPES } from './wide-frames.js?v=wide-20261201';
/** Space-meme frames. Crop and text-safe rectangles are measured in master pixels.
 * Nine-slicing stretches only blank centres; portraits, rims and corners retain
 * their aspect ratio. Runtime never downloads the PNG masters. */
const ROOT = '/art/invaders/popup-ui/';
export const POPUP_SHEETS = {
  notifications: { src: ROOT + 'notifications-runtime.webp?v=popup-ui-20261201', width: 1536, height: 1024 },
  panels: { src: ROOT + 'panels-runtime.webp?v=popup-ui-20261201', width: 1254, height: 1254 },
};
// [sheet, crop x/y/w/h, safe x/y/w/h]. Safe coordinates are absolute in the sheet.
export const POPUP_FRAMES = {
  wave: ['notifications', [0,115,512,186], [181,170,280,83]],
  boss: ['notifications', [529,48,482,272], [572,178,389,80]],
  warning: ['notifications', [1024,68,512,241], [1113,170,322,84]],
  event: ['notifications', [0,404,512,223], [119,480,269,105]],
  modifier: ['notifications', [521,382,495,240], [565,487,397,106]],
  combo: ['notifications', [1018,376,518,260], [1071,492,406,83]],
  score: ['notifications', [0,751,512,193], [115,808,286,84]],
  emp: ['notifications', [518,730,501,230], [612,800,304,90]],
  panic: ['notifications', [1020,732,516,211], [1160,803,334,79]],
  milestone: ['panels', [0,0,376,385], [119,143,133,121]],
  start: ['panels', [382,8,470,337], [444,159,348,130]],
  pause: ['panels', [855,32,399,291], [907,169,291,104]],
  gameOver: ['panels', [0,414,407,326], [46,562,305,104]],
  summary: ['panels', [408,379,444,370], [457,479,344,207]],
  upgrade: ['panels', [861,368,393,381], [911,485,287,204]],
  upgradeCard: ['panels', [20,786,322,424], [63,902,234,234]],
  risk: ['panels', [360,796,545,384], [427,944,404,174]],
  riskCard: ['panels', [916,783,331,443], [963,897,229,216]],
};

export function cleanPopupText(text) {
  return String(text ?? '').replace(/×/g, 'x').replace(/[—–·]/g, ' - ')
    .replace(/[^\x20-\x7e\n]/g, '').replace(/ +/g, ' ').trim();
}

/** Full text, including long unbroken values: no ellipsis or lost words. */
export function wrapPopupText(ctx, text, width) {
  const lines = [];
  for (const paragraph of cleanPopupText(text).split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      if (line && ctx.measureText(line + ' ' + word).width > width) {
        lines.push(line); line = '';
      }
      for (const char of (line ? ' ' : '') + word) {
        if (line && ctx.measureText(line + char).width > width) {
          lines.push(line); line = '';
        }
        line += char;
      }
    }
    lines.push(line);
  }
  return lines;
}

export function frameInsets(id, scale = 0.24) {
  const [, [x,y,w,h], [sx,sy,sw,sh]] = POPUP_FRAMES[id];
  return { left: (sx-x)*scale, top: (sy-y)*scale,
    right: (x+w-sx-sw)*scale, bottom: (y+h-sy-sh)*scale };
}

export function frameContent(id, box, scale = 0.24) {
  const i = frameInsets(id, scale);
  return { x: box.x+i.left+4, y: box.y+i.top+4,
    w: box.w-i.left-i.right-8, h: box.h-i.top-i.bottom-8 };
}

export function createPopupUI(ImageCtor = globalThis.Image, { onLoad = () => {}, onAnimate = () => {} } = {}) {
  const images = new Map();
  const wide = createWideFrames(ImageCtor, onLoad, onAnimate);
  function get(sheet) {
    if (!ImageCtor) return null;
    if (!images.has(sheet)) {
      const image = new ImageCtor();
      const entry = { image, ready: false };
      images.set(sheet, entry);
      image.decoding = 'async';
      image.onload = () => { entry.ready = image.naturalWidth === POPUP_SHEETS[sheet].width && image.naturalHeight === POPUP_SHEETS[sheet].height; onLoad(); };
      image.onerror = () => { entry.ready = false; };
      image.src = POPUP_SHEETS[sheet].src;
    }
    return images.get(sheet).ready ? images.get(sheet).image : null;
  }
  function panel(ctx, id, box, scale = 0.24) {
    if (box.w > 516) box = {...box, x:box.x+(box.w-516)/2, w:516};
    const [sheet, [x,y,w,h], [sx,sy,sw,sh]] = POPUP_FRAMES[id];
    const i = frameInsets(id, scale);
    const image = get(sheet);
    ctx.save(); ctx.shadowBlur = 0;
    if (image && box.w > i.left+i.right && box.h > i.top+i.bottom) {
      const xs = [x,sx,sx+sw,x+w], ys = [y,sy,sy+sh,y+h];
      const dx = [box.x,box.x+i.left,box.x+box.w-i.right,box.x+box.w];
      const dy = [box.y,box.y+i.top,box.y+box.h-i.bottom,box.y+box.h];
      ctx.imageSmoothingEnabled = false;
      for (let row=0; row<3; row++) for (let col=0; col<3; col++) {
        const sw = xs[col+1]-xs[col], sh = ys[row+1]-ys[row];
        const dw = dx[col+1]-dx[col], dh = dy[row+1]-dy[row];
        // Keep central crests proportional; extend plain rim either side.
        if (col===1 && row!==1) {
          const cap=sw*0.15, middle=sw-2*cap, target=Math.min(middle*scale,dw);
          const source=[xs[col],xs[col]+cap,xs[col]+sw-cap,xs[col+1]];
          const dest=[dx[col],dx[col]+(dw-target)/2,dx[col]+(dw+target)/2,dx[col+1]];
          for(let k=0;k<3;k++) if(dest[k+1]>dest[k]) ctx.drawImage(image,
            source[k],ys[row],source[k+1]-source[k],sh,dest[k],dy[row],dest[k+1]-dest[k],dh);
        } else if(row===1 && col!==1) {
          const cap=sh*0.15, middle=sh-2*cap, target=Math.min(middle*scale,dh);
          const source=[ys[row],ys[row]+cap,ys[row]+sh-cap,ys[row+1]];
          const dest=[dy[row],dy[row]+(dh-target)/2,dy[row]+(dh+target)/2,dy[row+1]];
          for(let k=0;k<3;k++) if(dest[k+1]>dest[k]) ctx.drawImage(image,
            xs[col],source[k],sw,source[k+1]-source[k],dx[col],dest[k],dw,dest[k+1]-dest[k]);
        } else ctx.drawImage(image,xs[col],ys[row],sw,sh,dx[col],dy[row],dw,dh);
      }
    } else {
      ctx.fillStyle = '#080e20'; ctx.fillRect(box.x,box.y,box.w,box.h);
      ctx.strokeStyle = '#566c87'; ctx.lineWidth = 1; ctx.strokeRect(box.x,box.y,box.w,box.h);
    }
    ctx.restore();
    return frameContent(id,box,scale);
  }
  function text(ctx, value, area, { size=12, minSize=10, color='#f4f7ff', family='"Share Tech Mono", "Courier New", monospace', align='center' } = {}) {
    ctx.save(); ctx.shadowBlur = 0;
    let lines, lineHeight;
    for (;;) {
      ctx.font = `${size}px ${family}`;
      lines = wrapPopupText(ctx,value,area.w);
      lineHeight = Math.ceil(size*1.25);
      if (lines.length*lineHeight <= area.h || size <= minSize) break;
      size--;
    }
    // Consumers size panels for their longest content. Never silently clip text.
    ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle';
    const x = align === 'left' ? area.x : area.x+area.w/2;
    const y = area.y+(area.h-lines.length*lineHeight)/2+lineHeight/2;
    lines.forEach((line,n)=>ctx.fillText(line,x,y+n*lineHeight));
    ctx.restore();
    return { lines, size, lineHeight, overflow: lines.length*lineHeight > area.h };
  }
  function message(ctx,id,value,{ x,y,maxWidth,width,size=12,color='#f4f7ff',scale=0.24,icon=null,padding=16 }={}) {
    ctx.save(); ctx.font = `${size}px "Share Tech Mono", "Courier New", monospace`;
    maxWidth = Math.min(maxWidth, 516);
    const useWide = maxWidth >= 300 && scale >= 0.2 && id in WIDE_TYPES;
    const i = useWide ? {left:24,right:24,top:52,bottom:26} : frameInsets(id,scale);
    // Cached faction images can still be loading or have failed permanently.
    const iconReady = Boolean(icon && icon.complete && icon.naturalWidth > 0 && icon.naturalHeight > 0);
    const iconSpace = iconReady ? 22 : 0;
    const natural = Math.max(...cleanPopupText(value).split('\n').map(t=>ctx.measureText(t).width));
    const w = useWide ? maxWidth : Math.min(maxWidth, width || Math.max(130,natural+i.left+i.right+24+iconSpace));
    const contentW = w-i.left-i.right-8-iconSpace;
    const lines = wrapPopupText(ctx,value,contentW);
    const h = lines.length*Math.ceil(size*1.25)+i.top+i.bottom+padding;
    const box = { x: x-w/2, y, w, h };
    const area = useWide ? widePanel(ctx,id,box) : panel(ctx,id,box,scale);
    if (iconReady) {
      ctx.drawImage(icon,area.x,area.y+(area.h-18)/2,18,18);
      area.x += iconSpace; area.w -= iconSpace;
    }
    text(ctx,value,area,{size,minSize:size,color}); ctx.restore();
    return box;
  }
  function widePanel(ctx,id,box) {
    if (!wide.draw(ctx,id,box)) { ctx.save();ctx.fillStyle='#080e20';ctx.fillRect(box.x,box.y,box.w,box.h);ctx.restore(); }
    return {x:box.x+28,y:box.y+56,w:box.w-56,h:box.h-86};
  }
  return { panel, text, message, widePanel };
}
