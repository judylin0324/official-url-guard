// 手機檢查網頁和安裝說明好不好用的測試：例子不會和自己的訊息混在一起、貼不上時不留舊結果、字放大不會破版…
// 執行：node test/web-ui.mjs [截圖輸出資料夾]（會先產生 _site/）
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.argv[2] || path.join(ROOT, 'test', 'screenshots');
mkdirSync(SHOTS, { recursive: true });
execFileSync(process.execPath, [path.join(ROOT, 'tools/build-pages.mjs')]);
const SITE = path.join(ROOT, '_site');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
const server = createServer((req, res) => {
  const f = path.join(SITE, new URL(req.url, 'http://x').pathname.replace('/official-url-guard/', '') || 'index.html');
  if (!f.startsWith(SITE) || !existsSync(f) || statSync(f).isDirectory()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }).end(readFileSync(f));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const HOME = `http://localhost:${server.address().port}/official-url-guard/`;

const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ' — ' + detail : ''}`); };
const browser = await chromium.launch();
const SCAM = '【監理服務網】您有一筆罰鍰逾期未繳，請於今日內至 https://www.mvdis.gov.tw.pay-fine.top/login 繳納。';
const open = async (extra = {}, url = '') => {
  const ctx = await browser.newContext({ ...devices['Pixel 7'], locale: 'zh-TW', serviceWorkers: 'block', ...extra });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const p = await ctx.newPage();
  p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
  await p.goto(HOME + url); await p.waitForTimeout(400);
  p.shot = (n) => p.screenshot({ path: path.join(SHOTS, `${n}.png`), fullPage: true });
  return p;
};
const paste = async (p, t) => { await p.evaluate((x) => navigator.clipboard.writeText(x), t); await p.click('#paste'); await p.waitForTimeout(250); };
const title = (p) => p.textContent('.banner h2');

// ───── 手機網頁 ─────
const p = await open({ permissions: ['clipboard-read', 'clipboard-write'] });
await p.click('#next');
check('例子有標明是編出來的', /編出來的例子/.test(await p.textContent('#msgLabel')) && (await p.inputValue('#msg')).length > 10);
await p.click('#msg');
await p.keyboard.type('你好');
check('在例子上面點一下再打字：例子會先清掉，不會混在一起', (await p.inputValue('#msg')) === '你好', await p.inputValue('#msg'));
await p.click('#next');
await p.focus('#paste'); await p.keyboard.press('Tab'); await p.keyboard.type('嗨');
check('只用鍵盤移過去打字也一樣', (await p.inputValue('#msg')) === '嗨', await p.inputValue('#msg'));
await paste(p, SCAM);
check('貼上就檢查，並寫出檢查的是哪一則', /很可能是詐騙/.test(await title(p)) && /你檢查的是：「【監理服務網】/.test(await p.textContent('.quote')), await p.textContent('.quote'));
await p.shot('web-danger');
await p.evaluate(() => navigator.clipboard.writeText('')); await p.click('#paste'); await p.waitForTimeout(250);
check('還沒複製就按「貼上」：上一則的結果不會留在畫面上', await p.locator('.banner').count() === 0 && (await p.inputValue('#msg')) === '' && /還沒有複製到訊息/.test(await p.textContent('#help')));
await paste(p, `這則訊息很可能是詐騙，不要點裡面的連結。\n收到奇怪的訊息，可以自己貼上來檢查：https://judylin0324.github.io/official-url-guard/`);
check('家人轉傳的提醒：不把這個工具自己說成可疑網站', /官網守門員自己的網址/.test(await title(p)), await title(p));
await paste(p, '停車費逾期 https://pay-fine.top/a 官網 https://www.gov.taipei/ 客服 https://lin.ee/abc 備用 https://parking-fee.cfd/b');
check('好幾個連結：只攤開最危險的，其他收起來，行動按鈕緊接在後', await p.locator('#results > .card').count() === 1 && /還有 3 個連結/.test(await p.textContent('#others summary')) && await p.evaluate(() => { const l = [...document.getElementById('results').children]; return l.findIndex((x) => x.classList.contains('next')) < l.findIndex((x) => x.id === 'others'); }));
await p.shot('web-many-links');
await paste(p, '媽，我手機壞了，這是我的新號碼 0912345678，加我LINE');
check('沒有網址的「家人換號碼」訊息：教人打原本的電話問', /原本存的電話/.test(await p.textContent('.banner')) && /不要照做|可疑/.test(await title(p)), await title(p));

