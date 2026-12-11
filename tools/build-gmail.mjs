// 產生 Gmail 收件匣過濾的 Apps Script 檔案到 gmail/dist/：Code.gs（主程式）、Engine.gs（判斷引擎＋URL 替代實作）
// 用法：node tools/build-gmail.mjs
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ENGINE_FILES, bundleEngine } from './build-engine.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');

export function buildEngine() {
  const code = bundleEngine([...ENGINE_FILES, 'src/lib/blocklist.js']);
  const version = JSON.parse(read('manifest.json')).version;
  return `// 自動產生：node tools/build-gmail.mjs（請勿手動修改）官網守門員判斷引擎 v${version}\n${read('gmail/url-polyfill.js')}\n`
    + `var OUG = (function () {\n${code}\nreturn { buildContext, assessUrl, assessMessage, parseDomainList, sanitizeDomains, OFFICIAL_SITES, version: '${version}' };\n})();\n`;
}

// Windows 的路徑要先轉成 file:/// 網址才能比對，否則直接執行時什麼都不會產生，也不會報錯
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const out = path.join(root, 'gmail/dist');
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, 'Engine.gs'), buildEngine());
  copyFileSync(path.join(root, 'gmail/Code.gs'), path.join(out, 'Code.gs'));
  console.log('gmail/dist/ 已產生：Code.gs、Engine.gs');
}
