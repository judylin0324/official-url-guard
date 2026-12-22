import { renderVerdict, h, send, extractUrl, channelsNode } from './ui.js';

const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search).get('q') || '';
// 右鍵「檢查選取的訊息」：整段文字一起判斷，不只看第一個網址
let selected = '';
const url = extractUrl(q);

async function initMessage() {
  document.querySelector('header h1').textContent = '檢查選取的訊息（連結尚未開啟）';
  $('full').textContent = selected;
  $('full').previousElementSibling.textContent = '選取的文字';
  const r = await send({ type: 'assessMessage', text: selected });
  const nodes = r.items.map((v) => renderVerdict(v, { maxReasons: 5 }));
  for (const note of r.messageNotes) nodes.push(h('div', { class: 'verdict lv-caution', text: note }));
  if (r.noUrl && !r.messageNotes.length) nodes.push(h('div', { class: 'verdict lv-unknown' }, [h('div', { class: 'title', text: '選取的文字裡沒有網址，沒辦法判斷真假' })]));
  if (r.handout && !r.items.some((v) => ['danger', 'caution', 'platform'].includes(v.level))) nodes.push(channelsNode({ topic: r.handout.topic, items: r.handout.items }));
  $('result').replaceChildren(...nodes);
  const btns = $('btns');
  const bad = r.items.find((v) => ['danger', 'caution'].includes(v.level));
  if (bad) {
    btns.append(h('button', {
      class: 'btn red', text: `一鍵通報 ${bad.registrable || bad.host}`,
      onclick: async () => {
        const res = await send({ type: 'prepareReport', url: bad.url });
        if (res) { try { await navigator.clipboard.writeText(res.text); } catch { /* 忽略 */ } }
        window.close();
      },
    }));
  }
  // 整段訊息都沒問題，才提供「開啟」
  const good = r.items.filter((v) => ['official', 'gov', 'trusted'].includes(v.level));
  if (!r.overall && good.length && good.length === r.items.length) {
    btns.append(h('button', { class: 'btn green', text: `開啟 ${good[0].displayHost || good[0].host}`, onclick: () => { chrome.tabs.create({ url: good[0].url }); window.close(); } }));
  }
  btns.append(h('button', { class: 'btn', text: '關閉', onclick: () => window.close() }));
}

async function init() {
  if (new URLSearchParams(location.search).has('selection')) {
    selected = (await chrome.storage.session.get('checkText')).checkText || '';
    await initMessage();
    return;
  }
  if (!url) {
    $('result').replaceChildren(h('div', { class: 'verdict lv-invalid' }, [h('div', { class: 'title', text: '找不到網址' }), h('p', { class: 'muted', text: q.slice(0, 200) })]));
    return;
  }
  $('full').textContent = url;
  const v = await send({ type: 'assess', url });
  $('result').replaceChildren(renderVerdict(v, { maxReasons: 5 }));
  const btns = $('btns');
  if (['official', 'gov', 'trusted'].includes(v.level)) {
    btns.append(h('button', { class: 'btn green', text: '開啟這個網站', onclick: () => { chrome.tabs.create({ url: v.url }); window.close(); } }));
  } else {
    if (v.impersonating && v.impersonating.url) {
      btns.append(h('button', { class: 'btn green', text: `改為前往${v.impersonating.name}官方網站`, onclick: () => { chrome.tabs.create({ url: v.impersonating.url }); window.close(); } }));
    }
    if (v.level === 'danger' || v.level === 'caution') {
      btns.append(h('button', {
        class: 'btn red', text: '一鍵通報這個網址',
        onclick: async () => {
          const r = await send({ type: 'prepareReport', url: v.url });
          if (r) { try { await navigator.clipboard.writeText(r.text); } catch { /* 忽略 */ } }
          window.close();
        },
      }));
    }
    if (v.level !== 'danger') {
      btns.append(h('button', { class: 'btn', text: '仍要開啟', onclick: () => { chrome.tabs.create({ url: v.url }); window.close(); } }));
    }
  }
  const kind = ['danger', 'caution', 'platform'].includes(v.level) ? 'false-positive' : 'missed-scam';
  btns.append(h('button', {
    class: 'btn', text: kind === 'false-positive' ? '這是正常網站？回報誤判' : '這是詐騙網站？回報漏判',
    onclick: () => { send({ type: 'openIssue', kind, url: v.url }); window.close(); },
  }));
  btns.append(h('button', { class: 'btn', text: '關閉', onclick: () => window.close() }));
}

init();
