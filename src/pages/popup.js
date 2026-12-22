import { warningTarget } from '../lib/warning-target.js';
import { renderVerdict, messageNodes, rescueNode, h, send, ageLabel, handoutList, reportSite, REPORT_NOTE, FEEDBACK_NOTE, levelInfo } from './ui.js';

const $ = (id) => document.getElementById(id);
const say = (text) => { $('srStatus').textContent = text; }; // 給報讀軟體念的一句話

async function currentTab() {
  // ?tabId= 讓自動化測試能指定要顯示哪個分頁
  const forced = Number(new URLSearchParams(location.search).get('tabId'));
  if (forced) return chrome.tabs.get(forced);
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

/** 告訴網頁上的守門員設定改了：不用重新整理，填到一半的資料才不會不見。網頁沒有回應才重新整理 */
async function tellPage(tab, type) {
  if (!tab) return;
  // 網頁正跳著訊息框或很忙時不會馬上回答：不要一直等，也不用重新整理，它有空就會照做
  const r = await Promise.race([
    chrome.tabs.sendMessage(tab.id, { type }, { frameId: 0 }).catch(() => null),
    new Promise((ok) => setTimeout(() => ok(true), 1500)),
  ]);
  if (!r) chrome.tabs.reload(tab.id);
}

/**
 * 網頁上的守門員有沒有在工作：裝好以前就開著的分頁，要重新整理才會開始檢查。
 * 還在載入、或瀏覽器不讓任何擴充功能進去的網站（應用程式商店），不算。
 */
async function pageAlive(tab) {
  if (tab.status === 'loading' || /^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore|microsoftedge\.microsoft\.com\/addons)/.test(tab.url)) return true;
  const ping = chrome.tabs.sendMessage(tab.id, { type: 'ping' }, { frameId: 0 }).then(() => true, () => false);
  return Promise.race([ping, new Promise((r) => setTimeout(() => r(true), 1500))]); // 網頁很忙、沒空回答：不要誤報
}
/** 打不開的網頁（網址不存在、連線失敗、憑證有問題）：畫面是瀏覽器自己的錯誤頁，重新整理也沒有用 */
async function isErrorPage(tab) {
  const f = await chrome.webNavigation.getFrame({ tabId: tab.id, frameId: 0 }).catch(() => null);
  return Boolean(f && f.errorOccurred);
}
function reloadNotice(tab, text) {
  return h('div', { class: 'notice', id: 'notYet' }, [
    h('p', {}, [h('b', { text }), '重新整理之後就會開始檢查。填到一半的資料會不見，要先存好。']),
    h('div', {}, [h('button', { class: 'btn primary', id: 'reloadPage', text: '重新整理這一頁', onclick: () => { chrome.tabs.reload(tab.id); window.close(); } })]),
  ]);
}

/** 主要按鈕：只有真的有危險時才出現，一般網站不放任何嚇人的按鈕 */
function actionButtons(v, tab) {
  const box = $('actions');
  box.replaceChildren();
  $('rescue').replaceChildren();
  if (!v || !v.host) return;
  if (v.level === 'trusted') {
    box.append(h('button', {
      class: 'btn', text: '改回要檢查這個網站',
      onclick: async () => { await send({ type: 'untrustDomain', host: v.host }); await tellPage(tab, 'resume'); window.close(); },
    }));
    return;
  }
  if (v.known) {
    box.append(h('button', {
      class: 'btn', text: '改回要提醒',
      onclick: async () => { await send({ type: 'forgetShop', host: v.host }); await tellPage(tab, 'resume'); window.close(); },
    }));
    return;
  }
  if (v.level === 'danger') {
    // 放在結論正下方：這個視窗不高，放在最後面要捲動才看得到
    const leave = h('button', { class: 'btn primary leave', text: '離開這個網站', onclick: async () => { await send({ type: 'leave', tabId: tab && tab.id }); window.close(); } });
    const todo = $('current').querySelector('.todo');
    if (todo) todo.after(leave); else box.append(leave);
    if (v.userBlocked) {
      box.append(h('button', { class: 'btn', text: '不要再擋這個網站', onclick: async () => { await send({ type: 'unblockDomain', host: v.host }); if (tab) chrome.tabs.update(tab.id, { url: v.url }); window.close(); } }));
      return;
    }
    box.append(reportButton(v, tab), h('p', { class: 'small-note', text: REPORT_NOTE }));
  }
  if (['danger', 'caution'].includes(v.level) && !v.plainShop) $('rescue').replaceChildren(rescueNode());
}

