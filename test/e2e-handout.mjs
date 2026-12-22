// 端對端測試（政府發錢）：假登記頁、發放現況、右鍵檢查訊息。和 e2e.mjs 互不相干，可以同時跑。
// 執行：node test/e2e-handout.mjs [截圖輸出資料夾]
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const EXT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.argv[2] || path.join(EXT, 'test', 'screenshots');
mkdirSync(SHOTS, { recursive: true });
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ' — ' + detail : ''}`); };

const style = `<style>body{font-family:"Noto Sans TC",sans-serif;margin:0;background:#f4f6f9}header{background:#0b5394;color:#fff;padding:14px 24px;font-size:20px}
main{max-width:520px;margin:24px auto;background:#fff;padding:24px;border-radius:8px;box-shadow:0 2px 8px #0002}label{display:block;margin:12px 0 4px}
input{width:100%;padding:8px;font-size:16px;box-sizing:border-box}button{margin-top:16px;width:100%;padding:12px;background:#0b5394;color:#fff;border:0;font-size:16px}</style>`;
const PAGES = {};
// 第九版：政府發錢的假登記頁
PAGES['hl-cash-form.net'] = `<!doctype html><html><head><meta charset="utf-8"><title>花蓮縣政府 縣民2萬元登記</title>${style}</head><body><header>花蓮縣政府</header>
  <main><h1>縣民2萬元線上登記</h1></main><iframe src="https://embed-form-host.net/f" style="width:900px;height:480px;border:0"></iframe></body></html>`;
PAGES['embed-form-host.net'] = `<!doctype html><html><head><meta charset="utf-8"><title>form</title>${style}</head><body><main>
  <table><tr><td>身分證統一編號</td><td><input></td></tr><tr><td>健保卡卡號</td><td><input></td></tr>
  <tr><td>金融機構代碼</td><td><select><option>004 臺灣銀行</option><option>700 中華郵政</option><option>808 玉山銀行</option></select></td></tr>
  <tr><td>入帳帳號</td><td><input></td></tr></table></main></body></html>`;
PAGES['srcdoc-form.net'] = `<!doctype html><html><head><meta charset="utf-8"><title>普發現金登記</title>${style}</head><body><header>普發現金登記</header>
  <iframe sandbox="allow-scripts allow-forms" style="width:900px;height:480px" srcdoc="<meta charset=utf-8><label>身分證字號 <input></label><br><label>入帳帳號 <input></label>"></iframe></body></html>`;
// 網頁把擴充功能的警告刪掉
PAGES['remove-warning.net'] = `<!doctype html><html><head><meta charset="utf-8"><title>普發現金登記</title>${style}</head><body><header>普發現金登記</header>
  <main><label>身分證字號 <input id="a"></label><label>入帳帳號 <input></label><button>立即登記</button></main>
  <script>setInterval(()=>{document.querySelectorAll('html > *').forEach((e)=>{if(!/^(HEAD|BODY)$/.test(e.tagName))e.remove();});document.querySelectorAll('body > official-url-guard').forEach((e)=>e.remove());},100);</script></body></html>`;
// 一開始只有「載入中」，4 秒後才出現轉帳帳號
PAGES['late-transfer.net'] = `<!doctype html><html><head><meta charset="utf-8"><title>交通罰鍰</title>${style}</head><body><header>交通違規罰鍰</header><main id="m">載入中…</main>
  <script>setTimeout(()=>{document.getElementById('m').innerHTML='<p>您有一筆交通違規罰鍰尚未繳納，請於今日以 ATM 轉帳至：銀行代碼 (822) 帳號 1234-5678-9012-34</p>';},4000);</script></body></html>`;
// 看不出自稱是誰，但要身分證和銀行帳號
PAGES['member-data-update.net'] = `<!doctype html><html><head><meta charset="utf-8"><title>資料更新</title>${style}</head><body><header>資料更新</header>
  <main><label for="i">身分證字號</label><input id="i"><label for="b">銀行帳號</label><input id="b"><div id="go" style="cursor:pointer;padding:12px;background:#0b5394;color:#fff">確認登錄</div><p id="done"></p></main>
  <script>document.getElementById('go').onclick=()=>{document.getElementById('done').textContent='已送出';};</script></body></html>`;
PAGES['second-data-update.net'] = PAGES['member-data-update.net'];

// 所有網址都用模擬頁回應，不連到任何真實網站
const context = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'oug-e2e-handout-')), {
  channel: 'chromium', headless: true, viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2, locale: 'zh-TW',
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
await context.route('**/*', (route) => {
  const u = new URL(route.request().url());
  if (!/^https?:$/.test(u.protocol)) return route.continue();
  if (!PAGES[u.hostname]) return route.fulfill({ status: 404, contentType: 'text/plain', body: 'not found' });
  return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: PAGES[u.hostname] });
});
let [sw] = context.serviceWorkers();
if (!sw) sw = await context.waitForEvent('serviceworker');
const extId = new URL(sw.url()).host;
const settle = (ms = 1800) => new Promise((r) => setTimeout(r, ms));
await settle(1500);
for (const p of context.pages()) if (p.url().includes('welcome.html')) await p.close();
const page = await context.newPage();
const tabIdOf = async (p) => sw.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u || t.pendingUrl === u)?.id, p.url());
const verdictOf = async (p) => sw.evaluate(async (id) => (await chrome.storage.session.get('verdict:' + id))['verdict:' + id], await tabIdOf(p));
const overlayVisible = (p) => p.evaluate(() => !!document.querySelector('official-url-guard'));
const waitUrl = async (p, re, ms = 8000) => {
  const end = Date.now() + ms;
  while (Date.now() < end && !re.test(p.url())) await settle(200);
};

