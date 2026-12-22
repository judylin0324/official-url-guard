// 「政府發錢」發放現況的線上更新：從專案網站下載 handouts.json。
// 這份資料只用來顯示說明與提高警覺，永遠不會讓任何網站變成官方；下載的內容仍要通過以下檢查，否則沿用內建版本：
//   1. 格式、日期、狀態都正確，筆數與字數在合理範圍
//   2. 官方網站與出處：site、officeSite 只能是 .gov.tw／.gov.taipei；其他出處只能是 https
//   3. 不能比內建版本舊
export const HANDOUTS_FORMAT = 1;
const isGovHost = (host) => typeof host === 'string' && /^(?:[a-z0-9-]+\.)*(?:[a-z0-9-]+\.gov\.tw|gov\.taipei)$/.test(host);
const isDay = (x) => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(Date.parse(x));
const plainText = (x, max) => typeof x === 'string' && x.length > 0 && x.length <= max && !/[<>]/.test(x);

export function exportHandouts(data, generatedAt = new Date().toISOString()) {
  return { format: HANDOUTS_FORMAT, generatedAt, asOf: data.asOf, items: data.items };
}

/** @returns {{ ok: boolean, error?: string, data?: { asOf: string, items: object[] } }} */
export function validateHandouts(remote, bundled, now = Date.now()) {
  const fail = (error) => ({ ok: false, error });
  if (!remote || remote.format !== HANDOUTS_FORMAT || !Array.isArray(remote.items)) return fail('格式不符');
  if (!isDay(remote.asOf) || remote.asOf < bundled.asOf) return fail('資料比內建版本舊');
  const made = Date.parse(remote.generatedAt);
  if (!(made <= now + 86400000)) return fail('產生時間不正確');
  if (!remote.items.length || remote.items.length > 100) return fail(`筆數不合理（${remote.items.length}）`);
  const items = [];
  const ids = new Set();
  for (const x of remote.items) {
    if (!x || !/^[a-z0-9-]{3,60}$/.test(x.id || '') || ids.has(x.id)) return fail('代號不正確');
    ids.add(x.id);
    const bad = (what) => fail(`「${x.id}」${what}不正確`);
    if (!['central', 'local'].includes(x.scope)) return bad('範圍');
    if (!['planned', 'announced', 'open', 'closed', 'yearly', 'void'].includes(x.status)) return bad('狀態');
    if (!plainText(x.place, 20) || !plainText(x.title, 60) || !plainText(x.issuer, 40) || !plainText(x.office, 40)) return bad('名稱');
    if (x.county !== undefined && !plainText(x.county, 10)) return bad('縣市');
    if (!plainText(x.when, 200) || !plainText(x.how, 300)) return bad('說明');
    if (x.amount !== null && !(Number.isInteger(x.amount) && x.amount > 0 && x.amount <= 200000)) return bad('金額');
    if (!isGovHost(x.officeSite) || (x.site !== null && !isGovHost(x.site))) return bad('官方網域');
    if ((x.notBefore !== undefined && !isDay(x.notBefore)) || (x.closes !== undefined && !isDay(x.closes))) return bad('日期');
    if (x.notBefore && x.closes && x.notBefore > x.closes) return bad('日期順序');
    if (!Array.isArray(x.sources) || !x.sources.length || x.sources.length > 5 || !x.sources.every((s) => /^https:\/\/[^\s<>"']{4,300}$/.test(s))) return bad('出處');
    const o = {};
    for (const k of ['id', 'scope', 'place', 'county', 'issuer', 'office', 'officeSite', 'title', 'amount', 'status', 'site', 'notBefore', 'closes', 'when', 'how']) if (x[k] !== undefined) o[k] = x[k];
    o.confirmed = x.confirmed === true;
    o.sources = [...x.sources];
    items.push(o);
  }
  if (!items.some((x) => x.scope === 'central')) return fail('缺少中央的資料');
  return { ok: true, data: { asOf: remote.asOf, items } };
}
