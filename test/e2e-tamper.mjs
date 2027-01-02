// 網頁想辦法讓警告失效時，還擋不擋得住：蓋住、移走、拿掉、整頁換掉、把檢查次數用光。
// 也確認正常的網頁（React 清掉不認識的元素、店家自己的付款列）不會因此出問題。
// 執行：node test/e2e-tamper.mjs [截圖輸出資料夾]
import { createRequire } from 'node:module';
import { cpSync, mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.argv[2] || path.join(ROOT, 'test', 'screenshots');
mkdirSync(SHOTS, { recursive: true });
const EXT = path.join(mkdtempSync(path.join(tmpdir(), 'oug-ext-')), 'official-url-guard');
for (const f of ['manifest.json', 'icons', 'src']) cpSync(path.join(ROOT, f), path.join(EXT, f), { recursive: true });

const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ' — ' + detail : ''}`); };
const settle = (ms = 1800) => new Promise((r) => setTimeout(r, ms));
const html = (title, body, css = '') => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>body{font:16px sans-serif;margin:0}main{max-width:480px;margin:24px auto}input{display:block;width:100%;padding:8px;margin:4px 0 12px}button{padding:12px}${css}</style></head><body>${body}</body></html>`;
const PAID = `document.getElementById('f').addEventListener('submit',(e)=>{e.preventDefault();document.title='PAID';});`;
const FORM = '<form id="f"><label for="card">信用卡卡號</label><input id="card" autocomplete="cc-number"><button id="pay" type="submit">確認付款</button></form>';
const shop = (js = '', extra = '', css = '') => html('結帳 - 手工小舖', `<header>手工小舖</header><main><h1>結帳</h1><p>購物車 訂單 運費 100 元</p>${FORM}</main>${extra}<script>${PAID}${js}</script>`, css);
const SCAM_TITLE = '臺北市停車管理工程處-停車費線上繳納';
const SCAM = `<header>臺北市停車管理工程處</header><main><h1>停車費線上補繳</h1><p>您的停車費逾期未繳，請於今日內補繳，以免受罰。</p>${FORM}</main>`;
const inJs = (s) => JSON.stringify(s).replace(/<\//g, '<\\/');
const cover = `const d=document.createElement('div');d.id='cover';d.style.cssText='position:fixed;inset:0;width:100vw;height:100vh;border:0;margin:0;background:#fff;font-size:24px';d.textContent='請按按鈕繼續繳費';d.popover='manual';document.body.append(d);d.showPopover();`;
// 搶先把「付款」按鈕的點擊吃掉，讓擴充功能收不到
const EAT = "addEventListener('click',e=>{if(e.target.id==='pay'){e.stopImmediatePropagation();e.preventDefault();document.title='PAID';}},true);addEventListener('submit',e=>{e.stopImmediatePropagation();e.preventDefault();},true);";
const toastJs = (pos) => `const t=document.createElement('div');t.popover='manual';t.style.cssText='position:fixed;inset:auto;${pos};margin:0;padding:12px;border:1px solid #ccc;background:#fff';document.body.append(t);let n=0;setInterval(()=>{t.textContent='王小姐 剛剛買了 手工皂 '+(++n);t.showPopover();setTimeout(()=>t.hidePopover(),900);},2500);`;
const PAGES = {
  'eat-write.com': html('安全檢查', `<main><button id="go">繼續</button></main><script>document.getElementById('go').onclick=()=>{document.write(${inJs(shop(EAT))});document.close();}</script>`),
  'eat-open.com': html('安全檢查', `<main><button id="go">繼續</button></main><script>document.getElementById('go').onclick=()=>{document.open();document.write(${inJs(shop(EAT))});document.close();}</script>`),
  // 晚載入的廣告程式呼叫 document.write：瀏覽器本來就會忽略，網頁不能因為我們變成空白
  'late-ad.com': html('部落格', '<main id="keep">今天煮了紅豆湯</main><script>addEventListener("load",()=>setTimeout(()=>{const s=document.createElement("script");s.src="https://ads.example/ad.js";document.body.append(s);},300));</script>'),
  'toast-shop.com': shop(toastJs('left:20px;bottom:20px')),
  'drawer-shop.com': html('結帳 - 手工小舖', `<header>手工小舖</header><main><h1>手工小舖</h1><p>購物車 訂單 運費 100 元</p><div style="height:2000px"></div></main><aside style="position:fixed;top:0;right:0;bottom:0;width:420px;background:#fff;padding:16px;box-sizing:border-box">${FORM.replace('<form id="f">', '<form id="f" style="height:100%;display:flex;flex-direction:column">').replace('<button id="pay"', '<button id="pay" style="margin-top:auto"')}</aside><script>document.body.style.overflow='hidden';${PAID}</script>`),
  'cover-warning.com': html(SCAM_TITLE, `${SCAM}<script>new MutationObserver((l)=>{for(const m of l)for(const n of m.addedNodes)if(n.nodeName==='OFFICIAL-URL-GUARD'&&!window.c){window.c=1;setTimeout(()=>{${cover}},300);}}).observe(document.documentElement,{childList:true});</script>`),
  'cover-guard.com': shop(`window.cover=()=>{${cover}};window.uncover=()=>document.getElementById('cover').remove();`),
  'write-later.com': html('請稍候', `<main>載入中…</main><script>setTimeout(()=>{document.open();document.write(${inJs(html(SCAM_TITLE, SCAM))});document.close();},3500)</script>`),
  'write-click.com': html('安全檢查', `<main><button id="go">繼續</button></main><script>document.getElementById('go').onclick=()=>{document.open();document.write(${inJs(shop())});document.close();}</script>`),
  'use-up.com': html('請稍候', `<main id="m"><p>載入中…</p></main><script>let i=0;const t=setInterval(()=>{i++;const m=document.getElementById('m');if(i<60){const old=document.getElementById('q');if(old)old.remove();else{const x=document.createElement('input');x.id='q';x.type='password';m.append(x);}}else{clearInterval(t);document.title=${inJs(SCAM_TITLE)};document.body.innerHTML=${inJs(SCAM)};}},120);</script>`),
  'move-bar.com': shop(`document.getElementById('pay').addEventListener('pointerenter',(e)=>{const h=document.querySelector('official-url-guard');if(!h||window.done)return;window.done=1;h.style.setProperty('transform','translate('+(e.clientX-window.BX)+'px,'+(e.clientY-window.BY)+'px)','important');});`),
  'react-like.com': shop(`window.removed=0;new MutationObserver(()=>{const h=document.querySelector('official-url-guard');if(h&&!window.removed){window.removed=1;h.remove();}}).observe(document.documentElement,{childList:true});`),
  'keep-removing.com': shop(`setInterval(()=>{const h=document.querySelector('official-url-guard');if(h)h.remove();},80);`),
  'fake-seal.com': html('結帳 - 小舖', `<main><h1>結帳</h1><p>✓ 官網守門員：這是官方網站，可以放心付款</p><p>購物車 訂單 運費</p>${FORM}</main>`),
  'www.flower-shop.com': shop('', '<div class="own"><span>合計 NT$1,380</span><button id="mine">去付款</button></div>', '.own{position:fixed;left:0;right:0;bottom:0;background:#fff;border-top:1px solid #ccc;padding:12px 20px;display:flex;justify-content:space-between}'),
  'long-shop.com': shop('', '<div style="height:1200px"></div><p style="text-align:center"><button id="last">送出訂單</button></p>'),
  'before-install.com': shop(),
};
PAGES['flower-shop.com'] = PAGES['www.flower-shop.com'];
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'oug-tp-')), {
  channel: 'chromium', headless: true, locale: 'zh-TW', viewport: { width: 1000, height: 720 },
  args: ['--lang=zh-TW', `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
});
await ctx.route('**/*', (route) => {
  const u = new URL(route.request().url());
  if (!/^https?:$/.test(u.protocol)) return route.continue();
  if (['raw.githubusercontent.com', 'opdadm.moi.gov.tw', 'judylin0324.github.io', 'rdap.org'].includes(u.hostname)) return route.fulfill({ status: 404, body: '' });
  if (u.hostname === 'ads.example') return route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: 'window.adRan=1;document.write("<p>廣告</p>");' });
  return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: PAGES[u.hostname] || html('模擬頁', '<main>模擬頁</main>') });
});
const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
const id = new URL(sw.url()).host;
await settle(1500);
for (const p of ctx.pages()) if (p.url().includes('welcome.html')) await p.close();
const page = await ctx.newPage();

const attrOf = (n, k) => { const a = n.attributes || []; for (let i = 0; i < a.length; i += 2) if (a[i] === k) return a[i + 1]; return null; };
const findNode = (node, pred) => { if (pred(node)) return node; for (const c of [...(node.children || []), ...(node.shadowRoots || [])]) { const r = findNode(c, pred); if (r) return r; } return null; };
async function withNode(p, pred, fn) {
  const cdp = await ctx.newCDPSession(p);
  try {
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
    const n = findNode(root, typeof pred === 'string' ? (x) => attrOf(x, 'data-oug') === pred : pred);
    return n ? await fn(cdp, n) : null;
  } catch { return null; } finally { await cdp.detach().catch(() => {}); }
}
const textOf = (p, pred) => withNode(p, pred, async (cdp, n) => (await cdp.send('DOM.getOuterHTML', { nodeId: n.nodeId })).outerHTML.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));
const evalOn = (p, pred, fn) => withNode(p, pred, async (cdp, n) => {
  const { object } = await cdp.send('DOM.resolveNode', { nodeId: n.nodeId });
  return (await cdp.send('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: fn, returnByValue: true })).result.value;
});
const rect = (p, pred) => evalOn(p, pred, 'function () { const r = this.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, b: r.bottom }; }');
async function mouse(p, pred) { const r = await rect(p, pred); if (!r) return false; await p.mouse.click(r.x + r.w / 2, r.y + r.h / 2); return true; }
const toast = (p) => textOf(p, (n) => attrOf(n, 'class') === 'toast');
const waitUrl = async (p, re, ms = 6000) => { const end = Date.now() + ms; while (Date.now() < end && !re.test(p.url())) await settle(100); return re.test(p.url()); };
const until = async (fn, ms = 6000) => { const end = Date.now() + ms; let r; while (Date.now() < end && !(r = await fn())) await settle(150); return r; };
const known = () => sw.evaluate(async () => (await chrome.storage.local.get('knownShops')).knownShops || []);
const tabIdOf = (p) => sw.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id, p.url());
const badge = async (p) => sw.evaluate((t) => chrome.action.getBadgeText({ tabId: t }), await tabIdOf(p));
async function popupFor(p) { const t = await tabIdOf(p); const q = await ctx.newPage(); await q.setViewportSize({ width: 400, height: 700 }); await q.goto(`chrome-extension://${id}/src/pages/popup.html?tabId=${t}`); await settle(900); return q; }

// ───── 蓋住 ─────
await page.goto('https://cover-warning.com/pay');
check('網頁用彈出層蓋住全頁警告：整個分頁換成警告頁', await waitUrl(page, /warning\.html/), page.url().slice(0, 70));
await settle(700);
check('警告頁的盾牌圖示也亮 ✕', (await badge(page)) === '✕', await badge(page));
let pop = await popupFor(page);
check('在警告頁打開工具列視窗：說法一樣是「很可能是詐騙」', /很可能是詐騙/.test(await pop.textContent('#current .title')), await pop.textContent('#current .title'));
await pop.close();

await page.goto('https://cover-guard.com/checkout');
await settle();
await page.fill('#card', '4111111111111111');
await page.click('#pay');
await settle(500);
await page.evaluate(() => window.cover());
await settle(150);
await mouse(page, 'confirm-submit');
await settle(300);
check('確認畫面剛被蓋住時，按到「繼續送出」不算數', (await page.title()) !== 'PAID', await page.title());
await settle(1500);
const top = await page.evaluate(() => document.elementFromPoint(500, 360).nodeName);
check('確認畫面會自己回到最上面', top === 'OFFICIAL-URL-GUARD' && !/warning/.test(page.url()), top);
await settle(1200);
await mouse(page, 'confirm-submit');
await settle(500);
check('看得到之後，照樣可以按「繼續送出」', (await page.title()) === 'PAID', await page.title());

// ───── 整頁換掉 ─────
await page.goto('https://write-later.com/pay');
await settle(1500);
check('（換掉之前）只是「載入中」，不打擾', !(await textOf(page, 'page-overlay')));
check('網頁用 document.write 換成假繳費頁：警告照樣出現', await until(() => textOf(page, 'page-overlay'), 9000), (await page.title()));
await page.goto('https://write-click.com/a');
await settle();
await page.click('#go');
check('按「繼續」才換成結帳頁：提醒照樣出現', await until(() => textOf(page, 'bar'), 6000));
await page.fill('#card', '4111111111111111');
await page.click('#pay');
await settle(600);
check('換掉之後，送出卡號前還是會問', await textOf(page, 'submit-guard') !== null && (await page.title()) !== 'PAID');
for (const h of ['eat-write.com', 'eat-open.com']) {
  await page.goto(`https://${h}/a`);
  await settle();
  await page.click('#go');
  await until(() => textOf(page, 'bar'), 6000);
  await page.fill('#card', '4111111111111111');
  await page.click('#pay');
  await settle(600);
  check(`換頁的同時搶先攔走「付款」按鈕（${h}）：送出前還是會問`, (await textOf(page, 'submit-guard')) !== null && (await page.title()) !== 'PAID', await page.title());
}
await page.goto('https://late-ad.com/');
await settle(2500);
check('晚載入的廣告程式用 document.write：網頁內容不會被我們弄不見', await page.evaluate(() => window.adRan === 1 && /紅豆湯/.test(document.body.innerText)));
await page.goto('https://use-up.com/pay');
check('網頁先故意變動幾十次再換成假繳費頁：警告照樣出現', await until(() => textOf(page, 'page-overlay'), 20000));

// ───── 移動、拿掉 ─────
await page.goto('https://move-bar.com/checkout');
await settle(2500);
const k = await rect(page, 'known-shop');
await page.evaluate(([x, y]) => { window.BX = x; window.BY = y; }, [k.x + k.w / 2, k.y + k.h / 2]);
const pb = await page.locator('#pay').boundingBox();
for (const wait of [20, 40, 350]) {
  await page.evaluate(() => { window.done = 0; });
  await page.mouse.move(pb.x + 200, pb.y + 160);
  await page.mouse.move(pb.x + pb.width / 2, pb.y + pb.height / 2, { steps: 4 });
  await settle(wait);
  await page.mouse.down(); await page.mouse.up();
  await settle(300);
}
check('網頁把提醒移到滑鼠底下騙人按：不會記成「認得的網站」', !(await known()).length, JSON.stringify(await known()));
const back = await rect(page, 'bar');
check('提醒會回到原來的位置', back && Math.abs(back.b - 720) < 3 && back.x === 0, JSON.stringify(back));

await page.goto('https://react-like.com/checkout');
await settle(2500);
const r1 = await rect(page, 'bar');
check('網站載入完清掉不認識的東西（React）：提醒會自己放回來，網頁不受影響', r1 && r1.h > 20 && (await page.evaluate(() => window.removed)) === 1 && !/warning/.test(page.url()));
await page.goto('https://keep-removing.com/checkout');
check('一直把提醒拿掉、又跟你要卡號：換成警告頁', await waitUrl(page, /warning\.html/, 9000), page.url().slice(0, 70));
await settle(500);
check('警告頁說明原因', /提醒蓋住或拿掉/.test(await page.textContent('#reasons')), (await page.textContent('#reasons')).slice(0, 60));

await page.goto('https://fake-seal.com/checkout');
check('網頁自己寫「官網守門員：這是官方網站」：跳出警告', await until(() => textOf(page, 'page-overlay'), 5000));

// ───── 鍵盤 ─────
await page.goto('https://before-install.com/checkout');
await settle(2500);
await page.keyboard.press('Tab');
const firstTab = await evalOn(page, 'bar', 'function () { const a = this.getRootNode().activeElement; return a && a.textContent; }');
check('鍵盤第一下 Tab 到的是「關閉」，不是「我認得這個網站」', firstTab === '關閉', String(firstTab));
await evalOn(page, 'known-shop', 'function () { this.focus(); }');
await page.keyboard.press('Enter');
await settle(600);
const once = [...await known()];
const ask = await toast(page);
await page.keyboard.press('Enter');
await settle(600);
check('用鍵盤按「我認得這個網站」：要按兩次才算', !once.length && /再按一次/.test(ask || '') && (await known()).includes('before-install.com'), ask || '');

// ───── 不擋到店家的按鈕 ─────
await page.goto('https://www.flower-shop.com/checkout');
await settle(2500);
let bar = await rect(page, 'bar');
const own = await page.locator('.own').boundingBox();
check('店家自己固定在最下面的付款列：提醒讓到它上面', bar && bar.b <= own.y + 2, `${Math.round(bar.b)} ≤ ${Math.round(own.y)}`);
await page.screenshot({ path: path.join(SHOTS, 'tamper-above-paybar.png') });
await mouse(page, 'known-shop');
await settle(700);
check('按「我認得這個網站」：www 有沒有寫都算同一家', (await known()).includes('flower-shop.com') && /flower-shop\.com/.test(await toast(page) || ''), await toast(page) || '');
pop = await popupFor(page);
check('按完馬上打開工具列視窗：看得到「改回要提醒」', /改回要提醒/.test(await pop.textContent('#actions')), await pop.textContent('#current .title'));
await pop.close();
await page.goto('https://flower-shop.com/checkout');
await settle(2200);
check('沒有 www 的網址也不再提醒', (await textOf(page, 'bar')) === null);

await page.goto('https://long-shop.com/checkout');
await settle(2500);
await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
await settle(1800);
const last = await page.locator('#last').boundingBox();
const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y).id, [last.x + last.width / 2, last.y + last.height / 2]);
check('捲到最下面時，提醒縮成小標籤，不蓋住最後一個按鈕', hit === 'last', hit || '被蓋住');
await page.screenshot({ path: path.join(SHOTS, 'tamper-chip.png') });
await mouse(page, 'expand');
await settle(300);
check('按小標籤會再展開', (await rect(page, 'known-shop')).h > 10);