// 警告畫面放在封閉的 Shadow DOM 裡（網頁程式碰不到），測試透過 Chrome 開發者協定讀取與點擊
const attrOf = (n, k) => { const a = n.attributes || []; for (let i = 0; i < a.length; i += 2) if (a[i] === k) return a[i + 1]; return null; };
function findNode(node, pred) {
  if (pred(node)) return node;
  for (const c of [...(node.children || []), ...(node.shadowRoots || [])]) { const r = findNode(c, pred); if (r) return r; }
  return null;
}
async function uiFind(p, value) {
  const cdp = await context.newCDPSession(p);
  const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
  const n = findNode(root, (x) => attrOf(x, 'data-oug') === value);
  if (!n) { await cdp.detach(); return null; }
  return { cdp, n };
}
async function uiText(p, value) {
  const r = await uiFind(p, value);
  if (!r) return null;
  const { outerHTML } = await r.cdp.send('DOM.getOuterHTML', { nodeId: r.n.nodeId });
  await r.cdp.detach();
  return outerHTML.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
}
async function uiClick(p, value) {
  const r = await uiFind(p, value);
  if (!r) return false;
  const { object } = await r.cdp.send('DOM.resolveNode', { nodeId: r.n.nodeId });
  await r.cdp.send('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: 'function () { this.click(); }' });
  await r.cdp.detach();
  return true;
}

// 1. 政府發錢的假登記頁：表單藏在別的網站的框架裡、網頁刪掉警告、內容晚出現、送出身分證前先問
const goto = async (u, ms = 3500) => { await page.goto(u).catch(() => {}); await settle(ms); return verdictOf(page); };
const hv1 = await goto('https://hl-cash-form.net/');
check('內嵌框架：花蓮縣政府名義、表單放在別的網站的 iframe → 危險並蓋住畫面', hv1?.level === 'danger' && await overlayVisible(page), (hv1?.reasons || []).slice(0, 2).map((r) => r.text).join('｜'));
await page.screenshot({ path: path.join(SHOTS, '17-handout-frame.png') });
const hv2 = await goto('https://srcdoc-form.net/');
check('內嵌框架：直接寫在網頁裡的沙盒框架（srcdoc）也看得到欄位', hv2?.level === 'danger', (hv2?.reasons || [])[0]?.text);
await page.goto('https://remove-warning.net/').catch(() => {});
await waitUrl(page, /warning\.html/, 12000);
check('網頁刪掉全頁警告時，整個分頁換成擴充功能自己的警告頁', /warning\.html/.test(page.url()), page.url().slice(0, 120));
await settle(800);
const wText = await page.textContent('body').catch(() => '');
check('警告頁用網頁內容的判斷說明原因（不是只看網址）', /普發現金/.test(wText), wText.replace(/\s+/g, ' ').slice(0, 160));
const hv3a = await goto('https://late-transfer.net/', 2500);
await settle(6000);
const hv3 = await verdictOf(page);
check('晚出現的內容：4 秒後才放上的轉帳帳號也會重新檢查', hv3a?.level !== 'danger' && hv3?.level === 'danger', `${hv3a?.level} → ${hv3?.level}`);
await goto('https://member-data-update.net/', 2500);
await page.type('#i', 'A123456789');
await page.type('#b', '012345678901');
await settle(800);
await page.click('#go');
await settle(500);
const idGuardText = await uiText(page, 'submit-guard');
check('送出身分證字號和銀行帳號前先確認（按鈕是 div 也一樣）', /身分證字號、銀行帳號/.test(idGuardText || '') && (await page.textContent('#done')) === '', (idGuardText || '沒有出現').slice(0, 120));
await uiClick(page, 'confirm-submit');
await settle(400);
check('確認後照常送出', (await page.textContent('#done')) === '已送出');
await goto('https://second-data-update.net/', 2500);
await page.evaluate(() => { // 瀏覽器自動填入：同一瞬間改好每一欄，接著馬上按送出
  for (const [id, v] of [['i', 'A123456789'], ['b', '012345678901']]) { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true, composed: true })); }
});
await page.click('#go');
await settle(400);
const autoText = await uiText(page, 'submit-guard');
check('自動填入後馬上送出，兩個欄位都認得', /身分證字號、銀行帳號/.test(autoText || '') && (await page.textContent('#done')) === '', (autoText || '沒有出現').slice(0, 80));