function reportButton(v, tab, cls = 'btn red') {
  return h('button', {
    class: cls, text: '通報這個網站',
    onclick: async () => {
      // 從工具列通報：順便把目前的網頁截圖存證（警告頁不截）
      const onPage = tab && v.url === tab.url;
      await reportSite(v, { title: tab && tab.title, tabId: tab && tab.id, capture: onPage });
      window.close();
    },
  });
}

/** 很多人共用的網站（Google 表單…）不能整個不檢查或整個擋住 */
function cannotSet() {
  const text = '這個網站上有很多不同的人做的網頁，不能整個一起設定。覺得這一頁有問題，請按「通報這個網站」。';
  $('moreBox').replaceChildren(h('div', { class: 'notice', role: 'alert' }, [h('p', { text })]));
}

/** 比較少用、會改變設定的功能：收在「更多」裡，按了會先說明後果 */
function moreMenu(v, tab) {
  const box = $('moreBox');
  box.replaceChildren();
  if (!v || !v.host || ['skip', 'invalid', 'trusted'].includes(v.level) || v.userBlocked || v.known) return;
  const domain = v.registrable || v.host;
  const items = [];
  const item = (node, note) => { const d = h('div', { class: 'item' }, [node, note ? h('p', { text: note }) : null]); items.push(d); return d; };
  const withConfirm = (label, note, question, yes, act) => {
    const d = item(h('button', {
      class: 'linkbtn', text: label,
      onclick: () => {
        if (d.querySelector('.confirm')) return;
        const no = h('button', { class: 'btn small', text: '取消', onclick: (e) => { e.target.closest('.confirm').remove(); d.querySelector('.linkbtn').focus(); } });
        d.append(h('div', { class: 'confirm', role: 'alert' }, [
          h('p', { text: question }),
          h('div', { class: 'btns' }, [h('button', { class: 'btn small', text: yes, onclick: act }), no]),
        ]));
        no.focus();
      },
    }), note);
  };
  const doubtful = ['unknown', 'caution', 'platform', 'danger'].includes(v.level);
  if (doubtful && v.registrable) {
    const btn = h('button', {
      class: 'linkbtn', id: 'ageBtn', text: '這個網站開多久了？',
      onclick: async () => {
        if (btn.getAttribute('aria-disabled')) return;
        btn.setAttribute('aria-disabled', 'true');
        btn.textContent = '查詢中…';
        const r = await send({ type: 'domainAge', url: v.url });
        const line = h('div', { class: 'age-line' + (r && r.days != null && r.days <= 90 ? ' new' : ''), tabindex: '-1', text: `${v.registrable}：${ageLabel(r)}` });
        btn.replaceWith(line);
        line.focus();
      },
    });
    item(btn, '詐騙網站常常才開幾天。只會把網址的名稱送去查，不會送出你的資料。');
  }
  if (['unknown', 'caution', 'platform'].includes(v.level)) item(reportButton(v, tab, 'linkbtn'), `確定它是詐騙才按。${REPORT_NOTE}`);
  if (['unknown', 'caution'].includes(v.level) && !v.noTrust) {
    withConfirm('以後不再檢查這個網站', '你很確定它沒問題，不想再看到提醒時才用。',
      `之後在 ${domain} 上面，就算出現假的付款頁，也不會警告你。確定嗎？`, '確定，不再檢查',
      async () => {
        const r = await send({ type: 'trustDomain', domain, url: v.url, tabId: tab && tab.id });
        if (!r || !r.ok) { cannotSet(); return; }
        await tellPage(tab, 'stop'); // 網頁上的提醒要跟著消失
        await refresh();
        $('actions').querySelector('button')?.focus();
        say(`好，以後不檢查 ${domain}`);
      });
  }
  if (['unknown', 'caution', 'platform'].includes(v.level) && !v.shared) {
    withConfirm('以後都擋住這個網站', null, `之後打開 ${domain} 都會先被擋下來。要改回來，再按這個盾牌圖示就可以。`, '確定，擋住它',
      async () => {
        const r = await send({ type: 'blockDomain', domain, url: v.url });
        if (!r || !r.ok) { cannotSet(); return; }
        if (tab) chrome.tabs.reload(tab.id);
        window.close();
      });
  }
  const wrong = ['danger', 'caution', 'platform'].includes(v.level);
  if (!['skip', 'official', 'gov'].includes(v.level)) {
    item(h('button', {
      class: 'linkbtn', text: wrong ? '告訴開發者：這網站沒問題，擋錯了' : '告訴開發者：這是詐騙，卻沒抓到',
      onclick: () => { send({ type: 'openIssue', kind: wrong ? 'false-positive' : 'missed-scam', url: v.url }); window.close(); },
    }), FEEDBACK_NOTE);
  }
  if (items.length) box.append(h('details', { class: 'more' }, [h('summary', { text: '更多' }), ...items]));
}

