// 更深層的判斷：不看網址列，看網頁的行為、畫面、資料流向與來源鏈
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildContext, assessUrl, assessPage } from '../src/lib/checker.js';

const ctx = buildContext({ blocklist: ['scam-hop.com'] });
const page = (url, s) => assessPage({ title: '', bodyText: '', fields: {}, ...s }, ctx, assessUrl(url, ctx));
const shop = 'https://my-handmade-shop.com/checkout';
const has = (v, re, layer) => v.reasons.some((r) => re.test(r.text) && (!layer || r.layer === layer));

test('過度索取：要你輸入提款卡密碼 → 危險', () => {
  const v = page('https://card-service-center.com/', { title: '帳戶驗證', bodyText: '請輸入提款卡密碼完成驗證', fields: { pin: true } });
  assert.equal(v.level, 'danger');
  assert.ok(v.page.creds.includes('提款卡密碼'));
  assert.ok(has(v, /提款卡（金融卡）密碼/));
});

test('資料流向：卡號送到 Google Apps Script、webhook → 危險；送到正規金流、網站分析工具 → 不加分', () => {
  const card = { title: '停車費繳納', bodyText: '請輸入信用卡資料', fields: { card: true } };
  const gas = page('https://pay-fee-online.com/', { ...card, behavior: { flow: [{ host: 'script.google.com', via: 'fetch', macros: true }] } });
  assert.equal(gas.level, 'danger');
  assert.ok(has(gas, /Google Apps Script/, 'flow'));
  assert.equal(gas.page.flow[0].kind.includes('Google Apps Script'), true);
  const hook = page('https://pay-fee-online.com/', { ...card, behavior: { flow: [{ host: 'webhook.site', via: 'xhr' }] } });
  assert.equal(hook.level, 'danger');
  const ip = page('https://pay-fee-online.com/', { ...card, behavior: { flow: [{ host: '203.0.113.9', via: 'fetch' }] } });
  assert.ok(has(ip, /一串數字的網址/, 'flow'));
  // 一般商店：資料送到綠界、Google Analytics 是正常的
  const ok = page(shop, { title: '結帳', bodyText: '', fields: { card: true }, behavior: { flow: [{ host: 'payment.ecpay.com.tw', via: 'form' }, { host: 'www.google-analytics.com', via: 'beacon' }] } });
  assert.notEqual(ok.level, 'danger');
  assert.ok(!ok.reasons.some((r) => r.layer === 'flow' && r.weight > 0 && /Google|數字/.test(r.text)));
  // 一般 Google 服務（不是 /macros/ 網路應用程式）不算
  const gdocs = page(shop, { title: '結帳', bodyText: '', fields: { card: true }, behavior: { flow: [{ host: 'script.google.com', via: 'fetch', macros: false }] } });
  assert.ok(!has(gdocs, /Apps Script/));
});

test('網頁行為：偷偷把指令複製到剪貼簿、叫你按 Win+R 貼上 → 危險', () => {
  const clip = page('https://verify-human-check.com/', { title: '請驗證您是真人', bodyText: '點一下按鈕完成驗證', behavior: { clipboard: { how: 'writeText', keyword: 'powershell', withoutClick: false } } });
  assert.equal(clip.level, 'danger');
  assert.ok(has(clip, /偷偷幫你複製/, 'behavior'));
  const fix = page('https://verify-human-check.com/', { title: '驗證', bodyText: '請按 Win + R，再按 Ctrl + V 貼上，最後按 Enter 完成驗證', visual: { clickFix: true } });
  assert.equal(fix.level, 'danger');
});

test('網頁行為：困住「上一頁」、反除錯（搭配要錢才加重；單獨出現只是輕微線索）', () => {
  const trap = page('https://pay-fee-online.com/', { title: '繳費', bodyText: '', fields: { card: true }, behavior: { backTrap: true, debuggerTrap: true } });
  assert.ok(has(trap, /上一頁/, 'behavior') && has(trap, /阻止別人檢查/, 'behavior'));
  const blog = page('https://my-travel-blog.net/', { title: '旅遊筆記', bodyText: '分享照片', behavior: { blockContext: true, unloadTrap: true } });
  assert.equal(blog.level, 'unknown');
});

