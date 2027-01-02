// 背景服務：攔截高風險網址、更新工具列徽章、處理通報與清單更新
import { isPlainShop } from './lib/verdict.js';
import { buildContext, assessUrl, assessPage, assessMessage, sharedKey } from './lib/checker.js';
import { setHandouts, lookupHandouts } from './lib/handout.js';
import { HANDOUTS } from './data/handouts.js';
import { validateHandouts } from './lib/remote-handouts.js';
import { GATEWAY_HOSTS, ACS_HOSTS } from './data/payment-data.js';
import { parseHost, normalizeDomain, isIp } from './lib/domain.js';
import { parseDomainList, sanitizeDomains } from './lib/blocklist.js';
import { OFFICIAL_SITES, OFFICIAL_ASOF } from './data/official-sites.js';
import { LIST_SOURCES, FEED } from './data/list-sources.js';
import { issueUrl, PROJECT } from './data/project.js';
import { warningTarget } from './lib/warning-target.js';
import './adapters/message-sites.js'; // 放在 globalThis：OUG_findMessageSite
import { validateRemoteOfficial } from './lib/remote-official.js';
import { decodeQr } from './lib/qr.js';
import { dhash, matchLogo, validateLogoDb } from './lib/image-hash.js';
import { LOGO_HASHES } from './data/logo-hashes.js';
import './content/hidden-links.js'; // 設定 globalThis.OUG_hiddenLinks（找出程式碼裡藏的網址）

const DEFAULT_REPORT_URL = 'https://fraudbuster.digiat.org.tw/accessibility/index';
const DEFAULT_SETTINGS = {
  blockDanger: true, // 高風險網址先顯示警告頁
  pageGuard: true, // 網頁要你付款／轉帳／輸入驗證碼，但網址不對時，跳出全頁警告
  showBanner: true, // 可疑網站顯示提示列
  markLinks: true, // 標示網頁中的可疑連結
  rdap: false, // 自動查詢網域註冊日期（會把網域名稱送到 rdap.org）；關閉時仍可在警告畫面按按鈕查詢
  reportUrl: DEFAULT_REPORT_URL,
  reportScreenshot: true, // 一鍵通報時，把目前網頁截圖存到下載資料夾當證據
  aiAssist: true, // 電腦上已有 Chrome 內建 AI 模型時，用它判讀頁面自稱的機構（在本機執行，不會上傳）
  autoUpdateLists: true, // 每天從公開來源更新涉詐網域清單（只下載清單，不傳送任何瀏覽資料）
  remoteOfficial: true, // 每天從專案網站更新官方網站清單（通過安全檢查才採用）
  feedUrl: '', // 額外的清單下載網址（選填）
};


const ALLOW_MINUTES = 30;

// ───────── 狀態（服務可能隨時被瀏覽器休眠，所以都從 storage 重建）─────────
let statePromise = null;

async function loadState() {
  const data = await chrome.storage.local.get(['settings', 'userTrusted', 'userBlocked', 'blocklist165', 'blocklistManual', 'lineIds165', 'rdapCache', 'officialRemote', 'handoutsRemote']);
  const settings = { ...DEFAULT_SETTINGS, ...(data.settings || {}) };
  const remote = data.officialRemote;
  // 線上清單比內建的舊（剛更新擴充功能），或超過 45 天沒有更新成功：用內建的
  const useRemote = settings.remoteOfficial && remote && Array.isArray(remote.sites) && remote.sites.length
    && Date.parse(remote.generatedAt) >= Date.parse(OFFICIAL_ASOF) && Date.now() - (remote.fetchedAt || 0) < 45 * 86400000;
  const hand = data.handoutsRemote;
  setHandouts(settings.remoteOfficial && hand && hand.asOf >= HANDOUTS.asOf ? hand : null);
  const ctx = buildContext({
    confirmed: new Set(OFFICIAL_SITES.flatMap((s) => s.domains)),
    sites: useRemote ? remote.sites : OFFICIAL_SITES,
    userTrusted: data.userTrusted || [],
    userBlocked: data.userBlocked || [],
    // 自動更新的清單與手動匯入的清單分開存，自動更新不會蓋掉手動匯入
    blocklist: [...((data.blocklist165 && data.blocklist165.domains) || []), ...((data.blocklistManual && data.blocklistManual.domains) || [])],
    lineIds: (data.lineIds165 && data.lineIds165.ids) || [],
  });
  return { settings, ctx, rdapCache: data.rdapCache || {}, blocklistInfo: data.blocklist165 || null, lineIdInfo: data.lineIds165 || null, officialInfo: useRemote ? remote : null };
}

function getState() {
  if (!statePromise) statePromise = loadState();
  return statePromise;
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  const keys = Object.keys(changes);
  if (keys.some((k) => ['settings', 'userTrusted', 'userBlocked', 'blocklist165', 'blocklistManual', 'lineIds165', 'rdapCache', 'officialRemote', 'handoutsRemote'].includes(k))) statePromise = null;
  if (keys.some((k) => ['settings', 'userBlocked', 'userTrusted', 'blocklist165', 'blocklistManual'].includes(k))) scheduleSync();
  // 在設定頁改了名單：受影響的網站，舊的判斷結果要丟掉
  for (const k of ['userTrusted', 'userBlocked']) {
    if (!changes[k]) continue;
    const a = changes[k].oldValue || [], b = changes[k].newValue || [];
    forgetVerdicts([...a.filter((x) => !b.includes(x)), ...b.filter((x) => !a.includes(x))]).catch(() => {});
  }
});

// ───────── 已知詐騙網域：用 declarativeNetRequest 在「送出請求前」就導到警告頁 ─────────
// 165 清單與自訂封鎖清單上的網址，連一個封包都不會送到詐騙網站。其他高風險網址則由下方的導航攔截處理。
const DNR_CHUNK = 2000;
let syncTimer = null;
function scheduleSync() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => { syncBlockRules().catch((e) => console.warn('同步攔截規則失敗', e)); }, 300);
}

let dnrRuleCount = null; // null＝尚未確認
let dnrExcluded = null; // 上次同步時放行的網域（null＝服務剛醒來，還不知道）
// 規則可以寫 IPv4，不能寫 IPv6
const dnrHost = (d) => !isIp(d) || /^\d{1,3}(\.\d{1,3}){3}$/.test(d);
/** 這個網站是不是真的會被 declarativeNetRequest 擋下（放行過的、IPv6 都不會） */
async function dnrCovers(host) {
  if (!dnrHost(host) || !(await dnrActive())) return false;
  if (!dnrExcluded) {
    const rules = await chrome.declarativeNetRequest.getDynamicRules();
    dnrExcluded = new Set((rules[0] && rules[0].condition.excludedRequestDomains) || []);
  }
  for (let h = host; h; h = h.includes('.') ? h.slice(h.indexOf('.') + 1) : '') if (dnrExcluded.has(h)) return false;
  return true;
}
async function dnrActive() {
  if (dnrRuleCount === null) dnrRuleCount = (await chrome.declarativeNetRequest.getDynamicRules()).length;
  return dnrRuleCount > 0;
}

// 同一時間只跑一次，依呼叫順序排隊。
// 之前兩次同步可能交錯：較早開始、讀到舊清單的那一次反而較晚寫入規則，把剛加入的「信任」蓋掉，
// 使用者按下「加入信任」後又被導回警告頁。排隊後，每一次都在前一次完成後才讀取最新狀態。
let syncChain = Promise.resolve();
function syncBlockRules() {
  const run = syncChain.then(doSyncBlockRules, doSyncBlockRules);
  syncChain = run.catch(() => {});
  return run;
}

async function doSyncBlockRules() {
  statePromise = null; // 確保用的是剛寫入的清單
  const st = await getState();
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const domains = st.settings.blockDanger
    ? [...new Set([...st.ctx.blocklist, ...st.ctx.userBlocked])].filter((d) => d && dnrHost(d))
    : [];
  // 使用者選擇「仍要前往」或「加入信任」的網域不攔截
  const allowed = [...new Set([...Object.keys(await getAllowed()), ...st.ctx.userTrusted])].filter((d) => d && dnrHost(d));
  const addRules = [];
  for (let i = 0; i < domains.length; i += DNR_CHUNK) {
    addRules.push({
      id: 1000 + i / DNR_CHUNK,
      priority: 1,
      action: {
        type: 'redirect',
        redirect: { regexSubstitution: chrome.runtime.getURL('src/pages/warning.html') + '?src=list&url=\\0' },
      },
      condition: {
        regexFilter: '^https?://.*',
        requestDomains: domains.slice(i, i + DNR_CHUNK),
        ...(allowed.length ? { excludedRequestDomains: allowed } : {}),
        resourceTypes: ['main_frame'],
      },
    });
  }
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: existing.map((r) => r.id), addRules });
  dnrRuleCount = addRules.length;
  dnrExcluded = new Set(allowed);
  return addRules.length;
}

async function getAllowed() {
  const { allowedHosts = {} } = await chrome.storage.session.get('allowedHosts');
  const now = Date.now();
  for (const [h, exp] of Object.entries(allowedHosts)) if (exp < now) delete allowedHosts[h];
  return allowedHosts;
}

