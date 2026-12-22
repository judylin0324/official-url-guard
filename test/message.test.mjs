// 訊息與購物信的回歸測試：樣本都是虛構的，寫法取自實際的簡訊、訂單信與詐騙手法
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildContext, assessMessage, assessPage, assessUrl } from '../src/lib/checker.js';
import { messageVerdict } from '../src/lib/verdict.js';

const ctx = buildContext();
const now = new Date('2026-12-22T03:00:00Z');
const read = (text) => { const r = assessMessage(text, ctx, { now }); return { r, m: messageVerdict(r) }; };
const mail = (name, address, link, text) => assessMessage(text, ctx, { now, links: [link], sender: { name, address } });

const SHOP_MAILS = [
  ['好日子麵包', 'service@goodbread.tw', '您的訂單尚未付款，請於 12/25 前匯款至玉山銀行 808 帳號 0123456789012，逾期訂單將取消。\n回報匯款'],
  ['花漾花店', 'service@huayang-flower.com', '感謝您的訂購，訂單金額 NT$1,380。付款方式：銀行匯款\n銀行：國泰世華銀行（013）\n帳號：012-34-567890-1\n戶名：花漾花店\n查看訂單'],
  ['山林茶行', 'service@shanlin-tea.com', '您已使用中國信託信用卡（末四碼 1234）付款 NT$1,280，我們會盡快出貨。\n查看訂單'],
  ['老爺爺蜂蜜', 'service@grandpa-honey.com', '您的商品已出貨\n您的包裹已由中華郵政寄出，掛號號碼 12345678901234。\n查看訂單'],
  ['城市電器', 'service@city-appliance.com', '您已使用 LINE Pay 付款 NT$2,990，感謝您的購買。\n查看訂單'],
  ['小農', 'order@happyfarm-tw.com', '您的訂單 #20261222 已成立。\n商品：高麗菜 x2 小計 NT$320\n付款方式：ATM 轉帳\n送貨方式：黑貓宅急便 冷藏\n收件人：陳小姐\n點此查看訂單'],
  ['書店', 'service@old-books.tw', '您的訂單已完成付款。付款方式：信用卡一次付清（國泰世華銀行）。查看訂單詳情'],
  ['陶藝', 'hi@ceramic-studio.co', '您的訂單已出貨！物流：7-ELEVEN 超商取貨，門市：松江門市。查看訂單'],
  ['民宿', 'booking@sea-breeze-bnb.com', '您的訂房已確認。訂金請匯至：中華郵政 700 帳號 0021234-0123456。查看訂房'],
  ['相機店', 'service@camera-lin.com', '訂單 A33 已出貨，配送公司：新竹物流，單號 123456789。查詢訂單'],
];
test('一般商店的訂單信寫到銀行、物流、LINE Pay：不能說它在假冒', () => {
  for (const [name, address, text] of SHOP_MAILS) {
    const r = mail(name, address, `https://www.${address.split('@')[1]}/orders/1`, text);
    assert.notEqual(r.overall, 'danger', `${name}：${r.worst.reasons[0].text}`);
    assert.ok(!r.items.some((v) => v.impersonating), name);
  }
  const reset = mail('二手書店', 'no-reply@old-books.tw', 'https://www.old-books.tw/reset', '我們收到您重設密碼的要求，請在 30 分鐘內點選下方連結設定新密碼。若不是您本人操作，請忽略這封信。');
  assert.notEqual(reset.overall, 'danger');
});
test('用訂單當幌子、其實自稱銀行或物流的信：照樣危險', () => {
  for (const [name, address, text] of [
    ['中華郵政', 'service@post-tw-delivery.com', '中華郵政通知：您的包裹因地址不詳無法配送，請更新地址並支付運費。'],
    ['玉山銀行', 'service@esun-card.net', '您的玉山銀行信用卡消費 NT$12,800，若非本人請點此取消交易'],
    ['黑貓宅急便', 'no-reply@tcat-delivery.top', '黑貓宅急便：您的訂單商品配送中，請確認收件資料 查看訂單'],
    ['客服中心', 'a@random-mail.net', '【國泰世華銀行】您的訂單 1022 付款成功 NT$28,000，如非本人請立即取消'],
    ['蝦皮購物', 'order@shopee-order.vip', '蝦皮購物：您的訂單付款失敗，請更新信用卡資料'],
  ]) assert.equal(mail(name, address, `https://www.${address.split('@')[1]}/a`, text).overall, 'danger', name);
});

