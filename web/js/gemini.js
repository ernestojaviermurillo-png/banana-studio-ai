// Contrato con la API oficial de Gemini (Interactions API). Lo usan el navegador y el backend.
export const BASE = 'https://generativelanguage.googleapis.com/v1beta';
export const MODELS = {
  image: 'gemini-nano-banana-3',
  video: 'gemini-omni-1.2-flash',
  text: 'gemini-3.5-flash-lite',
};
export const RATIOS = ['1:1', '4:5', '3:4', '2:3', '9:16', '5:4', '4:3', '3:2', '16:9', '21:9'];
export const IMAGE_PRICE = { '1K': 0.0336, '2K': 0.0504, '4K': 0.113, '8K': 0.3402 };
export const VIDEO_PRICE = { '360p': 0.023, '720p': 0.07, '1080p': 0.104 };
export const MAX_REFS = 6;

const fail = (message) => { throw Object.assign(new Error(message), { status: 400 }); };
const oneOf = (value, list, name) => (list.includes(value) ? value : fail(`Valor no válido en ${name}`));

function content(prompt, images = []) {
  const text = String(prompt ?? '').trim();
  if (!text) fail('Escribe una descripción antes de generar.');
  if (text.length > 12000) fail('La descripción es demasiado larga.');
  if (!Array.isArray(images) || images.length > MAX_REFS) fail(`Usa como máximo ${MAX_REFS} imágenes.`);
  return [
    ...images.map((image) => {
      if (!/^image\/(png|jpeg|webp)$/.test(image?.mime) || typeof image.data !== 'string') fail('Imagen de referencia no válida.');
      return { type: 'image', mime_type: image.mime, data: image.data };
    }),
    { type: 'text', text },
  ];
}

export function buildRequest(kind, p = {}) {
  if (kind === 'text') return { model: MODELS.text, input: content(p.prompt), store: false };
  if (kind === 'image') {
    const format = {
      type: 'image',
      mime_type: p.transparent ? 'image/png' : 'image/jpeg',
      image_size: oneOf(p.size ?? '1K', Object.keys(IMAGE_PRICE), 'resolución'),
    };
    if (p.ratio && p.ratio !== 'auto') format.aspect_ratio = oneOf(p.ratio, RATIOS, 'proporción');
    if (p.transparent) format.background = 'transparent';
    const body = { model: MODELS.image, input: content(p.prompt, p.images), response_format: format, store: false };
    if (p.upscale) {
      if (p.images?.length !== 1) fail('La ampliación necesita una imagen.');
      body.generation_config = { image_config: { task: 'upscale' } };
    }
    return body;
  }
  if (kind === 'video') {
    const seconds = Number(p.seconds ?? 5);
    if (!Number.isInteger(seconds) || seconds < 3 || seconds > 15) fail('La duración debe ser de 3 a 15 segundos.');
    return {
      model: MODELS.video,
      input: content(p.prompt, p.images),
      // La entrega por URI exige que Google almacene la interacción.
      store: true,
      response_format: {
        type: 'video', delivery: 'uri', duration: `${seconds}s`,
        resolution: oneOf(p.resolution ?? '720p', Object.keys(VIDEO_PRICE), 'resolución'),
        aspect_ratio: oneOf(p.ratio ?? '9:16', ['9:16', '16:9'], 'proporción'),
      },
    };
  }
  return fail('Operación desconocida.');
}

export function estimate(kind, p = {}) {
  if (kind === 'image') return IMAGE_PRICE[p.size ?? '1K'] ?? 0;
  if (kind === 'video') return (VIDEO_PRICE[p.resolution ?? '720p'] ?? 0) * Number(p.seconds ?? 5);
  return 0;
}

export function parseResponse(kind, json) {
  const blocks = (json?.steps ?? []).filter((s) => s.type === 'model_output').flatMap((s) => s.content ?? []);
  const text = json?.output_text || blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
  if (kind === 'text') {
    if (!text) throw new Error('Google no devolvió texto.');
    return { text };
  }
  const media = blocks.filter((b) => b.type === kind);
  const extra = json?.[`output_${kind}`];
  if (!media.length && extra) media.push(extra);
  const item = media.find((m) => m.data || m.uri);
  if (!item) throw new Error(text ? `Google no generó el resultado: ${text.slice(0, 300)}` : 'Google no devolvió ningún resultado. Cambia la descripción e inténtalo de nuevo.');
  if (item.data) return { data: item.data, mime: item.mime_type || (kind === 'image' ? 'image/png' : 'video/mp4') };
  const fileId = item.uri.match(/files\/([\w-]+)/)?.[1];
  if (!fileId) throw new Error('Google devolvió una dirección de archivo desconocida.');
  return { fileId };
}

export function explain(status, json) {
  const detail = json?.error?.message || json?.error || '';
  const hint = {
    400: 'Google rechazó la solicitud.', 401: 'La clave no es válida.',
    403: 'La clave no tiene permiso para este modelo.', 404: 'El modelo no está disponible para esta clave.',
    429: 'Se alcanzó el límite de uso o falta saldo en la cuenta de Google.',
  }[status] || (status >= 500 ? 'Google no está disponible en este momento.' : 'No se pudo completar la solicitud.');
  return detail ? `${hint} ${String(detail).slice(0, 300)}` : hint;
}
