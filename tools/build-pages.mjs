// 產生 GitHub Pages 網站內容到 _site/：手機版簡訊檢查網頁、官方清單 JSON、隱私權政策
// 用法：node tools/build-pages.mjs
import { mkdirSync, writeFileSync, copyFileSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OFFICIAL_SITES } from '../src/data/official-sites.js';
import { exportOfficial } from '../src/lib/remote-official.js';
import { exportHandouts, validateHandouts } from '../src/lib/remote-handouts.js';
import { HANDOUTS } from '../src/data/handouts.js';
import { LOGO_HASHES } from '../src/data/logo-hashes.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, '_site');
mkdirSync(out, { recursive: true });
execFileSync(process.execPath, [path.join(root, 'tools/build-web.mjs')], { stdio: 'inherit' });
copyFileSync(path.join(root, 'web/index.html'), path.join(out, 'index.html'));
copyFileSync(path.join(root, 'web/privacy.html'), path.join(out, 'privacy.html'));
// 安裝成手機 App、接收「分享」所需的檔案
for (const f of ['manifest.webmanifest', 'sw.js', 'app-icon-192.png', 'app-icon-512.png']) copyFileSync(path.join(root, 'web', f), path.join(out, f));
// Gmail 收件匣過濾（Apps Script）：讓使用者直接打開複製
execFileSync(process.execPath, [path.join(root, 'tools/build-gmail.mjs')], { stdio: 'inherit' });
mkdirSync(path.join(out, 'gmail'), { recursive: true });
for (const f of ['Code.gs', 'Engine.gs']) copyFileSync(path.join(root, 'gmail/dist', f), path.join(out, 'gmail', f));
const json = exportOfficial(OFFICIAL_SITES);
writeFileSync(path.join(out, 'official-sites.json'), JSON.stringify(json));
// 政府發錢的發放現況：擴充功能每天下載，官網公布時不用等改版
const handouts = exportHandouts(HANDOUTS);
const checked = validateHandouts(handouts, HANDOUTS);
if (!checked.ok) throw new Error(`發放資料不合格：${checked.error}`);
writeFileSync(path.join(out, 'handouts.json'), JSON.stringify(handouts));
writeFileSync(path.join(out, 'logo-hashes.json'), JSON.stringify(LOGO_HASHES));
// 每日彙整的涉詐網域清單（tools/build-feed.mjs 產生，由「每日涉詐清單彙整」工作流程提交到 feed/）
copyFileSync(path.join(root, 'feed/blocklist.txt'), path.join(out, 'blocklist.txt'));
copyFileSync(path.join(root, 'feed/meta.json'), path.join(out, 'blocklist-meta.json'));
writeFileSync(path.join(out, '.nojekyll'), '');
const manifest = JSON.parse(readFileSync(path.join(root, 'manifest.json'), 'utf8'));
console.log(`_site/ 已產生：index.html、privacy.html、official-sites.json（${json.sites.length} 個機構）；插件版本 ${manifest.version}`);