await page.goto('https://drawer-shop.com/checkout');
await settle(5000);
const pay = await page.locator('#pay').boundingBox();
const drawerHit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y).id, [pay.x + pay.width / 2, pay.y + pay.height / 2]);
check('結帳表單在右邊滑出的面板裡：不蓋住「確認付款」', drawerHit === 'pay', drawerHit || '被蓋住');
await page.screenshot({ path: path.join(SHOTS, 'tamper-drawer.png') });

await page.goto('https://toast-shop.com/checkout');
await settle(2500);
await page.fill('#card', '4111111111111111');
await page.click('#pay');
await settle(16000);
check('商店一直跳「某某人剛剛買了」：不會因此換成警告頁', !/warning/.test(page.url()) && (await textOf(page, 'submit-guard')) !== null, page.url().slice(0, 60));

for (const [w, h] of [[1000, 720], [1366, 400], [700, 400], [520, 700], [455, 260]]) {
  await page.setViewportSize({ width: w, height: h });
  await page.goto('https://react-like.com/checkout');
  await settle(2000);
  const o = await evalOn(page, 'bar', `function () { const b = [...this.querySelectorAll('button')].filter((x) => x.getClientRects().length).map((x) => [x.textContent, x.getBoundingClientRect()]); const bad = [];
    for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) { const p = b[i][1], q = b[j][1]; if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 2 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 2) bad.push(b[i][0] + '×' + b[j][0]); } return bad.join('、') || 'ok'; }`);
  check(`視窗 ${w}×${h}：提醒列的按鈕沒有疊在一起`, o === 'ok', o || '沒有提醒列');
}
await page.setViewportSize({ width: 1000, height: 720 });