async function refresh() {
  const tab = await currentTab();
  const url = tab && tab.url;
  let v;
  const web = Boolean(url && /^https?:/i.test(url));
  const alive = web ? await pageAlive(tab) : true;
  if (url && url.startsWith(chrome.runtime.getURL('src/pages/warning.html'))) {
    v = await send({ type: 'warnVerdict', tabId: tab.id, url: warningTarget(url) });
  } else if (web) {
    v = await send({ type: 'getTabVerdict', tabId: tab.id, url });
  } else {
    v = { level: 'skip', reasons: [{ text: '這是瀏覽器自己的頁面。打開網站時，會自動幫你檢查。', weight: 0 }] };
  }
  const broken = !alive && (await isErrorPage(tab));
  if (!alive && !broken && ['unknown', 'caution', 'platform'].includes(v.level) && !v.known) {
    // 只看得到網址，網頁要你做什麼還沒檢查：不能顯示一個看起來像結論的答案
    $('current').replaceChildren(reloadNotice(tab, '這一頁還沒檢查。它是裝好（或更新）官網守門員以前就開著的。'));
    for (const id of ['actions', 'rescue', 'moreBox']) $(id).replaceChildren();
    if (!$('manualInput').value) say('這一頁還沒檢查，請重新整理');
    return;
  }
  // 信箱、通訊軟體的網頁：不能只說「這是官方網站，網址是對的」，會讓人以為裡面的信也沒問題
  let site = null;
  try { const u = new URL(url); site = web && ['official', 'gov'].includes(v.level) ? globalThis.OUG_findMessageSite(u.hostname, u.pathname) : null; } catch { /* 沒有網址 */ }
  const ad = web ? await send({ type: 'getAdapterStatus', tabId: tab.id }) : null;
  if (site) v.messageSite = { name: site.name, kind: site.kind, ...(ad && ad.id === site.id ? { danger: ad.danger, caution: ad.caution } : {}) };
  $('current').replaceChildren(renderVerdict(v));
  if (broken) $('current').append(h('div', { class: 'notice', id: 'broken', style: 'margin-top:12px' }, [h('p', { text: '這個網頁現在打不開。如果是簡訊或 LINE 傳來的連結，不用再試，直接關掉。' })]));
  else if (!alive && site) $('current').append(reloadNotice(tab, '這一頁的信和訊息還沒檢查。它是裝好（或更新）官網守門員以前就開著的。'));
  actionButtons(v, tab);
  moreMenu(v, tab);
  // 簡訊、通訊軟體網頁版：告訴使用者這一頁的訊息有沒有在自動檢查（信箱沒有打開信的時候，讀不到內容是正常的）
  if (ad && ad.kind !== 'mail') {
    $('current').append(h('div', {
      class: 'age-line' + (ad.found ? '' : ' new'),
      text: ad.found
        ? `${ad.name}：正在自動檢查這個畫面上的訊息（${ad.found} 則）`
        : `${ad.name}：讀不到這個畫面上的訊息，沒辦法自動檢查。請把訊息貼到下方檢查。`,
    }));
  }
  if (!$('manualInput').value) say(`目前這個網站：${levelInfo(v).title}`);
}

/** 檢查貼上的訊息：先把「目前這個網站」收起來，畫面上只剩一個答案 */
async function manualCheck() {
  const text = $('manualInput').value;
  const out = $('manualResult');
  if (!text.trim()) {
    out.replaceChildren(h('div', { class: 'notice' }, [h('p', { text: '還沒有放訊息進來。先到簡訊或 LINE 把訊息複製起來，再回來這裡貼上。' })]));
    say('還沒有放訊息進來');
    $('manualInput').focus();
    return;
  }
  const r = await send({ type: 'assessMessage', text });
  const { nodes, items, verdict } = messageNodes(r);
  const worst = items.find((v) => ['danger', 'caution'].includes(v.level));
  if (worst) {
    const where = worst.registrable || worst.host;
    nodes.push(h('div', { class: 'actions' }, [
      h('button', { class: 'btn red', text: `通報 ${where}`, onclick: async () => { await reportSite(worst); window.close(); } }),
      h('p', { class: 'small-note', text: REPORT_NOTE }),
    ]), rescueNode());
  }
  out.replaceChildren(...nodes.filter(Boolean));
  $('site').hidden = true;
  $('manualClear').hidden = false;
  out.scrollIntoView({ block: 'start' });
  say(`檢查完成：${verdict.title}。${verdict.todo}`);
}

function clearManual() {
  $('manualInput').value = '';
  $('manualResult').replaceChildren();
  $('site').hidden = false;
  $('manualClear').hidden = true;
  $('manualInput').focus();
}

