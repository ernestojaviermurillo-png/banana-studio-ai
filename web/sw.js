// Service Worker: la interfaz funciona sin conexión; las llamadas a la IA nunca se guardan en caché.
const VERSION = '__VERSION__';
const SHELL = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest',
  'js/app.js', 'js/ui.js', 'js/core.js', 'js/gemini.js', 'js/vision.js', 'js/store.js', 'js/media.js',
  'icons/192.png', 'icons/512.png', 'vendor/vision.mjs', 'vendor/selfie.tflite',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.includes('/vendor/wasm/')) return;
  // Primero red: una versión recién publicada se ve al instante. Sin conexión, caché.
  event.respondWith(
    fetch(event.request).then((res) => {
      if (res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(VERSION).then((cache) => cache.put(event.request, copy));
      }
      return res;
    }).catch(() => caches.match(event.request).then((hit) => hit || (event.request.mode === 'navigate' ? caches.match('index.html') : Response.error()))),
  );
});
