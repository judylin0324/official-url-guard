// 「政府發錢」（中央普發、縣市與鄉鎮加碼）：分得出真假，也不誤擋新聞、店家、診所
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildContext, assessUrl, assessPage, assessMessage, sharedKey } from '../src/lib/checker.js';
import { detectHandout, handoutStatus, handoutRows, lookupHandouts, setHandouts } from '../src/lib/handout.js';
import { HANDOUTS, LOCAL_GOVS } from '../src/data/handouts.js';
import { KNOWN_FAKES } from '../src/data/known-fakes.js';
import { SCAM, LEGIT } from './handout-corpus.mjs';

const ctx = buildContext();
const now = new Date('2026-12-22T03:00:00Z');

test('普發詐騙訊息：各種寫法、沒有連結的也要抓到', () => {
  for (const [t, want = 'danger'] of SCAM) {
    const got = assessMessage(t, ctx, { now }).overall;
    assert.ok(got === 'danger' || (want === 'caution' && got === 'caution'), `${got}：${t}`);
  }
});
test('普發新聞、公告、聊天、店家促銷：不能當成詐騙', () => {
  for (const [t, soft = true] of LEGIT) {
    const got = assessMessage(t, ctx, { now }).overall;
    assert.ok(got !== 'danger' && (soft || got !== 'caution'), `${got}：${t}`);
  }
});
test('財政部公布過的假網站與變形寫法', () => {
  for (const h of KNOWN_FAKES) assert.equal(assessUrl(`https://${h}/tw`, ctx).level, 'danger', h);
  for (const h of ['l0000gov.com', '10000-gov.net', '6000gov.tw', 'www.hl.gov.tw.cashform.net']) assert.notEqual(assessUrl(`https://${h}/`, ctx).level, 'official', h);
  assert.equal(assessUrl('https://other.carrd.co/', ctx).score < 60, true, '同一個架站平台的其他人不受影響');
  assert.equal(assessUrl('https://www.000webhost.com/', ctx).level === 'danger', false);
  for (const h of ['yilan2026.tw', 'chiayi2026.com']) assert.equal(assessUrl(`https://${h}/`, ctx).level, 'unknown', `${h}：年份不是金額`);
  for (const h of ['hualien20000.com', 'hsinchu6000.net', 'yunlin3600.com']) assert.notEqual(assessUrl(`https://${h}/`, ctx).level, 'unknown', h);
  assert.equal(assessUrl('http://www.tjctaiwan.org/', ctx).level, 'unknown', '教會網站和事實查核中心的網域只差一個字，不是冒名');
  for (const h of ['www.mof.gov.tw', '10000.gov.tw', 'www.haiduau.gov.tw', 'www.ttypg.gov.tw', 'linnei.yunlin.gov.tw', 'www.gov.taipei']) {
    assert.ok(['official', 'gov'].includes(assessUrl(`https://${h}/`, ctx).level), h);
  }
});

// ───── 網頁 ─────
const id = { idNumber: true, nhiCard: true, payoutAccount: true };
const page = (url, s) => assessPage({ now: '2026-12-22', fields: {}, ...s }, ctx, assessUrl(url, ctx));
const head = (t, extra) => ({ title: t, identityText: t, bodyText: '', ...extra });
const outer = (t, frame) => head(t, { frames: [{ url: 'https://abc.example.net/f', host: 'abc.example.net', fields: id, title: '', identityText: '', bodyText: '', ...frame }] });