// 貼上就檢查，不用再找按鈕。從信件或網頁複製的內容，按鈕或文字背後常藏著真正的連結
// （畫面上看不到網址），貼上時把這些隱藏連結一起列出來檢查。
// 已經檢查過一次再貼上，要換掉舊訊息，不能接在後面（兩則混在一起，正常的訊息也會被說成詐騙）。
$('manualInput').addEventListener('paste', (e) => {
  const cd = e.clipboardData;
  if (!cd) return;
  const plain = cd.getData('text/plain') || '';
  const lib = globalThis.OUG_hiddenLinks;
  const hiddenLinks = lib ? lib.hiddenLinksInHtml(cd.getData('text/html'), plain) : [];
  if (!plain && !hiddenLinks.length) return;
  e.preventDefault();
  const box = $('manualInput');
  const insert = hiddenLinks.length ? `${plain}\n${hiddenLinks.map((x) => `〔隱藏連結〕 ${x}`).join('\n')}\n` : plain;
  if ($('site').hidden) box.value = insert;
  else box.setRangeText(insert, box.selectionStart, box.selectionEnd, 'end');
  manualCheck();
});
// 發放現況：打開時才讀取
async function renderPayouts() {
  const r = await send({ type: 'handouts', query: $('payoutQuery').value });
  if (!r) return;
  $('payoutList').replaceChildren(handoutList(r));
  clearTimeout(renderPayouts.t);
  renderPayouts.t = setTimeout(() => say(r.note || (r.rows.length ? `找到 ${r.rows.length} 筆` : '沒有找到')), 700); // 停下來不打字了才念
}
$('payouts').addEventListener('toggle', () => { if ($('payouts').open) renderPayouts(); });
$('payoutQuery').addEventListener('input', renderPayouts);
$('manualBtn').addEventListener('click', manualCheck);
$('manualClear').addEventListener('click', clearManual);
$('manualInput').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); manualCheck(); } });
$('openOptions').addEventListener('click', (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); });
$('openGuide').addEventListener('click', (e) => { e.preventDefault(); chrome.tabs.create({ url: chrome.runtime.getURL('src/pages/welcome.html') }); });

async function renderStatus() {
  const s = await send({ type: 'status' });
  if (!s) return;
  const blocked = (s.stats.url || 0) + (s.stats.page || 0);
  const off = s.settings.blockDanger === false || s.settings.pageGuard === false;
  $('stats').textContent = off ? '有保護功能被關掉了，按「設定」看看' : blocked ? `保護中，已幫你擋下 ${blocked} 次` : '保護中';
  // 詐騙網站名單沒下載到：這時候少了一層保護，要讓人知道，並且一按就能補
  const box = $('listNotice');
  box.hidden = s.blocklistCount > 0;
  if (!box.hidden) {
    const btn = h('button', {
      class: 'btn small', text: '現在下載',
      onclick: async () => {
        btn.disabled = true;
        btn.textContent = '下載中…';
        const r = await send({ type: 'update165' });
        if (r && r.ok) { renderStatus(); return; }
        btn.disabled = false;
        btn.textContent = '再試一次';
        box.firstChild.textContent = '下載失敗，可能是網路不通。其他檢查照常運作，晚一點再試就好。';
      },
    });
    box.replaceChildren(h('p', { text: '165 詐騙網站名單還沒下載好（剛安裝時要等一兩分鐘）。' }), h('div', {}, [btn]));
  }
  // 有新版本：這個工具還沒上架商店，不會自己更新。資料夾裡的檔案已經換成新的，才出現「完成更新」
  const up = $('update');
  const running = chrome.runtime.getManifest().version;
  const onDisk = await fetch(chrome.runtime.getURL('manifest.json')).then((r) => r.json()).then((m) => m.version, () => running);
  if (onDisk !== running) {
    up.replaceChildren(
      h('p', {}, [h('b', { text: '新版本的檔案放好了，' }), '再按一下就完成。']),
      h('div', {}, [h('button', { class: 'btn primary', id: 'finishUpdate', text: '完成更新', onclick: () => chrome.runtime.reload() })]),
    );
    $('moreBox').hidden = true; // 新舊檔案混在一起時，別的按鈕可能會失靈：先把這一件做完
  } else if (s.update) {
    up.replaceChildren(
      h('p', {}, [h('b', { text: `有新版本 ${s.update.version}` }), `（你用的是 ${s.version}）`]),
      h('div', {}, [h('button', { class: 'btn small', text: '看怎麼更新', onclick: () => { chrome.tabs.create({ url: s.update.page }); window.close(); } })]),
    );
  }
  up.hidden = onDisk === running && !s.update;
}
renderStatus();
refresh();