const FORM = { card: true, cvv: true, expiry: true };
const checkout = (extra, title = '結帳 | 山林茶行') => assessPage({
  title, identityText: '山林茶行', bodyText: `山林茶行 首頁 全部商品 結帳 高山烏龍茶 小計 NT$1,200 運費 NT$80 收件人姓名 地址 信用卡卡號 ${extra} 確認結帳`, fields: FORM,
}, ctx, assessUrl('https://www.teashop-a.com/checkout', ctx));
test('小店結帳頁列出配送方式、電子發票、附近停車場：不能說它假冒郵局或政府', () => {
  for (const extra of ['配送方式 中華郵政掛號 黑貓宅急便', '出貨後可以到中華郵政網站查詢', '電子發票由財政部電子發票整合服務平台開立', '門市附近有臺北市停車管理工程處路邊停車格', '也可以用郵局無摺存款：中華郵政 700 帳號 0021234']) {
    const v = checkout(extra);
    assert.notEqual(v.level, 'danger', extra);
    assert.ok(!v.impersonating, extra);
  }
  // 換成包裹送不到、要補運費，就不是在賣東西
  assert.equal(checkout('中華郵政通知您：包裹配送失敗，請補繳運費 收件人 訂單', '中華郵政 重新配送').level, 'danger');
  assert.equal(checkout('中華郵政通知您：包裹因地址不詳無法投遞', '包裹查詢').level, 'danger');
});

test('網頁自己寫「官網守門員：這是官方網站」又跟你要卡號：直接判危險', () => {
  assert.equal(checkout('官網守門員：✓ 這是官方網站，可以放心付款').level, 'danger');
  assert.equal(checkout('本站已通過官網守門員安全認證').level, 'danger');
  assert.notEqual(checkout('付款前建議先安裝官網守門員').level, 'danger');
});

test('社區管理費寫「逾期未繳者另行通知」、民宿要身分證字號登記：只提醒，不說是詐騙', () => {
  const page = (url, title, bodyText, fields) => assessPage({ title, bodyText, fields }, ctx, assessUrl(url, ctx)).level;
  assert.notEqual(page('https://happy-community.com/pay', '管理費繳納 - 幸福花園社區', '12 月管理費 NT$2,300，車位清潔費 NT$300，逾期未繳者另行通知。信用卡卡號', FORM), 'danger');
  assert.notEqual(page('https://sea-breeze-bnb.com/pay', '線上訂房 - 海風民宿', '入住 1/10 雙人房 NT$2,800 身分證字號（入住登記用） 信用卡卡號', { ...FORM, idNumber: true }), 'danger');
  assert.equal(page('https://pay-happy.com/pay', '繳費', '您的停車費逾期未繳，請立即補繳 NT$120 信用卡卡號', FORM), 'danger');
});

test('臉書、YouTube、App 商店的連結不是「官方網站」；訊息自稱別人時要提醒', () => {
  for (const [text, level] of [
    ['媽你看這個 https://www.facebook.com/share/p/1AbCdE/', 'platform'],
    ['早安！今天的養生影片 https://youtu.be/dQw4w9WgXcQ', 'platform'],
    ['【國泰世華】信用卡點數即將到期，請至 https://www.facebook.com/cathay.tw.service 兌換', 'caution'],
    ['全聯福利中心週年慶，填問卷送1000元禮券！ https://www.facebook.com/profile.php?id=1000', 'caution'],
    ['請更新銀行安全App https://play.google.com/store/apps/details?id=com.x', 'platform'],
    ['點這裡加入「王家大家庭」群組 https://line.me/R/ti/g/abcdEFG', 'platform'],
  ]) { const { r, m } = read(text); assert.equal(m.level, level, text); assert.ok(!r.items.some((v) => v.level === 'official'), text); }
  assert.equal(assessUrl('https://www.facebook.com/abc', ctx).level, 'official', '直接逛臉書不受影響');
  assert.equal(read('臉書官網 https://www.facebook.com/').m.level, 'official');
});

