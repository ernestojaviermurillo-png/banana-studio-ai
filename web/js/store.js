// Galería y ajustes en el dispositivo (IndexedDB). Nada se sube a terceros salvo lo que pides a la IA.
const DB = 'banana-studio';
let opening;

export const ALLOWED = ['image/png', 'image/jpeg', 'image/webp'];
export const MAX_FILE = 25 * 1024 * 1024;

function open() {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      const gallery = db.createObjectStore('items', { keyPath: 'id' });
      gallery.createIndex('created', 'created');
      db.createObjectStore('kv');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return opening;
}

function run(storeName, mode, action) {
  return open().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode), req = action(tx.objectStore(storeName));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  }));
}

export const settings = {
  async get() { return (await run('kv', 'readonly', (s) => s.get('settings'))) || {}; },
  async set(value) { return run('kv', 'readwrite', (s) => s.put({ ...value }, 'settings')); },
};

export const gallery = {
  async list() { return (await run('items', 'readonly', (s) => s.getAll())).sort((a, b) => b.created - a.created); },
  async get(id) { return run('items', 'readonly', (s) => s.get(id)); },
  async put(item) { return run('items', 'readwrite', (s) => s.put(item)); },
  async remove(id) { return run('items', 'readwrite', (s) => s.delete(id)); },
  async clear() { return run('items', 'readwrite', (s) => s.clear()); },
};

export const uid = () => (crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export function dataUrlToBase64(url) {
  return { mime: url.slice(5, url.indexOf(';')), base64: url.slice(url.indexOf(',') + 1) };
}

export async function readImage(file) {
  if (!ALLOWED.includes(file.type)) throw new Error('Formato no admitido. Usa PNG, JPG o WebP.');
  if (file.size > MAX_FILE) throw new Error('La imagen supera 25 MB.');
  const dataUrl = await new Promise((resolve, reject) => {
    const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(new Error('No se pudo leer el archivo.')); r.readAsDataURL(file);
  });
  const img = new Image();
  await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = () => reject(new Error('El archivo no es una imagen válida.')); img.src = dataUrl; });
  return { img, dataUrl, mime: file.type, width: img.naturalWidth, height: img.naturalHeight };
}

export function imageToCanvas(img, max = 4096) {
  const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * s)); c.height = Math.max(1, Math.round(img.naturalHeight * s));
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c;
}
