// 好不好用的測試：用真的滑鼠、鍵盤操作，確認一般人會走到的流程都走得通。
// 認得的店、商店自己的彈出視窗、擋住與改回來、換新版本、關掉訊息警告、手機網頁。
// 執行：node test/e2e-ux.mjs [截圖輸出資料夾]
import { createRequire } from 'node:module';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.argv[2] || path.join(ROOT, 'test', 'screenshots');
mkdirSync(SHOTS, { recursive: true });
// 用一份副本測試：最後要模擬「換成新版本的檔案」
const EXT = path.join(mkdtempSync(path.join(tmpdir(), 'oug-ext-')), 'official-url-guard');
for (const f of ['manifest.json', 'icons', 'src']) cpSync(path.join(ROOT, f), path.join(EXT, f), { recursive: true });

const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ' — ' + detail : ''}`); };
const settle = (ms = 1800) => new Promise((r) => setTimeout(r, ms));

const html = (title, body) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>body{font:16px sans-serif;margin:0}main{max-width:480px;margin:24px auto}input{display:block;width:100%;padding:8px;margin:4px 0 12px}button{padding:12px}</style></head><body>${body}</body></html>`;
const PAY = `document.getElementById('f').addEventListener('submit',(e)=>{e.preventDefault();document.title='PAID';});`;
const FORM = '<form id="f"><label for="card">信用卡卡號</label><input id="card" autocomplete="cc-number"><button id="pay" type="submit">確認付款</button></form>';
const PAGES = {
  'handmade-goods.com': html('結帳 - 手作好物', `<header>手作好物</header><main><h1>結帳</h1><p>購物車 訂單 運費</p>${FORM}</main><script>${PAY}
    addEventListener('beforeunload',()=>{window.__left=1;});</script>`),
  // 先給人看普通的結帳頁，再換成要驗證碼的表單
  'switch-shop.com': html('結帳 - 小舖', `<main><h1>結帳</h1><p>購物車 訂單 運費</p>${FORM}<div id="more"></div></main><script>${PAY}
    window.addOtp=()=>{document.title='結帳 - 小舖';document.getElementById('more').innerHTML='<label for="otp">簡訊驗證碼</label><input id="otp"><label for="tw">身分證字號</label><input id="tw">';};</script>`),
  // 滑鼠會穿過去的假圖蓋在提醒按鈕上（圖要很晚才加，才會蓋在上面）
  'cover-shop.com': html('結帳 - 折價小舖', `<main><h1>結帳</h1><p>購物車 訂單 運費</p>${FORM}</main><script>${PAY}
    window.cover=()=>{const d=document.createElement('dialog');d.style.cssText='position:fixed;inset:0;width:100vw;height:100vh;max-width:none;max-height:none;border:0;background:#ffd;pointer-events:none';d.textContent='領折價券';document.body.append(d);d.popover='manual';d.showPopover();};</script>`),
  // 結帳表單放在商店自己的彈出視窗
  'dialog-shop.com': html('結帳 - 彈窗小舖', `<main><p>購物車 訂單 運費</p></main><dialog id="d"><h1>結帳</h1>${FORM}</dialog><script>${PAY}document.getElementById('d').showModal();</script>`),
  'tw-parking-pay.com': html('臺北市停車管理工程處-停車費線上繳納', `<header>臺北市停車管理工程處</header><main><h1>停車費線上補繳</h1><p>您的停車費逾期未繳，請於今日內補繳。</p>${FORM}</main>`),
  'www.surveycake.com': html('活動報名', '<main><h1>活動報名</h1><p>請填寫姓名</p><input id="n"></main>'),
  'messages.google.com': `<!doctype html><html><head><meta charset="utf-8"><title>Google 訊息</title></head><body><mws-conversation-container><mws-message-wrapper class="incoming"><mws-text-message-part id="sms"><div class="text-msg-content"><div class="text-msg">【監理服務網】您有一筆交通違規罰鍰逾期未繳，請於今日內至 <a href="https://mvdis-gov-tw.cc/pay">https://mvdis-gov-tw.cc/pay</a> 繳納，以免加重處罰。</div></div></mws-text-message-part></mws-message-wrapper></mws-conversation-container></body></html>`,
};
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'oug-ux-')), {
  channel: 'chromium', headless: true, locale: 'zh-TW', viewport: { width: 1000, height: 720 },
  args: ['--lang=zh-TW', `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
});
await ctx.route('**/*', (route) => {
  const u = new URL(route.request().url());
  if (!/^https?:$/.test(u.protocol)) return route.continue();
  if (['raw.githubusercontent.com', 'data.moi.gov.tw', 'judylin0324.github.io', 'rdap.org'].includes(u.hostname)) return route.fulfill({ status: 404, body: '' });
  return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: PAGES[u.hostname] || html('模擬頁', '<main>模擬頁</main>') });
});
let sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
const id = new URL(sw.url()).host;
await settle(1500);
for (const p of ctx.pages()) if (p.url().includes('welcome.html')) await p.close();
const page = await ctx.newPage();
const tabIdOf = (p) => sw.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u || t.pendingUrl === u)?.id, p.url());
const verdictOf = async (p) => sw.evaluate(async (t) => (await chrome.storage.session.get('verdict:' + t))['verdict:' + t], await tabIdOf(p));
const waitUrl = async (p, re, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end && !re.test(p.url())) await settle(150); return re.test(p.url()); };

// 畫面放在封閉的 Shadow DOM：用開發者協定讀文字、找位置，再用真的滑鼠去按
const attrOf = (n, k) => { const a = n.attributes || []; for (let i = 0; i < a.length; i += 2) if (a[i] === k) return a[i + 1]; return null; };
const findNode = (node, pred) => { if (pred(node)) return node; for (const c of [...(node.children || []), ...(node.shadowRoots || [])]) { const r = findNode(c, pred); if (r) return r; } return null; };
async function withNode(p, pred, fn) {
  const cdp = await ctx.newCDPSession(p);
  try {
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
    const n = findNode(root, pred);
    return n ? await fn(cdp, n) : null;
  } finally { await cdp.detach(); }
}
const byOug = (v) => (n) => attrOf(n, 'data-oug') === v;
const textOf = (p, pred) => withNode(p, pred, async (cdp, n) => (await cdp.send('DOM.getOuterHTML', { nodeId: n.nodeId })).outerHTML.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));
const uiText = (p, v) => textOf(p, byOug(v));
const toastText = (p) => textOf(p, (n) => attrOf(n, 'class') === 'toast');
const evalOn = (p, pred, fn) => withNode(p, pred, async (cdp, n) => {
  const { object } = await cdp.send('DOM.resolveNode', { nodeId: n.nodeId });
  return (await cdp.send('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: fn, returnByValue: true })).result.value;
});
async function mouse(p, v) {
  const pred = typeof v === 'string' ? byOug(v) : v;
  await evalOn(p, pred, 'function () { this.scrollIntoView({ block: "nearest" }); }');
  const box = await withNode(p, pred, async (cdp, n) => (await cdp.send('DOM.getBoxModel', { nodeId: n.nodeId })).model.border);
  if (!box) return false;
  await p.mouse.click((box[0] + box[4]) / 2, (box[1] + box[5]) / 2);
  return true;
}
const clearSession = () => sw.evaluate(async () => { await chrome.storage.session.remove(['submitOk', 'dismissed', 'dismissedMsgs']); });
async function popupFor(p) { const q = await ctx.newPage(); await q.setViewportSize({ width: 400, height: 700 }); await q.goto(`chrome-extension://${id}/src/pages/popup.html?tabId=${await tabIdOf(p)}`); await settle(700); return q; }

// ───── 認得的店 ─────
await page.goto('https://handmade-goods.com/checkout');
await settle();
check('一般小店：提醒放在最下面，不蓋住店家的選單', await evalOn(page, byOug('bar'), 'function () { return this.getBoundingClientRect().top > innerHeight / 2; }') === true);
check('只是統計離開時間的網頁，不說它「不讓你離開」', !(await verdictOf(page)).reasons.some((r) => /離開/.test(r.text)));
await page.screenshot({ path: path.join(SHOTS, 'ux-plain-shop.png') });
await page.fill('#card', '4111111111111111');
await mouse(page, 'known-shop');
await settle(400);
check('按「我認得這家店」後說明會怎樣、怎麼改回來', /不再提醒/.test(await toastText(page) || '') && /盾牌/.test(await toastText(page) || ''), await toastText(page) || '沒有訊息');
await page.click('#pay');
await settle(500);
check('按完馬上付款，不會再問一次', (await page.title()) === 'PAID' && (await uiText(page, 'submit-guard')) === null);
await clearSession();
await page.goto('https://handmade-goods.com/checkout');
await settle();
check('下次再來也不再提醒', (await uiText(page, 'bar')) === null);
let pop = await popupFor(page);
check('工具列視窗：寫「這是你認得的店」，不說它可疑', /這是你認得的店/.test(await pop.textContent('#current')) && !/可疑的地方，/.test(await pop.textContent('.verdict .title')));
await pop.screenshot({ path: path.join(SHOTS, 'ux-popup-known-shop.png') });
await Promise.all([pop.waitForEvent('close').catch(() => {}), pop.click('text=改回要提醒')]);
await settle();
check('按「改回要提醒」後，提醒真的回來', /我們不認識這家店/.test(await uiText(page, 'bar') || ''));

await page.goto('https://cover-shop.com/checkout');
await settle();
await page.evaluate(() => window.cover());
await settle(600);
await mouse(page, 'known-shop');
await settle(400);
check('網頁用假圖蓋住按鈕騙人按：不會記住這家店', !(await sw.evaluate(async () => (await chrome.storage.local.get('knownShops')).knownShops || [])).includes('cover-shop.com'), await toastText(page) || '');

// ───── 先看起來普通，後來要驗證碼 ─────
await page.goto('https://switch-shop.com/checkout');
await settle();
const before = await uiText(page, 'bar') || '';
await page.fill('#card', '4111111111111111');
await page.click('#pay');
await settle(500);
check('不認識的店，付款前問一次', /確定|確認/.test(await uiText(page, 'submit-guard') || ''));
await mouse(page, 'confirm-submit');
await settle(500);
const paid = await page.title();
await page.evaluate(() => window.addOtp());
await settle(2500);
const after = await uiText(page, 'bar') || await uiText(page, 'page-overlay') || '';
check('後來多了驗證碼、身分證欄位：收回「不代表是詐騙」那句話', /不代表是詐騙/.test(before) && !!after && !/不代表是詐騙/.test(after), after.slice(0, 60));
await page.fill('#otp', '123456').catch(() => {});
await page.click('#pay').catch(() => {});
await settle(600);
check('先前確認過的不算數，送出前會再問', paid === 'PAID' && ((await uiText(page, 'submit-guard')) !== null || (await uiText(page, 'page-overlay')) !== null));

// ───── 商店自己的彈出視窗 ─────
await page.goto('https://dialog-shop.com/checkout');
await settle();
await page.fill('#card', '4111111111111111');
await page.click('#pay');
await settle(500);
const guard = await uiText(page, 'submit-guard');
check('結帳在商店自己的彈出視窗裡：確認畫面照樣蓋在最上面', guard !== null && (await page.title()) !== 'PAID');
await page.screenshot({ path: path.join(SHOTS, 'ux-guard-over-dialog.png') });
await mouse(page, 'cancel-submit');
await settle(400);
check('用滑鼠按得到「先不要送出」', (await uiText(page, 'submit-guard')) === null && (await page.title()) !== 'PAID');

// ───── 鍵盤：Tab 走一圈會回到第一個按鈕 ─────
await clearSession();
await page.goto('https://tw-parking-pay.com/pay');
await settle();
const focused = () => evalOn(page, byOug('page-overlay'), 'function () { const a = this.getRootNode().activeElement; return a ? (a.dataset.oug || a.textContent).slice(0, 30) : null; }');
const first = await focused();
const seen = [];
for (let i = 0; i < 14; i++) { await page.keyboard.press('Tab'); seen.push(await focused()); }
check('全頁警告：按 Tab 一直都在警告裡，而且會繞回第一個按鈕', Boolean(first) && seen.every(Boolean) && seen.includes(first), `${first} → ${seen.join('、')}`);
await page.setViewportSize({ width: 640, height: 360 });
await settle(300);
const leaveBox = await evalOn(page, byOug('leave'), 'function () { const r = this.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: innerHeight }; }');
check('視窗很矮時，「離開」按鈕不用捲動就看得到', Boolean(leaveBox) && leaveBox.top >= 0 && leaveBox.bottom <= leaveBox.h, JSON.stringify(leaveBox));
await page.screenshot({ path: path.join(SHOTS, 'ux-short-window.png') });
await page.setViewportSize({ width: 1000, height: 720 });

// ───── 擋住、改回來、不要檢查 ─────
await page.goto('https://www.surveycake.com/s/abc');
await settle();
pop = await popupFor(page);
await pop.click('details.more > summary').catch(() => {});
check('很多人共用的表單網站：不提供「以後都擋住」', !/以後都擋住/.test(await pop.textContent('#moreBox')));
await pop.close();
const refuse = await (async () => { const q = await ctx.newPage(); await q.goto(`chrome-extension://${id}/src/pages/options.html`); const r = await q.evaluate(() => Promise.all([chrome.runtime.sendMessage({ type: 'blockDomain', domain: 'google.com', url: 'https://docs.google.com/forms/d/e/1FAIpQLSc0000000000000000000000/viewform' }), chrome.runtime.sendMessage({ type: 'blockDomain', domain: 'gov.taipei' })])); await q.close(); return r; })();
check('不能把整個 Google 或政府網站擋住', refuse.every((r) => r && r.ok === false), JSON.stringify(refuse));

await page.goto('https://switch-shop.com/checkout');
await settle();
pop = await popupFor(page);
await pop.click('details.more > summary');
await pop.click('text=以後都擋住這個網站');
await Promise.all([pop.waitForEvent('close').catch(() => {}), pop.click('text=確定，擋住它')]);
await waitUrl(page, /warning\.html/);
await settle(800);
const blocked = await page.textContent('main');
check('自己設定要擋的網站：警告頁不說它是詐騙', /你設定過要擋住這個網站/.test(blocked) && /不代表它是詐騙/.test(blocked) && !/很可能是詐騙/.test(await page.textContent('h1')));
await page.screenshot({ path: path.join(SHOTS, 'ux-user-blocked.png') });
pop = await popupFor(page);
check('工具列視窗也不說它是詐騙', !/很可能是詐騙/.test(await pop.textContent('#current')), (await pop.textContent('#current .title')));
await Promise.all([pop.waitForEvent('close').catch(() => {}), pop.click('text=不要再擋這個網站')]);
check('按「不要再擋」後，網站直接打開', await waitUrl(page, /^https:\/\/switch-shop\.com/), page.url().slice(0, 60));
await page.goto(`chrome-extension://${id}/src/pages/warning.html?url=${encodeURIComponent('https://switch-shop.com/checkout')}`);
await settle(600);
check('回到舊的警告頁：不會還說它很可能是詐騙', !/很可能是詐騙/.test(await page.textContent('h1')), await page.textContent('h1'));

await page.goto('https://switch-shop.com/checkout');
await settle();
pop = await popupFor(page);
await pop.click('details.more > summary');
await pop.click('text=以後不再檢查這個網站');
check('問「確定嗎」時，鍵盤焦點先停在「取消」', await pop.evaluate(() => document.activeElement.textContent) === '取消');
await pop.click('text=確定，不再檢查');
await settle(2200);
check('按了之後，視窗和網頁上的提醒一起更新', /你設定過不要檢查/.test(await pop.textContent('#current')) && (await uiText(page, 'bar')) === null, (await pop.textContent('#current .title')));
await pop.close();

// ───── 設定頁 ─────
const opt = await ctx.newPage();
await opt.goto(`chrome-extension://${id}/src/pages/options.html`);
await settle(500);
await opt.click('#advanced > summary');
await opt.fill('#blocked', 'typing-in-progress.com');
await opt.click('text=改回要檢查');
await settle(600);
check('設定頁：改回來之後有說明，正在打的字不會不見', /以後會檢查 switch-shop\.com/.test(await opt.textContent('#mineMsg')) && (await opt.inputValue('#blocked')) === 'typing-in-progress.com', await opt.textContent('#mineMsg'));
await opt.evaluate(async () => { const { settings = {} } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, blockDanger: false } }); });
await settle(400);
check('設定頁：保護被關掉時，說出是哪一個，並藏起「一般人不用改」', /擋住詐騙網站/.test(await opt.textContent('#offBox')) && await opt.isHidden('#noNeed'));
await opt.screenshot({ path: path.join(SHOTS, 'ux-options-off.png') });
await opt.click('text=重新打開');
await settle(400);
check('設定頁：一按就重新打開', /正在保護你/.test(await opt.textContent('#stateTitle')) && await opt.isChecked('[data-setting="blockDanger"]'));
await opt.close();