async function isAllowed(host) {
  const allowed = await getAllowed();
  return Boolean(allowed[host]);
}

async function allowHost(host) {
  const allowed = await getAllowed();
  allowed[host] = Date.now() + ALLOW_MINUTES * 60 * 1000;
  await chrome.storage.session.set({ allowedHosts: allowed });
  await syncBlockRules();
  chrome.alarms.create('allowExpired', { delayInMinutes: ALLOW_MINUTES + 0.5 }); // 時間到就恢復攔截
}

// ───────── 判斷 ─────────
/** 免費架站平台上的網站（○○.wixsite.com）：可以單獨擋住，但不能設成「不要檢查」 */
function onPlatform(url) {
  try { return Boolean(parseHost(new URL(url).hostname).platform); } catch { return false; }
}

async function assess(url) {
  const st = await getState();
  let age;
  try {
    const reg = parseHost(new URL(url).hostname).registrable;
    const cached = st.rdapCache[reg];
    if (cached && cached.created) age = ageDays(cached.created);
  } catch { /* 無效網址 */ }
  const v = assessUrl(url, st.ctx, { domainAgeDays: age });
  v.shared = Boolean(sharedKey(url)); // 很多人共用的網站：不能整個不檢查，也不能整個擋住
  v.noTrust = v.shared || onPlatform(url);
  // 來自詐騙信的連結：單看網址可能看不出問題（yarlgs.com），但信件內容已經判定是詐騙
  if (!['official', 'gov', 'trusted', 'skip', 'invalid', 'danger'].includes(v.level)) {
    const hit = await mailContextHit(v.host, url);
    if (hit) {
      return {
        ...v, level: 'danger', score: Math.max(v.score, 90), source: 'mail', impersonating: hit.impersonating || v.impersonating,
        reasons: [{ text: `這個連結來自一封被判定為詐騙的信件：${hit.reason}`, weight: 90 }, ...v.reasons.filter((r) => r.weight > 0)],
      };
    }
  }
  return v;
}

// ───────── 詐騙信裡的連結：記住 2 小時，點了一樣攔截 ─────────
const MAIL_CONTEXT_MS = 2 * 60 * 60 * 1000;
async function mailContextHit(host, url) {
  const hit = host ? await findMailContext(host, url) : null;
  return hit && !(await isKnownShop(host)) ? hit : null; // 認得的店寄來的訂單信，不能因為提到銀行就把店擋住
}
async function findMailContext(host, url) {
  const { mailContext = {} } = await chrome.storage.session.get('mailContext');
  // Google 表單、短網址這類共用網站只比對「那一份」，不能連使用者自己的文件一起擋
  const shared = url && sharedKey(url);
  if (shared) { const e = mailContext[shared]; return e && e.until > Date.now() ? e : null; }
  let h = host;
  while (h && h.includes('.')) {
    const e = mailContext[h];
    if (e && e.until > Date.now()) return e;
    h = h.slice(h.indexOf('.') + 1);
  }
  return null;
}
async function rememberMailContext(items) {
  const { mailContext = {} } = await chrome.storage.session.get('mailContext');
  const now = Date.now();
  for (const [h, e] of Object.entries(mailContext)) if (e.until < now) delete mailContext[h];
  for (const v of items) {
    if (v.level !== 'danger' || !v.host || (await isKnownShop(v.host))) continue;
    const top = v.reasons.find((r) => r.weight > 0);
    mailContext[sharedKey(v.url) || v.host] = { reason: top ? top.text : '信件內容可疑', impersonating: v.impersonating || null, until: now + MAIL_CONTEXT_MS };
  }
  await chrome.storage.session.set({ mailContext });
}

// ───────── 使用者說「我認得這個網站」的網站 ─────────
/** www.shop.tw 和 shop.tw 是同一家店 */
const shopKey = (host) => String(host || '').toLowerCase().replace(/^www\./, '');
async function isKnownShop(host) {
  const { knownShops = [] } = await chrome.storage.local.get('knownShops');
  return knownShops.some((x) => shopKey(x) === shopKey(host));
}
const isMild = (v) => Boolean(v && (v.plainShop || v.level === 'unknown'));

const RDAP_URL = 'https://rdap.org/domain/';
const ageDays = (created) => Math.max(0, Math.floor((Date.now() - Date.parse(created)) / 86400000));

/** 查網域註冊日期。force＝使用者按了「查註冊日期」（不受自動查詢設定限制） */
async function domainAge(url, { force = false } = {}) {
  const st = await getState();
  let p;
  try { p = parseHost(new URL(url).hostname); } catch { return { status: 'invalid' }; }
  if (!p.registrable || p.isIp) return { status: 'unsupported' };
  if (p.platform) return { status: 'unsupported', domain: p.registrable };
  const cached = st.rdapCache[p.registrable];
  // 註冊日期不會變，查到就一直用；查不到的，手動查詢時隔一天可以再試
  if (cached && (cached.created || !force || Date.now() - cached.at < 86400000)) {
    return { domain: p.registrable, created: cached.created, days: cached.created ? ageDays(cached.created) : null, status: cached.created ? 'ok' : 'notfound', cached: true, fresh: false };
  }
  if (!force && !st.settings.rdap) return null;
  let created = null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetch(RDAP_URL + encodeURIComponent(p.registrable), { signal: ctrl.signal, headers: { accept: 'application/rdap+json, application/json' } });
    clearTimeout(timer);
    if (res.ok) {
      const json = await res.json();
      const ev = (json.events || []).find((e) => e.eventAction === 'registration');
      created = ev && !Number.isNaN(Date.parse(ev.eventDate)) ? ev.eventDate : null;
    }
  } catch { /* 查不到就算了 */ }
  const { rdapCache = {} } = await chrome.storage.local.get('rdapCache');
  rdapCache[p.registrable] = { created, at: Date.now() };
  const keys = Object.keys(rdapCache);
  if (keys.length > 500) keys.sort((a, b) => rdapCache[a].at - rdapCache[b].at).slice(0, keys.length - 500).forEach((k) => delete rdapCache[k]);
  await chrome.storage.local.set({ rdapCache });
  return { domain: p.registrable, created, days: created ? ageDays(created) : null, status: created ? 'ok' : 'notfound', fresh: true };
}

async function lookupDomainAge(url) {
  const r = await domainAge(url);
  return Boolean(r && r.fresh && r.created);
}

// ───────── 徽章 ─────────
const BADGE = {
  official: { text: '✓', color: '#1a7f37', label: '這是官方網站' },
  gov: { text: '✓', color: '#1a7f37', label: '這是政府或學校的網站' },
  trusted: { text: '–', color: '#6e7781', label: '你設定過不要檢查這個網站' },
  platform: { text: '!', color: '#b45309', label: '這一頁誰都能做，不是官方網頁' },
  caution: { text: '!', color: '#d97706', label: '小心，有可疑的地方' },
  danger: { text: '✕', color: '#cf222e', label: '這很可能是詐騙網站' },
  unknown: { text: '', color: '#6e7781', label: '我們不認識這個網站（不代表有問題，也不代表安全）' },
};

/** 使用者說過「我認得這個網站」的不再亮燈；一般小店的說法要和網頁上的提醒一致，不能一邊說可疑、一邊說不代表詐騙 */
function badgeFor(v) {
  if (v && v.known) return { text: '', color: '#6e7781', label: '這是你認得的網站，付款時不再提醒' };
  if (v && v.plainShop) return { ...BADGE.caution, label: '我們不認識這個網站，不代表是詐騙' };
  if (v && v.userBlocked) return { ...BADGE.danger, label: '你設定過要擋住這個網站' };
  return BADGE[v && v.level] || { text: '', color: '#6e7781', label: '' };
}

/**
 * 信箱、通訊軟體的網頁：網站是真的，但裡面的信和訊息是別人寄來的。
 * 不能亮綠色 ✓，不然看到詐騙信的人會以為「檢查過了，沒問題」。
 */
function messageSiteOf(v) {
  if (!v || !['official', 'gov'].includes(v.level)) return null;
  try { const u = new URL(v.url); return globalThis.OUG_findMessageSite(u.hostname, u.pathname); } catch { return null; }
}
async function messageBadge(tabId, site) {
  const key = 'adapter:' + tabId;
  const ad = (await chrome.storage.session.get(key))[key];
  const n = ad && ad.id === site.id ? ad.danger + ad.caution : 0;
  if (n) return { ...(ad.danger ? BADGE.danger : BADGE.caution), label: `這個畫面上有${site.kind === 'mail' ? '信' : '訊息'}${ad.danger ? '很可能是詐騙' : '有可疑的地方'}，先不要照做` };
  return { text: '', color: '#6e7781', label: `${site.name}：網站是真的，但別人${site.kind === 'mail' ? '寄來的信' : '傳來的訊息'}可能是假的` };
}

