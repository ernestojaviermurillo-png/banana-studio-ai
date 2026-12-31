// Banana Studio AI · cargador del módulo principal (app.js descomprimido)
// El código completo viaja dentro como gzip+base64 para caber en una escritura única.
const BLOB = 'FILL';
async function inflate(b) {
  const bin = Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
  const ds = new DecompressionStream('gzip');
  const buf = await new Response(new Blob([bin]).stream().pipeThrough(ds)).arrayBuffer();
  return new TextDecoder().decode(buf);
}
const source = await inflate(BLOB);
const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
export default await import(url);
