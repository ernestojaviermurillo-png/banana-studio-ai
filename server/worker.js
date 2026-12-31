// Backend para Cloudflare Workers: proxy con clave secreta y límite diario (KV opcional).
import { buildRequest, estimate, explain, parseResponse } from '../web/js/gemini.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const error = (status, message) => Object.assign(new Error(message), { status });
const hash = async (value) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))].map((b) => b.toString(16).padStart(2, '0')).join('');

async function equal(a, b) {
  const [x, y] = await Promise.all([hash(a), hash(b)]);
  let diff = x.length ^ y.length;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

async function readLedger(env, day) {
  if (!env.USAGE) return { day, spent: 0, requests: 0 };
  const raw = await env.USAGE.get(`usage:${day}`);
  return raw ? JSON.parse(raw) : { day, spent: 0, requests: 0 };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = env.ALLOWED_ORIGINS ? env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean) : [];
    const origin = request.headers.get('origin');
    const headers = {};
    if (origin && cors.includes(origin)) {
      headers['access-control-allow-origin'] = origin;
      headers['access-control-allow-headers'] = 'content-type,x-app-token';
      headers['access-control-allow-methods'] = 'GET,POST,OPTIONS';
      headers.vary = 'origin';
    }
    const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (url.pathname === '/api/health') return reply({ ok: true, ready: Boolean(env.GEMINI_API_KEY && env.APP_ACCESS_TOKEN) });

    try {
      if (!env.GEMINI_API_KEY) throw error(503, 'El servidor no tiene configurada GEMINI_API_KEY.');
      if (!env.APP_ACCESS_TOKEN) throw error(503, 'El servidor no tiene configurado APP_ACCESS_TOKEN.');
      if (!(await equal(request.headers.get('x-app-token') || '', env.APP_ACCESS_TOKEN))) throw error(401, 'Código de acceso incorrecto.');
      const limit = Number(env.DAILY_BUDGET_USD || 2), day = new Date().toISOString().slice(0, 10);
      const google = (path, init = {}) => fetch(`${BASE}/${path}`, { ...init, headers: { 'x-goog-api-key': env.GEMINI_API_KEY, 'content-type': 'application/json' } });

      if (url.pathname === '/api/usage') {
        const { day: d, spent, requests } = await readLedger(env, day);
        return reply({ day: d, spent, requests, limit });
      }
      if (request.method === 'POST' && url.pathname === '/api/generate') {
        const body = await request.json().catch(() => { throw error(400, 'Solicitud no válida.'); });
        const { kind, params } = body || {};
        const requestBody = buildRequest(kind, params), cost = estimate(kind, params);
        const ledger = await readLedger(env, day);
        if (ledger.spent + cost > limit) throw error(402, `Límite diario de $${limit} USD alcanzado.`);
        const next = { day, spent: ledger.spent + cost, requests: ledger.requests + 1 };
        if (env.USAGE) await env.USAGE.put(`usage:${day}`, JSON.stringify(next), { expirationTtl: 172800 });
        const upstream = await google('interactions', { method: 'POST', body: JSON.stringify(requestBody) });
        const data = await upstream.json().catch(() => ({}));
        if (!upstream.ok) {
          if (env.USAGE) await env.USAGE.put(`usage:${day}`, JSON.stringify(ledger), { expirationTtl: 172800 });
          throw error(upstream.status, explain(upstream.status, data));
        }
        return reply(parseResponse(kind, data));
      }
      const file = url.pathname.match(/^\/api\/files\/([\w-]+)(\/content)?$/);
      if (request.method === 'GET' && file) {
        const upstream = await google(file[2] ? `files/${file[1]}:download?alt=media` : `files/${file[1]}`);
        if (!upstream.ok) throw error(upstream.status, explain(upstream.status, await upstream.json().catch(() => ({}))));
        if (!file[2]) return reply({ state: (await upstream.json()).state });
        return new Response(upstream.body, { status: 200, headers: { ...headers, 'content-type': upstream.headers.get('content-type') || 'video/mp4' } });
      }
      throw error(404, 'Ruta no encontrada.');
    } catch (e) {
      if (!e.status) console.error(e);
      return reply({ error: e.status ? e.message : 'No se pudo completar la solicitud.' }, e.status || 502);
    }
  },
};