// 手機把字放大（手機的「字體大小」設定會把每個字一起放大）
await paste(p, SCAM);
for (const k of [1.3, 1.5]) {
  const bad = await p.evaluate((scale) => {
    const all = [...document.querySelectorAll('body, body *')].map((e) => [e, parseFloat(getComputedStyle(e).fontSize)]);
    for (const [e, s] of all) e.style.fontSize = `${s * scale}px`;
    const seal = document.querySelector('.seal');
    const out = [];
    if (seal.scrollWidth > seal.clientWidth + 1 || seal.scrollHeight > seal.clientHeight + 1) out.push('圖章的字超出框框');
    if (document.documentElement.scrollWidth > innerWidth) out.push(`整頁變成要左右滑（${document.documentElement.scrollWidth} > ${innerWidth}）`);
    return out;
  }, k);
  if (k === 1.5) await p.shot('web-big-text');
  check(`字放大到 ${k * 100}%：不會超出框框、不用左右滑`, !bad.length, bad.join('、'));
  await p.evaluate(() => document.querySelectorAll('body, body *').forEach((e) => { e.style.fontSize = ''; }));
}
check('網頁程式沒有錯誤', !p.errs.length, p.errs.join('；'));

// 瀏覽器不讓網頁讀剪貼簿
const q = await open();
await q.evaluate(() => { navigator.clipboard.readText = () => Promise.reject(new Error('denied')); });
await q.fill('#msg', SCAM); await q.click('#go'); await q.waitForTimeout(200);
await q.click('#paste'); await q.waitForTimeout(200);
check('瀏覽器不給貼上：清掉舊的，教人按住框框自己貼', await q.locator('.banner').count() === 0 && (await q.inputValue('#msg')) === '' && /按住下面的框框/.test(await q.textContent('#help')));
check('一般瀏覽器不顯示 LINE 的提示', await q.isHidden('#inLine'));
const line = await open({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/15.0.0' });
check('在 LINE 裡打開：先說離開後怎麼回來', /再點一次家人傳給你的網址/.test(await line.textContent('#inLine')) && await line.isVisible('#inLine'));

// ───── 安裝說明 ─────
const pc = { viewport: { width: 1000, height: 800 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 };
const chromeUa = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36';
const w = await open({ ...pc, userAgent: chromeUa }, 'install.html');
const vis = (pg) => pg.evaluate(() => document.querySelector('main').innerText);
const broken = (pg) => pg.evaluate(async () => { for (const i of document.images) if (i.offsetParent) await i.decode().catch(() => {}); return [...document.images].filter((i) => i.offsetParent && !i.naturalWidth).map((i) => i.src); });
let text = await vis(w);
check('安裝說明（Windows＋Chrome）：只顯示自己用得到的步驟', /載入未封裝項目/.test(text) && !/載入解壓縮」，/.test(text) && /解壓縮全部/.test(text) && !/Finder/.test(text));
check('安裝說明：提醒不要關掉這一頁，並開新的分頁', /這一頁不要關掉/.test(text) && /開一個新的分頁/.test(text));
check('安裝說明的圖都看得到', !(await broken(w)).length, (await broken(w)).join(' '));
await w.shot('install-chrome');
const e = await open({ ...pc, userAgent: `${chromeUa} Edg/150.0.0.0` }, 'install.html');
text = await vis(e);
check('安裝說明（Edge）：自動換成 Edge 的按鈕名稱和圖', /載入解壓縮/.test(text) && /edge:\/\/extensions/.test(text) && !/載入未封裝項目/.test(text) && !(await broken(e)).length && await e.locator('img.for-edge:visible').count() === 3);
await e.shot('install-edge');
const mac = await open({ ...pc, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36' }, 'install.html#update');
text = await vis(mac);
check('安裝說明（Mac）：換成 Mac 的步驟；更新說明自己就能看懂', /下載項目/.test(text) && !/檔案總管/.test(text) && await mac.isVisible('#update a[download]') && /完成更新/.test(await mac.textContent('#update')));
const small = await open({}, 'install.html');
check('手機打開安裝說明：說手機不用安裝，而且不用左右滑', await small.isVisible('#phone') && await small.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

await browser.close();
server.close();
const fail = results.filter((x) => !x).length;
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
