// 每日涉詐清單彙整（tools/feed-core.mjs）與清單來源設定
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { mergeSource, buildFeed, problemReport, LEGACY_MAX } from '../tools/feed-core.mjs';
import { LIST_SOURCES, FEED } from '../src/data/list-sources.js';
import { parseDomainList, sanitizeDomains, KNOWN_GOOD, dropCovered } from '../src/lib/blocklist.js';
import { buildContext, assessUrl, isProtectedDomain } from '../src/lib/checker.js';

const SRC = { id: 'x', name: '測試來源' };
const NOW = '2026-11-12T00:00:00.000Z';
const many = (n, tag = 'a') => Array.from({ length: n }, (_, i) => `${tag}${i}.example-scam.top`);

test('清單彙整：下載成功就採用新資料並排序去重', () => {
  const m = mergeSource(SRC, many(100), { ok: true, domains: ['b.top', 'a.top', 'a.top'] .concat(many(120)) }, '2026-11-11T00:00:00.000Z', NOW);
  assert.equal(m.problem, null);
  assert.equal(m.status.ok, true);
  assert.equal(m.status.count, 122);
  assert.equal(m.status.lastOkAt, NOW);
  assert.deepEqual(m.domains.slice(0, 2), ['a.top', 'a0.example-scam.top']);
});

test('清單彙整：下載失敗、找不到網域、筆數驟降 → 沿用上次資料並回報問題', () => {
  const prev = many(1000);
  const failed = mergeSource(SRC, prev, { ok: false, error: 'HTTP 404' }, '2026-11-10T00:00:00.000Z', NOW);
  assert.equal(failed.domains, prev);
  assert.equal(failed.status.carried, true);
  assert.equal(failed.status.lastOkAt, '2026-11-10T00:00:00.000Z');
  assert.match(failed.problem, /下載失敗：HTTP 404（沿用上次的 1000 筆，2026-11-10）/);
  assert.match(mergeSource(SRC, prev, { ok: true, domains: [] }, null, NOW).problem, /找不到網域/);
  const dropped = mergeSource(SRC, prev, { ok: true, domains: many(600) }, null, NOW);
  assert.equal(dropped.domains.length, 1000);
  assert.match(dropped.problem, /筆數從 1000 驟降到 600/);
  // 少一成屬於正常波動（來源下架了舊網域）
  assert.equal(mergeSource(SRC, prev, { ok: true, domains: many(900) }, null, NOW).problem, null);
  // 第一次執行沒有舊資料可沿用
  const first = mergeSource(SRC, [], { ok: false, error: '連線逾時' }, null, NOW);
  assert.equal(first.status.carried, false);
  assert.match(first.problem, /沒有可沿用的資料/);
});

test('清單彙整：合併後剔除官方與政府網域', () => {
  const ctx = buildContext();
  const { domains, removed } = buildFeed(
    [{ domains: ['scam-b.top', 'google.com', 'scam-a.top'] }, { domains: ['scam-a.top', 'mvdis.gov.tw'] }],
    (d) => sanitizeDomains(d, ctx),
  );
  assert.deepEqual(domains, ['scam-a.top', 'scam-b.top']);
  assert.deepEqual(removed, ['google.com', 'mvdis.gov.tw']);
});

test('清單彙整：第一次下載就拿到錯誤頁（筆數太少）→ 不採用', () => {
  const src = { ...SRC, minCount: 1000 };
  const m = mergeSource(src, [], { ok: true, domains: many(3) }, null, NOW);
  assert.equal(m.domains.length, 0);
  assert.match(m.problem, /筆數太少（3）（沒有可沿用的資料）/);
  assert.equal(mergeSource(src, [], { ok: true, domains: many(1000) }, null, NOW).problem, null);
});

test('警政署「遭停止解析涉詐網站」CSV：只取網域欄，去掉每月重複的', () => {
  const csv = '\uFEFF民國年月,網域,網站性質,法律依據,聲請單位\r\n'
    + '11501,fake-bank-a.example-scam.top,金融保險,詐欺犯罪危害防制條例,刑事警察局詐欺犯罪防制中心\r\n'
    + '11502,WWW.Fake-Shop-B.top,電子商務,詐欺犯罪危害防制條例,刑事警察局詐欺犯罪防制中心\r\n'
    + '11503,fake-shop-b.top,電子商務,詐欺犯罪危害防制條例,刑事警察局詐欺犯罪防制中心\r\n'
    + '11503,?fake-c.top,資訊服務,詐欺犯罪危害防制條例,刑事警察局詐欺犯罪防制中心\r\n';
  assert.deepEqual(parseDomainList(csv), ['fake-bank-a.example-scam.top', 'fake-shop-b.top']);
});

test('清單淨化：很多人共用的服務不整個擋掉，但冒用者自己的網址照擋', () => {
  const { kept, removed } = sanitizeDomains(['app.brevo.com', 'amazonaws.com', 'scam-x.s3.ap-east-1.amazonaws.com', 'com.tw', 'app-brevo.top'], buildContext());
  assert.deepEqual(removed, ['app.brevo.com', 'amazonaws.com', 'com.tw']);
  assert.deepEqual(kept, ['scam-x.s3.ap-east-1.amazonaws.com', 'app-brevo.top']);
});

