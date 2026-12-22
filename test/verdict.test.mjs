// 整體燈號、故意寫壞的連結、驗證碼提醒：各入口共用的判斷
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildContext, assessMessage, assessPage, assessUrl, analyzeQr } from '../src/lib/checker.js';
import { overallVerdict, worstItem, isPlainShop, messageVerdict } from '../src/lib/verdict.js';
import { bundleEngine } from '../tools/build-engine.mjs';
import { buildZip } from '../tools/build-zip.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(path.join(root, f), 'utf8');
const ctx = buildContext();
const item = (level, score = 0) => ({ level, score, host: `${level}.example` });

test('整體燈號：話術警訊不會被平台連結蓋掉', () => {
  assert.equal(overallVerdict([item('platform')], ['先付錢才能出金'], null), 'caution');
  assert.equal(overallVerdict([item('platform')], [], { problem: '寄件人不是官方網域' }), 'caution');
  assert.equal(overallVerdict([item('platform')], [], null), 'platform');
  assert.equal(overallVerdict([], ['要你保密'], null), 'caution');
  assert.equal(overallVerdict([item('official')], ['要你保密'], null), 'caution');
  assert.equal(overallVerdict([item('caution'), item('danger')], [], null), 'danger');
  assert.equal(overallVerdict([item('unknown')], [], null), null);
  assert.equal(overallVerdict([], [], null), null);
  assert.equal(overallVerdict(undefined, undefined, undefined), null);
});

test('最需要注意的連結：先看燈號、再看分數；官方與政府網站不列入', () => {
  assert.equal(worstItem([item('caution', 90), item('danger', 60)]).level, 'danger');
  assert.equal(worstItem([item('caution', 35), item('caution', 55)]).score, 55);
  assert.equal(worstItem([item('official'), item('gov'), item('trusted')]), null);
  assert.equal(worstItem([item('official'), item('unknown')]).level, 'unknown');
});

test('詐騙話術加上 LINE 連結，燈號不會變輕', () => {
  const talk = '先匯稅金才能出金';
  assert.equal(assessMessage(talk, ctx).overall, 'caution');
  const r = assessMessage(`${talk} https://lin.ee/abc123`, ctx);
  assert.equal(r.items[0].level, 'platform');
  assert.equal(r.overall, 'caution');
});

test('故意寫壞的 LINE 連結（%zz）不會中斷檢查', () => {
  const bad = '加我 https://line.me/ti/p/%zz';
  assert.doesNotThrow(() => assessMessage(bad, ctx));
  // 同一則訊息裡的仿冒網址仍然要抓到
  const r = assessMessage(`${bad}\n【監理服務網】請至 https://mvdis-gov-tw.cc/pay 繳納罰鍰`, ctx);
  assert.equal(r.overall, 'danger');
  assert.equal(assessUrl('https://line.me/ti/p/%zz', ctx).level, 'platform');
  // QR Code：寫壞的 LINE 連結不影響後面的付款碼
  const q = analyzeQr(['line://ti/p/%zz', 'https://line.me/ti/p/%E0%A4%A', 'TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE']);
  assert.ok(q.crypto);
  const base = assessUrl('https://parking-fee-pay.com/', ctx);
  assert.doesNotThrow(() => assessPage({ fields: {}, qr: ['line://ti/p/%zz'], title: '停車費' }, ctx, base));
});

// 以下都是開發用的例句，用來防止規則退步，不代表真實訊息的準確率
const CODE_NOTE = /把驗證碼或復原碼交出去/;
const warnsCode = (s) => assessMessage(s, ctx).messageNotes.some((n) => CODE_NOTE.test(n));

test('正常的驗證碼簡訊不會被說成在索取驗證碼', () => {
  for (const s of [
    '您的驗證碼為123456，請勿告訴他人', '【銀行】簡訊驗證碼 482913，請勿將驗證碼告知或傳給任何人', '驗證碼請勿提供給他人',
    '我們已傳送驗證碼給您，請於五分鐘內輸入', '系統已傳送驗證碼至您的手機', '客服人員不會要求您提供驗證碼給他人',
    '本行不會以電話詢問驗證碼，請勿透露給別人', '您的驗證碼是 1234。切勿截圖或分享', '請不要把驗證碼給別人',
    '驗證碼 998877，切勿將此驗證碼告訴任何人', '我們會將驗證碼傳給您', '系統會傳驗證碼給你',
    '驗證碼已傳給您的手機，請勿提供或告訴別人', '登入驗證碼：556677，為保障安全請勿轉傳', '請勿將驗證碼傳給他人或截圖',
  ]) assert.equal(warnsCode(s), false, s);
});

