// 內嵌框架裡的表單：詐騙頁把「身分證、銀行帳號」表單放在另一個網站的 iframe 裡，主頁面讀不到。
// 這裡只在框架裡執行，把「有哪些欄位」和框架自己的標題、文字交給背景，由主頁面顯示警告。
// 不讀取、不傳送輸入的內容；金流、銀行 3-D 驗證與官方網站的框架由背景略過。
(() => {
  if (window.top === window || globalThis.OUG_frame || !globalThis.OUG_fields) return;
  globalThis.OUG_frame = true;
  const { detectFields, newTyped, noteTyped, claimAction } = globalThis.OUG_fields;
  const typed = newTyped();
  let started = Date.now();
  let last = '', sent = 0;

  function report() {
    // 廣告、追蹤用的小框架不看
    if (sent >= 12 || !document.body || window.innerWidth < 240 || window.innerHeight < 120) return;
    const fields = detectFields();
    if (!Object.entries(fields).some(([k, v]) => v && k !== 'contact')) return;
    const key = JSON.stringify([fields, typed]);
    if (key === last) return;
    last = key;
    sent++;
    const text = (el, max) => String((el && el.innerText) || '').slice(0, max);
    try {
      chrome.runtime.sendMessage({
        type: 'frameFields', fields, typed: { ...typed }, w: window.innerWidth, h: window.innerHeight,
        title: document.title || '', identityText: [...document.querySelectorAll('h1, h2')].slice(0, 3).map((h) => text(h, 120)).join('\n'),
        bodyText: text(document.body, 8000), claimAction: claimAction(),
      }, () => { void chrome.runtime.lastError; });
    } catch { /* 擴充功能剛更新 */ }
  }

  let timer = null, first = 0;
  const later = () => {
    if (!first) first = Date.now();
    clearTimeout(timer);
    timer = setTimeout(() => { first = 0; report(); }, Math.max(0, Math.min(800, 2500 - (Date.now() - first))));
  };
  const onInput = (e) => {
    const t = e.composedPath()[0];
    if (t instanceof HTMLInputElement && t.type !== 'password' && noteTyped(t, typed, null)) later();
  };
  function attach() {
    window.addEventListener('focusin', later, true);
    window.addEventListener('resize', later);
    window.addEventListener('input', onInput, true);
  }
  // 觀察 document 而不是 <html>：外層網頁常用 document.write() 把整個框架換掉，監聽也會一起被清掉，要重掛
  let page = document.documentElement;
  new MutationObserver(() => {
    if (document.documentElement && document.documentElement !== page) { page = document.documentElement; started = Date.now(); attach(); }
    if (Date.now() - started <= 120000) later();
  }).observe(document, { childList: true, subtree: true });
  attach();
  later();
})();