test('清單淨化：被冒用的正牌網站不整站擋掉，仿冒的和底下另外列入的子網域照擋', () => {
  const good = ['sgx.com', 'gmo.com', 'mql5.com', 'ccaiplatform.com', 'colorstw.com'];
  const bad = ['sgx-com.top', 'gmo-com.top', 'mql5.vip', 'colorstw.shop', 'fake-login.ccaiplatform.com'];
  const { kept, removed } = sanitizeDomains([...good, ...bad], buildContext());
  assert.deepEqual(removed, good);
  assert.deepEqual(kept, bad);
});

test('清單淨化：官方網域的每一層上層都受保護，拼法相近的不受保護', () => {
  const ctx = buildContext();
  for (const d of ctx.officialDomains.keys()) {
    for (let p = d.slice(d.indexOf('.') + 1); p.includes('.'); p = p.slice(p.indexOf('.') + 1)) assert.equal(isProtectedDomain(p, ctx), true, p);
  }
  assert.equal(isProtectedDomain('not-official-parent.top', ctx), false);
});

test('清單彙整：上層已列入的子網域不重複列，擋到的網站不變', () => {
  const all = ['a.top', 'x.a.top', 'y.x.a.top', 'xa.top', 'b.c.top', '10.1.2.3', 'amazonaws.com', 's.s3.ap-east-1.amazonaws.com'];
  const { domains, covered } = buildFeed([{ domains: all }], (d) => sanitizeDomains(d, buildContext()));
  // amazonaws.com 先被剔除，底下的詐騙空間才不會跟著漏掉
  assert.deepEqual(domains, ['10.1.2.3', 'a.top', 'b.c.top', 's.s3.ap-east-1.amazonaws.com', 'xa.top']);
  assert.equal(covered, 2);
  const before = buildContext({ blocklist: sanitizeDomains(all, buildContext()).kept }), after = buildContext({ blocklist: domains });
  for (const d of [...all, 'z.y.x.a.top', 'c.top']) assert.equal(assessUrl('https://' + d + '/', after).level, assessUrl('https://' + d + '/', before).level, d);
  assert.equal(assessUrl('https://z.y.x.a.top/', after).level, 'danger');
  assert.deepEqual(dropCovered(['1.2.3.4', '3.4.top']), ['1.2.3.4', '3.4.top']);
});

test('清單彙整：問題報告列出每個來源的狀態', () => {
  const text = problemReport(['測試來源：下載失敗'], { generatedAt: NOW, count: 5, sources: [{ name: '測試來源', ok: false, carried: true, count: 5, previous: 5, lastOkAt: '2026-11-10T00:00:00.000Z' }] });
  assert.match(text, /發現 1 個問題/);
  assert.match(text, /\| 測試來源 \| 沿用舊資料 \| 5 \| 5 \| 2026-11-10 \|/);
});

test('清單來源設定：彙整清單指向專案網站；內政部的來源用新主機並放進彙整', () => {
  assert.match(FEED.url, /^https:\/\/judylin0324\.github\.io\/official-url-guard\/blocklist-full\.txt$/);
  assert.ok(LIST_SOURCES.some((s) => s.inFeed));
  assert.equal(new Set(LIST_SOURCES.map((s) => s.id)).size, LIST_SOURCES.length);
  for (const id of ['moi165', 'npa165']) {
    const s = LIST_SOURCES.find((x) => x.id === id);
    // data.moi.gov.tw 2027-01 起連線逾時；原始檔有 12 MB，不能讓每台電腦每天各自下載
    assert.equal(new URL(s.url).hostname, 'opdadm.moi.gov.tw');
    assert.equal(s.inFeed, true);
  }
  assert.equal(LIST_SOURCES.find((x) => x.id === 'npa165').fullOnly, true, '超過十萬筆，不能放進給舊版的 blocklist.txt');
  for (const s of LIST_SOURCES) assert.ok(s.id && s.name && /^https:\/\//.test(s.url) && /^https:\/\//.test(s.page), s.id);
});

test('已提交的彙整清單：格式正確、筆數合理、不含官方網域', () => {
  // KNOWN_GOOD 剛加入的網域要等下一次每日彙整才會從清單拿掉，這段期間不算錯；官方網域一個都不能有
  const wrong = (list) => sanitizeDomains(list, buildContext()).removed.filter((d) => !KNOWN_GOOD.has(d));
  const meta = JSON.parse(readFileSync(new URL('../feed/meta.json', import.meta.url), 'utf8'));
  const domains = parseDomainList(readFileSync(new URL('../feed/blocklist.txt', import.meta.url), 'utf8'));
  assert.equal(domains.length, meta.count);
  assert.ok(domains.length <= LEGACY_MAX, `${domains.length} 筆：v0.11.0 以前的擴充功能收不下，會整個更新失敗`);
  const fullFile = new URL('../feed/blocklist-full.txt', import.meta.url); // 第一次執行每日彙整後才有
  if (existsSync(fullFile)) {
    const full = parseDomainList(readFileSync(fullFile, 'utf8'));
    assert.equal(full.length, meta.fullCount);
    assert.ok(full.length >= domains.length);
    assert.deepEqual(wrong(full), []);
  }
  assert.ok(domains.length >= FEED.minCount, `只有 ${domains.length} 筆`);
  assert.deepEqual(wrong(domains), []);
  assert.ok(!Number.isNaN(Date.parse(meta.generatedAt)));
});
