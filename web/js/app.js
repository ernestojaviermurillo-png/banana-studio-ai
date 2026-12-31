// Banana Studio AI · interfaz y enrutado
import { RATIOS, estimate, explain, parseResponse, MAX_REFS } from './gemini.js';
import { LOOKS, NEUTRAL, adjustPixels, composePrompt } from './core.js';
import { gallery, settings, uid, readImage, imageToCanvas, dataUrlToBase64 } from './store.js';
import { cutout, fillBackground, warmUp } from './vision.js';
import { loadVideo, pickMime, processVideo } from './media.js';
import { $, $$, esc, chip, money, stamp, toast, sheet, closeSheet, emptyState, busy, download, dataUrl, copy, press, fail } from './ui.js';

const MODULES = [
  ['home', 'Inicio', '◆'], ['image', 'Imágenes', '✦'], ['prompt', 'Prompts', '✎'], ['editor', 'Fotografía', '◐'],
  ['bg', 'Fondos', '◫'], ['video', 'Video', '▶'], ['characters', 'Personajes', '☺'], ['gallery', 'Galería', '▦'], ['settings', 'Ajustes', '⚙'],
];
const state = { route: 'home', settings: {}, editor: null, editorId: null, editorLook: 'Original', bg: null, char: null, refs: [], videoRefs: [], video: null, version: '' };

const api = {
  async call(kind, params, options = {}) {
    const s = state.settings;
    let body, headers, url;
    if (s.mode === 'server') {
      if (!s.serverUrl) throw new Error('Configura la dirección del servidor en Ajustes.');
      url = `${s.serverUrl.replace(/\/$/, '')}/api/generate`; body = JSON.stringify({ kind, params }); headers = { 'content-type': 'application/json', 'x-app-token': s.token || '' };
    } else {
      if (!s.apiKey) throw new Error('Añade tu clave de Google en Ajustes o conecta un servidor propio.');
      url = 'https://generativelanguage.googleapis.com/v1beta/interactions'; body = JSON.stringify(geminiRequest(kind, params)); headers = { 'content-type': 'application/json', 'x-goog-api-key': s.apiKey };
    }
    const res = await fetch(url, { method: 'POST', headers, body, signal: options.signal });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(s.mode === 'server' ? (json.error || explain(res.status, {})) : explain(res.status, json)), { status: res.status });
    const out = parseResponse(kind, json);
    if (out.fileId) return { ...out, blob: await fetchFile(out.fileId, s) };
    out.blob = out.mime.startsWith('video/') ? b64Blob(out.data, out.mime) : null;
    return out;
  },
  async usage() {
    const s = state.settings; let server = null;
    if (s.mode === 'server' && s.serverUrl) { try { const r = await fetch(`${s.serverUrl.replace(/\/$/, '')}/api/usage`, { headers: { 'x-app-token': s.token || '' } }); if (r.ok) server = await r.json(); } catch { /* opcional */ } }
    const hist = (await api.log()).filter((e) => e.day === today());
    return { server, spent: hist.reduce((a, e) => a + e.cost, 0), requests: hist.length };
  },
  async log() { try { return JSON.parse(localStorage.getItem('bs-usage') || '[]'); } catch { return []; } },
  async record(kind, cost, label) { const log = await api.log(); log.unshift({ day: today(), at: Date.now(), kind, cost, label }); localStorage.setItem('bs-usage', JSON.stringify(log.slice(0, 500))); },
  async saveAsset(item) { await gallery.put({ id: uid(), created: Date.now(), ...item }); },
};
const geminiRequest = (kind, params) => JSON.parse(JSON.stringify(buildPayload(kind, params)));
function buildPayload(kind, p = {}) {
  const content = (prompt, images = []) => [...(images || []).map((i) => ({ type: 'image', mime_type: i.mime, data: i.data })), { type: 'text', text: prompt }];
  if (kind === 'image') {
    const format = { type: 'image', mime_type: p.transparent ? 'image/png' : 'image/jpeg', image_size: p.size || '1K' };
    if (p.ratio && p.ratio !== 'auto') format.aspect_ratio = p.ratio;
    if (p.transparent) format.background = 'transparent';
    return { model: 'gemini-nano-banana-3', input: content(p.prompt, p.images), response_format: format, store: false };
  }
  if (kind === 'video') return { model: 'gemini-omni-1.2-flash', input: content(p.prompt, p.images), store: true, response_format: { type: 'video', delivery: 'uri', duration: `${p.seconds}s`, resolution: p.resolution || '720p', aspect_ratio: p.ratio || '9:16' } };
  return { model: 'gemini-3.5-flash-lite', input: content(p.prompt), store: false };
}
async function fetchFile(fileId, s) {
  if (s.mode === 'server') {
    const base = s.serverUrl.replace(/\/$/, '');
    for (let i = 0; i < 90; i++) { const r = await fetch(`${base}/api/files/${fileId}`, { headers: { 'x-app-token': s.token || '' } }); if (!r.ok) throw new Error(explain(r.status, await r.json().catch(() => ({})))); if ((await r.json()).state === 'ACTIVE') break; await sleep(3000); }
    const c = await fetch(`${base}/api/files/${fileId}/content`, { headers: { 'x-app-token': s.token || '' } }); if (!c.ok) throw new Error('No se pudo descargar el video.'); return c.blob();
  }
  for (let i = 0; i < 90; i++) { const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/files/${fileId}?key=${encodeURIComponent(s.apiKey)}`); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(explain(r.status, j)); if (j.state === 'ACTIVE') break; if (j.state === 'FAILED') throw new Error('Google no pudo procesar el video.'); await sleep(3000); }
  const c = await fetch(`https://generativelanguage.googleapis.com/v1beta/files/${fileId}:download?alt=media&key=${encodeURIComponent(s.apiKey)}`); if (!c.ok) throw new Error('No se pudo descargar el video.'); return c.blob();
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today = () => new Date().toISOString().slice(0, 10);
function b64Blob(b64, mime) { const bin = atob(b64), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); return new Blob([bytes], { type: mime }); }
const blobToUrl = (blob) => URL.createObjectURL(blob);
const bytesToB64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };

