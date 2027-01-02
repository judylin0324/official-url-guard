// 產生 GitHub Pages 網站內容到 _site/：手機版檢查網頁、電腦版安裝說明與下載檔、官方清單 JSON、隱私權政策
// 用法：node tools/build-pages.mjs
import { mkdirSync, writeFileSync, copyFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OFFICIAL_SITES } from '../src/data/official-sites.js';
import { exportOfficial } from '../src/lib/remote-official.js';
import { exportHandouts, validateHandouts } from '../src/lib/remote-handouts.js';
import { HANDOUTS } from '../src/data/handouts.js';
import { LOGO_HASHES } from '../src/data/logo-hashes.js';
import { buildZip } from './build-zip.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, '_site');
mkdirSync(out, { recursive: true });
execFileSync(process.execPath, [path.join(root, 'tools/build-web.mjs')], { stdio: 'inherit' });
copyFileSync(path.join(root, 'web/index.html'), path.join(out, 'index.html'));
copyFileSync(path.join(root, 'web/privacy.html'), path.join(out, 'privacy.html'));
// 電腦版安裝說明、圖片，以及擴充功能的下載檔
const manifest = JSON.parse(readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const install = readFileSync(path.join(root, 'web/install.html'), 'utf8');
if (!install.includes('{{VERSION}}')) throw new Error('web/install.html 找不到 {{VERSION}}：下載檔的名字要帶版本號');
writeFileSync(path.join(out, 'install.html'), install.replaceAll('{{VERSION}}', manifest.version));
mkdirSync(path.join(out, 'img'), { recursive: true });
for (const f of readdirSync(path.join(root, 'web/img')).filter((x) => x.endsWith('.png'))) copyFileSync(path.join(root, 'web/img', f), path.join(out, 'img', f));
// 教學影片（按了才下載；web/sw.js 不攔 video/ 底下的檔案）
copyFileSync(path.join(root, 'web/video.html'), path.join(out, 'video.html'));
mkdirSync(path.join(out, 'video'), { recursive: true });
for (const f of ['guide.mp4', 'poster.jpg', 'qr.svg']) copyFileSync(path.join(root, 'web/video', f), path.join(out, 'video', f));
mkdirSync(path.join(out, 'download'), { recursive: true });
// 網址固定（別的網頁、舊版的說明都連到這裡）；存檔時的名字由 install.html 的 download 屬性帶上版本號
writeFileSync(path.join(out, 'download/official-url-guard.zip'), buildZip().data);
writeFileSync(path.join(out, 'download/official-url-guard-store.zip'), buildZip({ folder: '' }).data); // 上架商店用：manifest.json 要在最外層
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
// blocklist.txt 給 v0.11.0 以前的擴充功能；完整清單還沒產生過（剛加這個功能）時，先用小清單頂著，網址才不會是 404
copyFileSync(path.join(root, 'feed/blocklist.txt'), path.join(out, 'blocklist.txt'));
const fullList = path.join(root, 'feed/blocklist-full.txt');
copyFileSync(existsSync(fullList) ? fullList : path.join(root, 'feed/blocklist.txt'), path.join(out, 'blocklist-full.txt'));
copyFileSync(path.join(root, 'feed/meta.json'), path.join(out, 'blocklist-meta.json'));
writeFileSync(path.join(out, '.nojekyll'), '');
// 還沒上架商店，不會自動更新：擴充功能每天看一次這個檔案，有新版本就在工具列視窗提醒
writeFileSync(path.join(out, 'version.json'), JSON.stringify({ version: manifest.version }));
console.log(`_site/ 已產生：index.html、install.html、video.html、privacy.html、download/official-url-guard.zip、official-sites.json（${json.sites.length} 個機構）；插件版本 ${manifest.version}`);
