export const FRAME_PARTS_URL = '/games/chain-maze/art/shell-frame-parts-runtime.webp';
export const SHELL_ICONS_URL = '/games/chain-maze/art/shell-icons-runtime.webp';
export const FRAME_TONES = ['cyan', 'gold', 'purple', 'red', 'green', 'silver'];
export const FRAME_COLORS = { cyan: '#36dfff', gold: '#ffc440', purple: '#d15cff', red: '#ff5549', green: '#83ee49', silver: '#b4eaff' };
// Eight independently packed pieces per row. Corners and rails retain their
// original pixels; the transparent centre is deliberately not a frame piece.
export const FRAME_PARTS = {
  tl: [64, 64, 128, 128], tr: [320, 64, 128, 128],
  bl: [576, 64, 128, 128], br: [832, 64, 128, 128],
  top: [1024, 64, 256, 128], bottom: [1280, 64, 256, 128],
  left: [1600, 0, 128, 256], right: [1856, 0, 128, 256],
};

export function drawModularFrame(ctx, image, tone, x, y, width, height, cornerSize = 24) {
  if (!(width > 0 && height > 0 && cornerSize > 0)) return;
  const row = Math.max(0, FRAME_TONES.indexOf(tone));
  const unit = Math.min(cornerSize, width / 2, height / 2), scale = unit / 128;
  function part(key, dx, dy, fraction = 1) {
    const [sx, sy, w, h] = FRAME_PARTS[key];
    const sw = w * (key === 'top' || key === 'bottom' ? fraction : 1);
    const sh = h * (key === 'left' || key === 'right' ? fraction : 1);
    ctx.drawImage(image, sx, sy + row * 256, sw, sh, dx, dy, sw * scale, sh * scale);
  }
  part('tl', x, y); part('tr', x + width - unit, y);
  part('bl', x, y + height - unit); part('br', x + width - unit, y + height - unit);
  const tileLength = unit * 2;
  // Repeat at a fixed scale. A short final segment crops source pixels rather
  // than squeezing an entire rail into the remaining space.
  for (let offset = 0; offset < width - unit * 2 - 0.00001; offset += tileLength) {
    const fraction = Math.min(tileLength, width - unit * 2 - offset) / tileLength;
    part('top', x + unit + offset, y, fraction);
    part('bottom', x + unit + offset, y + height - unit, fraction);
  }
  for (let offset = 0; offset < height - unit * 2 - 0.00001; offset += tileLength) {
    const fraction = Math.min(tileLength, height - unit * 2 - offset) / tileLength;
    part('left', x, y + unit + offset, fraction);
    part('right', x + width - unit, y + unit + offset, fraction);
  }
}

export function createModularFrames({ createImage = () => new Image(), onLoad = () => {} } = {}) {
  let image = null, ready = false, disposed = false;
  return {
    draw(ctx, tone, x, y, width, height, cornerSize = 24) {
      if (disposed) return false;
      if (!image) {
        image = createImage();
        image.onload = () => { if (!disposed) { ready = true; onLoad(); } };
        image.onerror = () => { ready = false; };
        image.src = FRAME_PARTS_URL;
      }
      if (!ready) return false;
      drawModularFrame(ctx, image, tone, x, y, width, height, cornerSize);
      return true;
    },
    destroy() { disposed = true; ready = false; if (image) image.onload = image.onerror = null; image = null; },
  };
}