function renderNav() {
  $('#nav').innerHTML = MODULES.map(([id, label, ic]) => `<a class="navbtn${state.route === id ? ' on' : ''}" href="#/${id}" aria-current="${state.route === id ? 'page' : 'false'}"><span class="ic" aria-hidden="true">${ic}</span>${label}</a>`).join('');
}
function go(route, push = true) { state.route = route; if (push && location.hash !== `#/${route}`) location.hash = `#/${route}`; document.body.dataset.mod = route; renderNav(); render(); window.scrollTo(0, 0); $('#view').focus({ preventScroll: true }); }
const head = (title, sub) => `<header class="head"><h1>${title}</h1><p>${esc(sub)}</p></header>`;

async function renderHome() {
  const [items, usage] = await Promise.all([gallery.list(), api.usage()]);
  const quick = [['image', 'Generar imagen', '✦'], ['editor', 'Editar foto', '◐'], ['bg', 'Quitar fondo', '◫'], ['video', 'Crear video', '▶']];
  $('#view').innerHTML = head('Banana Studio <em>AI</em>', 'Estudio creativo con Nano Banana 3 y Gemini Omni 1.2 Flash. Todo funciona desde tu teléfono.') + `
    <div class="grid">
      <section class="panel"><div class="stats">
        <div class="panel"><small>Gasto de hoy</small><div class="stat">${money(usage.spent)}</div></div>
        <div class="panel"><small>Generaciones</small><div class="stat">${usage.requests}</div></div>
        <div class="panel"><small>Creaciones</small><div class="stat">${items.length}</div></div>
      </div>
      <h3>Acceso rápido</h3><div class="cards">${quick.map(([r, t, i]) => `<a class="btn ghost" href="#/${r}" style="flex-direction:column;height:96px"><span style="font-size:22px">${i}</span>${t}</a>`).join('')}</div></section>
      <section class="panel"><h3 style="margin-top:0">Estado del servicio</h3><p>${state.settings.mode === 'server' && state.settings.serverUrl ? '<span class="tag">Servidor propio</span> La clave de Google se queda en el servidor.' : state.settings.apiKey ? '<span class="tag">Google directo</span> Imágenes, edición, personajes y video con tu clave.' : '<span class="tag warn">Sin configurar</span> La edición, los fondos y la galería ya funcionan gratis. Para generar con IA, <a href="#/settings">añade tu clave de Google</a>.'}</p>
      ${usage.server ? `<p class="hint">Servidor · ${esc(usage.server.day)} · ${money(usage.server.spent)} de ${money(usage.server.limit)} · ${usage.server.requests} solicitudes</p>` : ''}
      <h3>Últimas creaciones</h3>${items.length ? `<div class="cards">${items.slice(0, 6).map(cardHtml).join('')}</div>` : '<p class="hint">Aún no hay creaciones. Empieza generando una imagen.</p>'}</section>
    </div>`;
  bindCards();
}
const cardHtml = (it) => `<button class="card" data-id="${it.id}"><img class="thumb" loading="lazy" src="${it.thumb || ''}" alt="${esc(it.name || 'Creación')}"><span class="meta"><b>${esc(it.name || 'Creación')}</b><span>${stamp(it.created)}</span></span></button>`;
function bindCards(root = $('#view')) { $$('.card', root).forEach((c) => { c.onclick = () => openItem(c.dataset.id); }); }
async function openItem(id) {
  const it = await gallery.get(id); if (!it) return;
  const media = it.kind === 'video' ? `<video src="${it.url}" controls playsinline></video>` : `<img src="${it.url}" alt="${esc(it.name || '')}">`;
  const box = sheet(`<h3 style="margin-top:0">${esc(it.name || 'Creación')}</h3>${media}<p class="hint">${esc(it.meta || '')} · ${stamp(it.created)}${it.cost ? ` · ${money(it.cost)}` : ''}</p>
    <div class="row"><button class="btn primary" data-act="dl">Descargar</button>${it.kind === 'image' ? '<button class="btn ghost" data-act="edit">Editar en fotografía</button><button class="btn ghost" data-act="bg">Quitar fondo</button><button class="btn ghost" data-act="reuse">Usar como referencia</button>' : ''}<button class="btn ghost" data-act="rename">Renombrar</button><button class="btn ghost" data-act="del">Eliminar</button></div>`);
  const ext = (it.mime || '').split('/')[1]?.replace('jpeg', 'jpg') || (it.kind === 'video' ? 'mp4' : 'png');
  $('[data-act=dl]', box).onclick = () => { const n = (it.name || 'banana').replace(/[^\w\-]+/g, '_'); if (it.blob) download(it.blob, `${n}.${ext}`); else download(b64Blob(it.data, it.mime || 'image/png'), `${n}.png`); };
  $('[data-act=del]', box).onclick = async () => { await gallery.remove(id); closeSheet(); toast('Eliminado'); render(); };
  $('[data-act=rename]', box).onclick = async () => { const name = prompt('Nombre nuevo', it.name || '')?.trim(); if (!name) return; await gallery.put({ ...it, name }); closeSheet(); render(); };
  const reuse = $('[data-act=reuse]', box); if (reuse) reuse.onclick = () => { state.refs = [{ dataUrl: it.url, mime: it.mime || 'image/png' }]; closeSheet(); go('image'); };
  const edit = $('[data-act=edit]', box); if (edit) edit.onclick = () => { closeSheet(); state.editorId = id; go('editor'); };
  const bg = $('[data-act=bg]', box); if (bg) bg.onclick = () => { closeSheet(); state.bg = { src: it.url, name: it.name || 'imagen' }; go('bg'); };
}

