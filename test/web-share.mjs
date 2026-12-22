// 手機檢查網頁的隱私測試：在真的 Chromium 開啟網頁，記錄「伺服器收到的每一個請求」，
// 確認分享進來的訊息不會出現在網址、Referer 或請求內容裡。
// 執行：node test/web-share.mjs [網站資料夾]（省略時先產生 _site/；需要 playwright 與 Chromium）
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, '_site');
if (!process.argv[2]) execFileSync(process.execPath, [path.join(root, 'tools/build-pages.mjs')], { stdio: 'inherit' });

const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ' — ' + detail : ''}`); };

// ── 記錄所有請求的伺服器（模擬 GitHub Pages：放在子路徑底下，只接受 GET）──
const BASE = '/official-url-guard/';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.mp4': 'video/mp4', '.jpg': 'image/jpeg' };
const seen = [];
let oldSw = false; // 模擬還留在使用者瀏覽器裡的舊版離線程式（會攔影片、整支存起來）
const server = createServer((req, res) => {
  let body = '';
  req.setEncoding('utf8');
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    seen.push({ method: req.method, url: req.url, referer: req.headers.referer || '', body, range: req.headers.range || '' });
    if (req.method !== 'GET') { res.writeHead(405).end(); return; }
    const p = new URL(req.url, 'http://x').pathname;
    const rel = p.startsWith(BASE) ? p.slice(BASE.length) || 'index.html' : null;
    const file = rel && path.join(SITE, rel);
    if (!file || !file.startsWith(SITE) || !existsSync(file)) { res.writeHead(404).end(); return; }
    let data = readFileSync(file);
    if (rel === 'sw.js' && oldSw) {
      data = Buffer.from(data.toString('utf8').replace(/^.*HOME\}video\/.*$/gm, ''));
      if (data.includes('video/')) throw new Error('sw.js 改寫法了，請更新模擬舊版的方式');
    }
    const head = { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store', 'accept-ranges': 'bytes' };
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || ''); // 影片一段一段讀，和 GitHub Pages 一樣
    if (range) {
      const from = Number(range[1]), to = Math.min(range[2] ? Number(range[2]) : data.length - 1, data.length - 1);
      res.writeHead(206, { ...head, 'content-range': `bytes ${from}-${to}/${data.length}`, 'content-length': to - from + 1 }).end(data.subarray(from, to + 1));
      return;
    }
    res.writeHead(200, head).end(data);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const ORIGIN = `http://localhost:${server.address().port}`;
const HOME = ORIGIN + BASE;

/** 伺服器收到的請求裡有沒有這段文字（網址、Referer、內容都找，含編碼過的寫法） */
function leaksOf(secret) {
  const forms = [secret, encodeURIComponent(secret), new URLSearchParams({ x: secret }).toString().slice(2)];
  return seen.filter((r) => forms.some((f) => `${r.url}\n${r.referer}\n${r.body}`.includes(f)));
}
const show = (list) => list.slice(0, 3).map((r) => `${r.method} ${r.url.slice(0, 60)}${r.referer.includes('?') ? '（Referer 也帶著訊息）' : ''}`).join('；');

