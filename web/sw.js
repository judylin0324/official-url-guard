// 手機版檢查網頁的離線支援，以及接收其他 App「分享」過來的訊息。
//
// 隱私原則：訊息只能留在手機上。
//   ・分享（manifest 的 share_target，用 POST）：在這裡直接收下、不連網，暫存後轉到首頁，網頁讀完立刻刪除。
//   ・舊版已安裝的 App 仍用 ?text=訊息 開啟首頁：連網前一律去掉 ? 後面的參數。
//   ・連網時不附 Referer（上一頁的網址可能帶著訊息）。
// 改這個檔案之後要跑 node test/web-share.mjs（會記錄伺服器實際收到什麼）。
//
// 有網路時一律拿最新版（清單與規則才會更新），拿不到才用上次存下來的版本。
const CACHE = 'oug-web-v3';
const SHARED = 'oug-shared'; // 還沒被網頁讀取的分享訊息（名稱要和 template.html 的 takeShared 一致）
const HOME = new URL('./', self.location.href).href;
const SHARE_URL = new URL('share', HOME).href; // manifest 的 share_target.action
const SHARED_KEY = new URL('__shared', HOME).href;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll([HOME, 'manifest.webmanifest', 'app-icon-192.png', 'handouts.json'])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== SHARED).map((k) => caches.delete(k))))
    // 舊版會把整支影片存進手機（24 MB），換成新版時刪掉
    .then(() => caches.open(CACHE)).then((c) => c.keys().then((reqs) => Promise.all(reqs.filter((r) => r.url.startsWith(`${HOME}video/`)).map((r) => c.delete(r)))))
    .then(() => self.clients.claim()));
});

/** 收下分享的訊息：只存在手機上，再轉到不含訊息的首頁 */
async function receiveShare(req) {
  try {
    const form = await req.formData();
    const parts = ['title', 'text', 'url'].map((k) => form.get(k)).filter((v) => typeof v === 'string').map((v) => v.trim()).filter(Boolean);
    const text = [...new Set(parts)].join('\n').slice(0, 8000);
    if (text) {
      const cache = await caches.open(SHARED);
      await cache.put(SHARED_KEY, new Response(JSON.stringify({ text, at: Date.now() }), { headers: { 'content-type': 'application/json' } }));
    }
  } catch { /* 讀不到分享內容時，仍然開啟首頁讓使用者貼上 */ }
  return Response.redirect(`${HOME}#shared`, 303);
}

/** 先連網（網址不含參數、不附 Referer），連不上才用存下來的版本 */
async function networkFirst(e, target, isPage) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(target, { credentials: 'same-origin', referrerPolicy: 'no-referrer', redirect: isPage ? 'manual' : 'follow' });
    if (res.ok) e.waitUntil(cache.put(target, res.clone()));
    return res;
  } catch {
    return (await cache.match(target)) || (isPage && (await cache.match(HOME))) || Response.error();
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const clean = url.origin + url.pathname;
  if (req.method === 'POST' && clean === SHARE_URL) {
    e.respondWith(receiveShare(req));
    return;
  }
  if (req.method !== 'GET') return;
  // 影片不攔：瀏覽器要一段一段讀（Range），攔下來會變成整個檔案，iPhone 放不出來，也會在手機裡多存一份
  if (clean.startsWith(`${HOME}video/`)) return;
  const isPage = req.mode === 'navigate';
  // 重新整理分享網址、直接開 index.html，都當成首頁
  const target = isPage && (clean === SHARE_URL || clean === `${HOME}index.html`) ? HOME : clean;
  e.respondWith(networkFirst(e, target, isPage));
});
