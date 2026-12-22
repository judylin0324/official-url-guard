import { h, send } from './ui.js';
import { parseDomainList, parseLineIdList } from '../lib/blocklist.js';
import { normalizeDomain } from '../lib/domain.js';
import { OFFICIAL_SITES } from '../data/official-sites.js';
import { LIST_SOURCES, FEED } from '../data/list-sources.js';
import { sanitizeDomains } from '../lib/blocklist.js';
import { buildContext } from '../lib/checker.js';

const $ = (id) => document.getElementById(id);
const DEFAULT_REPORT_URL = 'https://fraudbuster.digiat.org.tw/accessibility/index';

function flash(el, text, ok = true) {
  el.textContent = text;
  el.className = ok ? 'saved' : 'err';
  clearTimeout(el._t);
  if (ok) el._t = setTimeout(() => { el.textContent = ''; }, 8000); // 失敗的訊息留著，看得慢的人才來得及讀
}

async function getSettings() {
  const { settings = {} } = await chrome.storage.local.get('settings');
  return settings;
}

async function setSetting(key, value) {
  const settings = await getSettings();
  settings[key] = value;
  await chrome.storage.local.set({ settings });
}

async function renderBlocklistStat() {
  const { blocklist165, blocklistManual } = await chrome.storage.local.get(['blocklist165', 'blocklistManual']);
  const auto = (blocklist165 && blocklist165.domains) || [];
  const manual = (blocklistManual && blocklistManual.domains) || [];
  $('blStat').textContent = auto.length || manual.length
    ? `詐騙網站名單：${(auto.length + manual.length).toLocaleString()} 個網站` + (blocklist165 ? `（${new Date(blocklist165.updatedAt).toLocaleString('zh-TW', { dateStyle: 'short', timeStyle: 'short' })} 更新）` : '')
      + (blocklist165 && blocklist165.partial ? '。有些來源這次下載失敗，先用上次的資料' : '')
    : '詐騙網站名單：正在自動下載，要等一兩分鐘。等太久的話，按「重新下載名單」。';
  const status = new Map(((blocklist165 && blocklist165.sources) || []).map((r) => [r.id, r]));
  $('blSources').replaceChildren(...[FEED, ...LIST_SOURCES].map((src) => {
    const r = status.get(src.id);
    const text = !r ? '尚未更新'
      : !r.ok ? `無法下載（${r.error}）`
        : r.viaFeed ? `${(r.count || 0).toLocaleString()} 筆（已包含在上面的名單）`
          : `${r.count.toLocaleString()} 筆`;
    return h('li', {}, [
      h('a', { href: src.page, target: '_blank', rel: 'noopener', text: src.name }),
      h('span', { class: !r ? 'muted' : r.ok ? 'ok' : 'bad', text }),
    ]);
  }));
  $('manualStat').textContent = manual.length ? `自己匯入：${manual.length.toLocaleString()} 個網站（${blocklistManual.source}）` : '';
}

async function runUpdate() {
  $('blMsg').textContent = '下載中…';
  $('blUpdate').disabled = true;
  const r = await send({ type: 'update165' });
  $('blUpdate').disabled = false;
  if (r && r.ok) flash($('blMsg'), `✓ 下載好了，${r.count.toLocaleString()} 個網站`);
  else flash($('blMsg'), '下載失敗，可能是網路不通。其他檢查照常運作，晚一點再試就好。', false);
  renderBlocklistStat();
}

function parseLines(text) {
  const out = new Set(), bad = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    const d = normalizeDomain(t);
    if (d) out.add(d); else bad.push(t);
  }
  return { list: [...out].sort(), bad };
}

/** 建議設定：除了「自動查網站開多久」（會把網址名稱送出去），其他都打開 */
const RECOMMENDED = (key) => key !== 'rdap';
const OFF_WARNING = {
  blockDanger: '關掉以後，點到詐騙網站不會再幫你擋下來。確定要關嗎？',
  pageGuard: '關掉以後，假的付款頁、登記頁不會再跳出大警告。確定要關嗎？',
};

/** 我設定過的網站：一個一個列出來，可以直接改回來 */
async function renderMine() {
  const data = await chrome.storage.local.get(['userTrusted', 'userBlocked', 'knownShops']);
  const groups = [['userTrusted', '不要檢查的網站（出現假的付款頁也不會警告）', '改回要檢查'], ['userBlocked', '都要擋住的網站', '不要再擋'], ['knownShops', '我認得的店（不再提醒）', '改回要提醒']]
    .filter(([k]) => (data[k] || []).length);
  $('mineBox').hidden = !groups.length;
  $('mine').replaceChildren(...groups.flatMap(([key, title, undo]) => [
    h('b', { text: title }),
    h('ul', { class: 'mine' }, data[key].map((d) => h('li', {}, [d, h('button', {
      class: 'btn small', text: undo, 'aria-label': `${undo}：${d}`,
      onclick: async () => {
        const cur = (await chrome.storage.local.get(key))[key] || [];
        await chrome.storage.local.set({ [key]: cur.filter((x) => x !== d) });
        await send({ type: 'syncRules' });
      },
    })]))),
  ]));
  $('trusted').value = (data.userTrusted || []).join('\n');
  $('blocked').value = (data.userBlocked || []).join('\n');
}

