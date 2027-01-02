// 判斷引擎：
//   assessUrl()  只看網址 → 官方／政府／未知／可疑／危險
//   assessPage() 再看網頁內容 → 「頁面自稱是某機構、要你付錢或輸入密碼，但網址不是那個機構的」
// 不依賴瀏覽器 API，可以在 Node.js 直接測試。

import { PROJECT } from '../data/project.js';
import {
  parseHost, findDomainInSet, toUnicodeLabel, toUnicodeHost, skeleton, hasMixedScripts, editDistance, isPrivateHost,
  isIp,
} from './domain.js';
import { TLD_RISK, BRAND_TLDS, COMMON_WORDS } from '../data/risk-data.js';
import { LABEL_MODEL } from '../data/label-model.js';
import { GATEWAY_HOSTS, ACS_HOSTS, COMMON_EMBED_HOSTS, PAYMENT_CHANNELS } from '../data/payment-data.js';
import { labelScore } from './label-model-core.js';
import {
  OFFICIAL_SITES, USER_CONTENT_RULES, GOV_ALIASES, GOV_PROGRAMS, PAYMENT_THEMES, BENEFIT_THEMES, TRANSFER_KEYWORDS,
  STORE_CODE_KEYWORDS, CRYPTO_KEYWORDS, INVESTMENT_GUARANTEE, INVESTMENT_HYPE, ANTI_FRAUD_WORDS,
  UNCONFIRMED_SERVICE_DOMAINS, OWN_SHORT_HOSTS, OPEN_PLACES,
} from '../data/official-sites.js';
import { LEVEL_RANK, overallVerdict, worstItem } from './verdict.js';
import { detectHandout, handoutGuide, NOT_SPEAKING } from './handout.js';
import { KNOWN_FAKES } from '../data/known-fakes.js';

export const DANGER_SCORE = 60;
export const CAUTION_SCORE = 30;

const SENSITIVE_CATEGORIES = new Set(['政府機關', '公用事業', '銀行', '證券金融', '保險', '支付', '物流', '加密貨幣']);
// 這些類別的名稱常以「付款方式」出現在一般商店結帳頁，所以只在網頁標題自稱時才算冒名
const TITLE_ONLY_CATEGORIES = new Set(['支付', '網路服務']);

// 一頁式購物詐騙架站程式的網址格式（依 TWNIC 停止解析的詐騙網址整理）
const ONE_PAGE_KIT_PATHS = [
  /^\/item\/[A-Za-z0-9]{2,12}\/\d{3,6}\.html(\?|$)/, // /item/JZHG/22105.html
  /^\/c\/[A-Za-z0-9]{12,}\?p=[A-Za-z0-9]{4,}/, // /c/DGrCVtacOHWS7MFx7Ft?p=BJ6q89
  /^\/k[a-z0-9]{8,11}00\/?(\?|$)/, // /k8a51114m800
];

export const SHORTENERS = new Set([
  'bit.ly', 'tinyurl.com', 'reurl.cc', 'lihi.cc', 'lihi1.cc', 'lihi1.com', 'pse.is', 'ppt.cc', 'is.gd', 'cutt.ly',
  'shorturl.at', 'rb.gy', 't.ly', 'ow.ly', 'buff.ly', 'rebrand.ly', 's.id', 'tiny.cc', 'v.gd', 'qrco.de', 't.cn',
  'surl.li', 'short.gy', 'gg.gg', 'goo.su',
]);

const URL_BAIT_WORDS = new Set([
  'login', 'signin', 'verify', 'verification', 'secure', 'account', 'update', 'wallet', 'refund', 'bonus', 'claim',
  'reward', 'airdrop', 'kyc', 'unlock', 'suspend', 'confirm', 'billing', 'payment', 'pay', 'parking', 'toll', 'fine',
  'penalty', 'parcel', 'delivery', 'redelivery', 'invoice', 'tax', 'etc', 'unpaid', 'overdue', 'gift', 'prize', 'lucky',
  'lottery', 'coupon', 'voucher', 'points', 'point', 'subsidy', 'redeem', 'free', 'customs', 'tariff', 'duty',
]);
// 給使用者看的說明：「login（登入）」比只寫 login 容易懂
const BAIT_MEANING = {
  login: '登入', signin: '登入', verify: '驗證', verification: '驗證', secure: '安全', account: '帳號', update: '更新', wallet: '錢包', refund: '退款',
  bonus: '獎金', claim: '領取', reward: '獎勵', unlock: '解鎖', suspend: '停用', confirm: '確認', billing: '帳單', payment: '付款', pay: '付款',
  parking: '停車', toll: '通行費', fine: '罰款', penalty: '罰款', parcel: '包裹', delivery: '送貨', redelivery: '重新送貨', invoice: '發票', tax: '稅',
  unpaid: '未繳', overdue: '逾期', gift: '禮物', prize: '獎品', lucky: '幸運', lottery: '抽獎', coupon: '折價券', voucher: '禮券', points: '點數',
  point: '點數', subsidy: '補助', redeem: '兌換', free: '免費', customs: '海關', tariff: '關稅', duty: '關稅',
};
const baitLabel = (t) => (BAIT_MEANING[t] ? `「${t}」是${BAIT_MEANING[t]}的意思` : `「${t}」`);

// 品牌字前後常被加上的字（ctbcbank-tw、applesupport、line-lite、anydesk-en…）
const AFFIX_WORDS = ['tw', 'taiwan', 'my', 'e', 'www', 'gov', 'app', 'apps', 'web', 'online', 'login', 'signin', 'secure', 'security', 'verify',
  'service', 'services', 'support', 'help', 'account', 'accounts', 'id', 'pay', 'card', 'cards', 'bank', 'official', 'vip', 'net',
  'center', 'update', 'member', 'members', 'client', 'customer', 'cs', 'info', 'point', 'points', 'reward', 'rewards', 'gift',
  'bonus', 'shop', 'store', 'mall', 'order', 'orders', 'fine', 'tax', 'bill', 'post', 'parcel', 'delivery', 'track', 'etc', 'go',
  '24h', 'en', 'android', 'ios', 'apk', 'lite', 'beta', 'mod', 'pro', 'plus', 'new', 'old', 'pc', 'download', 'install', 'get',
  'cn', 'hk', 'global', 'portal', 'gateway', 'max', 'star', 'cash', 'wallet', 'refund', 'buy', 'sale', 'tool', 'tools',
  'ticket', 'tickets'];
// 常被當成一般網域使用的國碼，不能視為「某國的官網」（paypal.cc 不是 PayPal 的可可斯群島網站）
const GENERIC_CC = new Set(['cc', 'co', 'io', 'me', 'tv', 'ai', 'ly', 'to', 'gg', 'ws', 'la', 'so', 'sh', 'fm', 'am', 'gl', 'tk',
  'ml', 'ga', 'cf', 'gq', 'pw', 'su', 'nu', 'cx', 'vc', 'ac', 'bz', 'st', 'is', 'im', 'in', 'li', 'lc', 'ms', 'mn', 'ph', 'tw']);
const BRAND_AFFIX = new RegExp(`^(\\d+|${AFFIX_WORDS.join('|')})$`);
// 由前述字詞與數字串接而成（twlogin、servicetw2）
const AFFIX_SEQ = new RegExp(`^(?:\\d+|${[...AFFIX_WORDS].sort((x, y) => y.length - x.length).join('|')})+$`);

// 和「gov」一起出現就代表在冒充地方政府的城市名
const CITY_TOKENS = new Set(['taipei', 'newtaipei', 'ntpc', 'taoyuan', 'tycg', 'taichung', 'tainan', 'kaohsiung', 'kcg', 'keelung',
  'hsinchu', 'miaoli', 'changhua', 'nantou', 'yunlin', 'chiayi', 'pingtung', 'yilan', 'hualien', 'taitung', 'penghu', 'kinmen', 'matsu',
  'klcg', 'hccg', 'chcg', 'cyhg', 'pthg', 'eland']);

// ── 仿冒「普發現金」登記網站的網址 ──
// 財政部 2025 年公布的假網站用過的寫法：10000gov.vip、10.000gov.tw、10000gov-tw.com、twmof.xyz、mofy-gov.net
const PAYOUT_AFFIX = '(?:tw|taiwan|cash|money|pay|payout|get|vip|app|apply|online|gift|bonus|claim|login|official|pufa|gov|go|web|info|net|free|now|reg|register|form|subsidy|refund|bank|my|e)';
const PAYOUT_NUMBER = '[1il][0o]{4}'; // 10000，或把 1 換成 l、i，把 0 換成 o
const PAYOUT_LABEL = new RegExp(`^(?:${PAYOUT_AFFIX})*${PAYOUT_NUMBER}(?:${PAYOUT_AFFIX})*$`);
// 金額都是整百（3600、8500）；yilan2026 是年份，不算
const CITY_PAYOUT = new RegExp(`^(?:${[...CITY_TOKENS].join('|')})(?:city|county|gov)?(?:cash|subsidy|payout|relief|pufa|hongbao|redpacket|[1-9]\\d00|[1-9]0{4})(?:tw)?$|^(?:cash|subsidy|payout|pufa|[1-9]000|[1-9]0000)(?:${[...CITY_TOKENS].join('|')})(?:tw)?$`);
// 主機公司給新網站的臨時網址（154-219-97-183.cprapid.com）
const TEMP_HOSTS = new Set(['cprapid.com', 'nip.io', 'sslip.io', 'plesk.page', 'traefik.me', 'xip.io']);
function payoutLookalike(label, compactHost, countryDomain) {
  // 10000gov、000gov（10.000gov.tw）、6000gov、gov10000：一串數字和 gov 黏在一起
  if (/^(?:tw|e|my)?(?=[0-9oil]*\d)[0-9oil]{3,6}gov(?:tw|taiwan)?$|^(?:tw)?gov(?:tw)?(?=[0-9oil]*\d)[0-9oil]{4,6}(?:tw)?$/.test(label) || /^[1il][0o]{4}gov/.test(compactHost)) {
    return [70, '網址模仿普發現金官網（數字加上「gov」），但不是政府網站。真正的政府網址「gov」前面一定是「.」，而且以 .gov.tw 結尾'];
  }
  if (/^(?:tw|e|my)?mof(?:tw|gov|govtw|twgov|taiwan)$|^(?:tw|my)mof$/.test(label)) return [60, '網址模仿財政部（mof.gov.tw），但不是政府網站'];
  if (PAYOUT_LABEL.test(label) && !(label.length === 5 && countryDomain)) {
    return /^[^0-9]*10000[^0-9]*$/.test(label)
      ? [40, '網址用了普發現金官網的數字「10000」，但不是政府網站']
      : [65, '網址模仿普發現金官網的「10000」，還把數字換成長得像的字母，不是政府網站'];
  }
  if (CITY_PAYOUT.test(label)) return [40, '網址把縣市名稱和發錢的字樣放在一起，但不是政府網站（縣市政府的網址以 .gov.tw 結尾，臺北市是 .gov.taipei）'];
  return null;
}

// ───────────────────────── 建立比對用的索引 ─────────────────────────

export function buildContext({ sites = OFFICIAL_SITES, confirmed = null, userTrusted = [], userBlocked = [], blocklist = [], lineIds = [], useModel = true } = {}) {
  const officialDomains = new Map();
  const officialParents = new Set(); // 官方網域的所有上層（mvdis.gov.tw → gov.tw、tw），淨化十幾萬筆清單時不用逐一比對
  const pendingDomains = new Map();
  const labels = [];
  const keywords = [];
  const claims = [];
  const stems = [];
  const genericDomains = new Set();
  const siteByName = new Map();
  for (const raw of sites) {
    const site = { ...raw, sensitive: SENSITIVE_CATEGORIES.has(raw.category) };
    siteByName.set(site.name, site);
    for (const d of site.domains) {
      // 線上更新才出現的網域（內建清單沒有）：先記著，不直接當成官方，免得清單被竄改時放行詐騙網站
      if (confirmed && !confirmed.has(d) && !/(^|\.)gov\.(tw|taipei)$/.test(d)) { pendingDomains.set(d, site); continue; }
      officialDomains.set(d, site);
      for (let i = d.indexOf('.'); i >= 0; i = d.indexOf('.', i + 1)) officialParents.add(d.slice(i + 1));
      // generic：true＝整個機構的網域都是一般單字；陣列＝只有列出的網域是一般單字（例：Microsoft 的 office.com）
      if (site.generic === true || (Array.isArray(site.generic) && site.generic.includes(d))) { genericDomains.add(d); continue; }
      const p = parseHost(d);
      if (p.registrable === d && p.label.length >= 5) {
        labels.push({ label: p.label, skel: skeleton(p.label), domain: d, site });
        if (p.label.length >= 6) stems.push({ stem: p.label, site, domain: d });
      }
    }
    site.kwSet = new Set((site.keywords || []).map((k) => k.replace(/\+$/, '').toLowerCase()));
    site.labelSet = new Set(site.domains.map((d) => parseHost(d).label));
    for (const raw of site.keywords || []) {
      // 「line+」：太常見的短字，只有搭配 points、pay、tw 這類字一起出現才算（line-points.top）
      const needsAffix = raw.endsWith('+');
      const kw = raw.replace(/\+$/, '').toLowerCase();
      keywords.push({ kw, site, needsAffix });
      if (!needsAffix && kw.length >= 6) stems.push({ stem: kw, site, domain: site.domains[0] });
    }
    // stems：夠獨特的品牌字，只要出現在網域開頭或結尾就算（shopeeta.cyou、newebservice.com）
    for (const st of site.stems || []) stems.push({ stem: st, site, domain: site.domains[0] });
    for (const alias of site.aliases || []) {
      const scope = site.anyText ? 'body' : TITLE_ONLY_CATEGORIES.has(site.category) ? 'title' : 'identity';
      claims.push({ alias: normText(alias), display: alias, site, scope, re: aliasRegex(alias) });
    }
  }
  const brandTlds = new Map();
  for (const [tld, name] of Object.entries(BRAND_TLDS)) if (siteByName.has(name)) brandTlds.set(tld, siteByName.get(name));
  const uniqStems = [...new Map(stems.map((x) => [x.stem, x])).values()];
  return {
    officialDomains,
    officialParents,
    pendingDomains,
    genericDomains,
    labels,
    keywords,
    stems: uniqStems,
    claims,
    brandTlds,
    officialCount: officialDomains.size,
    userTrusted: new Set(userTrusted),
    userBlocked: new Set(userBlocked),
    blocklist: blocklist instanceof Set ? blocklist : new Set(blocklist),
    lineIds: lineIds instanceof Set ? lineIds : new Set(lineIds.map(normalizeLineId).filter(Boolean)),
    labelModel: useModel ? LABEL_MODEL : null,
  };
}

/** 英文名稱（Chunghwa Telecom、E.SUN Bank）建立可容忍「字之間混入 1～3 個字元」的比對，抓 lChunghwalTelecom 這類拆字 */
function aliasRegex(alias) {
  const words = alias.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (!/^[\x20-\x7e]+$/.test(alias) || !words.length) return null;
  const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (words.length === 1) return words[0].length >= 4 ? new RegExp(`(?<![a-z])${esc(words[0])}(?![a-z])`) : null;
  // 每個字至少 3 個字母才做容錯比對，避免「au PAY」配到 autopay
  if (words.some((w) => w.length < 3)) return null;
  // 前後不加字界：拆字詐騙會把字母黏在名稱前後（lChunghwalTelecomlCo）
  return new RegExp(words.map(esc).join('([^\\n]{0,3}?)'));
}

function officialUrl(site, domain) {
  const host = site.home || (domain && parseHost(domain).registrable === domain ? 'www.' + domain : domain) || site.domains[0];
  return 'https://' + host + '/';
}

/**
 * 很多人共用的網址（Google 表單、雲端硬碟、短網址、電子報追蹤、免費架站）：
 * 回傳「網站＋這一份內容的代號」，只針對這一份封鎖或信任，不能連累整個網站。不是共用網站就回傳 null。
 */
const SHARED_FORM_HOSTS = /(^|\.)(surveycake\.com|beclass\.com|typeform\.com|jotform\.com|carrd\.co|linktr\.ee|portaly\.cc|notion\.site)$/;
export function sharedKey(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const host = u.hostname.toLowerCase();
  const reg = parseHost(host).registrable;
  const shared = SHORTENERS.has(reg) || ESP_TRACKERS[reg] || SHARED_FORM_HOSTS.test(host)
    || USER_CONTENT_RULES.some((r) => r.host === host || (r.suffix && host.endsWith('.' + r.suffix)))
    || /^(docs|drive|sites|script|forms)\.google\.com$/.test(host);
  if (!shared) return null;
  // 同一份 Google 表單有好幾種網址（/viewform、/formResponse、/u/0/…），用中間那段很長的代號認
  const id = u.pathname.split('/').find((s) => /^[A-Za-z0-9_-]{20,}$/.test(s));
  return `${host}${id ? `/${id}` : u.pathname.replace(/\/+$/, '')}`;
}

function lookupOfficial(host, ctx) {
  const hit = findDomainInSet(host, new SetView(ctx.officialDomains));
  if (hit) return { site: ctx.officialDomains.get(hit), domain: hit };
  const tld = host.split('.').pop();
  if (ctx.brandTlds && ctx.brandTlds.has(tld)) return { site: ctx.brandTlds.get(tld), domain: '.' + tld };
  return null;
}

// 讓 Map 可以直接丟給 findDomainInSet 使用
class SetView {
  constructor(map) { this.map = map; this.size = map.size; }
  has(k) { return this.map.has(k); }
}

function matchUserContent(host, path) {
  return USER_CONTENT_RULES.find((r) => (r.host === host || (r.suffix && host.endsWith('.' + r.suffix))) && (!r.path || r.path.test(path))) || null;
}

function govLabel(host) {
  if (host.endsWith('.gov.tw') || host === 'gov.tw') return '政府機關網站（網址以 .gov.tw 結尾）';
  if (host.endsWith('.edu.tw')) return '學校或學術單位網站（網址以 .edu.tw 結尾）';
  if (host.endsWith('.mil.tw')) return '國軍網站（網址以 .mil.tw 結尾）';
  if (host.endsWith('.go.jp')) return '日本政府機關網站（網址以 .go.jp 結尾）';
  if (host.endsWith('.lg.jp')) return '日本地方政府網站（網址以 .lg.jp 結尾）';
  return null;
}

function affixMatch(token, brand) {
  if (token === brand) return true;
  if (token.startsWith(brand) && BRAND_AFFIX.test(token.slice(brand.length))) return true;
  if (token.endsWith(brand) && BRAND_AFFIX.test(token.slice(0, token.length - brand.length))) return true;
  return false;
}

/** 品牌字被通用字包住（myctbcbanktw、ctbcbankservice）；前後若有其他字（nanshangeneral）則不算 */
function wrappedMatch(s, brand) {
  let i = s.indexOf(brand);
  while (i >= 0) {
    const pre = s.slice(0, i), post = s.slice(i + brand.length);
    if ((pre === '' || AFFIX_SEQ.test(pre)) && (post === '' || AFFIX_SEQ.test(post)) && (pre || post)) return true;
    i = s.indexOf(brand, i + 1);
  }
  return false;
}

// 外觀容易看錯的字元：只差這種字（ctbcbamk、paypa1）比只差一般字母（taiwanplay）更像刻意仿冒
const VISUAL_PAIRS = ['mn', 'nm', 'il', 'li', '1l', 'l1', '1i', 'i1', '0o', 'o0', 'uv', 'vu', 'ce', 'ec', 'gq', 'qg', 'hn', 'nh'];
function visualEdit(a, b) {
  if (a.length !== b.length) {
    // 少打或多打一個重複字母（goggle、shopee→shope）
    const [l, s2] = a.length > b.length ? [a, b] : [b, a];
    for (let i = 0; i < l.length; i++) if (l.slice(0, i) + l.slice(i + 1) === s2) return i > 0 && l[i] === l[i - 1];
    return false;
  }
  const diff = [...a].map((c, i) => (c === b[i] ? null : i)).filter((i) => i !== null);
  if (diff.length === 2 && a[diff[0]] === b[diff[1]] && a[diff[1]] === b[diff[0]]) return true; // 前後對調
  if (diff.length !== 1) return false;
  const i = diff[0];
  // 重複字母換了位置（shoppe／shopee、goggle／google）看起來幾乎一樣
  const doubled = (w) => w[i] === w[i - 1] || w[i] === w[i + 1];
  return VISUAL_PAIRS.includes(a[i] + b[i]) || doubled(a) || doubled(b);
}

/** 網域開頭或結尾是品牌字（可容許一個字的差異） */
function stemAt(label, stem) {
  if (label.length <= stem.length) return null;
  if (label.startsWith(stem)) return 'prefix';
  if (label.endsWith(stem)) return 'suffix';
  if (stem.length >= 7) {
    for (const n of [stem.length - 1, stem.length, stem.length + 1]) {
      if (n < label.length && editDistance(label.slice(0, n), stem, 1) === 1) return 'prefix-typo';
    }
  }
  return null;
}

/** LINE ID 統一成小寫、去掉 @ 與 ~ */
export function normalizeLineId(id) {
  const t = String(id || '').trim().toLowerCase().replace(/^[@~]/, '');
  return /^[a-z0-9._-]{2,40}$/.test(t) ? t : '';
}

/** 解開 %xx 編碼；格式錯誤（例如 %zz）就原樣傳回，不讓一個故意寫壞的連結中斷整個檢查 */
function safeDecode(s) {
  try { return decodeURIComponent(s); } catch { return s; }
}

