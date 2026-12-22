// 各頁面共用：判斷結果的顯示方式
//
// 寫給不懂電腦的人看，順序固定：是什麼 → 現在該做什麼 → 一兩個最重要的理由，其餘收起來。
// 查不出來時不能說「安全」。
import { LEVEL_RANK, messageVerdict } from '../lib/verdict.js';

export const LEVEL_INFO = {
  official: { icon: '✓', title: '這是官方網站', todo: '網址是對的。' },
  gov: { icon: '✓', title: '這是政府或學校的網站', todo: '網址是對的。' },
  trusted: { icon: '–', title: '你設定過不要檢查這個網站' },
  platform: { icon: '!', title: '這一頁誰都能做，不是官方網頁', todo: '不要在這裡填卡號、身分證或密碼，也不要照著轉帳。' },
  unknown: { icon: '?', title: '我們不認識這個網站', todo: '一般小店、部落格大多是這樣：不代表有問題，也不代表安全。要你付錢、填卡號或身分證之前，先確認清楚，或打 165 問。' },
  caution: { icon: '!', title: '小心，有可疑的地方', todo: '先不要付錢，也不要填卡號、身分證或密碼。' },
  danger: { icon: '✕', title: '這很可能是詐騙網站', todo: '不要輸入任何資料，離開這個網站。', todoLink: '不要點開。你還沒打開它，不點就沒事。' },
  skip: { icon: '–', title: '這個頁面不用檢查' },
  invalid: { icon: '?', title: '看不懂這個網址' },
};
const PLAIN_SHOP = { icon: '!', title: '我們不認識這個網站', todo: '一般小店大多這樣，不代表是詐騙。自己找到的，確認過再付錢；從簡訊、LINE、廣告點進來的，先不要填卡號。' };
const KNOWN_SHOP = { icon: '–', title: '這是你認得的網站', todo: '你設定過不用再提醒。之後要是出現別的可疑地方，還是會警告你。' };
const USER_BLOCKED = { icon: '–', title: '你設定過要擋住這個網站', todo: '所以我們沒有打開它。這不代表它是詐騙。', todoLink: '所以打開它的時候會先擋下來。這不代表它是詐騙。' };
// 信箱、通訊軟體的網頁：網站是真的，信和訊息不一定
const messageSiteInfo = ({ name, kind, danger = 0, caution = 0 }) => {
  const thing = kind === 'mail' ? '信' : '訊息', n = danger || caution;
  if (n) return { icon: danger ? '✕' : '!', cls: danger ? 'lv-danger' : 'lv-caution', title: `有 ${n} 則${thing}${danger ? '很可能是詐騙' : '有可疑的地方'}`, todo: `在畫面上用${danger ? '紅' : '橘'}色標出來了。先不要照著做，也不要點裡面的連結。` };
  return { icon: '–', cls: 'lv-mine', title: `這裡是 ${name}`, todo: `網站是真的，但別人${kind === 'mail' ? '寄' : '傳'}來的${thing}可能是假的。有懷疑，就把內容貼到下面檢查。` };
};
export const levelInfo = (v) => (v.messageSite ? messageSiteInfo(v.messageSite) : v.userBlocked ? USER_BLOCKED : v.known ? KNOWN_SHOP : v.plainShop ? PLAIN_SHOP : LEVEL_INFO[v.level] || LEVEL_INFO.unknown);

export function h(tag, attrs = {}, children = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'text') e.textContent = v;
    else if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  for (const c of [].concat(children)) if (c != null && c !== false) e.append(c);
  return e;
}

/** 完整主機名稱，把真正的網站標粗，例如 www.ctbcbank.com.<b>verify-login.top</b> */
export function hostWithRegistrable(v) {
  const host = v.displayHost || v.host || '';
  const reg = v.registrable || '';
  const span = h('div', { class: 'host' });
  if (reg && host.endsWith(reg) && host !== reg) {
    span.append(host.slice(0, host.length - reg.length), h('b', { text: reg }));
  } else {
    span.append(h('b', { text: host }));
  }
  return span;
}

/** 前面加了別的字的網址，另外用一句話寫出真正的網站（只靠粗體，報讀軟體和視力不好的人看不出來） */
export function realSite(v) {
  const host = v.displayHost || v.host || '';
  const reg = v.registrable || '';
  if (['official', 'gov'].includes(v.level)) return null; // 官方網站的分站（messages.google.com），不用多說一句讓人疑惑
  if (!reg || host === reg || host === `www.${reg}` || !host.endsWith(reg)) return null;
  return h('div', { class: 'real' }, ['其實會連到：', h('b', { text: reg })]);
}

// 判斷依據分層：網址只是其中一層
export const LAYERS = [['url', '網址'], ['content', '網頁內容'], ['visual', '畫面'], ['behavior', '網頁偷偷做的事'], ['flow', '你填的資料送去哪'], ['chain', '你從哪裡點進來']];

