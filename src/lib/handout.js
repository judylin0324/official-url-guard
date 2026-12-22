// 認出「政府發錢」的名義（普發現金、縣市與鄉鎮加碼），並給出正確管道。
//
// 詐騙簡訊的寫法很多：普發1萬元、普發10,000元、全民+1、縣民加碼、鄉公所發放、普.發.現.金……
// 用固定字串比對一定會漏，所以先把文字「摺疊」成同一種寫法，再用「誰發的＋發錢＋要你做什麼」的組合判斷。
import { LOCAL_GOVS, HANDOUTS } from '../data/handouts.js';

let liveHandouts = HANDOUTS; // 目前使用的發放資料（擴充功能每天會從專案網站更新）

// 常見簡體字：詐騙訊息常直接貼簡體，或夾幾個簡體字躲過濾
const SIMPLIFIED = {
  万: '萬', 现: '現', 发: '發', 领: '領', 记: '記', 县: '縣', 乡: '鄉', 镇: '鎮', 区: '區', 财: '財', 务: '務', 员: '員', 补: '補', 贴: '貼',
  红: '紅', 资: '資', 验: '驗', 证: '證', 码: '碼', 账: '帳', 户: '戶', 号: '號', 银: '銀', 兴: '興', 济: '濟', 经: '經', 费: '費', 开: '開',
  点: '點', 击: '擊', 确: '確', 认: '認', 国: '國', 库: '庫', 请: '請', 权: '權', 给: '給', 贰: '貳', 办: '辦', 总: '總', 预: '預', 过: '過',
  臺: '台', 賬: '帳', 壹: '一', 貳: '二', 参: '三', 參: '三', 伍: '五', 陸: '六', 仟: '千', 佰: '百',
};

/** 摺疊成同一種寫法：全形轉半形、簡轉繁、去空白與看不見的字元、去掉夾在中文字之間的符號、10,000 → 10000 */
export function foldHandoutText(s) {
  return String(s || '').normalize('NFKC').toLowerCase()
    .replace(/[\u200b-\u200f\u2060-\u2064\ufeff\u00ad\u180e\u034f]/g, '')
    .replace(/[万现发领记县乡镇区财务员补贴红资验证码账户号银兴济经费开点击确认国库请权给贰办总预过臺賬壹貳参參伍陸仟佰]/g, (c) => SIMPLIFIED[c] || c)
    .replace(/\s+/g, '')
    .replace(/(\d),(?=\d{3})/g, '$1')
    .replace(/([\u3400-\u9fff])[.*_|·•‧・~^\-/]+(?=[\u3400-\u9fff])/g, '$1');
}

const MONEY = '(?:nt\\$?|新台幣|台幣)?(?:\\d{4,6}|\\d{1,2}(?:\\.\\d)?萬|[一二兩三四五六七八九十]{1,3}[萬千](?:\\d{3,4})?)(?:元|塊|圓)?';
// 中央普發的說法。公司、社團發獎金也會說「普發」，前面有這些字就不算
const CENTRAL = new RegExp(`(?:公司|老闆|年終|尾牙|福委會|同仁|部門|社團|工會|加薪|調薪)?.{0,6}普發(?:全民|全國)?(?:現金|紅包|消費|振興|補助|津貼|${MONEY})`);
const PRIVATE_PAYER = /公司|老闆|年終|尾牙|福委會|同仁|部門|社團|工會|加薪|調薪/;
const SLOGAN = /(?:政府|行政院|財政部).{0,3}(?:發放|發給|普發|補助)(?:現金|每人|全民)|全民(?:\+1|加1|加一)|政府相挺|ai紅利|全民(?:共享)?(?:普發|現金|發錢)|全民共享(?:經濟|成果|紅利)|共享經濟成果/;