async function renderImage() {
  const s = state.settings;
  $('#view').innerHTML = head('Generador <em>Nano Banana 3</em>', 'Imágenes con transparencia real, (1K–8K) y hasta 6 referencias. Vas a gastar con tu clave de Google.') + `
    <div class="grid"><form class="panel form" id="imgForm">
      <div class="field"><label for="iprompt">Describe la imagen</label><textarea id="iprompt" placeholder="Un zorro de cristal en un bosque de niebla al amanecer, luz volumétrica..." required maxlength="12000"></textarea></div>
      <div class="field"><span class="lab">Proporción</span><div class="chips" id="ratios">${['auto', ...RATIOS].map((r) => chip(r, r === '1:1', `data-v="${r}"`)).join('')}</div></div>
      <div class="row"><div class="field"><label for="isize">Resolución</label><select id="isize">${['1K', '2K', '4K', '8K'].map((k) => `<option ${k === s.size ? 'selected' : ''}>${k}</option>`).join('')}</select></div>
        <div class="field"><label>Opciones</label><label class="row" style="min-height:44px"><input type="checkbox" id="itrans"> Fondo transparente (PNG)</label></div></div>
      <div class="field"><label for="irefs">Referencias (opcional, hasta ${MAX_REFS})</label><input type="file" id="irefs" accept="image/png,image/jpeg,image/webp" multiple><div class="thumbs" id="ithumbs"></div></div>
      <p class="hint" id="icost"></p><p class="err" id="ierr" role="alert"></p>
      <button class="btn primary block" id="igo" type="submit">Generar imagen</button>
    </form><section class="stage" id="istage">${emptyState('Tu lienzo está listo', 'Escribe una idea, elige la proporción y pulsa Generar imagen.')}</section></div>`;
  let ratio = s.ratio || '1:1';
  const paintRatios = () => $$('#ratios .chip').forEach((c) => { const on = c.dataset.v === ratio; c.classList.toggle('on', on); c.setAttribute('aria-pressed', on); });
  paintRatios();
  const paintCost = () => { $('#icost').textContent = `Costo estimado: ${money(estimate('image', { size: $('#isize').value }))} por imagen (tarifa estándar de Google).`; };
  $('#ratios').onclick = (e) => { const c = e.target.closest('.chip'); if (!c) return; ratio = c.dataset.v; paintRatios(); };
  $('#isize').onchange = paintCost; paintCost();
  const renderThumbs = () => paintThumbs('#ithumbs', state.refs, renderThumbs); renderThumbs();
  $('#irefs').onchange = async (e) => {
    const files = [...e.target.files].slice(0, MAX_REFS - state.refs.length);
    if (e.target.files.length > files.length) toast(`Máximo ${MAX_REFS} referencias: se usaron las primeras.`, true);
    for (const f of files) { try { const img = await readImage(f); const c = imageToCanvas(img, 2048); state.refs.push({ dataUrl: c.toDataURL('image/jpeg', 0.92), mime: 'image/jpeg' }); } catch (err) { toast(err.message, true); } }
    e.target.value = ''; renderThumbs();
  };
  $('#imgForm').onsubmit = (e) => { e.preventDefault(); press($('#igo'), async () => {
    $('#ierr').textContent = '';
    const size = $('#isize').value, transparent = $('#itrans').checked;
    const params = { prompt: $('#iprompt').value, size, ratio, transparent, images: state.refs.map((r) => dataUrlToBase64(r.dataUrl)) };
    const stage = $('#istage'); stage.innerHTML = `${emptyState('Generando...', 'Nano Banana 3 está creando tu imagen.')}${busy('Creando con Nano Banana 3...')}`;
    try {
      const t0 = performance.now(); const out = await api.call('image', params); const cost = estimate('image', params); const url = dataUrl(out.mime, out.data);
      await api.record('image', cost, $('#iprompt').value.slice(0, 60));
      const name = `Imagen ${new Date().toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}`;
      const item = { kind: 'image', name, data: out.data, mime: out.mime, url, thumb: await makeThumb(out.data, out.mime), created: Date.now(), cost, meta: `${size} · ${ratio}${transparent ? ' · transparente' : ''} · ${Math.round((performance.now() - t0) / 1000)} s`, prompt: params.prompt };
      await api.saveAsset(item);
      stage.innerHTML = `<div class="canvasWrap"><img src="${url}" alt="Imagen generada"></div><div class="row"><button class="btn primary" id="idl">Descargar</button><button class="btn ghost" id="iedit">Editar</button><button class="btn ghost" id="ibg">Quitar fondo</button><button class="btn ghost" id="iref">Usar como referencia</button></div><p class="hint">${esc(item.meta)} · ${money(cost)}</p>`;
      $('#idl').onclick = () => download(b64Blob(out.data, out.mime), `${name.replace(/[^\w]+/g, '_')}.${out.mime.split('/')[1]}`);
      $('#iedit').onclick = () => { state.editorId = item.id; go('editor'); };
      $('#ibg').onclick = () => { state.bg = { src: url, name }; go('bg'); };
      $('#iref').onclick = () => { state.refs = [{ dataUrl: url, mime: out.mime }]; go('image', false); };
      toast('Imagen lista');
    } catch (err) { stage.innerHTML = emptyState('No se pudo generar', 'Revisa el mensaje y vuelve a intentarlo.'); $('#ierr').textContent = err.message; fail(err); }
  }); };
}
function paintThumbs(sel, list, onChange) { const box = $(sel); if (!box) return; box.innerHTML = list.map((r, i) => `<figure><img src="${r.dataUrl}" alt="Referencia ${i + 1}"><button type="button" aria-label="Quitar referencia ${i + 1}" data-i="${i}">×</button></figure>`).join(''); box.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; list.splice(Number(b.dataset.i), 1); onChange(); }; }
async function makeThumb(base64, mime) { const url = dataUrl(mime, base64); const img = new Image(); img.src = url; try { await img.decode(); } catch { return url; } const c = document.createElement('canvas'); const s = 320 / Math.max(img.naturalWidth, img.naturalHeight); c.width = Math.max(1, Math.round(img.naturalWidth * s)); c.height = Math.max(1, Math.round(img.naturalHeight * s)); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.82); }
__MAIN_REST__
