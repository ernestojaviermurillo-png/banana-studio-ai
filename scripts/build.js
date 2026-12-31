import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
const MODEL_URLS = [
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite',
  'https://huggingface.co/litert-community/MediaPipe-ImageSegmenter-Selfie-Square/resolve/main/selfie_segmenter.tflite',
];
async function model() {
  const cache = '.cache/selfie_segmenter.tflite';
  if (existsSync(cache)) return readFileSync(cache);
  for (const url of MODEL_URLS) {
    try {
      const res = await fetch(url); const bytes = Buffer.from(await res.arrayBuffer());
      if (res.ok && bytes.length > 100000) { mkdirSync('.cache', { recursive: true }); writeFileSync(cache, bytes); return bytes; }
    } catch (e) { console.warn(`Descarga fallida: ${e.message}`); }
  }
  throw new Error('No se pudo descargar el modelo de segmentación.');
}
const version = `${JSON.parse(readFileSync('package.json', 'utf8')).version}-${(process.env.GITHUB_SHA || Date.now().toString(36)).slice(0, 8)}`;
rmSync('dist', { recursive: true, force: true });
cpSync('web', 'dist', { recursive: true });
writeFileSync('dist/sw.js', readFileSync('web/sw.js', 'utf8').replace('__VERSION__', version));
mkdirSync('dist/icons', { recursive: true });
mkdirSync('dist/vendor/wasm', { recursive: true });
cpSync('node_modules/@mediapipe/tasks-vision/vision_bundle.mjs', 'dist/vendor/vision.mjs');
cpSync('node_modules/@mediapipe/tasks-vision/wasm', 'dist/vendor/wasm', { recursive: true });
writeFileSync('dist/vendor/selfie.tflite', await model());
writeFileSync('dist/.nojekyll', '');
console.log(`dist/ listo · ${version}`);