const PLACES = LOCAL_GOVS.map((g) => ({ ...g, folded: g.place.replace('臺', '台') }));
const COUNTY = PLACES.map((p) => p.folded).join('|');
const COUNTY_SHORT = PLACES.map((p) => p.folded.slice(0, 2)).filter((v, i, a) => a.indexOf(v) === i).join('|');
// 「縣民」後面接這些字是別的意思：縣民宿、市民廣場、嘉義縣民雄鄉…
const NOT_PEOPLE = '(?!宿|間|國|意|生|權|俗|謠|雄|廣場|大道|代表|卡|活動|中心|農場|運動)';
// 「市政府站」「縣政府合法民宿」是地名或資格，不是政府在說話（checker.js 的機構名稱比對也用這一條）
export const NOT_SPEAKING = /^(?:站|捷運|公車|旁|附近|對面|斜對|前面|前方|前廣場|後面|隔壁|周邊|廣場|轉運站|門口|合法|立案|核准|核發|許可|認證|登記在案|登記字號|登記證|字第|走路|步行|商圈|大樓|集合|見面|見(?:$|[,，。!！]))/;
const LOCAL_GOV = new RegExp(`(?:(${COUNTY})|(${COUNTY_SHORT}))?(?:([\\u4e00-\\u9fff]{1,3}[鄉鎮市區])公所|(?:縣|市)政府|(?:縣|市)府|([\\u4e00-\\u9fff]{1,2}[鄉鎮])?(?:縣|市|鄉|鎮)民${NOT_PEOPLE}|公所)`, 'g');
const LOCAL_MONEY = new RegExp(`普發|(?:現金|紅包|振興(?:經濟)?金|消費金|慰助金|慰問金|禮金|共享金|共好金|補助金)|加碼.{0,6}${MONEY}|(?:每人|每位|人人).{0,6}${MONEY}|(?:發放|發給|領取|可領|請領).{0,6}${MONEY}|${MONEY}.{0,8}(?:尚未領|未領|待領|可領|入帳|發放|登記|申領|領取)`);
const CLAIM = /登記|登錄|領取|領錢|領到|申請|申領|請領|入帳|匯入|撥款|補登|補領|未領|資格|發放|更新.{0,4}帳/;
// 沒說是誰發的，但「你有一筆 1 萬元現金沒領／入帳失敗」本身就是冒領補助的話術
const ORPHAN = /(?:[12]0000|6000|[12一二兩]萬|六千)元?(?:現金|補助|款項|政府).{0,4}(?:入帳失敗|尚未領|未領|逾期|待領|領取資格)|國庫署?.{0,12}(?:\d{4,5}元|萬元|入帳|領取)/;
const NOT_ORPHAN = /信用卡|刷卡|回饋|退款|貨款|訂單|紅利|薪|貸款|保單/;
// 「臺東縣海端鄉每人1萬元」：沒寫公所，但地名後面直接接發錢
const PLACE_PAYS = new RegExp(`(?:(${COUNTY})([\\u4e00-\\u9fff]{1,3}[鄉鎮市區])?|()([\\u4e00-\\u9fff]{2}[鄉鎮]))(?:普發|加碼|發放|發錢|每人|每位|人人)(?:可領|發放|領取|發給|現金|紅包)?${MONEY}`);
const TRAVEL = /住宿|訂房|旅遊|行程|導覽|票|優惠券|露營|包棟|餐/;

function findPlace(name) {
  const n = String(name || '').replace('臺', '台');
  if (!n) return null;
  const same = PLACES.filter((p) => p.folded === n || (n.length === 2 && p.folded.startsWith(n)));
  return same.length === 1 ? same[0] : null; // 只寫「新竹」「嘉義」時分不出縣或市，不亂猜
}

/**
 * 認出文字是不是以「政府發錢」為名義
 * @returns {{ scope: 'central'|'local'|'orphan', label: string, place: string|null, gov: {place,domain}|null, claim: boolean, item: object|null }|null}
 */