async function setBadge(tabId, verdict) {
  const site = messageSiteOf(verdict);
  const b = site ? await messageBadge(tabId, site) : badgeFor(verdict);
  try {
    await chrome.action.setBadgeText({ tabId, text: b.text });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: b.color });
    if (chrome.action.setBadgeTextColor) await chrome.action.setBadgeTextColor({ tabId, color: '#ffffff' });
    await chrome.action.setTitle({ tabId, title: verdict && verdict.host ? `官網守門員：${b.label}\n${verdict.displayHost || verdict.host}` : '官網守門員' });
  } catch { /* 分頁已關閉 */ }
}

async function saveVerdict(tabId, verdict) {
  await chrome.storage.session.set({ ['verdict:' + tabId]: verdict });
}

/** 改了「不要檢查／擋住／認得」之後，把各分頁記著的舊結果丟掉，不然工具列視窗會一直顯示改之前的說法 */
// 「已關閉」「已確認」都是先讀再寫：兩件事同時發生時要排隊，不然後寫的會蓋掉先寫的
let sessionChain = Promise.resolve();
function inTurn(fn) {
  const run = sessionChain.then(fn, fn);
  sessionChain = run.catch(() => {});
  return run;
}
const forgetVerdicts = (domains) => inTurn(() => doForgetVerdicts([].concat(domains)));
async function doForgetVerdicts(domains) {
  if (!domains.length) return;
  const all = await chrome.storage.session.get(null);
  const covered = (h) => domains.some((d) => h === d || h.endsWith('.' + d));
  const under = (url) => { try { return covered(new URL(url).hostname.toLowerCase()); } catch { return false; } };
  const keys = Object.keys(all).filter((k) => /^(verdict|hidden):/.test(k) && all[k] && under(all[k].url));
  if (keys.length) await chrome.storage.session.remove(keys);
  const { dismissed = {}, submitOk = {} } = all;
  for (const map of [dismissed, submitOk]) for (const h of Object.keys(map)) if (covered(h)) delete map[h];
  await chrome.storage.session.set({ dismissed, submitOk });
}

async function getVerdict(tabId) {
  const key = 'verdict:' + tabId;
  const data = await chrome.storage.session.get(key);
  return data[key] || null;
}

/** 把「網頁裡藏著通往仿冒網址的跳轉」併進分頁的判斷結果（至少「可疑」） */
async function withHidden(tabId, v) {
  if (!v) return v;
  const key = 'hidden:' + tabId;
  const h = (await chrome.storage.session.get(key))[key];
  if (!h || h.url !== v.url || ['official', 'gov', 'trusted'].includes(v.level)) return v;
  // weak：網域只是出現在伺服器回傳的資料裡（可能是別人貼的內容），列出來但不改變燈號
  const extra = h.items.map((it) => (it.weak
    ? { text: `這個網頁載入的資料裡出現仿冒網址「${it.host}」（${it.reason}）。如果網頁要你前往，點下去時會被攔截。`, weight: 0 }
    : { text: `這個網頁的按鈕或程式會把你帶到「${it.host}」（${it.reason}）。點下去時會被攔截。`, weight: 40 }));
  const strong = extra.some((r) => r.weight > 0);
  return {
    ...v,
    level: !strong || RANK[v.level] >= RANK.caution ? v.level : 'caution',
    score: strong ? Math.max(v.score || 0, 40) : v.score,
    reasons: [...extra, ...(strong ? v.reasons.filter((r) => r.weight > 0) : v.reasons)],
  };
}

const RANK = { skip: 0, invalid: 0, official: 1, gov: 1, trusted: 1, unknown: 2, platform: 3, caution: 4, danger: 5 };

/** 警告頁上的判斷：網頁內容看出來的比單看網址完整，有的話就用它說明原因 */
async function warnVerdict(tabId, url) {
  const v = await assess(url);
  const saved = tabId != null ? await getVerdict(tabId) : null;
  return saved && saved.url === v.url && RANK[saved.level] > RANK[v.level] ? { ...saved, shared: v.shared, noTrust: v.noTrust } : v;
}

// ───────── 導航攔截 ─────────
const recentRedirect = new Map();

function warningUrl(url) {
  return chrome.runtime.getURL('src/pages/warning.html') + '?src=nav&url=' + encodeURIComponent(url);
}

async function guard(tabId, url) {
  if (!/^https?:/i.test(url)) return null;
  const verdict = await assess(url);
  const st = await getState();
  // 清單上的網域已由 declarativeNetRequest 在送出請求前攔下，不重複導向
  if (verdict.source === 'list' && (await dnrCovers(verdict.host))) return verdict;
  if (verdict.level === 'danger' && st.settings.blockDanger && !(await isAllowed(verdict.host))) {
    const last = recentRedirect.get(tabId);
    if (!last || last.url !== url || Date.now() - last.at > 3000) {
      recentRedirect.set(tabId, { url, at: Date.now() });
      try { await chrome.tabs.update(tabId, { url: warningUrl(url) }); } catch { /* 分頁已關閉 */ }
    }
  }
  return verdict;
}

chrome.webNavigation.onBeforeNavigate.addListener((d) => {
  if (d.frameId !== 0 || d.tabId < 0) return;
  guard(d.tabId, d.url);
});

chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  const url = info.url || (info.status === 'loading' ? tab.url : null);
  if (!url) return;
  if (!/^https?:/i.test(url)) {
    const target = url.startsWith(chrome.runtime.getURL('src/pages/warning.html')) ? warningTarget(url) : '';
    const v = target ? await warnVerdict(tabId, target) : null;
    await setBadge(tabId, v && v.level === 'danger' ? v : null);
    return;
  }
  const verdict = await guard(tabId, url);
  if (!verdict) return;
  // 同一頁面若內容腳本已判定更嚴重，就不要蓋掉
  const prev = await getVerdict(tabId);
  if (prev && prev.url === verdict.url && verdict.level !== 'trusted' && RANK[prev.level] > RANK[verdict.level]) return;
  await saveVerdict(tabId, verdict);
  await setBadge(tabId, verdict);
  if (['unknown', 'caution'].includes(verdict.level) && (await lookupDomainAge(url))) {
    const again = await guard(tabId, url);
    if (again && RANK[again.level] > RANK[verdict.level]) {
      await saveVerdict(tabId, again);
      await setBadge(tabId, again);
    }
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.session.remove(['verdict:' + tabId, 'adapter:' + tabId, 'hidden:' + tabId, 'chain:' + tabId]);
  recentRedirect.delete(tabId);
  chains.delete(tabId);
  pendingNav.delete(tabId);
  frameForms.delete(tabId);
});

// ───────── 內嵌框架裡的表單（src/content/frame.js 回報）─────────
const frameForms = new Map(); // tabId → Map(frameId → 框架的欄位與文字)
const hostUnder = (host, list) => list.some((d) => host === d || host.endsWith('.' + d));
/**
 * 金流、銀行 3-D 驗證、官方網站的框架不看。
 * 大小只看絕對值（frame.js 已略過小於 240×120 的）：手機寬度的假表單放在大螢幕上只占一小塊，不能用比例判斷。
 */
async function framesFor(tabId) {
  const out = [];
  for (const f of (frameForms.get(tabId) || new Map()).values()) {
    if (hostUnder(f.host, Object.keys(GATEWAY_HOSTS)) || hostUnder(f.host, ACS_HOSTS)) continue;
    // 只有驗證碼欄位：多半是銀行的刷卡驗證畫面
    if (!Object.entries(f.fields).some(([k, v]) => v && !['otp', 'expiry', 'password', 'contact'].includes(k))) continue;
    if (['official', 'gov', 'trusted'].includes((await assess(f.url)).level)) continue;
    out.push(f);
  }
  return out;
}

