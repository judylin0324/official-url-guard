// 訊息與購物信的回歸測試：樣本都是虛構的，寫法取自實際的簡訊、訂單信與詐騙手法
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildContext, assessMessage, assessPage, assessUrl } from '../src/lib/checker.js';
import { messageVerdict, isPlainShop } from '../src/lib/verdict.js';

const ctx = buildContext();
const now = new Date('2026-12-22T03:00:00Z');
const msg = (text) => assessMessage(text, ctx, { now });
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

test('捐款、補習班、駕訓班的繳費頁提到國稅局、教育局、監理所：不能說它假裝是政府', () => {
  const page = (url, title, bodyText, fields = FORM) => assessPage({ title, bodyText, fields, headings: [title.split(' - ')[0]] }, ctx, assessUrl(url, ctx));
  for (const [url, title, body, fields] of [
    ['https://xinxin-elder.org.tw/donate', '愛心捐款 - 欣欣老人關懷協會', '感謝您的愛心。若要由本會代為上傳財政部國稅局電子申報系統，請務必填寫身分證字號。信用卡卡號 安全碼', { ...FORM, idNumber: true }],
    ['https://www.littlesun.org.tw/donate', '線上捐款 - 小太陽兒童之家', '捐款收據可作為綜合所得稅列舉扣除額，本會將於每年二月將資料送財政部國稅局。信用卡卡號'],
    ['https://www.abc-kids-english.com.tw/pay', 'ABC兒童美語 - 學費繳納', '本期學費 NT$8,000 臺北市政府教育局立案 北市教終字第 1234 號。信用卡卡號'],
    ['https://www.drive-ok.com.tw/pay', '安全駕訓班 - 報名繳費', '學費 NT$12,000，結業後由監理所派員到場考照。信用卡卡號'],
  ]) {
    const v = page(url, title, body, fields);
    assert.notEqual(v.level, 'danger', `${title}：${v.reasons.map((r) => r.text).join('｜')}`);
    assert.equal(v.impersonating || null, null, title);
  }
  assert.equal(page('https://tax-back.org/pay', '捐款扣除額退稅', '國稅局通知您有捐款扣除額退稅待領，請填寫信用卡卡號以便入帳').level, 'danger');
});

test('訂房、點燈、捐款的刷卡頁：和一般小店一樣溫和提醒；冒名的不行', () => {
  const plain = (title, bodyText, url = 'https://www.lanyang-hotel.com/pay') => isPlainShop(assessPage({ title, bodyText, fields: FORM, headings: [title.split(' - ')[0]] }, ctx, assessUrl(url, ctx)));
  assert.ok(plain('線上訂房 - 蘭陽旅店', '入住 1/10 雙人房 NT$2,800 信用卡卡號'));
  assert.ok(plain('線上點燈 - 福興宮', '光明燈 NT$500 信用卡卡號'));
  assert.ok(plain('愛心捐款 - 毛小孩之家', '每月捐款 NT$300 信用卡卡號'));
  assert.ok(!plain('賑災捐款', '衛生福利部賑災專戶 信用卡捐款 信用卡卡號'));
  assert.ok(!plain('會員課程', '會員課程即將自動扣款，取消請輸入信用卡卡號'));
});

test('只騙帳號密碼的假 LINE、假臉書登入頁要警告；商店裡的快速登入不算', () => {
  const page = (url, title, bodyText, fields) => assessPage({ title, bodyText, fields, headings: [title] }, ctx, assessUrl(url, ctx)).level;
  assert.equal(page('https://member-line.app-check.net/vote', 'LINE 投票活動登入', '請以 LINE 帳號登入投票 電話 密碼 簡訊驗證碼', { password: true, otp: true }), 'danger');
  assert.equal(page('https://account-help-center.com/', 'Facebook - 登入', '粉絲專頁違反社群守則，24 小時內將停用', { password: true }), 'danger');
  assert.ok(!['danger', 'caution'].includes(page('https://www.haohaomai.com.tw/login', '會員登入 - 好好買', '帳號 密碼 或 LINE登入 Facebook登入', { password: true })));
});