/** 從 line.me 加好友網址取出 LINE ID（line.me/ti/p/~abc、line.me/R/ti/p/@abc） */
export function lineIdFromUrl(u) {
  if (!/^(www\.)?line\.me$/.test(u.hostname)) return '';
  const m = u.pathname.match(/^\/(?:R\/)?ti\/p\/([^/?#]+)/i);
  return m ? normalizeLineId(safeDecode(m[1])) : '';
}

/**
 * 清單淨化：外部清單（165、TWNIC、自訂網址）裡若混進官方網域、政府網域或「後綴本身」（com.tw），
 * 一律剔除，避免把 google.com、某個 .gov.tw 整個擋掉。
 */
export function isProtectedDomain(domain, ctx) {
  const p = parseHost(domain);
  if (!p.host || !p.label || p.registrable === p.suffix || !p.host.includes('.')) return true;
  const official = lookupOfficial(p.host, ctx);
  if (official) {
    // 雲端儲存空間（xxx.s3.amazonaws.com）的子網域屬於個別使用者，可以單獨封鎖；平台本身（amazonaws.com）不行
    const ugc = USER_CONTENT_RULES.find((r) => r.suffix && p.host.endsWith('.' + r.suffix));
    // s3.amazonaws.com、s3.ap-east-1.amazonaws.com 是共用服務端點，前面接了個別名稱的才是使用者自己的空間
    const endpoint = /^(s3([.-].*)?|storage|www|static|cdn)$/.test(p.host.split('.')[0]);
    return !(ugc && p.host !== ugc.suffix && !endpoint);
  }
  if (govLabel(p.host) || p.host === 'gov.taipei' || p.host.endsWith('.gov.taipei')) return true;
  // 清單項目是官方網域的上層（例如列了 com.tw）
  return ctx.officialParents.has(p.host);
}

function levelFor(score) {
  return score >= DANGER_SCORE ? 'danger' : score >= CAUTION_SCORE ? 'caution' : 'unknown';
}

// ───────────────────────── 網址判斷 ─────────────────────────

// ───────────────────────── 轉址與電子報追蹤連結 ─────────────────────────

// 電子報、行銷信件的點擊追蹤服務：點了會先經過它們，再轉到真正的網站，從連結本身看不出目的地
const ESP_TRACKERS = {
  'benchurl.com': 'Benchmark Email', 'list-manage.com': 'Mailchimp', 'mandrillapp.com': 'Mailchimp', 'sendgrid.net': 'SendGrid',
  'hubspotlinks.com': 'HubSpot', 'mailgun.org': 'Mailgun', 'sparkpostmail.com': 'SparkPost', 'exacttarget.com': 'Salesforce',
  'rs6.net': 'Constant Contact', 'createsend1.com': 'Campaign Monitor', 'cmail19.com': 'Campaign Monitor', 'cmail20.com': 'Campaign Monitor',
  'mjt.lu': 'Mailjet', 'sendibt3.com': 'Brevo', 'sendibm1.com': 'Brevo', 'awstrack.me': 'Amazon SES', 'mlsend.com': 'MailerLite',
  'klclick.com': 'Klaviyo', 'klclick1.com': 'Klaviyo', 'klclick2.com': 'Klaviyo', 'emltrk.com': 'Emailtrack', 'mailtrack.io': 'Mailtrack',
  'mailchi.mp': 'Mailchimp', 'eepurl.com': 'Mailchimp', 'getresponse.com': 'GetResponse', 'acemlna.com': 'ActiveCampaign',
};
// 確定會「轉址」的服務：外層網域是官方的，參數裡的網址才是真正的目的地。
// 只拆這些服務；一般網站帶 ?url= 參數（例如回報表單、網址檢測網站）不是轉址，不能拆。
const REDIRECTORS = [
  { host: /(^|\.)safelinks\.protection\.outlook\.com$/, params: ['url'] },
  { host: /(^|\.)google\.[a-z.]+$/, path: /^\/url$/, params: ['q', 'url'] },
  { host: /^(l|lm)\.facebook\.com$/, path: /^\/l\.php$/, params: ['u'] },
  { host: /^l\.instagram\.com$/, params: ['u'] },
  { host: /(^|\.)linkedin\.com$/, path: /^\/redir\/redirect/, params: ['url'] },
  { host: /(^|\.)youtube\.com$/, path: /^\/redirect$/, params: ['q'] },
  { host: /^steamcommunity\.com$/, path: /^\/linkfilter\//, params: ['url', 'u'] },
  { host: /^slack-redir\.net$/, params: ['url'] },
  { host: /^(www\.)?threads\.(net|com)$/, path: /^\/redirect/, params: ['u', 'url'] },
];

/** 拆出轉址連結裡真正的目的地（Outlook Safe Links、Google 轉址、Facebook 外部連結、Proofpoint…） */
export function unwrapUrl(href) {
  let u;
  try { u = new URL(href); } catch { return null; }
  const host = u.hostname.toLowerCase();
  if (/(^|\.)urldefense\.(com|proofpoint\.com)$/.test(host)) {
    const v3 = href.match(/__(https?:\/\/.+?)__;/);
    if (v3) return v3[1];
    const v2 = u.searchParams.get('u');
    if (v2) { try { return decodeURIComponent(v2.replace(/-/g, '%').replace(/_/g, '/')); } catch { return null; } }
  }
  for (const r of REDIRECTORS) {
    if (!r.host.test(host) || (r.path && !r.path.test(u.pathname))) continue;
    for (const k of r.params) {
      const val = u.searchParams.get(k);
      if (val && /^https?:\/\/[^/]+\.[a-z]{2,}/i.test(val)) return val;
    }
  }
  return null;
}

const SEVERITY = { invalid: 0, skip: 0, official: 1, gov: 1, trusted: 1, unknown: 2, platform: 3, caution: 4, danger: 5 };

/**
 * @param {string} raw 網址
 * @param {object} ctx buildContext() 的結果
 * @param {{domainAgeDays?: number}} extra 額外資訊（例如網域註冊天數）
 */
export function assessUrl(raw, ctx, extra = {}) {
  const v = assessUrlCore(raw, ctx, extra);
  if (v.level === 'invalid' || v.level === 'skip' || (extra.depth || 0) >= 3) return v;
  // 轉址連結：外層可能是官方網域（Outlook、Google），真正的目的地才是重點
  const inner = unwrapUrl(v.url);
  if (inner) {
    const iv = assessUrl(inner, ctx, { ...extra, depth: (extra.depth || 0) + 1 });
    if (iv.level !== 'invalid' && iv.host !== v.host) {
      const note = { text: `這個連結會經過 ${v.displayHost}，點了其實會到 ${iv.displayHost}`, weight: 0 };
      return SEVERITY[iv.level] >= SEVERITY[v.level]
        ? { ...iv, wrapper: v.url, reasons: [...iv.reasons.filter((r) => r.weight > 0), note, ...iv.reasons.filter((r) => r.weight === 0)] }
        : { ...v, reasons: [...v.reasons, note] };
    }
  }
  // 電子報點擊追蹤連結
  const esp = ESP_TRACKERS[v.registrable];
  if (esp && !['official', 'gov', 'trusted', 'danger'].includes(v.level)) {
    const reasons = [{ text: `這是廣告信用的連結（${esp}），看不出最後會連到哪裡`, weight: 15 }, ...v.reasons.filter((r) => r.weight > 0)];
    let u;
    try { u = new URL(v.url); } catch { /* 已檢查過 */ }
    if (u && [...u.searchParams.keys()].some((k) => /^(e|email|mail|uid|recipient|subscriber)$/i.test(k))) {
      reasons.push({ text: '點開這個連結，寄件人就會知道你的信箱有人在看', weight: 0 });
    }
    const score = Math.min(100, v.score + 15);
    return { ...v, tracker: esp, score, level: levelFor(score), reasons };
  }
  return v;
}

function assessUrlCore(raw, ctx, extra = {}) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    return { level: 'invalid', score: 0, url: String(raw), host: '', displayHost: '', registrable: '', reasons: [{ text: '這不是有效的網址', weight: 0 }], match: null, impersonating: null };
  }
  const p = parseHost(u.hostname);
  const out = {
    level: 'unknown', score: 0, url: u.href, host: p.host, displayHost: toUnicodeHost(p.host), registrable: p.registrable,
    reasons: [], match: null, impersonating: null,
  };
  if (!/^https?:$/.test(u.protocol) || !p.host) return { ...out, level: 'skip' };
  if (isPrivateHost(p.host)) return { ...out, level: 'skip', reasons: [{ text: '這是本機或區域網路位址', weight: 0 }] };

  // 1. 使用者自訂封鎖
  const blockedHit = findDomainInSet(p.host, ctx.userBlocked);
  if (blockedHit) return { ...out, level: 'danger', score: 100, source: 'list', userBlocked: true, reasons: [{ text: `你設定過要擋住「${blockedHit}」`, weight: 100 }] };

  // 2. 使用者自訂信任
  const trustedHit = findDomainInSet(p.host, ctx.userTrusted);
  if (trustedHit) return { ...out, level: 'trusted', reasons: [{ text: `你設定過不要檢查「${trustedHit}」，所以我們沒有檢查它。這不代表它安全`, weight: 0 }] };

  // 3. 官方網站清單
  const official = lookupOfficial(p.host, ctx);
  if (official) {
    const { site, domain } = official;
    const match = { name: site.name, category: site.category, domain };
    const lineId = lineIdFromUrl(u);
    if (lineId && ctx.lineIds.has(lineId)) {
      return { ...out, level: 'danger', score: 100, match, reasons: [{ text: `這個 LINE 帳號「${lineId}」在 165 公布的詐騙帳號名單裡，請不要加好友`, weight: 100 }] };
    }
    const ugc = matchUserContent(p.host, u.pathname);
    if (ugc) {
      return {
        ...out, level: 'platform', score: 10, match,
        reasons: [{ text: `這個連結放在「${site.name}」上面，但這一頁是別人自己做的，不是官方網頁（${ugc.note.replace(/（(.*)）$/, '，$1')}）。政府和銀行不會用這種頁面叫你繳費或轉帳。`, weight: 10 }],
      };
    }
    const reasons = [{ text: `「${domain}」是「${site.name}」的官方網站（${site.category}）`, weight: 0 }];
    if (u.protocol === 'http:') reasons.push({ text: '這次連線沒有加密，別人可能看得到你輸入的內容，請不要輸入密碼或卡號', weight: 0 });
    return { ...out, level: 'official', match, reasons };
  }

  // 3.5 財政部公布過的假普發現金網站（內建，不用下載清單）
  const payoutFake = findDomainInSet(p.host, KNOWN_FAKES);
  if (payoutFake) {
    return { ...out, level: 'danger', score: 100, source: 'known', reasons: [{ text: `「${payoutFake}」是財政部 2025 年公布過的假普發現金網站`, weight: 100 }],
      impersonating: { name: '普發現金登記網站', domain: null, url: null, hint: '真正的政府網站，網址以 .gov.tw 結尾（臺北市是 .gov.taipei）' } };
  }

  // 4. 165 涉詐網域清單
  const fraudHit = findDomainInSet(p.host, ctx.blocklist);
  if (fraudHit) {
    return { ...out, level: 'danger', score: 100, source: 'list', reasons: [{ text: `「${fraudHit}」在 165 等單位公布的詐騙網站名單裡`, weight: 100 }] };
  }

  // 線上清單新加入、內建版本還沒有的網站：不算官方，但也不當成冒牌；網頁內容照樣檢查
  if (ctx.pendingDomains && ctx.pendingDomains.size) {
    const hit = findDomainInSet(p.host, new SetView(ctx.pendingDomains));
    if (hit) {
      const site = ctx.pendingDomains.get(hit);
      return { ...out, level: 'unknown', score: 0, pending: site.name, reasons: [{ text: `線上更新的清單把「${hit}」列為「${site.name}」的網站，等下一版擴充功能確認後才會標示為官方`, weight: 0 }] };
    }
  }

  // 機構自己的短網址（cht.tw、cathaybk.tw…）：不是冒牌，但短網址看不出會連到哪裡，也不能說它是官方網頁
  const shortOwner = u.protocol === 'https:' && !u.port && !u.username && Object.hasOwn(OWN_SHORT_HOSTS, p.registrable) && ['', 'tw', 'www'].includes(p.sub) && OWN_SHORT_HOSTS[p.registrable];
  if (shortOwner) {
    return { ...out, level: 'unknown', score: 0, ownShort: shortOwner, reasons: [{ text: `看起來是「${shortOwner}」用的短網址，但我們還沒查到官方公告。短網址看不出最後會連到哪裡，要辦事請自己打開它的官網或 App`, weight: 0 }] };
  }

  // 5. 受管制的政府／學術網域（只有政府機關、學校能申請）
  const gov = govLabel(p.host);
  if (gov) return { ...out, level: 'gov', match: { name: gov, category: '政府機關', domain: p.registrable }, reasons: [{ text: `這是${gov}。這種網址只有政府機關或學校申請得到`, weight: 0 }] };

  // 6. 特徵分析
  const reasons = [];
  const tld = p.host.split('.').pop();
  // .com.tw、.org.tw 等需要公司或組織證件才能註冊；實測詐騙網址中只占 1%，品牌相關的線索減半計分
  const verifiedTw = /^(com|org|net|idv|game|ebiz|club)\.tw$/.test(p.suffix);
  let imp = null; // 冒名線索只取最強的一個，避免同一件事重複加分
  let globalCountry = false; // 跨國品牌在其他國家的網站
  const globalSites = new Set();
  const setImp = (weight, text, site, domain, kind = 'brand') => {
    // 明確的冒名線索（40 分以上）再加 10 分；政府泛稱已經是高分，不另加
    let w = weight + (site && site.domains && weight >= 40 ? 10 : 0);
    if (verifiedTw && kind === 'brand') w = Math.round(w / 2);
    if (!imp || w > imp.weight) imp = { weight: w, text, site, domain, kind };
  };

  const uLabel = toUnicodeLabel(p.label);
  const skel = skeleton(uLabel);
  const subTokens = p.sub ? p.sub.split(/[.\-_]/).filter(Boolean) : [];
  const labelTokens = uLabel.split(/[-_]/).filter(Boolean);
  const hostTokens = p.host.split(/[.\-_]/).filter(Boolean);
  const compactLabel = p.label.replace(/[-_]/g, '');
  const compactHost = p.host.replace(/[.\-_]/g, '');
  const isCommonWord = COMMON_WORDS.has(compactLabel);
  // 網域本身只由 tw、fine、point 這類通用字組成（例：tw-fine.cyou），代表它沒有自己的品牌，前段的品牌名就更可疑
  const genericRegistrable = labelTokens.every((t) => BRAND_AFFIX.test(t) || URL_BAIT_WORDS.has(t));
  // 便宜後綴上的隨機網域，前段又放品牌名（newebpay658.tw-0kj.shop）也一樣可疑
  const subBrandWeight = (genericRegistrable && (labelTokens.includes('tw') || (TLD_RISK[tld] || 0) >= 15)) || (TLD_RISK[tld] || 0) >= 15 ? 45 : 25;

  // 6a. 冒充政府網域（.com.tw 的「tw」是後綴本身，不算）
  const regGovTokens = [...labelTokens, ...(p.suffix === 'tw' ? ['tw'] : [])];
  const allGovTokens = [...subTokens, ...regGovTokens];
  const separated = (toks) => toks.includes('gov') && (toks.includes('tw') || toks.some((t) => CITY_TOKENS.has(t)));
  const concatenated = (toks) => /govtw|twgov/.test(toks.join(''));
  const riskyRegistrable = genericRegistrable || (TLD_RISK[tld] || 0) >= 15;
  if (/(^|\.)gov\.(tw|taipei)\./.test(p.host)) {
    // www.hl.gov.tw.cashform.net：把完整的政府網址放在前段
    setImp(70, `網址前面放了政府網址讓你安心，但其實會連到 ${p.registrable}（真正的政府網址一定以 .gov.tw 結尾）`, { name: '政府機關' }, null, 'gov');
  } else if (separated(regGovTokens) || (separated(allGovTokens) && riskyRegistrable)) {
    // gov-tw.top、mvdis.gov-tw.cc、www.gov.tw.subsidy.cc
    setImp(70, '網址裡有「gov.tw」，但不是政府網站（真正的政府網址一定以 .gov.tw 結尾）', { name: '政府機關' }, null, 'gov');
  } else if (concatenated(regGovTokens) || separated(allGovTokens) || concatenated(allGovTokens)) {
    // opengovtw.com、tw-gov.某公司.com：不是政府網域，但也可能是公民科技或廠商網站
    setImp(45, '網址裡有「gov」「tw」，但不是政府網站（政府網址一定以 .gov.tw 結尾）', { name: '政府機關' }, null, 'gov');
  } else if (allGovTokens.includes('nat') && allGovTokens.includes('tw')) {
    setImp(60, '網址模仿財政部的「nat.gov.tw」，但不是政府網站', { name: '財政部' }, null, 'gov');
  } else if (labelTokens.includes('gov')) {
    setImp(35, '網址裡有「gov」，但不是政府網站', { name: '政府機關' }, null, 'gov');
  } else if (subTokens.includes('gov')) {
    setImp(20, '網址前面有「gov」，但不是政府網站', { name: '政府機關' }, null, 'gov');
  }

  // 普發現金、地方加碼的假登記網站
  const payout = payoutLookalike(compactLabel, compactHost, /^[a-z]{2}$/.test(tld) && !GENERIC_CC.has(tld));
  if (payout) setImp(payout[0], payout[1], { name: '普發現金官網' }, null, 'gov');

  // 6b. 把官方網址藏在前面，或用「-」假裝是官方子網域
  const dotted = '.' + p.host.replace(/[-_]/g, '.') + '.';
  for (const [d, site] of ctx.officialDomains) {
    if (d.split('.')[0].length < 3 || ctx.genericDomains.has(d)) continue;
    const dd = d.replace(/[-_]/g, '.'); // 7-11.com.tw 在 dotted 裡會變成 7.11.com.tw
    const idx = dotted.indexOf('.' + dd + '.');
    if (idx < 0) continue;
    const rest = dotted.slice(idx + dd.length + 2); // 官方網址後面還接了什麼
    if (rest === '') {
      // secure-ctbcbank.com：前面接的是 secure、login 這類字才是典型偽裝
      const prefix = dotted.slice(1, idx).split('.').filter(Boolean);
      const typical = prefix.every((t) => BRAND_AFFIX.test(t) || URL_BAIT_WORDS.has(t));
      setImp(typical ? 65 : 40, `網址用「-」假裝成「${d}」，但其實會連到 ${p.registrable}`, site, d);
    } else if (/^[a-z]{2}\.$/.test(rest)) {
      const cc = rest.slice(0, -1);
      if (site.global && !GENERIC_CC.has(cc)) { globalCountry = true; setImp(15, `可能是「${site.name}」在其他國家的網站（${d}.${cc}）`, site, d); }
      else setImp(45, `網址是「${d}」後面多加了「.${cc}」，不是官方網站`, site, d);
    } else {
      setImp(70, `網址前面放了真的「${d}」讓你安心，但其實會連到 ${p.registrable}`, site, d, 'embed');
    }
  }

  // 6c. 和官方網域名稱相同、外觀相似、差一兩個字
  const sameLabelSites = new Set();
  const countryDomain = (/^[a-z]{2}$/.test(tld) && !GENERIC_CC.has(tld)) || /^(com|co|net|org|ne|or)\.[a-z]{2}$/.test(p.suffix);
  const sameName = (site, domain, label) => {
    sameLabelSites.add(site.name);
    if (site.global && countryDomain) {
      globalCountry = true;
      setImp(15, `可能是「${site.name}」在其他國家的網站（.${p.suffix}），台灣官方網址是 ${domain}`, site, domain);
    } else {
      // 台灣的銀行、政府、支付機構不會換個後綴營業
      setImp(site.sensitive ? 55 : 45, `名稱和「${site.name}」的官網 ${domain} 一樣，但結尾不一樣（這個是 .${p.suffix}）`, site, domain);
    }
  };
  for (const L of ctx.labels) {
    const name = L.site.name;
    if (uLabel === L.label) { sameName(L.site, L.domain, L.label); continue; }
    if (skel === L.skel) {
      setImp(70, `和「${name}」的官網 ${L.domain} 幾乎一樣，只換了長得很像的字，或多了符號`, L.site, L.domain);
      continue;
    }
    // 混有日文、中文字的國際化網域（playstation公式.jp），逐字比對沒有意義
    if (isCommonWord || /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(uLabel)) continue;
    const len = L.skel.length;
    if (Math.abs(skel.length - len) > 2) continue;
    const dist = editDistance(skel, L.skel, 2);
    if (dist === 1) {
      const visual = visualEdit(uLabel.replace(/[-_]/g, ''), L.label);
      const w = len >= 8 ? (visual ? 60 : 40) : len === 7 ? (visual ? 45 : 35) : 20;
      setImp(w, `和「${name}」的官網 ${L.domain} 只差一個字`, L.site, L.domain);
    }
    else if (dist === 2 && len >= 10) setImp(45, `和「${name}」的官網 ${L.domain} 只差兩個字`, L.site, L.domain);
  }

  // 6d. 網域名稱裡帶著官方品牌（ctbcbank-tw.com、shoppe-tw.com）
  // 網域名稱本身就是某個官方品牌（etmall.com 是東森），就不再拆出別的品牌（tmall）
  const ownBrand = sameLabelSites.size > 0;
  for (const L of ctx.labels) {
    if (uLabel === L.label || ownBrand) continue;
    if (labelTokens.length > 1 && L.skel.length >= 6) {
      const near = labelTokens.find((t) => t !== L.label && t.length >= 5 && !COMMON_WORDS.has(t) && editDistance(skeleton(t), L.skel, 1) <= 1
        && (skeleton(t) === L.skel || visualEdit(t, L.label)));
      if (near && labelTokens.some((t) => t !== near && BRAND_AFFIX.test(t))) {
        setImp(50, `網址裡的「${near}」很像「${L.site.name}」的「${L.label}」，又加上「-${labelTokens.filter((t) => t !== near).join('-')}」`, L.site, L.domain);
      }
    }
    const withLabel = labelTokens.some((t) => affixMatch(t, L.label)) || wrappedMatch(compactLabel, L.label);
    const plainCompanions = labelTokens.every((t) => t === L.label || affixMatch(t, L.label) || BRAND_AFFIX.test(t) || URL_BAIT_WORDS.has(t) || L.site.kwSet.has(t));
    if (withLabel && L.site.global && countryDomain) {
      globalCountry = true; // rakuten-card.co.jp、hsbc.com.my
      globalSites.add(L.site.name);
      setImp(15, `可能是「${L.site.name}」在其他國家的網站（${p.registrable}）`, L.site, L.domain);
    } else if (withLabel && (plainCompanions || wrappedMatch(compactLabel, L.label))) {
      setImp(55, `網址裡有「${L.site.name}」的名稱「${L.label}」，但不是官方網站（官方是 ${L.domain}）`, L.site, L.domain);
    } else if (withLabel) {
      // ife-tigerairtw：品牌名稱加上不認得的字，可能是同集團網站，也可能是冒名
      setImp(30, `網址裡有「${L.site.name}」的名稱「${L.label}」，但我們沒辦法確認是不是官方的`, L.site, L.domain);
    } else if (subTokens.some((t) => affixMatch(t, L.label))) {
      setImp(subBrandWeight, `網址前面有「${L.site.name}」的名稱「${L.label}」，但其實會連到 ${p.registrable}`, L.site, L.domain);
    }
  }
  for (const { kw, site, needsAffix } of ctx.keywords) {
    if (sameLabelSites.has(site.name) || globalSites.has(site.name) || (ownBrand && compactLabel !== kw)) continue; // 已在 6c、6d 判斷過
    if (needsAffix) {
      const i = labelTokens.indexOf(kw);
      if (i >= 0 && labelTokens.some((t, j) => j !== i && BRAND_AFFIX.test(t))) {
        setImp(50, `網址用「${kw}」加上「${labelTokens.filter((_, j) => j !== i).join('-')}」，像在冒充「${site.name}」`, site, site.domains[0]);
      }
      continue;
    }
    if (compactLabel === kw) {
      // 關鍵字本身就是官方網域名稱（hsbc.com.hk）→ 依「後綴不同」判斷；不是網域名稱（linepay.tw）→ 直接當冒名
      if (site.labelSet.has(kw)) sameName(site, site.domains[0], kw);
      else setImp(50, `網址用了「${site.name}」的名字「${kw}」，但不是官方網站`, site, site.domains[0]);
      continue;
    }
    const companion = (t) => t === kw || affixMatch(t, kw) || BRAND_AFFIX.test(t) || URL_BAIT_WORDS.has(t) || site.kwSet.has(t);
    if (labelTokens.some((t) => affixMatch(t, kw)) && labelTokens.every(companion)) {
      setImp(50, `網址裡有「${site.name}」的名字「${kw}」，但不是官方網站`, site, site.domains[0]);
    } else if (wrappedMatch(compactLabel, kw)) {
      setImp(50, `網址裡有「${site.name}」的名字「${kw}」，但不是官方網站`, site, site.domains[0]);
    } else if (labelTokens.includes(kw)) {
      // cathay-cube：品牌字加上不認得的字，可能是同集團網站，也可能是冒名
      setImp(30, `網址裡有「${site.name}」的名字「${kw}」，但我們沒辦法確認是不是官方的`, site, site.domains[0]);
    } else if (subTokens.some((t) => affixMatch(t, kw))) {
      setImp(subBrandWeight, `網址前面有「${site.name}」的名字「${kw}」，但其實會連到 ${p.registrable}`, site, site.domains[0]);
    }
  }

  // 6e. 網域開頭或結尾就是品牌字（shopeeta.cyou、newebservice.com、vapeshopee.com、rakutsenaffilike.com）
  if (!isCommonWord && !ownBrand) {
    for (const { stem, site, domain } of ctx.stems) {
      if (sameLabelSites.has(site.name)) continue;
      const where = stemAt(compactLabel, stem);
      if (!where) continue;
      const typo = where === 'prefix-typo';
      // 品牌字後面接的是一個完整的長單字（youtuberepeat），比接上亂碼（shopeeta、shopeelem）更可能是正常網站
      const rest = where === 'suffix' ? compactLabel.slice(0, -stem.length) : compactLabel.slice(stem.length);
      // 含數字的品牌字（pc24）不是一般單字，接什麼字都不像正常網站
      const longWord = rest.length >= 5 && !AFFIX_SEQ.test(rest) && !/\d/.test(stem);
      // 品牌字後面只接 1～3 個亂碼字母（rakutenccb、rakutenxk）：正常的品牌延伸網域通常接完整單字
      const junk = where === 'prefix' && /^[bcdfghjklmnpqrstvwxz]{2,3}$/.test(rest);
      // 品牌字在結尾（ssstwitter、vapeshopee）多半是第三方工具或商店名，只算輕微線索
      setImp(longWord ? 25 : junk ? 50 : where === 'suffix' ? 30 : typo ? 35 : 40, `網址的${where === 'suffix' ? '結尾' : '開頭'}${typo ? '很像' : '就是'}「${site.name}」的「${stem}」，但不是官方網站`, site, domain);
    }
  }

  // 6g. 免費架站平台上，網址路徑用了官方品牌名（xxx.github.io/shopee-coupon/）
  if (p.platform) {
    const pathTokens = new Set(u.pathname.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 4));
    for (const { stem, site, domain } of ctx.stems) {
      if ([...pathTokens].some((t) => t === stem || t.startsWith(stem))) {
        setImp(30, `這一頁用了「${site.name}」的名稱，但放在誰都能架站的平台上，不是官方網站`, site, domain, 'path');
        break;
      }
    }
  }

  // 很可能是官方服務但還沒確認的網域（ibongift.com）：只提醒，不判危險
  const unconfirmed = UNCONFIRMED_SERVICE_DOMAINS[p.registrable];
  if (imp && unconfirmed) {
    imp = { ...imp, weight: Math.min(imp.weight, 30), text: `這個網址常出現在${unconfirmed.service}的簡訊裡，可能是真的，但我們還沒辦法確認；${unconfirmed.how}` };
  }

  // 電商平台上的商店：名稱像品牌，可能是官方授權商店，也可能是冒牌；只提醒確認，不直接判危險
  if (imp && p.commerce) {
    imp = { ...imp, weight: Math.min(imp.weight, 45), text: `${imp.text}。這是電商平台（${p.platform}）上的商店，可能是官方授權商店，也可能是冒牌；請從官網或官方 App 的連結進入` };
  }

  if (imp) {
    reasons.push({ text: imp.text, weight: imp.weight });
    if (imp.site && imp.site.domains) {
      out.impersonating = { name: imp.site.name, domain: imp.domain || imp.site.domains[0], url: officialUrl(imp.site, imp.domain) };
    } else {
      out.impersonating = { name: imp.site.name || '政府機關', domain: null, url: null, hint: '真正的政府網站，網址以 .gov.tw 結尾（臺北市是 .gov.taipei）' };
    }
  }

  // 6f. 一般可疑特徵
  if (TEMP_HOSTS.has(p.registrable) || subTokens.length && /^\d{1,3}(-\d{1,3}){3}$/.test(p.sub)) {
    reasons.push({ text: '這是主機公司給的臨時網址，正規機構不會拿來當官網', weight: 40 });
  }
  if (p.isIp) reasons.push({ text: '網址是一串數字，正規網站幾乎不會這樣', weight: 40 });
  if (u.username || u.password) reasons.push({ text: '網址裡有「@」，前面的字是騙你的，其實會連到 @ 後面的網站', weight: 40 });
  if (p.host.split('.').some((l) => l.startsWith('xn--'))) {
    const uni = toUnicodeHost(p.host);
    if (hasMixedScripts(uni)) reasons.push({ text: `網址混了長得很像英文的外國字母（其實是 ${uni}）`, weight: 45 });
    else reasons.push({ text: `這個網址用了英文以外的文字（${uni}）`, weight: 10 });
  }
  const isShortener = SHORTENERS.has(p.registrable);
  const tldRisk = isShortener || p.platform || globalCountry ? 0 : TLD_RISK[tld] || 0;
  if (tldRisk) {
    const how = tldRisk >= 30 ? '最常用' : tldRisk >= 22 ? '常用' : '較常用';
    reasons.push({ text: `網址結尾是「.${tld}」，台灣的詐騙網站${how}這種結尾`, weight: tldRisk });
  }
  if (p.commerce) reasons.push({ text: `這是電商平台（${p.platform}）上的商店，商店名稱由店家自取`, weight: 0 });
  else if (p.platform) reasons.push({ text: `放在免費架站平台（${p.platform}）上，誰都能做這種網頁`, weight: 25 });
  // 一頁式購物詐騙常用架站程式的網址格式（TWNIC 停止解析的詐騙網址中，/item/代碼/數字.html 就有 134 個）
  const kitPath = ONE_PAGE_KIT_PATHS.find((re) => re.test(u.pathname + u.search));
  if (kitPath && !p.commerce) reasons.push({ text: '這種網址很常見於一頁式購物詐騙，下單前請先查證賣家', weight: 30 });
  // 網域名稱小模型：只在沒有其他冒名線索時補充，且只是輔助分數
  if (ctx.labelModel && !imp && !p.isIp && !p.platform && !isShortener && p.label.length >= 3) {
    const ms = labelScore(p.label, ctx.labelModel);
    if (ms >= ctx.labelModel.t2) reasons.push({ text: '網址的名字像亂打的字，詐騙網站常這樣取名', weight: 25 });
    else if (ms >= ctx.labelModel.t1) reasons.push({ text: '網址的名字有點像詐騙網站常取的名字', weight: 15 });
  }
  if (isShortener) reasons.push({ text: '這是縮短過的網址，看不出真正會連到哪裡', weight: 20 });
  if (u.protocol === 'http:') reasons.push({ text: '這個網站的連線沒有加密，別人可能看得到你輸入的內容', weight: 10 });
  if (u.port && !['80', '443'].includes(u.port)) reasons.push({ text: `網址裡多了一個少見的數字（:${u.port}）`, weight: 10 });
  if (subTokens.length >= 4) reasons.push({ text: '網址前面加了一長串，讓你看不到後面真正的網站', weight: 10 });
  if (p.host.length > 45) reasons.push({ text: '網址特別長', weight: 10 });
  if ((uLabel.match(/-/g) || []).length >= 2) reasons.push({ text: '網址的名字裡有好幾個「-」', weight: 10 });

  const baitTokens = new Set([...hostTokens, ...u.pathname.toLowerCase().split(/[^a-z]+/)].filter((t) => URL_BAIT_WORDS.has(t)));
  if (baitTokens.size) reasons.push({ text: `網址裡有詐騙常用的字：${[...baitTokens].slice(0, 3).map(baitLabel).join('、')}`, weight: Math.min(15, baitTokens.size * 5) });

  if (typeof extra.domainAgeDays === 'number') {
    if (extra.domainAgeDays <= 30) reasons.push({ text: `這個網址 ${extra.domainAgeDays} 天前才申請，剛申請的網址很可能是詐騙`, weight: 40 });
    else if (extra.domainAgeDays <= 90) reasons.push({ text: `這個網址申請還不到三個月（${extra.domainAgeDays} 天）`, weight: 20 });
  }

  const score = Math.min(100, reasons.reduce((sum, r) => sum + r.weight, 0));
  reasons.sort((x, y) => y.weight - x.weight);
  if (!reasons.length) {
    reasons.push({ text: '沒有看到可疑的地方', weight: 0 });
  }
  return { ...out, level: levelFor(score), score, reasons };
}

// ───────────────────────── 網頁內容判斷 ─────────────────────────

// 看不見的字元：零寬空白、零寬連接、字元連接、BOM、軟連字號…詐騙信常塞在字中間躲過濾
export const INVISIBLE_RE = /[\u200b-\u200f\u2060-\u2064\ufeff\u00ad\u180e\u034f\u115f\u1160\u3164\uffa0\ufe00-\ufe0f]/g;

export function normText(s) {
  return String(s || '').replace(INVISIBLE_RE, '').normalize('NFKC').replace(/\s+/g, '').toLowerCase()
    // 逐字夾符號躲比對（普.發.現.金、普-發-一-萬）：連續三個字以上都這樣寫才還原，避免把正常的「信用卡/轉帳」黏在一起
    .replace(/(?:[\u3400-\u9fff][.·・•|_\-*~/^]){2,}[\u3400-\u9fff]/g, (m) => m.replace(/[.·・•|_\-*~/^]/g, ''));
}

function findAny(haystack, words) {
  return words.filter((w) => haystack.includes(normText(w)));
}

/** 機構名稱第一次「以機構身分」出現的位置；「市政府站」「縣政府合法民宿」這種地名、資格不算，找不到回傳 -1 */
const CHAT_CLAIM = /(?:line|賴|好友|客服|專員|專人|小幫手).{0,10}(?:登記|申領|補登|代辦|辦理|協助(?:登記|領取|申請|入帳|您|你)|領取(?:現金|普發|補助|1萬|一萬|10000|資格))|(?:專員|專人|客服).{0,6}(?:代辦|辦理登記|協助(?:登記|領取|申請|入帳))/i;
const CHAT_PROMO = /折價|優惠|折扣|貼圖|最新|消息|資訊|訂閱|掌握|懶人包/;
/** 新聞、整理文章的標題：在問、在整理，不是在受理 */
const newsTitle = (t) => /何時|怎麼|如何|懶人包|一次看|一覽|整理|最快|曝|快看|\?|？|新聞|日報|時報|報導/.test(t);
function speakingAt(haystack, name) {
  const n = normText(name);
  for (let i = haystack.indexOf(n), guard = 0; i >= 0 && guard < 30; i = haystack.indexOf(n, i + n.length), guard++) {
    if (!NOT_SPEAKING.test(haystack.slice(i + n.length, i + n.length + 8))) return i;
  }
  return -1;
}
// 內文「提到」郵局、健保署，不等於網頁自稱是它：商店寫「中華郵政便利包 80 元」、診所寫「健保署特約」、表單寫「請上傳健保署繳費證明」
const MENTION_BEFORE = /(?:上傳|申報|提供|檢附|配送|寄送|運送|運費|宅配|物流|郵寄|合作|依據?|根據|配合)[:：為是由採用使之的]{0,2}$/;
const MENTION_AFTER = /^(?:特約|身分|身份|規定|公告|規範|便利(?:包|箱|袋)|郵寄|寄送|配送|宅配|運費|(?:包裹|掛號|快捷)(?:寄送|配送|郵寄|運費|出貨|\d+元|$)|代收|劃撥|的?(?:新聞|報導|資料|統計))/;
function bodyClaims(body, alias) {
  for (let i = body.indexOf(alias), guard = 0; i >= 0 && guard < 30; i = body.indexOf(alias, i + alias.length), guard++) {
    const after = body.slice(i + alias.length, i + alias.length + 8);
    if (!NOT_SPEAKING.test(after) && !MENTION_AFTER.test(after) && !MENTION_BEFORE.test(body.slice(Math.max(0, i - 6), i))) return true;
  }
  return false;
}
/**
 * 一般商店的結帳頁：有自己的店名，又有好幾個購物的字。配送方式（中華郵政掛號）、電子發票平台、
 * 附近的停車格都只是說明，不是在自稱。催你補繳、說包裹送不到的不算，那是假繳費頁的寫法。
 */
const CART_TERMS = ['購物車', '結帳', '小計', '總計', '運費', '訂單', '收件人', '配送方式', '運送方式', '付款方式', '取貨', '商品', '貨到付款'];
const GENERIC_TITLE = /結帳|付款|繳費|繳納|支付|訂單|購物車|首頁|線上|網路|確認|完成|資料|信用卡|刷卡|查詢|系統|平台|中心|官方|網站|服務|會員|登入|驗證|包裹|快遞|物流|郵件|郵局|配送|投遞|通知|安全|電子|台灣|臺灣|checkout|cart|order|payment|secure|[|\-–—_·:：，,。.()（）!！?？\d]/gi;
const NOT_SHOPPING = /重新(?:投遞|配送|派送|安排)|(?:投遞|配送|派送|送達)(?:失敗|異常|未果)|地址(?:不完整|不詳|有誤|錯誤|不全)|滯留|逾期未繳|尚未繳|補繳|滯納金|欠費|罰/;
const SOCIAL_LOGIN = /(?:line|facebook|臉書|instagram)(?:帳號|投票活動)?[-－|｜]?(?:登入|登錄)|登入(?:您的|你的)?(?:line|facebook|臉書|instagram)(?!快速|註冊)/i;
const FAKE_SEAL = /官網守門員[^。！？\n]{0,14}(?:已(?:檢查|確認|認證|驗證)|認證|通過|安全|放心|官方網站|沒有?問題)|(?:已|經|通過)[^。！？\n]{0,6}官網守門員[^。！？\n]{0,10}(?:檢查|認證|確認|驗證)/;
function isOwnShop(titleText, bodyNorm, allNorm) {
  return titleText.replace(GENERIC_TITLE, '').length >= 2 && CART_TERMS.filter((w) => allNorm.includes(w)).length >= 3 && !NOT_SHOPPING.test(bodyNorm);
}
/** 內文直接以機構身分說話：整頁一開頭就是它的名字，或「中華郵政通知您」 */
function speaksInBody(body, alias) {
  for (let i = body.indexOf(alias), guard = 0; i >= 0 && guard < 30; i = body.indexOf(alias, i + alias.length), guard++) {
    if (i < 6 || /^(?:通知|提醒|關心|感謝|歡迎|客服|官方|貴客|您好|您的)/.test(body.slice(i + alias.length))) return true;
  }
  return false;
}
function findGov(haystack) {
  const w = GOV_ALIASES.find((x) => speakingAt(haystack, x) >= 0);
  if (!w || !/^[鄉鎮市區]公所$/.test(w)) return w || null;
  // 「台東縣海端鄉公所」只取「海端鄉公所」；「請至頭城鎮公所」不要連「至」一起抓
  const at = speakingAt(haystack, w);
  const name = haystack.slice(Math.max(0, at - 3), at).match(/(?:(?![縣市至請向到由洽於在往是和及的])[\u4e00-\u9fff]){1,3}$/);
  return name ? name[0] + w : w;
}

// 「普發現金…登記／領取資格／尚未領取」：在叫你辦事，不只是提到
const ACTIVE_WORDS = /登記|領取|申領|申請|補登|資格|尚未領|未領|待領|到期|失效|兌換|入帳失敗|補發|請領/;
const ACTIVE_CASH = /(?:普發|振興|禮金|紅包|補助|現金|\d{4,6}元|[\d一二兩]萬元?).{0,14}(?:登記|領取|申領|補登|領取資格|尚未領|未領|待領|入帳失敗)|(?:登記|申領|補登|領取).{0,8}(?:普發|振興|禮金|紅包|補助|現金)/;
function activeProgram(body, name) {
  for (let i = body.indexOf(name), guard = 0; i >= 0 && guard < 30; i = body.indexOf(name, i + name.length), guard++) {
    if (ACTIVE_WORDS.test(body.slice(Math.max(0, i - 10), i + name.length + 16))) return true;
  }
  return false;
}

/** 找出「轉帳／匯款到某帳號」的指示（關鍵字後面不遠處出現 10–16 位數字） */
export function findTransferInstruction(text) {
  const t = String(text || '').replace(/[​-‏﻿]/g, '');
  const lower = t.toLowerCase();
  for (const kw of TRANSFER_KEYWORDS) {
    let idx = lower.indexOf(kw.toLowerCase());
    let guard = 0;
    while (idx >= 0 && guard++ < 50) {
      const windowText = t.slice(idx, idx + 90);
      const m = windowText.match(/\d[\d\s-]{8,24}\d/g) || [];
      for (const run of m) {
        const digits = run.replace(/\D/g, '');
        // 02-2322-8000、0800-000-321、04-2228-9111 這種是電話；前面寫著電話、專線的也是
        const phone = /^09\d{8}$/.test(digits) || (/^0[2-8]/.test(run) && digits.length <= 10 && /[-\s]/.test(run)) || /(?:電話|專線|洽詢|請洽|撥打|致電|傳真|TEL)[^\d]{0,6}$/i.test(windowText.slice(0, windowText.indexOf(run)));
        if (digits.length >= 10 && digits.length <= 16 && !phone) return { keyword: kw, sample: windowText.trim().slice(0, 60) };
      }
      idx = lower.indexOf(kw.toLowerCase(), idx + kw.length);
    }
  }
  // 「(822) 1234-5678-9012」這種銀行代碼加帳號的寫法
  const bankCode = t.match(/[（(]\s*\d{3}\s*[)）]\s*[-－:：]?\s*(\d[\d\s-]{9,22}\d)/);
  if (bankCode && bankCode[1].replace(/\D/g, '').length >= 10) return { keyword: '銀行代碼', sample: bankCode[0].trim().slice(0, 60) };
  return null;
}

function findStoreCode(text) {
  const t = String(text || '');
  for (const kw of STORE_CODE_KEYWORDS) {
    const idx = t.toLowerCase().indexOf(kw.toLowerCase());
    if (idx < 0) continue;
    const windowText = t.slice(idx, idx + 80);
    if (/[A-Z0-9]{8,20}/.test(windowText.slice(kw.length)) && /\d{4,}/.test(windowText)) return { keyword: kw };
  }
  return null;
}

function findCrypto(text) {
  const t = String(text || '');
  const hasKw = CRYPTO_KEYWORDS.some((k) => t.toLowerCase().includes(k.toLowerCase()));
  if (!hasKw) return null;
  if (/\bT[1-9A-HJ-NP-Za-km-z]{33}\b/.test(t)) return { kind: 'TRON（USDT-TRC20）錢包地址' };
  if (/\b0x[a-fA-F0-9]{40}\b/.test(t)) return { kind: '以太坊（ERC20）錢包地址' };
  if (/\b(bc1[a-z0-9]{25,59}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})\b/.test(t)) return { kind: '比特幣錢包地址' };
  return null;
}