// ───────── 來源鏈：這個分頁是從哪裡、經過哪些轉址來的 ─────────
// 只存網站與路徑（查詢參數常帶個人代碼，不存），放在瀏覽器關閉就清除的 session 儲存區，不上傳。
const chains = new Map(); // tabId → [{ url, via }]
const pendingNav = new Map(); // tabId → { start, hops: [] }
const openers = new Map(); // 新分頁 tabId → 開啟它的網頁網址
const CHAIN_MAX = 10;
const isWebUrl = (u) => /^https?:\/\//i.test(u || '');
const chainUrl = (u) => { try { const x = new URL(u); return (x.origin + x.pathname).slice(0, 200); } catch { return ''; } };
async function getChain(tabId) {
  if (chains.has(tabId)) return chains.get(tabId);
  const key = 'chain:' + tabId;
  const data = await chrome.storage.session.get(key);
  const c = Array.isArray(data[key]) ? data[key] : [];
  chains.set(tabId, c);
  return c;
}
function setChain(tabId, entries) {
  const list = entries.filter((e) => e && e.url).slice(-CHAIN_MAX);
  chains.set(tabId, list);
  chrome.storage.session.set({ ['chain:' + tabId]: list }).catch(() => {});
}
chrome.webNavigation.onBeforeNavigate.addListener((d) => {
  if (d.frameId !== 0 || d.tabId < 0) return;
  pendingNav.set(d.tabId, { start: d.url, hops: [] });
});
if (chrome.webRequest && chrome.webRequest.onBeforeRedirect) {
  chrome.webRequest.onBeforeRedirect.addListener((d) => {
    if (d.tabId < 0 || !isWebUrl(d.url)) return;
    const p = pendingNav.get(d.tabId) || { start: d.url, hops: [] };
    if (p.hops.length < CHAIN_MAX) p.hops.push(chainUrl(d.url));
    pendingNav.set(d.tabId, p);
  }, { urls: ['<all_urls>'], types: ['main_frame'] });
}
chrome.webNavigation.onCreatedNavigationTarget.addListener(async (d) => {
  const src = (await getChain(d.sourceTabId)).at(-1);
  if (src) openers.set(d.tabId, src.url);
});
chrome.webNavigation.onCommitted.addListener(async (d) => {
  if (d.frameId !== 0 || d.tabId < 0) return;
  frameForms.delete(d.tabId);
  const q = d.transitionQualifiers || [];
  const prev = await getChain(d.tabId);
  const hops = (pendingNav.get(d.tabId) || { hops: [] }).hops.map((url) => ({ url, via: 'server' }));
  pendingNav.delete(d.tabId);
  if (!isWebUrl(d.url)) { if (d.transitionType !== 'auto_subframe') setChain(d.tabId, []); return; }
  const final = { url: chainUrl(d.url), via: q.includes('server_redirect') ? 'server' : q.includes('client_redirect') ? 'client' : d.transitionType };
  if (q.includes('forward_back') || d.transitionType === 'reload') return; // 上一頁、重新整理：沿用原本的來源鏈
  let entries;
  if (q.includes('client_redirect') && prev.length) entries = [...prev, ...hops, final]; // 網頁用程式或 meta 自動跳轉
  else if (['link', 'form_submit'].includes(d.transitionType)) {
    const from = openers.get(d.tabId) || (prev.length ? prev.at(-1).url : null);
    entries = [...(from ? [{ url: from, via: 'from' }] : []), ...hops, final];
  } else entries = [...hops, final]; // 自己輸入、書籤
  openers.delete(d.tabId);
  setChain(d.tabId, entries);
});

// ───────── 網頁上的 QR Code 解碼 ─────────
/** 圖片 → QR Code 文字。有內建 BarcodeDetector（macOS、ChromeOS 等）先用它，否則用自己的解碼器 */
async function decodeQrBlob(blob) {
  const bitmap = await createImageBitmap(blob);
  try {
    if (typeof BarcodeDetector !== 'undefined') {
      try {
        const found = await new BarcodeDetector({ formats: ['qr_code'] }).detect(bitmap);
        if (found && found[0] && found[0].rawValue) return found[0].rawValue;
      } catch { /* 這台電腦不支援，改用自己的解碼器 */ }
    }
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale)), h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(w, h);
    const g = canvas.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff';
    g.fillRect(0, 0, w, h);
    g.drawImage(bitmap, 0, 0, w, h);
    const r = decodeQr(g.getImageData(0, 0, w, h));
    return r ? r.text : null;
  } finally {
    bitmap.close();
  }
}

const qrCache = new Map(); // 圖片網址 → 解碼結果（服務休眠前有效）
async function decodeQrItems(items) {
  const texts = [];
  for (const it of (items || []).slice(0, 8)) {
    try {
      let text;
      if (it.dataUrl && /^data:image\/(png|jpeg|gif|webp|bmp)[;,]/i.test(it.dataUrl) && it.dataUrl.length < 8e6) {
        text = await decodeQrBlob(await (await fetch(it.dataUrl)).blob());
      } else if (it.url && /^https?:\/\//i.test(it.url)) {
        if (qrCache.has(it.url)) text = qrCache.get(it.url);
        else {
          // 網頁已經載入過這張圖；不帶 Cookie，只下載圖片本身
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 8000);
          const res = await fetch(it.url, { credentials: 'omit', cache: 'force-cache', signal: ctrl.signal });
          clearTimeout(timer);
          const blob = res.ok ? await res.blob() : null;
          text = blob && blob.size < 5e6 && /^image\//.test(blob.type || 'image/') ? await decodeQrBlob(blob) : null;
          qrCache.set(it.url, text);
          if (qrCache.size > 300) qrCache.delete(qrCache.keys().next().value);
        }
      }
      if (text) texts.push(String(text).slice(0, 4000));
    } catch { /* 不是圖片或解不出來 */ }
  }
  return texts;
}

// ───────── 官網 Logo 比對 ─────────
let logoDb = null;
async function getLogoDb() {
  if (logoDb) return logoDb;
  const bundled = validateLogoDb(LOGO_HASHES, OFFICIAL_SITES);
  const { logoRemote } = await chrome.storage.local.get('logoRemote');
  // 線上版比內建版新就用線上版（線上版下載時已經檢查過）
  const useRemote = logoRemote && logoRemote.hashes && (!LOGO_HASHES.generatedAt || logoRemote.generatedAt > LOGO_HASHES.generatedAt);
  logoDb = useRemote ? logoRemote.hashes : bundled.ok ? bundled.hashes : [];
  return logoDb;
}
chrome.storage.onChanged.addListener((changes) => { if (changes.logoRemote) logoDb = null; });

async function updateLogos() {
  try {
    const remote = JSON.parse(await fetchText(PROJECT.pages + 'logo-hashes.json', 20000));
    const v = validateLogoDb(remote, OFFICIAL_SITES);
    if (!v.ok) return { ok: false, error: v.error };
    await chrome.storage.local.set({ logoRemote: { hashes: v.hashes, generatedAt: remote.generatedAt || '', fetchedAt: Date.now() } });
    return { ok: true, count: v.hashes.length };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/** 圖片 → 指紋：縮到最長邊 256 像素（和建立官網指紋時一樣） */
async function hashImageBlob(blob) {
  const bitmap = await createImageBitmap(blob);
  try {
    const s = Math.min(1, 256 / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * s)), h = Math.max(1, Math.round(bitmap.height * s));
    if (w < 12 || h < 12) return null;
    const canvas = new OffscreenCanvas(w, h);
    const g = canvas.getContext('2d', { willReadFrequently: true });
    g.drawImage(bitmap, 0, 0, w, h);
    return dhash(g.getImageData(0, 0, w, h));
  } finally {
    bitmap.close();
  }
}

async function logoCheck(items) {
  const db = await getLogoDb();
  if (!db.length) return { matches: [], dbSize: 0 };
  const matches = [];
  for (const it of (items || []).slice(0, 6)) {
    try {
      let blob = null;
      if (it.dataUrl && /^data:image\/(png|jpeg|gif|webp|bmp)[;,]/i.test(it.dataUrl) && it.dataUrl.length < 8e6) blob = await (await fetch(it.dataUrl)).blob();
      else if (it.url && /^https?:\/\//i.test(it.url)) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 8000);
        const res = await fetch(it.url, { credentials: 'omit', cache: 'force-cache', signal: ctrl.signal });
        clearTimeout(timer);
        blob = res.ok ? await res.blob() : null;
      }
      if (!blob || blob.size > 3e6) continue;
      const h = await hashImageBlob(blob);
      const m = h && matchLogo(h, db);
      if (m) matches.push({ site: m.site, domain: m.domain, gov: Boolean(m.gov), kind: it.kind === 'icon' ? 'icon' : 'logo', distance: m.distance });
    } catch { /* 不是圖片或讀不到 */ }
  }
  return { matches, dbSize: db.length };
}

// ───────── 裝置端 AI（Chrome 內建的 Gemini Nano）─────────
// 只在「要你付款或輸入密碼、關鍵字卻找不到自稱機構」時才問 AI；模型在本機執行，網頁內容不會上傳。
// 只有模型已經下載好才會使用，不會自動下載（模型很大，要使用者在設定頁按下載）。
const AI_OPTIONS = { expectedInputs: [{ type: 'text', languages: ['en', 'ja'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] };
const AI_SYSTEM = 'You help detect impersonation scams on web pages in Taiwan and Japan. Given the visible text of a web page, '
  + 'identify the organization the page presents itself as (the company, bank, government agency, public program or service whose identity the page uses for itself, '
  + 'for example in its title, header or greeting). claimedName: copy that name exactly as written on the page (it may be an abbreviation or an English name). '
  + 'officialName: the full official name of that organization (Traditional Chinese for Taiwanese organizations, Japanese for Japanese ones, otherwise English). '
  + 'If the page does not present itself as any specific organization, answer null for both. isGovernment is true only when that organization is a government agency or public program. '
  + 'Use only the text given for claimedName; do not guess.';
const AI_SCHEMA = {
  type: 'object',
  properties: {
    claimedName: { type: ['string', 'null'] },
    officialName: { type: ['string', 'null'] },
    isGovernment: { type: 'boolean' },
    topic: { type: 'string', enum: ['parking_fee', 'traffic_fine', 'toll', 'parcel', 'tax_refund', 'utility_bill', 'subsidy', 'prize', 'investment', 'account_verification', 'shopping', 'other'] },
  },
  required: ['claimedName', 'officialName', 'isGovernment', 'topic'],
};
let aiStatusCache = { at: 0, value: null };
async function aiAvailability() {
  const LM = globalThis.LanguageModel;
  if (!LM || typeof LM.availability !== 'function') return 'unsupported';
  if (aiStatusCache.value && Date.now() - aiStatusCache.at < 10 * 60 * 1000) return aiStatusCache.value;
  let v;
  try { v = await LM.availability(AI_OPTIONS); } catch { try { v = await LM.availability(); } catch { v = 'unavailable'; } }
  aiStatusCache = { at: Date.now(), value: v };
  return v;
}
let aiBase = null;
const aiCache = new Map();
async function aiRead(url, text) {
  if (aiCache.has(url)) return aiCache.get(url);
  if ((await aiAvailability()) !== 'available') return null;
  const LM = globalThis.LanguageModel;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25000);
  let session = null;
  try {
    if (!aiBase) {
      const init = { initialPrompts: [{ role: 'system', content: AI_SYSTEM }] };
      try { aiBase = await LM.create({ ...AI_OPTIONS, ...init }); } catch { aiBase = await LM.create(init); }
    }
    session = typeof aiBase.clone === 'function' ? await aiBase.clone({ signal: ctrl.signal }) : aiBase;
    const raw = await session.prompt(`Web page text (between <page> and </page>):\n<page>\n${text}\n</page>`, { responseConstraint: AI_SCHEMA, signal: ctrl.signal });
    const j = JSON.parse(String(raw).replace(/^```(?:json)?|```$/g, '').trim());
    const clean = (v) => { const t = typeof v === 'string' ? v.trim() : ''; return t && !/^(null|none|n\/a|unknown|無|なし)$/i.test(t) ? t.slice(0, 80) : null; };
    const org = clean(j.claimedName);
    const res = { org, official: org ? clean(j.officialName) : null, isGov: Boolean(org && j.isGovernment === true), topic: typeof j.topic === 'string' ? j.topic.slice(0, 40) : 'other' };
    aiCache.set(url, res);
    if (aiCache.size > 200) aiCache.delete(aiCache.keys().next().value);
    return res;
  } catch {
    return null; // 模型忙碌、逾時或回答格式不對：當作沒有 AI 結果
  } finally {
    clearTimeout(timer);
    if (session && session !== aiBase && typeof session.destroy === 'function') session.destroy();
  }
}

// ───────── 一鍵通報 ─────────
function buildReportText(v, title, extra = {}) {
  const time = new Date().toLocaleString('zh-TW', { hour12: false });
  const lines = [
    '【可疑詐騙網址通報】',
    `網址：${v.url}`,
    `實際網域：${v.registrable || v.host}`,
    `發現時間：${time}`,
  ];
  if (title) lines.push(`頁面標題：${title}`);
  if (v.impersonating) lines.push(`疑似冒充：${v.impersonating.name}${v.impersonating.domain ? `（官方網址為 ${v.impersonating.domain}）` : ''}`);
  const reasons = (v.reasons || []).filter((r) => r.weight > 0).slice(0, 5);
  if (reasons.length) {
    lines.push('可疑原因：');
    reasons.forEach((r, i) => lines.push(`${i + 1}. ${r.text}`));
  }
  if (extra.age && extra.age.created) lines.push(`網域註冊日期：${new Date(extra.age.created).toLocaleDateString('zh-TW')}（${extra.age.days} 天前）`);
  if (extra.screenshot) lines.push(`網頁截圖：已存在下載資料夾（${extra.screenshot}）`);
  lines.push('（由「官網守門員」瀏覽器擴充功能整理）');
  return lines.join('\n');
}

/** 把分頁目前的畫面存成 PNG（下載資料夾／官網守門員通報截圖／） */
async function captureEvidence(tabId, host) {
  if (tabId == null || !chrome.downloads) return null;
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab.active || !/^https?:/i.test(tab.url || '')) return null;
    const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
    const safeHost = String(host || 'page').toLowerCase().replace(/[^a-z0-9.-]/g, '_').slice(0, 80);
    // 有些系統（例如部分 Linux）不接受中文檔名，就改用英文資料夾名稱
    for (const folder of ['官網守門員通報截圖', 'OfficialUrlGuard-report']) {
      const filename = `${folder}/${safeHost}-${stamp}.png`;
      try {
        const id = await chrome.downloads.download({ url: dataUrl, filename, conflictAction: 'uniquify', saveAs: false });
        return { id, filename };
      } catch { /* 換下一個名稱 */ }
    }
    return null;
  } catch {
    return null; // 例如分頁不在前景、瀏覽器不允許截圖
  }
}

