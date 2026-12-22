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
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
const server = createServer((req, res) => {
  const f = path.join(SITE, new URL(req.url, 'http://x').pathname.replace('/official-url-guard/', '') || 'index.html');
  if (!f.startsWith(SITE) || !existsSync(f) || statSync(f).isDirectory()) { res.writeHead(404).end(); return; }
  const data = readFileSync(f), type = TYPES[path.extname(f)] || 'application/octet-stream';
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || ''); // 影片要能跳段，和 GitHub Pages 一樣
  if (range) {
    const from = Number(range[1]), to = Math.min(range[2] ? Number(range[2]) : data.length - 1, data.length - 1);
    res.writeHead(206, { 'content-type': type, 'accept-ranges': 'bytes', 'content-range': `bytes ${from}-${to}/${data.length}`, 'content-length': to - from + 1 }).end(data.subarray(from, to + 1));
    return;
  }
  res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes' }).end(data);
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
const level = (p) => p.getAttribute('#banner', 'data-level');
/** 放進有格式的內容或圖片：信件裡看到的字和真正的連結不一樣 */
const copyRich = (p, parts) => p.evaluate(async (x) => {
  const item = {};
  for (const [type, v] of Object.entries(x)) item[type] = type.startsWith('image/') ? await (await fetch(v)).blob() : new Blob([v], { type });
  await navigator.clipboard.write([new ClipboardItem(item)]);
}, parts);
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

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
check('還沒複製就按「貼上」：上一則的結果不會留在畫面上', await p.locator('.banner').count() === 0 && (await p.inputValue('#msg')) === '' && /還沒有複製到/.test(await p.textContent('#help')) && /圖片或 QR Code，這裡沒辦法檢查/.test(await p.textContent('#help')), await p.textContent('#help'));
await paste(p, `這則訊息很可能是詐騙，不要點裡面的連結。\n收到奇怪的訊息，可以自己貼上來檢查：https://judylin0324.github.io/official-url-guard/`);
check('家人轉傳的提醒：不把這個工具自己說成可疑網站', /官網守門員自己的網址/.test(await title(p)), await title(p));
await paste(p, '停車費逾期 https://pay-fine.top/a 官網 https://www.gov.taipei/ 客服 https://lin.ee/abc 備用 https://parking-fee.cfd/b');
check('好幾個連結：只攤開最危險的，其他收起來，行動按鈕緊接在後', await p.locator('#results > .card').count() === 1 && /還有 3 個連結/.test(await p.textContent('#others summary')) && await p.evaluate(() => { const l = [...document.getElementById('results').children]; return l.findIndex((x) => x.classList.contains('next')) < l.findIndex((x) => x.id === 'others'); }));
await p.shot('web-many-links');
await paste(p, '【財政部】普發現金1萬元 您尚未登記，請立即登記 https://10000gov-tw.vip/apply ，先付手續費 100 元，加 LINE 專員 @tax888，驗證碼請回傳給專員。');
check('可疑的地方很多時：先攤開兩條，「打 165」緊接在後，不用滑很久', await p.locator('#results > .note').count() === 2 && await p.locator('#moreNotes').count() === 1
  && await p.evaluate(() => document.querySelector('#results a[href="tel:165"]').getBoundingClientRect().bottom - document.getElementById('results').getBoundingClientRect().top < 760),
`${await p.evaluate(() => Math.round(document.querySelector('#results a[href="tel:165"]').getBoundingClientRect().bottom - document.getElementById('results').getBoundingClientRect().top))} px`);
await paste(p, '媽，我手機壞了，這是我的新號碼 0912345678，加我LINE');
check('沒有網址的「家人換號碼」訊息：教人打原本的電話問', /原本.{0,4}電話/.test(await p.textContent('#results')) && ['unknown', 'caution'].includes(await level(p)), await title(p));

// 信件：看到的字是官網，真正的連結藏在後面。按鈕和自己貼上，結果要一樣
for (const [name, plain, html] of [
  ['看到的是官網網址', '台電電費通知，請至 https://www.taipower.com.tw 繳納', '<p>台電電費通知，請至 <a href="https://taipower-bill.top/pay">https://www.taipower.com.tw</a> 繳納</p>'],
  ['只有一個「立即繳費」按鈕', '您的電費逾期未繳\n立即繳費', '<p>您的電費逾期未繳</p><a href="https://taipower-bill.top/pay">立即繳費</a>'],
]) {
  await copyRich(p, { 'text/plain': plain, 'text/html': html });
  await p.click('#paste'); await p.waitForTimeout(300);
  const byButton = [await level(p), await p.textContent('#results .card .host')];
  await p.evaluate(() => { document.getElementById('msg').value = ''; document.getElementById('results').replaceChildren(); });
  await p.focus('#msg'); await p.keyboard.press('Control+V'); await p.waitForTimeout(300);
  const byHand = [await level(p), await p.textContent('#results .card .host')];
  check(`信件（${name}）：按「貼上訊息」也找得到藏在後面的假連結，和自己貼上的結果一樣`, byButton[0] === 'danger' && /taipower-bill\.top/.test(byButton[1]) && byButton.join() === byHand.join(), `${byButton.join(' ')} ／ ${byHand.join(' ')}`);
}
await copyRich(p, { 'image/png': PNG });
await p.click('#paste'); await p.waitForTimeout(300);
check('複製到圖片：說明圖片和 QR Code 不能檢查，不留舊結果', await p.locator('.banner').count() === 0 && /圖片.*QR Code.*沒辦法檢查.*165/.test(await p.textContent('#help')), await p.textContent('#help'));

// 政府發錢的清單：訊息在講才打開，下一則不是就收回去
const payoutsOpen = () => p.evaluate(() => document.getElementById('payouts').open);
await paste(p, '【財政部】普發現金1萬元 您尚未登記，請立即登記 https://10000gov-tw.vip/apply');
const openFor = await payoutsOpen();
await paste(p, '明天晚上回家吃飯嗎？');
check('政府發錢的清單：訊息在講發錢才打開，下一則不是就收回去', openFor && !(await payoutsOpen()));
await paste(p, '高薪兼職日領現金3000，意者加賴 abc123');
check('只是提到「現金」的打工訊息：不打開政府發錢的清單', !(await payoutsOpen()));

// 官網是真的，訊息不一定是真的
await paste(p, '中央銀行公告請看 https://www.cbc.gov.tw/');
check('連結是官方網站：仍然留著「打 165」', await level(p) === 'official' && await p.locator('#results a[href="tel:165"]').count() >= 1, await title(p));
await paste(p, '點這裡加入「王家大家庭」群組 https://line.me/R/ti/g/AbCdEfGhIj');
check('家人的群組邀請：灰色，不說成可疑訊息', await level(p) === 'platform' && await p.locator('.banner.b-neutral').count() === 1 && !/有可疑的地方/.test(await title(p)), await title(p));
await p.shot('web-platform');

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
await q.evaluate(() => {
  window.asked = 0;
  const no = () => { window.asked++; return Promise.reject(new DOMException('denied', 'NotAllowedError')); };
  navigator.clipboard.read = no; navigator.clipboard.readText = no;
});
await q.fill('#msg', SCAM); await q.click('#go'); await q.waitForTimeout(200);
await q.click('#paste'); await q.waitForTimeout(200);
check('瀏覽器不給貼上：清掉舊的，教人按住框框自己貼', await q.locator('.banner').count() === 0 && (await q.inputValue('#msg')) === '' && /按住下面的框框/.test(await q.textContent('#help')));
check('使用者沒答應時，不會馬上再問第二次', await q.evaluate(() => window.asked) === 1);
check('Android：步驟寫「複製」「允許」', /選「複製」/.test(await q.textContent('.steps')) && /「允許」/.test(await q.textContent('.steps')) && !/拷貝/.test(await q.textContent('.steps')));
// 舊的瀏覽器只能讀文字
await q.evaluate(() => { navigator.clipboard.read = undefined; navigator.clipboard.readText = () => Promise.resolve('停車費逾期 https://pay-fine.top/a'); });
await q.click('#paste'); await q.waitForTimeout(200);
check('舊的瀏覽器只給文字：照樣檢查', await level(q) === 'danger' || await level(q) === 'caution');
const ip = await open({ ...devices['iPhone 13'], defaultBrowserType: undefined });
const steps = await ip.textContent('.steps');
check('iPhone：步驟用手機上看得到的字（拷貝、貼上），不寫「允許」', /「拷貝」/.test(steps) && /跳出小小的「貼上」/.test(steps) && !/允許/.test(steps), steps.replace(/\s+/g, ' '));
await ip.click('#go');
check('iPhone：說明文字也用一樣的字', /拷貝/.test(await ip.textContent('#help')), await ip.textContent('#help'));
await ip.shot('web-iphone');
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

// ───── 教學影片頁 ─────
{
  const dir = 'video.html';
  const wide = (q) => q.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const m = await open({ permissions: ['clipboard-read', 'clipboard-write'] }, dir);
  check('影片頁：影片一打開就看得到，正下方是「影片外面的網址」和傳給家人', await m.evaluate(() => {
    const [v, a, c] = ['#v', '.box.link a', '#copy'].map((s) => document.querySelector(s).getBoundingClientRect());
    return v.top >= 0 && v.bottom < innerHeight && a.top > v.bottom && a.bottom < innerHeight && c.top > a.bottom;
  }));
  await m.click('#copy');
  const sent = await m.evaluate(() => navigator.clipboard.readText());
  check('影片頁：「複製連結」有影片和檢查訊息兩個網址，每個自己一行', ['https://judylin0324.github.io/official-url-guard/video.html', 'https://judylin0324.github.io/official-url-guard/'].every((u) => sent.split('\n').includes(u)) && /複製好了/.test(await m.textContent('#copied')));
  check('影片頁：手機會說「先不要按」、可以放大，看不到電腦的說明', await m.isVisible('text=只有一支手機的人，先不要按') && await m.isVisible('#zoom') && !(await m.isVisible('.for-pc')));
  await m.click('#zoom');
  check('影片頁：「按這裡放大」會播放並放大到整個螢幕', await m.waitForFunction(() => document.fullscreenElement?.id === 'v' && !document.getElementById('v').paused, null, { timeout: 8000 }).then(() => true, () => false));
  await m.evaluate(() => document.exitFullscreen()); 
  await m.evaluate(() => { document.getElementById('v').currentTime = 223; });
  check('影片頁：手機的部分教完時，才請人去按網址', await m.waitForFunction(() => /手機的部分教完了/.test(document.getElementById('from').textContent), null, { timeout: 12000 }).then(() => true, () => false));
  await m.reload(); await m.waitForTimeout(400);
  check('影片頁：封面圖有出來、按鈕夠大', await m.evaluate(async () => { const i = new Image(); i.src = document.getElementById('v').poster; await i.decode(); return i.naturalWidth === 1280 && [...document.querySelectorAll('#parts button')].every((b) => b.getBoundingClientRect().height >= 48); }));
  check('影片頁：一顆大的播放鍵，沒有超出影片', await m.evaluate(() => { const [v, b] = ['v', 'big'].map((x) => document.getElementById(x).getBoundingClientRect()); return b.height >= 56 && b.left >= v.left && b.right <= v.right && b.bottom < v.bottom && !document.getElementById('v').controls; }));
  await m.shot('video-phone');
  const n = await open({ viewport: { width: 320, height: 640 } }, dir);
  check('影片頁：很窄的手機也不會超出畫面', (await wide(n)) <= 0, `${await wide(n)} px`);
  const c = await open({ ...devices['Desktop Chrome'], viewport: { width: 1280, height: 860 }, colorScheme: 'dark' }, `${dir}#install`);
  check('影片頁：從安裝說明過來，會說從 3:51 開始', /3:51「裝在電腦上」/.test(await c.textContent('#from')));
  await c.shot('video-desktop');
  const j = await open({}, `${dir}#install`);
  check('影片頁：手機從安裝說明過來，影片就在眼前，不會捲到下面', await j.evaluate(() => scrollY === 0 && document.getElementById('from').getBoundingClientRect().bottom < innerHeight));
  await j.screenshot({ path: path.join(SHOTS, 'video-phone-top.png') });
  const i = await open({ ...devices['Desktop Chrome'], viewport: { width: 1280, height: 860 } }, 'install.html');
  await i.shot('install-video-link');
  const [tab] = await Promise.all([i.context().waitForEvent('page'), i.click('#video')]);
  await tab.waitForSelector('#from:not([hidden])');
  check('安裝說明：「看影片跟著做」開在另一個分頁，從第 1 步開始，安裝說明還在', /install\.html$/.test(i.url()) && /5:04「第 1 步/.test(await tab.textContent('#from')), await tab.textContent('#from'));
  check('影片頁：電腦上看得到「跟著做」和方塊圖案，看不到手機的說明', await tab.isVisible('.for-pc') && !(await tab.isVisible('#zoom')) && !(await tab.isVisible('text=只有一支手機的人')));
  await tab.locator('.for-pc img').screenshot({ path: path.join(SHOTS, 'video-qr.png') });
  await tab.screenshot({ path: path.join(SHOTS, 'video-desktop-step1.png') });
  const h = await open(); await h.shot('web-home-video-link'); 
  check('手機首頁：有影片的入口，在檢查訊息的下面', await h.evaluate(() => { const a = document.getElementById('video'); return a.href.endsWith('/video.html') && a.getBoundingClientRect().top > document.getElementById('form').getBoundingClientRect().bottom; }));
  for (const [k, q] of Object.entries({ m, n, c, j, i, h })) check(`影片相關網頁沒有程式錯誤（${k}）`, q.errs.length === 0, q.errs.join('；'));
}

await browser.close();
server.close();
const fail = results.filter((x) => !x).length;
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