export function detectHandout(text) {
  const t = foldHandoutText(text).slice(0, 20000);
  if (!t) return null;
  const claim = CLAIM.test(t);
  // 地方：要同時有「地方政府或縣市民」和「發錢」，而且兩者離得不遠
  const localItems = liveHandouts.items.filter((x) => x.scope === 'local');
  const local = (near, county, short, township) => {
    const hit = localItems.find((x) => near.includes(x.place.replace('臺', '台'))) || localItems.find((x) => x.county && township && x.place.startsWith(township.slice(0, 2))) || null;
    const gov = findPlace(county) || findPlace(short) || (hit ? findPlace(hit.county || hit.place) : null);
    const place = hit ? hit.place : township || (gov && gov.place) || null;
    return { scope: 'local', label: place ? `${place}發放現金` : '地方政府發放現金', place, gov: gov ? { place: gov.place, domain: gov.domain } : null, claim, item: hit };
  };
  for (const m of t.matchAll(LOCAL_GOV)) {
    const end = m.index + m[0].length;
    if (/府$|公所$/.test(m[0]) && NOT_SPEAKING.test(t.slice(end, end + 8))) continue;
    const near = t.slice(Math.max(0, m.index - 40), end + 60);
    if (!LOCAL_MONEY.test(near)) continue;
    const township = (m[3] || m[4] || '').replace(/^.*[縣市](?=.{2,3}$)/, '');
    // 「新竹市民」「嘉義縣府」：簡稱後面的縣／市就是它的全名
    const kind = m[2] ? (m[0].match(/^..(縣|市)/) || [])[1] || '' : '';
    const r = local(near, m[1], m[2] ? m[2] + kind : '', township);
    // 全國性的普發簡訊也會提到「縣市政府」：沒說是哪裡、又用了中央的名目，就當成中央
    if (!r.place && (SLOGAN.test(t) || /普發現金/.test(t))) break;
    return r;
  }
  const pays = t.match(PLACE_PAYS);
  if (pays && !TRAVEL.test(t.slice(Math.max(0, pays.index - 20), pays.index + pays[0].length + 20))) {
    return local(t.slice(Math.max(0, pays.index - 10), pays.index + pays[0].length + 10), pays[1], '', pays[2] || pays[4] || '');
  }
  // 「普發 2 萬元」是另一個沒有生效的案子，說明要不一樣
  const centrals = liveHandouts.items.filter((x) => x.scope === 'central');
  const twenty = /普發(?:全民|現金)?(?:20000|2萬|兩萬|二萬)|(?:每人|領取?|現金).{0,4}(?:20000|2萬|兩萬|二萬)/.test(t) && !/(?:10000|1萬|一萬)/.test(t);
  const central = (twenty && centrals.find((x) => x.amount === 20000)) || centrals[0] || null;
  const m = t.match(CENTRAL);
  if ((m && !PRIVATE_PAYER.test(m[0])) || SLOGAN.test(t)) return { scope: 'central', label: '普發現金', place: null, gov: null, claim, item: central };
  if (ORPHAN.test(t) && !NOT_ORPHAN.test(t)) return { scope: 'orphan', label: '政府發放現金', place: null, gov: null, claim: true, item: central };
  return null;
}

/** 換成線上更新的發放資料（已通過 validateHandouts 檢查）；傳 null 就用內建的 */
export function setHandouts(data) { liveHandouts = data && Array.isArray(data.items) ? data : HANDOUTS; }

/** 給畫面用的發放現況列表：發放中 → 已公告 → 規劃中 → 沒有核定 */
export function handoutRows(now = new Date()) {
  const order = { open: 0, check: 2.5, notyet: 1, closed: 4 };
  const rows = liveHandouts.items.map((it) => {
    const st = handoutStatus(it, now);
    const host = it.site || it.officeSite;
    return { id: it.id, title: it.title, status: st.text, key: st.key, void: it.status === 'void', when: it.when, how: it.how, confirmed: it.confirmed,
      site: it.site, office: it.office, url: `https://${it.site || (host.split('.').length > 3 ? host : `www.${host}`)}/`, source: it.sources[0] || null };
  });
  rows.sort((a, b) => (order[a.key] + (a.void ? 1 : 0)) - (order[b.key] + (b.void ? 1 : 0)));
  return { asOf: liveHandouts.asOf, rows };
}

/** 這一筆在 now 這天的狀態（不會在資料過期後還說「還沒開始」） */
export function handoutStatus(item, now = new Date()) {
  const day = new Date(now.getTime() + 8 * 3600e3).toISOString().slice(0, 10); // 台灣日期
  if (item.closes && day > item.closes) return { key: 'closed', text: '已截止' };
  if (item.status === 'open') return { key: 'open', text: '發放中' };
  if (item.status === 'closed') return { key: 'closed', text: '已結束' };
  if (item.status === 'yearly') return { key: 'check', text: '每年例行，日期請問公所' };
  if (item.status === 'void') return { key: 'notyet', text: '沒有核定，領不到' };
  if (item.notBefore && day >= item.notBefore) return { key: 'check', text: '可能已開始，請到官網確認' };
  if (item.status === 'announced') return { key: 'notyet', text: '已公告，還沒開始' };
  // 地方的規劃還要議會通過，不能寫得像是一定會發
  return { key: 'notyet', text: item.scope === 'local' ? '還沒通過，不一定會發' : '還沒開始發' };
}

