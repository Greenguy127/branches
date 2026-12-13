import { deflateSync } from "node:zlib";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const name = Buffer.from(type);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([len, name, data, crc]);
}

function png(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y += 1) {
    const row = y * (size * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < size; x += 1) {
      const [r, g, b, a] = pixel(x, y, size);
      const i = row + 1 + x * 4;
      raw[i] = r;
      raw[i + 1] = g;
      raw[i + 2] = b;
      raw[i + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function pixel(x, y, size) {
  const px = (x / size) * 108;
  const py = (y / size) * 108;
  const rect = (x0, y0, w, h) => px >= x0 && px < x0 + w && py >= y0 && py < y0 + h;
  const stroke = (x0, y0, x1, y1, thickness) => {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / len2));
    return Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy)) <= thickness;
  };
  const on =
    rect(40, 16, 28, 28) ||
    rect(16, 64, 22, 22) ||
    rect(43, 64, 22, 22) ||
    rect(70, 64, 22, 22) ||
    stroke(54, 44, 54, 64, 1.5) ||
    stroke(27, 64, 81, 64, 1.5);
  return on ? [244, 244, 244, 255] : [0, 0, 0, 255];
}

await mkdir("public", { recursive: true });
await mkdir("android", { recursive: true });
await writeFile("public/icon-192.png", png(192));
await writeFile("public/icon-512.png", png(512));
await writeFile("public/apple-touch-icon.png", png(180));
await writeFile("android/ic_launcher.png", png(192));
console.log("Wrote launcher icons");