function layered(reasons) {
  const used = LAYERS.filter(([k]) => reasons.some((r) => (r.layer || 'url') === k));
  if (used.length <= 1) return h('ul', {}, reasons.map((r) => h('li', { text: r.text })));
  return h('div', { class: 'layers' }, used.map(([k, name]) => h('div', { class: 'layer', 'data-layer': k }, [
    h('span', { class: 'layer-tag', text: name }),
    h('ul', {}, reasons.filter((r) => (r.layer || 'url') === k).map((r) => h('li', { text: r.text }))),
  ])));
}

/** 這一頁還查到什麼：從哪裡點進來、資料送到哪裡、網頁做了什麼 */
function pageRows(v) {
  const p = v.page;
  if (!p || !(p.chain || p.flow || p.behavior)) return [];
  const rows = [];
  if (p.chain && p.chain.length) rows.push(h('li', {}, [h('b', { text: '你從哪裡點進來：' }), [...p.chain.map((c) => c.host), v.displayHost || v.host].join(' → ')]));
  if (p.flow && p.flow.length) rows.push(h('li', {}, [h('b', { text: '你填的資料會送到：' }), p.flow.map((f) => (f.kind ? `${f.host}（${f.kind}）` : f.host)).join('、')]));
  if (p.behavior) {
    const b = [p.behavior.clipboard && '偷偷幫你複製東西', p.behavior.backTrap && '讓你按「上一頁」也離不開', p.behavior.debuggerTrap && '阻止別人檢查',
      p.behavior.blockContext && '不讓你按滑鼠右鍵', p.behavior.unloadTrap && '離開時想留住你'].filter(Boolean);
    rows.push(h('li', {}, [h('b', { text: '網頁偷偷做的事：' }), b.length ? b.join('、') : '這一項沒查到問題']));
  }
  return rows;
}

/** 分成「先給看的一兩個理由」和「收起來的其他理由」 */
export function splitReasons(v, max = 2) {
  const all = v.reasons || [];
  const strong = all.filter((r) => r.weight > 0).sort((a, b) => b.weight - a.weight);
  const notes = all.filter((r) => !(r.weight > 0));
  if (['danger', 'caution', 'platform'].includes(v.level)) return { first: strong.length ? strong.slice(0, max) : notes.slice(0, 1), rest: [...strong.slice(max), ...(strong.length ? notes : notes.slice(1))] };
  // 官方網站：第一句是「這是某某的官方網站」，標題已經寫了
  if (['official', 'gov'].includes(v.level)) return { first: notes.slice(1), rest: strong };
  // 不認識的網站：零星的小線索（網址有好幾個「-」…）不要攤開來嚇人
  if (v.level === 'unknown') return { first: v.pending ? notes : [], rest: strong };
  return { first: notes.slice(0, 2), rest: [] };
}

/**
 * @param {object} v 判斷結果
 * @param {{ context?: 'page'|'link'|'item' }} opts page＝目前開著的網頁；link＝還沒打開的連結；item＝整則訊息裡的其中一個連結（結論已寫在最上面）
 */
export function renderVerdict(v, { context = 'page' } = {}) {
  const info = levelInfo(v);
  const { first, rest } = v.messageSite || v.userBlocked ? { first: [], rest: [] } : v.known || v.plainShop ? { first: [], rest: v.reasons.filter((r) => r.weight > 0) } : splitReasons(v);
  const more = pageRows(v);
  const todo = context === 'item' ? null : context === 'link' && info.todoLink ? info.todoLink : info.todo;
  const mine = v.userBlocked || v.known;
  const card = h('div', { class: `verdict ${info.cls || (mine ? 'lv-mine' : `lv-${v.level}`)}` }, [
    h('div', { class: 'row' }, [
      h('div', { class: 'icon', 'aria-hidden': 'true', text: info.icon }),
      h('div', {}, [
        h('h2', { class: 'title', text: info.title }),
        v.match && !v.messageSite ? h('div', { class: 'who', text: v.match.name }) : null,
        v.host ? hostWithRegistrable(v) : null,
        realSite(v),
      ]),
    ]),
    todo ? h('p', { class: 'todo', text: todo }) : null,
    first.length ? h('ul', {}, first.map((r) => h('li', { text: r.text }))) : null,
  ]);
  const bad = !(v.userBlocked || v.known) && ['danger', 'caution', 'platform'].includes(v.level);
  const imp = v.impersonating;
  if (imp && ['danger', 'caution'].includes(v.level)) {
    card.append(h('div', { class: 'official-link' }, [
      `它在假裝是「${imp.name}」。`,
      imp.domain ? h('span', {}, ['真的網址是 ', h('b', { text: imp.domain })]) : imp.hint || '',
      imp.url ? h('div', { style: 'margin-top:8px' }, [h('a', { class: 'btn green', href: imp.url, target: '_blank', rel: 'noopener', text: '到真的網站' })]) : null,
    ]));
  }
  const ch = (v.page && v.page.channels) || v.channels;
  if (ch && ch.items && ch.items.length && bad) card.append(channelsNode(ch));
  if (rest.length || more.length) {
    card.append(h('details', { class: 'deep' }, [
      h('summary', { text: bad ? '為什麼這樣說？更多檢查結果' : '更多檢查結果' }),
      rest.length ? layered(rest) : null,
      more.length ? h('ul', {}, more) : null,
    ]));
  }
  return card;
}