test('假登記網頁：身分證、健保卡、帳號、驗證碼、代辦、只留姓名手機', () => {
  const danger = [
    ['https://form.example.com/', head('普發現金登記', { fields: id })],
    ['https://form.example.com/', head('普發現金', { bodyText: '請輸入手機與驗證碼', fields: { otp: true } })],
    ['https://form.example.com/', head('花蓮縣政府 縣民2萬元登記', { fields: { password: true } })],
    ['https://form.example.com/', head('海端鄉公所 振興禮金線上登記', { bodyText: '每人10000元 立即登記', claimAction: '立即登記' })],
    ['https://form.example.com/', head('登記中心', { bodyText: '新竹市 市民6000元 尚未領取 立即登記', fields: id })],
    ['https://form.example.com/', head('生活資訊', { bodyText: '您的普發現金尚未領取，請補登帳戶', fields: id })],
    ['https://form.example.com/', head('普發現金一萬元', { links: { chat: 1, chatText: '加LINE由專員協助登記' } })],
    ['https://form.example.com/', head('補繳申報', { bodyText: '健保署 補繳申報 請填寫', fields: { idNumber: true } })],
    ['https://forms.office.com/r/abcd', head('財政部 普發現金登記', { fields: { idNumber: true, bankAccount: true } })],
    ['https://form.example.com/', outer('花蓮縣政府 縣民2萬元登記', {})],
    ['https://plain.example.net/', outer('', { title: '普發現金登記', identityText: '普發現金登記', bodyText: '請填身分證與入帳帳號' })],
  ];
  for (const [u, s] of danger) assert.equal(page(u, s).level, 'danger', `${u} ${s.title || '（框架）'}`);
  assert.equal(page('https://form.example.com/', head('普發現金登記', { fields: { contact: true } })).level, 'caution');
});

test('正常網頁提到普發、縣府、健保署、中華郵政：不能判危險', () => {
  const quiet = [
    ['https://some.example.tw/', head('海端鄉公所發現金1萬元 何時領？資格一次看', { bodyText: '記者報導', fields: { password: true } })],
    ['https://cosme.example.com/', head('保養品', { bodyText: '普發現金1萬元入帳，會員享88折', fields: { password: true } })],
    ['https://news.example.com/', head('普發現金懶人包', { bodyText: '記者報導', links: { chat: 1, chatText: '加入本報 LINE 好友，掌握普發現金登記、入帳最新消息' } })],
    ['https://news.example.com/b', { ...outer('普發現金1萬元 何時入帳？', { fields: { contact: true }, bodyText: '圖表' }), bodyText: '記者報導' }],
    ['https://clinic.example.com/', head('大安診所', { bodyText: '具全民健康保險身分者 請攜帶健保卡 健保署特約', fields: { idNumber: true, nhiCard: true } })],
    ['https://form.example.com/', head('志工報名', { bodyText: '依警政署規定 請填寫', fields: { idNumber: true } })],
    ['https://shop.example.com/', head('普發現金加碼購｜好物商店', { bodyText: '全館折扣', links: { chat: 1, chatText: '加入 LINE 好友領取 100 元折價券' } })],
  ];
  for (const [u, s] of quiet) assert.ok(!['danger', 'caution'].includes(page(u, s).level), `${page(u, s).level} ${s.title}`);
  const mild = [
    ['https://card.example.com/', head('市民卡加值', { bodyText: '市民卡現金加值', fields: { card: true } })],
    ['https://hall.example.com/', head('活動中心', { bodyText: '本市民眾可用現金或信用卡繳費', fields: { card: true } })],
    ['https://run.example.com/', head('頭城鎮公所盃路跑 報名', { bodyText: '身分證字號 保險', fields: { idNumber: true } })],
    ['https://shoes.example.com/', head('跑鞋專賣', { bodyText: '普發一萬 全館85折 購物車 結帳', fields: { card: true, cvv: true } })],
    ['https://www.farm.org.tw/', head('某某區農會', { bodyText: '公告 普發現金登記說明 網路銀行', fields: { idNumber: true, bankAccount: true } })],
    ['https://pack.example.com/', head('便利包材料', { bodyText: '中華郵政便利包 80元 加入購物車', fields: { card: true } })],
  ];
  for (const [u, s] of mild) assert.notEqual(page(u, s).level, 'danger', s.title);
});

