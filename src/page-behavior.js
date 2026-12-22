// 在網頁本身的執行環境（MAIN world）觀察網頁的「行為」，看網址看不出來的詐騙手法：
//   1. 資料流向：網頁把資料送到哪些網站（只記「帶著資料送出」的請求：表單、POST、sendBeacon、WebSocket）
//   2. 剪貼簿：網頁偷偷把一段指令複製到剪貼簿（假驗證／ClickFix：再叫你按 Win+R 貼上執行）
//   3. 困住使用者：一進來就塞好幾筆瀏覽紀錄，讓「上一頁」回不去；離開時跳出確認
//   4. 不讓人檢查：debugger 陷阱、封鎖右鍵
// 只回報網域名稱與是非值，不記錄、不上傳任何輸入內容。由 content.js 交給背景判斷。
(() => {
  if (window.top !== window || window.__ougBehavior) return;
  try { Object.defineProperty(window, '__ougBehavior', { value: true }); } catch { return; }
  const post = window.postMessage.bind(window); // 先存起來：網頁之後改掉 window.postMessage 也擋不住回報

  const here = location.hostname;
  const state = { flow: [], clipboard: null, backTrap: false, unloadTrap: false, debuggerTrap: false, blockContext: false };
  const flowSeen = new Set();
  let timer = null;
  let interacted = false;
  const started = Date.now();

  function send() {
    timer = null;
    try { post({ __oug: 'behavior', state: JSON.parse(JSON.stringify(state)) }, '*'); } catch { /* 忽略 */ }
  }
  const changed = () => { if (!timer) timer = setTimeout(send, 300); };
  // content.js 準備好時會打招呼：網頁一載入就發生的行為（那時 content.js 還沒在聽）在這裡補送
  const onHello = (e) => { if (e.source === window && e.data && e.data.__oug === 'behavior-hello') send(); };

  // ── 1. 資料流向 ──
  function flow(url, via) {
    try {
      const u = new URL(String(url), location.href);
      if (!/^(https?|wss?):$/.test(u.protocol)) return;
      const host = u.hostname.toLowerCase();
      // Google Apps Script 網路應用程式的網址會帶 /macros/：記下來，判斷時才知道是「收集資料的程式」而不是一般 Google 服務
      const key = host + (/\/macros\//.test(u.pathname) ? '/macros' : '');
      if (!host || host === here || flowSeen.has(key) || flowSeen.size >= 40) return;
      flowSeen.add(key);
      state.flow.push({ host, via, macros: key.endsWith('/macros') });
      changed();
    } catch { /* 不是網址 */ }
  }
  const hasBody = (b) => b != null && !(typeof b === 'string' && b.length === 0);

  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function fetch(input, init) {
      try {
        const isReq = typeof Request !== 'undefined' && input instanceof Request;
        const method = String((init && init.method) || (isReq ? input.method : 'GET')).toUpperCase();
        if ((init && hasBody(init.body)) || !['GET', 'HEAD'].includes(method)) flow(isReq ? input.url : input, 'fetch');
      } catch { /* 忽略 */ }
      return origFetch.apply(this, arguments);
    };
  }
  const XHR = window.XMLHttpRequest && XMLHttpRequest.prototype;
  if (XHR) {
    const meta = new WeakMap();
    const open = XHR.open, sendX = XHR.send;
    XHR.open = function open_(method, url) { try { meta.set(this, { method: String(method).toUpperCase(), url }); } catch { /* 忽略 */ } return open.apply(this, arguments); };
    XHR.send = function send_(body) {
      try { const m = meta.get(this); if (m && (hasBody(body) || !['GET', 'HEAD'].includes(m.method))) flow(m.url, 'xhr'); } catch { /* 忽略 */ }
      return sendX.apply(this, arguments);
    };
  }
  if (navigator.sendBeacon) {
    const beacon = navigator.sendBeacon;
    navigator.sendBeacon = function sendBeacon(url) { flow(url, 'beacon'); return beacon.apply(this, arguments); };
  }
  if (window.WebSocket) {
    const wsSend = WebSocket.prototype.send;
    WebSocket.prototype.send = function send_(data) { try { flow(this.url, 'websocket'); } catch { /* 忽略 */ } return wsSend.apply(this, arguments); };
  }
  // 表單送出（按鈕送出與程式呼叫 form.submit() 都算）
  const formTarget = (f) => { try { return f.getAttribute('action') ? f.action : location.href; } catch { return location.href; } };
  const onSubmit = (e) => { if (e.target && e.target.tagName === 'FORM') flow(formTarget(e.target), 'form'); };
  const origSubmit = window.HTMLFormElement && HTMLFormElement.prototype.submit;
  if (origSubmit) {
    HTMLFormElement.prototype.submit = function submit() { try { flow(formTarget(this), 'form'); } catch { /* 忽略 */ } return origSubmit.apply(this, arguments); };
  }

  // ── 2. 剪貼簿被寫入指令 ──
  const COMMAND = /(powershell|pwsh|mshta|cmd(\.exe)?\s*\/c|rundll32|regsvr32|certutil|bitsadmin|wscript|cscript|curl\s+.*\|\s*(sh|bash)|iex\s*\(|invoke-expression|invoke-webrequest|start-process|-enc(odedcommand)?\s|frombase64string|\\appdata\\|%temp%|\$env:)/i;
  function clip(text, how) {
    try {
      const t = String(text || '');
      const m = t.match(COMMAND);
      if (!m || state.clipboard) return;
      state.clipboard = { how, keyword: m[0].trim().slice(0, 30), withoutClick: !interacted };
      send();
    } catch { /* 忽略 */ }
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    const writeText = navigator.clipboard.writeText.bind(navigator.clipboard);
    try {
      Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: function writeText_(t) { clip(t, 'writeText'); return writeText(t); } });
    } catch { /* 有些瀏覽器不允許改寫 */ }
  }
  if (window.DataTransfer) {
    const setData = DataTransfer.prototype.setData;
    DataTransfer.prototype.setData = function setData_(type, value) { if (/text/i.test(type)) clip(value, 'copy-event'); return setData.apply(this, arguments); };
  }
  const execCommand = document.execCommand;
  document.execCommand = function execCommand_(cmd) {
    try { if (String(cmd).toLowerCase() === 'copy') clip(String(window.getSelection && window.getSelection()), 'execCommand'); } catch { /* 忽略 */ }
    return execCommand.apply(this, arguments);
  };

  // ── 3. 困住使用者 ──
  const onTouch = () => { interacted = true; };
  let pushes = 0, lastPop = 0;
  const push = history.pushState;
  history.pushState = function pushState() {
    try {
      // 還沒碰網頁就連續塞瀏覽紀錄，或使用者按上一頁後立刻再塞一筆
      if ((!interacted && Date.now() - started < 15000 && ++pushes >= 3) || Date.now() - lastPop < 300) {
        if (!state.backTrap) { state.backTrap = true; changed(); }
      }
    } catch { /* 忽略 */ }
    return push.apply(this, arguments);
  };
  const onPop = () => { lastPop = Date.now(); };
  function attach() {
    window.addEventListener('message', onHello);
    window.addEventListener('submit', onSubmit, true);
    window.addEventListener('popstate', onPop, true);
    for (const t of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(t, onTouch, { capture: true, passive: true });
  }
  attach();
  // 網頁用 document.write() 重寫整頁時，監聽會被清掉：發現 <html> 換了就重掛
  let page = document.documentElement;
  new MutationObserver(() => {
    if (document.documentElement && document.documentElement !== page) { page = document.documentElement; attach(); }
  }).observe(document, { childList: true });

  // ── 4. 不讓人檢查、不讓人離開 ──
  const addEL = EventTarget.prototype.addEventListener;
  // 很多正常網站只是統計「什麼時候離開」，沒有真的攔人：程式裡有攔下來的動作才算
  const blocks = (fn) => {
    try {
      const f = typeof fn === 'function' ? fn : fn && fn.handleEvent;
      return typeof f === 'function' && /preventDefault|returnValue|return\s*(?:false\b|!1|["'`](?!undefined\b))/.test(Function.prototype.toString.call(f).slice(0, 20000));
    } catch { return false; }
  };
  EventTarget.prototype.addEventListener = function addEventListener(type, fn) {
    try {
      if (type === 'beforeunload' && !state.unloadTrap && (this === window || this === document) && blocks(fn)) { state.unloadTrap = true; changed(); }
      if (type === 'contextmenu' && !state.blockContext && (this === window || this === document || this === document.body || this === document.documentElement) && blocks(fn)) { state.blockContext = true; changed(); }
    } catch { /* 忽略 */ }
    return addEL.apply(this, arguments);
  };
  // 反覆執行 debugger 讓人無法打開開發者工具檢查網頁。為了不拖慢網頁：同一個函式只看一次、只看載入後 60 秒
  const checkedFns = new WeakSet();
  const hasDebugger = (fn) => {
    try {
      if (typeof fn === 'function') {
        if (checkedFns.has(fn)) return false;
        checkedFns.add(fn);
        return /\bdebugger\b/.test(Function.prototype.toString.call(fn).slice(0, 20000));
      }
      return typeof fn === 'string' && /\bdebugger\b/.test(fn.slice(0, 20000));
    } catch { return false; }
  };
  for (const name of ['setInterval', 'setTimeout']) {
    const orig = window[name];
    window[name] = function timer_(fn) {
      if (!state.debuggerTrap && Date.now() - started < 60000 && hasDebugger(fn)) { state.debuggerTrap = true; changed(); }
      return orig.apply(this, arguments);
    };
  }
})();