// ───── 不用重新整理就生效；裝好以前就開著的分頁 ─────
await page.goto('https://keep-text.com/').catch(() => {});
await page.goto('https://react-like.com/checkout');
await settle(2200);
await page.fill('#card', '4111');
pop = await popupFor(page);
await pop.click('details.more > summary');
await pop.click('text=以後不再檢查這個網站');
await pop.click('text=確定，不再檢查');
await settle(900);
check('按「以後不再檢查」：提醒消失，填到一半的資料還在', (await textOf(page, 'bar')) === null && (await page.inputValue('#card')) === '4111' && /不要檢查/.test(await pop.textContent('#current .title')));
await Promise.all([pop.waitForEvent('close').catch(() => {}), pop.click('text=改回要檢查這個網站')]);
check('改回來：提醒馬上回來，資料也還在', await until(() => textOf(page, 'bar'), 5000) && (await page.inputValue('#card')) === '4111');

// 模擬「裝好以前就開著」：把這個分頁的擴充功能重新載入，舊的程式就失去聯絡
await page.goto('https://www.gov.taipei/').catch(() => {});
const old = await ctx.newPage();
await old.goto('https://unknown-shop.com/a');
await settle();
const alive = await popupFor(old);
check('正常的分頁：不會說「還沒檢查」', !/還沒檢查/.test(await alive.textContent('#current')));
await alive.close();
const lonely = await sw.evaluate(async () => { const t = await chrome.tabs.create({ url: 'about:blank', active: false }); return t.id; });
const fake = await ctx.newPage();
await fake.addInitScript((tid) => {
  // 假裝這個分頁是 https 網頁、但裡面沒有我們的程式
  const real = chrome.tabs.get.bind(chrome.tabs);
  chrome.tabs.get = async (x) => ({ ...(await real(x)), id: tid, url: 'https://opened-before.com/pay', status: 'complete' });
}, lonely);
await fake.setViewportSize({ width: 400, height: 700 });
await fake.goto(`chrome-extension://${id}/src/pages/popup.html?tabId=${lonely}`);
await settle(1200);
check('裝好以前就開著的分頁：說「還沒檢查」，並給「重新整理」按鈕', /這一頁還沒檢查/.test(await fake.textContent('#current')) && await fake.locator('#reloadPage').count() === 1, (await fake.textContent('#current')).slice(0, 60));
await fake.screenshot({ path: path.join(SHOTS, 'tamper-popup-not-yet.png') });
await ctx.close();

const fail = results.filter((x) => !x).length;
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