const manifest = JSON.parse(readFileSync(path.join(SITE, 'manifest.webmanifest'), 'utf8'));
const share = manifest.share_target;
const context = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'oug-web-')), { headless: true });
try {
  const page = await context.newPage();
  const boxValue = () => page.locator('#msg').inputValue();
  const waitBox = (text) => page.waitForFunction((t) => document.getElementById('msg')?.value.includes(t), text, { timeout: 8000 }).then(() => true, () => false);

  // 第一次開啟：讓 Service Worker 接管
  await page.goto(HOME);
  const controlled = await page.evaluate(() => Promise.race([
    (async () => {
      const reg = await navigator.serviceWorker.getRegistration() || await navigator.serviceWorker.register('sw.js');
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }));
      return Boolean(reg);
    })(),
    new Promise((r) => setTimeout(() => r(false), 8000)),
  ]));
  check('Service Worker 已接管網頁', controlled);

  // 1. 依目前 manifest 的設定，模擬 Android 把訊息「分享」進來
  const secret1 = '機密分享甲 https://ctbc-bank.top/a1';
  seen.length = 0;
  if ((share.method || 'GET').toUpperCase() === 'POST') {
    await page.evaluate(({ share: s, text }) => {
      const f = document.createElement('form');
      f.method = 'POST'; f.enctype = s.enctype; f.action = s.action;
      const i = document.createElement('input');
      i.name = s.params.text; i.value = text;
      f.append(i); document.body.append(f); f.submit();
    }, { share, text: secret1 });
  } else {
    await page.goto(`${HOME}?${new URLSearchParams({ [share.params.text]: secret1 })}`);
  }
  check('分享：網頁顯示分享進來的訊息並完成檢查', await waitBox('機密分享甲') && (await page.locator('.card.lv-danger').count()) > 0);
  await page.waitForTimeout(800);
  check('分享：訊息沒有送到伺服器（網址、Referer、內容）', leaksOf(secret1).length === 0, show(leaksOf(secret1)));
  check('分享：網址列不留訊息', !decodeURIComponent(page.url()).includes('機密'), '');
  const leftover = await page.evaluate(async () => {
    for (const k of await caches.keys()) {
      const c = await caches.open(k);
      for (const r of await c.keys()) if ((await (await c.match(r)).text()).includes('機密分享甲') || decodeURIComponent(r.url).includes('機密分享甲')) return `${k} ${r.url}`;
    }
    return '';
  });
  check('分享：讀取後手機上不留暫存', leftover === '', leftover);

  // 重新整理不會再出現上一則分享的訊息
  await page.goto('about:blank');
  await page.goto(HOME);
  check('分享：下次開啟不會再出現上一則訊息', !(await boxValue()).includes('機密分享甲'));

  // 2. 舊版已安裝的 App 仍用 GET 分享（?text=…）：新版 Service Worker 不能把訊息送出去
  const secret2 = '機密舊版乙 https://ctbc-bank.top/b2';
  seen.length = 0;
  await page.goto('about:blank');
  await page.goto(`${HOME}?${new URLSearchParams({ title: '機密標題', text: secret2 })}`);
  check('舊版分享：網頁仍能顯示訊息', await waitBox('機密舊版乙'));
  await page.waitForTimeout(800);
  check('舊版分享：訊息沒有送到伺服器（網址、Referer、內容）', leaksOf(secret2).length + leaksOf('機密標題').length === 0, show([...leaksOf(secret2), ...leaksOf('機密標題')]));

  // 3. 其他程式用 #text= 帶入訊息（# 後面的內容瀏覽器不會送到伺服器）
  const secret3 = '機密井號丙 https://ctbc-bank.top/c3';
  seen.length = 0;
  await page.goto('about:blank');
  await page.goto(`${HOME}#${new URLSearchParams({ text: secret3 })}`);
  check('#text=：網頁顯示訊息', await waitBox('機密井號丙'));
  check('#text=：訊息沒有送到伺服器', leaksOf(secret3).length === 0, show(leaksOf(secret3)));
  check('#text=：網址列不留訊息', !decodeURIComponent(page.url()).includes('機密'));
  // 網頁已經開著時再帶入另一則（只有 # 改變，不會重新載入）
  await page.evaluate(() => { location.hash = new URLSearchParams({ text: '機密井號丁' }).toString(); });
  check('#text=：網頁開著時再帶入也會更新', await waitBox('機密井號丁'));

  // 影片：不經過離線程式（瀏覽器直接一段一段讀），不會整支存在手機裡；看到一半離開，回來接著看
  if (existsSync(path.join(SITE, 'video.html'))) {
    const at = () => page.evaluate(() => { const v = document.getElementById('v'); return { t: v.currentTime, playing: !v.paused && v.readyState > 2, err: v.error?.message || '' }; });
    const plays = (sec) => page.waitForFunction((s) => { const v = document.getElementById('v'); return !v.paused && v.currentTime > s + 0.5 && v.currentTime < s + 20; }, sec, { timeout: 15000 }).then(() => true, () => false);
    seen.length = 0;
    await page.goto(HOME + 'video.html');
    await page.waitForTimeout(500);
    check('影片：打開網頁時還不會下載影片', !seen.some((r) => r.url.includes('.mp4')));
    await page.click('[data-part="install"]');
    check('影片：按「裝在電腦上」就從 3:51 開始播', await plays(231.8), JSON.stringify(await at()));
    await page.click('[data-part="use"]');
    check('影片：播放中可以跳到別段', await plays(492), JSON.stringify(await at()));
    const reads = seen.filter((r) => r.url.includes('.mp4'));
    check('影片：離線程式沒有攔下來，是一段一段讀', reads.length > 0 && reads.every((r) => r.range), `${reads.length} 次`);
    await page.click('.box.link a');
    check('影片：按「影片外面的網址」會到檢查訊息的網頁', (await page.locator('#msg').count()) === 1 && page.url() === HOME, page.url());
    await page.goto('about:blank');
    await page.goto(HOME + 'video.html');
    check('影片：回來時會說從哪裡接著看', /從剛才看到的 8:1\d 接著看/.test(await page.textContent('#from')), await page.textContent('#from'));
    await page.click('#big');
    check('影片：按播放鍵就接著看', await plays(492), JSON.stringify(await at()));
    await page.goto('about:blank');
    await page.goto(HOME + 'video.html#install');
    check('影片：從安裝說明按進來，從那一段開始，不接上次的', /3:51「裝在電腦上」/.test(await page.textContent('#from')), await page.textContent('#from'));
    await page.click('#big');
    await plays(231.8);
    await page.click('.box.link a'); await page.waitForSelector('#msg');
    await page.goBack();
    check('影片：看到一半去按網址，按「上一頁」回來會接著看', await page.evaluate(() => { const v = document.getElementById('v'); return v.readyState ? v.currentTime > 231 : /#t=23\d/.test(v.src); }), await page.textContent('#from'));
    const stored = await page.evaluate(async () => { const out = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) if (r.url.includes('/video/')) out.push(r.url); return out; });
    check('影片：沒有整支存在手機裡', stored.length === 0, stored.join(' '));

    // 以前開過網站的人：瀏覽器裡還是舊的離線程式，而且已經把整支影片存起來了
    oldSw = true;
    const ctx2 = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'oug-old-')), { headless: true });
    const q = await ctx2.newPage();
    await q.goto(HOME);
    await q.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 8000 });
    const kept = () => q.evaluate(async () => { const out = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) if (r.url.includes('/video/')) out.push(r.url.split('/').pop()); return out; });
    await q.evaluate(async () => { await (await fetch('video/guide.mp4')).arrayBuffer(); });
    for (let i = 0; i < 20 && !(await kept()).length; i++) await q.waitForTimeout(200);
    const before = await kept();
    oldSw = false; seen.length = 0;
    await q.goto(HOME + 'video.html');
    await q.click('#big'); // 「準備中…」的時候按不下去，等新的接手才會播
    const ok = await q.waitForFunction(() => document.getElementById('v').currentTime > 0.5, null, { timeout: 12000 }).then(() => true, () => false);
    const got = seen.filter((r) => r.url.includes('.mp4'));
    check('影片：還留著舊版離線程式的人，第一次按就放得出來', before.includes('guide.mp4') && ok && got.length > 0 && got.every((r) => r.range), `存過 ${before}，讀 ${got.length} 次`);
    for (let i = 0; i < 25 && (await kept()).length; i++) await q.waitForTimeout(200); // 換版時才刪，稍等一下
    const left = await kept();
    check('影片：舊版存在手機裡的那一份會刪掉', left.length === 0, left.join(' '));
    await ctx2.close();
  }

  // 4. 看過隱私權政策之後，離線開啟的首頁仍是檢查網頁；離線時也能接收分享
  if (existsSync(path.join(SITE, 'privacy.html'))) {
    await page.goto(HOME + 'privacy.html');
    await page.waitForTimeout(500);
    await page.goto(HOME);
    await page.goto(HOME + 'privacy.html');
    await page.waitForTimeout(500);
  }
  await page.goto('about:blank');
  await new Promise((r) => { server.close(r); server.closeAllConnections(); });
  await page.goto(HOME).catch(() => {});
  check('離線：首頁是檢查網頁，不是看過的其他頁面', (await page.locator('#msg').count()) === 1);
  if ((share.method || 'GET').toUpperCase() === 'POST' && (await page.locator('#msg').count())) {
    await page.evaluate(({ share: s }) => {
      const f = document.createElement('form');
      f.method = 'POST'; f.enctype = s.enctype; f.action = s.action;
      const i = document.createElement('input');
      i.name = s.params.text; i.value = '機密離線戊';
      f.append(i); document.body.append(f); f.submit();
    }, { share });
    check('離線：仍能接收分享', await waitBox('機密離線戊'));
  }
} finally {
  await context.close();
  if (server.listening) server.close();
}

const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} 項通過`);
process.exit(failed ? 1 : 0);