// ───── 資料與查詢 ─────
test('發放資料：官網只能是政府網域，每筆都有出處，狀態會隨日期改變', () => {
  const gov = (h) => /(^|\.)gov\.(tw|taipei)$/.test(h);
  assert.equal(LOCAL_GOVS.length, 22);
  for (const g of LOCAL_GOVS) assert.ok(gov(g.domain), g.place);
  for (const x of HANDOUTS.items) {
    assert.ok(gov(x.officeSite) && (x.site === null || gov(x.site)), x.id);
    assert.ok(x.sources.length, x.id);
  }
  const at = (key, day) => handoutStatus(HANDOUTS.items.find((x) => x.id === key), new Date(`${day}T04:00:00Z`)).key;
  assert.equal(at('central-116', '2026-12-22'), 'notyet');
  assert.equal(at('central-116', '2027-01-26'), 'check', '過了可能開放的日子就不能再說「還沒開放」');
  assert.equal(at('haiduan-10000', '2027-01-20'), 'notyet');
  assert.equal(at('haiduan-10000', '2027-03-01'), 'closed');
  assert.equal(at('linnei-3600', '2027-01-01'), 'closed');
  assert.equal(at('toucheng-3000', '2026-12-22'), 'closed', '一般鎮民 11/1 就截止了');
  assert.equal(at('mailiao-yearly', '2027-01-10'), 'check');
  assert.equal(at('central-20000', '2027-06-01'), 'notyet');
  assert.ok(handoutRows(now).rows.every((r) => /^https:\/\/[^/]+\.gov\.(tw|taipei)\/$|^https:\/\/www\.gov\.taipei\/$/.test(r.url)), '連結都要是政府網域');
});
test('查某個地方有沒有發錢：查不到就說查不到', () => {
  const ids = (q) => lookupHandouts(q, now).rows.map((r) => r.id);
  assert.deepEqual(ids('花蓮'), ['hualien-20000']);
  assert.deepEqual(ids('台東縣海端鄉').concat(ids('海端')), ['haiduan-10000', 'haiduan-10000']);
  assert.deepEqual(ids('臺東').sort(), ['haiduan-10000', 'yanping-5000']);
  assert.ok(ids('中央').includes('central-116'));
  assert.deepEqual(ids('麥寮'), ['mailiao-yearly']);
  for (const q of ['高雄', '新竹縣', '台東縣卑南鄉']) {
    const r = lookupHandouts(q, now);
    assert.equal(r.rows.length, 0, q);
    assert.match(r.note, /查不到不代表沒有，也不代表訊息是真的/);
  }
  assert.ok(lookupHandouts('', now).rows.length >= 8);
});
test('線上更新的發放資料會套用到判斷；清掉後回到內建版本', () => {
  const open = structuredClone(HANDOUTS);
  Object.assign(open.items.find((x) => x.id === 'central-116'), { status: 'open', site: '10000.gov.tw' });
  setHandouts(open);
  try {
    assert.equal(detectHandout('普發現金1萬元登記').item.site, '10000.gov.tw');
    assert.equal(assessMessage('普發現金1萬元登記 https://10000.gov.tw/', ctx, { now }).overall, null);
    assert.equal(assessMessage('普發現金1萬元 請立即登記 https://10000gov.net/', ctx, { now }).overall, 'danger');
  } finally { setHandouts(null); }
  assert.equal(detectHandout('普發現金1萬元登記').item.site, null);
});
test('共用網站（Google 表單、短網址）只針對那一份，不連累整個網站', () => {
  const a = 'https://docs.google.com/forms/d/e/1FAIpQLSfake0123456789abcdef/viewform';
  assert.equal(sharedKey(a), sharedKey(a.replace('/d/e/', '/u/0/d/e/').replace('viewform', 'formResponse')));
  assert.notEqual(sharedKey(a), sharedKey('https://docs.google.com/document/d/1MyOwnWorkDoc0123456789/edit'));
  assert.ok(sharedKey('https://reurl.cc/abc') && sharedKey('https://subsidy1.carrd.co/'));
  assert.equal(sharedKey('https://hualien20000.com/'), null);
});
