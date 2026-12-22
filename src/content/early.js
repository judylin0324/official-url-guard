// 在網頁自己的程式執行之前就先掛好監聽（document_start、擴充功能自己的環境）。
// 詐騙網頁如果先掛監聽再把事件「吃掉」（stopImmediatePropagation），content.js 就收不到
// page-watch.js 的回報，也攔不到送出按鈕。這裡先收下來，等 content.js 載入後再交給它。
(() => {
  if (window.top !== window || globalThis.OUG_early) return;
  const handlers = { message: [], click: [], submit: [], input: [] };
  const backlog = []; // content.js 還沒載入前收到的回報
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (e.source !== window || !d || typeof d !== 'object' || typeof d.__oug !== 'string') return;
    if (backlog.length < 200) backlog.push(d);
    for (const fn of handlers.message) fn(d);
  }, true);
  for (const type of ['click', 'submit', 'input']) {
    window.addEventListener(type, (e) => { for (const fn of handlers[type]) fn(e); }, true);
  }
  globalThis.OUG_early = {
    on(type, fn) {
      handlers[type].push(fn);
      // 等 content.js 整個載入完再補送，免得用到還沒初始化的變數
      if (type === 'message') { const past = backlog.slice(); setTimeout(() => past.forEach(fn), 0); }
    },
  };
})();
