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
  // 這一頁是之前留下來的：網站後來已經不擋了（例如你在工具列按了「不要再擋」），不要還寫「很可能是詐騙」
  if (v.level !== 'danger') {
    const ok = ['official', 'gov', 'trusted'].includes(v.level);
    document.title = '這個網站剛才被擋下來';
    $('title').textContent = '這個網站剛才被擋下來';
    $('lead').textContent = ok ? '現在已經可以打開了。' : '現在沒有查到它是詐騙，也不在你要擋的名單裡。不確定的話，還是先離開。';
    for (const id of ['reportBox', 'rescue', 'why', 'imp']) $(id).hidden = true;
    $('proceedBox').replaceWith(h('button', { class: ok ? 'btn green' : 'linkbtn', text: '打開這個網站', onclick: () => location.replace(v.url) }));
    $('leave').addEventListener('click', () => send({ type: 'leave' }));
    return;
  }
  // 使用者自己設定要擋的網站：不要說它是詐騙，並且給一個改回來的按鈕
  if (v.userBlocked) {
    $('title').textContent = '你設定過要擋住這個網站';
    document.title = '你設定過要擋住這個網站';
    $('lead').textContent = '所以我們先不打開它。這不代表它是詐騙。';
    $('whyTitle').textContent = '為什麼打不開？';
    document.querySelector('main').classList.add('mine');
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
  if (v.noTrust || v.match) $('trust').hidden = true;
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