test('畫面偽造：網頁裡畫了假網址列顯示官網（瀏覽器中的瀏覽器）→ 危險，並指出冒充對象', () => {
  const v = page('https://secure-login-portal.com/', { title: '登入', bodyText: '', fields: { password: true }, visual: { urlBars: [{ host: 'ctbcbank.com', how: '唯讀的網址欄' }] } });
  assert.equal(v.level, 'danger');
  assert.ok(has(v, /假的網址列/, 'visual'));
  assert.equal(v.impersonating.domain, 'ctbcbank.com');
  // 網址列顯示的不是官網（例如分享連結框）不算
  const share = page(shop, { title: '分享', bodyText: '', visual: { urlBars: [{ host: 'example.org', how: '唯讀的網址欄' }] } });
  assert.ok(!has(share, /假的網址列/));
});

test('畫面偽造：頁首寫官方網址、整頁圖片化', () => {
  const shown = page('https://pay-fee-online.com/', { title: '繳費', bodyText: '', fields: { card: true }, visual: { shownUrls: [{ host: 'mvdis.gov.tw', how: '頁首' }] } });
  assert.ok(has(shown, /上方寫著官方網址/, 'visual'));
  const img = page('https://pay-fee-online.com/', { title: '', bodyText: '', fields: { card: true, otp: true }, visual: { textChars: 12, imageRatio: 0.85 } });
  assert.ok(has(img, /幾乎都是圖片/, 'visual'));
  // 一般圖片多的網頁，沒有要你輸入任何東西 → 不算
  const gallery = page('https://my-photo-gallery.net/', { title: '相簿', bodyText: '', visual: { textChars: 5, imageRatio: 0.9 } });
  assert.ok(!has(gallery, /幾乎都是圖片/));
});

test('來源鏈：中途經過涉詐網站、多層轉址、從簡訊點進來的付款頁', () => {
  const card = { title: '繳費', bodyText: '', fields: { card: true } };
  const viaList = page('https://pay-fee-online.com/', { ...card, chain: [{ url: 'https://reurl.cc/abc', via: 'server' }, { url: 'https://scam-hop.com/r', via: 'server' }, { url: 'https://pay-fee-online.com/', via: 'server' }] });
  assert.equal(viaList.level, 'danger');
  assert.ok(has(viaList, /經過 scam-hop\.com 轉過來/, 'chain'));
  const hops = page('https://pay-fee-online.com/', { ...card, chain: [{ url: 'https://hop-one.net/a', via: 'server' }, { url: 'https://hop-two.org/b', via: 'client' }, { url: 'https://pay-fee-online.com/', via: 'client' }] });
  assert.ok(has(hops, /中間跳了 2 個網站/, 'chain'));
  const sms = page('https://pay-fee-online.com/', { ...card, chain: [{ url: 'https://messages.google.com/web/conversations/1', via: 'from' }, { url: 'https://pay-fee-online.com/', via: 'link' }] });
  assert.ok(has(sms, /Google 訊息/, 'chain'));
  assert.deepEqual(sms.page.chain.map((c) => c.host), ['messages.google.com']);
  // Google 搜尋結果點進來的一般商店：不算
  const fromSearch = page(shop, { title: '結帳', bodyText: '', fields: { card: true }, chain: [{ url: 'https://www.google.com/search', via: 'from' }, { url: shop, via: 'link' }] });
  assert.ok(!fromSearch.reasons.some((r) => r.layer === 'chain' && r.weight > 0));
});

test('每條理由都標上層別（網址／內容／行為／資料流向／來源／畫面）', () => {
  const v = page('https://www.ctbcbank.com.verify-login.top/', { title: '中國信託', bodyText: '', fields: { card: true }, behavior: { backTrap: true } });
  const layers = new Set(v.reasons.map((r) => r.layer));
  assert.ok(layers.has('url') && layers.has('content') && layers.has('behavior'));
  assert.ok(v.reasons.every((r) => !r.weight || r.layer));
});