/**
 * 查某個地方有沒有發錢（「花蓮」「海端鄉」「中央」）。查不到就明說查不到，不猜。
 * @returns {{ asOf: string, query: string, rows: object[], note: string }}
 */
export function lookupHandouts(query, now = new Date()) {
  const { asOf, rows } = handoutRows(now);
  const q = foldHandoutText(query).replace(/[^\u4e00-\u9fff]/g, '').replace(/政府$|公所$|普發|現金|發錢|有沒有|有嗎|查詢|多少|什麼時候|的|了/g, '').slice(0, 12);
  if (!q) return { asOf, query: '', rows, note: '' };
  const byId = new Map(liveHandouts.items.map((x) => [x.id, x]));
  const hit = rows.filter((r) => {
    const it = byId.get(r.id);
    if (it.scope === 'central') return /^(?:中央|全國|全民|政府|財政部|行政院)$/.test(q);
    const names = [it.place, it.county || ''].filter(Boolean).map((x) => x.replace('臺', '台'));
    // 「台東」「海端」「台東縣海端鄉」都要找得到
    return names.some((n) => n.includes(q) || q.includes(n) || (q.length === 2 && n.startsWith(q))) && !(it.county && q.includes(it.county.replace('臺', '台')) && q.length > 3 && !q.includes(it.place.replace('臺', '台').slice(0, 2)));
  });
  const day = asOf.replace(/-/g, '/');
  return { asOf, query: q, rows: hit, note: hit.length ? '' : `「${q}」在我們的資料裡查不到地方普發（資料日期 ${day}）。查不到不代表沒有，也不代表訊息是真的：請自己查公所電話去問，不要點訊息裡的連結` };
}

/** 給使用者看的正確管道與辨識要點（訊息、網頁、手機網頁、LINE 共用） */
export function handoutGuide(h, now = new Date()) {
  if (!h) return null;
  const st = h.item ? handoutStatus(h.item, now) : null;
  const items = [];
  const local = h.scope === 'local';
  const notYet = Boolean(st && st.key === 'notyet' && h.item.scope === (local ? 'local' : 'central'));
  if (h.item && (h.item.scope === 'local') === local) {
    const src = h.item.confirmed || /依新聞報導/.test(h.item.when) ? '' : '（依新聞報導）';
    if (notYet) items.push({ name: `「${h.item.title}」現在${st.text}：${h.item.when}${src}` });
    else items.push({ name: `${h.item.title}（${st.text}）：${h.item.when}${src}` });
    if (local) items.push({ name: h.item.how });
    items.push(h.item.site
      ? { name: `唯一的官方網站：${h.item.site}`, url: `https://${h.item.site}/` }
      : { name: `${h.item.office}官網（自己輸入網址查公告）`, url: `https://${h.item.officeSite.split('.').length > 3 ? '' : 'www.'}${h.item.officeSite}/` });
  } else if (local) {
    items.push(h.gov
      ? { name: `${h.place && h.place !== h.gov.place ? `${h.place}公所或` : ''}${h.gov.place}政府官網（自己輸入網址查公告）`, url: `https://www.${h.gov.domain}/` }
      : { name: '縣市政府、公所的官網（網址以 .gov.tw 結尾，臺北市為 .gov.taipei）' });
    items.unshift({ name: `${h.place || '這個地方'}有沒有發錢，我們的資料裡查不到（資料日期 ${liveHandouts.asOf.replace(/-/g, '/')}）。查不到不代表是假的，請直接問公所` });
  }
  if (local) items.push({ name: '不確定就打 1999，或自己查公所電話去問；不要用訊息裡的電話' });
  items.push({ name: '政府不會用簡訊、Email、LINE 通知你點連結登記，也不會打電話要你操作 ATM 或網路銀行' });
  items.push({ name: '要信用卡、簡訊驗證碼、網銀或提款卡密碼、手續費的，一定是詐騙' });
  return { topic: h.label === '普發現金' || h.scope === 'orphan' ? '普發現金' : h.label, items, notYet, asOf: liveHandouts.asOf };
}
