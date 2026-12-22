// 警告頁擋下的是哪個網址。兩種來源：導航攔截（網址有編碼）與名單硬擋（網址原樣接在 url= 後面，本身可能有 & 和 #）
/** @param {string} pageUrl 警告頁的完整網址 */
export function warningTarget(pageUrl) {
  const query = String(pageUrl).replace(/^[^?]*/, '');
  const m = query.match(/[?&]url=(.*)$/s);
  if (!m) return '';
  if (/^\?src=list&/.test(query)) return m[1];
  const raw = m[1].replace(/#.*$/s, '');
  try { return decodeURIComponent(raw); } catch { return raw; }
}
