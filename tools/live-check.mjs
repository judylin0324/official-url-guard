// 真實網頁誤判檢查：載入擴充功能，實際打開台灣熱門的「正常」網站，看深層判斷（網頁行為、資料流向、畫面、來源）
// 有沒有對正常網站提出警告。只開 tools/live-sites.txt 裡的正常網站，絕不連任何詐騙網站。
// 用法：node tools/live-check.mjs [輸出 JSON 路徑]
//   需要 Playwright 與 Chromium（GitHub Actions 的「真實網頁誤判檢查」工作流程會自動安裝）
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = createRequire(import.meta.url)('playwright');
// 環境變數 LIVE_SITES 可以暫時換成其他網站（以空白分隔），方便測試這支程式
const SITES = process.env.LIVE_SITES ? process.env.LIVE_SITES.split(/\s+/).filter(Boolean) : readFileSync(path.join(ROOT, 'tools', 'live-sites.txt'), 'utf8')
  .split('\n').filter((l) => !l.startsWith('#')).join(' ').split(/\s+/).filter(Boolean);
const DEEP = ['behavior', 'flow', 'visual', 'chain'];
const LAYER = { url: '網址', content: '網頁內容', visual: '畫面', behavior: '網頁行為', flow: '資料流向', chain: '來源' };

const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'oug-live-')), {
  channel: 'chromium', headless: true, locale: 'zh-TW', viewport: { width: 1280, height: 900 },
  args: [`--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`,
    ...(process.env.HTTPS_PROXY ? [`--proxy-server=${process.env.HTTPS_PROXY}`] : [])],
});
let [sw] = ctx.serviceWorkers();
if (!sw) sw = await ctx.waitForEvent('serviceworker');
await new Promise((r) => setTimeout(r, 2000));
for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();

const results = [];
async function visit(site) {
  const page = await ctx.newPage();
  try {
    await page.goto('https://' + site, { timeout: 30000, waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(5000);
    await page.mouse.wheel(0, 1500).catch(() => {});
    await page.waitForTimeout(3000);
    const v = await sw.evaluate(async (u) => {
      const t = (await chrome.tabs.query({})).find((x) => x.url === u);
      return t ? (await chrome.storage.session.get('verdict:' + t.id))['verdict:' + t.id] || null : null;
    }, page.url());
    results.push({
      site, url: page.url(), level: v ? v.level : 'none', deepChecked: Boolean(v && v.page),
      reasons: (v?.reasons || []).map((r) => ({ layer: r.layer, weight: r.weight, text: r.text })),
      behavior: v?.page?.behavior || null,
      flow: (v?.page?.flow || []).map((f) => f.host),
    });
  } catch (e) {
    results.push({ site, error: String(e.message || e).split('\n')[0].slice(0, 120) });
  }
  await page.close().catch(() => {});
}
const queue = [...SITES];
await Promise.all([1, 2, 3, 4].map(async () => { while (queue.length) await visit(queue.shift()); }));
await ctx.close();

const ok = results.filter((r) => !r.error);
const count = (lv) => ok.filter((r) => r.level === lv).length;
console.log(`真實網頁誤判檢查：開啟 ${ok.length}／${results.length} 個正常網站｜危險 ${count('danger')}｜可疑 ${count('caution')}｜官方 ${count('official') + count('gov')}`);
// 官方網站不做內容與深層分析；其餘網站都會看網頁行為、資料流向、畫面與來源
const checked = ok.filter((r) => r.deepChecked);
console.log(`做了深層檢查的非官方網站：${checked.length} 個`);
const seen = {};
for (const r of checked) for (const [k, val] of Object.entries(r.behavior || {})) if (val) seen[k] = (seen[k] || 0) + 1;
const NAME = { backTrap: '困住上一頁', clipboard: '寫入剪貼簿指令', debuggerTrap: 'debugger 陷阱', unloadTrap: '離開時挽留', blockContext: '封鎖右鍵' };
console.log('網頁行為出現次數（正常網站也可能有，單獨出現不該警告）：' + (Object.entries(seen).map(([k, n]) => `${NAME[k] || k} ${n}`).join('、') || '無'));
const hosts = {};
for (const r of checked) for (const h of new Set(r.flow)) hosts[h] = (hosts[h] || 0) + 1;
const top = Object.entries(hosts).sort((a, b) => b[1] - a[1]).slice(0, 12);
console.log(`有把資料送到其他網站的：${checked.filter((r) => r.flow.length).length} 個；最常見的去處：${top.map(([h, n]) => `${h}（${n}）`).join('、') || '無'}`);
const flagged = ok.filter((r) => ['danger', 'caution'].includes(r.level) || r.reasons.some((x) => DEEP.includes(x.layer) && x.weight > 0));
console.log(`\n── 有警告或有深層理由的網站（${flagged.length}）──`);
for (const r of flagged) {
  console.log(`${r.level.padEnd(8)} ${r.site}`);
  for (const x of r.reasons.filter((x) => x.weight > 0)) console.log(`    [${LAYER[x.layer] || x.layer} ${x.weight}] ${x.text.slice(0, 90)}`);
}
const failed = results.filter((r) => r.error);
if (failed.length) console.log(`\n── 打不開（${failed.length}，多半是擋國外連線）──\n` + failed.map((r) => `${r.site}：${r.error}`).join('\n'));
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(results, null, 1));