// ───── 關掉的訊息警告不再跳出來 ─────
const isMail = (n) => n.nodeName === 'OFFICIAL-URL-GUARD-CHAT';
await page.goto('https://messages.google.com/web/conversations/1');
await settle(3000);
const chat = await textOf(page, isMail);
await page.screenshot({ path: path.join(SHOTS, 'ux-chat-warning.png') });
await mouse(page, (n) => attrOf(n, 'class') === 'x' && n.nodeName === 'BUTTON');
await settle(300);
const gone = await textOf(page, isMail);
await page.reload();
await settle(3000);
check('聊天訊息的警告：關掉以後，重新整理也不再跳出來', chat !== null && gone === null && (await textOf(page, isMail)) === null);

// ───── 換成新版本 ─────
const dev = await ctx.newPage();
await dev.goto('chrome://extensions/');
await dev.evaluate(() => new Promise((r) => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }, r)));
await dev.close();
pop = await popupFor(page);
check('沒有新版本時，不顯示更新', await pop.isHidden('#update'));
await pop.close();
await sw.evaluate(() => chrome.storage.local.set({ latestVersion: { version: '99.0.0', at: Date.now() }, userTrusted: ['keep.example'] }));
pop = await popupFor(page);
check('有新版本、檔案還沒換：只有「看怎麼更新」一個按鈕', await pop.locator('#update button').count() === 1 && /看怎麼更新/.test(await pop.textContent('#update')));
await pop.close();
const m = JSON.parse(readFileSync(path.join(EXT, 'manifest.json'), 'utf8'));
writeFileSync(path.join(EXT, 'manifest.json'), JSON.stringify({ ...m, version: '99.0.0' }));
pop = await popupFor(page);
await pop.screenshot({ path: path.join(SHOTS, 'ux-popup-update.png') });
check('檔案換好了：按鈕變成「完成更新」', /完成更新/.test(await pop.textContent('#update')) && !/看怎麼更新/.test(await pop.textContent('#update')));
await pop.click('#finishUpdate').catch(() => {});
let done = null;
for (let i = 0; i < 40 && !done; i++) { await settle(200); done = ctx.pages().find((p) => p.url().includes('welcome.html?updated')); }
await settle(600);
const title = done ? await done.textContent('#title').catch(() => '') : '';
check('更新完成後，跳出一頁說「更新好了」和版本', /更新好了，現在是 99\.0\.0 版/.test(title), title || ctx.pages().map((p) => p.url()).join(' '));
if (done) check('更新後，自己的設定都還在', (await done.evaluate(async () => (await chrome.storage.local.get('userTrusted')).userTrusted))?.includes('keep.example'));
await ctx.close();

const fail = results.filter((x) => !x).length;
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
