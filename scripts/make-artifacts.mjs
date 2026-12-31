// Genera los PNG del repositorio (PWA y Android).
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { crc32 } from '../web/js/core.js';
const icon = (size) => {
  const raw = Buffer.alloc(size * (size * 4 + 1)), S = 3;
  const inside = (x, y) => Math.hypot(x - 0.46, y - 0.44) < 0.32 && Math.hypot(x - 0.36, y - 0.31) > 0.31;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let hit = 0;
    for (let a = 0; a < S; a++) for (let b = 0; b < S; b++) hit += inside((x + (a + 0.5) / S) / size, (y + (b + 0.5) / S) / size);
    const k = hit / (S * S), i = y * (size * 4 + 1) + 1 + x * 4;
    [[16, 255], [19, 216], [17, 61]].forEach(([bg, fg], n) => { raw[i + n] = Math.round(bg + (fg - bg) * k); });
    raw[i + 3] = 255;
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head.set([8, 6], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
};
const put = (path, size) => { mkdirSync(path.slice(0, path.lastIndexOf('/')), { recursive: true }); writeFileSync(path, icon(size)); };
put('web/icons/192.png', 192); put('web/icons/512.png', 512);
const R = 'android/app/src/main/res';
for (const [d, s] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]]) {
  put(`${R}/mipmap-${d}/ic_launcher.png`, s); put(`${R}/mipmap-${d}/ic_launcher_round.png`, s);
}
put(`${R}/mipmap-xxxhdpi/ic_launcher_foreground.png`, 512);
