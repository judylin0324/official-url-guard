import { h, send, hostWithRegistrable, realSite, splitReasons, rescueNode, reportSite, REPORT_NOTE, FEEDBACK_NOTE } from './ui.js';

const $ = (id) => document.getElementById(id);
// 兩種來源：導航攔截（網址有編碼）與 165／封鎖清單硬擋（網址原樣接在 url= 後面）
function readTarget() {
  const m = location.search.match(/[?&]url=(.*)$/);
  if (!m) return '';
  const src = new URLSearchParams(location.search.split('&url=')[0]).get('src');
  if (src === 'list') return m[1];
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}
const target = readTarget();
send({ type: 'countBlocked', kind: 'url' });

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.style.display = 'block';
  setTimeout(() => { t.style.display = 'none'; }, 5000);
}

async function init() {
  const v = await send({ type: 'warnVerdict', url: target });
  if (!v) return;
  $('host').replaceWith(Object.assign(hostWithRegistrable(v), { id: 'host', className: 'host' }));
  const real = realSite(v);
  if (real) $('host').after(real);
  // 最重要的兩個理由先寫，其他的接在後面，最多五個
  const { first, rest } = splitReasons(v);
  $('reasons').replaceChildren(...[...first, ...rest.filter((r) => r.weight > 0)].slice(0, 5).map((r) => h('li', { text: r.text })));
  $('rescue').replaceChildren(rescueNode() || '');
  $('reportNote').textContent = REPORT_NOTE;
  $('feedbackNote').textContent = FEEDBACK_NOTE;
  // 使用者自己設定要擋的網站：不要說它是詐騙，並且給一個改回來的按鈕
  if (v.userBlocked) {
    $('title').textContent = '你設定過要擋住這個網站';
    $('lead').textContent = '所以我們先不打開它。';
    $('reportBox').hidden = true;
    $('rescue').hidden = true;
    $('proceedBox').replaceWith(h('button', {
      class: 'linkbtn', text: '不要再擋這個網站，現在打開',
      onclick: async () => { await send({ type: 'unblockDomain', host: v.host }); location.replace(v.url); },
    }));
  }

  const imp = v.impersonating;
  if (imp) {
    $('imp').hidden = false;
    $('imp').replaceChildren(
      `它在假裝是「${imp.name}」。`,
      imp.domain ? h('span', {}, ['真的網址是 ', h('b', { text: imp.domain }), '。']) : h('span', { text: imp.hint || '' }),
    );
    if (imp.url) {
      $('official').hidden = false;
      $('official').href = imp.url;
      $('official').textContent = `到真的「${imp.name}」網站`;
    }
  }

  $('leave').addEventListener('click', () => send({ type: 'leave' }));
  if (v.userBlocked) return;
  $('falsePositive').addEventListener('click', (e) => { e.preventDefault(); send({ type: 'openIssue', kind: 'false-positive', url: v.url }); });
  $('report').addEventListener('click', async () => {
    const r = await reportSite(v);
    if (r && r.text) toast('已經打開政府的通報網站，在那一頁按送出就完成了');
  });
  $('ack').addEventListener('change', (e) => { $('proceed').disabled = !e.target.checked; $('trust').disabled = !e.target.checked; });
  // Google 表單、短網址這類很多人共用的網站，不能整個不檢查，只提供「這次先進去」
  if (v.shared || v.match) $('trust').hidden = true;
  $('trust').addEventListener('click', async () => {
    const r = await send({ type: 'trustDomain', domain: v.registrable || v.host, url: v.url });
    if (r && r.shared) { toast('這個網站上有很多不同的人做的網頁，不能整個都不檢查。請改按「這次先進去」。'); return; }
    location.replace(v.url);
  });
  $('proceed').addEventListener('click', async () => {
    await send({ type: 'allowHost', host: v.host });
    location.replace(v.url);
  });
}

init();