/** 重要的保護被關掉時，不能還寫「正在保護你」 */
async function renderState() {
  const s = await getSettings();
  const off = Object.keys(OFF_WARNING).some((k) => s[k] === false);
  $('stateBox').className = off ? 'off' : 'good';
  $('stateTitle').textContent = off ? '！有重要的保護被關掉了' : '✓ 官網守門員正在保護你';
}

async function renderStats() {
  const { stats } = await chrome.storage.local.get('stats');
  const n = stats ? (stats.url || 0) + (stats.page || 0) : 0;
  $('statsLine').hidden = !n;
  $('statsLine').textContent = n ? `已經幫你擋下 ${n} 次。` : '';
}

async function init() {
  const settings = await getSettings();
  document.querySelectorAll('[data-setting]').forEach((input) => {
    const key = input.dataset.setting;
    input.checked = settings[key] !== undefined ? Boolean(settings[key]) : RECOMMENDED(key);
    const save = async () => { await setSetting(key, input.checked); flash($('setMsg'), '✓ 已儲存'); };
    input.addEventListener('change', () => {
      const label = input.closest('.toggle');
      const old = label.nextElementSibling;
      if (old && old.classList.contains('confirm')) old.remove();
      if (input.checked || !OFF_WARNING[key]) { save(); return; }
      // 最重要的兩個功能，關掉前先問一次；沒按確定就維持打開
      input.checked = true;
      const box = h('div', { class: 'confirm', role: 'alert' }, [
        h('p', { text: OFF_WARNING[key] }),
        h('button', { class: 'btn small primary', text: '不要關', onclick: () => { box.remove(); input.focus(); } }), ' ',
        h('button', { class: 'btn small', text: '還是要關掉', onclick: () => { input.checked = false; box.remove(); save(); } }),
      ]);
      label.after(box);
    });
  });
  $('resetAll').addEventListener('click', async () => {
    const now = await getSettings();
    document.querySelectorAll('[data-setting]').forEach((input) => { input.checked = RECOMMENDED(input.dataset.setting); now[input.dataset.setting] = input.checked; });
    document.querySelectorAll('.confirm').forEach((x) => x.remove());
    await chrome.storage.local.set({ settings: now });
    flash($('setMsg'), '✓ 已經恢復成建議設定');
  });
  await renderMine();
  await renderState();
  // 背景下載好名單、或在別的視窗改了設定，這一頁要跟著更新
  chrome.storage.onChanged.addListener((c, area) => {
    if (area !== 'local') return;
    if (c.blocklist165 || c.blocklistManual) renderBlocklistStat();
    if (c.userTrusted || c.userBlocked || c.knownShops) renderMine();
    if (c.stats) renderStats();
    if (c.settings) renderState();
  });

  // 165 清單
  await renderBlocklistStat();
  $('feedUrl').value = settings.feedUrl || '';
  $('blFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const parsed = parseDomainList(await file.text());
    const { kept, removed } = sanitizeDomains(parsed, buildContext());
    if (!kept.length) {
      flash($('blMsg'), '檔案裡找不到網址，請確認是詐騙網站名單的 CSV，或一行一個網址的文字檔', false);
      return;
    }
    await chrome.storage.local.set({ blocklistManual: { domains: kept, updatedAt: Date.now(), source: file.name } });
    flash($('blMsg'), `✓ 匯入完成：${kept.length.toLocaleString()} 個網站` + (removed.length ? `（拿掉了 ${removed.length} 個官方或政府網站）` : ''));
    renderBlocklistStat();
  });
  $('blUpdate').addEventListener('click', runUpdate);
  $('feedSave').addEventListener('click', async () => {
    const url = $('feedUrl').value.trim();
    if (url && !/^https:\/\//.test(url)) { flash($('blMsg'), '請輸入 https:// 開頭的網址', false); return; }
    await setSetting('feedUrl', url);
    runUpdate();
  });

  // 165 詐騙 LINE ID
  const renderLineStat = async () => {
    const { lineIds165 } = await chrome.storage.local.get('lineIds165');
    $('liStat').textContent = lineIds165 && lineIds165.ids && lineIds165.ids.length
      ? `已匯入 ${lineIds165.ids.length.toLocaleString()} 個詐騙 LINE 帳號（更新於 ${new Date(lineIds165.updatedAt).toLocaleString('zh-TW', { hour12: false })}）`
      : '尚未匯入';
  };
  await renderLineStat();
  $('liFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const ids = parseLineIdList(await file.text());
    if (!ids.length) { flash($('liMsg'), '檔案裡找不到 LINE ID', false); return; }
    await chrome.storage.local.set({ lineIds165: { ids, updatedAt: Date.now(), source: file.name } });
    flash($('liMsg'), `匯入完成：${ids.length.toLocaleString()} 個 LINE ID`);
    renderLineStat();
  });

  await renderStats();

  // 自訂清單
  $('saveLists').addEventListener('click', async () => {
    const t = parseLines($('trusted').value), b = parseLines($('blocked').value);
    const blockedSet = new Set(b.list);
    const trusted = t.list.filter((d) => !blockedSet.has(d));
    await chrome.storage.local.set({ userTrusted: trusted, userBlocked: b.list });
    $('trusted').value = trusted.join('\n');
    $('blocked').value = b.list.join('\n');
    const bad = [...t.bad, ...b.bad];
    flash($('listMsg'), bad.length ? `已儲存，但這幾行看不懂，沒有存進去：${bad.slice(0, 3).join('、')}` : '✓ 已儲存', !bad.length);
  });

  // 通報網址
  $('reportUrl').value = settings.reportUrl || DEFAULT_REPORT_URL;
  $('reportSave').addEventListener('click', async () => {
    const v = $('reportUrl').value.trim();
    if (!/^https:\/\//.test(v)) { flash($('reportMsg'), '請輸入 https:// 開頭的網址', false); return; }
    await setSetting('reportUrl', v);
    flash($('reportMsg'), '已儲存');
  });
  $('reportReset').addEventListener('click', async () => {
    $('reportUrl').value = DEFAULT_REPORT_URL;
    await setSetting('reportUrl', DEFAULT_REPORT_URL);
    flash($('reportMsg'), '已恢復預設');
  });

  // 官方清單來源
  const st = await send({ type: 'status' });
  const { officialRemoteStatus } = await chrome.storage.local.get('officialRemoteStatus');
  if (st && st.officialSource) {
    const o = st.officialSource;
    $('officialSource').textContent = `目前用的是 ${new Date(o.generatedAt).toLocaleDateString('zh-TW')} 發布的線上名單（比內建的多 ${o.addedCount} 個、少 ${o.removedCount} 個）`;
  } else if (officialRemoteStatus && !officialRemoteStatus.ok) {
    $('officialSource').textContent = `目前用內建的名單（線上名單沒有採用：${officialRemoteStatus.error}）`;
  } else {
    $('officialSource').textContent = '目前用內建的名單';
  }

  // 官方清單
  const byCat = new Map();
  for (const s of OFFICIAL_SITES) {
    if (!byCat.has(s.category)) byCat.set(s.category, []);
    byCat.get(s.category).push(s);
  }
  const domainCount = OFFICIAL_SITES.reduce((n, s) => n + s.domains.length, 0);
  $('officialStat').prepend(`共 ${OFFICIAL_SITES.length} 個機構、${domainCount} 個網址。`);
  const list = $('officialList');
  for (const [cat, sites] of byCat) {
    list.append(h('div', { class: 'cat', text: cat }));
    for (const s of sites) list.append(h('div', { class: 'site' }, [h('span', { text: s.name }), h('code', { text: s.domains.join('、') })]));
  }
}

