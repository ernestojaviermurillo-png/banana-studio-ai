// Eliminación de fondo en video: decodificar frames, máscara local, recomponer y grabar WebM.
import { cutout, fillBackground } from './vision.js';
import { MAX_FILE } from './store.js';

export const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-matroska'];

export function pickMime() {
  const list = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  return list.find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || '';
}

export async function loadVideo(file) {
  if (!VIDEO_TYPES.includes(file.type)) throw new Error('Formato no admitido. Usa MP4, WebM o MOV.');
  if (file.size > MAX_FILE) throw new Error('El video supera 25 MB.');
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true; video.playsInline = true; video.preload = 'auto'; video.src = url;
  try {
    await new Promise((resolve, reject) => {
      video.onloadedmetadata = resolve;
      video.onerror = () => reject(new Error('El navegador no puede decodificar este video.'));
    });
    if (!(video.duration > 0) || !isFinite(video.duration)) throw new Error('El video no tiene duración válida.');
    return { video, url };
  } catch (e) { URL.revokeObjectURL(url); throw e; }
}

const seek = (video, t) => new Promise((resolve, reject) => {
  const done = () => { video.removeEventListener('seeked', done); resolve(); };
  video.addEventListener('seeked', done, { once: true });
  video.currentTime = Math.min(t, video.duration - 0.02);
  setTimeout(() => reject(new Error('Tiempo de espera agotado al leer el video.')), 8000);
});

export async function processVideo({ video, mode, tolerance, background, onProgress = () => {}, signal }) {
  const w = Math.round(video.videoWidth / 2) * 2, h = Math.round(video.videoHeight / 2) * 2;
  if (!w || !h) throw new Error('El video no tiene imagen.');
  const src = document.createElement('canvas'); src.width = w; src.height = h;
  const sctx = src.getContext('2d', { willReadFrequently: true });
  const mime = pickMime();
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { alpha: !background || background.kind !== 'color' });
  const audioStream = video.captureStream?.().getAudioTracks?.() || [];
  const stream = canvas.captureStream(30);
  audioStream.forEach((t) => stream.addTrack(t));
  await seek(video, 0);
  if (!mime) throw new Error('Este navegador no puede grabar video (MediaRecorder no disponible).');
  const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: Math.min(12_000_000, w * h * 6) });
  const chunks = [];
  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const stopped = new Promise((resolve) => { recorder.onstop = resolve; });
  recorder.start(500);

  const cancel = () => { try { recorder.stop(); } catch { /* ya detenido */ } try { video.pause(); } catch { /* nada */ } };
  signal?.addEventListener('abort', cancel, { once: true });
  const loop = (async () => {
    let frames = 0;
    while (!video.ended) {
      sctx.clearRect(0, 0, w, h);
      sctx.drawImage(video, 0, 0, w, h);
      const tmp = document.createElement('canvas'); tmp.width = w; tmp.height = h;
      tmp.getContext('2d').drawImage(src, 0, 0);
      if (mode === 'person') { try { await cutout(tmp, 'person'); } catch { ctx.drawImage(tmp, 0, 0); continue; } }
      else { try { await cutout(tmp, 'flat', tolerance); } catch { /* sin máscara */ } }
      const painted = background ? fillBackground(tmp, background.kind, background.value, background.image) : tmp;
      ctx.clearRect(0, 0, w, h); ctx.drawImage(painted, 0, 0);
      frames++;
      onProgress({ frame: frames, time: video.currentTime, duration: video.duration });
      if (frames % 2 === 0) await new Promise((r) => requestAnimationFrame(r));
    }
  })();
  await video.play().catch(() => { throw new Error('El navegador bloqueó la reproducción del video.'); });
  await Promise.race([loop, new Promise((r) => setTimeout(r, 120000))]);
  try { if (recorder.state !== 'inactive') recorder.stop(); } catch { /* ya detenido */ }
  await stopped;
  stream.getTracks().forEach((t) => t.stop());
  audioStream.forEach((t) => t.stop());
  return { blob: new Blob(chunks, { type: mime }), mime };
}

export async function previewFrame({ video, mode, tolerance, background, at = 0.5 }) {
  const w = Math.round(video.videoWidth / 2) * 2 || 2, h = Math.round(video.videoHeight / 2) * 2 || 2;
  await seek(video, Math.min(at, video.duration - 0.05));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').drawImage(video, 0, 0, w, h);
  if (mode === 'person') await cutout(c, 'person'); else await cutout(c, 'flat', tolerance);
  return background ? fillBackground(c, background.kind, background.value, background.image) : c;
}