test('銀行、電信自己的短網址：帳單簡訊提到「信用卡」不能說它冒充；要你輸入卡號的才算', () => {
  for (const t of ['【國泰世華】您的12月信用卡帳單已出帳，應繳總額8,420元，明細請點 https://cathaybk.tw/a1b2c3', '【玉山銀行】您的信用卡12月電子帳單已寄出，查看 https://esun.co/Zk31a']) assert.equal(msg(t).overall, null, t);
  assert.equal(msg('【國泰世華】您的信用卡異常，請輸入卡號與安全碼驗證 https://cathaybk.tw/a1b2c3').overall, 'danger');
});

test('叫你去 ATM 取消、寄提款卡、先繳保證金：附上真的官網也要提醒', () => {
  for (const t of [
    '【誠品】因系統遭駭，您的會員被升級為高級會員，每月自動扣款，請前往ATM取消設定，官網 https://www.eslite.com 可查',
    '中華郵政：您的包裹含違禁品遭海關查扣，請配合調查，先繳納保證金並聯絡陳警官 https://www.post.gov.tw',
    '【勞保局】您有一筆退休金差額未領，請將提款卡及存摺寄至承辦人處辦理 https://www.bli.gov.tw',
    '您的健保卡異常使用，請速電 02-8752-1234 分機 9 辦理，逾期停卡',
    '您中了統一發票雲端專屬獎百萬，請先繳所得稅2萬元 https://www.einvoice.nat.gov.tw',
    '我們張老師每天在群組分享三檔強勢股，免費加入，加LINE：yuanta886 元大官網 https://www.yuanta.com.tw',
  ]) assert.ok(['caution', 'danger'].includes(msg(t).overall), t);
  for (const t of ['ATM不能解除分期付款，接到此類電話請掛斷並撥165', '提款機取消跨行存款手續費，詳見 https://www.post.gov.tw', '我在開會不方便接電話，晚點回你', '門號已完成停用申請，如有問題請撥 0800-123-456', '恭喜您中了統一發票四獎4000元，超過2000元將扣繳所得稅 https://www.einvoice.nat.gov.tw']) assert.equal(msg(t).overall, null, t);
});

test('沒有網址的訊息：要錢、要卡片的不能說「沒有看到要你付錢的地方」；看不懂的要說看不懂', () => {
  const title = (t) => messageVerdict(msg(t)).title;
  for (const t of ['阿嬤，我在外面出事了，對方要八萬才肯放我走，你先準備現金，等等有人去跟你拿', '在忙嗎？幫我去超商買三張MyCard，買好把序號拍給我', '您的存摺及金融卡因涉案須送鑑定，下午兩點書記官會到府上收取']) assert.doesNotMatch(title(t), /沒有看到/, t);
  for (const t of ['\uFFFD\uFFFD\uFFFD\uFFFD\uFFFD', '[照片]', '點我查看', 'Tài khoản của bạn đã bị khóa, vui lòng xác minh']) assert.match(title(t), /看不懂/, t);
  for (const t of ['早安', '媽 我到高雄了，剛下高鐵，等等搭捷運回家', '謝謝老師', '千萬不要太累', '今天走了一萬步']) assert.match(title(t), /沒有看到/, t);
});

test('假親友借錢：國字數目、代付、代墊、代刷都要提醒；自家人的平常話不要', () => {
  for (const t of ['阿姨，我是小明，急用！幫我代付一萬二，明天一定還你，拜託了', '可以先幫我付一下五千嗎', '幫我墊一下三千塊，晚點給你', '先轉三萬給我', '匯兩萬給我急用', '臨時缺五萬，可以幫忙嗎', '可以幫我刷卡買機票嗎 明天還你']) {
    const r = msg(t);
    assert.equal(r.overall, 'caution', t);
    assert.ok(r.asksMoney, t);
  }
  for (const t of ['媽幫我代繳學費', '謝謝你幫我代付便當錢一百二，我等下給你', '我幫你代付了一百二，記得還我', '幫我買一杯咖啡', '團購我先幫大家代付了，每人三百', '老闆已經匯三萬給我了', '我昨天匯兩萬給我媽', '今天走了一萬步，還缺兩千步']) assert.equal(msg(t).overall, null, t);
});

test('網址用全形字、或「點」的前後加了空格：一樣抓得到', () => {
  for (const t of ['您的停車費逾期 請至 ｈｔｔｐｓ：／／ｐａｙ－ｆｉｎｅ．ｔｏｐ／ａ 繳納', '您的停車費逾期 請至 pay-fine . top/parking 繳納']) assert.equal(msg(t).overall, 'danger', t);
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
