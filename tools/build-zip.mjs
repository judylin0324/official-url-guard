// 把擴充功能打包成 zip（只用 Node，不用另外安裝工具）。網站下載和 GitHub 發行版用同一個程式。
//
// 給一般人下載的：全部包在一個 official-url-guard 資料夾裡。解壓縮後跳出的視窗裡就只有這個資料夾，
// 整個剪下、貼到「文件」就好；更新時貼到同一個地方選「取代」。檔案散在最外層的話，新手不知道該搬哪些。
// 給商店上傳的（--store）：manifest.json 要在最外層，商店才收。
// 檔名只能用英文：中文檔名在 Windows 內建解壓縮可能變成亂碼。
// 用法：node tools/build-zip.mjs <輸出檔案.zip> [--store]
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

function filesOf(rel) {
  return readdirSync(path.join(root, rel), { withFileTypes: true })
    .filter((d) => !d.name.startsWith('.'))
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((d) => (d.isDirectory() ? filesOf(`${rel}/${d.name}`) : [`${rel}/${d.name}`]));
}

/** @returns {{ files: string[], data: Buffer }} */
export function buildZip({ folder = 'official-url-guard/' } = {}) {
  const files = ['manifest.json', ...filesOf('icons'), ...filesOf('src')];
  const parts = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    if (/[^\x21-\x7e]/.test(f)) throw new Error(`檔名只能用英文：${f}`);
    const name = Buffer.from(folder + f, 'ascii');
    const raw = readFileSync(path.join(root, f));
    const body = deflateRawSync(raw, { level: 9 });
    const head = Buffer.alloc(26); // 本機檔頭與中央目錄共用的欄位
    head.writeUInt16LE(20, 0); // 需要的版本
    head.writeUInt16LE(0, 2);
    head.writeUInt16LE(8, 4); // deflate
    head.writeUInt16LE(0, 6); // 時間固定：同樣的內容，每次打包出來都一樣
    head.writeUInt16LE(((2026 - 1980) << 9) | (1 << 5) | 1, 8);
    head.writeUInt32LE(crc32(raw), 10);
    head.writeUInt32LE(body.length, 14);
    head.writeUInt32LE(raw.length, 18);
    head.writeUInt16LE(name.length, 22);
    parts.push(Buffer.from([0x50, 0x4b, 3, 4]), head, name, body);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    central.push(Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), head, tail, name);
    offset += 4 + head.length + name.length + body.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return { files, data: Buffer.concat([...parts, dir, end]) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2).filter((a) => a !== '--store');
  const out = path.resolve(args[0] || path.join(root, 'dist/official-url-guard.zip'));
  const { files, data } = buildZip(process.argv.includes('--store') ? { folder: '' } : {});
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, data);
  console.log(`${path.basename(out)}：${files.length} 個檔案，${Math.round(data.length / 1024)} KB`);
}
