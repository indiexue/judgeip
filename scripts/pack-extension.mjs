#!/usr/bin/env node
// 打包 Chrome 插件为 zip（Node 实现，无外部依赖）。
// 用法：node scripts/pack-extension.mjs
import { readdirSync, readFileSync, mkdirSync, writeFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../extension', import.meta.url));
const outDir = join(root, 'dist');
mkdirSync(outDir, { recursive: true });

const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
const outFile = join(outDir, `judgeip-extension-${manifest.version}.zip`);

// —— 递归收集文件（排除 dist 自身与隐藏文件）——
function collect(dir, base) {
  const entries = [];
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.') || name === 'dist') continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) entries.push(...collect(full, base));
    else entries.push(full);
  }
  return entries;
}
const files = collect(root, root).sort();

// —— CRC32 ——
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}
function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

// —— 手写 zip（deflate 压缩）——
const localParts = [];
const centralParts = [];
let offset = 0;

for (const file of files) {
  const rel = relative(root, file).split('\\').join('/');
  const nameBuf = Buffer.from(rel, 'utf8');
  const data = readFileSync(file);
  const compressed = deflateRawSync(data, { level: 9 });
  const crc = crc32(data);

  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);          // version needed
  local.writeUInt16LE(0x0800, 6);      // UTF-8 flag
  local.writeUInt16LE(8, 8);           // deflate
  local.writeUInt16LE(0, 10);          // mod time
  local.writeUInt16LE(0x21, 12);       // mod date (1980-01-01)
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(compressed.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  local.writeUInt16LE(0, 28);          // extra len
  localParts.push(local, nameBuf, compressed);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);        // version made by
  central.writeUInt16LE(20, 6);        // version needed
  central.writeUInt16LE(0x0800, 8);    // UTF-8 flag
  central.writeUInt16LE(8, 10);        // deflate
  central.writeUInt16LE(0, 12);
  central.writeUInt16LE(0x21, 14);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(compressed.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBuf.length, 28);
  central.writeUInt16LE(0, 30);        // extra
  central.writeUInt16LE(0, 32);        // comment
  central.writeUInt16LE(0, 34);        // disk
  central.writeUInt16LE(0, 36);        // internal attrs
  central.writeUInt32LE(0, 38);        // external attrs
  central.writeUInt32LE(offset, 42);   // local header offset
  centralParts.push({ buf: central, name: nameBuf });

  offset += 30 + nameBuf.length + compressed.length;
}

let centralSize = 0;
for (const c of centralParts) centralSize += 46 + c.name.length;

const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(0, 4);
end.writeUInt16LE(0, 6);
end.writeUInt16LE(files.length, 8);
end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(centralSize, 12);
end.writeUInt32LE(offset, 16);
end.writeUInt16LE(0, 20);

const zip = Buffer.concat([
  ...localParts,
  ...centralParts.flatMap((c) => [c.buf, c.name]),
  end,
]);
writeFileSync(outFile, zip);
console.log(`✓ ${outFile}  (${files.length} files, ${(zip.length / 1024).toFixed(1)} KB)`);
for (const f of files) console.log(`  - ${relative(root, f)}`);
