import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
const dist = 'dist'; const problems = [];
const ok = (c, m) => { if (!c) problems.push(m); };
for (const f of ['index.html', 'styles.css', 'sw.js', 'manifest.webmanifest', 'icons/192.png', 'icons/512.png', 'vendor/vision.mjs', 'vendor/selfie.tflite', 'vendor/wasm']) ok(existsSync(join(dist, f)), `falta dist/${f}`);
ok(existsSync(join(dist, 'vendor/selfie.tflite')) && statSync(join(dist, 'vendor/selfie.tflite')).size > 100000, 'modelo de segmentación inválido');
const manifest = JSON.parse(readFileSync(join(dist, 'manifest.webmanifest'), 'utf8'));
ok(manifest.display === 'standalone', 'display no es standalone');
for (const i of manifest.icons || []) ok(existsSync(join(dist, i.src)), `icono inexistente: ${i.src}`);
const sw = readFileSync(join(dist, 'sw.js'), 'utf8');
ok(!sw.includes('__VERSION__'), 'versión del SW sin reemplazar');
if (problems.length) { console.error('Problemas PWA:\n- ' + problems.join('\n- ')); process.exit(1); }
console.log('PWA verificada: manifest, service worker, iconos y shell OK');
