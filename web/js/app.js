// Banana Studio AI · aplicación completa (9 pantallas)
// Reemplaza la versión truncada de web/js/app.js.
import { RATIOS, buildRequest, estimate, explain, parseResponse, MAX_REFS } from './gemini.js';
import { LOOKS, NEUTRAL, adjustPixels, composePrompt } from './core.js';
import { gallery, settings, uid, readImage, imageToCanvas, dataUrlToBase64 } from './store.js';
import { cutout, fillBackground, warmUp } from './vision.js';
import { loadVideo, pickMime, processVideo } from './media.js';
import { $, $$, esc, chip, money, stamp, toast, sheet, closeSheet, emptyState, busy, download, dataUrl, copy, press, fail } from './ui.js';

const MODULES = [['home', 'Inicio', '◆'], ['image', 'Imágenes', '✦'], ['prompt', 'Prompts', '✎'], ['editor', 'Fotografía', '◐'], ['bg', 'Fondos', '◫'], ['video', 'Video', '▶'], ['characters', 'Personajes', '☺'], ['gallery', 'Galería', '▦'], ['settings', 'Ajustes', '⚙']];
const state = { route: 'home', settings: {}, editor: null, editorId: null, editorLook: 'Original', bg: null, char: null, refs: [], videoRefs: [], video: null, version: '' };
const api = {
  async call(kind, params, options = {}) {
    const s = state.settings; let body, headers, url;
    if (s.mode === 'server') { if (!s.serverUrl) throw new Error('Configura la dirección del servidor en Ajustes.'); url = `${s.serverUrl.replace(/\/$/, '')}/api/generate`; body = JSON.stringify({ kind, params }); headers = { 'content-type': 'application/json', 'x-app-token': s.token || '' }; }
    else { if (!s.apiKey) throw new Error('Añade tu clave de Google en Ajustes o conecta un servidor propio.'); url = 'https://generativelanguage.googleapis.com/v1beta/interactions'; body = JSON.stringify(buildRequest(kind, params)); headers = { 'content-type': 'application/json', 'x-goog-api-key': s.apiKey }; }
    const res = await fetch(url, { method: 'POST', headers, body, signal: options.signal });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(s.mode === 'server' ? (json.error || explain(res.status, {})) : explain(res.status, json)), { status: res.status });
    const out = parseResponse(kind, json);
    if (out.fileId) return { ...out, blob: await fetchFile(out.fileId, s) };
    out.blob = out.mime.startsWith('video/') ? b64Blob(out.data, out.mime) : null;
    return out;
  },
  async usage() { const s = state.settings; let server = null; if (s.mode === 'server' && s.serverUrl) { try { const r = await fetch(`${s.serverUrl.replace(/\/$/, '')}/api/usage`, { headers: { 'x-app-token': s.token || '' } }); if (r.ok) server = await r.json(); } catch { /* opcional */ } } const hist = (await api.log()).filter((e) => e.day === today()); return { server, spent: hist.reduce((a, e) => a + e.cost, 0), requests: hist.length }; },
  async log() { try { return JSON.parse(localStorage.getItem('bs-usage') || '[]'); } catch { return []; } },
  async record(kind, cost, label) { const log = await api.log(); log.unshift({ day: today(), at: Date.now(), kind, cost, label }); localStorage.setItem('bs-usage', JSON.stringify(log.slice(0, 500))); },
  async saveAsset(item) { await gallery.put({ id: uid(), created: Date.now(), ...item }); },
};
async function fetchFile(fileId, s) {
  if (s.mode === 'server') { const base = s.serverUrl.replace(/\/$/, ''); for (let i = 0; i < 90; i++) { const r = await fetch(`${base}/api/files/${fileId}`, { headers: { 'x-app-token': s.token || '' } }); if (!r.ok) throw new Error(explain(r.status, await r.json().catch(() => ({})))); if ((await r.json()).state === 'ACTIVE') break; await sleep(3000); } const c = await fetch(`${base}/api/files/${fileId}/content`, { headers: { 'x-app-token': s.token || '' } }); if (!c.ok) throw new Error('No se pudo descargar el video.'); return c.blob(); }
  for (let i = 0; i < 90; i++) { const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/files/${fileId}?key=${encodeURIComponent(s.apiKey)}`); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(explain(r.status, j)); if (j.state === 'ACTIVE') break; if (j.state === 'FAILED') throw new Error('Google no pudo procesar el video.'); await sleep(3000); }
  const c = await fetch(`https://generativelanguage.googleapis.com/v1beta/files/${fileId}:download?alt=media&key=${encodeURIComponent(s.apiKey)}`); if (!c.ok) throw new Error('No se pudo descargar el video.'); return c.blob();
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today = () => new Date().toISOString().slice(0, 10);
function b64Blob(b64, mime) { const bin = atob(b64), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); return new Blob([bytes], { type: mime }); }
const blobToUrl = (blob) => URL.createObjectURL(blob);
const bytesToB64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
function renderNav() { $('#nav').innerHTML = MODULES.map(([id, label, ic]) => `<a class="navbtn${state.route === id ? ' on' : ''}" href="#/${id}" aria-current="${state.route === id ? 'page' : 'false'}"><span class="ic" aria-hidden="true">${ic}</span>${label}</a>`).join(''); }
function go(route, push = true) { state.route = route; if (push && location.hash !== `#/${route}`) location.hash = `#/${route}`; document.body.dataset.mod = route; renderNav(); render(); window.scrollTo(0, 0); $('#view').focus({ preventScroll: true }); }
const head = (title, sub) => `<header class="head"><h1>${title}</h1><p>${esc(sub)}</p></header>`;

async function renderHome() {
  const [items, usage] = await Promise.all([gallery.list(), api.usage()]);
  const quick = [['image', 'Generar imagen', '✦'], ['editor', 'Editar foto', '◐'], ['bg', 'Quitar fondo', '◫'], ['video', 'Crear video', '▶']];
  $('#view').innerHTML = head('Banana Studio <em>AI</em>', 'Estudio creativo con Nano Banana 3 y Gemini Omni 1.2 Flash. Todo funciona desde tu teléfono.') + `
    <div class="grid"><section class="panel"><div class="stats"><div class="panel"><small>Gasto de hoy</small><div class="stat">${money(usage.spent)}</div></div><div class="panel"><small>Generaciones</small><div class="stat">${usage.requests}</div></div><div class="panel"><small>Creaciones</small><div class="stat">${items.length}</div></div></div>
      <h3>Acceso rápido</h3><div class="cards">${quick.map(([r, t, i]) => `<a class="btn ghost" href="#/${r}" style="flex-direction:column;height:96px"><span style="font-size:22px">${i}</span>${t}</a>`).join('')}</div></section>
      <section class="panel"><h3 style="margin-top:0">Estado del servicio</h3><p>${state.settings.mode === 'server' && state.settings.serverUrl ? '<span class="tag">Servidor propio</span> La clave de Google se queda en el servidor.' : state.settings.apiKey ? '<span class="tag">Google directo</span> Imágenes, edición, personajes y video con tu clave.' : '<span class="tag warn">Sin configurar</span> La edición, los fondos y la galería ya funcionan gratis. Para generar con IA, <a href="#/settings">añade tu clave de Google</a>.'}</p>${usage.server ? `<p class="hint">Servidor · ${esc(usage.server.day)} · ${money(usage.server.spent)} de ${money(usage.server.limit)} · ${usage.server.requests} solicitudes</p>` : ''}<h3>Últimas creaciones</h3>${items.length ? `<div class="cards">${items.slice(0, 6).map(cardHtml).join('')}</div>` : '<p class="hint">Aún no hay creaciones. Empieza generando una imagen.</p>'}</section></div>`;
  bindCards();
}
const cardHtml = (it) => `<button class="card" data-id="${it.id}"><img class="thumb" loading="lazy" src="${it.thumb || ''}" alt="${esc(it.name || 'Creación')}"><span class="meta"><b>${esc(it.name || 'Creación')}</b><span>${stamp(it.created)}</span></span></button>`;
function bindCards(root = $('#view')) { $$('.card', root).forEach((c) => { c.onclick = () => openItem(c.dataset.id); }); }
async function openItem(id) {
  const it = await gallery.get(id); if (!it) return;
  const media = it.kind === 'video' ? `<video src="${it.url}" controls playsinline></video>` : `<img src="${it.url}" alt="${esc(it.name || '')}">`;
  const box = sheet(`<h3 style="margin-top:0">${esc(it.name || 'Creación')}</h3>${media}<p class="hint">${esc(it.meta || '')} · ${stamp(it.created)}${it.cost ? ` · ${money(it.cost)}` : ''}</p><div class="row"><button class="btn primary" data-act="dl">Descargar</button>${it.kind === 'image' ? '<button class="btn ghost" data-act="edit">Editar en fotografía</button><button class="btn ghost" data-act="bg">Quitar fondo</button><button class="btn ghost" data-act="reuse">Usar como referencia</button>' : ''}<button class="btn ghost" data-act="rename">Renombrar</button><button class="btn ghost" data-act="del">Eliminar</button></div>`);
  const ext = (it.mime || '').split('/')[1]?.replace('jpeg', 'jpg') || (it.kind === 'video' ? 'mp4' : 'png');
  $('[data-act=dl]', box).onclick = () => { const n = (it.name || 'banana').replace(/[^\w\-]+/g, '_'); if (it.blob) download(it.blob, `${n}.${ext}`); else download(b64Blob(it.data, it.mime || 'image/png'), `${n}.png`); };
  $('[data-act=del]', box).onclick = async () => { await gallery.remove(id); closeSheet(); toast('Eliminado'); render(); };
  $('[data-act=rename]', box).onclick = async () => { const name = prompt('Nombre nuevo', it.name || '')?.trim(); if (!name) return; await gallery.put({ ...it, name }); closeSheet(); render(); };
  const reuse = $('[data-act=reuse]', box); if (reuse) reuse.onclick = () => { state.refs = [{ dataUrl: it.url, mime: it.mime || 'image/png' }]; closeSheet(); go('image'); };
  const edit = $('[data-act=edit]', box); if (edit) edit.onclick = () => { closeSheet(); state.editorId = id; go('editor'); };
  const bg = $('[data-act=bg]', box); if (bg) bg.onclick = () => { closeSheet(); state.bg = { src: it.url, name: it.name || 'imagen' }; go('bg'); };
}

function renderPrompt() {
  const f = state.promptFields || (state.promptFields = { subject: '', setting: '', style: 'Fotografía editorial', light: 'Luz natural suave', shot: '', mood: '', text: '', avoid: '' });
  const opts = (list, cur) => list.map((x) => `<option${x === cur ? ' selected' : ''}>${x}</option>`).join('');
  $('#view').innerHTML = head('Constructor de <em>prompts</em>', 'Combina escena, luz y encuadre y obtén un prompt listo para Nano Banana 3.') + `
    <div class="grid"><form class="panel form" id="pf">
      <div class="field"><label for="p-subject">Sujeto principal</label><input id="p-subject" type="text" value="${esc(f.subject)}" placeholder="Un reloj dorado de pulsera"></div>
      <div class="field"><label for="p-setting">Escenario</label><input id="p-setting" type="text" value="${esc(f.setting)}" placeholder="Sobre mármol negro con reflejos"></div>
      <div class="field"><label for="p-style">Estilo</label><select id="p-style">${opts(['Fotografía editorial', 'Fotografía publicitaria', 'Ilustración editorial', 'Cine nocturno', 'Acuarela', '3D minimalista', 'Anime'], f.style)}</select></div>
      <div class="row"><div class="field"><label for="p-light">Iluminación</label><select id="p-light">${opts(['Luz natural suave', 'Hora dorada', 'Neón cian y magenta', 'Estudio difuso', 'Contraluz dramático', 'Luz de luna'], f.light)}</select></div>
        <div class="field"><label for="p-shot">Encuadre</label><select id="p-shot">${opts(['', 'Primer plano macro', 'Plano medio', 'Plano general', 'Vista cenital', 'Angulo bajo'], f.shot)}</select></div></div>
      <div class="field"><label for="p-mood">Atmósfera</label><input id="p-mood" type="text" value="${esc(f.mood)}" placeholder="Cálida y serena"></div>
      <div class="field"><label for="p-text">Texto en la imagen (opcional)</label><input id="p-text" type="text" value="${esc(f.text)}" placeholder="BANANA STUDIO"></div>
      <div class="field"><label for="p-avoid">Evitar</label><input id="p-avoid" type="text" value="${esc(f.avoid)}" placeholder="Marcas de agua, texto borroso"></div>
    </form>
    <section class="panel"><span class="lab">Prompt</span><textarea id="pout" rows="7" readonly style="margin:8px 0 12px"></textarea><div class="row"><button class="btn primary" id="pcopy">Copiar</button><button class="btn ghost" id="pcopyes">Pegar en Imágenes</button><button class="btn ghost" id="pcopyvid">Pegar en Video</button></div></section></div>`;
  const fields = { subject: 'p-subject', setting: 'p-setting', style: 'p-style', light: 'p-light', shot: 'p-shot', mood: 'p-mood', text: 'p-text', avoid: 'p-avoid' };
  const sync = () => { Object.entries(fields).forEach(([k, id]) => { f[k] = $(`#${id}`).value; }); $('#pout').value = composePrompt(f); };
  Object.values(fields).forEach((id) => { $(`#${id}`).oninput = sync; }); sync();
  $('#pcopy').onclick = async () => { if (await copy($('#pout').value)) toast('Prompt copiado'); else toast('No se pudo copiar', true); };
  $('#pcopyes').onclick = () => { state.prefill = $('#pout').value; go('image'); };
  $('#pcopyvid').onclick = () => { state.vPrompt = $('#pout').value; go('video'); };
}
__APP_HALF__