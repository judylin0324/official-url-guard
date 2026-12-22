// 在網頁自己的程式執行之前就先掛好監聽（document_start、擴充功能自己的環境）。
// 詐騙網頁如果先掛監聽再把事件「吃掉」（stopImmediatePropagation），content.js 就收不到
// page-watch.js 的回報，也攔不到送出按鈕。這裡先收下來，等 content.js 載入後再交給它。
//
// 網頁還可以用 document.open()／document.write() 把整頁換掉：這時所有監聽都會被清掉。
// 所以盯著 <html> 有沒有被換掉，換掉就重新掛一次，並通知 content.js 重新檢查。
(() => {
  if (window.top !== window || globalThis.OUG_early) return;
  const handlers = { message: [], click: [], submit: [], input: [], focusin: [] };
  const rewritten = []; // 整頁被重寫時要做的事
  const backlog = []; // content.js 還沒載入前收到的回報
  const onMessage = (e) => {
    const d = e.data;
    if (e.source !== window || !d || typeof d !== 'object' || typeof d.__oug !== 'string') return;
    if (backlog.length < 200) backlog.push(d);
    for (const fn of handlers.message) fn(d);
  };
  const onEvent = (e) => { for (const fn of handlers[e.type]) fn(e); };
  // 同一個函式重複掛只算一次，所以可以放心重掛
  function attach() {
    window.addEventListener('message', onMessage, true);
    for (const type of ['click', 'submit', 'input', 'focusin']) window.addEventListener(type, onEvent, true);
  }
  attach();
  // 網頁用 document.write 整頁換掉的那一刻，page-watch.js 會通知（這個物件的監聽不會被清掉）
  if (window.visualViewport) window.visualViewport.addEventListener('oug-reopen', attach);
  let page = document.documentElement;
  new MutationObserver(() => {
    if (!document.documentElement || document.documentElement === page) return;
    page = document.documentElement;
    attach();
    for (const fn of rewritten) fn();
  }).observe(document, { childList: true });
  globalThis.OUG_early = {
    on(type, fn) {
      handlers[type].push(fn);
      // 等 content.js 整個載入完再補送，免得用到還沒初始化的變數
      if (type === 'message') { const past = backlog.slice(); setTimeout(() => past.forEach(fn), 0); }
    },
    onRewrite(fn) { rewritten.push(fn); },
  };
})();
