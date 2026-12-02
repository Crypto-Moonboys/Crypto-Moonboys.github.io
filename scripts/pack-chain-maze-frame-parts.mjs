import sharp from 'sharp';
import { FRAME_PARTS, FRAME_TONES } from '../js/arcade/games/pac-chain/modular-frames.js';

// Repack without resampling or alpha compositing: every visible source pixel
// remains identical. The original generated atlas is retained as a master.
const source = 'games/chain-maze/art/shell-frame-source-master.png';
const output = 'games/chain-maze/art/shell-frame-parts-master.png';
const { data, info } = await sharp(source).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
if (info.width !== 1536 || info.height !== 1024) throw new Error('Unexpected frame source dimensions');
const offsets = { tl:[0,0], tr:[384,0], bl:[0,384], br:[384,384], top:[128,0], bottom:[128,384], left:[0,128], right:[384,128] };
const packed = Buffer.alloc(2048 * 1536 * 4);
for (let row = 0; row < FRAME_TONES.length; row++) {
  for (const [key, [dx, dy, width, height]] of Object.entries(FRAME_PARTS)) {
    const [ox, oy] = offsets[key], sx = (row % 3) * 512 + ox, sy = Math.floor(row / 3) * 512 + oy;
    for (let y = 0; y < height; y++) {
      const from = ((sy + y) * info.width + sx) * 4;
      data.copy(packed, ((dy + row * 256 + y) * 2048 + dx) * 4, from, from + width * 4);
    }
  }
}
await sharp(packed, { raw: { width:2048, height:1536, channels:4 } }).png().toFile(output);
console.log('Packed 48 unscaled corner/rail pieces from the six original frames.');
