import { renderVerdict, messageNodes, h, send, extractUrl, reportSite, REPORT_NOTE, FEEDBACK_NOTE, levelInfo } from './ui.js';

const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search).get('q') || '';
// 右鍵「檢查選取的訊息」：整段文字一起判斷，不只看第一個網址
let selected = '';
const url = extractUrl(q);
const open = (u) => { chrome.tabs.create({ url: u }); window.close(); };
const closeButton = (text, cls = 'btn') => h('button', { class: cls, text, onclick: () => window.close() });
const reportNodes = (v) => [
  h('button', { class: 'btn red', text: `通報 ${v.registrable || v.host}`, onclick: async () => { await reportSite(v); window.close(); } }),
  h('p', { text: REPORT_NOTE }),
];

async function initMessage() {
  document.querySelector('header h1').textContent = '檢查選取的訊息（連結還沒打開）';
  $('full').textContent = selected;
  $('fullLabel').textContent = '看剛才選取的文字';
  const r = await send({ type: 'assessMessage', text: selected });
  const { nodes, items, verdict } = messageNodes(r);
  $('result').replaceChildren(...nodes);
  $('srStatus').textContent = `檢查完成：${verdict.title}。${verdict.todo}`;
  const btns = $('btns');
  const bad = items.find((v) => ['danger', 'caution'].includes(v.level));
  // 整段訊息都沒問題，才提供「開啟」
  const good = r.items.filter((v) => ['official', 'gov'].includes(v.level));
  if (!r.overall && good.length && good.length === r.items.length) {
    btns.append(h('button', { class: 'btn green', text: `開啟 ${good[0].displayHost || good[0].host}`, onclick: () => open(good[0].url) }));
  }
  btns.append(closeButton('關閉', bad ? 'btn primary' : 'btn'));
  if (bad) btns.append(...reportNodes(bad));
}

async function init() {
  if (new URLSearchParams(location.search).has('selection')) {
    selected = (await chrome.storage.session.get('checkText')).checkText || '';
    await initMessage();
    return;
  }
  if (!url) {
    $('result').replaceChildren(h('div', { class: 'verdict lv-invalid' }, [h('h2', { class: 'title', text: '這裡面找不到網址' }), h('p', { class: 'muted', text: q.slice(0, 200) })]));
    $('btns').append(closeButton('關閉', 'btn primary'));
    return;
  }
  $('full').textContent = url;
  const v = await send({ type: 'assess', url });
  $('result').replaceChildren(renderVerdict(v, { context: 'link' }));
  const info = levelInfo(v);
  $('srStatus').textContent = `檢查完成：${info.title}。${info.todoLink || info.todo || ''}`;
  const btns = $('btns');
  if (['official', 'gov', 'trusted'].includes(v.level)) {
    btns.append(h('button', { class: 'btn green', text: '開啟這個網站', onclick: () => open(v.url) }), closeButton('關閉'));
    return;
  }
  const bad = ['danger', 'caution', 'platform'].includes(v.level);
  btns.append(closeButton(bad ? '關閉，不要打開' : '關閉', 'btn primary'));
  if (v.level === 'danger' || v.level === 'caution') btns.append(...reportNodes(v));
  if (v.level !== 'danger') btns.append(h('button', { class: 'btn', text: bad ? '還是要打開' : '打開看看', onclick: () => open(v.url) }));
  btns.append(h('button', {
    class: 'linkbtn', text: bad ? '這網站沒問題，擋錯了？告訴開發者' : '這是詐騙，卻沒抓到？告訴開發者',
    onclick: () => { send({ type: 'openIssue', kind: bad ? 'false-positive' : 'missed-scam', url: v.url }); window.close(); },
  }), h('p', { text: FEEDBACK_NOTE }));
}

init();
