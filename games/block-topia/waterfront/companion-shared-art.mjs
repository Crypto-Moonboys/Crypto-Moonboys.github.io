const PORTRAIT_EDGE = 48;
const SHEET_EDGE = 64;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/u;

export function normalizeSharedArt(type, art) {
  if (!art || typeof art !== 'object') return null;
  if (type === 'esp32') {
    return ['egg', 'face'].includes(art.variant) ? { variant: art.variant } : null;
  }
  const { width, height, pixels, variant } = art;
  const validSize = type === 'sprite'
    ? width === SHEET_EDGE && height === SHEET_EDGE
    : Number.isInteger(width) && Number.isInteger(height) &&
      width >= 1 && width <= PORTRAIT_EDGE && height >= 1 && height <= PORTRAIT_EDGE;
  if (!validSize || typeof pixels !== 'string') return null;
  const bytes = width * height * 4;
  const padding = (3 - bytes % 3) % 3;
  if (pixels.length !== Math.ceil(bytes / 3) * 4 || !BASE64.test(pixels) ||
      pixels.endsWith('='.repeat(padding + 1)) || padding && !pixels.endsWith('='.repeat(padding))) return null;
  if (type === 'walker' && !['harbor', 'trainer'].includes(variant)) return null;
  return type === 'walker' ? { width, height, pixels, variant } : { width, height, pixels };
}

export function captureSharedArt(appearance) {
  if (appearance.type === 'esp32') return { variant: appearance.egg ? 'egg' : 'face' };
  const sheet = appearance.type === 'sprite';
  const image = sheet ? appearance.sheet : appearance.image;
  if (!image) return null;
  const sourceWidth = image.naturalWidth || image.width;
  const sourceHeight = image.naturalHeight || image.height;
  if (!sourceWidth || !sourceHeight) return null;
  const scale = PORTRAIT_EDGE / Math.max(sourceWidth, sourceHeight);
  const width = sheet ? SHEET_EDGE : Math.max(1, Math.round(sourceWidth * scale));
  const height = sheet ? SHEET_EDGE : Math.max(1, Math.round(sourceHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = !sheet;
  ctx.drawImage(image, 0, 0, width, height);
  const data = ctx.getImageData(0, 0, width, height).data;
  const pixels = btoa(String.fromCharCode(...data));
  return normalizeSharedArt(appearance.type, { width, height, pixels, variant: appearance.outfit ?? 'harbor' });
}

export function renderSharedArt(type, value) {
  const art = normalizeSharedArt(type, value);
  if (!art) return null;
  if (type === 'esp32') return { type, egg: art.variant === 'egg' };
  const canvas = document.createElement('canvas');
  canvas.width = art.width;
  canvas.height = art.height;
  const data = Uint8ClampedArray.from(atob(art.pixels), byte => byte.charCodeAt(0));
  canvas.getContext('2d').putImageData(new ImageData(data, art.width, art.height), 0, 0);
  if (type === 'sprite') return { type, sheet: canvas };
  return { type, image: canvas, outfit: art.variant };
}