async function prepareReport(url, title, { tabId = null, capture = false } = {}) {
  const st = await getState();
  const v = await assess(url);
  const shot = capture && st.settings.reportScreenshot !== false ? await captureEvidence(tabId, v.host) : null;
  const age = await domainAge(url).catch(() => null); // 只用已查過的結果或依設定查詢
  const text = buildReportText(v, title, { screenshot: shot && shot.filename, age });
  await chrome.storage.session.set({ pendingReport: { url: v.url, host: v.host, text, at: Date.now() } });
  await chrome.tabs.create({ url: st.settings.reportUrl || DEFAULT_REPORT_URL });
  return { text, screenshot: shot ? shot.filename : null };
}

// ───────── 網頁外部載入的 .js 檔：下載後找出裡面藏的網址 ─────────
// 詐騙頁常把真正的目的地藏在外部程式檔裡（按下按鈕才跳轉）。只回報「高度疑似詐騙」的網域。
const SCRIPT_MAX_BYTES = 500000;
const scriptCache = new Map(); // 程式檔網址 → 裡面出現的網域（同一個檔案不重複下載）
async function scriptHosts(url) {
  if (scriptCache.has(url)) return scriptCache.get(url);
  let hosts = [];
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(url, { credentials: 'omit', signal: ctrl.signal });
    if (res.ok && Number(res.headers.get('content-length') || 0) <= SCRIPT_MAX_BYTES) {
      const code = (await res.text()).slice(0, SCRIPT_MAX_BYTES);
      const found = new Set();
      for (const u of globalThis.OUG_hiddenLinks.deepUrls(code)) {
        try { found.add(new URL(u, url).hostname); } catch { /* 不是網址 */ }
      }
      hosts = [...found];
    }
  } catch { /* 下載不到就略過 */ } finally { clearTimeout(timer); }
  if (scriptCache.size > 300) scriptCache.clear();
  scriptCache.set(url, hosts);
  return hosts;
}

async function scanScripts(urls, pageHost) {
  const levels = {};
  const seen = new Set();
  for (const url of (urls || []).slice(0, 15)) {
    let host;
    try { host = new URL(url).hostname; } catch { continue; }
    // 官方網站提供的程式檔（Google、金流服務的 SDK…）不用下載
    if (['official', 'gov', 'trusted'].includes((await assess('https://' + host + '/')).level)) continue;
    for (const h of await scriptHosts(url)) {
      if (h === pageHost || seen.has(h)) continue;
      seen.add(h);
      const v = await assess('https://' + h + '/');
      if (v.level === 'danger') levels[h] = { level: v.level, reason: v.reasons[0] ? v.reasons[0].text : '' };
    }
  }
  return { levels };
}