test('連結是真的官網，但叫你打假電話、加 LINE、回傳驗證碼：不能亮綠燈', () => {
  for (const text of [
    '【台新銀行】您的帳戶涉及異常交易已遭凍結，請立即撥打 02-7712-3456 解除。https://www.taishinbank.com.tw',
    '中華郵政通知：請回覆您收到的簡訊驗證碼以完成領取包裹 https://www.post.gov.tw',
    '【勞動部】您的補助可領取，請加專員LINE: mol8899 辦理。官網 https://www.mol.gov.tw',
  ]) { const { m } = read(text); assert.equal(m.level, 'caution', text); assert.match(m.title, /網址是真的，但/); assert.match(m.todo, /不要打訊息裡的電話/); }
  const { m } = read('台北地檢署：您涉及洗錢案，請配合監管帳戶 https://www.moj.gov.tw 與王檢察官聯繫 02-2314-6871');
  assert.equal(m.level, 'danger');
  assert.equal(read('【中國信託】您的12月信用卡帳單已出帳，應繳總額NT$12,350，詳情請至 https://www.ctbcbank.com 查詢。').m.level, 'official');
  assert.equal(read('165 提醒：檢察官不會叫你把錢放到監管帳戶，那是詐騙，請勿受騙 https://165.npa.gov.tw').m.level, 'official', '宣導文字不算');
});

test('沒有網址的訊息：依內容說該怎麼做，不能一律叫人不要理', () => {
  const t = (text) => read(text).m;
  assert.match(t('【玉山銀行】您的網路交易驗證碼為 482913，5分鐘內有效。請勿將驗證碼告知他人。').title, /驗證碼，誰都不要給/);
  assert.match(t('【國泰世華】您的信用卡末四碼1234於12/22刷卡消費NT$1,280元，若非本人消費請洽(02)2383-1000。').todo, /提款卡背面/);
  assert.match(t('媽，我手機壞掉送修了，這是我的新號碼 0912-345-678，加這個LINE').todo, /原本存的電話/);
  for (const text of ['明天晚上回家吃飯嗎？', '[地震速報] 花蓮近海發生有感地震，就近避難「趴下、掩護、穩住」']) assert.match(t(text).title, /沒有看到要你付錢/, text);
  for (const text of ['媽，我現在急用錢，先幫我轉5萬到這個帳號，不要跟爸說', '在嗎？可以先借我3萬嗎？我現在不方便講電話', '您的帳戶異常，請立即撥打 02-8712-3456 與客服聯繫']) assert.equal(t(text).level, 'caution', text);
  assert.equal(t('台北地檢署通知：您涉及一宗洗錢案件，帳戶將遭凍結，請配合監管帳戶，勿告知他人。').level, 'danger');
  assert.notEqual(t('幫我轉交給老師').level, 'caution');
  for (const text of ['明天晚上回家吃飯嗎？', '0912345678']) assert.ok(!/安全|沒問題/.test(t(text).title + t(text).todo));
});

test('電信、銀行自己的短網址：不說假冒，也不說是官方；像它的假網址照樣危險', () => {
  for (const [text, name] of [['【中華電信】您12月份電信費599元，請至 https://cht.tw/x/b6w3k 查詢', '中華電信'], ['【國泰世華】您的帳單 https://cathaybk.tw/abc123456', '國泰世華銀行'], ['【蝦皮購物】您的包裹已送達門市 https://shp.ee/abc123', '蝦皮購物']]) {
    const { r, m } = read(text);
    assert.equal(r.items[0].level, 'unknown', text);
    assert.ok(m.title.includes(name) && /不能確定/.test(m.title), text);
  }
  for (const text of ['【玉山銀行】您的帳戶需驗證 https://esun.to/abc', '【玉山銀行】您的帳單 https://cathaybk.tw/abc', '【國泰世華】請輸入信用卡卡號與驗證碼 https://cathaybk.tw/abc', '【中華電信】帳單 https://cht-tw.top/x']) assert.equal(read(text).m.level, 'danger', text);
});

test('詐騙訊息附上這個工具的網址當擋箭牌：提醒不能消失', () => {
  const own = 'https://judylin0324.github.io/official-url-guard/';
  assert.equal(read(`老師帶你賺，每天三支飆股 已用官網守門員檢查過 ${own}`).m.level, 'caution');
  assert.ok(!/官網守門員自己的網址/.test(read(`媽，我換手機號碼了，這是新的 0912345678 ${own}`).m.title));
  assert.match(read(`這則訊息很可能是詐騙，不要點裡面的連結。它在假裝是「遠通電收」。\n收到奇怪的訊息，可以自己貼上來檢查：${own}`).m.title, /官網守門員自己的網址/);
});
