// 解析 165 涉詐網域清單（政府資料開放平臺「165反詐騙諮詢專線_遭停止解析涉詐網站」CSV），
// 也接受一行一個網域的純文字。
import { normalizeDomain, findDomainInSet } from './domain.js';
import { normalizeLineId, isProtectedDomain } from './checker.js';

function parseCsvRows(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

/** 回傳去重後的網域陣列 */
export function parseDomainList(text) {
  const clean = String(text || '').replace(/^﻿/, '');
  const rows = parseCsvRows(clean);
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = header.findIndex((h) => /網域|網址|domain|url|網站/.test(h) && !/名稱|性質|name/.test(h));
  const out = new Set();
  const dataRows = col >= 0 ? rows.slice(1) : rows;
  for (const r of dataRows) {
    const cells = col >= 0 ? [r[col]] : r;
    for (const c of cells) {
      // 一格可能塞了多個網址
      for (const piece of String(c || '').split(/[\s、;；|]+/)) {
        // 「1.5」這類數字會被瀏覽器當成 IP，只接受含英文字母的網域或完整的 IPv4
        if (!/[a-z\u00c0-\uffff]/i.test(piece) && !/^\d{1,3}(\.\d{1,3}){3}$/.test(piece.trim())) continue;
        const d = normalizeDomain(piece);
        if (d && d.includes('.')) out.add(d);
      }
    }
  }
  return [...out];
}

/** 解析 165「詐騙 LINE ID」清單（CSV 或一行一個） */
export function parseLineIdList(text) {
  const rows = parseCsvRows(String(text || '').replace(/^\uFEFF/, ''));
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = header.findIndex((h) => /line|帳號|id/.test(h) && !/日期|時間|件數|name|名稱/.test(h));
  const out = new Set();
  for (const r of col >= 0 ? rows.slice(1) : rows) {
    for (const c of col >= 0 ? [r[col]] : r) {
      const id = normalizeLineId(String(c || '').replace(/^.*line\.me\/(?:R\/)?ti\/p\//i, ''));
      // 純數字多半是日期或件數，不是 LINE ID
      if (id && !/^\d+$/.test(id)) out.add(id);
    }
  }
  return [...out];
}

// 公開清單曾經整個列入、但其實是正牌網站或很多人共用的服務，整個擋掉會誤傷其他人。
// 常見原因：詐騙集團冒用某個名稱，通報時把被冒用的正牌網址也列進去。
// 只放查證過的，並寫明是誰、哪份清單；官方網站清單（official-sites.js）裡的不用放這裡，isProtectedDomain 會處理。
// 這裡只是不再整站擋掉，其他檢查照常；底下另外列入的子網域也照擋。
export const KNOWN_GOOD = new Set([
  'app.brevo.com', // Brevo 電子報平台的登入頁（資料集 176455，民國 115 年 11 月）
  'sgx.com', // 新加坡交易所（165 假投資清單，通報名稱「SGX」）
  'gmo.com', // 美國資產管理公司 GMO LLC（165 假投資清單，通報名稱是另一家公司「GMO Internet Group」）
  'mql5.com', // MetaTrader 軟體公司 MetaQuotes 的社群網站（165 假投資清單，通報名稱「ATFX（TFX）」）
  'ccaiplatform.com', // Google Cloud 客服平台，各公司的客戶網址共用（TWNIC 清單）
  'colorstw.com', // 巧樂施企業的窗簾店，日本友安製作所的台灣分公司（資料集 176455，民國 115 年 4 月）
]);

/** 剔除官方、政府網域、共用服務與無效項目，回傳 { kept, removed }。上限是為了不超過擴充功能 10 MB 的儲存空間 */
export function sanitizeDomains(domains, ctx, max = 400000) {
  const kept = [], removed = [];
  for (const d of new Set(domains)) {
    if (KNOWN_GOOD.has(d) || isProtectedDomain(d, ctx)) removed.push(d);
    else kept.push(d);
    if (kept.length >= max) break;
  }
  return { kept, removed };
}

/**
 * 拿掉上層網域已經在清單裡的子網域（有 a.top 就不用再列 x.a.top）。比對時本來就會往上層找，擋到的網站完全一樣。
 * 一定要在淨化之後做：上層可能是會被剔除的共用網域（amazonaws.com），先精簡會連底下的詐騙網站一起漏掉。
 */
export function dropCovered(domains) {
  const all = new Set(domains);
  return domains.filter((d) => /^[\d.]+$/.test(d) || !findDomainInSet(d.slice(d.indexOf('.') + 1), all));
}