// ───────── 涉詐網域清單更新 ─────────
let updating = null;
async function fetchText(url, ms = 30000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

/** 下載本專案的每日彙整清單。太舊、太少或下載不到都算失敗，由呼叫端改用原始來源 */
async function fetchFeed() {
  const fail = (error) => ({ ok: false, result: { id: FEED.id, name: FEED.name, ok: false, error } });
  try {
    const meta = JSON.parse(await fetchText(FEED.metaUrl, 15000));
    const age = (Date.now() - Date.parse(meta.generatedAt)) / 86400000;
    if (!(age <= FEED.maxAgeDays)) return fail(`彙整清單超過 ${FEED.maxAgeDays} 天沒有更新，改用原始來源`);
    const domains = parseDomainList(await fetchText(FEED.url));
    if (domains.length < FEED.minCount) return fail('彙整清單筆數異常，改用原始來源');
    return {
      ok: true, domains,
      sources: new Map((meta.sources || []).map((x) => [x.id, x])),
      result: { id: FEED.id, name: FEED.name, ok: true, count: domains.length, generatedAt: meta.generatedAt },
    };
  } catch (e) {
    return fail(e.name === 'AbortError' ? '連線逾時' : '無法下載，改用原始來源');
  }
}

async function update165() {
  if (updating) return updating; // 避免同時跑兩次
  updating = (async () => {
    const st = await getState();
    const sources = [...LIST_SOURCES];
    if (st.settings.feedUrl) sources.push({ id: 'custom', name: '自訂清單網址', url: st.settings.feedUrl });
    const results = [];
    const all = [];
    // 先下載本專案每天彙整好的清單；成功就不用再個別下載已經包含在裡面的來源
    const feed = await fetchFeed();
    results.push(feed.result);
    // 不用 push(...清單)：超過六萬多筆會超出呼叫堆疊的上限，整個更新失敗（v0.11.0 以前的版本就是這樣）
    const addAll = (list) => { for (const d of list) all.push(d); };
    if (feed.ok) addAll(feed.domains);
    for (const src of sources) {
      // 彙整清單裡真的有這個來源才略過；彙整的機器抓不到（沒有資料）時，由使用者的電腦直接下載
      const inFeed = feed.ok && src.inFeed && feed.sources.get(src.id);
      if (inFeed && inFeed.count > 0) {
        results.push({ id: src.id, name: src.name, ok: true, viaFeed: true, count: inFeed.count });
        continue;
      }
      try {
        const text = await fetchText(src.url);
        // 公司代理伺服器、登入頁回的是網頁，不是清單
        if (/^\s*<(?:!doctype|html|head|body)/i.test(text)) throw new Error('下載到的是網頁，不是清單');
        const domains = parseDomainList(text);
        if (domains.length < (src.minCount || 1)) throw new Error(domains.length ? `筆數太少（${domains.length}）` : '檔案裡找不到網域');
        addAll(domains);
        results.push({ id: src.id, name: src.name, ok: true, count: domains.length });
      } catch (e) {
        results.push({ id: src.id, name: src.name, ok: false, error: e.name === 'AbortError' ? '連線逾時' : e.message });
      }
    }
    const okCount = results.filter((r) => r.ok).length;
    if (!okCount) return { ok: false, error: '所有來源都無法下載，請確認網路連線', sources: results };
    // 只用內建的官方清單來淨化：線上清單如果混進詐騙網域，不能讓它反過來保護自己
    const { kept: fresh, removed } = sanitizeDomains(all, buildContext({ sites: OFFICIAL_SITES, userTrusted: [...st.ctx.userTrusted] }));
    // 部分來源失敗、筆數掉很多：和舊資料合併，不能讓九成的涉詐網域一夕消失。
    // 連續 14 天都這樣，就當作清單真的變少了
    const old = st.blocklistInfo;
    const fullAt = (old && (old.fullAt || old.updatedAt)) || 0;
    const partial = Boolean(!feed.ok && results.some((r) => !r.ok) && old && old.domains && fresh.length < old.domains.length * 0.7 && Date.now() - fullAt < 14 * 86400000);
    const kept = partial ? [...new Set([...fresh, ...old.domains])] : fresh;
    await chrome.storage.local.set({ blocklist165: { domains: kept, updatedAt: Date.now(), fullAt: partial ? fullAt : Date.now(), partial, sources: results, removed: removed.slice(0, 50) } });
    const rules = await syncBlockRules().catch(() => 0); // 立刻生效，不等排程
    // 檢查用的涉詐網域：剛下載的、手動匯入的、使用者封鎖的全部都算
    const forbidden = new Set([...kept, ...st.ctx.blocklist, ...st.ctx.userBlocked]);
    const official = st.settings.remoteOfficial ? await updateOfficial(forbidden) : null;
    const logos = st.settings.remoteOfficial ? await updateLogos() : null;
    const handouts = st.settings.remoteOfficial ? await updateHandouts() : null;
    return { ok: true, partial, handouts, count: kept.length, removed: removed.length, removedSample: removed.slice(0, 10), rules, sources: results, official, logos };
  })();
  try { return await updating; } finally { updating = null; }
}

// ───────── 官方網站清單線上更新 ─────────
async function updateOfficial(forbidden) {
  const url = PROJECT.pages + 'official-sites.json';
  try {
    const remote = JSON.parse(await fetchText(url, 20000));
    const v = validateRemoteOfficial(remote, OFFICIAL_SITES, forbidden);
    if (!v.ok) {
      await chrome.storage.local.set({ officialRemoteStatus: { ok: false, error: v.error, at: Date.now() } });
      return { ok: false, error: v.error };
    }
    await chrome.storage.local.set({
      officialRemote: { sites: v.sites, generatedAt: remote.generatedAt, fetchedAt: Date.now(), added: v.added.slice(0, 50), addedCount: v.added.length, removedCount: v.removed.length },
      officialRemoteStatus: { ok: true, at: Date.now() },
    });
    return { ok: true, sites: v.sites.length, added: v.added.length, removed: v.removed.length };
  } catch (e) {
    await chrome.storage.local.set({ officialRemoteStatus: { ok: false, error: e.name === 'AbortError' ? '連線逾時' : e.message, at: Date.now() } });
    return { ok: false, error: e.message };
  }
}

/** 政府發錢的發放現況：官方網站公布、開始登記時，不用等擴充功能改版 */
async function updateHandouts() {
  try {
    const v = validateHandouts(JSON.parse(await fetchText(PROJECT.pages + 'handouts.json', 15000)), HANDOUTS);
    if (!v.ok) return { ok: false, error: v.error };
    await chrome.storage.local.set({ handoutsRemote: { ...v.data, fetchedAt: Date.now() } });
    return { ok: true, asOf: v.data.asOf, count: v.data.items.length };
  } catch (e) {
    return { ok: false, error: e.name === 'AbortError' ? '連線逾時' : e.message };
  }
}

// ───────── 新版本提醒 ─────────
// 還沒上架商店的擴充功能不會自己更新，所以每天看一次專案網站上的版本號（只下載一個公開檔案）。
const newer = (a, b) => {
  const [x, y] = [a, b].map((v) => String(v).split('.').map(Number));
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};
async function checkVersion() {
  if (chrome.runtime.getManifest().update_url) return null; // 從商店安裝的會自動更新
  try {
    const { version } = JSON.parse(await fetchText(PROJECT.pages + 'version.json', 15000));
    if (!/^\d{1,4}(\.\d{1,4}){1,3}$/.test(version)) return null;
    await chrome.storage.local.set({ latestVersion: { version, at: Date.now() } });
    return version;
  } catch { return null; } // 查不到就下次再查
}

chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name === 'allowExpired') { await syncBlockRules().catch(() => {}); return; }
  if (a.name !== 'update165') return;
  const st = await getState();
  if (st.settings.autoUpdateLists) { update165(); checkVersion(); }
});

chrome.runtime.onInstalled.addListener(async (details) => {
  const { settings } = await chrome.storage.local.get('settings');
  await chrome.storage.local.set({ settings: { ...DEFAULT_SETTINGS, ...(settings || {}) } });
  chrome.alarms.create('update165', { periodInMinutes: 24 * 60, delayInMinutes: 1 });
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'check-link', title: '這個連結是詐騙嗎？先檢查，不打開', contexts: ['link'] });
    chrome.contextMenus.create({ id: 'check-selection', title: '選取的這段訊息是詐騙嗎？', contexts: ['selection'] });
  });
  await syncBlockRules().catch(() => {});
  if (details.reason === 'install') {
    // 裝好之後第一眼：告訴人「已經在保護你了，不用再設定」
    chrome.tabs.create({ url: chrome.runtime.getURL('src/pages/welcome.html?new=1') });
    const st = await getState();
    if (st.settings.autoUpdateLists) update165().catch(() => {});
  } else if (details.reason === 'update' && !chrome.runtime.getManifest().update_url && details.previousVersion !== chrome.runtime.getManifest().version) {
    // 自己換檔案更新的：告訴使用者成功了（從商店安裝的會自動更新，不打擾）
    chrome.tabs.create({ url: chrome.runtime.getURL('src/pages/welcome.html?updated=1') });
  }
});

chrome.runtime.onStartup.addListener(() => { syncBlockRules().catch(() => {}); });

// ───────── 右鍵選單：不用點開就能檢查 ─────────
chrome.contextMenus.onClicked.addListener(async (info) => {
  const link = info.menuItemId === 'check-link';
  const raw = link ? info.linkUrl : info.selectionText;
  if (!raw) return;
  // 選取的訊息放在瀏覽器關閉就清除的暫存區，不放在網址裡（網址會留在瀏覽紀錄）
  if (!link) await chrome.storage.session.set({ checkText: raw.slice(0, 8000) });
  const url = chrome.runtime.getURL('src/pages/check.html') + (link ? `?q=${encodeURIComponent(raw.slice(0, 4000))}` : '?selection=1');
  chrome.windows.create({ url, type: 'popup', width: 520, height: 720 });
});

/**
 * 離開危險的網站：先試「上一頁」。詐騙頁會塞好幾筆瀏覽紀錄，按上一頁還是在同一個網站，
 * 這時改開空白分頁，使用者按一次就要離開得了。
 */
async function leaveSite(tabId) {
  const blank = () => chrome.tabs.update(tabId, { url: 'chrome://newtab/' });
  const siteOf = (t) => {
    let u = t.url || '';
    if (u.startsWith(chrome.runtime.getURL(''))) u = warningTarget(u);
    try { return new URL(u).hostname; } catch { return ''; }
  };
  const before = siteOf(await chrome.tabs.get(tabId));
  try {
    await chrome.tabs.goBack(tabId);
    await new Promise((r) => setTimeout(r, 700));
    const now = await chrome.tabs.get(tabId);
    if (before && siteOf(now) === before) await blank();
  } catch { await blank(); } // 沒有上一頁
  return { ok: true };
}

// ───────── 統計 ─────────
async function countBlocked(kind) {
  const { stats = { url: 0, page: 0, since: Date.now() } } = await chrome.storage.local.get('stats');
  stats[kind] = (stats[kind] || 0) + 1;
  await chrome.storage.local.set({ stats });
}

