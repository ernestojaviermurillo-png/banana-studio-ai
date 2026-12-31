// Eliminación de fondos (imagen y video) 100 % local, sin costo ni internet.
import { maskAlpha, removeFlatBackground } from './core.js';

let segmenterPromise = null;
const BASE = new URL('.', import.meta.url).href;

async function segmenter() {
  segmenterPromise ??= (async () => {
    const vision = await import(new URL('../vendor/vision.mjs', BASE).href);
    const fileset = await vision.FilesetResolver.forVisionTasks(new URL('../vendor/wasm', BASE).href);
    const options = (delegate) => ({
      baseOptions: { modelAssetPath: new URL('../vendor/selfie.tflite', BASE).href, delegate },
      runningMode: 'IMAGE', outputCategoryMask: true, outputConfidenceMasks: false,
    });
    try { return await vision.ImageSegmenter.createFromOptions(fileset, options('GPU')); }
    catch { return await vision.ImageSegmenter.createFromOptions(fileset, options('CPU')); }
  })();
  segmenterPromise.catch(() => { segmenterPromise = null; });
  return segmenterPromise;
}

export async function warmUp() { try { await segmenter(); } catch (e) { console.warn('Motor local no disponible:', e.message); } }

function personAlpha(result, w, h) {
  const masks = result.confidenceMasks;
  if (masks?.length) {
    const cw = masks[0].width, ch = masks[0].height;
    // El modelo selfie devuelve [fondo, persona]. Se decide por la confianza en el centro.
    const a0 = masks[0].getAsFloat32Array(), a1 = masks[Math.min(1, masks.length - 1)].getAsFloat32Array();
    const center = (((h >> 1) * ch / h) | 0) * cw + ((w >> 1) * cw / w);
    const [person, list] = masks.length > 1 && a0[center] > a1[center] ? [a0, masks[0]] : [a1, masks[masks.length - 1]];
    return (i) => {
      const x = Math.min(list.width - 1, (((i % w) + 0.5) * list.width / w) | 0);
      const y = Math.min(list.height - 1, ((((i / w) | 0) + 0.5) * list.height / h) | 0);
      return maskAlpha(person[y * list.width + x]);
    };
  }
  const cat = result.categoryMask;
  if (!cat) throw new Error('El modelo no devolvió máscara.');
  const data = cat.getAsUint8Array(), cw = cat.width, ch = cat.height;
  let personIndex = 1;
  for (let n = 0; n < 256; n++) if (data.includes(n) && n !== 0) { personIndex = n; break; }
  return (i) => (data[Math.min(ch - 1, ((((i / w) | 0) + 0.5) * ch / h) | 0) * cw + Math.min(cw - 1, (((i % w) + 0.5) * cw / w) | 0)] === personIndex ? 255 : 0);
}

export async function cutout(canvas, mode = 'person', tolerance = 40) {
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  const image = ctx.getImageData(0, 0, w, h);
  if (mode === 'flat') {
    removeFlatBackground(image.data, w, h, tolerance);
    ctx.putImageData(image, 0, 0);
    return;
  }
  const seg = await segmenter();
  const result = seg.segment(canvas);
  try {
    const alphaOf = personAlpha(result, w, h);
    const d = image.data;
    for (let i = 0, p = 0; p < w * h; p++, i += 4) d[i + 3] = alphaOf(p);
    ctx.putImageData(image, 0, 0);
  } finally {
    result.categoryMask?.close?.(); result.confidenceMasks?.forEach((m) => m.close?.());
    for (const k of Object.keys(result)) if (k !== 'categoryMask' && k !== 'confidenceMasks' && result[k]?.close) result[k].close();
  }
}

export function fillBackground(canvas, kind, value = '#000000', image = null) {
  const { width: w, height: h } = canvas;
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  const c = out.getContext('2d');
  if (kind === 'image' && image) {
    const s = Math.max(w / image.width, h / image.height);
    const dw = image.width * s, dh = image.height * s;
    c.drawImage(image, (w - dw) / 2, (h - dh) / 2, dw, dh);
  } else if (kind === 'gradient') {
    const g = c.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, value); g.addColorStop(1, '#7c5cff'); c.fillStyle = g; c.fillRect(0, 0, w, h);
  } else { c.fillStyle = value; c.fillRect(0, 0, w, h); }
  c.drawImage(canvas, 0, 0);
  return out;
}
