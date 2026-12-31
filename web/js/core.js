// Lógica pura, sin navegador: prompts, píxeles y archivos ZIP.
const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

export function composePrompt(f) {
  const parts = [];
  if (f.subject?.trim()) parts.push(f.subject.trim().replace(/[.\s]+$/, ''));
  if (f.setting?.trim()) parts.push(`Escenario: ${f.setting.trim()}`);
  if (f.style) parts.push(`Estilo: ${f.style}`);
  if (f.light) parts.push(`Iluminación: ${f.light}`);
  if (f.shot) parts.push(`Encuadre: ${f.shot}`);
  if (f.mood) parts.push(`Atmósfera: ${f.mood}`);
  if (f.text?.trim()) parts.push(`Incluye únicamente este texto, escrito exactamente así: "${f.text.trim()}"`);
  if (f.avoid?.trim()) parts.push(`Evita: ${f.avoid.trim()}`);
  return parts.length ? `${parts.join('. ')}.` : '';
}

export const NEUTRAL = { exposure: 0, contrast: 0, saturation: 0, warmth: 0, fade: 0, vignette: 0, sharpen: 0 };
export const LOOKS = {
  Original: {}, Nítido: { contrast: 14, saturation: 12, sharpen: 45 },
  Cálido: { warmth: 32, exposure: 5, saturation: 8 }, Frío: { warmth: -32, contrast: 8 },
  Cine: { contrast: 18, saturation: -18, warmth: 12, vignette: 45, fade: 10 },
  Mono: { saturation: -100, contrast: 18 }, Suave: { contrast: -14, fade: 24, exposure: 6 },
};

export function adjustPixels(d, w, h, options) {
  const o = { ...NEUTRAL, ...options };
  const gain = 2 ** (o.exposure / 50);
  const c = 1 + o.contrast / 100, s = 1 + o.saturation / 100, fade = o.fade / 100;
  const cx = w / 2, cy = h / 2, max = cx * cx + cy * cy;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      let r = d[i] * gain + o.warmth * 0.6, g = d[i + 1] * gain, b = d[i + 2] * gain - o.warmth * 0.6;
      r = (r - 128) * c + 128; g = (g - 128) * c + 128; b = (b - 128) * c + 128;
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = l + (r - l) * s; g = l + (g - l) * s; b = l + (b - l) * s;
      const v = o.vignette ? 1 - (o.vignette / 100) * (((x - cx) ** 2 + (y - cy) ** 2) / max) : 1;
      d[i] = clamp((r * (1 - fade) + 128 * fade) * v);
      d[i + 1] = clamp((g * (1 - fade) + 128 * fade) * v);
      d[i + 2] = clamp((b * (1 - fade) + 128 * fade) * v);
    }
  }
  if (o.sharpen) {
    const src = new Uint8ClampedArray(d), k = o.sharpen / 100, row = w * 4;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = (y * w + x) * 4;
      for (let n = i; n < i + 3; n++) d[n] = clamp(src[n] + k * (4 * src[n] - src[n - 4] - src[n + 4] - src[n - row] - src[n + row]));
    }
  }
  return d;
}

export function removeFlatBackground(d, w, h, tolerance = 40) {
  const border = [];
  for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) border.push(y * w, y * w + w - 1);
  const median = (n) => border.map((p) => d[p * 4 + n]).sort((a, b) => a - b)[border.length >> 1];
  const [r, g, b] = [median(0), median(1), median(2)];
  const distance = (p) => Math.hypot(d[p * 4] - r, d[p * 4 + 1] - g, d[p * 4 + 2] - b);
  const seen = new Uint8Array(w * h), queue = new Int32Array(w * h);
  let head = 0, tail = 0;
  const visit = (p) => {
    if (seen[p]) return;
    const dist = distance(p);
    if (dist > tolerance * 1.5) return;
    seen[p] = 1;
    d[p * 4 + 3] = dist <= tolerance ? 0 : Math.round(d[p * 4 + 3] * (dist - tolerance) / (tolerance * 0.5));
    if (dist <= tolerance) queue[tail++] = p;
  };
  border.forEach(visit);
  while (head < tail) {
    const p = queue[head++], x = p % w;
    if (x > 0) visit(p - 1);
    if (x < w - 1) visit(p + 1);
    if (p >= w) visit(p - w);
    if (p < w * (h - 1)) visit(p + w);
  }
  return d;
}

export function maskAlpha(confidence) {
  const t = Math.min(1, Math.max(0, (confidence - 0.25) / 0.5));
  return Math.round(255 * t * t * (3 - 2 * t));
}

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
export function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zip(files) {
  const enc = new TextEncoder(), chunks = [], central = [];
  let offset = 0;
  for (const { name, bytes } of files) {
    const n = enc.encode(name), crc = crc32(bytes);
    const header = (dir) => {
      const v = new DataView(new ArrayBuffer(dir ? 46 : 30));
      let p = 0;
      const u16 = (x) => { v.setUint16(p, x, true); p += 2; }, u32 = (x) => { v.setUint32(p, x, true); p += 4; };
      u32(dir ? 0x02014b50 : 0x04034b50); if (dir) u16(20);
      u16(20); u16(0x0800); u16(0); u16(0); u16(0x21); u32(crc); u32(bytes.length); u32(bytes.length); u16(n.length); u16(0);
      if (dir) { u16(0); u16(0); u16(0); u32(0); u32(offset); }
      return new Uint8Array(v.buffer);
    };
    central.push(header(true), n);
    chunks.push(header(false), n, bytes);
    offset += 30 + n.length + bytes.length;
  }
  const size = central.reduce((a, b) => a + b.length, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, size, true); end.setUint32(16, offset, true);
  const out = new Uint8Array(offset + size + 22);
  let p = 0;
  for (const c of [...chunks, ...central, new Uint8Array(end.buffer)]) { out.set(c, p); p += c.length; }
  return out;
}

export function unzip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), files = [], dec = new TextDecoder();
  let p = 0;
  while (p + 30 <= bytes.length && v.getUint32(p, true) === 0x04034b50) {
    if (v.getUint16(p + 8, true) !== 0) throw new Error('Este ZIP no es una copia de Banana Studio.');
    const size = v.getUint32(p + 18, true), n = v.getUint16(p + 26, true), start = p + 30 + n + v.getUint16(p + 28, true);
    if (start + size > bytes.length) throw new Error('La copia está incompleta.');
    const data = bytes.slice(start, start + size);
    if (crc32(data) !== v.getUint32(p + 14, true)) throw new Error('La copia está dañada.');
    files.push({ name: dec.decode(bytes.subarray(p + 30, p + 30 + n)), bytes: data });
    p = start + size;
  }
  if (!files.length) throw new Error('El archivo no es una copia válida.');
  return files;
}
