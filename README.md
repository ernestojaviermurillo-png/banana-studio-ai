# Banana Studio AI

Estudio creativo completo para **Nano Banana 3** (`gemini-nano-banana-3`) y **Gemini Omni 1.2 Flash** (`gemini-omni-1.2-flash`) de la API oficial de Google Gemini.

- **App web instalable (PWA)** con interfaz futurista adaptable a Android.
- **Proyecto Android** (Capacitor 8) listo para generar APK.
- **Backend** en Node 24 (sin dependencias) o Cloudflare Workers para proteger la clave.
- **Herramientas gratuitas locales**: quitar fondos de imágenes y videos, cambiar fondos, editor de fotografía, constructor de prompts, galería, importación/exportación ZIP.
- **Generación con IA**: imágenes (1K–8K, transparencia, referencias), retoque fotográfico, personajes con poses consistentes y video con audio de hasta 15 s.

## Empieza ahora

- [Manual de instalación y uso](docs/MANUAL.md)
- [Variables de entorno de ejemplo](.env.example)
- Atajos: `npm ci && npm run build && npm start` · Ajustes en la app → clave o servidor · APK: `npm run android:apk` (o la versión publicada por GitHub Actions).

## Estructura

```
web/            PWA (HTML, CSS, JS sin framework)
server/         backend Node (index.js) y Cloudflare Worker (worker.js)
android/        proyecto Android Capacitor 8
scripts/        build.js (dist, iconos, motor local) · check-pwa.mjs
             · make-artifacts.mjs (iconos PNG)
tests/          unit.test.js · worker.test.js · e2e/ (Playwright, móvil y escritorio)
.github/        ci.yml (pruebas) · deploy-pages.yml (Pages + APK)
docs/MANUAL.md  manual completo
```

## Pruebas y auditoría

```bash
npm test            # núcleo, backend, ZIP, seguridad, worker
npm run test:e2e    # Chrome móvil y escritorio contra el servidor real
npm run build && node scripts/check-pwa.mjs
```

Los flujos de GitHub Actions ejecutan automáticamente estas pruebas y la compilación del APK en cada cambio y etiqueta.

## Licencia

MIT.