// 裝置端 AI 狀態與模型下載（模型很大，只在使用者按下按鈕時才下載）
const AI_TEXT = {
  unsupported: '這台電腦沒有內建 AI，沒關係，其他保護照常運作。',
  unavailable: '這台電腦不能用內建 AI，沒關係，其他保護照常運作。',
  downloadable: 'AI 還沒下載（檔案很大，需要好幾 GB 空間）。沒下載也沒關係，其他保護照常運作。',
  downloading: 'AI 下載中，完成後就會自動使用。',
  available: '✓ 可以使用。',
};
async function renderAi(fresh) {
  const r = await chrome.runtime.sendMessage({ type: 'aiStatus', fresh: Boolean(fresh) });
  const status = (r && r.status) || 'unsupported';
  $('aiStat').textContent = AI_TEXT[status] || AI_TEXT.unavailable;
  $('aiDownload').hidden = !(status === 'downloadable' && typeof LanguageModel !== 'undefined');
}
$('aiDownload').addEventListener('click', async () => {
  $('aiDownload').disabled = true;
  $('aiMsg').textContent = '開始下載…';
  try {
    const session = await LanguageModel.create({
      expectedInputs: [{ type: 'text', languages: ['en', 'ja'] }],
      expectedOutputs: [{ type: 'text', languages: ['en'] }],
      monitor(m) { m.addEventListener('downloadprogress', (e) => { $('aiMsg').textContent = `下載中 ${Math.round((e.loaded || 0) * 100)}%`; }); },
    });
    session.destroy();
    $('aiMsg').textContent = '下載完成';
  } catch (e) {
    $('aiMsg').textContent = `無法下載：${e.message}`;
  }
  $('aiDownload').disabled = false;
  renderAi(true);
});

init();
renderAi();