/** 正確的繳費管道（例如停車費 → 各縣市停管處、超商、全國繳費網） */
export function channelsNode(ch) {
  return h('div', { class: 'channels' }, [
    h('b', { text: `${ch.topic}：請改用這些正確管道` }),
    h('ul', {}, ch.items.map((it) => h('li', {}, it.url
      ? [h('a', { href: it.url, target: '_blank', rel: 'noopener', text: it.name }), ' ', h('small', { class: 'muted', text: it.url.replace(/^https?:\/\//, '').replace(/\/$/, '') })]
      : [it.name]))),
  ]);
}

export function messageNodes(r) {
  const m = messageVerdict(r);
  const items = [...r.items].sort((a, b) => (LEVEL_RANK[b.level] || 0) - (LEVEL_RANK[a.level] || 0) || (b.score || 0) - (a.score || 0));
  const nodes = [h('div', { class: `verdict lv-${m.level}` }, [
    h('div', { class: 'row' }, [h('div', { class: 'icon', 'aria-hidden': 'true', text: m.icon }), h('h2', { class: 'title', text: m.title })]),
    h('p', { class: 'todo', text: m.todo }),
    r.messageNotes.length ? h('ul', {}, r.messageNotes.map((n) => h('li', { text: n }))) : null,
  ])];
  for (const v of items) nodes.push(renderVerdict(v, { context: 'item' }));
  if (r.handout && !items.some((v) => ['danger', 'caution', 'platform'].includes(v.level))) nodes.push(h('div', { class: 'verdict' }, [channelsNode({ topic: r.handout.topic, items: r.handout.items })]));
  return { nodes, items, verdict: m };
}

/** 已經填了資料或付了錢怎麼辦（文字在 src/content/rescue.js） */
export function rescueNode({ open = false } = {}) {
  const R = globalThis.OUG_rescue;
  if (!R) return null;
  return h('details', { class: 'rescue', open: open ? '' : null }, [
    h('summary', { text: R.title }),
    h('dl', {}, R.steps.flatMap((s) => [h('dt', { text: s.when }), h('dd', { text: s.act })])),
    h('p', { text: R.keep }),
    h('p', { text: R.hangup }),
  ]);
}

/** 通報：開啟政府的通報網站，通報內容先複製好 */
export async function reportSite(v, extra = {}) {
  const r = await send({ type: 'prepareReport', url: v.url, ...extra });
  if (r && r.text) { try { await navigator.clipboard.writeText(r.text); } catch { /* 有些環境不能寫剪貼簿 */ } }
  return r;
}
export const REPORT_NOTE = '會打開政府的「網路詐騙通報查詢網」，幫你填好網址。你自己按下送出，才會真的送出去。';
export const FEEDBACK_NOTE = '會打開這個工具在 GitHub 的回報頁（需要 GitHub 帳號，內容會公開，只附網址，不附你的資料）。';

/** 政府發錢的發放現況（中央＋各縣市鄉鎮） */
export function handoutList({ rows, asOf, note }) {
  return h('div', { class: 'handouts' }, [
    note ? h('p', { class: 'handout-note', text: note }) : null,
    ...rows.map((r) => h('details', { class: `handout st-${r.void ? 'void' : r.key}` }, [
      h('summary', {}, [h('span', { class: 'handout-tag', text: r.status }), ' ', r.title]),
      h('p', { text: `${r.when}${r.confirmed ? '' : '（依新聞報導，未見官方公告原文）'}` }),
      h('p', { text: r.how }),
      h('p', {}, [
        h('a', { href: r.url, target: '_blank', rel: 'noopener', text: r.site ? `官方網站 ${r.site}` : `${r.office}官網` }),
        r.source ? ' · ' : '',
        r.source ? h('a', { href: r.source, target: '_blank', rel: 'noopener', text: '資料出處' }) : null,
      ]),
    ])),
    h('p', { class: 'muted', text: `資料日期 ${asOf.replace(/-/g, '/')}。沒列出來的地方不代表沒有發，請打公所電話問。` }),
  ]);
}

/** 網址哪一天申請的 */
export function ageLabel(r) {
  if (!r || !r.created) return '查不到（有些國家的網址不公開申請日期）';
  const date = new Date(r.created).toLocaleDateString('zh-TW');
  if (r.days <= 90) return `${date} 申請，才 ${r.days} 天！剛申請的網址很可能是詐騙`;
  return `${date} 申請，已經 ${r.days >= 365 ? Math.floor(r.days / 365) + ' 年多' : r.days + ' 天'}`;
}

export function send(msg) {
  return chrome.runtime.sendMessage(msg);
}

/** 從貼上的簡訊文字中找出第一個網址；沒有 http 就自動補上 */
export function extractUrl(text) {
  const t = String(text || '').trim();
  const m = t.match(/https?:\/\/[^\s"'<>（）「」，。]+/i) || t.match(/(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s"'<>（）「」，。]*)?/i);
  if (!m) return null;
  return /^https?:\/\//i.test(m[0]) ? m[0] : 'https://' + m[0];
}
