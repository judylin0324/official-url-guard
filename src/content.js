// 內容腳本：讀取網頁「要你做什麼」（刷卡、轉帳、輸入驗證碼…），交給背景判斷，必要時顯示警告。
// 只讀取、不修改網頁資料；所有判斷都在本機完成。
(() => {
  if (window.top !== window || !/^https?:$/.test(location.protocol)) return;
  if (window.__officialUrlGuard) return;
  window.__officialUrlGuard = true;

  const send = (msg) => new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(msg, (res) => { void chrome.runtime.lastError; resolve(res || null); });
    } catch { resolve(null); }
  });

  // ───────── 欄位辨識（src/content/page-fields.js，和內嵌框架共用）─────────
  const { RE, isVisible, describe, isCardField, detectFields, newTyped, noteTyped, claimAction } = globalThis.OUG_fields;
  const typed = newTyped();

  // src/content/early.js 在網頁程式之前就先掛好監聽，網頁沒辦法把這些事件吃掉
  const early = globalThis.OUG_early || { onRewrite() {}, on: (type, fn) => window.addEventListener(type, (e) => (type === 'message' ? e.source === window && e.data && e.data.__oug && fn(e.data) : fn(e)), true) };

  // ───────── 連結、表單、程式碼線索 ─────────
  function collectLinks() {
    const out = { apk: false, chat: 0, lineIds: [], chatText: '' };
    const ids = new Set();
    // 加 LINE 的按鈕寫了什麼（「加 LINE 登記領取」和一般的「加入好友」不同）
    const note = (e) => {
      if (out.chatText.length > 400) return;
      const own = String(e.innerText || (e.querySelector && e.querySelector('img[alt]') || {}).alt || '').trim().slice(0, 60);
      const near = e.parentElement ? String(e.parentElement.innerText || '').trim() : '';
      out.chatText += ` ${own}${near.length <= 80 ? ` ${near}` : ''}`;
    };
    for (const a of [...document.querySelectorAll('a[href]')].slice(0, 1500)) {
      const href = a.getAttribute('href') || '';
      if (/\.apk(\?|#|$)/i.test(href) || /^itms-services:/i.test(href)) out.apk = true;
      let u;
      try { u = new URL(a.href); } catch { continue; }
      const h = u.hostname.replace(/^www\./, '');
      if ((h === 'line.me' && /^\/(R\/)?ti\/(p|g|g2)\//i.test(u.pathname)) || h === 'lin.ee' || h === 'liff.line.me' || h === 't.me') { out.chat++; note(a); }
      const m = h === 'line.me' && u.pathname.match(/^\/(?:R\/)?ti\/p\/([^/?#]+)/i);
      // 格式錯誤的編碼（%zz）只略過這一個，不能讓詐騙網頁用一個壞連結中斷整頁檢查
      if (m) { try { ids.add(decodeURIComponent(m[1])); } catch { /* 略過 */ } }
    }
    // 按鈕用程式跳到 LINE 的也算（<button onclick="location.href='https://lin.ee/…'">）
    for (const e of [...document.querySelectorAll('[onclick], [data-href], [data-url], [data-link]')].slice(0, 300)) {
      const code = ['onclick', 'data-href', 'data-url', 'data-link'].map((k) => e.getAttribute(k) || '').join(' ');
      if (/\/\/(?:lin\.ee|liff\.line\.me|t\.me|line\.me\/(?:R\/)?ti\/)/i.test(code)) { out.chat++; note(e); }
      if (/\.apk(\?|#|'|"|$)/i.test(code)) out.apk = true;
    }
    // 文字裡的「LINE ID：xxx」「賴：@xxx」
    const text = (document.body && document.body.innerText) ? document.body.innerText.slice(0, 20000) : '';
    for (const m of text.matchAll(/(?:LINE|line|賴|Line)\s*(?:ID|id|帳號)?\s*[:：]\s*([@~]?[A-Za-z0-9._-]{2,40})/g)) ids.add(m[1]);
    out.lineIds = [...ids].slice(0, 30);
    return out;
  }

  function findExfil() {
    for (const s of [...document.scripts].slice(0, 80)) {
      const t = s.src ? '' : (s.textContent || '').slice(0, 200000);
      if (/api\.telegram\.org\/bot/i.test(t)) return 'Telegram 機器人';
      if (/discord(app)?\.com\/api\/webhooks/i.test(t)) return 'Discord';
    }
    for (const f of document.forms) {
      const action = f.getAttribute('action') || '';
      if (/api\.telegram\.org\/bot/i.test(action)) return 'Telegram 機器人';
      if (/discord(app)?\.com\/api\/webhooks/i.test(action)) return 'Discord';
    }
    return null;
  }

  function formHosts() {
    const hosts = new Set();
    for (const f of [...document.forms].slice(0, 20)) {
      try {
        const u = new URL(f.action || location.href, location.href);
        if (/^https?:$/.test(u.protocol) && u.hostname !== location.hostname) hosts.add(u.hostname);
      } catch { /* 忽略 */ }
    }
    return [...hosts];
  }

  // 抄襲官網的痕跡：原始碼留著官網的正式網址，或直接從官網載入 Logo、樣式、程式
  function collectCopy() {
    const abs = (v) => { if (!v) return ''; try { return new URL(v, location.href).href; } catch { return ''; } };
    const canonical = document.querySelector('link[rel~="canonical" i][href]');
    const og = document.querySelector('meta[property="og:url" i][content]');
    const baseEl = document.querySelector('base[href]');
    const resources = [];
    const keys = new Set();
    const push = (url, kind, logo) => {
      let host;
      try {
        const u = new URL(url, location.href);
        if (!/^https?:$/.test(u.protocol)) return;
        host = u.hostname.toLowerCase();
      } catch { return; }
      if (host === location.hostname) return;
      const key = `${host}|${kind}|${logo ? 1 : 0}`;
      if (keys.has(key) || resources.length >= 80) return;
      keys.add(key);
      resources.push({ host, kind, logo: Boolean(logo) });
    };
    for (const l of [...document.querySelectorAll('link[href]')].slice(0, 120)) {
      const rel = (l.getAttribute('rel') || '').toLowerCase();
      if (rel.includes('stylesheet')) push(l.href, 'css');
      else if (rel.includes('icon')) push(l.href, 'icon');
    }
    for (const sc of [...document.scripts].slice(0, 120)) if (sc.src) push(sc.src, 'script');
    for (const img of [...document.images].slice(0, 300)) {
      const src = img.currentSrc || img.src;
      if (!src) continue;
      const hint = `${img.className} ${img.id} ${img.alt} ${img.getAttribute('src') || ''}`;
      push(src, 'img', /logo/i.test(hint) || Boolean(img.closest('header, .header, #header, nav')));
    }
    return { canonical: abs(canonical && canonical.getAttribute('href')), ogUrl: abs(og && og.getAttribute('content')), baseHref: baseEl ? baseEl.href : '', resources };
  }

  // 網頁裡嵌入的 iframe 網域：正規金流（綠界、TapPay、Stripe…）的刷卡欄位放在它們自己的 iframe 裡
  function collectGateways() {
    const hosts = new Set();
    const visit = (root, depth) => {
      if (!root || depth > 2) return;
      for (const f of root.querySelectorAll('iframe[src]')) {
        try { const u = new URL(f.src, location.href); if (/^https?:$/.test(u.protocol)) hosts.add(u.hostname.toLowerCase()); } catch { /* 忽略 */ }
        if (hosts.size >= 30) return;
      }
      for (const el of root.querySelectorAll('*')) if (el.shadowRoot) visit(el.shadowRoot, depth + 1);
    };
    visit(document, 0);
    hosts.delete(location.hostname);
    return [...hosts];
  }

  // 網頁程式偷傳卡號（由 page-watch.js 在網頁環境內比對後回報；只有目的網域與是非值）
  let exfilLive = null;

  // ───────── 網頁上的 QR Code：找出像 QR Code 的圖片，交給背景解碼 ─────────
  const qrTexts = [];
  const qrTried = new WeakSet();
  let qrBudget = 24; // 每個網頁最多解碼幾張圖
  const QR_HINT = /掃碼|掃描|掃一掃|QR|條碼|行動支付|台灣\s*Pay|LINE\s*Pay|街口|付款|繳費|繳納|轉帳|匯款|加好友|支付|領取|scan|pay/i;
  const squareish = (w, h) => w >= 48 && h >= 48 && w / h > 0.5 && w / h < 2;

  async function toDataUrl(el) {
    const c = document.createElement('canvas');
    if (el instanceof HTMLCanvasElement) return el.toDataURL('image/png'); // 被跨網域圖片污染時會丟出例外
    let src = el;
    let w = el.naturalWidth || el.width, h = el.naturalHeight || el.height;
    if (el instanceof SVGSVGElement) {
      const r = el.getBoundingClientRect();
      w = Math.round(r.width) * 3; h = Math.round(r.height) * 3;
      const xml = new XMLSerializer().serializeToString(el);
      src = new Image();
      src.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml.includes('xmlns=') ? xml : xml.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'));
      await src.decode();
    }
    const scale = Math.min(1, 1200 / Math.max(w, h));
    c.width = Math.max(1, Math.round(w * scale));
    c.height = Math.max(1, Math.round(h * scale));
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingEnabled = false;
    g.drawImage(src, 0, 0, c.width, c.height);
    return c.toDataURL('image/png');
  }

  // ───────── 裝置端 AI：關鍵字找不到自稱機構時，請 Chrome 內建模型讀一次（在本機執行）─────────
  let aiResult = null;
  let aiAsked = false;
  async function askAi() {
    if (aiAsked) return;
    aiAsked = true;
    const res = await send({ type: 'aiRead', signals: collectSignals() });
    if (res && res.ai && res.ai.org) {
      aiResult = res.ai;
      if (!overlayShown) check();
    }
  }

  // ───────── 網站圖示、頁首 Logo：交給背景和官網 Logo 指紋比對 ─────────
  let logoMatches = [];
  let logoChecked = false;
  async function checkLogos() {
    if (logoChecked) return;
    logoChecked = true;
    const items = [];
    for (const l of [...document.querySelectorAll('link[rel~="icon" i][href], link[rel="apple-touch-icon" i][href]')].slice(0, 3)) {
      if (/^https?:/i.test(l.href)) items.push({ url: l.href, kind: 'icon' });
    }
    if (!items.length) items.push({ url: location.origin + '/favicon.ico', kind: 'icon' });
    let logos = 0;
    for (const img of [...document.images].slice(0, 200)) {
      if (logos >= 3) break;
      if (!img.complete || img.naturalWidth < 24 || img.naturalHeight < 12) continue;
      // 只看網頁「自己的」Logo：在頁首或導覽列，或在最上方且名稱有 logo（內文裡的銀行、支付 Logo 不算）
      const hint = `${img.className} ${img.id} ${img.alt} ${img.getAttribute('src') || ''}`;
      const inHeader = img.closest('header, nav, .header, #header, .navbar, [role="banner"]');
      const nearTop = img.getBoundingClientRect().top + window.scrollY < 180;
      if (!(inHeader || (nearTop && /logo/i.test(hint)))) continue;
      logos++;
      try { items.push({ dataUrl: await toDataUrl(img), kind: 'logo' }); } catch {
        const src = img.currentSrc || img.src;
        if (/^https?:/i.test(src)) items.push({ url: src, kind: 'logo' });
      }
    }
    const res = await send({ type: 'logoCheck', items });
    if (res && res.matches && res.matches.length) {
      logoMatches = res.matches;
      if (!overlayShown) check();
    }
  }

  async function scanQr() {
    if (!deepCheck || qrBudget <= 0 || !document.body) return;
    const text = (document.body.innerText || '').slice(0, 20000) + document.title;
    if (!QR_HINT.test(text)) return;
    const cands = [];
    for (const img of [...document.images].slice(0, 300)) {
      if (qrTried.has(img) || !img.complete || !img.naturalWidth) continue;
      if (!squareish(img.naturalWidth, img.naturalHeight) || !squareish(img.width || img.naturalWidth, img.height || img.naturalHeight)) continue;
      cands.push(img);
    }
    for (const el of [...document.querySelectorAll('canvas, svg')].slice(0, 100)) {
      if (qrTried.has(el)) continue;
      const r = el.getBoundingClientRect();
      if (!squareish(r.width, r.height)) continue;
      if (el instanceof SVGSVGElement && el.querySelectorAll('rect, path').length < 1) continue;
      cands.push(el);
    }
    const items = [];
    for (const el of cands.slice(0, Math.min(8, qrBudget))) {
      qrTried.add(el);
      qrBudget--;
      try {
        items.push({ dataUrl: await toDataUrl(el) });
      } catch {
        // 跨網域圖片讀不到像素：交給背景下載解碼
        const src = el.currentSrc || el.src;
        if (src && /^https?:/i.test(src)) items.push({ url: src });
      }
    }
    if (!items.length) return;
    const res = await send({ type: 'decodeQr', items });
    let changed = false;
    for (const t of (res && res.texts) || []) if (t && !qrTexts.includes(t)) { qrTexts.push(t); changed = true; }
    if (changed && !overlayShown) check();
  }

  // ───────── 畫面偽造：網頁上畫出來的網址列、顯示的官方網址、整頁圖片化、叫你按 Win+R 貼上 ─────────
  const URLISH = /^(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:[/?#:][^\s]*)?$/i;
  const DOMAIN_IN_TEXT = /(?:https?:\/\/)?((?:[a-z0-9-]+\.)+(?:gov\.tw|com\.tw|org\.tw|net\.tw|edu\.tw|gov\.taipei|go\.jp|com|tw|net|org|jp))(?![a-z0-9-])/gi;
  const selfHost = location.hostname.replace(/^www\./, '');
  // 假網址列一定跟著要你輸入密碼、卡號的假視窗：往上找 6 層內有沒有這類欄位（不算到整個 body）
  function nearSensitiveInput(el) {
    for (let a = el, i = 0; a && a !== document.body && i < 6; a = a.parentElement, i++) {
      if (!a.querySelectorAll) continue;
      if (a.querySelector('input[type="password"], input[autocomplete^="cc-"], input[autocomplete="one-time-code"]')) return true;
      for (const inp of [...a.querySelectorAll('input')].slice(0, 12)) {
        const info = describe(inp);
        if (isCardField(info) || RE.otp.test(info) || RE.pin.test(info)) return true;
      }
    }
    return false;
  }
  function collectVisual() {
    const out = { urlBars: [], shownUrls: [], textChars: 0, imageRatio: 0, clickFix: false };
    const addHost = (arr, raw, how) => {
      const h = String(raw || '').toLowerCase().replace(/^www\./, '');
      if (!h || h === selfHost || selfHost.endsWith('.' + h) || arr.some((x) => x.host === h) || arr.length >= 6) return;
      arr.push({ host: h, how });
    };
    // 1. 假網址列：唯讀輸入框裡放網址、樣式像網址列的元素、鎖頭圖示旁邊的網址
    for (const inp of [...document.querySelectorAll('input[readonly], input[disabled]')].slice(0, 60)) {
      const m = String(inp.value || '').trim().match(URLISH);
      if (m && isVisible(inp) && nearSensitiveInput(inp)) addHost(out.urlBars, m[1], '唯讀的網址欄');
    }
    const styled = document.querySelectorAll('[class*="url" i], [id*="url" i], [class*="address" i], [class*="addr" i], [class*="omnibox" i], [class*="browser" i], [class*="location-bar" i]');
    for (const el of [...styled].slice(0, 100)) {
      if (el.children.length > 4 || !isVisible(el)) continue;
      const raw = String(el.innerText || el.value || '').trim();
      const t = raw.replace(/^[\s🔒🔐]+/u, '').trim();
      // 網址列會顯示完整網址（https://）或鎖頭；一般「粉絲專頁 facebook.com/…」連結不算
      const m = t.length <= 120 && (/^https?:\/\//i.test(t) || /^[🔒🔐]/u.test(raw)) && t.match(URLISH);
      if (m && nearSensitiveInput(el)) addHost(out.urlBars, m[1], '樣式像網址列');
    }
    const locks = document.querySelectorAll('[class*="lock" i], img[src*="lock" i], img[alt*="lock" i], img[alt*="鎖"]');
    for (const el of [...locks].slice(0, 40)) {
      const p = el.parentElement;
      const t = p ? String(p.innerText || '').replace(/^[\s🔒🔐]+/u, '').trim() : '';
      const m = t.length <= 120 && t.match(URLISH);
      if (m && isVisible(p) && nearSensitiveInput(p)) addHost(out.urlBars, m[1], '鎖頭圖示旁的網址');
    }
    try {
      const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(), i = 0; n && i < 4000; n = walker.nextNode(), i++) {
        const t = n.nodeValue;
        if (!t || !/[🔒🔐]/u.test(t)) continue;
        const m = t.replace(/^[\s🔒🔐]+/u, '').trim().match(URLISH);
        if (m && n.parentElement && isVisible(n.parentElement) && nearSensitiveInput(n.parentElement)) addHost(out.urlBars, m[1], '鎖頭圖示旁的網址');
      }
    } catch { /* 忽略 */ }
    // 2. 頁首、標題裡寫著的網址（詐騙頁常在頁首寫上官方網址讓人安心）
    const head = [document.title, ...[...document.querySelectorAll('header, h1, h2, nav, [class*="header" i]')].slice(0, 8).map((e) => String(e.innerText || '').slice(0, 300))].join('\n');
    for (const m of head.matchAll(DOMAIN_IN_TEXT)) addHost(out.shownUrls, m[1], '頁首');
    // 3. 整頁圖片化：文字很少、畫面大多是圖片（把官網截圖當背景，避開文字檢查）
    try {
      const vw = window.innerWidth || 1, vh = Math.min(Math.max(document.documentElement.scrollHeight, window.innerHeight || 1), 3000);
      out.textChars = String(document.body ? document.body.innerText : '').replace(/\s+/g, '').length;
      let area = 0;
      const boxes = [...document.querySelectorAll('img, canvas, svg, picture, video')].slice(0, 200);
      for (const el of [...document.querySelectorAll('body, body > *, body > * > *')].slice(0, 200)) {
        const bg = getComputedStyle(el).backgroundImage;
        if (bg && bg !== 'none' && /url\(/.test(bg)) boxes.push(el);
      }
      for (const el of boxes) {
        const r = el.getBoundingClientRect();
        const w = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0));
        const h = Math.max(0, Math.min(r.bottom + window.scrollY, vh) - Math.max(r.top + window.scrollY, 0));
        area += w * h;
      }
      out.imageRatio = Math.min(1, area / (vw * vh));
    } catch { /* 忽略 */ }
    // 4. 假驗證（ClickFix）：叫你按 Win+R、貼上、Enter
    const body = String(document.body ? document.body.innerText : '').slice(0, 20000);
    const runKey = /(Win(dows)?\s*(鍵|key|徽標鍵)?\s*[+＋]\s*R\b|⊞\s*[+＋]?\s*R\b|Windows.{0,12}R\s*鍵|「執行」視窗|Run\s*dialog|終端機|Terminal|PowerShell)/i;
    const pasteKey = /(Ctrl\s*[+＋]\s*V|⌘\s*[+＋]?\s*V|Command\s*[+＋]\s*V|貼上|paste)/i;
    // 一般電腦教學也會寫「按 Win+R、貼上」，所以要同時出現「驗證你是真人」這類說法
    out.clickFix = runKey.test(body) && pasteKey.test(body) && /(驗證|verify|verification|robot|機器人|人類|真人|human|CAPTCHA)/i.test(body);
    return out;
  }

  // page-behavior.js（網頁環境）回報的網頁行為：資料流向、剪貼簿、困住使用者、反除錯
  let behavior = null;
  let behaviorTimer = null;
  early.on('message', (d) => {
    if (d.__oug !== 'behavior' || !d.state || typeof d.state !== 'object') return;
    const s = d.state;
    behavior = {
      flow: Array.isArray(s.flow) ? s.flow.slice(0, 40).filter((x) => x && typeof x.host === 'string').map((x) => ({ host: x.host.slice(0, 253), via: String(x.via || '').slice(0, 12), macros: x.macros === true })) : [],
      clipboard: s.clipboard && typeof s.clipboard === 'object' ? { how: String(s.clipboard.how || '').slice(0, 20), keyword: String(s.clipboard.keyword || '').slice(0, 30), withoutClick: s.clipboard.withoutClick === true } : null,
      backTrap: s.backTrap === true, unloadTrap: s.unloadTrap === true, debuggerTrap: s.debuggerTrap === true,
      blockContext: s.blockContext === true || Boolean(document.body && /return\s+false/.test(document.body.getAttribute('oncontextmenu') || '')),
    };
    clearTimeout(behaviorTimer);
    behaviorTimer = setTimeout(() => { if (deepCheck && !overlayShown) check(); }, 600);
  });
  try { window.postMessage({ __oug: 'behavior-hello' }, '*'); } catch { /* 忽略 */ }

  function collectSignals() {
    const text = (el, max) => ((el && (el.innerText || el.textContent)) || '').slice(0, max);
    const identity = [];
    document.querySelectorAll('h1').forEach((h, i) => { if (i < 3) identity.push(text(h, 120)); });
    identity.push(text(document.querySelector('header'), 300));
    [...document.images].slice(0, 40).forEach((img) => {
      const hint = `${img.className} ${img.id} ${img.getAttribute('src') || ''}`;
      if (img.alt && (/logo/i.test(hint) || img.closest('header'))) identity.push(img.alt);
    });
    // 下拉選單的選項（「700 中華郵政」「022 國稅局」）不是頁面在自稱誰，拿掉再判斷
    let bodyText = text(document.body, 12000);
    for (const s of [...document.querySelectorAll('select')].slice(0, 30)) if (s.innerText) bodyText = bodyText.replace(s.innerText, ' ');
    return {
      url: location.href,
      title: document.title || '',
      siteName: (document.querySelector('meta[property="og:site_name"]') || {}).content || '',
      identityText: identity.join(' \n '),
      bodyText: bodyText.slice(0, 8000),
      fields: detectFields(),
      typed: { ...typed },
      links: collectLinks(),
      exfil: findExfil(),
      formHosts: formHosts(),
      isHttp: location.protocol === 'http:',
      copy: collectCopy(),
      gateways: collectGateways(),
      exfilLive,
      qr: qrTexts.slice(0, 10),
      logo: logoMatches,
      ai: aiResult,
      behavior,
      visual: collectVisual(),
      claimAction: claimAction(),
      viewport: { w: window.innerWidth, h: window.innerHeight },
    };
  }

  // ───────── 警告介面（Shadow DOM，避免和網頁樣式互相干擾）─────────
  const STYLE = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: "PingFang TC","Noto Sans TC","Microsoft JhengHei",system-ui,sans-serif; }
    .overlay { position: fixed; inset: 0; width: 100vw; height: 100vh; max-width: none; max-height: none; margin: 0; border: 0; background: rgba(20,0,0,.8); display: flex; align-items: center; justify-content: center; padding: 16px; z-index: 2147483647; }
    .overlay:not([open]) { display: none; }
    .overlay::backdrop { background: transparent; }
    .card { background: #fff; color: #1f2328; width: min(580px, 100%); max-height: calc(100vh - 24px); overflow: auto; scroll-padding: 120px 0 16px; border-radius: 16px; box-shadow: 0 24px 64px rgba(0,0,0,.4); }
    .from { display: flex; align-items: center; gap: 10px; padding: 10px 24px; font-size: 15px; line-height: 1.5; background: #eaeef2; border-radius: 16px 16px 0 0; }
    .shield { width: 28px; height: 28px; flex: none; }
    .head { background: #cf222e; color: #fff; padding: 16px 24px; position: sticky; top: 0; z-index: 1; }
    .head h1 { margin: 0; font-size: 24px; line-height: 1.35; font-weight: 700; }
    .head p { margin: 6px 0 0; font-size: 16px; line-height: 1.5; word-break: break-all; }
    .body { padding: 16px 24px 20px; font-size: 16px; line-height: 1.6; }
    .facts { display: grid; grid-template-columns: auto 1fr; gap: 6px 12px; background: #fff8f8; border: 1px solid #ffd8d3; border-radius: 10px; padding: 12px 14px; margin: 0 0 14px; }
    .facts dt { color: #57606a; white-space: nowrap; }
    .facts dd { margin: 0; word-break: break-all; font-weight: 600; }
    .facts .bad { color: #cf222e; }
    .facts .good { color: #1a7f37; }
    ul { margin: 0 0 12px; padding-left: 20px; }
    li { margin: 4px 0; }
    .btns { display: flex; flex-direction: column; gap: 10px; margin-bottom: 14px; }
    button, a.btn { appearance: none; border: 0; border-radius: 10px; padding: 13px 16px; font-size: 18px; font-weight: 700; cursor: pointer; text-align: center; text-decoration: none; display: block; }
    .primary { background: #1f2328; color: #fff; }
    .official { background: #1a7f37; color: #fff; }
    .report { background: #fff; color: #cf222e; border: 2px solid #cf222e !important; }
    button:focus-visible, a:focus-visible, summary:focus-visible { outline: 3px solid #0969da; outline-offset: 2px; }
    .outline { background: #fff; color: #1f2328; border: 2px solid #6e7781 !important; }
    details { border-top: 1px solid #d0d7de; padding: 8px 0; }
    summary { cursor: pointer; font-size: 16px; padding: 4px 0; }
    details > :not(summary) { margin-top: 8px; }
    details.rescue { border: 2px solid #b45309; background: #fff4d6; border-radius: 12px; padding: 8px 14px; margin: 0 0 12px; }
    details.rescue summary { font-weight: 700; }
    details.rescue dl { margin: 8px 0 0; } details.rescue dt { font-weight: 700; margin-top: 8px; } details.rescue dd { margin: 0; } details.rescue p { margin: 10px 0 0; font-size: 15px; }
    .minor { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; }
    .link { background: none; color: #57606a; font-size: 15px; font-weight: 400; padding: 6px 0; text-decoration: underline; text-align: left; }
    .tip { font-size: 15px; color: #57606a; margin: 10px 0 0; }
    .bar { position: fixed; top: 0; left: 0; right: 0; z-index: 2147483646; display: flex; align-items: center; gap: 10px; padding: 10px 14px; font-size: 16px; line-height: 1.5; color: #1f2328; background: #fff4d6; border: 0 solid #d97706; border-bottom-width: 2px; box-shadow: 0 2px 10px rgba(0,0,0,.15); max-height: 45vh; overflow: auto; flex-wrap: wrap; }
    .bar.red { background: #ffebe9; border-color: #cf222e; }
    .bar.low { top: auto; bottom: 0; border-width: 2px 0 0; box-shadow: 0 -2px 10px rgba(0,0,0,.15); }
    .bar .short { display: none; }
    .bar .msg { flex: 1 1 420px; min-width: 0; }
    .bar .panel { flex: 1 1 100%; order: 10; }
    .bar b { font-weight: 700; }
    .bar button { padding: 8px 14px; font-size: 15px; border-radius: 8px; flex: none; }
    .bar .x { background: transparent; color: #57606a; order: 9; }
    .bar .chip { display: none; }
    .bar.mini { left: 8px; right: auto; width: auto; margin-bottom: 8px; padding: 2px 6px 2px 12px; border: 2px solid #d97706; border-radius: 999px; flex-wrap: nowrap; }
    .bar.mini > :not(.shield, .chip) { display: none; } .bar.mini .chip { display: block; background: none; color: #1f2328; font-weight: 700; }
    .bar .link { padding: 8px 4px; }
    .channels { background: #f0faf3; border: 1px solid #b7e4c4; border-radius: 10px; padding: 10px 14px; margin: 0 0 12px; font-size: 16px; }
    .channels b { display: block; margin-bottom: 4px; color: #1a7f37; }
    .channels ul { margin: 0; }
    .channels a { color: #0b5cad; font-weight: 600; }
    .channels small { color: #57606a; }
    .age { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .age button { background: #fff; color: #1f2328; border: 1px solid #6e7781 !important; font-size: 15px; font-weight: 600; padding: 4px 12px; border-radius: 8px; display: inline-block; }
    .age .new { color: #cf222e; }
    .age span:focus { outline: 2px solid #0969da; outline-offset: 2px; border-radius: 4px; }
    .panel { background: #fff; color: #1f2328; border-radius: 10px; padding: 10px 14px; font-size: 16px; line-height: 1.55; }
    .panel .channels { margin: 0; }
    .head.amber { background: #b45309; }
    .head.dark { background: #24292f; }
    .ask { font-size: 18px; margin: 0 0 12px; word-break: break-all; }
    .ask.bad b { color: #cf222e; }
    .tag { display: inline-block; font-size: 14px; font-weight: 700; padding: 0 7px; margin-right: 6px; border-radius: 999px; background: #ffebe9; color: #cf222e; vertical-align: 1px; }
    .toast { position: fixed; right: 16px; bottom: 16px; max-width: 360px; z-index: 2147483647; background: #1f2328; color: #fff; padding: 14px 16px; border-radius: 12px; font-size: 16px; line-height: 1.5; box-shadow: 0 8px 24px rgba(0,0,0,.3); }
    .card .toast { position: sticky; right: auto; bottom: 12px; max-width: none; margin: 0 16px 12px; }
    @media (max-height: 620px) { .overlay { padding: 8px; } .head { padding: 10px 20px; } .head h1 { font-size: 20px; } .body { padding: 12px 20px; } .from { padding: 6px 20px; font-size: 14px; } }
    @media (max-height: 420px) {
      .overlay { padding: 4px; } .card { max-height: calc(100vh - 8px); scroll-padding: 8px 0 72px; }
      .head { position: static; padding: 6px 16px; } .head h1 { font-size: 18px; } .head p.extra { display: none; }
      .from { padding: 4px 16px; font-size: 13px; } .shield { width: 20px; height: 20px; }
      .body { padding: 8px 16px; font-size: 15px; } .ask { font-size: 16px; margin: 0 0 6px; }
      .btns { flex-direction: row; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; } .btns > * { flex: 1 1 auto; }
      .btns.keep { position: sticky; bottom: 0; background: #fff; padding: 6px 0; z-index: 1; }
      .overlay button, .overlay a.btn { padding: 8px 10px; font-size: 15px; }
    }
    @media (max-height: 420px), (max-width: 520px) {
      .bar { padding: 8px 76px 8px 12px; gap: 6px; font-size: 15px; max-height: 60vh; } .bar.mini { padding: 2px 6px 2px 12px; } .bar .shield { width: 20px; height: 20px; }
      .bar .msg { flex: 1 1 200px; } .bar .long { display: none; } .bar .short { display: inline; }
      .bar button { padding: 6px 10px; } .bar .x { position: absolute; top: 4px; right: 4px; }
    }
  `;

  const LAYER_NAME = { url: '網址', content: '網頁內容', visual: '畫面', behavior: '網頁偷偷做的事', flow: '你填的資料送去哪', chain: '你從哪裡點進來' };
  // 用 !important 鎖住樣式，網頁的 CSS 不能把警告藏起來
  const HOST_STYLE = 'all: initial !important; position: fixed !important; z-index: 2147483647 !important;';
  const ownHosts = new WeakSet(); // 我們自己放進網頁的元素（網頁也能取一樣的標籤名稱，所以不看名稱）
  let root = null;
  let hostStyle = '';
  let allowedHere = false; // 使用者看過警告、選了「這次先繼續」
  function ui() {
    if (root) { if (!root.host.isConnected) keepHost(); return root; }
    const host = document.createElement('official-url-guard');
    host.style.cssText = HOST_STYLE;
    hostStyle = host.getAttribute('style');
    host.lang = 'zh-Hant-TW'; // 詐騙網頁常直接套英文範本，不標的話報讀軟體會用英文語音念
    ownHosts.add(host);
    root = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = STYLE;
    root.appendChild(style);
    mountHost();
    watchHost();
    return root;
  }
  /** 放在 <html> 底下，網頁重畫 <body> 時不會一起被清掉；放在 <body> 前面：只用鍵盤的人，按第一下 Tab 就到提醒 */
  function mountHost() {
    const html = document.documentElement;
    if (html) html.insertBefore(root.host, document.body && document.body.parentNode === html ? document.body : null);
  }
  // 有些網站（React）載入完會把不是自己放的東西清掉；詐騙網頁則會故意拿掉、移走提醒。不見了就放回去
  const hostWatch = new MutationObserver(() => {
    if (keepTimer || reporting) return;
    keepTimer = setTimeout(() => { keepTimer = null; keepHost(); }, fights.length >= 8 ? 5000 : 60);
  });
  let keepTimer = null, fights = [];
  function watchHost() {
    hostWatch.disconnect();
    hostWatch.observe(root.host, { attributes: true });
    if (document.documentElement) hostWatch.observe(document.documentElement, { childList: true });
  }
  function keepHost() {
    if (!root || reporting) return;
    const host = root.host;
    let changed = false;
    if (!host.isConnected || host.parentNode !== document.documentElement) {
      if (!document.documentElement) return;
      mountHost();
      root.querySelectorAll('dialog').forEach((d) => reopen(d)); // 離開網頁再放回來，對話框不會自己打開
      changed = true;
    }
    if (host.getAttribute('style') !== hostStyle) { host.setAttribute('style', hostStyle); changed = true; }
    for (const a of [...host.attributes]) if (a.name !== 'style' && a.name !== 'lang') { host.removeAttribute(a.name); changed = true; }
    if (!changed) return;
    const now = Date.now();
    fights = fights.filter((t) => now - t < 10000);
    fights.push(now);
    // 十秒內拿掉八次，又在跟你要錢或密碼：不是誤刪，整個分頁換成警告頁
    const paying = lastVerdict && lastVerdict.page && (lastVerdict.page.asks.length || lastVerdict.page.creds.length);
    if (fights.length === 8 && paying && !allowedHere && root.querySelector('.bar, dialog')) send({ type: 'overlayTampered' });
  }

  function el(tag, attrs = {}, children = []) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'text') e.textContent = v;
      else if (k === 'on') Object.entries(v).forEach(([ev, fn]) => e.addEventListener(ev, fn));
      else e.setAttribute(k, v);
    }
    for (const c of [].concat(children)) if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    return e;
  }

  let reporting = false;
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  /** 一鍵通報：先把警告畫面藏起來截一張網頁的圖當證據，再開啟通報網站 */
  async function report(v, url = location.href) {
    const host = root && root.host;
    reporting = true; // 自己藏的，不要當成被網頁竄改
    if (host) host.style.setProperty('visibility', 'hidden', 'important');
    await frame();
    let res;
    try {
      res = await send({ type: 'prepareReport', url, title: document.title, capture: true });
    } finally {
      if (host) host.setAttribute('style', hostStyle);
      reporting = false;
    }
    if (res && res.text) {
      try { await navigator.clipboard.writeText(res.text); } catch { /* 有些網站禁止剪貼簿 */ }
    }
    if (res && res.screenshot) toast(`已經把這個網頁拍下來存在「下載」資料夾（${res.screenshot}），通報或報案時可以附上。`);
  }

  /** 正確的繳費管道 */
  function channelsBlock(ch) {
    if (!ch || !ch.items || !ch.items.length) return null;
    return el('div', { class: 'channels', 'data-oug': 'channels' }, [
      el('b', { text: `${ch.topic}：請改用這些正確管道` }),
      el('ul', {}, ch.items.map((it) => el('li', {}, it.url
        ? [el('a', { href: it.url, target: '_blank', rel: 'noopener', text: it.name }), ' ', el('small', { text: it.url.replace(/^https?:\/\//, '').replace(/\/$/, '') })]
        : [it.name]))),
    ]);
  }

  /** 誰在說話：詐騙網頁也常畫假警告，所以先說清楚這是使用者自己裝的工具 */
  // 提醒列不能放綠色打勾：有人會以為那代表「這個網站沒問題」。改放問號或驚嘆號
  function shieldIcon(mark = '', color = '#1a7f37') {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    for (const [k, v] of Object.entries({ viewBox: '0 0 32 32', class: 'shield', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
    for (const [d, fill, stroke] of [['M16 1 L29 5 V15 C29 23 23 28.5 16 31 C9 28.5 3 23 3 15 V5 Z', '#0c4a6e', 'none'],
      ['M16 4 L26 7.2 V15 C26 21.4 21.4 25.8 16 28 C10.6 25.8 6 21.4 6 15 V7.2 Z', color, 'none'], ...(mark ? [] : [['M10.5 16 L14.5 20 L22 11.5', 'none', '#ffffff']])]) {
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', d); p.setAttribute('fill', fill); p.setAttribute('stroke', stroke); p.setAttribute('stroke-width', '3');
      svg.appendChild(p);
    }
    if (mark) {
      const t = document.createElementNS(NS, 'text');
      for (const [k, val] of Object.entries({ x: '16', y: '22', 'text-anchor': 'middle', 'font-size': '17', 'font-weight': '700', 'font-family': 'system-ui, sans-serif', fill: '#ffffff' })) t.setAttribute(k, val);
      t.textContent = mark;
      svg.appendChild(t);
    }
    return svg;
  }
  function fromLine() {
    return el('div', { class: 'from' }, [shieldIcon(), el('span', { id: 'oug-from' }, ['這是', el('b', { text: '官網守門員' }), '，你裝的防詐騙工具。你的電腦沒有中毒。'])]);
  }

  /** 已經填了資料或付了錢怎麼辦（文字在 src/content/rescue.js） */
  function rescueBlock() {
    const R = globalThis.OUG_rescue;
    if (!R) return null;
    return el('details', { class: 'rescue', 'data-oug': 'rescue' }, [
      el('summary', { text: R.title }),
      el('dl', {}, R.steps.flatMap((s) => [el('dt', { text: s.when }), el('dd', { text: s.act })])),
      el('p', { text: R.keep }),
      el('p', { text: R.hangup }),
    ]);
  }

  /**
   * 用瀏覽器內建的對話框打開：會蓋在商店自己的彈出視窗上面，後面的網頁（含內嵌的刷卡框）整個不能點、不能打字。
   */
  function reopen(overlay) {
    if (!overlay.isConnected || overlay.matches(':modal')) return;
    overlay.removeAttribute('open'); // 曾經離開過網頁的對話框，要先收起來才能再打開
    try { overlay.showModal(); } catch { overlay.setAttribute('open', ''); }
  }
  function openModal(overlay) {
    overlay.addEventListener('cancel', (e) => e.preventDefault());
    overlay.addEventListener('close', () => reopen(overlay));
    reopen(overlay);
  }

  /** 全頁警告打開時，鍵盤只能在警告裡移動：按 Tab 不會掉回詐騙網頁的卡號欄 */
  function trapFocus(overlay, onEscape) {
    const items = () => [...overlay.querySelectorAll('button, a[href], summary, input')].filter((x) => !x.disabled && (x.checkVisibility ? x.checkVisibility() : x.getClientRects().length)); // 收起來的 details 裡面的不算
    overlay.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (onEscape) onEscape(); return; }
      if (e.key !== 'Tab') return;
      const list = items();
      const at = list.indexOf(root.activeElement);
      const next = e.shiftKey ? (at <= 0 ? list.length - 1 : at - 1) : (at < 0 || at === list.length - 1 ? 0 : at + 1);
      e.preventDefault();
      e.stopPropagation();
      if (list[next]) list[next].focus();
    });
    traps.push(overlay);
  }
  // 焦點被網頁搶走時拉回來（同時開著兩個的話，拉回最後打開的那一個）
  let traps = [];
  early.on('focusin', () => {
    if (!traps.length) return;
    traps = traps.filter((x) => x.isConnected);
    if (traps.length && document.activeElement !== root.host) focusFirst(traps[traps.length - 1]);
  });
  /** 把焦點放到主要按鈕，但不要把標題捲出畫面 */
  function focusFirst(overlay) {
    const b = overlay.querySelector('button.primary');
    if (b) b.focus({ preventScroll: true });
    const card = overlay.querySelector('.card');
    if (card) card.scrollTop = 0;
  }

  /** 查這個網址哪一天申請的（按了才查：只把網址的名稱送到 rdap.org） */
  function ageNode(v, after) {
    const box = el('span', { class: 'age' });
    const btn = el('button', {
      text: '查查看', 'data-oug': 'age',
      on: {
        click: async () => {
          if (btn.getAttribute('aria-disabled')) return;
          btn.setAttribute('aria-disabled', 'true'); // 不用 disabled：焦點會掉到後面的網頁
          btn.textContent = '查詢中…';
          const r = await send({ type: 'domainAge', url: location.href });
          const t = ageText(r);
          t.tabIndex = -1;
          box.replaceChildren(t);
          t.focus({ preventScroll: true }); // 焦點移到結果，報讀軟體會直接念出來
          if (r && typeof r.days === 'number' && after) after(r);
        },
      },
    });
    box.appendChild(btn);
    return box;
  }
  function ageText(r) {
    if (!r || !r.created) return el('span', { text: '查不到（有些國家的網址不公開申請日期）' });
    const date = new Date(r.created).toLocaleDateString('zh-TW');
    if (r.days <= 90) return el('span', { class: 'new', text: `${date} 才申請，才 ${r.days} 天！剛申請的網址很可能是詐騙` });
    return el('span', { text: `${date} 申請，已經 ${r.days >= 365 ? Math.floor(r.days / 365) + ' 年多' : r.days + ' 天'}` });
  }

  /**
   * 盯著警告：詐騙網頁可能刪掉它、縮小它，或用 <dialog>、popover 蓋在它上面。
   * 發現看不到了，就改由背景把整個分頁換成擴充功能自己的警告頁，那一頁網頁碰不到。
   * soft＝目前只是「不認識這個網站」：商店自己的小視窗也可能剛好跳出來，先把警告重新疊到最上面，試三次還是被蓋才換頁。
   * 回傳的函式：警告現在是不是整個看得到（按「繼續」這類按鈕之前要先確認）。
   */
  function watchOverlay(overlay, { soft = () => false } = {}) {
    const home = overlay.parentNode;
    const seen = clearlyVisible(overlay.querySelector('.card'));
    let bad = 0, raised = 0, raises = [];
    const intact = () => {
      const host = root.host;
      if (!host.isConnected || !seen()) return false;
      const cs = getComputedStyle(host);
      if (cs.display === 'none' || cs.visibility !== 'visible' || Number(cs.opacity) < 0.95 || cs.pointerEvents === 'none') return false;
      if ([cs.clipPath, cs.transform, cs.filter, cs.scale, cs.maskImage].some((x) => x && x !== 'none')) return false;
      const w = window.innerWidth, h = window.innerHeight;
      const ours = ([x, y]) => document.elementFromPoint(w * x, h * y) === host;
      const corners = [[0.05, 0.05], [0.95, 0.05], [0.05, 0.95], [0.95, 0.95]].filter(ours).length;
      // 一般小店：角落跳出「某某人剛剛買了」很常見，沒有壓到確認畫面（上面的 seen）就不算蓋住
      return ours([0.5, 0.5]) && corners >= (soft() ? 3 : 4);
    };
    // 商店自己的小通知（「某某人剛剛買了」）：瀏覽器內建的 popover 帶著一層看不見的滿版背景，會被當成蓋住了。
    // 沒有壓到確認畫面的不算故意，但還是重新疊到最上面，按鈕才按得到。
    const onlyToast = () => {
      const open = [...document.querySelectorAll(':popover-open')], card = overlay.querySelector('.card').getBoundingClientRect();
      if (!open.length || document.querySelector('dialog:modal')) return false;
      return open.every((p) => {
        const back = getComputedStyle(p, '::backdrop'), parts = [p, ...p.querySelectorAll('*')];
        return back.backgroundColor === 'rgba(0, 0, 0, 0)' && back.backgroundImage === 'none' && parts.length < 60
          && parts.every((e) => { const r = e.getBoundingClientRect(); return !r.width || r.right <= card.left || r.left >= card.right || r.bottom <= card.top || r.top >= card.bottom; });
      });
    };
    const timer = setInterval(() => {
      if (overlay.parentNode !== home) { clearInterval(timer); return; } // 使用者自己關掉的
      if (reporting || document.hidden || !window.innerWidth || !window.innerHeight) return;
      bad = intact() ? 0 : bad + 1;
      if (bad < 2) return;
      const now = Date.now();
      raises = raises.filter((t) => now - t < 10000);
      const toastOnly = soft() && onlyToast();
      if (allowedHere || toastOnly || (soft() && raises.length < 3)) {
        if (!toastOnly) raises.push(now);
        if (allowedHere && raised++ > 20) { clearInterval(timer); return; }
        bad = -2; // 重新疊上去之後，等偵測更新
        if (overlay.isConnected && overlay.open) overlay.close();
        reopen(overlay);
        focusFirst(overlay);
        return;
      }
      clearInterval(timer);
      send({ type: 'overlayTampered' });
    }, 250);
    return () => bad <= 0 && seen();
  }

  let overlayShown = false;
  function showOverlay(v) {
    if (overlayShown) return;
    overlayShown = true;
    send({ type: 'countBlocked', kind: 'page' });
    const r = ui();
    const imp = v.impersonating;
    const top = v.reasons.filter((x) => x.weight > 0).slice(0, 4);
    const pays = Boolean(v.page && v.page.asks.length);
    const asks = pays ? v.page.asks.join('、') : v.page && v.page.creds.length ? v.page.creds.join('、') : '';
    const canTrust = !(v.noTrust || v.level === 'platform' || (v.match && v.level !== 'trusted'));
    const facts = el('dl', { class: 'facts' }, [
      imp ? el('dt', { text: '它自稱是' }) : null,
      imp ? el('dd', { text: imp.name }) : null,
      el('dt', { text: '但網址是' }),
      el('dd', { class: 'bad', text: v.registrable || v.displayHost }),
      imp ? el('dt', { text: '真的網址' }) : null,
      imp ? el('dd', { class: 'good', text: imp.domain || imp.hint || '' }) : null,
      asks ? el('dt', { text: '它要你給' }) : null,
      asks ? el('dd', { text: asks }) : null,
      v.registrable ? el('dt', { text: '開多久了' }) : null,
      v.registrable ? el('dd', {}, [ageNode(v)]) : null,
    ]);
    const close = () => { overlay.remove(); };
    let clear = () => true;
    const overlay = el('dialog', { class: 'overlay', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'oug-title', 'aria-describedby': 'oug-from oug-desc', 'data-oug': 'page-overlay' }, [
      el('div', { class: 'card' }, [
        fromLine(),
        el('div', { class: 'head' }, [
          el('h1', { id: 'oug-title', text: pays ? '先別付錢！這個網頁很可能是假的' : '先別填資料！這個網頁很可能是假的' }),
          el('p', { id: 'oug-desc', text: imp ? `它假裝是「${imp.name}」，其實是 ${v.registrable || v.displayHost}` : '什麼都不要填，按下面的按鈕離開。' }),
        ]),
        el('div', { class: 'body' }, [
          el('div', { class: 'btns' }, [
            el('button', { class: 'primary', 'data-oug': 'leave', text: '離開這個網頁', on: { click: async () => { const r = await send({ type: 'leave' }); if (!r) location.replace('about:blank'); } } }),
            imp && imp.url ? el('a', { class: 'btn official', href: imp.url, text: `到真的「${imp.name}」網站` }) : null,
          ]),
          rescueBlock(),
          channelsBlock(v.page && v.page.channels),
          el('details', { 'data-oug': 'why' }, [
            el('summary', { text: '為什麼說它是假的？' }),
            facts,
            el('ul', {}, top.map((x) => el('li', {}, [LAYER_NAME[x.layer] && x.layer !== 'url' && x.layer !== 'content' ? el('span', { class: 'tag', text: LAYER_NAME[x.layer] }) : null, x.text]))),
          ]),
          el('details', {}, [
            el('summary', { text: '通報這個網站，幫別人不要被騙' }),
            el('p', { text: '會打開政府的「網路詐騙通報查詢網」，幫你填好網址，並把這個網頁拍下來存在你的電腦。你自己按下送出，才會真的送出去。' }),
            el('button', { class: 'report', 'data-oug': 'report', text: '通報這個網站', on: { click: () => report(v) } }),
          ]),
          el('details', {}, [
            el('summary', { text: '我很確定這個網站沒問題' }),
            el('div', { class: 'minor' }, [
              el('button', {
                class: 'link', text: '這次先繼續（不建議）',
                on: { click: async () => { if (!clear()) return; allowedHere = true; await send({ type: 'allowHost', host: v.host }); close(); showBar(v, true); } },
              }),
              canTrust ? el('button', {
                class: 'link', text: '以後都不要再檢查這個網站（就算出現假的付款頁也不會警告）',
                on: { click: async () => { if (!clear()) return; const t = await send({ type: 'trustDomain', domain: v.registrable, url: location.href }); if (t && t.ok) { close(); toast(`好，以後不檢查 ${v.registrable} 了。想改回來：按瀏覽器右上角的盾牌圖示，再按「改回要檢查這個網站」。`); } } },
              }) : null,
              el('button', {
                class: 'link', text: '告訴開發者：擋錯了（會打開 GitHub，需要帳號，內容會公開）',
                on: { click: () => send({ type: 'openIssue', kind: 'false-positive', url: location.href }) },
              }),
            ]),
          ]),
          el('p', { class: 'tip', text: '不確定的話，打 165（警察的反詐騙電話，24 小時）問。' }),
        ]),
      ]),
    ]);
    r.appendChild(overlay);
    // 把焦點從網頁的輸入框移開，避免繼續打字
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    openModal(overlay);
    trapFocus(overlay, () => focusFirst(overlay)); // 按 Esc 不關閉，只回到「離開這個網頁」
    focusFirst(overlay);
    clear = watchOverlay(overlay);
  }

  /**
   * 按鈕是不是真的看得到：網頁可以蓋一張「領折價券」的假圖，讓人以為在按別的東西。
   * 滑鼠會穿過去的圖，一般方法看不出來，所以用瀏覽器內建的遮蓋偵測。
   */
  function clearlyVisible(target) {
    let seen = null;
    try {
      new IntersectionObserver((list) => { seen = list[list.length - 1].isVisible; }, { threshold: [0, 0.5, 1], trackVisibility: true, delay: 100 }).observe(target);
    } catch { /* 舊版瀏覽器沒有這個功能 */ }
    return () => seen !== false;
  }

  let barShown = false;
  let barKind = null; // 'plain'＝我們不認識這個網站；'warn'＝有可疑的地方
  function showBar(v, proceeded = false) {
    if (barShown) return;
    barShown = true;
    const r = ui();
    const reason = (v.reasons.find((x) => x.weight > 0) || v.reasons[0] || { text: '' }).text.replace(/[。.]?$/, '。');
    const site = v.registrable || v.displayHost;
    const page = v.page || {};
    const plainShop = !proceeded && v.plainShop; // 一般小店的結帳頁，見 src/lib/verdict.js
    const red = proceeded || v.level === 'danger'; // 使用者選了先繼續，或把全頁警告關掉了：語氣不能變輕
    barKind = plainShop ? 'plain' : 'warn';
    let visible = () => true, steady = () => true, keyAt = 0;
    // 一般小店的提醒放在最下面，不要蓋住店家的選單；有可疑的才放在最上面
    const bar = el('div', { class: 'bar' + (red ? ' red' : '') + (plainShop ? ' low' : ''), role: 'alert', 'data-oug': 'bar' }, [
      red ? shieldIcon('!', '#cf222e') : plainShop ? shieldIcon('?', '#b45309') : shieldIcon('!', '#b45309'),
      // 「關閉」放在最前面（畫面上還是在最右邊）：只用鍵盤的人第一個到的是它，網頁騙人「按 Tab 再按 Enter」也只會關掉提醒
      el('button', {
        class: 'x', text: '關閉', 'aria-label': '關閉提醒',
        on: { click: () => { clearBar(true); send({ type: 'dismissBanner', host: v.host, plain: plainShop }); } },
      }),
      el('div', { class: 'msg' }, red
        ? [el('b', { text: '官網守門員：這個網站很可能是詐騙。' }), '不要付錢、不要轉帳，也不要填任何資料。']
        : plainShop
          ? [el('b', { text: '官網守門員：我們不認識這個網站。' }), el('span', { class: 'long', text: '一般小店大多這樣，不代表是詐騙。自己找到的，確認過再付錢；從簡訊、LINE、廣告點進來的，先不要填卡號。' }), el('span', { class: 'short', text: '不代表是詐騙，付錢前先確認。' })]
          : [el('b', { text: '官網守門員：小心，這個網站有可疑的地方。' }), el('span', { class: 'long' }, [reason, ...(reason.includes(site) ? [] : ['現在的網站是 ', el('b', { text: site }), '。'])]), el('span', { class: 'short', text: '先不要付錢，也不要填資料。' })]),
      page.channels ? el('button', { class: 'outline', text: '真的要在哪裡繳？', on: { click: () => togglePanel(bar, channelsBlock(page.channels)) } }) : null,
      plainShop && !v.shared ? el('button', {
        class: 'outline', 'data-oug': 'known-shop', text: '我認得這個網站，不用再提醒',
        on: {
          click: async (e) => {
            if (!e.isTrusted || !visible() || !steady()) { toast('還沒有記住：剛才按鈕被蓋住或移動過。看清楚之後再按一次就好。'); return; }
            // 用鍵盤按的：再按一次才算，網頁可能叫人「按 Tab 再按 Enter」
            if (e.detail === 0 && !(keyAt && Date.now() - keyAt > 400 && Date.now() - keyAt < 15000)) { keyAt = Date.now(); toast('要記住這個網站，請再按一次 Enter。'); return; }
            const saved = await send({ type: 'knownShop', host: v.host });
            if (!saved || !saved.ok) { toast('還沒有記住。官網守門員剛更新過，請按 F5 重新整理這一頁，再按一次。'); return; }
            knownOk = true;
            clearBar(true);
            toast(`好，以後在 ${(saved && saved.host) || site} 付款不再提醒。想改回來：按瀏覽器右上角的盾牌圖示。`);
          },
        },
      }) : null,
      v.registrable ? el('button', {
        class: 'link', text: '這個網站開多久了？',
        on: { click: () => togglePanel(bar, el('div', {}, [el('b', { text: `${v.registrable}：` }), ageNode(v, (res) => { if (res.days <= 90) recheck(); })])) },
      }) : null,
      plainShop ? null : el('button', { class: 'link', text: '通報這個網站', on: { click: () => report(v) } }),
      plainShop ? el('button', { class: 'chip', 'data-oug': 'expand', text: '官網守門員：不認識這個網站，按這裡看', on: { click: () => { placer.keepOpen(); bar.classList.remove('mini'); } } }) : null,
    ]);
    r.appendChild(bar);
    const known = bar.querySelector('[data-oug="known-shop"]');
    if (known) visible = clearlyVisible(known);
    const placer = placeBar(bar, plainShop, known);
    steady = placer.steady;
  }

  let barBottom = 0; // 最下面那一列目前佔到的高度，讓說明文字不要疊在上面
  /**
   * 放在最下面的提醒：店家自己也常在最下面放「去付款」。讓到它上面去；捲到底、或正好壓到要填的格子時，縮成一顆小標籤。
   * 另外記住按鈕有沒有被移動過：網頁可以在人要按下去的那一刻，把「我認得這個網站」移到滑鼠底下。
   */
  function placeBar(bar, low, button) {
    const born = Date.now();
    let offset = 0, autoMini = true, spot = '', movedAt = born;
    const under = (e) => e !== root.host && e.closest && e.closest('button, a[href], input, select, textarea, label, [role="button"], [onclick]');
    const inTheWay = () => {
      const r = bar.getBoundingClientRect(), page = document.scrollingElement || document.documentElement;
      const more = page.scrollHeight - window.innerHeight - page.scrollTop > r.height + 8;
      const pinned = (e) => { for (let a = e; a && a !== document.body; a = a.parentElement) if (getComputedStyle(a).position === 'fixed' && a.getBoundingClientRect().height > window.innerHeight * 0.5) return true; return false; };
      for (const y of [0.15, 0.5, 0.85]) for (let x = r.left + 20; x < r.right; x += 60) if (document.elementsFromPoint(x, r.top + r.height * y).some((e) => under(e) && (!more || pinned(e)))) return true;
      return false;
    };
    const clash = () => { const r = bar.getBoundingClientRect(); for (const y of [0.1, 0.5, 0.9]) for (let x = r.left + 4; x < r.right; x += 24) if (document.elementsFromPoint(x, r.top + r.height * y).some(under)) return true; return false; };
    const dodge = () => { // 縮小後還是壓到按鈕：先換到右邊，右邊也壓到就先藏起來（付款前還是會問）
      bar.style.left = ''; bar.style.right = ''; bar.style.visibility = '';
      if (!clash()) return;
      bar.style.left = 'auto'; bar.style.right = '8px';
      if (clash()) bar.style.visibility = 'hidden';
    };
    const ownBottomBar = () => { // 店家固定在最下面的付款列有多高
      const w = window.innerWidth, h = window.innerHeight;
      let top = h;
      for (const x of [0.1, 0.5, 0.9]) for (const e of document.elementsFromPoint(w * x, h - 3)) {
        for (let a = e === root.host ? null : e; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
          if (!/fixed|sticky/.test(getComputedStyle(a).position)) continue;
          const r = a.getBoundingClientRect();
          if (r.height > 0 && r.height <= h * 0.3 && r.width > w * 0.3 && r.bottom >= h - 4) top = Math.min(top, r.top);
          break;
        }
      }
      return Math.max(0, Math.round(h - top));
    };
    const tick = () => {
      if (!bar.isConnected || document.hidden) return;
      if (low) {
        const next = ownBottomBar();
        if (next !== offset) { offset = next; bar.style.bottom = next ? `${next / (bar.currentCSSZoom || 1)}px` : ''; } // 網頁自己設了縮放：要換算回來
        if (autoMini && !panel && Date.now() - born > 3000 && inTheWay()) bar.classList.add('mini');
        if (bar.classList.contains('mini')) dodge();
        barBottom = offset + bar.offsetHeight;
      }
      if (!button) return;
      const r = button.getBoundingClientRect();
      const now = [r.left, r.top, r.width, r.height].map(Math.round).join();
      if (now !== spot) { spot = now; movedAt = Date.now(); }
    };
    const timer = setInterval(() => { if (bar.parentNode) tick(); else { clearInterval(timer); barBottom = 0; } }, 300);
    tick();
    return {
      keepOpen: () => {
        autoMini = false;
        bar.style.left = ''; bar.style.right = ''; bar.style.visibility = '';
        const back = (e) => { if (e.target === root.host || !bar.isConnected) return; window.removeEventListener('pointerdown', back, true); window.removeEventListener('wheel', back, true); autoMini = true; };
        setTimeout(() => { window.addEventListener('pointerdown', back, true); window.addEventListener('wheel', back, true); }, 0);
      },
      steady: () => {
        const before = spot;
        tick();
        const r = bar.getBoundingClientRect();
        const home = Math.abs(r.left) < 2 && Math.abs(r.width - document.documentElement.clientWidth) < 40 && (!low || Math.abs(r.bottom - (window.innerHeight - offset)) < 4);
        return before === spot && Date.now() - movedAt >= 700 && home;
      },
    };
  }

  let panel = null;
  function togglePanel(bar, content) {
    if (panel) { panel.remove(); panel = null; return; }
    if (!content) return;
    // 放在提示列裡面，不另外浮在上面：畫面放大時才不會蓋住按鈕
    panel = el('div', { class: 'panel' }, [content]);
    bar.appendChild(panel);
  }

  /** keep＝使用者自己關掉的，同一頁不要再跳出來 */
  function clearBar(keep = false) {
    barShown = keep;
    if (!keep) barKind = null; // 關掉的是「不認識這個網站」：之後查到可疑的地方，還是要再提醒
    if (root) root.querySelectorAll('.bar, .panel').forEach((x) => x.remove());
    panel = null;
  }

  // 查到網站很新之後重新判斷（可能升級成危險）
  function recheck() {
    clearBar();
    check();
  }

  function toast(message, ms = 9000) {
    const r = ui();
    const t = el('div', { class: 'toast', role: 'status', text: message });
    if (barBottom) t.style.bottom = `${barBottom + 16}px`;
    (r.querySelector('dialog[open] .card') || r).appendChild(t); // 警告打開時放在警告卡片裡面：浮在上面會被當成有東西蓋住警告
    setTimeout(() => t.remove(), ms);
  }

  // ───────── 送出前最後一道關卡：不在官方清單的網站，送出卡號（或可疑網站送出驗證碼）前先確認一次 ─────────
  let lastVerdict = null;
  let submitOk = null; // 使用者在這一頁按過「繼續送出」：'plain'＝當時只是不認識；'all'＝已經看到可疑的理由還是要送
  let knownOk = false; // 背景說這個網站不用再問（認得的店，或這次瀏覽確認過）；每次檢查都會更新，可能變回 false
  const isMild = (v) => Boolean(v && (v.plainShop || v.level === 'unknown'));
  let guardOpen = false;
  let bypass = false;
  const SUBMIT_WORDS = /送出|確認|確定|下一步|付款|繳費|繳納|支付|結帳|提交|立即|驗證|領取|申請|申領|登記|登錄|登入|補登|入帳|查詢|開始|下一頁|儲存|報名|完成|submit|pay|confirm|next|continue|verify|send|proceed|checkout|次へ|支払|送信/i;

  function guardKind() {
    if (!deepCheck || !lastVerdict || bypass) return null;
    // 網頁可能先給人看普通的結帳頁，再換成要驗證碼的詐騙表單：溫和情況下的確認，變可疑之後不算數
    if (knownOk || submitOk === 'all' || (submitOk === 'plain' && isMild(lastVerdict))) return null;
    // 剛填完就按送出：先把還沒看的欄位看完
    for (const t of typedEls) noteTyped(t, typed, lastFields);
    if (['official', 'gov', 'trusted', 'skip', 'invalid'].includes(lastVerdict.level)) return null;
    if (typed.card) return 'card';
    const doubtful = ['caution', 'danger', 'platform'].includes(lastVerdict.level);
    if (typed.otp && doubtful) return 'otp';
    // 身分證、健保卡號、入帳帳號：政府發錢的假登記頁要的就是這幾樣
    const personal = ['idNumber', 'nhiCard', 'payoutAccount'].filter((k) => typed[k]).length;
    const handout = Boolean(lastVerdict.page && lastVerdict.page.handout);
    if (personal && (doubtful || handout)) return 'identity';
    // 診所掛號會同時要身分證和健保卡號：有「入帳帳號」再加上身分資料才問；.com.tw／.org.tw 要公司、機構才能申請，不打擾
    if (typed.payoutAccount && personal >= 2 && !/\.(com|org|net)\.tw$/.test(lastVerdict.registrable || '')) return 'identity';
    return null;
  }
  const personalNames = () => [typed.idNumber && '身分證字號', typed.nhiCard && '健保卡號', typed.payoutAccount && '銀行帳號'].filter(Boolean).join('、');

  function submitTarget(t) {
    if (!(t instanceof Element)) return null;
    const b = t.closest('button, input[type="submit"], input[type="button"], input[type="image"], [role="button"], a');
    if (b && b.tagName === 'BUTTON' && (b.type || 'submit') === 'submit' && b.form) return b;
    if (b && b.tagName === 'INPUT' && /^(submit|image)$/i.test(b.type)) return b;
    const node = b || t;
    const label = String(node.innerText || node.value || node.getAttribute('aria-label') || '').trim();
    return label && label.length <= 30 && SUBMIT_WORDS.test(label) ? node : null;
  }

  function showSubmitGuard(kind, proceed) {
    if (guardOpen) return;
    guardOpen = true;
    const v = lastVerdict;
    const r = ui();
    const what = kind === 'otp' ? '簡訊驗證碼' : kind === 'identity' ? personalNames() : '信用卡卡號';
    const bad = v.level === 'danger' || v.level === 'caution';
    const doubt = bad && !v.plainShop; // 真的有可疑線索；一般小店只是「不認識」，語氣要平
    const status = v.level === 'danger' ? '很可能是詐騙' : doubt ? '有可疑的地方' : v.level === 'platform' ? '這一頁誰都能做，不是官方網頁' : '我們不認識，不代表是詐騙';
    const imp = v.impersonating;
    const from = document.activeElement;
    let clear = () => true;
    const close = () => { overlay.remove(); guardOpen = false; };
    const cancel = () => { close(); if (from && from.focus) from.focus({ preventScroll: true }); };
    // 停車費、罰單、補助這些話題，只有在頁面真的像是在收這些錢時才提
    const feeLike = doubt || v.level === 'platform' || Boolean(v.page && (v.page.channels || v.page.handout)) || kind === 'otp';
    const where = v.registrable || v.displayHost;
    const overlay = el('dialog', { class: 'overlay', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'oug-ask', 'aria-describedby': 'oug-from oug-ask-to', 'data-oug': 'submit-guard' }, [
      el('div', { class: 'card' }, [
        fromLine(),
        el('div', { class: 'head ' + (v.level === 'danger' ? '' : doubt ? 'amber' : 'dark') }, [
          el('h1', { id: 'oug-ask', text: `等一下，${what}還沒送出去` }),
          el('p', { class: 'extra', text: '假網頁可以做得跟真的一模一樣，送出前先看一眼網址。' }),
        ]),
        el('div', { class: 'body' }, [
          el('p', { class: 'ask' + (doubt ? ' bad' : ''), id: 'oug-ask-to' }, [`你要把${what}交給 `, el('b', { text: where }), `（${status}）。`]),
          imp ? el('p', { class: 'ask' }, [`它自稱是「${imp.name}」`, imp.domain ? '，但真的網址是 ' : '。', imp.domain ? el('b', { text: imp.domain }) : null, imp.domain ? '。' : null]) : null,
          el('ul', {}, [
            el('li', { text: '你是從簡訊、LINE、Email 或廣告點進來的嗎？是的話，不要送出。' }),
            feeLike ? el('li', { text: kind === 'identity' || (v.page && v.page.handout)
              ? '政府發錢的登記網站，網址一定以 .gov.tw 結尾（臺北市是 .gov.taipei）。政府不會用簡訊、LINE 傳登記連結給你。'
              : '停車費、罰單、補運費、退稅、補助，都不會傳連結叫你刷卡或輸入驗證碼。' }) : null,
            ...(doubt ? (v.reasons || []).filter((x) => x.weight > 0).slice(0, 2).map((x) => el('li', { text: x.text })) : []),
          ]),
          el('div', { class: 'btns keep' }, [
            el('button', { class: 'primary', 'data-oug': 'cancel-submit', text: '先不要送出', on: { click: cancel } }),
            imp && imp.url ? el('a', { class: 'btn official', href: imp.url, text: `到真的「${imp.name}」網站` }) : null,
            el('button', {
              class: doubt ? 'link' : 'outline', 'data-oug': 'confirm-submit', text: doubt ? `我確認過網址沒問題，還是要送出${what}` : `這是我自己找到的網站，繼續送出`,
              on: { click: async () => { if (!clear()) return; const plain = isMild(v); submitOk = plain ? 'plain' : 'all'; close(); await send({ type: 'submitConfirmed', host: v.host, plain }); proceed(); } },
            }),
          ]),
          channelsBlock(v.page && v.page.channels),
          doubt ? rescueBlock() : null,
          el('details', {}, [
            el('summary', { text: '還是不確定？' }),
            el('dl', { class: 'facts' }, [v.registrable ? el('dt', { text: '這個網站開多久了' }) : null, v.registrable ? el('dd', {}, [ageNode(v)]) : null]),
            el('p', { text: '詐騙網站常常才開幾天。也可以打 165（警察的反詐騙電話，24 小時）問。' }),
          ]),
        ]),
      ]),
    ]);
    r.appendChild(overlay);
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    openModal(overlay);
    trapFocus(overlay, cancel); // 按 Esc 等於「先不要送出」
    focusFirst(overlay);
    clear = watchOverlay(overlay, { soft: () => isMild(v) });
  }

  function fromOurUi(e) {
    return e.composedPath().some((n) => ownHosts.has(n));
  }

  early.on('click', (e) => {
    const kind = guardKind();
    if (!kind || fromOurUi(e)) return;
    const target = submitTarget(e.composedPath()[0]);
    if (!target) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    showSubmitGuard(kind, () => {
      bypass = true;
      try { target.click(); } finally { bypass = false; }
    });
  });

  early.on('submit', (e) => {
    const kind = guardKind();
    const form = e.target;
    if (!kind || !(form instanceof HTMLFormElement)) return;
    const submitter = e.submitter;
    e.preventDefault();
    e.stopImmediatePropagation();
    showSubmitGuard(kind, () => {
      bypass = true;
      try {
        if (form.requestSubmit) form.requestSubmit(submitter && submitter.form === form ? submitter : undefined);
        else HTMLFormElement.prototype.submit.call(form);
      } catch {
        HTMLFormElement.prototype.submit.call(form);
      } finally { bypass = false; }
    });
  });

  // page-watch.js（網頁環境）回報：剛輸入的卡號被傳出去了
  early.on('message', (d) => {
    if (d.__oug !== 'exfil' || typeof d.host !== 'string') return;
    const next = { host: d.host.slice(0, 253), kind: d.kind === 'otp' ? 'otp' : 'card', beforeSubmit: d.beforeSubmit === true };
    // 保留最嚴重的一筆：送出前外傳 > 外傳到別的網站
    if (exfilLive && exfilLive.beforeSubmit && !next.beforeSubmit) return;
    exfilLive = next;
    if (deepCheck && !overlayShown) check();
  });

  // ───────── 檢查流程 ─────────
  let settings = { markLinks: true, pageGuard: true, showBanner: true };
  let deepCheck = true; // 官方網站不分析網頁內容（效能與隱私）
  let checking = false, pending = false, checks = 0, lastKey = '';
  // 前 25 次隨到隨查，之後最快 3 秒一次：不能有「查滿就不再查」的上限，不然網頁故意先動 25 次再換成假付款頁就沒人管
  const FREE_CHECKS = 25, SLOW_GAP = 3000;
  let lastCheckAt = 0, laterTimer = null;
  let startedAt = Date.now();
  // 文字和連結也算進去：很多詐騙頁先顯示「載入中」，之後才放上轉帳帳號或 APK。數字拿掉，倒數計時不算變動
  const pageKey = () => `${document.title}|${Math.round(((document.body && document.body.innerText) || '').replace(/[\d\s:：]/g, '').length / 20)}|${document.querySelectorAll('a[href]').length}`;
  const keyOf = (fields) => JSON.stringify([fields, typed]);
  let lastPage = '', lastFields = null, textChecks = 0;

  async function check() {
    if (!deepCheck || overlayShown) return;
    if (checking) { pending = true; return; }
    const wait = checks < FREE_CHECKS ? 0 : lastCheckAt + SLOW_GAP - Date.now();
    if (wait > 0) {
      if (!laterTimer) laterTimer = setTimeout(() => { laterTimer = null; check(); }, wait);
      return;
    }
    checking = true;
    lastCheckAt = Date.now();
    try {
      const signals = collectSignals();
      lastKey = keyOf(signals.fields);
      lastPage = pageKey();
      lastFields = signals.fields;
      const res = await send({ type: 'pageCheck', signals });
      checks++;
      if (!res || !res.verdict || !deepCheck) return; // 等結果的時候，使用者可能剛按了「以後不再檢查」
      settings = res.settings;
      const { verdict: v, allowed, dismissed } = res;
      lastVerdict = v;
      allowedHere = Boolean(allowed);
      knownOk = Boolean(res.submitOk);
      // 先前說「我們不認識這個網站，不代表是詐騙」，後來查到可疑的地方：那句話要收回，換成真正的提醒
      if (barKind === 'plain' && !v.plainShop && ['caution', 'danger'].includes(v.level)) clearBar();
      // 要你付款或輸入密碼的網頁，再比對網站圖示與 Logo 是不是抄官網的
      if (!logoChecked && v.page && (v.page.asks.length || v.page.creds.length) && v.level !== 'danger') checkLogos();
      if (res.aiEligible && !aiAsked) askAi();
      if (allowed) {
        if (v.level === 'danger') showBar(v, true);
      } else if (v.level === 'danger' && settings.pageGuard) {
        showOverlay(v);
      } else if ((v.level === 'caution' || v.level === 'danger') && settings.showBanner && !dismissed) {
        // 只因後綴之類的弱線索被判可疑時，只亮工具列徽章、不打擾；有冒名、要付款或分數較高才顯示提示列
        const asksSomething = v.page && (v.page.asks.length || v.page.creds.length);
        if (asksSomething || v.impersonating || v.score >= 45 || v.level === 'danger') showBar(v);
      }
    } finally {
      checking = false;
      if (pending) { pending = false; setTimeout(check, 300); }
    }
  }

  // 網頁內容變動時（例如按下「繳費」後才出現信用卡欄位）重新檢查。
  // 欄位只在前 2 分鐘自動監看，之後改由「點進輸入框」「打字」觸發；可疑連結監看 10 分鐘。避免拖慢網頁。
  let moTimer = null, moFirst = 0;
  const mo = new MutationObserver(() => {
    // 網頁一直在動（倒數計時、跑馬燈）也最多等 3 秒，不然永遠輪不到檢查
    if (!moFirst) moFirst = Date.now();
    clearTimeout(moTimer);
    moTimer = setTimeout(() => {
      moFirst = 0;
      const elapsed = Date.now() - startedAt;
      if (elapsed > 600000) return;
      if (deepCheck && !overlayShown && elapsed < 120000) {
        if (keyOf(detectFields()) !== lastKey) check();
        // 只有文字變動的，最多重查 8 次，留額度給欄位變動
        else if (textChecks < 8 && pageKey() !== lastPage) { textChecks++; check(); }
      }
      if (deepCheck && !overlayShown && elapsed < 120000) scanQr();
      if (settings.markLinks) { scanLinks(); scanHidden(); }
    }, Math.max(0, Math.min(1200, 3000 - (Date.now() - moFirst))));
  });

  // 正要在輸入框打字時，再確認一次
  early.on('focusin', (e) => {
    if (!e.isTrusted || !deepCheck || overlayShown || !(e.target instanceof HTMLInputElement)) return;
    if (keyOf(detectFields()) !== lastKey) check();
  });

  // 打字時：內容通過信用卡號或身分證字號的檢查碼，就算欄位沒有標示也立刻重新判斷
  // （警告畫面出現後也繼續記，網頁萬一藏掉警告，送出前那一關還在）
  let typeTimer = null;
  const typedEls = new Set();
  function noteAllTyped() {
    clearTimeout(typeTimer);
    const changed = [...typedEls].map((t) => noteTyped(t, typed, lastFields)).some(Boolean);
    typedEls.clear();
    if (changed) check();
  }
  early.on('input', (e) => {
    const t = e.composedPath()[0];
    if (!deepCheck || !(t instanceof HTMLInputElement) || t.type === 'password') return;
    typedEls.add(t); // 自動填入會一次改很多欄，每一欄都要看，不能只看最後一欄
    clearTimeout(typeTimer);
    typeTimer = setTimeout(noteAllTyped, 250);
  });

  // 內嵌框架（frame.js）裡的欄位有變動時，背景會請主頁面重新判斷
  // 工具列視窗：ping＝這一頁有沒有在保護；stop／resume＝使用者改了「不要檢查」，不用重新整理（填到一半的資料才不會不見）
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (!msg) return;
    if (msg.type === 'recheck') { if (deepCheck && !overlayShown) check(); return; }
    if (msg.type === 'ping') { reply({ ok: true }); return; }
    if (msg.type === 'stop') {
      deepCheck = false;
      lastVerdict = null;
      clearBar();
      if (root) root.querySelectorAll('dialog').forEach((x) => x.remove());
      overlayShown = false;
      guardOpen = false;
      reply({ ok: true });
      return;
    }
    if (msg.type === 'resume') {
      deepCheck = true;
      submitOk = null;
      clearBar();
      check();
      scanQr();
      reply({ ok: true });
    }
  });

  // 網頁用 document.write() 把自己整頁換掉（例如先給人看普通頁面，檢查完再換成假付款頁）：當成剛打開的網頁重新檢查
  early.onRewrite(() => {
    if (!started) { start(); return; }
    startedAt = Date.now();
    checks = 0; textChecks = 0; lastKey = ''; lastPage = ''; lastFields = null;
    if (submitOk || knownOk) Object.assign(typed, newTyped()); // 已經確認送出過：換上來的是「轉往付款」這類頁面，重新算
    submitOk = null;
    logoChecked = false; aiAsked = false;
    if (root) {
      root.querySelectorAll('[data-oug="submit-guard"]').forEach((x) => x.remove()); // 問的是舊表單
      guardOpen = false;
      watchHost();
      keepHost();
    }
    clearBar();
    if (deepCheck) { check(); scanQr(); }
    if (settings.markLinks) { scanLinks(); scanHidden(); }
  });

  // ───────── 可疑連結標示 ─────────
  const seen = new WeakSet();
  const URL_TEXT = /^(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:[\/?#]\S*)?$/i;
  async function scanLinks() {
    const anchors = [...document.querySelectorAll('a[href]')].filter((a) => !seen.has(a)).slice(0, 600);
    if (!anchors.length) return;
    const hosts = new Set();
    const pairs = [], pairAnchors = [];
    for (const a of anchors) {
      seen.add(a);
      let u;
      try { u = new URL(a.href); } catch { continue; }
      if (!/^https?:$/.test(u.protocol) || u.hostname === location.hostname) continue;
      hosts.add(u.hostname);
      const shown = (a.textContent || '').trim();
      const m = shown.length < 120 && shown.match(URL_TEXT);
      if (m && m[1].toLowerCase() !== u.hostname) { pairs.push([m[1].toLowerCase(), u.hostname]); pairAnchors.push(a); }
    }
    if (!hosts.size) return;
    const res = await send({ type: 'scanLinks', hosts: [...hosts], pairs });
    if (!res) return;
    for (const a of anchors) {
      let h;
      try { h = new URL(a.href).hostname; } catch { continue; }
      const hit = res.levels[h];
      if (hit) {
        a.setAttribute('data-oug-level', hit.level);
        a.title = `⚠ 官網守門員：${hit.reason}${a.title ? '\n' + a.title : ''}`;
      }
    }
    for (const mm of res.mismatches) {
      const a = pairAnchors[mm.index];
      if (!a) continue;
      a.setAttribute('data-oug-level', 'caution');
      a.title = `⚠ 官網守門員：連結文字顯示「${mm.shown}」，實際卻連到「${mm.actual}」`;
    }
  }

  // ───────── 看不到的連結：按鈕、表單、自動跳轉、網頁程式裡藏的網址 ─────────
  // 詐騙網頁常不顯示網址，按下按鈕才用 JavaScript 跳轉。這裡先把「會被帶去哪裡」找出來檢查；
  // 找不到的（網址被拆開再組合）在真正連線時仍會被 background.js 攔截。
  const hiddenSeen = new WeakSet();
  const hiddenWarned = new Set();
  const HIDDEN_SEL = '[onclick], [onmousedown], [ontouchstart], [data-href], [data-url], [data-link], [formaction], form[action], area[href], meta[http-equiv="refresh" i], iframe[src], frame[src], embed[src], object[data]';
  /** 整份文件加上開放式 shadow DOM（元件化網頁把按鈕包在裡面，一般的查詢找不到） */
  function scanRoots() {
    const out = [document];
    if (!deepCheck) return out;
    let n = 0;
    const walk = (root) => {
      for (const e of root.querySelectorAll('*')) {
        if (++n > 8000) return;
        if (e.shadowRoot) { out.push(e.shadowRoot); walk(e.shadowRoot); }
      }
    };
    walk(document);
    return out;
  }
  /** 找到通往仿冒網址的跳轉：提醒使用者，並記到這個分頁的判斷結果（weak＝只是出現在伺服器回傳的資料裡，不跳提醒） */
  function reportHidden(found) {
    const fresh = found.filter((f) => !hiddenWarned.has(f.host));
    if (!fresh.length) return;
    for (const f of fresh) {
      hiddenWarned.add(f.host);
      if (!f.weak) toast(`這個網頁的按鈕或程式會把你帶到「${f.host}」。\n${f.reason}\n點下去時官網守門員會攔下來。`, 12000);
    }
    send({ type: 'hiddenDanger', items: fresh });
  }
  // 網頁程式執行時解出或取得的網址（src/page-links.js 在網頁環境裡觀察，只回報網域）
  const revealQueue = new Map(); // 網域 → 來源（code／data）
  let revealTimer = null;
  early.on('message', (d) => {
    if (d.__oug !== 'reveal' || !Array.isArray(d.items) || !deepCheck) return;
    for (const it of d.items.slice(0, 100)) {
      if (!it || typeof it.host !== 'string' || it.host.length > 255 || hiddenWarned.has(it.host)) continue;
      if (revealQueue.get(it.host) !== 'code') revealQueue.set(it.host, it.src === 'code' ? 'code' : 'data');
    }
    clearTimeout(revealTimer);
    revealTimer = setTimeout(async () => {
      const batch = new Map(revealQueue);
      revealQueue.clear();
      if (!batch.size) return;
      const res = await send({ type: 'scanLinks', hosts: [...batch.keys()], pairs: [] });
      if (!res) return;
      reportHidden([...batch].filter(([host]) => res.levels[host] && res.levels[host].level === 'danger')
        .map(([host, src]) => ({ host, reason: res.levels[host].reason, weak: src !== 'code' })));
    }, 600);
  });

  async function scanHidden() {
    const lib = globalThis.OUG_hiddenLinks;
    if (!lib) return;
    const byHost = new Map(); // 網域 → 會帶你過去的元素（來自網頁程式或自動跳轉的沒有對應元素）
    const add = (url, source) => {
      let u;
      try { u = new URL(url, location.href); } catch { return; }
      if (!/^https?:$/.test(u.protocol) || u.hostname === location.hostname) return;
      if (!byHost.has(u.hostname)) byHost.set(u.hostname, []);
      if (source) byHost.get(u.hostname).push(source);
    };
    const roots = scanRoots();
    for (const e of roots.flatMap((r) => [...r.querySelectorAll(HIDDEN_SEL)]).filter((x) => !hiddenSeen.has(x)).slice(0, 300)) {
      hiddenSeen.add(e);
      // 內嵌框架、嵌入物件：整塊畫面其實來自別的網站
      if (/^(IFRAME|FRAME|EMBED)$/.test(e.tagName)) { add(e.getAttribute('src'), e); continue; }
      if (e.tagName === 'OBJECT') { add(e.getAttribute('data'), e); continue; }
      if (e.tagName === 'META') {
        const m = /url\s*=\s*['"]?([^'"\s;]+)/i.exec(e.getAttribute('content') || '');
        if (m) add(m[1], null);
        continue;
      }
      if (e.tagName === 'FORM') add(e.getAttribute('action'), e);
      if (e.tagName === 'AREA') add(e.getAttribute('href'), e);
      for (const attr of ['onclick', 'onmousedown', 'ontouchstart']) {
        const code = e.getAttribute(attr);
        if (code) for (const url of [...lib.urlsIn(code), ...lib.navUrls(code)]) add(url, e);
      }
      for (const attr of ['data-href', 'data-url', 'data-link', 'formaction']) {
        const v = e.getAttribute(attr);
        if (v) add(v, e);
      }
    }
    // 網頁內嵌的程式：官方網站只看跳轉指令；其他網站整段程式碼裡的網址都找（含拆字、base64、跳脫字元等藏法）
    let budget = 600000; // 最多讀這麼多字元的網頁程式
    for (const sc of roots.flatMap((r) => [...r.querySelectorAll('script:not([src])')])) {
      if (hiddenSeen.has(sc)) continue;
      hiddenSeen.add(sc);
      const code = sc.textContent || '';
      if (!code || code.length > budget) continue;
      budget -= code.length;
      for (const url of deepCheck ? lib.deepUrls(code) : lib.navUrls(code)) add(url, null);
    }
    // 外部載入的 .js 檔：內容指令碼讀不到別的網站的檔案內容，交給背景程式下載後掃描（不帶 Cookie）
    const external = deepCheck
      ? [...document.querySelectorAll('script[src]')].filter((sc) => !hiddenSeen.has(sc)).slice(0, 15).map((sc) => { hiddenSeen.add(sc); return sc.src; }).filter((u) => /^https?:/i.test(u))
      : [];
    const deep = external.length ? await send({ type: 'scanScripts', urls: external, pageHost: location.hostname }) : null;
    const levels = {};
    if (byHost.size) Object.assign(levels, ((await send({ type: 'scanLinks', hosts: [...byHost.keys()], pairs: [] })) || {}).levels);
    if (deep && deep.levels) for (const [host, hit] of Object.entries(deep.levels)) { levels[host] = hit; if (!byHost.has(host)) byHost.set(host, []); }
    const found = [];
    for (const [host, sources] of byHost) {
      const hit = levels[host];
      if (!hit) continue;
      for (const e of sources) {
        e.setAttribute('data-oug-level', hit.level);
        e.title = `⚠ 官網守門員：${/^(IFRAME|FRAME|EMBED|OBJECT)$/.test(e.tagName) ? '這一塊內容來自' : '按下去會連到'} ${host}。${hit.reason}`;
      }
      if (hit.level === 'danger') found.push({ host, reason: hit.reason });
    }
    reportHidden(found);
  }

  // ───────── 網頁信箱、簡訊與通訊軟體網頁版：檢查寄件人、內文與連結 ─────────
  // 各網站的版面對應寫在 src/adapters/message-sites.js（一個網站一筆設定）
  const findMessageSite = globalThis.OUG_findMessageSite || (() => null);
  const outermost = globalThis.OUG_outermost || ((els) => els);
  const messageSite = findMessageSite(location.hostname, location.pathname);
  // 網域符合任一轉接設定就持續觀察畫面變化（facebook.com 要等使用者點進 /messages/ 才算）
  const messageHost = (globalThis.OUG_MESSAGE_SITES || []).some((s) => s.host.test(location.hostname));
  const mailClient = messageSite && messageSite.kind === 'mail' ? messageSite : null;
  const chatClient = () => {
    // 單頁應用程式換頁時路徑會變（facebook.com → /messages/），每次重新判斷
    const s = findMessageSite(location.hostname, location.pathname);
    return s && s.kind === 'chat' ? s : null;
  };
  const mailSeen = new WeakMap();

  /** 同一則訊息的代碼：關掉過的不再跳出來（只存代碼，不存內容） */
  function messageKey(text) {
    let a = 5381, b = 52711;
    for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = ((a * 33) ^ c) >>> 0; b = ((b * 31) + c) >>> 0; }
    return a.toString(36) + b.toString(36);
  }

  function mailBanner(body, r, { chat = false, key = '' } = {}) {
    const what = chat ? '這則訊息' : '這封信';
    const host = document.createElement(chat ? 'official-url-guard-chat' : 'official-url-guard-mail');
    ownHosts.add(host);
    host.setAttribute('data-level', r.overall);
    host.lang = 'zh-Hant-TW';
    host.style.cssText = chat
      ? 'display:block;position:fixed;top:12px;right:12px;z-index:2147483646;width:min(380px,calc(100vw - 24px));max-height:calc(100vh - 24px);overflow:auto;box-shadow:0 6px 24px rgba(0,0,0,.25);border-radius:10px;'
      : 'display:block;margin:0 0 12px;';
    const root = host.attachShadow({ mode: 'open' });
    const danger = r.overall === 'danger';
    const reasons = [];
    if (r.worst) reasons.push(...r.worst.reasons.filter((x) => x.weight > 0).map((x) => x.text));
    reasons.push(...r.messageNotes);
    const imp = r.worst && r.worst.impersonating;
    root.innerHTML = `<style>
      .box{font-family:"PingFang TC","Noto Sans TC","Microsoft JhengHei",system-ui,sans-serif;border-radius:10px;padding:12px 14px;font-size:16px;line-height:1.55;
        border:2px solid ${danger ? '#cf222e' : '#d97706'};background:${danger ? '#ffebe9' : '#fff4d6'};color:#1f2328}
      .top{display:flex;gap:8px;align-items:flex-start;justify-content:space-between${chat ? `;position:sticky;top:0;background:${danger ? '#ffebe9' : '#fff4d6'}` : ''}} .x{flex:none;background:#fff;color:#1f2328;border:1px solid #6e7781;padding:4px 12px!important}
      b.t{font-size:18px;display:block;margin-bottom:4px} ul{margin:4px 0 8px;padding-left:20px} li{margin:2px 0}
      .row{display:flex;gap:8px;flex-wrap:wrap} button,a.btn{font:inherit;font-size:15px;font-weight:700;border-radius:8px;padding:8px 12px;cursor:pointer;text-decoration:none} button:focus-visible,a:focus-visible{outline:3px solid #0969da;outline-offset:2px}
      .rep{background:#fff;color:#cf222e;border:2px solid #cf222e} .ok{background:#1a7f37;color:#fff;border:0} .fp{background:transparent;border:0;color:#57606a;text-decoration:underline;font-weight:400}
    </style><div class="box" role="alert"><div class="top"><b class="t"></b><button class="x" type="button">關閉</button></div><ul></ul><div class="row"></div></div>`;
    root.querySelector('.x').addEventListener('click', () => { host.remove(); if (key) send({ type: 'dismissMessage', key }); });
    root.querySelector('.t').textContent = danger ? `⚠ 官網守門員：${what}很可能是詐騙，不要點連結，也不要回覆` : r.fromKnownShop ? '官網守門員：先確認這是不是你自己下的訂單，再付錢' : `⚠ 官網守門員：${what}有可疑的地方，先不要照做`;
    const ul = root.querySelector('ul');
    for (const t of [...new Set(reasons)].slice(0, 3)) { const li = document.createElement('li'); li.textContent = t; ul.appendChild(li); }
    const row = root.querySelector('.row');
    if (imp && imp.url) { const a = document.createElement('a'); a.className = 'btn ok'; a.href = imp.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = `到真的「${imp.name}」網站查`; row.appendChild(a); }
    // 正確的繳費／查詢管道（例如通行費 → 遠通電收官網）
    const ch = r.worst && r.worst.channels;
    const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
    const chLink = ch && ch.items.find((it) => it.url && !(imp && imp.url && hostOf(it.url) === hostOf(imp.url))); // 同一個網站不要放兩個按鈕
    if (chLink) { const a = document.createElement('a'); a.className = 'btn ok'; a.href = chLink.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = `正確管道：${chLink.name}`; row.appendChild(a); }
    if (r.worst) {
      const b = document.createElement('button'); b.className = danger ? 'rep' : 'fp'; b.textContent = '通報這個網址'; b.title = '會打開政府的通報網站，幫你填好網址。你自己按送出才會送出去。';
      b.addEventListener('click', async () => {
        // 截圖存證：把整封信或整段對話（含寄件人）截下來，警告框先藏起來
        host.style.visibility = 'hidden';
        await frame();
        let res;
        try { res = await send({ type: 'prepareReport', url: r.worst.url, title: document.title, capture: true }); } finally { host.style.visibility = ''; }
        if (res && res.text) { try { await navigator.clipboard.writeText(res.text); } catch { /* 忽略 */ } }
        if (res && res.screenshot) toast(`已經把畫面拍下來存在「下載」資料夾（${res.screenshot}）。`);
      });
      row.appendChild(b);
      const fp = document.createElement('button'); fp.className = 'fp'; fp.textContent = `${what}沒問題？告訴開發者`; fp.title = '會打開 GitHub 的回報頁，需要帳號，內容會公開。';
      fp.addEventListener('click', () => send({ type: 'openIssue', kind: 'false-positive', url: r.worst.url }));
      row.appendChild(fp);
    }
    if (chat) {
      // 浮動警告：不插進對話內容裡（通訊軟體的畫面由它自己的程式管理，插入元素可能被移除或弄亂版面）
      for (const old of document.querySelectorAll('official-url-guard-chat')) old.remove();
      document.documentElement.appendChild(host);
    } else {
      body.parentElement.insertBefore(host, body);
    }
    // 信裡通往可疑目的地的連結加上紅框（點了也會被攔截）
    const bad = new Set(r.items.filter((v) => v.level === 'danger').map((v) => v.url));
    for (const a of body.querySelectorAll('a[href]')) {
      if (bad.has(a.href) || r.items.some((v) => v.level === 'danger' && v.wrapper === a.href)) {
        a.setAttribute('data-oug-level', 'danger');
        a.title = `⚠ 官網守門員：${what}很可能是詐騙，這個連結會被攔截`;
      }
    }
  }

  // 讓工具列圖示和視窗知道：這個畫面上有幾則訊息、幾則有問題。只傳數字，不傳內容
  let lastStatus = null;
  function reportMessages(site, found, marks) {
    const danger = marks.filter((x) => x === 'danger').length, caution = marks.filter((x) => x === 'caution').length;
    const status = [site.id, found, danger, caution].join(':');
    if (status === lastStatus) return;
    lastStatus = status;
    send({ type: 'adapterStatus', id: site.id, name: site.name, kind: site.kind, found, danger, caution });
  }

  const mailLevel = new WeakMap(); // 信件內文 → 判斷結果
  async function checkMail() {
    if (!mailClient) return;
    const open = [...document.querySelectorAll(mailClient.body)].slice(0, 10).filter(isVisible);
    const report = () => reportMessages(mailClient, open.length, open.map((x) => mailLevel.get(x)));
    report();
    for (const body of open) {
      const text = (body.innerText || '').slice(0, 8000);
      if (text.length < 20 || mailSeen.get(body) === text.length) continue;
      mailSeen.set(body, text.length);
      const c = mailClient.container(body);
      const sender = mailClient.sender(c);
      // 連結用真正的網址（a.href），不是顯示的文字；Gmail 的安全轉址另外放在 data-saferedirecturl
      const links = [...body.querySelectorAll('a[href]')].slice(0, 50).map((a) => a.href).filter((h) => /^https?:/i.test(h));
      const head = [mailClient.subject(), sender ? `From: ${sender.name} <${sender.address}>` : ''].filter(Boolean).join('\n');
      const key = messageKey(JSON.stringify([head, text, links]));
      const r = await send({ type: 'assessEmail', text: `${head}\n${text}`, links, sender, key });
      if (r) mailLevel.set(body, r.overall);
      if (!r || !r.overall || r.dismissed || body.previousElementSibling?.tagName === 'OFFICIAL-URL-GUARD-MAIL') continue;
      mailBanner(body, r, { key });
    }
    report();
  }
  // 簡訊（Google 訊息網頁版）與通訊軟體網頁版：畫面上每一則對方傳來的訊息都檢查一次
  const chatSeen = new WeakMap(); // 訊息元素 → 已檢查過的內容（文字＋連結）
  const chatCache = new Map(); // 訊息內容（文字＋連結）→ 判斷結果（同樣的內容不重複送檢）
  const chatWarned = new WeakMap(); // 訊息元素 → 已跳過浮動警告的內容
  const LOOKS_LIKE_URL = /(?:https?:\/\/|www\.)\S+|\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?/i;
  // 聊天網站會重複使用同一個元素顯示別的訊息：新內容沒問題時，要拿掉上一則留下的外框與說明
  function clearChatMark(el) {
    if (!el.hasAttribute('data-oug-msg')) return;
    el.removeAttribute('data-oug-msg');
    el.removeAttribute('title');
  }
  async function checkChat() {
    const site = chatClient();
    if (!site) return;
    const all = outermost([...document.querySelectorAll(site.message)]);
    const report = () => reportMessages(site, all.length, all.map((x) => x.getAttribute('data-oug-msg')));
    report(); // 找不到任何訊息時，可能是網站改版了：工具列視窗會說
    const theirs = all.slice(-40).filter((el) => isVisible(el) && (!site.incoming || site.incoming(el)));
    for (const el of theirs) {
      const text = (el.innerText || '').trim().slice(0, 4000);
      if (text.length < 8) { clearChatMark(el); continue; }
      const links = [...el.querySelectorAll('a[href]')].slice(0, 20).map((a) => a.href).filter((h) => /^https?:/i.test(h));
      // 文字一樣、背後的連結不同，是不同的訊息（例如都寫「查看詳情」）
      const key = JSON.stringify([text, links]);
      if (chatSeen.get(el) === key) continue;
      // 沒有連結的短訊息（「好」「晚點到」）不送檢
      if (!links.length && !LOOKS_LIKE_URL.test(text) && text.length < 20) { chatSeen.set(el, key); clearChatMark(el); continue; }
      let r = chatCache.get(key);
      if (!r) {
        r = await send({ type: 'assessEmail', text, links, source: 'chat', key: messageKey(key) });
        if (!r) continue; // 這次沒有結果（例如擴充功能剛更新）：不記錄，下次再檢查
        if (chatCache.size > 300) chatCache.clear();
        chatCache.set(key, r);
      }
      chatSeen.set(el, key);
      if (r.overall !== 'danger' && r.overall !== 'caution') { clearChatMark(el); continue; }
      el.setAttribute('data-oug-msg', r.overall);
      const reasons = [...(r.worst ? r.worst.reasons.filter((x) => x.weight > 0).map((x) => x.text) : []), ...r.messageNotes];
      el.title = `⚠ 官網守門員：${reasons.slice(0, 2).join('；') || '這則訊息有可疑的地方'}`;
      // 朋友之間常互傳各種連結，只有「很可能是詐騙」才跳出浮動警告；連結「可疑」只在訊息上加橘色外框。
      // 例外：最新的一則在跟你要錢、要驗證碼。只有外框的話，不懂電腦的人看不出那是什麼意思
      const asksMoney = r.overall === 'caution' && r.asksMoney && el === theirs[theirs.length - 1];
      if ((r.overall === 'danger' || asksMoney) && !r.dismissed && chatWarned.get(el) !== key) {
        chatWarned.set(el, key);
        mailBanner(el, r, { chat: true, key: messageKey(key) });
      }
    }
    report();
  }

  let mailTimer = null;
  const scheduleMail = () => { clearTimeout(mailTimer); mailTimer = setTimeout(() => { checkMail(); checkChat(); }, 800); };
  if (messageHost) {
    new MutationObserver(scheduleMail).observe(document.documentElement, { childList: true, subtree: true });
    window.addEventListener('hashchange', scheduleMail);
    window.addEventListener('popstate', scheduleMail);
  }

  // ───────── 網詐通報查詢網：自動帶入可疑網址 ─────────
  async function autofillReport() {
    const pr = await send({ type: 'getPendingReport' });
    if (!pr) return;
    let tries = 0;
    const attempt = () => {
      tries++;
      const fields = [...document.querySelectorAll('input[type="url"], input[type="text"], input:not([type]), textarea')].filter(isVisible);
      const target = fields.find((f) => /網址|url|網站|連結|link/i.test(describe(f)) && !f.value);
      const detail = fields.find((f) => f.tagName === 'TEXTAREA' && /說明|內容|描述|情形|經過|備註/i.test(describe(f)) && !f.value);
      const fill = (f, val) => {
        const proto = f.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(f, val);
        f.dispatchEvent(new Event('input', { bubbles: true }));
        f.dispatchEvent(new Event('change', { bubbles: true }));
      };
      if (target) {
        fill(target, pr.url);
        if (detail) fill(detail, pr.text);
        toast(`官網守門員已經幫你填好網址：${pr.host}\n看一下內容，再按這個網站的「送出」就完成了。`, 15000);
        send({ type: 'clearPendingReport' });
      } else if (tries < 20) {
        setTimeout(attempt, 1000);
      } else {
        toast(`網址和說明已經幫你複製好了（${pr.host}）。\n在要填的格子裡按 Ctrl+V 貼上（Mac 是 ⌘+V）。`, 15000);
      }
    };
    attempt();
  }

  let started = false;
  async function start() {
    if (started) return;
    started = true;
    if (location.hostname === 'fraudbuster.digiat.org.tw') autofillReport();
    if (messageHost) scheduleMail();
    const pre = await send({ type: 'urlCheck', url: location.href });
    if (pre) {
      settings = pre.settings || settings;
      deepCheck = !['official', 'gov', 'trusted', 'skip'].includes(pre.level);
      // 官方網站：請網頁環境裡的觀察程式不要讀伺服器回傳的資料
      if (!deepCheck) { try { window.postMessage({ __oug: 'deep-off' }, '*'); } catch { /* 忽略 */ } }
    }
    if (deepCheck) {
      check();
      scanQr();
      // 圖片還沒下載完的，等網頁載入完成再找一次
      if (document.readyState !== 'complete') window.addEventListener('load', () => setTimeout(scanQr, 300), { once: true });
    }
    if (settings.markLinks) { scanLinks(); scanHidden(); }
    mo.observe(document, { childList: true, subtree: true }); // 觀察 document：整頁被重寫（document.write）時 <body> 會換掉
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
