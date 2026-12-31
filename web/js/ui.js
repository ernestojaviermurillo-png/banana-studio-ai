// Piezas compartidas de la interfaz: avisos, hoja modal, componentes.
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const chip = (label, on = false, attrs = '') =>
  `<button type="button" class="chip${on ? ' on' : ''}" aria-pressed="${on}" ${attrs}>${esc(label)}</button>`;
export const money = (n) => `$${Number(n || 0).toFixed(4)}`;
export const stamp = (t) => new Date(t).toLocaleDateString('es', { day: '2-digit', month: 'short', year: '2-digit' });

export function toast(message, bad = false) {
  const el = document.createElement('div');
  el.className = `toast${bad ? ' bad' : ''}`;
  el.textContent = message;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), bad ? 6500 : 3200);
}

export function sheet(html) {
  const root = $('#sheet');
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
  root.hidden = false;
  root.onclick = (e) => { if (e.target === root) closeSheet(); };
  return root.firstElementChild;
}
export function closeSheet() { const root = $('#sheet'); root.hidden = true; root.innerHTML = ''; }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });

export const emptyState = (title, body, action = '') =>
  `<div class="canvasWrap"><div class="empty"><b>${esc(title)}</b>${esc(body)}${action ? `<div style="margin-top:12px">${action}</div>` : ''}</div></div>`;

export function busy(html = 'Generando...') {
  return `<div class="busy" role="status"><div><div class="spin"></div>${esc(html)}</div></div>`;
}

export async function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function dataUrl(mime, base64) { return `data:${mime};base64,${base64}`; }

export async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const t = Object.assign(document.createElement('textarea'), { value: text });
    document.body.append(t); t.select();
    const ok = document.execCommand?.('copy'); t.remove(); return Boolean(ok);
  }
}

export async function press(btn, work) {
  if (btn.disabled) return;
  btn.disabled = true;
  try { return await work(); } finally { btn.disabled = false; }
}
export function fail(e) { console.error(e); toast(e?.message || 'Algo salió mal.', true); }