// 2. 發放現況與右鍵檢查訊息
const pay = await context.newPage();
await pay.setViewportSize({ width: 380, height: 760 });
await pay.goto(`chrome-extension://${extId}/src/pages/popup.html`);
await settle(600);
await pay.click('#payouts > summary');
await settle(400);
const payAll = await pay.locator('#payoutList details').count();
await pay.fill('#payoutQuery', '海端');
await settle(400);
const payOne = await pay.textContent('#payoutList');
await pay.screenshot({ path: path.join(SHOTS, '18-payouts.png'), fullPage: true });
await pay.fill('#payoutQuery', '高雄');
await settle(400);
check('工具列視窗：查發放現況，查不到的地方明說查不到', payAll >= 8 && /臺東縣海端鄉/.test(payOne) && !/花蓮縣/.test(payOne) && /查不到/.test(await pay.textContent('#payoutList')), payOne.slice(0, 80));
await sw.evaluate((t) => chrome.storage.session.set({ checkText: t }), '【財政部】普發現金1萬元請登記 說明 https://www.mof.gov.tw/ 登記請點 https://cash-apply-now.net/a');
await pay.goto(`chrome-extension://${extId}/src/pages/check.html?selection=1`);
await settle(800);
const chkText = await pay.textContent('main');
check('右鍵檢查選取的訊息：整段一起判斷，不會因為第一個是官方網址就說沒事', /cash-apply-now\.net/.test(chkText) && /很可能是詐騙/.test(chkText) && !/開啟 www\.mof/.test(chkText), chkText.replace(/\s+/g, ' ').slice(0, 140));
await pay.close();

// 3. IP 封鎖
const dnr = await sw.evaluate(async () => {
  const { userBlocked = [] } = await chrome.storage.local.get('userBlocked');
  await chrome.storage.local.set({ userBlocked: [...userBlocked, '203.0.113.9'] });
  await new Promise((r) => setTimeout(r, 300));
  await globalThis.__oug.syncBlockRules();
  const rules = await chrome.declarativeNetRequest.getDynamicRules();
  return rules.some((r) => (r.condition.requestDomains || []).includes('203.0.113.9'));
});
check('封鎖清單裡的 IP 位址也會在連線前擋下', dnr);

await context.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} 通過`);
process.exit(failed ? 1 : 0);
