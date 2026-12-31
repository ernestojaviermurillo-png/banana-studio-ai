// Backend sin dependencias: sirve la PWA y protege la clave de Google.
import http from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { createReadStream, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { BASE, buildRequest, estimate, explain, parseResponse } from '../web/js/gemini.js';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
const MAX_BODY = 40 * 1024 * 1024;
const error = (status, message) => Object.assign(new Error(message), { status });
const hash = (value) => createHash('sha256').update(String(value)).digest();
async function readJson(req) {
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > MAX_BODY) throw error(413, 'Los archivos superan 40 MB.'); chunks.push(chunk); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw error(400, 'Solicitud no válida.'); }
}
export function createApp(env = process.env, { fetchImpl = fetch, root = resolve('dist') } = {}) {
  const key = env.GEMINI_API_KEY || '', token = env.APP_ACCESS_TOKEN || '';
  const limit = Number(env.DAILY_BUDGET_USD || 2), perMinute = Number(env.RATE_LIMIT_PER_MINUTE || 20);
  const origins = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const dataDir = resolve(env.DATA_DIR || 'data'), ledger = resolve(dataDir, 'usage.json'), hits = new Map();
  let usage = { day: '', spent: 0, requests: 0 };
  try { usage = JSON.parse(readFileSync(ledger, 'utf8')); } catch { /* primer arranque */ }
  const roll = () => { const day = new Date().toISOString().slice(0, 10); if (usage.day !== day) usage = { day, spent: 0, requests: 0 }; };
  const save = () => { try { mkdirSync(dataDir, { recursive: true }); writeFileSync(ledger, JSON.stringify(usage)); } catch (e) { console.error('No se pudo guardar el consumo:', e.message); } };
  const authorize = (req) => {
    const ip = req.socket.remoteAddress, now = Date.now();
    const recent = (hits.get(ip) || []).filter((t) => now - t < 60000);
    if (recent.length >= perMinute) throw error(429, 'Demasiadas solicitudes. Espera un minuto.');
    hits.set(ip, [...recent, now]); if (hits.size > 5000) hits.clear();
    if (!key) throw error(503, 'El servidor no tiene configurada GEMINI_API_KEY.');
    if (!token) throw error(503, 'El servidor no tiene configurado APP_ACCESS_TOKEN.');
    if (!timingSafeEqual(hash(req.headers['x-app-token'] || ''), hash(token))) throw error(401, 'Código de acceso incorrecto.');
  };
  const google = (path, options = {}) => fetchImpl(`${BASE}/${path}`, { ...options, headers: { 'x-goog-api-key': key, 'content-type': 'application/json' }, signal: AbortSignal.timeout(300000) });
  async function api(req, res, url) {
    const json = (body, status = 200) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
    if (req.method === 'GET' && url.pathname === '/api/health') return json({ ok: true, ready: Boolean(key && token) });
    if (req.method === 'GET' && url.pathname === '/api/usage') { authorize(req); roll(); return json({ ...usage, limit }); }
    if (req.method === 'POST' && url.pathname === '/api/generate') {
      authorize(req);
      const { kind, params } = await readJson(req);
      const body = buildRequest(kind, params), cost = estimate(kind, params);
      roll();
      if (usage.spent + cost > limit) throw error(402, `Límite diario de $${limit} USD alcanzado.`);
      usage.spent += cost; usage.requests += 1; save();
      const upstream = await google('interactions', { method: 'POST', body: JSON.stringify(body) });
      const data = await upstream.json().catch(() => ({}));
      if (!upstream.ok) { usage.spent = Math.max(0, usage.spent - cost); save(); throw error(upstream.status, explain(upstream.status, data)); }
      return json(parseResponse(kind, data));
    }
    const file = url.pathname.match(/^\/api\/files\/([\w-]+)(\/content)?$/);
    if (req.method === 'GET' && file) {
      authorize(req);
      const upstream = await google(file[2] ? `files/${file[1]}:download?alt=media` : `files/${file[1]}`);
      if (!upstream.ok) throw error(upstream.status, explain(upstream.status, await upstream.json().catch(() => ({}))));
      if (!file[2]) return json({ state: (await upstream.json()).state });
      res.writeHead(200, { 'content-type': upstream.headers.get('content-type') || 'video/mp4' });
      return pipeline(Readable.fromWeb(upstream.body), res);
    }
    throw error(404, 'Ruta no encontrada.');
  }
  function statics(req, res, url) {
    if (!['GET', 'HEAD'].includes(req.method)) throw error(405, 'Método no permitido.');
    let path;
    try { path = resolve(root, `.${decodeURIComponent(url.pathname)}`); } catch { throw error(400, 'Ruta no válida.'); }
    if (path !== root && !path.startsWith(root + sep)) throw error(403, 'Acceso denegado.');
    if (path === root) path = resolve(root, 'index.html');
    let info; try { info = statSync(path); } catch { throw error(404, 'No encontrado.'); }
    if (!info.isFile()) throw error(404, 'No encontrado.');
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream', 'content-length': info.size, 'cache-control': 'no-cache' });
    if (req.method === 'HEAD') return res.end();
    return pipeline(createReadStream(path), res);
  }
  return http.createServer(async (req, res) => {
    res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('x-frame-options', 'DENY'); res.setHeader('referrer-policy', 'no-referrer');
    try {
      const url = new URL(req.url, 'http://local'), isApi = url.pathname.startsWith('/api/');
      if (isApi && origins.includes(req.headers.origin)) { res.setHeader('access-control-allow-origin', req.headers.origin); res.setHeader('access-control-allow-headers', 'content-type,x-app-token'); res.setHeader('access-control-allow-methods', 'GET,POST,OPTIONS'); res.setHeader('vary', 'origin'); }
      if (isApi && req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
      await (isApi ? api(req, res, url) : statics(req, res, url));
    } catch (e) {
      if (!e.status) console.error(e);
      if (res.headersSent) { res.destroy(); return; }
      res.writeHead(e.status || 502, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: e.status ? e.message : 'No se pudo completar la solicitud.' }));
    }
  });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8080);
  createApp().listen(port, () => console.log(`Banana Studio AI en http://localhost:${port}`));
}
