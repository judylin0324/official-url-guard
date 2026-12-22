// 各頁面共用：判斷結果的顯示方式
export const LEVEL_INFO = {
  official: { icon: '✓', title: '官方網站' },
  gov: { icon: '✓', title: '政府／學術機構網站' },
  trusted: { icon: '✓', title: '你信任的網站' },
  platform: { icon: '!', title: '網域是官方的，但內容不是' },
  unknown: { icon: 'i', title: '不在官方網站清單中' },
  caution: { icon: '!', title: '請小心：有可疑特徵' },
  danger: { icon: '✕', title: '高度疑似詐騙網站' },
  skip: { icon: '–', title: '這個頁面不需要檢查' },
  invalid: { icon: '?', title: '看不懂這個網址' },
};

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

/** 把網址的「真正網域」標粗，例如 www.ctbcbank.com.<b>verify-login.top</b> */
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

// 判斷依據分層：網址只是其中一層
export const LAYERS = [['url', '網址'], ['content', '網頁內容'], ['visual', '畫面'], ['behavior', '網頁行為'], ['flow', '資料流向'], ['chain', '來源']];

function reasonsNode(v, maxReasons) {
  const all = v.reasons || [];
  const positive = all.filter((r) => r.weight > 0);
  const shown = (positive.length ? positive : all).slice(0, maxReasons);
  if (!shown.length) return null;
  const used = LAYERS.filter(([k]) => shown.some((r) => (r.layer || 'url') === k));
  if (used.length <= 1) return h('ul', {}, shown.map((r) => h('li', { text: r.text })));
  return h('div', { class: 'layers' }, used.map(([k, name]) => h('div', { class: 'layer', 'data-layer': k }, [
    h('span', { class: 'layer-tag', text: name }),
    h('ul', {}, shown.filter((r) => (r.layer || 'url') === k).map((r) => h('li', { text: r.text }))),
  ])));
}

/** 這一頁的深層檢查：從哪裡來、資料送到哪裡、網頁做了什麼 */
export function deepNode(v) {
  const p = v.page;
  if (!p || !(p.chain || p.flow || p.behavior)) return null;
  const rows = [];
  if (p.chain && p.chain.length) rows.push(h('li', {}, [h('b', { text: '來源：' }), [...p.chain.map((c) => c.host), v.displayHost || v.host].join(' → ')]));
  if (p.flow && p.flow.length) rows.push(h('li', {}, [h('b', { text: '資料會送到：' }), p.flow.map((f) => (f.kind ? `${f.host}（${f.kind}）` : f.host)).join('、')]));
  if (p.behavior) {
    const b = [p.behavior.clipboard && '寫入剪貼簿', p.behavior.backTrap && '困住上一頁', p.behavior.debuggerTrap && '阻止檢查',
      p.behavior.blockContext && '封鎖右鍵', p.behavior.unloadTrap && '離開時挽留'].filter(Boolean);
    rows.push(h('li', {}, [h('b', { text: '網頁行為：' }), b.length ? b.join('、') : '沒有發現異常']));
  }
  return h('details', { class: 'deep' }, [h('summary', { text: '這一頁的深層檢查' }), h('ul', {}, rows)]);
}

export function renderVerdict(v, { maxReasons = 6 } = {}) {
  const info = LEVEL_INFO[v.level] || LEVEL_INFO.unknown;
  const card = h('div', { class: `verdict lv-${v.level}` }, [
    h('div', { class: 'row' }, [
      h('div', { class: 'icon', 'aria-hidden': 'true', text: info.icon }),
      h('div', {}, [
        h('div', { class: 'title', text: info.title }),
        v.match ? h('div', { class: 'who', text: v.match.name }) : null,
        v.host ? hostWithRegistrable(v) : null,
      ]),
    ]),
    reasonsNode(v, maxReasons),
  ]);
  const deep = deepNode(v);
  if (deep) card.append(deep);
  const ch = (v.page && v.page.channels) || v.channels;
  if (ch && ch.items && ch.items.length && ['danger', 'caution', 'platform'].includes(v.level)) {
    card.append(channelsNode(ch));
  }
  if (v.impersonating && ['danger', 'caution'].includes(v.level)) {
    const imp = v.impersonating;
    card.append(h('div', { class: 'official-link' }, [
      `疑似冒充「${imp.name}」。`,
      imp.domain ? h('span', {}, ['官方網址是 ', h('b', { text: imp.domain })]) : imp.hint || '',
      imp.url ? h('div', {}, [h('a', { href: imp.url, target: '_blank', rel: 'noopener', text: '→ 改為前往官方網站' })]) : null,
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
    h('p', { class: 'muted', text: `資料日期 ${asOf.replace(/-/g, '/')}。沒列出來的地方不代表沒有發，請打公所電話問；政府不會用簡訊、LINE 傳登記連結。` }),
  ]);
}

/** 網域註冊日期的文字 */
export function ageLabel(r) {
  if (!r || !r.created) return r && r.status === 'unsupported' ? '這種網域查不到註冊日期' : '查不到註冊日期（有些國家的網域不公開）';
  const date = new Date(r.created).toLocaleDateString('zh-TW');
  if (r.days <= 90) return `註冊於 ${date}，才 ${r.days} 天！新註冊的網站很可能是詐騙`;
  return `註冊於 ${date}（${r.days >= 365 ? Math.floor(r.days / 365) + ' 年多' : r.days + ' 天'}前）`;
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