// ───────── 網頁上的 QR Code ─────────
/** EMVCo 付款碼（000201 開頭）：讀出收款商家名稱與金額 */
function parseEmv(t) {
  const out = {};
  let i = 0;
  while (i + 4 <= t.length) {
    const id = t.slice(i, i + 2), len = Number(t.slice(i + 2, i + 4));
    if (!/^\d{2}$/.test(id) || !Number.isInteger(len)) return null;
    const v = t.slice(i + 4, i + 4 + len);
    if (v.length !== len) return null;
    if (id === '59') out.merchant = v.trim();
    if (id === '54') out.amount = v;
    if (id === '53') out.currency = v;
    i += 4 + len;
  }
  return i === t.length ? out : null;
}

/**
 * 分析網頁上 QR Code 的內容（由背景解碼後傳進來的文字）
 * @returns {{ urls: string[], pay: object|null, crypto: string|null, lineIds: string[], chat: number, items: {kind: string, display: string}[] }}
 */
export function analyzeQr(texts) {
  const out = { urls: [], pay: null, crypto: null, lineIds: [], chat: 0, items: [] };
  for (const raw of (texts || []).slice(0, 10)) {
    const t = String(raw || '').trim().slice(0, 4000);
    if (!t) continue;
    if (/^TWQRP:\/\//i.test(t)) {
      out.pay = out.pay || { kind: 'TWQR', display: '台灣 Pay（TWQR）付款／轉帳碼' };
      out.items.push({ kind: 'pay', display: '台灣 Pay（TWQR）付款／轉帳碼' });
      continue;
    }
    if (/^000201/.test(t)) {
      const emv = parseEmv(t);
      if (emv) {
        const display = `行動支付付款碼${emv.merchant ? `（收款方：${emv.merchant}）` : ''}${emv.amount ? `，金額 ${emv.amount}` : ''}`;
        out.pay = out.pay || { kind: 'EMV', merchant: emv.merchant || null, amount: emv.amount || null, display };
        out.items.push({ kind: 'pay', display });
        continue;
      }
    }
    // 加密貨幣錢包（只有地址，或 bitcoin:、ethereum:、tron: 開頭）
    const wallet = t.replace(/^(bitcoin|ethereum|tron|usdt):/i, '').split(/[?&]/)[0];
    const cryptoKind = /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(wallet) ? 'TRON（USDT-TRC20）錢包地址'
      : /^0x[a-fA-F0-9]{40}$/.test(wallet) ? '以太坊（ERC20）錢包地址'
        : /^(bc1[a-z0-9]{25,59}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/.test(wallet) ? '比特幣錢包地址' : null;
    if (cryptoKind) {
      out.crypto = out.crypto || cryptoKind;
      out.items.push({ kind: 'crypto', display: cryptoKind });
      continue;
    }
    const lineScheme = t.match(/^line:\/\/ti\/p\/([^/?#\s]+)/i);
    if (lineScheme) {
      const id = normalizeLineId(safeDecode(lineScheme[1]));
      if (id) out.lineIds.push(id);
      out.chat++;
      out.items.push({ kind: 'chat', display: `LINE 加好友${id ? `（${id}）` : ''}` });
      continue;
    }
    const m = t.match(/^(https?:\/\/[^\s"'<>]+)/i) || t.match(/^((?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s"'<>]*)?)$/i);
    if (m) {
      const url = /^https?:/i.test(m[1]) ? m[1] : 'https://' + m[1];
      let u;
      try { u = new URL(url); } catch { continue; }
      const id = lineIdFromUrl(u);
      if (id || /^(lin\.ee|liff\.line\.me|t\.me)$/i.test(u.hostname) || (/^(www\.)?line\.me$/i.test(u.hostname) && /^\/(R\/)?ti\//i.test(u.pathname))) {
        if (id) out.lineIds.push(id);
        out.chat++;
        out.items.push({ kind: 'chat', display: `${u.hostname === 't.me' ? 'Telegram' : 'LINE'} 加好友${id ? `（${id}）` : ''}` });
      }
      out.urls.push(url);
      out.items.push({ kind: 'url', display: url.slice(0, 120) });
      continue;
    }
    out.items.push({ kind: 'text', display: t.slice(0, 60) });
  }
  return out;
}

/** host 本身或上層網域在清單（物件或陣列）中 */
function hostIn(host, list) {
  if (!host) return null;
  const has = Array.isArray(list) ? (h) => list.includes(h) : (h) => Object.prototype.hasOwnProperty.call(list, h);
  let h = host;
  while (h && h.includes('.')) {
    if (has(h)) return Array.isArray(list) ? h : list[h];
    h = h.slice(h.indexOf('.') + 1);
  }
  return null;
}
const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase(); } catch { return ''; } };

/** 正確的繳費管道（依繳費名目，找不到時依自稱的機構） */
export function paymentChannels(text, claimSite) {
  const t = String(text || '');
  const byClaim = claimSite && claimSite.domains
    ? { topic: claimSite.name, items: [{ name: `${claimSite.name}官方網站`, url: officialUrl(claimSite) }, { name: '或使用該機構的官方 App、客服電話（請自己查，不要用訊息裡的電話）' }] }
    : null;
  // 自稱的是公司（電信、銀行、購物…）時，直接請他到那家公司的官網；政府、公用事業、物流再依繳費名目
  if (byClaim && !['政府機關', '公用事業', '物流'].includes(claimSite.category)) return byClaim;
  for (const c of PAYMENT_CHANNELS) if (c.match.test(t)) return { topic: c.topic, items: c.items };
  return byClaim;
}

/** 從網頁原始碼找「複製自某官網」的痕跡：canonical、og:url、<base>、直接載入官網的 Logo／樣式／程式 */
function copiedFrom(copy, ctx, base) {
  if (!copy) return null;
  const officialOf = (host, isResource) => {
    if (!host || parseHost(host).registrable === base.registrable) return null;
    const off = lookupOfficial(host, ctx);
    // 支付品牌（台灣 Pay、街口…）的 Logo 常出現在一般商店的結帳頁，載入它們的圖片不算抄襲
    if (off && isResource && off.site.category === '支付') return null;
    if (off && (off.site.sensitive || govLabel(host))) return { site: off.site, domain: off.domain };
    const g = govLabel(host);
    if (g) return { site: null, domain: parseHost(host).registrable, gov: g };
    return null;
  };
  const HOW = { canonical: '網頁裡留著的正式網址', ogUrl: '網頁的分享資訊', baseHref: '網頁的設定' };
  for (const k of ['canonical', 'ogUrl', 'baseHref']) {
    const o = officialOf(hostOf(copy[k]));
    if (o) return { ...o, how: `${HOW[k]}寫的是 ${hostOf(copy[k])}` };
  }
  // 直接從官網載入資源：Logo、樣式表、程式算 2 分，其他圖片 1 分；累計 2 分以上才算
  const tally = new Map();
  for (const r of copy.resources || []) {
    if (!r || !r.host || COMMON_EMBED_HOSTS.test(r.host) || hostIn(r.host, GATEWAY_HOSTS)) continue;
    const o = officialOf(r.host, true);
    if (!o) continue;
    const key = o.site ? o.site.name : o.domain;
    const prev = tally.get(key) || { ...o, points: 0, hosts: new Set() };
    prev.points += r.logo || r.kind === 'css' || r.kind === 'script' || r.kind === 'icon' ? 2 : 1;
    prev.hosts.add(r.host);
    tally.set(key, prev);
  }
  const best = [...tally.values()].sort((a, b) => b.points - a.points)[0];
  if (best && best.points >= 2) return { site: best.site, domain: best.domain, gov: best.gov, how: `網頁直接拿 ${[...best.hosts][0]} 的 Logo 或版面來用` };
  return null;
}

/** 圖片比對：網站圖示或頁首 Logo 和某個官網的一模一樣（signals.logo 由背景比對官網 Logo 指紋得到） */
function logoCopy(matches, ctx, base) {
  for (const m of matches || []) {
    if (!m) continue;
    const how = m.kind === 'icon' ? '網站的小圖示和官網一模一樣' : '網頁上方的 Logo 和官網一模一樣';
    if (m.gov && !m.domain) return { site: null, domain: null, gov: true, how: `${how}（政府網站共用的圖示）`, viaLogo: true };
    const site = m.domain ? ctx.officialDomains.get(m.domain) : null;
    if (!site || parseHost(m.domain).registrable === base.registrable) continue;
    if (m.kind !== 'icon' && site.category === '支付') continue; // 結帳頁常放支付品牌 Logo
    return { site, domain: m.domain, how: how, viaLogo: true };
  }
  return null;
}

/**
 * 裝置端 AI 說「頁面自稱是 X」時，X 必須在網頁文字裡找得到根據（避免 AI 憑空捏造）：
 * 中文名稱至少四成的字出現在網頁上（「北市停管處」對「臺北市停車管理工程處」），英文名稱至少一個 4 個字母以上的字出現在網頁上
 */
export function aiGrounded(org, text) {
  const t = String(text || '').toLowerCase().replace(/臺/g, '台');
  const o = String(org || '').toLowerCase().replace(/臺/g, '台');
  const cjk = [...new Set(o.match(/[\u3400-\u9fff\u3040-\u30ff]/g) || [])];
  if (cjk.length >= 2) return cjk.filter((c) => t.includes(c)).length / cjk.length >= 0.4;
  const STOP = new Set(['bank', 'card', 'service', 'services', 'center', 'centre', 'office', 'company', 'corporation', 'limited', 'government', 'online', 'official', 'payment']);
  return (o.match(/[a-z]{4,}/g) || []).some((w) => !STOP.has(w) && t.includes(w));
}

/** 文字裡的金額（NT$120、120 元、120円），回傳最小的正數 */
function smallestAmount(text) {
  let min = null;
  for (const m of String(text || '').matchAll(/(?:NT\$|NTD|新台幣|新臺幣|台幣|臺幣|＄|\$|¥)\s*([\d,]{1,7})|([\d,]{1,7})\s*(?:元|圓|円)(?![年月日])/g)) {
    const n = Number((m[1] || m[2]).replace(/,/g, ''));
    if (n > 0 && (min === null || n < min)) min = n;
  }
  return min;
}

/**
 * @param {object} signals 內容腳本收集的頁面資訊
 *   title, siteName, identityText（h1、Logo、頁首）, bodyText
 *   fields  頁面上有哪些欄位 { card, cvv, expiry, password, otp, idNumber, bankAccount }
 *   typed   使用者正在輸入的內容「看起來像」什麼 { card（通過卡號檢查碼）, idNumber（通過身分證檢查碼）}，只有是非值，不含內容
 *   links   { apk: 有 APK 下載連結, chat: LINE／Telegram 加好友連結數, lineIds: 頁面上的 LINE ID }
 *   exfil   網頁程式把資料送往 Telegram／Discord 時的名稱
 *   formHosts 表單送出的目的網站
 *   isHttp  是否未加密
 *   copy    抄襲痕跡 { canonical, ogUrl, baseHref, resources: [{ host, kind: img|css|script|icon, logo }] }
 *   gateways 網頁裡嵌入的 iframe 網域（正規金流的刷卡欄位放在 iframe 裡）
 *   exfilLive 網頁程式把剛輸入的卡號／驗證碼傳出去 { host, kind: card|otp, beforeSubmit }（只有目的網域與是非值）
 *   qr      網頁上 QR Code 解碼出來的文字（背景解碼）
 *   logo    網站圖示、頁首 Logo 和官網 Logo 指紋相同的結果 [{ site, domain, gov, kind: icon|logo, distance }]
 *   frames  別的網站的內嵌框架 [{ url, host, fields, typed, title, identityText, bodyText, claimAction }]（背景已去掉金流、銀行驗證、官方與太小的框架）
 *   claimAction 頁面上「立即登記」「領取」這類按鈕的文字（連到政府網站的不算）
 *   now     測試用的日期
 *   ai      裝置端 AI 判讀頁面自稱的機構 { org: 網頁上的寫法, official: 正式名稱, isGov, topic }（Chrome 內建模型；只在關鍵字找不到時使用）
 * @param {object} ctx
 * @param {object} base assessUrl() 的結果
 */
export function assessPage(signals, ctx, base) {
  if (!base || ['official', 'gov', 'trusted', 'skip', 'invalid'].includes(base.level)) return { ...base, page: null };
  const f = { ...(signals.fields || {}) };
  if (signals.typed && signals.typed.card) f.card = true;
  for (const k of ['idNumber', 'nhiCard', 'payoutAccount']) if (signals.typed && signals.typed[k]) f[k] = true;
  const frames = (Array.isArray(signals.frames) ? signals.frames : []).filter((x) => x && x.host && x.fields).slice(0, 6);
  const qr = analyzeQr(signals.qr);
  const links = { ...(signals.links || {}) };
  if (qr.lineIds.length) links.lineIds = [...(links.lineIds || []), ...qr.lineIds];
  if (qr.chat) links.chat = (links.chat || 0) + qr.chat;
  const titleText = normText(`${signals.title || ''} ${signals.siteName || ''}`);
  const identityText = titleText + normText(signals.identityText);
  const bodyNorm = normText(signals.bodyText);
  const allNorm = identityText + bodyNorm;
  const rawBody = `${signals.identityText || ''}\n${signals.bodyText || ''}`;

  // 表單放在別的網站的內嵌框架裡：主頁面自稱政府或機構、又叫你登記或繳費，框架裡的欄位就算這個頁面在要。
  // 一般商店嵌入的刷卡框架、新聞裡的廣告框架不算（框架自己在冒充誰，後面另外判斷）
  let framed = null;
  if (frames.length) {
    const headNorm = `${titleText}${normText(signals.identityText)}`;
    const claimsHead = detectHandout(`${signals.title || ''} ${signals.identityText || ''}`) || findGov(headNorm)
      || ctx.claims.some((c) => c.site.sensitive && c.alias && headNorm.includes(c.alias));
    if (claimsHead && /登記|申請|領取|申領|補登|繳費|繳納|付款|驗證|查詢|入帳|認證|登入/.test(headNorm) && !/懶人包|一次看|新聞|記者|何時|怎麼/.test(headNorm)) {
      framed = frames[0];
      for (const x of frames) for (const [k, v] of Object.entries(x.fields)) if (v) f[k] = true;
    }
  }

  // 這個頁面「要什麼」
  const transfer = findTransferInstruction(rawBody);
  const storeCode = findStoreCode(rawBody);
  const crypto = findCrypto(rawBody);
  const asks = [];
  if (f.card || f.cvv || f.expiry) asks.push('信用卡資料');
  if (f.bankAccount) asks.push('銀行帳號');
  if (transfer) asks.push('轉帳');
  if (storeCode) asks.push('超商代碼繳費');
  if (crypto) asks.push('虛擬貨幣轉帳');
  if (qr.pay) asks.push('掃碼付款／轉帳');
  if (qr.crypto && !crypto) asks.push('虛擬貨幣轉帳');
  const money = asks.length > 0;
  const creds = [];
  if (f.password) creds.push('密碼');
  if (f.otp) creds.push('簡訊驗證碼');
  if (f.idNumber) creds.push('身分證字號');
  if (f.nhiCard) creds.push('健保卡號');
  if (f.payoutAccount && !f.bankAccount) creds.push('入帳帳號');
  if (f.bankAccount) creds.push('網銀帳號');
  if (f.pin) creds.push('提款卡密碼');

  const ownShop = Boolean(f.card || f.cvv) && !(f.nhiCard || f.payoutAccount || f.pin) && isOwnShop(titleText, bodyNorm, allNorm);

  const ownName = /協會|基金會|學會|公會|工會|教會|之家|補習|安親|美語|幼兒園|駕訓|診所|旅行社|民宿/.test(titleText) && !NOT_SHOPPING.test(bodyNorm);
  // 這個頁面「自稱是誰」
  let claim = null;
  for (const c of ctx.claims) {
    const where = c.scope === 'title' ? titleText : c.scope === 'identity' ? identityText : allNorm;
    if (c.site.name === base.pending) continue;
    if (!c.alias) continue;
    if (c.scope === 'body' && /國稅局|財政部/.test(c.alias) && /捐款|捐贈|捐助/.test(identityText) && !identityText.includes(c.alias) && !/退稅|退款|待領|補稅|欠稅/.test(allNorm)) continue;
    if (ownShop && c.scope === 'body' && !identityText.includes(c.alias) && !speaksInBody(bodyNorm, c.alias)) continue;
    const gov = c.site.category === '政府機關';
    if (gov && ownName && c.scope === 'body' && !identityText.includes(c.alias) && !speaksInBody(bodyNorm, c.alias)) continue;
    if (c.scope === 'body' && !identityText.includes(c.alias) ? bodyClaims(bodyNorm, c.alias) : gov ? speakingAt(where, c.alias) >= 0 : where.includes(c.alias)) { claim = c; break; }
  }
  // 抄襲官網的痕跡：就算機構名稱做成圖片、文字讀不到，也等於自稱是那個官網
  const copied = copiedFrom(signals.copy, ctx, base) || logoCopy(signals.logo, ctx, base);
  if (!claim && copied && copied.site) claim = { display: copied.site.name, site: copied.site, viaCopy: true };
  // 裝置端 AI 判讀（只有關鍵字找不到自稱機構時才會有；名稱要在網頁上找得到根據）
  let aiClaim = null, aiGov = null;
  const ai = signals.ai && signals.ai.org && aiGrounded(signals.ai.org, `${signals.title || ''}\n${rawBody}`) ? signals.ai : null;
  if (!claim && ai) {
    // 先用 AI 給的正式名稱對照官方清單（「北市停管」→ 臺北市停車管理工程處），再用網頁上的寫法
    for (const name of [ai.official, ai.org].filter(Boolean)) {
      const n = normText(name), lower = String(name).toLowerCase();
      aiClaim = ctx.claims.find((c) => c.alias && n.includes(c.alias)) || ctx.claims.find((c) => c.re && c.re.test(lower)) || null;
      if (aiClaim) break;
    }
    if (!aiClaim && ai.isGov) aiGov = String(ai.official || ai.org).slice(0, 40);
  }
  // 補助名目（運動幣、普發現金…）本身就代表「自稱政府」
  // 政府發錢（普發現金、縣市與鄉鎮加碼）：標題、大標題寫的才是「這個頁面在做這件事」；只有內文提到，多半是新聞或公告
  const headHandout = detectHandout(`${signals.title || ''} ${signals.siteName || ''} ${signals.identityText || ''}`);
  const handout = headHandout || detectHandout(signals.bodyText);
  // 內文只是提到（「普發一萬 全館85折」「普發現金入帳日整理」）不算；寫在標題，或內文叫你登記、說你還沒領，才算
  const bodyProgram = findAny(bodyNorm, GOV_PROGRAMS).find((p) => activeProgram(bodyNorm, normText(p)));
  const govProgram = findAny(identityText, GOV_PROGRAMS)[0] || bodyProgram || (headHandout && headHandout.label) || (handout && handout.claim && ACTIVE_CASH.test(bodyNorm) && handout.label) || null;
  const govStrong = findGov(identityText);
  const govBody = govStrong || (ownShop ? null : findGov(bodyNorm)) || govProgram;
  // 「逾期未繳者另行通知」是社區、補習班寫的規則，不是在說你欠錢
  const payThemes = findAny(ownShop ? identityText : allNorm.replace(/(?:逾期|尚)未繳(?:納|費)?(?:者|時|的話)/g, ''), PAYMENT_THEMES);
  const benefitThemes = findAny(allNorm, BENEFIT_THEMES).filter((t) => govProgram || !GOV_PROGRAMS.includes(t));
  const themes = [...payThemes, ...benefitThemes];
  const headProgram = Boolean(headHandout || findAny(identityText, GOV_PROGRAMS)[0]);
  // 信用合作社、農會、診所的頁面也會在公告裡提到普發現金、健保署，旁邊剛好有自己的登入或掛號欄位
  const verifiedTw = /\.(com|org|net)\.tw$/.test(base.registrable || '');
  const mildFields = !(f.card || f.cvv || f.otp || f.pin);
  const passingProgram = verifiedTw && mildFields && !headProgram;
  const passingClaim = Boolean(claim && verifiedTw && mildFields && !claim.viaCopy && claim.scope === 'body' && !identityText.includes(claim.alias));
  // 商店結帳頁打著「普發一萬 全館85折」：是促銷，不是政府登記頁（標題寫普發的不算）
  const shopPage = !headProgram && Boolean(f.card || f.cvv) && !(f.idNumber || f.nhiCard || f.payoutAccount || f.bankAccount || f.pin)
    && (allNorm.match(/購物車|結帳|訂單|運費|商品|滿額|滿\d+|全館|\d折|折扣/g) || []).length >= 2;
  const newsLike = /記者|報導|懶人包|編輯|一次看|新聞|專欄|發布時間|更新時間|整理/.test(allNorm);
  const strongCreds = f.otp || f.idNumber || f.bankAccount || f.card || f.cvv || f.nhiCard || f.payoutAccount || f.pin;

  const reasons = [];
  let impersonating = base.impersonating;
  const asksText = asks.join('、');
  const add = (w, text, layer = 'content') => { reasons.push({ text, weight: w, layer }); };
  const govImp = (name) => ({ name, domain: null, url: null, hint: '真正的政府網站，網址以 .gov.tw 結尾（臺北市是 .gov.taipei）' });

  if (copied) {
    const who = copied.site ? `「${copied.site.name}」官網` : copied.domain ? `政府網站 ${copied.domain}` : '政府網站';
    const strong = money || creds.length;
    if (strong) {
      add(85, `這個網頁是從${who}複製來的（${copied.how}），卻在 ${base.displayHost} 要你提供${[...new Set([...asks, ...creds])].join('、')}`, 'visual');
    } else if (copied.viaLogo) {
      // 只有 Logo 相同、沒要錢或密碼（例如新聞、介紹文章）：只記錄，不加分
      reasons.push({ text: `這個網頁的${copied.how.replace(/（.*）$/, '')}`, weight: 0 });
    } else {
      add(40, `這個網頁看起來是從${who}複製來的（${copied.how}），但網址是 ${base.displayHost}`, 'visual');
    }
    if (strong || !copied.viaLogo) impersonating = copied.site ? { name: copied.site.name, domain: copied.site.domains[0], url: officialUrl(copied.site) } : govImp(copied.domain ? `政府網站 ${copied.domain}` : '政府機關');
  }

  if (money && claim && !claim.viaCopy) {
    add(85, `頁面自稱是「${claim.display}」，要你提供${asksText}，但 ${base.displayHost} 不是「${claim.site.name}」的官方網站（官方是 ${claim.site.domains[0]}）`);
    impersonating = { name: claim.site.name, domain: claim.site.domains[0], url: officialUrl(claim.site) };
  } else if (money && govStrong) {
    add(85, `頁面自稱是「${govStrong}」，要你提供${asksText}，但這不是政府網站（政府網站的網址以 .gov.tw 結尾）`);
    impersonating = govImp(govStrong);
  } else if (money && shopPage) {
    add(35, `這個頁面要你提供${asksText}，但我們不認識 ${base.displayHost} 這個網站。付錢前，先確認是不是你要去的店`);
  } else if (money && govProgram) {
    add(passingProgram ? 35 : 85, `頁面以政府的「${govProgram}」名義要你提供${asksText}，但這不是政府網站。政府發補助、運動幣、普發現金，都不會要你先付錢或給卡號。`);
    impersonating = govImp(`${govProgram}主辦機關`);
  } else if (money && themes.length && govBody) {
    add(85, `頁面以「${themes[0]}」名義、提到「${govBody}」，要你提供${asksText}，但這不是政府網站`);
    impersonating = govImp(govBody);
  } else if (money && benefitThemes.length) {
    add(60, `頁面以「${benefitThemes.slice(0, 2).join('、')}」等領獎名義要你提供${asksText}。正規抽獎、點數兌換不會要你先付錢或轉帳。`);
  } else if (money && payThemes.length) {
    add(55, `頁面以「${payThemes.slice(0, 2).join('、')}」等名義要你提供${asksText}，但我們不認識 ${base.displayHost} 這個網站`);
  } else if (money) {
    add(35, `這個頁面要你提供${asksText}，但我們不認識 ${base.displayHost} 這個網站。付錢前，先確認是不是你要去的店`);
  }

  if (!claim && !govStrong && !govProgram && (aiClaim || aiGov)) {
    const what = [...new Set([...asks, ...creds])].join('、');
    if (aiClaim && (money || (creds.length && aiClaim.site.sensitive))) {
      add(money ? 70 : 60, `電腦裡的 AI 看過後認為：頁面自稱是「${ai.org}」（${aiClaim.site.name}），要你提供${what}，但 ${base.displayHost} 不是官方網站（官方是 ${aiClaim.site.domains[0]}）`);
      if (!impersonating) impersonating = { name: aiClaim.site.name, domain: aiClaim.site.domains[0], url: officialUrl(aiClaim.site) };
    } else if (aiGov && (money || strongCreds)) {
      add(65, `電腦裡的 AI 看過後認為：頁面以政府機關「${aiGov}」的名義要你提供${what}，但這不是政府網站（政府網站的網址以 .gov.tw 結尾）`);
      if (!impersonating) impersonating = govImp(aiGov);
    }
  }

  if (creds.length && ((claim && claim.site.sensitive) || govStrong || (govProgram && strongCreds))) {
    const who = claim ? claim.display : govStrong || govProgram;
    const lead = claim || govStrong ? `頁面自稱是「${who}」` : `頁面以政府的「${who}」名義`;
    const passing = !govStrong && (claim ? passingClaim : passingProgram);
    // 只有一般的帳號密碼框，機關名稱又只出現在內文（公告、新聞、合作單位）：提醒就好。銀行、水電照舊
    const loginOnly = !strongCreds && !money && (claim ? claim.site.category === '政府機關' && !claim.viaCopy && !identityText.includes(claim.alias || '\u0000') : newsLike);
    // 「頭城鎮公所盃路跑 報名」：公所名稱是活動名稱的一部分，報名表要身分證是為了保險
    const eventForm = !claim && govStrong && !headHandout && /(?:公所|政府|縣府|市府)盃|路跑|馬拉松|比賽|競賽|研習|課程|講座|營隊|夏令營|活動報名|報名表/.test(identityText) && !(f.card || f.cvv || f.otp || f.pin || f.payoutAccount || f.bankAccount);
    add(passing || eventForm ? 40 : loginOnly ? (headProgram && newsTitle(identityText) ? 15 : 40) : 80, `${lead}，要你輸入${creds.join('、')}，但這不是官方網站`);
    if (!impersonating) impersonating = claim ? { name: claim.site.name, domain: claim.site.domains[0], url: officialUrl(claim.site) } : govImp(claim || govStrong ? who : `${who}主辦機關`);
  } else if (f.password && !newsLike && SOCIAL_LOGIN.test(titleText)) {
    const alone = titleText.replace(/line|facebook|臉書|instagram|帳號|登入|登錄|使用|[-|｜－–—_\s]/gi, '').length === 0;
    add(alone || f.otp || /投票/.test(titleText) ? 65 : 40, '頁面叫你輸入 LINE、Facebook 這類帳號的密碼，但這不是它們的官方網站。密碼填下去，帳號就會被盜走');
  } else if (creds.length && benefitThemes.length && !shopPage) {
    // 新聞、部落格的會員登入框：文章提到補助，但沒有要任何個資
    const memberLogin = !strongCreds && newsLike && benefitThemes.every((t) => GOV_PROGRAMS.includes(t));
    add(strongCreds ? 65 : memberLogin ? 10 : 40, `頁面以「${benefitThemes[0]}」名義要你輸入${creds.join('、')}。領獎或兌換點數不需要提供簡訊驗證碼或網銀帳密。`);
  }

  if (framed && creds.length + asks.length && framed.host !== base.host) reasons.push({ text: `這裡的表單其實是另一個網站（${framed.host}）的，你填的資料會送到那裡`, weight: 15, layer: 'flow' });
  // 整頁都是內嵌框架：框架裡的內容自己在冒充政府或機構
  for (const x of framed ? [] : frames) {
    if (!x.url || signals.isFrame) continue;
    const inner = assessPage({ ...x, frames: [], isFrame: true, now: signals.now }, ctx, assessUrl(x.url, ctx));
    const p = inner.page;
    const fl = x.fields;
    if (inner.level !== 'danger' || !p || !(fl.idNumber || fl.nhiCard || fl.payoutAccount || fl.bankAccount || fl.card || fl.pin)) continue;
    if (!((p.handout && p.handout.inTitle) || (inner.impersonating && normText(`${x.title || ''}${x.identityText || ''}`).includes(normText(inner.impersonating.name))))) continue;
    add(85, `這裡的表單其實是 ${x.host} 的：${(inner.reasons.find((r) => r.weight > 0) || { text: '這個表單很可疑' }).text}`);
    if (!impersonating) impersonating = inner.impersonating;
    break;
  }

  // 政府發錢（中央普發、地方加碼）的假登記網站
  const guide = handout ? handoutGuide(handout, signals.now ? new Date(signals.now) : undefined) : null;
  if (handout && !shopPage && (headHandout || (govProgram && (creds.length || money)))) {
    const wantsNever = [f.card || f.cvv ? '信用卡' : '', f.otp ? '簡訊驗證碼' : '', f.password && strongCreds ? '密碼' : '', f.pin ? '提款卡密碼' : ''].filter(Boolean);
    if (wantsNever.length) add(30, `政府發錢只需要知道你是誰、錢匯到哪個帳號，不會跟你要${wantsNever.join('、')}`);
    const act = signals.claimAction;
    if (act && !money && !creds.length) {
      add(newsLike ? 20 : 50, `頁面以「${handout.label}」名義叫你按「${String(act).slice(0, 12)}」，但 ${base.displayHost} 不是政府網站（政府網站的網址以 .gov.tw 結尾，臺北市是 .gov.taipei）`);
    }
    // 「加 LINE 由專員協助登記」：看連結自己的文字（和旁邊一小段）
    const chatAsk = headHandout && links.chat && CHAT_CLAIM.test(normText(links.chatText)) && !CHAT_PROMO.test(normText(links.chatText));
    if (headHandout && (links.chat || (links.lineIds || []).length) && !(chatAsk && !newsLike) && /代辦|代領|代為(?:登記|申請|領取)|代登記|(?:專人|專員|客服|小幫手).{0,12}(?:登記|領取|申請|協助|處理)|(?:加|私).{0,4}(?:line|賴).{0,12}(?:登記|領取|申請|辦理)/.test(allNorm)) {
      add(newsLike ? 30 : 65, `頁面說可以加 LINE 由專人幫你辦「${handout.label}」。政府沒有委託任何人代辦，代辦是用來騙個資或手續費的`);
    }
    if (chatAsk) add(newsLike ? 30 : 70, `頁面要你加 LINE 辦「${handout.label}」。政府不會用 LINE 受理登記，也沒有委託任何人代辦`);
    // 只要姓名和手機：先收名單，之後再假冒專員打電話來
    if (headHandout && f.contact && !newsLike && !newsTitle(identityText) && !money && !creds.length && !/抽獎|抽中|商城|購物|優惠|折扣|全館/.test(titleText)) {
      add(35, `頁面以「${handout.label}」名義收集你的姓名和手機，但這不是政府網站`);
    }
    // 頁面談普發，登記表單卻是任何人都能建立的線上表單
    const formHost = (signals.gateways || []).find((h) => /^(?:docs\.google\.com|forms\.gle|forms\.office\.com|forms\.cloud\.microsoft|(?:www\.)?surveycake\.com|(?:[\w-]+\.)?(?:typeform\.com|jotform\.com|beclass\.com))$/.test(h));
    if (headHandout && !newsLike && formHost && act) add(65, `頁面以「${handout.label}」為題，登記表單卻是誰都能做的線上表單（${formHost}）`);
    const hosting = parseHost(base.host).platform;
    if (headHandout && !newsLike && base.level === 'platform' && !money && !creds.length) {
      add(/\/forms?\/|forms\.gle/.test(base.url || '') ? 65 : 30, `頁面以「${handout.label}」為題，卻放在誰都能做網頁的平台上。政府不會用這種頁面讓你登記領錢`);
    } else if (headHandout && !newsLike && hosting && !/^(?:blogspot\.com|wordpress\.com|notion\.site|gitbook\.io)$/.test(hosting)) {
      add(40, `頁面以「${handout.label}」為題，卻架在免費架站平台（${hosting}）上。政府網站不會架在這裡`);
    }
    if (guide.notYet && (money || creds.length || act) && !passingProgram) {
      add(newsLike && !money && !creds.length ? 0 : 20, `「${handout.item.title}」${guide.items[0].name.replace(/^「.*?」/, '')}。現在就叫你登記或領取的，都不是政府網站`);
    }
    if (!impersonating && reasons.some((r) => r.weight >= 30)) {
      impersonating = handout.gov ? { name: `${handout.gov.place}政府`, domain: handout.gov.domain, url: `https://www.${handout.gov.domain}/` } : govImp(`${handout.label}主辦機關`);
    }
  }

  if (base.level === 'platform' && (money || creds.length)) {
    add(80, `這一頁誰都能做，卻要你提供${[...new Set([...asks, ...creds])].join('、')}。官方機構不會用這種方式收費或要密碼。`);
  }

  // 165 詐騙 LINE ID
  const badLineIds = [...new Set((links.lineIds || []).map(normalizeLineId))].filter((id) => id && ctx.lineIds.has(id));
  if (badLineIds.length) add(90, `頁面上的 LINE 帳號「${badLineIds[0]}」列在 165 詐騙 LINE ID 清單中，請不要加好友`);

  // 資料被直接送到 Telegram／Discord（詐騙套件常見做法）
  if (signals.exfil) {
    add(money || creds.length ? 80 : 40, `這個網頁會把你填的資料直接傳到 ${signals.exfil}，正規網站不會這樣做`, 'flow');
  }

  // 要你下載 APK 安裝檔
  if (links.apk) {
    const who = claim ? claim.display : govStrong || govProgram;
    if (who) add(80, `頁面以「${who}」名義要你直接下載 App 來安裝（APK 檔）。官方 App 只會在 Google Play、App Store 上架。`);
    else add(40, '頁面要你直接下載 App 來安裝（APK 檔），可能是惡意程式。請到 Google Play、App Store 下載正規 App。');
  }

  // 假投資導流頁
  const guarantee = findAny(allNorm, INVESTMENT_GUARANTEE);
  const hype = findAny(allNorm, INVESTMENT_HYPE);
  const reportingFraud = findAny(allNorm, ANTI_FRAUD_WORDS).length >= 2; // 新聞、防詐宣導頁
  if (!reportingFraud) {
    if (guarantee.length && links.chat) add(65, `頁面用「${guarantee[0]}」吸引你加 LINE／Telegram，這是假投資詐騙的典型手法。合法投顧不得保證獲利。`);
    else if (guarantee.length >= 2) add(40, `頁面宣稱「${guarantee.slice(0, 2).join('、')}」。合法投資不會保證獲利。`);
    else if (hype.length >= 2 && links.chat) add(35, `頁面用「${hype.slice(0, 2).join('、')}」吸引你加入 LINE／Telegram 群組，請小心假投資`);
  }

  // 一頁式購物（假網拍是 165 受理件數最多的詐騙）：只能貨到付款、限時搶購，卻找不到公司統編或地址
  const rawAll = `${signals.title || ''}\n${rawBody}`;
  if (/貨到付款/.test(rawAll) && /限時|倒數|搶購|最後\s*\d|僅剩|只剩|剩下\s*\d|今日下單|清倉|破盤|特價/.test(rawAll)
      && !/統一編號|統編|營業人|公司地址|股份有限公司|有限公司/.test(rawAll)) {
    add(40, '這是「一頁式購物」頁面：只能貨到付款、用限時搶購催你下單，卻找不到公司統編或地址。假網拍是 165 受理件數最多的詐騙，下單前請先查證賣家。');
  }

  // 假投資平台出金：合法平台不會在出金前另外收錢
  if (/出金|提領|提款|提現/.test(rawAll) && /稅金|保證金|自證金|認證金|解凍金|手續費|稅款|驗資/.test(rawAll)
      && /(先|需|須|必須|才能|才可).{0,10}(繳|付|匯|儲值)|(繳|付|匯).{0,10}(才能|才可|後).{0,6}(出金|提領|提款|提現)/.test(rawAll)) {
    add(80, '頁面要你先繳稅金、保證金或手續費才能出金。合法投資平台不會在出金前另外向你收錢，這是假投資的典型手法。');
  }

  // 偷傳卡號：還沒按送出，輸入的卡號或驗證碼就被傳出去（網頁內部比對，只回報是非值與目的網域）
  const live = signals.exfilLive;
  const liveGateway = live && live.host ? hostIn(String(live.host).toLowerCase(), GATEWAY_HOSTS) : null;
  if (live && live.host && liveGateway) {
    reasons.push({ text: `你的卡號是交給專門處理刷卡的公司（${liveGateway}）。這只代表刷卡方式正常，不代表店家可信`, weight: 0 });
  } else if (live && live.host) {
    const what = live.kind === 'otp' ? '驗證碼' : '卡號';
    if (live.beforeSubmit && live.kind !== 'otp') {
      add(85, `你還沒按送出，這個網頁就已經把你剛輸入的${what}傳到 ${live.host}。正規網站不會這樣做，這是盜取${what}的程式`, 'flow');
    } else if (parseHost(live.host).registrable !== base.registrable && !hostIn(live.host, GATEWAY_HOSTS)) {
      add(40, `你輸入的${what}被送到另一個網站 ${live.host}`, 'flow');
    }
  }

  // QR Code：連到哪裡、掃了會付錢給誰
  const seenQr = new Set();
  for (const url of qr.urls.slice(0, 5)) {
    const qv = assessUrl(url, ctx);
    if (!qv.host || seenQr.has(qv.registrable) || qv.registrable === base.registrable) continue;
    seenQr.add(qv.registrable);
    const why = (qv.reasons.find((r) => r.weight > 0) || {}).text;
    if (qv.level === 'danger') {
      add(qv.source === 'list' ? 90 : 70, `頁面上的 QR Code 連到 ${qv.displayHost}${why ? `：${why}` : ''}`);
      if (!impersonating && qv.impersonating) impersonating = qv.impersonating;
    } else if (qv.level === 'caution') {
      add(25, `頁面上的 QR Code 連到可疑網站 ${qv.displayHost}${why ? `（${why}）` : ''}`);
    } else if (['official', 'gov'].includes(qv.level)) {
      reasons.push({ text: `頁面上的 QR Code 連到官方網站 ${qv.registrable}`, weight: 0 });
    }
  }
  if (qr.pay) reasons.push({ text: `頁面上的 QR Code 是${qr.pay.display}，掃了就會付錢或轉帳`, weight: 0 });
  if (qr.crypto) reasons.push({ text: `頁面上的 QR Code 是${qr.crypto}`, weight: 0 });

  // 正規金流 vs 自製刷卡表單
  const gatewayName = (signals.gateways || []).map((h) => hostIn(h, GATEWAY_HOSTS)).find(Boolean);
  if (f.card && !gatewayName) {
    add(15, '你的卡號會直接交到這個網站手上，沒有經過專門處理刷卡的公司');
  } else if (gatewayName) {
    reasons.push({ text: `刷卡的地方由專門處理刷卡的公司（${gatewayName}）提供。這只代表刷卡方式正常，不代表店家可信`, weight: 0 });
  }

  // 假的信用卡 3D 驗證頁：真正的 3D 驗證由發卡銀行或驗證服務商處理
  if (/3\s*D\s*(驗證|認證|安全|密碼)|3-?D\s*Secure|Verified by Visa|SecureCode|Identity Check|J\/Secure|SafeKey|ProtectBuy/i.test(rawAll)
      && (f.otp || f.password || f.card) && !hostIn(base.host, ACS_HOSTS)) {
    add(75, `這是假的刷卡驗證頁：真正的驗證由你的發卡銀行處理，網址會是銀行的，不會是 ${base.displayHost}`);
    if (!impersonating) impersonating = { name: '信用卡發卡銀行', domain: null, url: null, hint: '請打信用卡背面的客服電話確認，不要在這個頁面輸入驗證碼' };
  }

  // 小額誘餌：停車費、補運費只要幾十元，讓人不設防地輸入卡號
  const amount = smallestAmount(rawAll);
  if ((f.card || f.cvv) && payThemes.length && amount !== null && amount <= 300) {
    add(15, `只要繳 ${amount} 元這種小額，是為了讓你不設防地輸入卡號；卡號一旦外流，就會被拿去盜刷更大的金額`);
  }

  // 沒加密、資料送到別的網站
  if (signals.isHttp && (money || creds.length)) add(25, '這個網站的連線沒有加密，卻要你輸入付款或登入資料，別人可能看得到');
  const foreign = (signals.formHosts || []).filter((h) => !hostIn(h, GATEWAY_HOSTS) && !hostIn(h, ACS_HOSTS)).map((h) => parseHost(h).registrable).find((r) => r && r !== base.registrable);
  if (foreign && (money || creds.length)) add(15, `你填的資料會被送到另一個網站（${foreign}）`, 'flow');

  if (transfer) reasons.push({ text: `頁面上有轉帳指示：「${transfer.sample}」`, weight: 0 });
  if (crypto) reasons.push({ text: `頁面上有${crypto.kind}`, weight: 0 });

  // ═════════ 更深層：不看網址列，看網頁「做了什麼」「畫了什麼」「把資料送去哪」「從哪裡來」 ═════════
  const sensitive = money || creds.length > 0;
  const beh = signals.behavior && typeof signals.behavior === 'object' ? signals.behavior : {};
  const vis = signals.visual && typeof signals.visual === 'object' ? signals.visual : {};
  const deep = { flow: [], chain: [] };
  const officialOf = (host) => {
    const off = lookupOfficial(host, ctx);
    if (off) return { name: off.site.name, domain: off.site.domains[0], url: officialUrl(off.site), sensitive: off.site.sensitive };
    const g = govLabel(host);
    return g ? { name: `政府網站 ${parseHost(host).registrable}`, domain: parseHost(host).registrable, url: `https://${host}/`, sensitive: true } : null;
  };

  // ── 冒用這個工具的名義讓人放心 ──
  if (sensitive && FAKE_SEAL.test(rawBody)) add(60, '這個網頁寫著「官網守門員」說它安全，這是假的。官網守門員不會在網頁裡面寫字說哪個網站安全', 'visual');

  // ── 過度索取 ──
  if (f.pin) add(85, '網頁要你輸入提款卡（金融卡）密碼。沒有任何銀行、政府或商店會在網頁上要提款卡密碼，這是盜領存款的手法');
  // 訂房、旅行社、報名本來就要登記身分證字號，不能因此說它不合理
  const needsId = /訂房|入住|住宿|旅行社|旅遊|護照|機票|船票|報名|投保|保險|捐款|捐贈/.test(rawBody + titleText);
  if (f.cvv && f.expiry && (f.otp || f.password || (f.idNumber && !needsId))) add(20, '同一頁一次要你提供卡號、安全碼、有效期限，又要驗證碼、身分證或密碼；正規刷卡不會同時要這麼多');

  // ── 資料流向：你輸入的資料最後被送到哪裡 ──
  const COLLECTORS = [
    { re: /^script\.google(usercontent)?\.com$/, need: (x) => x.macros || /googleusercontent/.test(x.host), name: '誰都能架設的資料收集程式（Google Apps Script）', strong: true },
    { re: /(^|\.)(formspree\.io|getform\.io|formsubmit\.co|usebasin\.com|formcarry\.com|form\.taxi|formbold\.com|staticforms\.xyz)$/, name: '線上表單收集服務', strong: true },
    { re: /(^|\.)(webhook\.site|requestcatcher\.com|beeceptor\.com|requestbin\.(com|net)|hookdeck\.com)$|\.pipedream\.net$|\.m\.pipedream\.net$/, name: '專門用來接收資料的測試網址', strong: true },
    { re: /^api\.telegram\.org$/, name: 'Telegram 機器人', strong: true },
    { re: /(^|\.)discord(app)?\.com$/, name: 'Discord', strong: true },
    { re: /(^|\.)(ngrok\.io|ngrok-free\.app|ngrok\.app|trycloudflare\.com|loca\.lt|serveo\.net)$/, name: '某台個人電腦', strong: true },
    { re: /\.firebaseio\.com$|\.firebasedatabase\.app$/, name: 'Firebase 即時資料庫', strong: false },
    { re: /\.supabase\.co$/, name: 'Supabase 資料庫', strong: false },
    { re: /(^|\.)(sheetdb\.io|sheet\.best|sheety\.co|nocodeapi\.com|sheetmonkey\.io)$/, name: '寫進試算表的 API', strong: false },
  ];
  const flows = (beh.flow || []).filter((x) => x && x.host && parseHost(x.host).registrable !== base.registrable);
  for (const x of flows.slice(0, 20)) {
    const c = COLLECTORS.find((k) => k.re.test(x.host) && (!k.need || k.need(x)));
    const ip = isIp(x.host);
    const gw = hostIn(x.host, GATEWAY_HOSTS);
    deep.flow.push({ host: x.host, via: x.via, kind: c ? c.name : ip ? '一串數字的網址' : gw ? `專門處理刷卡的公司（${gw}）` : null });
    if (c && !deep.flowFlagged) {
      deep.flowFlagged = true;
      if (sensitive) add(c.strong ? 80 : 45, `你在這頁填的資料會被送到「${c.name}」（${x.host}），不是銀行或繳費系統。正規機構不會這樣收款或收集個資`, 'flow');
      else if (c.strong) add(20, `這個網頁會把資料送到「${c.name}」（${x.host}）`, 'flow');
    } else if (ip && sensitive && !deep.ipFlagged) {
      deep.ipFlagged = true;
      add(50, `你在這頁填的資料會被送到一串數字的網址（${x.host}），正規網站不會這樣做`, 'flow');
    }
  }

  // ── 網頁行為 ──
  if (beh.clipboard && beh.clipboard.keyword) {
    add(90, `這個網頁偷偷幫你複製了一段電腦指令（${beh.clipboard.keyword}）。這是「假驗證」詐騙：接著會叫你按 Win+R 再貼上，電腦就會被裝上偷帳號密碼的程式。千萬不要貼上`, 'behavior');
  }
  if (vis.clickFix) {
    add(beh.clipboard ? 30 : 70, '網頁要你按 Win+R、貼上、再按 Enter 來「驗證」。正規網站的驗證不會要你這樣做，這是騙你裝惡意程式的手法', 'behavior');
  }
  if (beh.backTrap) add(sensitive ? 40 : 20, '這個網頁讓你按「上一頁」也離不開，這是詐騙網頁困住人的手法', 'behavior');
  if (beh.debuggerTrap) add(sensitive ? 25 : 10, '這個網頁會阻止別人檢查它', 'behavior');
  if (beh.unloadTrap && sensitive) add(10, '你要離開時，網頁會跳出視窗留住你', 'behavior');
  if (beh.blockContext && sensitive) add(5, '網頁不讓你按滑鼠右鍵', 'behavior');

  // ── 畫面偽造：網頁裡畫出來的網址列、頁首寫的官方網址、整頁圖片化 ──
  for (const b of (vis.urlBars || []).slice(0, 3)) {
    if (!b || typeof b.host !== 'string') continue;
    const off = officialOf(b.host);
    if (off && off.sensitive) {
      add(sensitive ? 90 : 50, `網頁裡畫了一個假的網址列（${b.how}），上面顯示 ${b.host}，但你其實在 ${base.displayHost}。要看真正的網址，只看瀏覽器最上面那一條`, 'visual');
      if (!impersonating) impersonating = { name: off.name, domain: off.domain, url: off.url };
      break;
    }
  }
  for (const s of (vis.shownUrls || []).slice(0, 4)) {
    if (!s || typeof s.host !== 'string' || !sensitive) continue;
    const off = officialOf(s.host);
    if (off && off.sensitive) {
      add(35, `網頁上方寫著官方網址「${s.host}」讓你安心，但你其實在 ${base.displayHost}`, 'visual');
      if (!impersonating) impersonating = { name: off.name, domain: off.domain, url: off.url };
      break;
    }
  }
  const anyInput = f.card || f.cvv || f.password || f.otp || f.idNumber || f.bankAccount || f.pin;
  if (anyInput && typeof vis.textChars === 'number' && vis.textChars < 200 && vis.imageRatio >= 0.5) {
    add(35, `網頁幾乎都是圖片、文字很少（${vis.textChars} 個字），卻要你輸入${[...new Set([...asks, ...creds])].join('、') || '資料'}。詐騙常拿官網的截圖當背景`, 'visual');
  }

  // ── 來源鏈：你是怎麼來到這一頁的 ──
  const chain = (Array.isArray(signals.chain) ? signals.chain : []).filter((e) => e && typeof e.url === 'string').slice(-10);
  const MESSAGE_ORIGINS = [
    [/^messages\.google\.com$/, 'Google 訊息（簡訊）'], [/^mail\.google\.com$/, 'Gmail'], [/^outlook\.(live|office|office365)\.com$/, 'Outlook'],
    [/^(mail\.yahoo\.com|tw\.mail\.yahoo\.com)$/, 'Yahoo 信箱'], [/^web\.whatsapp\.com$/, 'WhatsApp'], [/^(www\.)?messenger\.com$/, 'Messenger'], [/^web\.telegram\.org$/, 'Telegram'],
  ];
  let origin = null, hopFlagged = false;
  const hopRegs = [];
  for (const e of chain) {
    let h;
    try { h = new URL(e.url).hostname.toLowerCase(); } catch { continue; }
    if (h === base.host) continue;
    const reg = parseHost(h).registrable;
    deep.chain.push({ host: h, via: e.via });
    const m = MESSAGE_ORIGINS.find(([re]) => re.test(h));
    if (e.via === 'from' && m) { origin = m[1]; continue; }
    const v = assessUrl(e.url, ctx);
    if (!hopFlagged && (v.source === 'list' || v.level === 'danger')) {
      hopFlagged = true;
      const why = (v.reasons.find((r) => r.weight > 0) || {}).text || '';
      add(e.via === 'from' ? 50 : 70, `你是${e.via === 'from' ? '從' : '經過'} ${v.displayHost} ${e.via === 'from' ? '點過來' : '轉過來'}的：${why}`, 'chain');
    }
    if (['server', 'client'].includes(e.via) && !SHORTENERS.has(reg) && !ESP_TRACKERS[reg] && !['official', 'gov'].includes(v.level) && !hopRegs.includes(reg)) hopRegs.push(reg);
    if (SHORTENERS.has(reg)) deep.shortener = h;
  }
  if (hopRegs.length >= 2) add(20, `中間跳了 ${hopRegs.length} 個網站才到這裡（${hopRegs.join(' → ')}），詐騙常這樣躲避檢查`, 'chain');
  if (deep.shortener && sensitive) add(10, `你是從縮短過的網址（${deep.shortener}）連過來的，那種網址看不出真正會連到哪裡`, 'chain');
  if (origin && sensitive) add(15, `你是從${origin}裡的連結點進來的，這個網頁又要你付款或輸入密碼；正規機構不會用訊息裡的連結叫你繳費或登入`, 'chain');

  // 最強的一條全額計分，其餘線索減半累加
  const ws = reasons.map((r) => r.weight).sort((a, b) => b - a);
  let weight = ws.length ? ws[0] + 0.5 * ws.slice(1).reduce((a, b) => a + b, 0) : 0;
  // 網址本身已經像在冒充，頁面內容又自稱同一個機構 → 再加重
  if (base.impersonating && claim && base.impersonating.name === claim.site.name) weight += 15;
  weight = Math.round(weight);

  const score = Math.min(100, (base.score || 0) + weight);
  const level = base.level === 'platform' && weight < DANGER_SCORE ? (weight ? 'caution' : 'platform') : levelFor(score);
  return {
    ...base,
    level: level === 'unknown' && base.level === 'platform' ? 'platform' : level,
    score,
    reasons: [...reasons, ...base.reasons.filter((r) => r.weight > 0 || !reasons.length).map((r) => (r.layer ? r : { ...r, layer: 'url' }))].sort((a, b) => b.weight - a.weight),
    impersonating,
    page: {
      asks, creds, shop: !themes.length && (shopPage || (!claim && !govStrong && !govProgram && (/購物車|結帳|訂單|運費|商品/.test(allNorm) || (/訂房|訂位|點燈|光明燈|捐款|捐贈|課程|報名|管理費/.test(identityText + titleText) && !/扣款|續約|更新.{0,8}(?:付款|信用卡|卡號)|認證|驗證|異常|退款|退稅|待領|政府|部會|(?:福利|財政|內政|交通|經濟|教育)部|[縣市]府|紅十字/.test(allNorm))))), claim: claim ? claim.site.name : govStrong || govProgram, themes: themes.slice(0, 5), weight, apk: Boolean(links.apk),
      investment: guarantee.length > 0, copied: copied ? copied.how : null, gateway: gatewayName || null, amount,
      qr: qr.items.length ? qr.items.slice(0, 5) : null,
      flow: deep.flow.length ? deep.flow.slice(0, 10) : null,
      chain: deep.chain.length ? deep.chain : null,
      behavior: Object.keys(beh).length ? {
        backTrap: Boolean(beh.backTrap), clipboard: Boolean(beh.clipboard), debuggerTrap: Boolean(beh.debuggerTrap),
        unloadTrap: Boolean(beh.unloadTrap), blockContext: Boolean(beh.blockContext),
      } : null,
      ai: ai ? { org: ai.org, matched: aiClaim ? aiClaim.site.name : aiGov ? '政府機關' : null } : null,
      // 有要錢或要秘密、而且判定可疑以上時，告訴使用者正確的繳費管道
      channels: guide && (headHandout || money || creds.length) ? { topic: guide.topic, items: guide.items }
        : (money || creds.length || themes.length) ? paymentChannels(`${rawAll}\n${themes.join(' ')}`, claim && claim.site) : null,
      handout: handout ? { label: handout.label, scope: handout.scope, inTitle: Boolean(headHandout) } : null,
    },
  };
}

// ───────────────────────── 簡訊／訊息判斷 ─────────────────────────

// 沒寫 https:// 的網域：每段最多 63 個字（DNS 上限）、一次最多找 40 段。沒有上限時，
// 很長的特殊內容會讓時間隨長度平方增加。超過 40 段時會拆成幾筆，最後面的網域仍會找到
const URL_IN_TEXT = /(?:https?:\/\/[^\s"'<>（）「」『』【】《》，。、！？；：…～]+)|(?:\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){1,40}[a-z]{2,}(?:\/[^\s"'<>（）「」『』【】《》，。、！？；：…～]*)?)/gi;
const EMAIL_IN_TEXT = /[\w.+-]{1,64}@(?:[\w-]{1,63}\.){1,10}[a-z]{2,24}/gi;
const COMMON_TLD = 'com|net|org|edu|gov|info|biz|tw|taipei|cn|hk|jp|cc|co|io|me|vip|top|xyz|site|shop|store|online|club|live|icu|cyou|cfd|sbs|bond|buzz|click|link|app|dev|page|pro|asia|life|world|today|space|website|fun|win|bet|work|monster|quest|lol|mom|bar|rest|gl|gd|ly|ee|la|pw|tk|ml|ga|cf|gq|su|ru|is|to|tv|ws|eu|us|uk|in|id|vn|th|my|sg|ph|kr';
// 把網址的「.」換成別的寫法躲過比對：10000gov．vip、10000gov(.)vip、10000gov[.]vip、10000gov。vip
const ODD_DOT = '(?:．|\\(\\.\\)|\\[\\.\\]|（\\.）|\\(dot\\)|\\[dot\\])';
const DISGUISED_DOT = new RegExp(`([a-z0-9])\\s?${ODD_DOT}\\s?(?=[a-z0-9])`, 'gi');
// 句號後面接英文很常見（想買iPhone。OK的話…），只有直接接網域後綴時才當成網址
const PERIOD_DOT = /([a-z0-9-]{2})[。｡](?=(?:[a-z0-9-]{1,63}[.。｡]){0,5}(?:com|net|org|info|tw|cn|cc|vip|top|xyz|site|shop|store|icu|cyou|cfd|sbs|bond|buzz|club|biz)(?![a-z0-9]))/gi;
export const hasDisguisedDot = (text) => { DISGUISED_DOT.lastIndex = 0; return DISGUISED_DOT.test(String(text || '')); };

/**
 * 「https://10000.gov.tw登記」：網址後面直接黏著中文字。中文字不是網址的一部分，要切掉，
 * 否則真正的官網會變成「10000.gov.tw登記」這個不存在的網域而被判成詐騙。
 * 只看主機名稱的「最後一段」：10000.gov.tw登記.top、10000.gov.tw登記a.top 是真的能註冊的網域，
 * 要整段留著判斷；切掉反而會把詐騙看成官網。
 */
const GLUED_TLD = new RegExp(`^(${COMMON_TLD})([^\\x00-\\x7f].*)$`, 'i');
function splitGluedText(u) {
  const m = u.match(/^(https?:\/\/)([^/?#]*)([\s\S]*)$/i);
  if (!m || m[2].includes('@')) return [u, ''];
  const dot = m[2].lastIndexOf('.');
  const last = dot > 0 && m[2].slice(dot + 1).match(GLUED_TLD);
  return last ? [m[1] + m[2].slice(0, dot + 1) + last[1], last[2] + m[3]] : [u, ''];
}

/** 從訊息中找出所有網址（沒有 https:// 的自動補上） */
const SPACED_DOT = new RegExp(`(?<![a-z0-9-])([a-z0-9-]{3,63})[ ]{1,2}\\.[ ]{0,2}(${COMMON_TLD})(?=[/\\s，。、]|$)`, 'gi');
export function extractUrls(text) {
  const out = [];
  let rest = String(text || '')
    .replace(/[\uFF01-\uFF5E]{4,}/g, (m) => (/[\uFF21-\uFF5A]/.test(m) && m.includes('．') ? m.normalize('NFKC') : m))
    .replace(SPACED_DOT, '$1.$2')
    // 信箱不是連結（wang.daming@… 的 wang.daming 也不是）；但 https://www.gov.tw@evil.com 是用「@」偽裝的網址，要留著
    // 沒寫 https:// 的 10000.gov.tw@jdgj.site/tw 也一樣，真正會去的是「@」後面那個
    .replace(EMAIL_IN_TEXT, (m, at, all) => {
      if (/https?:\/\/[^\s，。、]*$/i.test(all.slice(Math.max(0, at - 200), at))) return m;
      return /^[/:]\S/.test(all.slice(at + m.length, at + m.length + 2)) ? ` ${m.slice(m.indexOf('@') + 1)}` : ' '.repeat(m.length);
    })
    .replace(DISGUISED_DOT, '$1.')
    .replace(PERIOD_DOT, '$1.')
    // 兩個網址黏在一起：…gov.tw/或https://…（?next=https://… 這種是同一個網址的參數，不拆）
    .replace(/(?<=[^\s=/:%&?#])(?=https?:\/\/)/gi, ' ');
  for (let round = 0; rest && round < 4; round++) {
    let glued = '';
    for (const m of rest.matchAll(URL_IN_TEXT)) {
      let u = m[0].replace(/[.,;:!?)\]]+$/, '');
      if (!/^https?:\/\//i.test(u)) {
        // 排除檔名之類
        if (/\.(jpg|png|gif|pdf|doc|docx|xls|xlsx|txt)$/i.test(u)) continue;
        if (rest[m.index - 1] === '@') continue;
        u = 'https://' + u;
      }
      const [head, tail] = splitGluedText(u);
      if (tail) glued += ` ${tail}`;
      try { new URL(head); out.push(head); } catch { /* 略過 */ }
      if (out.length >= 200) break;
    }
    rest = glued;
  }
  return [...new Set(out)].slice(0, 60);
}

// 訊息要你在連結裡做什麼（第三欄 true＝「秘密」，正規機構不會用簡訊或信件連結跟你要）
const MSG_ASKS = [
  [/信用卡|卡號|安全碼|有效期限|クレジットカード|カード番号|セキュリティコード|credit card|card number|\bcvv\b/gi, '信用卡資料', true],
  [/驗證碼|簡訊碼|OTP|認證碼|動態密碼|復原碼|認証コード|確認コード|ワンタイムパスワード|verification code|one-time (pass)?code/gi, '簡訊驗證碼', true],
  [/網銀|網路銀行|綁定.{0,4}(帳戶|銀行|帳號)|銀行帳號|帳戶資料|登入.{0,3}(銀行|帳戶)|口座番号|暗証番号|ネットバンキング|bank account/gi, '銀行帳戶', true],
  [/密碼|帳號與密碼|登入.{0,8}帳號|パスワード|password/gi, '帳號密碼', true],
  [/身分證|身份證|マイナンバー|social security/gi, '身分證字號', true],
  [/遠端|AnyDesk|TeamViewer|安裝.{0,8}(程式|軟體|工具|APP|App|app|APK)|遠隔操作|リモート|remote access/gi, '安裝遠端或不明程式', true],
  [/(請|立即|盡速|儘速|馬上|務必)(盡速|儘速|立即|馬上|務必)?(於[^，。\n]{0,10}?)?(完成)?(付款|繳費|繳納|匯款|轉帳|支付|儲值)|(點此|點擊|前往)(付款|繳費|繳納)|(需|須|必須)(支付|繳納|付)[^，。\n]{0,6}(手續費|運費|驗證費|保證金|費用)|お支払いください|お振込みください|振り込んで|pay now|make a payment/gi, '付款', false],
];
// 「請勿提供密碼」「暗証番号を求めることは一切ありません」這類否定句不算要求
const NEG_BEFORE = /(請勿|請不要|不要|切勿|勿|不會|絕不|絕對不會|不得|never|do not|don't|will not|won't)[^。！？\n]{0,20}$/i;
const NEG_AFTER_JA = /^[^。\n]{0,24}(求めることは|お尋ねすることは|ことはありません|ことは一切|しません|いたしません)/;
// 防詐宣導常一口氣列很多項：「不會以簡訊、電話通知，也不會要求操作 ATM 或提供帳號」。
// 否定詞到動作之間可以隔遠一點，但中間不能又出現新的要求（「不會騙你，請把驗證碼給我」仍是要求）。
const NEG_FAR = /(?:請勿|請不要|不要|切勿|不會|絕不|絕對不會|不得|不用|不需|無須|無需|不必|免|未曾)((?:(?!請|把|，(?:您|你|我|先|就|直接|快|立即|只要)|。|！|？|\n)[\s\S]){0,45})$/;
const negated = (text, index) => {
  const before = text.slice(Math.max(0, index - 60), index);
  return (NEG_BEFORE.test(before.slice(-26)) && !/(?:請(?!勿|不要)|把)[^。]*$/.test(before.slice(-26).replace(/^.*(?:請勿|請不要|不要|切勿|勿|不會|絕不|不得)/, ''))) || NEG_FAR.test(before);
};
function asksFor(re, text) {
  re.lastIndex = 0;
  let m;
  while ((m = re.exec(text))) {
    if (!negated(text, m.index) && !NEG_AFTER_JA.test(text.slice(m.index, m.index + 40))) return true;
    if (!m[0]) re.lastIndex++;
  }
  return false;
}
const URGENCY = /今天|今日|今晚|明天|立即|立刻|馬上|盡速|儘速|限時|截止|只到|逾期|失效|停權|凍結|分鐘內|小時內|\d+\s*(分鐘|小時)|最後|即將|本日中|至急|直ちに|期限|以内|今すぐ|immediately|urgent|within \d+ hours/i;
const LURE = /恭喜|免費|獲得|中獎|抽中|回饋|紅利|兌換|領取|退費|退款|補助|升級|優惠|禮物|獎金|加碼|收益|獲利|還付|給付|当選|プレゼント|無料|refund|reward|free|congratulations/i;
const THREAT = /異常|停權|凍結|扣款|自動續費|續費|罰|違規|吊扣|法院|地檢|警察|吊銷|取消資格|無法應試|款項會被|停止|差し押さえ|法的措置|suspend|locked|unusual activity/i;
// 免費信箱：真正的公司、政府不會用這些信箱寄正式通知
const FREE_MAIL = new Set(['gmail.com', 'yahoo.com', 'yahoo.com.tw', 'yahoo.co.jp', 'hotmail.com', 'outlook.com', 'live.com', 'msn.com', 'icloud.com',
  'me.com', 'aol.com', 'proton.me', 'protonmail.com', 'gmx.com', 'mail.com', 'qq.com', '163.com', '126.com', 'yandex.com', 'mail.ru', 'naver.com']);

// 要你把驗證碼交出去：驗證碼附近（15 個字內）有「交給別人」的動作，而且那個動作前面沒有「請勿、不要」。
// 正常的驗證碼簡訊會寫「請勿告訴他人」「已傳送驗證碼給您」，不能當成索取。
// 每個動作分開看：「請勿告訴他人，把驗證碼傳給我」前半句是提醒，後半句仍然是索取。
const CODE_WORD = /驗證碼|復原碼|認證碼|簡訊碼/g;
const HAND_OVER = /回傳|回覆|傳送過來|傳(?![送真統說輸])(?!(?:驗證碼|認證碼|復原碼|簡訊碼|簡訊)?給[您你])給?|截圖|告訴(?![您你])|告知(?![您你])|唸|給(?![您你])/g;
// 否定詞和動作之間只允許這些字，避免「別擔心把驗證碼給我」「不會騙你，驗證碼給我」也被當成否定
const NOT_HAND_OVER = new RegExp('(?:請勿|切勿|勿|不要|不可|不得|不應|不會|絕不|千萬別|別)'
  + '(?:將|把|向|跟|對|以|用|要求|索取|詢問|任意|隨意|隨便|主動|直接|輕易|透過|電話|本簡訊|此簡訊|簡訊|提供|洩漏|洩露|透露|轉|外|分享|您的?|你的?|此|該|這組|本|驗證碼|認證碼|復原碼|簡訊碼|密碼|任何人|他人|別人'
  + '|(?:回傳|傳給?|截圖|告訴|告知|唸|給|提供)(?:任何人|其他人|他人|別人)?(?=[或及和與、])|[或及和與、])*$');
function asksToHandOverCode(text) {
  const codes = [...text.matchAll(CODE_WORD)].map((m) => [m.index, m.index + m[0].length]);
  if (!codes.length) return false;
  for (const m of text.matchAll(HAND_OVER)) {
    const start = m.index, end = start + m[0].length;
    const near = codes.some(([s, e]) => {
      const gap = start >= e ? text.slice(e, start) : s >= end ? text.slice(end, s) : null;
      return gap !== null && gap.length <= 15 && !gap.includes('\n');
    });
    if (near && !NOT_HAND_OVER.test(text.slice(Math.max(0, start - 30), start))) return true;
  }
  return false;
}

// 以「政府發錢」為名的訊息，要你做這些事就是詐騙。severe：真正的發放絕不會這樣做 → 整則訊息直接判危險。
// 真正的公告也會寫：ATM 領現要插卡輸入密碼、免手續費、委託代領要帶委託書、法定代理人代領、疑問撥 1988、
// 身分證影本寄到公所。下面每一條都避開這些寫法。
const HOTLINE = '(?!.{0,6}(?:1988|1999|1922|165|110|公所|0800))';
const LINE_CONTACT = /(?:加|搜尋|私訊?|密|洽).{0,8}(?:line|賴)(?!\s*pay)|(?:line|賴)\s*(?:id)?\s*[:：@]|(?:加|私訊?).{0,4}(?:好友|小編|專員|客服)/gi;
const HANDOUT_RISKS = [
  { severe: true, re: /(?:atm|提款機|自動櫃員機|提款卡|網銀|網路銀行)[^。！？\n]{0,16}(?:解除|開通|綁定|轉帳)|操作.{0,6}(?:網銀|網路銀行)|(?:專員|客服|電話|來電)[^。！？\n]{0,8}指示[^。！？\n]{0,12}(?:atm|提款機|操作)|(?:atm|提款機)[^。！？\n]{0,10}(?:專員|客服|電話中|來電)[^。！？\n]{0,6}指示/gi,
    text: '要你操作 ATM、網路銀行來「解除」「開通」才能領錢。這些操作只會把你的錢轉出去，政府不會這樣做' },
  { severe: true, re: /(?:先|需|須|必須|要|酌收|支付|繳|付|匯)[^，。！？\n免]{0,6}(?:手續費|工本費|代辦費|服務費|保證金|作業費|稅金)|代辦費.{0,4}\d+/g,
    text: '要你付手續費、代辦費才能領錢。政府發錢不收任何費用' },
  { severe: true, re: /(?:回傳|傳給|傳來|傳過來|拍照(?:傳|給)|私訊|給我|回覆)[^。！？\n]{0,14}(?:身分證|身份證|健保卡|存摺|提款卡|金融卡|銀行帳號|帳號|密碼)|(?:身分證|身份證|健保卡|存摺|提款卡|金融卡)[^。！？\n]{0,14}(?:回傳|傳給|傳來|傳過來|拍照(?:傳|給)|私訊|給我)|寄.{0,4}(?:提款卡|金融卡|存摺(?!.{0,2}影本))/g,
    text: '要你把身分證、健保卡、存摺或提款卡交給對方。政府不會用訊息跟你收這些' },
  { severe: true, re: new RegExp(`(?:失敗|有誤|錯誤|異常|無法入帳|補登|補件|凍結|取消資格|資格不符)[^。！？\\n]{0,24}(?:回撥|致電|來電|回電|電洽|撥打|聯絡)${HOTLINE}|(?:回撥|致電|來電|回電|電洽|撥打|聯絡)${HOTLINE}[^。！？\\n]{0,30}(?:補登|解除|更正)`, 'g'),
    text: '說你入帳失敗、資料有誤，要你打電話處理。這會接到假冒的專員，下一步就是騙你操作 ATM 或交出帳號' },
  { severe: true, re: /(?:提供|回傳|回覆|告知|告訴|填寫|唸|輸入|給我)[^。！？\n]{0,12}(?:驗證碼|簡訊碼|信用卡|安全碼|網銀密碼|網路銀行)/g,
    text: '跟你要簡訊驗證碼、信用卡或網銀資料。政府發錢不需要這些' },
  { severe: false, agent: true, re: /代辦|代為(?:登記|申請|領取)|代登記|(?:專人|專員|小編|我們|客服|快速|免費|可).{0,14}代領|代領(?:服務|專線|專員|小組)|(?:專員|小編|我們|客服).{0,8}(?:登記|領取|申辦)|(?:幫|替)(?:您|你|大家).{0,4}(?:登記|領取|申辦)|搶先(?:入帳|登記|領)|優先入帳|提前(?:登記|入帳)|免排隊/g,
    text: '說可以代辦、代領或搶先入帳。政府沒有委託任何人代辦，也沒有「搶先登記」這回事' },
];

function handoutNotes(text, handout, now) {
  if (!handout) return { notes: [], severe: false };
  const t = text.normalize('NFKC');
  const line = asksFor(LINE_CONTACT, t);
  // 「委託他人代領請附委託書」「法定代理人代領」是真正公告的寫法
  const proxy = /委託書|法定代理人|代領人/.test(t);
  const hits = HANDOUT_RISKS.filter((r) => !(r.agent && proxy && !line) && asksFor(r.re, t));
  const notes = hits.map((r) => `訊息以「${handout.label}」名義，${r.text}。`);
  const agent = hits.some((r) => r.agent);
  if (line && (agent || handout.claim)) notes.push(`訊息要你加 LINE 或私訊辦「${handout.label}」。政府不會用 LINE 辦理登記或領取。`);
  const severe = hits.some((r) => r.severe) || (agent && line);
  // 這一輪根本還沒開放：看起來像通知（您、尚未、逾期…）的訊息就是假的
  const guide = handoutGuide(handout, now);
  if (guide.notYet && !hits.length && PERSONAL.test(t) && asksFor(/登記|領取|申請|補登|確認資格|入帳/g, t)) notes.push(`${guide.items[0].name}。現在就通知你登記或領取的，都不是政府。`);
  return { notes, severe };
}
// 對著「你」說話、催你行動的字：政府發錢的消息會寫「民眾」，詐騙簡訊才會寫「您尚未領取」
const PERSONAL = /您(?!好|知道)|(?:你|妳)的|尚未(?:登記|領取|完成)|未登記者|逾期(?!未領怎麼)|入帳失敗(?!怎麼|[？?])|今日內|今天內|限時|最後|立即|盡速|儘速|視同放棄/;
const CALL_TO_ACT = /請(?:至|到|點|填|上|輸|立即|盡|儘|速|務必|登入|前往|加)|即日起|點此|點選|點擊|點我|點這|線上(?:登記|申請|領取)|(?:登記|領取|申請)(?:網址|連結|入口|專區|表單)|補登|搶先|(?:登記|領取|申請|填寫|確認|更新)[^。\n]{0,10}(?:https?:|[a-z0-9-]+\.[a-z])/i;
const NEWS_LIKE = /懶人包|一次看|報導|新聞|記者|整理|看這篇|這篇|文章|影片|查證|澄清|闢謠|直播|社論|專欄|三讀|怎麼(?:領|登記|辦)|何時|什麼時候/;
const CLAIM_WORDS = /登記|領取資格|補登|入帳|申請|申領|請領/;
const GOV_SENDER = /財政部|行政院|國庫署|國稅局|政府|公所|縣府|市府|普發|監理|健保署|勞保局/;
const SHOP_PROMO = /\d折|折扣|滿額|滿\d+|全館|週年慶|周年慶|優惠|特價|買一送一|下單|加碼送/;

// 在提醒別人、報導詐騙的文字（「檢察官不會叫你把錢放進監管帳戶，那是詐騙」），不能當成詐騙訊息
const WARNS_OTHERS = /防詐|反詐|宣導|識破|(?:是|小心|慎防|預防|遇到|疑似|防範|新型|常見)詐騙|詐騙(?:集團|手法|簡訊|電話|訊息)|假冒|假檢警|別上當|勿上當/;
const PHONE_IN_TEXT = '(?:\\+?\\d[\\d\\-()（） ]{6,16}\\d)';
const ACCOUNT_TROUBLE = new RegExp('(?:帳戶|帳號|網銀|信用卡|提款卡|金融卡|卡片|存摺|門號|健保卡|身分證?|證件)[^。！？\\n]{0,16}?(?:異常|凍結|停用|停權|盜用|盜刷|冒用|冒名|警示|涉及|涉嫌|異地登入)', 'g');
const CALL_NUMBER = new RegExp(`(?:撥打|請(?:速|盡速|儘速|立即|立刻|馬上)?[撥電打](?!擾)|速[撥電]|致電|來電|回電|回撥|電洽|聯絡|聯繫|洽詢|請洽|洽)[^。！？\\n]{0,14}?${PHONE_IN_TEXT}`);
/** 說你的帳戶、卡片有問題，叫你打訊息裡的電話（「如有異常請洽客服」是一般附註，不算） */
function asksToCallBack(text) {
  for (const m of text.matchAll(ACCOUNT_TROUBLE)) {
    if (/(?:如|若|倘|萬一|當|避免|防止|為免|以免)[^。！？\n]{0,10}$/.test(text.slice(Math.max(0, m.index - 14), m.index))) continue;
    const near = text.slice(Math.max(0, m.index - 60), m.index + m[0].length + 80);
    const call = near.match(CALL_NUMBER);
    // 「停用申請已完成，如有問題請撥…」是一般通知的附註
    if (call && /如有(?:任何)?(?:疑問|問題)[^。！？\n]{0,6}$/.test(near.slice(0, call.index))) continue;
    if (call && !/(?:^|\D)(?:165|110)$/.test(call[0])) return true;
  }
  return false;
}
const FAKE_CASE = /監管(?:帳戶|科|專戶)|(?:安全|公證)(?:帳戶|專戶)|偵查不公開|(?:涉及|涉嫌|捲入|牽涉)[^。！？\n]{0,14}(?:洗錢|人頭帳戶|刑案|詐欺案|毒品)[^。！？\n]{0,40}(?:帳戶|配合|凍結|保證金|交保|聯繫|聯絡|拘提|羈押)/;
const FAKE_OFFICER = /(?:地檢署|檢察官|警察局|刑事局|偵查隊|警官|書記官)[^。！？\n]{0,24}(?:您|你)[^。！？\n]{0,12}(?:涉及|涉嫌|洗錢|人頭帳戶|通緝|拘票)/;
const KEEP_FROM_FAMILY = /(?:不要|別|不用|不能|不可|請勿|切勿|勿)(?:(?:先|再|要)?(?:告訴|告知|通知)[^。！？\n]{0,4}(?:爸|媽|家人|父母|老公|老婆|先生|太太|兒子|女兒|老師|行員|銀行人員|警察)|(?:跟|和|向|讓)[^。！？\n]{0,4}(?:爸|媽|家人|父母|老公|老婆|先生|太太|兒子|女兒|老師|行員|銀行人員|警察)[^。！？\n]{0,4}(?:說|講|提|知道|聯絡))/;
const KEEP_SECRET = /(?:不要|別|不用|不能|不可|請勿|切勿|勿)(?:告訴|告知|跟|讓).{0,6}(?:別人|他人|任何人)/;
const BORROW = /(?:幫我|先幫|借我|先借|可以借|能借|能不能借|借一下|幫忙)[^。！？\n]{0,10}(?:轉(?![交告達述發角車寄帖貼傳])|匯(?!報|整|入率))|(?:借我|先借|可以借|能借|能不能借|借一下|可以先借)[^。！？\n]{0,6}[\d,一二兩三四五六七八九十]+\s*(?:萬|千|元|塊)|幫我(?:付|繳|墊|出)[^。！？\n]{0,10}(?:萬|關稅|手續費|保證金|醫藥費|機票)|(?:急用|急需|急著用|週轉|周轉)[^。！？\n]{0,14}(?:錢|轉|匯|萬|千|元)|(?<!謝謝[你您妳]?)幫我(?:先|代){0,2}(?:付|繳|墊|出)[^。！？\n]{0,6}?[\d,一二兩三四五六七八九十幾]+\s*(?:萬|千)|(?:^|[，,。！!？?\s]|先|請|快|馬上|可以|能不能|能)(?:先)?(?:轉|匯)[^。！？\n]{0,3}?[\d,一二兩三四五六七八九十幾]+\s*(?:萬|千)[^。！？\n]{0,4}給我(?!媽|爸|們|家|老|姊|姐|哥|弟|妹|兒|女|太|先生|了)|(?:臨時|還|剛好|就)?缺[^。！？\n]{0,3}?[\d,一二兩三四五六七八九十幾]+\s*(?:萬|千)[^。！？\n]{0,10}(?:幫忙|幫我|借|支援)|幫我刷卡[^。！？\n]{0,20}(?:還|補)[你您妳]/;
const INVEST_GROUP = /(?:飆股|明牌|強勢股|漲停|當沖|存股|股票|投資|虛擬貨幣|加密貨幣|理財)[^。！？\n]{0,12}(?:社團|群組|群(?!眾|島)|名額|帶你|帶您|帶大家|免費領|免費教)|(?:老師|大師|分析師|股神)[^。！？\n]{0,8}(?:帶你|帶您|帶大家|帶單|報明牌|飆股|推薦的?(?:存股|股票|投資))|(?:社團|群組|群裡)[^。！？\n]{0,10}(?:飆股|明牌|強勢股)|領(?:取)?飆股|推薦[^。！？\n]{0,6}(?:存股|飆股|股票)(?:社團|群)/;
const PERSON_LINE = /(?:加|洽|私訊?|聯繫|聯絡|搜尋)[^。！？\n]{0,4}(?:專員|專人|助理|顧問|老師|主任|檢察官|警官)[^。！？\n]{0,6}(?:line|賴)|(?:專員|專人|助理|顧問|老師|主任|檢察官|警官)(?:的)?\s*(?:line|賴)\s*(?:id)?\s*[:：@]/i;
const STAFF_LINE = /(?:客服|小編|服務人員)(?:的)?\s*(?:line|賴)\s*(?:id)?\s*[:：]?\s*@?[a-z0-9._-]{3,}/i;

function messageNotesFor(text, norm, guarantee, themes, official = false) {
  const notes = [];
  const warns = WARNS_OTHERS.test(text);
  let severe = false, asksMoney = false; // asksMoney：直接跟你要錢、要驗證碼、要卡片（聊天畫面上要把話講清楚，不能只加外框）
  const push = (t) => { asksMoney = true; notes.push(t); };
  if (!warns && (FAKE_CASE.test(text) || FAKE_OFFICER.test(text))) {
    severe = true;
    notes.push('說你牽涉案件、要你配合或把錢交給「監管帳戶」。檢察官、警察不會用電話或訊息辦案，也不會替你保管錢，這是詐騙。');
  }
  if (asksToHandOverCode(text)) {
    push('對方要你把驗證碼或復原碼交出去。驗證碼等於你帳號的鑰匙，任何人（包括朋友、客服）都不該跟你要。');
  }
  if (asksFor(/先(付|匯|繳|儲值|轉|墊).{0,24}(才|就|再|退|開通|領|送)|(開通|解鎖|領取|出金).{0,12}(先|需)(付|繳|匯)/g, text)) {
    push('要你「先付錢」才能領錢、開通或解鎖，這是詐騙的典型手法。');
  }
  // 「驗證碼請勿告知他人」是正常的提醒；叫你不要跟家人說才可疑
  if (KEEP_FROM_FAMILY.test(text) || (KEEP_SECRET.test(text) && !/驗證碼|認證碼|密碼|帳號|卡號|個資|個人資料/.test(text))
    || /不要打電話|不走平台/.test(text)
    || (/不能接電話|不方便(?:接|講)電話/.test(text) && /錢|匯|轉帳|借|驗證碼|點數|(?:加|換).{0,6}(?:line|賴)|新(?:的)?(?:號碼|手機|電話)|手機(?:壞|掉|送修)/i.test(text))) { // 「在開會不方便接電話，晚點回你」是平常話
    notes.push('要你保密、不要打電話，或不要透過平台交易，是詐騙常見手法。請直接打電話給本人或家人確認。');
  }
  if (!warns && BORROW.test(text)) {
    push('要你借錢、轉帳或代付。先打他原本的電話，聽到本人的聲音再決定；打不通就先不要轉。');
  } else if (findTransferInstruction(text) || asksFor(/(轉|匯)(到|入|進)(?!.{0,8}(?:您|你|本人|薪|原|自己|市民|鄉民|縣民|鎮民|民眾)).{0,10}(帳戶|帳號)/g, text)) {
    push('訊息要你轉帳到某個帳戶。轉帳前請先用你原本知道的電話打給對方確認，或撥 165 查詢。');
  }
  if (!warns && asksToCallBack(text)) {
    notes.push('說你的帳戶、卡片或證件有問題，要你打訊息裡的電話。先不要打那支電話；要確認，打提款卡或信用卡背面的號碼。');
  }
  if (!warns && asksFor(/(?:到|去|至|前往|操作|使用|用)[^。！？\n不沒無]{0,8}(?:atm|提款機|櫃員機)[^。！？\n不沒無]{0,20}(?:取消|解除|教[您你])/gi, text)) {
    push('要你去 ATM（提款機）取消、解除設定。ATM 只能把錢轉出去，不能取消分期或扣款，這是詐騙。');
  }
  if (!warns && asksFor(/(?:寄|交|送|收取|收走|拿走)[^。！？\n]{0,8}(?:提款卡|金融卡|存摺(?!.{0,2}影本|封面))|(?:提款卡|金融卡|存摺(?!.{0,2}影本|封面))[^。！？\n]{0,16}(?:寄至|寄到|寄給|交給|放到|收取|收走|到府收|專人)/g, text)) {
    push('要你把提款卡、存摺寄出去或交給別人。銀行、政府、警察都不會來收卡片，這是詐騙。');
  }
  if (!warns && /(?:中了?|獲得|抽中)[^。！？\n]{0,16}(?:獎|大獎|獎金|頭獎|百萬)[^！？\n]{0,24}(?:先|需|須)[^。！？\n]{0,4}(?:繳|付|匯)[^。！？\n]{0,8}(?:稅|費|元|萬)/.test(text)) {
    push('說你中獎，要你先繳稅或繳費才能領。真的中獎，稅是領獎時直接從獎金扣，不會要你先付錢，這是詐騙。');
  }
  if (!warns && /(?:違禁品|查扣|涉案|配合調查)[^。！？\n]{0,24}(?:保證金|押金|罰款)|(?:繳|付|匯)[^。！？\n]{0,6}(?:保證金|押金)[^。！？\n]{0,16}(?:警官|檢察官|專員)/.test(text)) {
    push('說你的東西被查扣，要你先繳保證金或罰款。海關、警察不會用訊息跟你收錢，這是詐騙。');
  }
  if (guarantee.length) notes.push(`訊息宣稱「${guarantee[0]}」，合法投資不會保證獲利，很可能是假投資`);
  else if (!warns && INVEST_GROUP.test(text)) notes.push('拉你進投資群組、免費報明牌，是假投資常見的開頭。不要加入，也不要照他說的買。');
  if (asksFor(/(加|私|密).{0,4}(LINE|賴)|LINE\s*ID|(?:(?<![\w.+-])|LINE\s*)@[a-z0-9._-]{3,}/gi, text) && (guarantee.length || themes.length)) notes.push('訊息要你加 LINE 帳號私下聯絡，這是詐騙常見手法');
  else if (!warns && (PERSON_LINE.test(text) || (official && STAFF_LINE.test(text)))) notes.push('要你加「專員」「客服」這類人的 LINE。政府和銀行不會用私人的 LINE 幫你辦事。');
  return { notes, severe, asksMoney };
}

/**
 * 訊息裡沒有網址、也沒有明顯的詐騙說法時，是哪一種訊息：給 verdict.js 決定要跟使用者說什麼。
 * code＝驗證碼簡訊；org＝自稱公司或政府；quiet＝沒有提到錢、個資、電話或加好友；其他（多半是「認識的人」傳的）回傳 null
 */
const TOUCHY = /錢|元|塊|[\d一二兩三四五六七八九十百幾]\s*[萬千](?!步|人|里|公尺)|現金|(?:到|去|至|操作)[^。！？\n]{0,6}atm(?!旁)|櫃員機|金融卡|存摺|扣款|刷卡(?!機)|收卡|禮物卡|mycard|gash|序號|比特幣|虛擬貨?幣|按\s*\d\s*(?:由|轉|鍵)|涉案|匯|轉帳|帳號|帳戶|付款|付費|繳|信用卡|提款|卡號|驗證|密碼|身分|身份|證件|line|賴|加我|加入|好友|群組|號碼|換(?:手機|電話)|投資|股票|貸|獎|領取|領|補助|包裹|法院|檢察|警|凍結|點數|儲值|代購|打工|兼職|高薪|日薪|借|私訊|客服|聯絡|聯繫|撥打|回撥|來電|回電|致電|急|\d{7,}|\d{2,4}[-\s]\d{3,4}[-\s]?\d{3,4}|https?:|@/i;
function messageTopic(text, org) {
  if (/驗證碼|認證碼|簡訊碼|動態密碼|OTP/i.test(text) && /(?<!\d)\d{4,8}(?!\d)/.test(text)) return 'code';
  // 「媽，我剛下高鐵」只是順口提到名字，不是自稱高鐵公司
  if (org && (TOUCHY.test(text) || /【|您|會員|用戶|客戶|通知|公告/.test(text))) return 'org';
  if (TOUCHY.test(text)) return null;
  const han = (text.match(/\p{Script=Han}/gu) || []).length, letters = (text.match(/\p{L}/gu) || []).length;
  if (/[\uFFFD□]|=\?utf-8\?/i.test(text) || (letters - han >= 12 && han < letters / 2)) return 'unreadable';
  if (/^[\s\p{P}\p{S}]*$/u.test(text) || (han <= 6 && /^\W*(?:(?:立即|馬上|請)?(?:處理|查看|點擊|點我|點此|確認|前往|更新|了解).{0,4}|.?(?:照片|圖片|影片|貼圖|檔案).?|已傳送.{0,4})\W*$/u.test(text.replace(/[\[\]]/g, '')))) return 'unreadable';
  return 'quiet';
}

// 訂單、出貨、訂房通知的寫法；出現右邊這些催你處理的字，就不當成一般訂單信
const ORDER_WORDS = /訂單|訂購|出貨|下單|商品|購買|配送|送貨|取貨|宅配|物流|訂房|訂位|學費|購物金/;
const ORDER_RISK = /非(?:您|你)?本人|盜刷|異常|凍結|停權|停用|驗證|認證碼|(?:領取|確認|點(?:此|選|擊).{0,6})退款|退款(?:通知|失敗|異常|帳戶|資訊)|退稅|重新(?:配送|投遞|派送|安排)|(?:配送|投遞|派送|送達)(?:失敗|異常|未果)|(?:無法|未能)(?:配送|投遞|派送|送達)|地址(?:不詳|錯誤|有誤|不完整|不全)|(?:更新|補填|確認)(?:地址|收件|資料|付款)|補(?:繳|付|件)|罰|滯留|關稅|中獎|解除|(?:取消|停止)(?:交易|付款|扣款|分期)|重複(?:扣款|付款)|身分證|安全碼|扣款/;
const CARD_AS_PAYMENT = /(?:付款方式|使用|以|用|可用|或|、|：|:)[^。！？\n]{0,10}信用卡|信用卡(?=一次付清|付款(?!資料|資訊)|（|\(|末|尾|分期|刷卡|支付|$)/gm;
// 手機網頁「傳給家人提醒他們」會附的句子（web/template.html）
const OWN_SHARE = /這則訊息(?:很可能是詐騙|有可疑的地方|有可疑)，|(?:先)?不要點裡面的連結。|不要照做，也不要打裡面的電話。|它在假裝是「[^」\n]{1,30}」。|收到奇怪的訊息，可以自己貼上來檢查：/g;
function openPlace(url) {
  try {
    const u = new URL(url);
    const h = u.hostname.toLowerCase();
    if (u.pathname.length <= 1 && !u.search) return null; // 首頁就是官網
    return OPEN_PLACES.find((x) => x.re.test(h) && (!x.path || x.path.test(u.pathname))) || null;
  } catch { return null; }
}

/** 找出寄件人信箱：優先看「From／寄件者／差出人」那一行，其次是 options.sender */
function findSender(text, given) {
  if (given && given.address) return { name: given.name || '', address: String(given.address).toLowerCase() };
  const line = text.match(/^\s*(?:from|寄件者|寄件人|發件人|送件者|差出人|送信者)\s*[:：]\s*(.+)$/im);
  const m = line && line[1].match(/([\w.+-]+)@((?:[\w-]+\.)+[a-z]{2,})/i);
  return m ? { name: line[1].replace(/<.*?>/g, '').trim(), address: `${m[1]}@${m[2]}`.toLowerCase() } : null;
}

/** 這個工具自己的網頁 */
function isOwnPage(url) {
  try { const u = new URL(url); return !u.username && !u.port && `${u.protocol}//${u.host}${u.pathname}/`.startsWith(PROJECT.pages); } catch { return false; }
}

/**
 * 判斷一則簡訊、LINE 訊息或 Email：訊息「自稱是誰」和連結（與寄件人）的「實際網域」是否一致，以及要你在連結裡做什麼。
 * @param {string} text 訊息全文
 * @param {object} ctx
 * @param {{ links?: string[], sender?: { name?: string, address?: string }, now?: Date }} options 網頁信箱模式會另外給連結的真正網址與寄件人；now 是測試用的日期
 * @returns {{ items: object[], noUrl: boolean, messageNotes: string[], claim: string|null, sender: object|null, overall: string|null, worst: object|null }}
 *   handout 是「政府發錢」的正確管道與現況（沒有連結也會有）。overall 是整則訊息的燈號、worst 是最需要注意的連結（算法在 verdict.js，各入口直接用，不要另外算）
 */
export function assessMessage(text, ctx, options = {}) {
  const raw = String(text || '');
  // 藏在字中間的看不見字元（Andr​oid、処‍理）
  const hiddenChars = (raw.match(/[\p{L}\p{N}][​-‏⁠-⁤﻿­᠎͏]+[\p{L}\p{N}]/gu) || []).length;
  const clean = raw.replace(INVISIBLE_RE, '');
  const lower = clean.toLowerCase();
  const norm = normText(clean);

  // 自稱是誰（英文名稱容許混入字元：lChunghwalTelecom）
  let claim = null, obfuscated = null;
  // 名稱出現在開頭或【】裡，才是「自稱」；夾在句子中間多半是地點、話題（在市政府前面集合）
  // inOrder：訂單信裡的「送貨方式：黑貓宅急便」「信用卡（國泰世華）」，冒號和括號後面只是付款、寄送的方式
  const leads = (name, inOrder = false) => {
    const n = name ? normText(name) : '';
    const i = n ? speakingAt(norm, n) : -1;
    if (inOrder && /(?:使用|改用|由|以|用|透過|經由|至|到|或|與|和|及)$/.test(norm.slice(0, Math.max(0, i)))) return false;
    return i >= 0 && (i <= 8 || (inOrder ? /[【\[《「]$/ : /[【\[《「(（:：]$/).test(norm.slice(0, i)) || /(?:我是|這是|這裡是|這裏是|此為|來自|代表|通知|提醒您?)$/.test(norm.slice(0, i)));
  };
  // 一則訊息可能提到好幾家（訂單信裡有銀行、有物流）：有人以自己的名義說話時，以他為準
  for (const c of ctx.claims) {
    if (c.re) {
      const m = c.re.exec(lower);
      if (m) {
        const gaps = m.slice(1).filter((g) => g !== undefined);
        const odd = gaps.some((g) => /[a-z0-9]/.test(g));
        if (claim && !odd && !leads(c.alias || c.display)) continue;
        claim = c;
        obfuscated = odd ? clean.slice(m.index, m.index + m[0].length + 2).trim() : null;
        if (odd || leads(c.alias || c.display)) break;
      }
    } else if (c.alias && (c.site.category === '政府機關' ? speakingAt(norm, c.alias) >= 0 : norm.includes(c.alias))) {
      if (claim && !leads(c.alias)) continue;
      claim = c;
      if (leads(c.alias)) break;
    }
  }
  // 政府發錢（普發現金、縣市與鄉鎮加碼）
  const handout = detectHandout(clean);
  const guide = handout ? handoutGuide(handout, options.now) : null;
  const govName = findGov(norm);
  const gov = govName || findAny(norm, GOV_PROGRAMS)[0] || (handout && handout.label) || null;
  const themes = [...findAny(norm, PAYMENT_THEMES), ...findAny(norm, BENEFIT_THEMES)];
  const guarantee = findAny(norm, INVESTMENT_GUARANTEE);
  // 訂單信會寫「匯款至玉山銀行」「由黑貓宅急便寄出」「使用中國信託信用卡付款」：是在說怎麼付錢、怎麼寄，不是自稱
  const writer = findSender(clean, options.sender);
  const byName = (name) => Boolean(writer && name && normText(writer.name).includes(normText(name)));
  const orderMail = ORDER_WORDS.test(clean) && !ORDER_RISK.test(clean) && !hiddenChars && !obfuscated;
  const mentioned = Boolean(claim && orderMail && !leads(claim.alias || claim.display, true) && !byName(claim.alias || claim.display));
  const govMentioned = Boolean(!claim && govName && orderMail && !leads(govName, true) && !byName(govName));
  const asks = MSG_ASKS.filter(([re, label]) => asksFor(re, orderMail && label === '信用卡資料' ? clean.replace(CARD_AS_PAYMENT, '') : clean));
  const secrets = asks.filter(([, , secret]) => secret).map(([, label]) => label);
  const pressure = [URGENCY, LURE, THREAT].filter((re) => re.test(clean)).length > 0;

  // 語氣：叫你去做（請至、點此、您尚未…），還是在分享消息、聊天、做促銷
  const personal = PERSONAL.test(clean);
  const act = CALL_TO_ACT.test(clean.normalize('NFKC'));
  const sharing = NEWS_LIKE.test(clean) && !personal && !secrets.length;
  const promo = SHOP_PROMO.test(clean) && !personal && !secrets.length && !CLAIM_WORDS.test(clean);
  // 政府發錢名義＋非政府連結要扣幾分
  const handoutWeight = (v) => {
    if (promo) return 10;
    if (sharing) return 25; // 留一句提醒，不亮黃燈
    // 公司、社團登記網域（.com.tw／.org.tw）轉述消息：農會、銀行的公告
    if (/\.(com|org|net)\.tw$/.test(v.registrable || '') && v.score < 15 && !personal && !secrets.length) return 40;
    return personal || act || secrets.length || handout.claim || v.score >= 30 ? 85 : 40;
  };

  // 寄件人
  let sender = writer;
  if (sender) {
    const domain = sender.address.split('@')[1];
    const sv = assessUrl('https://' + domain + '/', ctx);
    const free = FREE_MAIL.has(domain);
    const claimOk = claim && claim.site.domains.some((d) => domain === d || domain.endsWith('.' + d));
    let problem = null;
    if (claim && !claimOk && !mentioned) problem = free ? `用免費信箱（${domain}）自稱「${claim.display}」，正規機構不會這樣寄信` : `寄件人的信箱 @${domain} 不是「${claim.site.name}」的（官方是 ${claim.site.domains[0]}）`;
    else if (gov && !govMentioned && !['gov', 'official'].includes(sv.level) && (leads(govName) || GOV_SENDER.test(sender.name) || (handout && personal && !promo))) problem = `以「${gov}」名義寄信，寄件人的信箱 @${domain} 卻不是政府的`;
    else if (sv.level === 'danger') problem = `寄件人的信箱 @${domain} 很可疑：${sv.reasons[0] && sv.reasons[0].text}`;
    sender = { ...sender, domain, level: sv.level, free, problem };
  }
  // 商店用自己的信箱寄信、連結也是自己的網站，兩邊一致
  const ownLink = (v) => Boolean(sender && !sender.free && !sender.problem && v.registrable && parseHost(sender.domain).registrable === v.registrable && !v.impersonating && v.score < CAUTION_SCORE);
  const resetMail = /重設.{0,6}密碼|忘記密碼|密碼重設/.test(clean) && /(?:不是|非|並非).{0,4}(?:本人|操作|申請|要求|提出)|忽略(?:這|此|本)/.test(clean) && !claim && !gov;

  // 家人轉傳的提醒裡會附這個工具自己的網址：不能把自己說成可疑網站（要整個網址前段完全相同才算）
  const found = [...new Set([...extractUrls(clean), ...(options.links || []).filter((h) => /^https?:\/\//i.test(h))])];
  const urls = found.filter((u) => !isOwnPage(u)).slice(0, 80);
  const disguised = hasDisguisedDot(clean);
  const all = urls.map((u) => {
    const v = assessUrl(u, ctx);
    if (['official', 'gov', 'trusted', 'skip', 'invalid'].includes(v.level)) {
      if (handout && v.level === 'gov' && guide.notYet && handout.scope !== 'local') {
        v.reasons.push({ text: `這是政府網站，但${guide.items[0].name}`, weight: 0 });
      }
      // 社群、雲端服務是「官方」的，但上面的貼文、檔案任何人都能放
      if (handout && v.level === 'official' && v.match && v.match.category !== '政府機關' && !sharing && !promo) {
        const apk = /\.(apk|xapk|apkm|exe|msi)(?:$|[?#])/i.test(u);
        const place = v.match.category === '網路服務' && !/(^|\.)(youtube\.com|youtu\.be|today\.line\.me|news\.yahoo\.com|news\.google\.com)$/.test(v.host);
        if (apk || (place && (personal || act))) {
          const w = apk ? 80 : 40;
          return { ...v, level: levelFor(w), score: w, channels: { topic: guide.topic, items: guide.items },
            reasons: [{ weight: w, text: apk ? `訊息以「${handout.label}」名義要你下載安裝程式。政府發錢不用安裝任何程式` : `${v.match.name}是正常網站，但上面的頁面和檔案誰都能放。政府不會用這裡讓你登記「${handout.label}」` }, ...v.reasons] };
        }
      }
      const other = claim && v.match && v.level === 'official' && !claim.site.domains.some((d) => v.host === d || v.host.endsWith('.' + d));
      // 臉書、YouTube、App 商店：網站是真的，但上面的東西誰都能放，不能因為網域是官方就亮綠燈
      const open = v.level === 'official' ? openPlace(u) : null;
      if (open) {
        const says = `連結是 ${open.name} 的頁面。上面的${open.what}誰都能放，不代表是本人或官方`;
        const w = sharing ? 0 : other && !mentioned ? 40 : (themes.length || secrets.length || guarantee.length) ? 35 : 0;
        const text = other && w ? `訊息自稱「${claim.display}」，但${says}` : w && themes.length ? `訊息以「${themes[0]}」為由要你點連結，但${says}` : says;
        return { ...v, level: w ? 'caution' : 'platform', score: w || 10, openPlace: open.name, reasons: [{ text, weight: w }] };
      }
      if (other) v.reasons.push({ text: `訊息自稱「${claim.display}」，但連結是「${v.match.name}」的網站，請確認`, weight: 0 });
      return v;
    }
    // 機構自己的短網址，訊息也自稱是它：不能說它假冒
    if (v.ownShort && claim && claim.site.name === v.ownShort && !secrets.some((x) => x !== '信用卡資料' || asksFor(/卡號|安全碼|有效期限|cvv/gi, clean))) return v;
    const extra = [];
    let imp = v.impersonating;
    // 訊息自稱某家公司（銀行、電商）時，照原本的品牌規則；政府機關或沒說是誰，才走「政府發錢」規則
    const byHandout = handout && !(claim && claim.site.category !== '政府機關' && leads(claim.alias || claim.display));
    if (byHandout) {
      const weight = handoutWeight(v);
      const who = handout.gov ? `${handout.gov.place}政府的網址是 www.${handout.gov.domain}` : '政府網站的網址以 .gov.tw 結尾（臺北市是 .gov.taipei）';
      extra.push({ weight, text: promo ? `訊息提到「${handout.label}」，看起來是商家促銷，連結不是政府網站`
        : sharing ? `訊息在轉述「${handout.label}」的消息，連結 ${v.displayHost} 不是政府網站。要登記或領取，請自己輸入政府網址查公告`
          : `訊息以「${handout.label}」名義要你點連結，但 ${v.displayHost} 不是政府網站。${who}` });
      if (guide.notYet && !sharing && !promo && (personal || act)) extra.push({ weight: 25, text: `${guide.items[0].name}。現在就叫你登記或領取的，都不是政府` });
      if (weight >= 40) imp = handout.gov ? { name: `${handout.gov.place}政府`, domain: handout.gov.domain, url: `https://www.${handout.gov.domain}/` } : { name: `${handout.label}主辦機關`, domain: null, url: null, hint: '真正的政府網站，網址以 .gov.tw 結尾（臺北市是 .gov.taipei）' };
    } else if (mentioned || govMentioned) {
      // 寄件人和連結是同一個網站的，就是店家自己的信；看不出是誰寄的，只提醒
      if (!ownLink(v)) extra.push({ weight: v.tracker ? 20 : 30, text: `訊息提到「${claim ? claim.display : gov}」，但連結 ${v.displayHost} 不是它的網站。不記得買過東西，就不要點` });
    } else if (claim && v.tracker) {
      // 正規公司也會用電子報服務寄信，所以只提醒；有其他線索才升為危險
      extra.push({ weight: 50, text: `訊息自稱「${claim.display}」，但連結看不出最後會連到哪裡。請直接到「${claim.site.name}」官方網站或 App 查詢（官方是 ${claim.site.domains[0]}）` });
      imp = { name: claim.site.name, domain: claim.site.domains[0], url: officialUrl(claim.site) };
    } else if (claim && claim.site.category === '政府機關' && sharing && !handout) {
      // 轉貼新聞、評論（「縣政府說要等議會通過，你看這篇」）：提醒連結不是政府網站就好
      extra.push({ weight: 20, text: `訊息在轉述「${claim.display}」的消息，連結 ${v.displayHost} 不是政府網站` });
    } else if (claim) {
      // 只是提到名稱（「在玉山銀行旁邊的餐廳」），沒有自稱、沒有要你做什麼 → 提醒就好
      const mention = !leads(claim.alias || claim.display) && !act && !asks.length && !themes.length && !pressure && !personal && !obfuscated;
      extra.push({ weight: mention ? 40 : 85, text: `訊息自稱「${claim.display}」，但連結 ${v.displayHost} 不是「${claim.site.name}」的官方網站（官方是 ${claim.site.domains[0]}）` });
      imp = { name: claim.site.name, domain: claim.site.domains[0], url: officialUrl(claim.site) };
    } else if (gov && !leads(gov) && !act && !asks.length && !themes.length && !pressure && !personal) {
      // 「約市政府見，餐廳在這 https://…」：只是地點或話題，不加分
    } else if (gov) {
      extra.push({ weight: 85, text: `訊息以「${gov}」名義要你點連結，但那不是政府網站。政府網站的網址以 .gov.tw 結尾（臺北市是 .gov.taipei）` });
      imp = { name: gov, domain: null, url: null, hint: '真正的政府網站，網址以 .gov.tw 結尾（臺北市是 .gov.taipei）' };
    } else if (themes.length) {
      extra.push({ weight: 50, text: `訊息以「${themes.slice(0, 2).join('、')}」為由要你點連結，但我們不認識那個網站` });
    }
    if (resetMail && ownLink(v)) {
      extra.push({ weight: 20, text: '這是重設密碼的信。不是你自己按的，就不要點' });
    } else if (secrets.length && pressure) {
      extra.push({ weight: 65, text: `訊息要你點連結後提供${secrets.join('、')}，還用時間限制、好處或停權來催你。正規機構不會用簡訊或信件連結跟你要這些。` });
    } else if (secrets.length) {
      extra.push({ weight: 45, text: `訊息要你點連結後提供${secrets.join('、')}。請改從官方 App 或自己輸入官方網址進入確認。` });
    } else if (asks.length && pressure) {
      extra.push({ weight: 35, text: '訊息要你點連結付款，還限時催促。請改從官方 App 或自己輸入官方網址確認帳單。' });
    }
    const refund = themes.find((t) => /還付|退款|退費|退稅|給付|refund/i.test(t));
    if (refund) extra.push({ weight: claim || gov ? 25 : 35, text: `以「${refund}」為由要你點連結確認。真正的退稅、退款會直接退回原付款方式或帳戶，不需要你點信件或簡訊裡的連結` });
    else if (claim && themes.length && v.tracker) extra.push({ weight: 25, text: `以「${themes[0]}」為由要你點連結確認資料，但看不出會連到哪裡` });
    if (obfuscated) extra.push({ weight: 30, text: `寄件人或內文把「${claim.display}」拆開寫（${obfuscated}），這是躲過垃圾信過濾的手法` });
    if (hiddenChars) extra.push({ weight: 30, text: `內文藏了 ${hiddenChars} 個看不見的字，這是躲過垃圾信過濾的手法，正規通知不會這樣做` });
    if (sender && sender.problem) extra.push({ weight: 40, text: sender.problem });
    if (disguised) extra.push({ weight: 30, text: '訊息把網址裡的「.」換成別的符號，要你自己改回來。這是躲過過濾的手法，正規通知不會這樣寫網址' });
    if (guarantee.length) extra.push({ weight: 60, text: `訊息宣稱「${guarantee[0]}」。合法投資不會保證獲利，這是假投資常見話術` });
    if (!extra.length) return v;
    const channels = byHandout ? { topic: guide.topic, items: guide.items } : paymentChannels(`${clean}\n${themes.join(' ')}`, claim && claim.site);
    const ws = extra.map((e) => e.weight).sort((x, y) => y - x);
    const score = Math.min(100, Math.round(v.score + ws[0] + 0.5 * ws.slice(1).reduce((x, y) => x + y, 0)));
    return { ...v, score, level: levelFor(score), impersonating: imp, channels, reasons: [...extra, ...v.reasons.filter((r) => r.weight > 0)].sort((x, y) => y.weight - x.weight) };
  });

  // 詐騙簡訊會先塞一堆官方連結、把假連結放最後：全部判斷過，官方的每個網域留一個，其餘依危險程度排序
  const seenSafe = new Set();
  const items = all.length <= 15 ? all : [...all]
    .sort((x, y) => (LEVEL_RANK[y.level] || 0) - (LEVEL_RANK[x.level] || 0) || y.score - x.score)
    .filter((v) => !['official', 'gov', 'trusted'].includes(v.level) || (!seenSafe.has(v.registrable) && seenSafe.add(v.registrable)))
    .slice(0, 15);

  const payout = handoutNotes(clean, handout, options.now);
  const risk = messageNotesFor(clean, norm, guarantee, themes, Boolean(claim || gov));
  const severe = Boolean(payout.severe || risk.severe);
  const notes = [...payout.notes, ...risk.notes];
  if (hiddenChars) notes.unshift(`內文藏了 ${hiddenChars} 個看不見的字，這是詐騙信躲過濾的手法。`);
  if (obfuscated) notes.unshift(`寄件人或內文把「${claim.display}」拆開寫（${obfuscated}），這是詐騙信躲過濾的手法。`);
  if (sender && sender.problem) notes.unshift(sender.problem);
  // 只有這個工具自己的網址、沒有別的內容：別人加一句「已用官網守門員檢查過」不能讓提醒消失
  const rest = found.reduce((t, x) => t.split(x).join(' ').split(x.replace(/^https?:\/\//i, '')).join(' '), clean).replace(OWN_SHARE, '').trim();
  return {
    items, noUrl: !urls.length, ownUrl: urls.length < found.length && !urls.length && normText(rest).length <= 12 && !TOUCHY.test(rest),
    topic: urls.length ? null : messageTopic(clean, claim || gov), messageNotes: [...new Set(notes)], claim: claim ? claim.site.name : gov, sender,
    // 「政府發錢」＋操作 ATM、付手續費、交驗證碼：沒有連結也一定是詐騙
    overall: overallVerdict(items, notes, sender, severe), severe, asksMoney: Boolean(risk.asksMoney), worst: worstItem(items),
    handout: handout ? { label: handout.label, scope: handout.scope, place: handout.place, ...guide } : null,
  };
}