// ───────── 訊息 ─────────
async function handle(msg, sender) {
  const st = await getState();
  const tabId = sender.tab ? sender.tab.id : msg.tabId;
  switch (msg.type) {
    case 'assess':
      return assess(msg.url);

    case 'assessMessage':
      return assessMessage(msg.text, st.ctx);

    case 'assessEmail': {
      // 網頁信箱：內文、真正的連結網址、寄件人
      const r = assessMessage(msg.text, st.ctx, { links: msg.links || [], sender: msg.sender || null });
      if (r.overall === 'danger') {
        await countBlocked('page');
        await rememberMailContext(r.items); // 之後點信裡的連結會被攔截
      }
      if (msg.key) {
        const { dismissedMsgs = [] } = await chrome.storage.session.get('dismissedMsgs');
        r.dismissed = dismissedMsgs.includes(String(msg.key));
      }
      // 寄件人是「我認得的網站」、連結也都是它的：語氣改成請你確認訂單（寄件人可以造假，所以還是要提醒）
      if (r.overall === 'caution' && msg.sender && !(r.worst && r.worst.impersonating)) {
        const { knownShops = [] } = await chrome.storage.local.get('knownShops');
        const shops = new Set(knownShops.map((x) => parseHost(x).registrable));
        const from = parseHost(String(msg.sender.address || '').split('@').pop()).registrable;
        r.fromKnownShop = shops.has(from) && r.items.every((v) => ['official', 'gov'].includes(v.level) || shops.has(v.registrable));
      }
      return r;
    }

    case 'openIssue': {
      // 誤判／漏判回報：開啟預填好的 GitHub Issue 表單（網址只保留到路徑）
      const v = msg.verdict || (await assess(msg.url));
      await chrome.tabs.create({ url: issueUrl(msg.kind === 'missed-scam' ? 'missed-scam' : 'false-positive', v, chrome.runtime.getManifest().version) });
      return { ok: true };
    }

    case 'urlCheck': {
      const v = await assess(msg.url || (sender.tab && sender.tab.url));
      return { level: v.level, settings: st.settings };
    }

    case 'frameFields': {
      // 內嵌框架裡有要人填的欄位：記下來，請主頁面重新判斷（只有欄位種類和框架的文字，沒有輸入的內容）
      if (!sender.tab || !sender.frameId || !/^(https?|about|data|blob):/i.test(sender.url || '')) return { ok: false };
      // 直接寫在網頁裡的框架（srcdoc、data:）沒有自己的網址，算在外層網頁頭上
      const src = [sender.url, sender.origin, sender.tab.url].find((x) => /^https?:/i.test(x || ''));
      let host = '';
      try { host = new URL(src).hostname.toLowerCase(); } catch { return { ok: false }; }
      if (!frameForms.has(tabId)) frameForms.set(tabId, new Map());
      const str = (x, n) => String(x || '').slice(0, n);
      const forms = frameForms.get(tabId);
      if (forms.size >= 12 && !forms.has(sender.frameId)) return { ok: false };
      forms.set(sender.frameId, {
        url: src, host, w: Number(msg.w) || 0, h: Number(msg.h) || 0, fields: msg.fields || {}, typed: msg.typed || {},
        title: str(msg.title, 300), identityText: str(msg.identityText, 600), bodyText: str(msg.bodyText, 8000), claimAction: msg.claimAction ? str(msg.claimAction, 20) : null,
      });
      chrome.tabs.sendMessage(tabId, { type: 'recheck' }, { frameId: 0 }).catch(() => {});
      return { ok: true };
    }

    case 'overlayTampered': {
      // 網頁把全頁警告藏起來了：整個分頁換成擴充功能自己的警告頁
      if (tabId == null || !sender.tab || !/^https?:/i.test(sender.tab.url || '')) return { ok: false };
      const v = (await getVerdict(tabId)) || (await assess(sender.tab.url));
      if (v.level !== 'danger') {
        // 原本只是「不認識」或「可疑」，但它一直把提醒蓋住或拿掉：正常的網站不會這樣
        const reason = { text: '這個網頁一直把官網守門員的提醒蓋住或拿掉。正常的網站不會這樣做', weight: 60, layer: 'behavior' };
        await saveVerdict(tabId, { ...v, level: 'danger', score: Math.max(60, v.score || 0), plainShop: false, known: false, reasons: [reason, ...(v.reasons || []).filter((r) => r.weight > 0)] });
      }
      await chrome.tabs.update(tabId, { url: warningUrl(sender.tab.url) });
      return { ok: true };
    }

    case 'warnVerdict': // 警告頁自己，或在警告頁上打開的工具列視窗（會帶 tabId）
      return warnVerdict(msg.tabId != null ? msg.tabId : tabId, msg.url);

    case 'handouts':
      await getState(); // 先套用線上更新的發放資料
      return lookupHandouts(String(msg.query || '').slice(0, 40));

    case 'countBlocked':
      await countBlocked(msg.kind === 'page' ? 'page' : 'url');
      return { ok: true };

    case 'pageCheck': {
      const url = (sender.tab && sender.tab.url) || msg.signals.url;
      const base = await assess(url);
      // 來源鏈由背景記錄（內容腳本看不到轉址的過程）
      if (tabId != null) {
        msg.signals.chain = await getChain(tabId);
        msg.signals.frames = await framesFor(tabId);
      }
      const verdict = assessPage(msg.signals, st.ctx, base);
      verdict.plainShop = isPlainShop(verdict);
      verdict.shared = base.shared;
      verdict.noTrust = base.noTrust;
      const { dismissed = {}, submitOk = {} } = await chrome.storage.session.get(['dismissed', 'submitOk']);
      // 使用者說過「我認得這個網站」：不再提醒；一旦出現別的可疑線索，照樣警告
      const mild = isMild(verdict);
      verdict.known = mild && (await isKnownShop(verdict.host));
      if (tabId != null) {
        const prev = await getVerdict(tabId);
        if (!prev || prev.url !== verdict.url || RANK[verdict.level] >= RANK[prev.level]) {
          await saveVerdict(tabId, verdict);
          await setBadge(tabId, verdict);
        }
      }
      // 'plain'＝在「我們不認識這個網站」這種溫和提醒時關掉或確認的；之後查到別的可疑線索，那一次就不算數
      const still = (x) => x === 'all' || (x === 'plain' && mild);
      // 要錢或要密碼、卻找不到自稱機構：可以請裝置端 AI 再讀一次
      const aiEligible = Boolean(st.settings.aiAssist !== false && !msg.signals.ai && verdict.page && (verdict.page.asks.length || verdict.page.creds.length)
        && !verdict.page.claim && !verdict.impersonating && verdict.level !== 'danger' && (await aiAvailability()) === 'available');
      return { verdict, settings: st.settings, allowed: await isAllowed(verdict.host), dismissed: verdict.known || still(dismissed[verdict.host]), submitOk: verdict.known || still(submitOk[verdict.host]), aiEligible };
    }

    case 'scanLinks': {
      const levels = {};
      for (const host of (msg.hosts || []).slice(0, 400)) {
        const v = await assess('https://' + host + '/');
        if (v.level === 'danger' || v.level === 'caution') levels[host] = { level: v.level, reason: v.reasons[0] ? v.reasons[0].text : '' };
      }
      const mismatches = [];
      for (const [i, [shown, actual]] of (msg.pairs || []).slice(0, 400).entries()) {
        const a = parseHost(shown).registrable, b = parseHost(actual).registrable;
        if (!a || !b || a === b) continue;
        const target = await assess('https://' + actual + '/');
        if (['official', 'gov', 'trusted'].includes(target.level)) continue;
        mismatches.push({ index: i, shown: a, actual: b });
      }
      return { levels, mismatches, settings: st.settings };
    }

    case 'adapterStatus': {
      // 簡訊／通訊軟體網頁版：記下這個分頁找到幾則訊息，工具列視窗用來顯示「有沒有在自動檢查」
      if (sender.tab) {
        await chrome.storage.session.set({ ['adapter:' + sender.tab.id]: { id: String(msg.id || ''), name: String(msg.name || ''), kind: msg.kind === 'mail' ? 'mail' : 'chat', found: Number(msg.found) || 0, danger: Number(msg.danger) || 0, caution: Number(msg.caution) || 0, host: parseHost(new URL(sender.tab.url).hostname).host, at: Date.now() } });
        await setBadge(sender.tab.id, await assess(sender.tab.url));
      }
      return { ok: true };
    }

    case 'getAdapterStatus': {
      const key = 'adapter:' + msg.tabId;
      const ad = (await chrome.storage.session.get(key))[key];
      if (!ad) return null;
      // 分頁已經離開那個網站就不再顯示
      const tab = await chrome.tabs.get(msg.tabId).catch(() => null);
      let host = '';
      try { host = parseHost(new URL(tab.url).hostname).host; } catch { /* 沒有網址 */ }
      return host === ad.host ? ad : null;
    }

    case 'hiddenDanger': {
      // 網頁的按鈕或程式裡藏著通往仿冒網址的跳轉：記在這個分頁上，徽章至少亮橘色，工具列視窗會列出來
      if (!sender.tab || !Array.isArray(msg.items) || !msg.items.length) return { ok: false };
      const key = 'hidden:' + sender.tab.id;
      const prev = (await chrome.storage.session.get(key))[key];
      const items = prev && prev.url === sender.tab.url ? prev.items : [];
      for (const it of msg.items.slice(0, 10)) {
        const old = items.find((x) => x.host === it.host);
        if (old) { if (!it.weak) old.weak = false; continue; }
        items.push({ host: String(it.host).slice(0, 255), reason: String(it.reason || '').slice(0, 300), weak: Boolean(it.weak) });
      }
      await chrome.storage.session.set({ [key]: { url: sender.tab.url, items: items.slice(0, 10) } });
      const merged = await withHidden(sender.tab.id, (await getVerdict(sender.tab.id)) || (await assess(sender.tab.url)));
      await setBadge(sender.tab.id, merged);
      return { ok: true };
    }

    case 'getTabVerdict': {
      let v = await getVerdict(msg.tabId);
      if (msg.url && (!v || v.url !== msg.url)) {
        v = await assess(msg.url);
        v.known = isMild(v) && (await isKnownShop(v.host));
      }
      return withHidden(msg.tabId, v);
    }

    case 'allowHost':
      await allowHost(msg.host);
      return { ok: true };

    case 'dismissBanner': {
      return inTurn(async () => {
        const { dismissed = {} } = await chrome.storage.session.get('dismissed');
        dismissed[msg.host] = msg.plain ? 'plain' : 'all';
        await chrome.storage.session.set({ dismissed });
        return { ok: true };
      });
    }

    case 'knownShop': {
      const { knownShops = [] } = await chrome.storage.local.get('knownShops');
      const host = String(msg.host || '').toLowerCase();
      if (!host || (sender.tab && new URL(sender.tab.url).hostname !== host)) return { ok: false };
      const shop = shopKey(host);
      const before = tabId != null ? await getVerdict(tabId) : null;
      await forgetVerdicts(shop);
      await chrome.storage.local.set({ knownShops: [...new Set([...knownShops, shop])].slice(-500) });
      if (tabId != null) {
        // 馬上記下來：按了之後打開工具列視窗，就看得到「改回要提醒」
        const v = before && before.url === sender.tab.url ? before : await assess(sender.tab.url);
        if (isMild(v) || v.level === 'caution') { await saveVerdict(tabId, { ...v, known: true }); await setBadge(tabId, { ...v, known: true }); }
      }
      return { ok: true, host: shop };
    }

    case 'forgetShop': {
      // 改回要提醒：連這次瀏覽記得的「已關閉」「已確認」一起清掉，下次付款才真的會再提醒
      const { knownShops = [] } = await chrome.storage.local.get('knownShops');
      const host = String(msg.host || '').toLowerCase();
      await chrome.storage.local.set({ knownShops: knownShops.filter((x) => shopKey(x) !== shopKey(host)) });
      await forgetVerdicts(shopKey(host));
      return { ok: true };
    }

    case 'dismissMessage': {
      // 使用者關掉的信件、聊天訊息警告：只記內容的代碼，瀏覽器關閉就清掉
      const { dismissedMsgs = [] } = await chrome.storage.session.get('dismissedMsgs');
      await chrome.storage.session.set({ dismissedMsgs: [...new Set([...dismissedMsgs, String(msg.key || '').slice(0, 40)])].slice(-300) });
      return { ok: true };
    }

    case 'trustDomain':
    case 'blockDomain': {
      // Google 表單、短網址、架站平台上的頁面：信任整個網域等於放行上面所有的詐騙表單；
      // 擋住整個網域則會連 Google 搜尋、Gmail 都打不開
      if (msg.url && (sharedKey(msg.url) || (msg.type === 'trustDomain' && onPlatform(msg.url)))) return { ok: false, shared: true };
      if (msg.type === 'blockDomain' && ['official', 'gov'].includes((await assess(`https://${normalizeDomain(msg.domain) || 'x'}/`)).level)) return { ok: false, shared: true };
      const key = msg.type === 'trustDomain' ? 'userTrusted' : 'userBlocked';
      const other = key === 'userTrusted' ? 'userBlocked' : 'userTrusted';
      const d = normalizeDomain(msg.domain);
      if (!d) return { ok: false };
      const data = await chrome.storage.local.get([key, other]);
      const list = new Set(data[key] || []);
      list.add(d);
      const otherList = (data[other] || []).filter((x) => x !== d);
      await chrome.storage.local.set({ [key]: [...list].sort(), [other]: otherList });
      await syncBlockRules(); // 先更新攔截規則，呼叫端接著跳轉才不會又被擋
      await forgetVerdicts(d);
      // 這個分頁不重新整理，燈號和工具列視窗也要跟著改
      const at = msg.tabId != null ? msg.tabId : tabId;
      const tab = at != null ? await chrome.tabs.get(at).catch(() => null) : null;
      if (tab && isWebUrl(tab.url)) {
        const v = await assess(tab.url);
        if (v.level === 'trusted') { await saveVerdict(at, v); await setBadge(at, v); }
      }
      return { ok: true, domain: d };
    }

    case 'untrustDomain':
    case 'unblockDomain': {
      // 改回要檢查／不再擋：把涵蓋這個網站的那幾筆都拿掉（清單裡可能是上層網域）
      const key = msg.type === 'untrustDomain' ? 'userTrusted' : 'userBlocked';
      const host = normalizeDomain(msg.host);
      if (!host) return { ok: false };
      const data = await chrome.storage.local.get(key);
      const kept = (data[key] || []).filter((d) => host !== d && !host.endsWith('.' + d));
      await chrome.storage.local.set({ [key]: kept });
      await syncBlockRules();
      for (const d of (data[key] || []).filter((x) => !kept.includes(x))) await forgetVerdicts(d);
      return { ok: true };
    }

    case 'leave': {
      if (tabId == null) return { ok: false };
      return leaveSite(tabId);
    }

    case 'prepareReport':
      return prepareReport(msg.url, msg.title, { tabId, capture: Boolean(msg.capture) });

    case 'aiRead': {
      const s = msg.signals || {};
      const text = [s.title, s.siteName, s.identityText, s.bodyText].filter(Boolean).join('\n').slice(0, 3000);
      return { ai: text.length > 20 ? await aiRead((sender.tab && sender.tab.url) || s.url, text) : null };
    }

    case 'aiStatus':
      if (msg.fresh) aiStatusCache = { at: 0, value: null };
      return { status: await aiAvailability(), enabled: st.settings.aiAssist !== false };

    case 'logoCheck':
      return logoCheck(msg.items);

    case 'scanScripts':
      return scanScripts(msg.urls, String(msg.pageHost || ''));

    case 'decodeQr':
      return { texts: await decodeQrItems(msg.items) };

    case 'domainAge':
      return domainAge(msg.url || (sender.tab && sender.tab.url), { force: true });

    case 'submitConfirmed': {
      // 使用者在「送出前確認」選了送出：這次瀏覽（瀏覽器關閉前）同一網站不再詢問
      return inTurn(async () => {
        const { submitOk = {} } = await chrome.storage.session.get('submitOk');
        if (msg.host) submitOk[String(msg.host).toLowerCase()] = msg.plain ? 'plain' : 'all';
        await chrome.storage.session.set({ submitOk });
        return { ok: true };
      });
    }

    case 'getPendingReport': {
      const { pendingReport } = await chrome.storage.session.get('pendingReport');
      if (!pendingReport || Date.now() - pendingReport.at > 15 * 60 * 1000) return null;
      return pendingReport;
    }

    case 'clearPendingReport':
      await chrome.storage.session.remove('pendingReport');
      return { ok: true };

    case 'update165':
      return update165();

    case 'status': {
      const { stats = { url: 0, page: 0 }, latestVersion } = await chrome.storage.local.get(['stats', 'latestVersion']);
      const { version } = chrome.runtime.getManifest();
      return {
        version,
        // 下載網址固定用專案網站，不採用遠端檔案裡的網址
        update: latestVersion && newer(latestVersion.version, version) ? { version: latestVersion.version, page: `${PROJECT.pages}install.html#update` } : null,
        officialCount: st.ctx.officialCount,
        siteCount: OFFICIAL_SITES.length,
        blocklistCount: st.ctx.blocklist.size,
        lineIdCount: st.ctx.lineIds.size,
        officialSource: st.officialInfo ? { generatedAt: st.officialInfo.generatedAt, fetchedAt: st.officialInfo.fetchedAt, addedCount: st.officialInfo.addedCount, removedCount: st.officialInfo.removedCount } : null,
        stats,
        blocklistUpdatedAt: st.blocklistInfo ? st.blocklistInfo.updatedAt : null,
        blocklistSources: st.blocklistInfo ? st.blocklistInfo.sources || [] : [],
        settings: st.settings,
      };
    }

    case 'syncRules':
      return { rules: await syncBlockRules() };

    default:
      return null;
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  handle(msg, sender).then(sendResponse, (e) => sendResponse({ error: String(e && e.message) }));
  return true;
});

// 給自動化測試用
globalThis.__oug = { checkVersion, leaveSite, assess, getState, updateHandouts, frameForms, buildReportText, syncBlockRules, update165, domainAge, updateLogos, resetAi: () => { aiBase = null; aiCache.clear(); aiStatusCache = { at: 0, value: null }; } };