test('索取驗證碼：夾帶「請勿告訴他人」「別擔心」也躲不過', () => {
  for (const s of [
    '把驗證碼傳給我', '請告訴我驗證碼', '收到驗證碼後回傳給我', '請勿告訴他人，把驗證碼傳給我', '不要告訴別人驗證碼給我就好',
    '別擔心把驗證碼給我', '不會騙你驗證碼給我', '幫我收一下簡訊碼，截圖給我', '驗證碼唸給客服人員聽', '系統會傳驗證碼給你，你再傳給我',
    '請將驗證碼提供給客服專員', '麻煩把認證碼傳送過來', '你收到的復原碼給我一下', '別怕把驗證碼傳給我',
    '請勿外洩給別人，只能提供驗證碼給專員', '不要掛電話驗證碼給我', '驗證碼不要給別人只能給我',
  ]) assert.equal(warnsCode(s), true, s);
});

test('各入口都用同一份燈號算法，沒有另外計算', () => {
  for (const f of ['src/background.js', 'line-bot/src/analyze.js', 'gmail/Code.gs']) {
    assert.doesNotMatch(read(f), /danger:\s*3\s*,\s*caution:\s*2\s*,\s*platform:\s*1/, `${f} 不應該自己定義燈號順序`);
  }
  assert.match(read('line-bot/src/analyze.js'), /overall: overallVerdict\(/);
});

test('LINE 機器人與共用引擎的整體燈號一致（含合併短網址之後）', async () => {
  execFileSync(process.execPath, [path.join(root, 'tools/build-line-bot.mjs')]);
  const { buildResult } = await import('../line-bot/src/analyze.js');
  for (const s of ['先匯稅金才能出金 https://lin.ee/abc123', '【監理服務網】請至 https://mvdis-gov-tw.cc/pay 繳納', '晚上七點到餐廳', 'https://www.mvdis.gov.tw/']) {
    assert.equal(buildResult(s).overall, assessMessage(s, ctx).overall, s);
  }
  // 短網址展開後連到仿冒網址：合併後仍是危險
  const expanded = new Map([['https://mvdis-gov-tw.cc/pay', 'https://reurl.cc/x7Yz9q']]);
  assert.equal(buildResult('【監理服務網】罰鍰繳納 https://reurl.cc/x7Yz9q', expanded).overall, 'danger');
});

test('打包工具：直接執行會產生檔案（Windows 也一樣），最外層名稱重複時會失敗', () => {
  const dist = path.join(root, 'gmail/dist');
  rmSync(dist, { recursive: true, force: true });
  execFileSync(process.execPath, [path.join(root, 'tools/build-gmail.mjs')]);
  for (const f of ['Code.gs', 'Engine.gs']) assert.ok(existsSync(path.join(dist, f)), f);
  assert.throws(() => bundleEngine(['src/lib/verdict.js', 'src/lib/verdict.js']), SyntaxError);
});

test('一般小店的結帳頁：語氣和詐騙警告分開；有任何嚴重線索就不算', () => {
  const ctx = buildContext();
  const shop = (url, extra = {}, text = '小小手作店 結帳 購物車 信用卡卡號 安全碼') => assessPage({ title: '結帳 - 小小手作店', bodyText: text, fields: { card: true, cvv: true }, ...extra }, ctx, assessUrl(url, ctx));
  const v = shop('https://my-small-shop.com/');
  assert.equal(v.level, 'caution');
  assert.equal(isPlainShop(v), true);
  assert.equal(isPlainShop(shop('https://smallshop.top/')), false, '可疑的結尾');
  assert.equal(isPlainShop(shop('https://my-small-shop.com/', {}, '停車費 逾期未繳 信用卡卡號 結帳 訂單')), false, '停車費名義');
  // 要你轉帳、給驗證碼或身分證字號的，不能說「不代表是詐騙」
  for (const [label, fields] of [['驗證碼', { otp: true }], ['身分證字號', { idNumber: true }]]) {
    const x = shop('https://my-small-shop.com/', { fields: { card: true, cvv: true, ...fields } });
    assert.ok(x.page.creds.length, label);
    assert.equal(isPlainShop(x), false, label);
  }
  const transfer = shop('https://my-small-shop.com/', {}, '小小手作店 結帳 購物車 訂單 信用卡卡號 請匯款至指定帳號 銀行代碼 812 帳號 28881234567890');
  assert.ok(transfer.page.asks.some((k) => k !== '信用卡資料'), JSON.stringify(transfer.page.asks));
  assert.equal(isPlainShop(transfer), false, '要轉帳');
  // 攔右鍵、離開前詢問：很多正常商店也會做，不影響語氣；明顯困住人的行為就不行
  const plus = (r) => isPlainShop({ ...v, reasons: [...v.reasons, r] });
  assert.equal(plus({ layer: 'behavior', weight: 10, text: '攔右鍵' }), true);
  assert.equal(plus({ layer: 'behavior', weight: 40, text: '困住上一頁' }), false);
  assert.equal(isPlainShop(assessPage({ title: '付款', bodyText: '付款 信用卡卡號', fields: { card: true } }, ctx, assessUrl('https://pay-center.net/', ctx))), false, '看不出是商店');
});

test('整則訊息的結論：查不出來不能說安全', () => {
  const ctx = buildContext();
  const say = (text) => messageVerdict(assessMessage(text, ctx));
  assert.equal(say('【監理站】罰單逾期未繳，請繳納 https://mvdis-gov-tw.cc/pay').level, 'danger');
  assert.equal(say('本期中獎號碼請到 https://www.einvoice.nat.gov.tw/ 查詢').level, 'official');
  const unknown = say('活動報名表 https://happy-camp-signup.com/form 謝謝');
  assert.match(unknown.title, /查不出來，先不要點/);
  assert.match(say('媽我晚點回家').title, /沒有看到要你付錢或給資料的地方/);
  assert.match(say('媽，加我的新LINE').title, /看不出真假/);
  for (const m of [unknown, say('媽我晚點回家')]) assert.ok(!/安全/.test(m.title + m.todo));
});

test('轉傳的提醒裡附這個工具自己的網址：不能把自己說成可疑網站，也不能被冒用', () => {
  const ctx = buildContext();
  const own = 'https://judylin0324.github.io/official-url-guard/';
  const r = assessMessage(`收到奇怪的訊息，可以自己貼上來檢查：${own}`, ctx);
  assert.equal(r.items.length, 0);
  assert.match(messageVerdict(r).title, /官網守門員自己的網址/);
  // 同一則訊息裡的其他網址照樣檢查
  const mixed = assessMessage(`監理站罰單請繳 https://www.mvdis.gov.tw.pay-fine.top/login 檢查：${own}`, ctx);
  assert.equal(mixed.overall, 'danger');
  assert.equal(mixed.items.length, 1);
  for (const fake of ['https://judylin0324.github.io/other/', 'https://judylin0324.github.io.evil.top/official-url-guard/', 'https://judylin0324.github.io@evil.top/official-url-guard/', 'https://judylin0325.github.io/official-url-guard/']) {
    assert.equal(assessMessage(`請看 ${fake}`, ctx).items.length, 1, fake);
  }
});

test('畫面文字不用一般人看不懂的詞', () => {
  const strip = (s) => s.replace(/<!--[\s\S]*?-->/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<script[\s\S]*?<\/script>/g, '');
  const main = { 'web/template.html': read('web/template.html').split('<script>')[0], 'web/install.html': read('web/install.html'), 'web/video.html': read('web/video.html') };
  for (const f of ['popup', 'check', 'warning', 'welcome']) main[`src/pages/${f}.html`] = read(`src/pages/${f}.html`);
  main['src/pages/options.html'] = read('src/pages/options.html').split('id="advanced"')[0];
  for (const [f, s] of Object.entries(main)) for (const w of ['網域', '誤判', '漏判', '剪貼簿', '後綴', '轉址', '金流', '涉詐']) assert.ok(!strip(s).includes(w), `${f} 出現「${w}」`);
  assert.ok(!strip(read('src/content/rescue.js').replace(/^\s*\/\/.*$/gm, '')).includes('165（免費'), '165 不是每支手機都免付費');
});

test('下載檔：檔案直接在最外層、檔名只用英文、manifest 引用的檔案都在', () => {
  const { files } = buildZip();
  assert.equal(files[0], 'manifest.json');
  // 給一般人的：全部包在一個資料夾裡，解壓縮後整個搬走；給商店的：manifest.json 要在最外層
  const names = (buf) => { const out = []; for (let i = buf.indexOf('PK\x03\x04'); i >= 0 && out.length < 400; i = buf.indexOf('PK\x03\x04', i + 30)) out.push(buf.toString('latin1', i + 30, i + 30 + buf.readUInt16LE(i + 26))); return out; };
  assert.equal(names(buildZip().data)[0], 'official-url-guard/manifest.json');
  assert.ok(names(buildZip().data).filter((n) => /^[\w./-]+$/.test(n)).every((n) => n.startsWith('official-url-guard/')));
  assert.equal(names(buildZip({ folder: '' }).data)[0], 'manifest.json');
  const m = JSON.parse(read('manifest.json'));
  const need = [...m.content_scripts.flatMap((c) => [...(c.js || []), ...(c.css || [])]), m.background.service_worker, m.action.default_popup, 'src/pages/welcome.html', 'src/pages/img/pin.png', 'src/pages/img/pin-edge.png', ...Object.values(m.icons)];
  for (const f of need) assert.ok(files.includes(f), f);
});

test('手機網頁：分享用 POST，名稱和 sw.js、網頁程式一致；文件不再建議把訊息放在 ?text=', () => {
  const manifest = JSON.parse(read('web/manifest.webmanifest'));
  assert.equal(manifest.share_target.method, 'POST');
  assert.equal(manifest.share_target.enctype, 'multipart/form-data');
  const sw = read('web/sw.js'), page = read('web/template.html');
  assert.match(sw, new RegExp(`new URL\\('${manifest.share_target.action}', HOME\\)`));
  for (const f of [sw, page]) assert.match(f, /'oug-shared'/);
  assert.match(read('tools/build-web.mjs'), /<meta charset="utf-8">\\n<meta name="referrer" content="no-referrer">/);
  for (const f of ['README.md', 'docs/TECHNICAL.md', 'web/privacy.html']) assert.ok(!/official-url-guard\/\?text=/.test(read(f)), `${f} 還在建議用 ?text= 帶入訊息`);
});

test('教學影片：檔案都在、每一段的時間對得上、離線程式不攔影片', () => {
  const page = read('web/video.html');
  const parts = [...page.matchAll(/data-part="(\w+)" data-t="([\d.]+)"><time>(\d+):(\d\d)</g)].map((m) => ({ id: m[1], t: Number(m[2]), shown: Number(m[3]) * 60 + Number(m[4]) }));
  assert.equal(parts.length, 6);
  parts.forEach((x, i) => {
    assert.ok(x.t >= x.shown && x.t < x.shown + 1, `${x.id}：${x.t} 秒和畫面上的時間不同`);
    if (i) assert.ok(x.t > parts[i - 1].t, x.id);
  });
  assert.ok(page.includes("'#step1'") && read('web/install.html').includes('href="video.html#step1" target="_blank"'), '安裝說明要留著，影片開在另一個分頁');
  assert.ok(read('web/template.html').includes('/official-url-guard/video.html"'));
  const mp4 = readFileSync(new URL('../web/video/guide.mp4', import.meta.url));
  assert.equal(mp4.toString('latin1', 4, 8), 'ftyp');
  assert.ok(mp4.indexOf('moov') < mp4.indexOf('mdat'), '索引要放在檔案最前面，才能邊下載邊播');
  assert.ok(mp4.length < 50e6, `影片 ${Math.round(mp4.length / 1e6)} MB，太大了`);
  assert.match(read('web/sw.js'), /clean\.startsWith\(`\$\{HOME\}video\/`\)\) return;/);
});
