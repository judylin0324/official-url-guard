// 欄位辨識：網頁上的輸入框在跟你要什麼（信用卡、驗證碼、身分證、健保卡、入帳帳號…）。
// 主頁面（content.js）和內嵌框架（frame.js）共用。只讀欄位的標籤與名稱；打字時只算出是非值，輸入內容不會離開這個頁面。
(() => {
  if (globalThis.OUG_fields) return;

  const RE = {
    card: /(card.?(num|no)|cc.?num|cardnumber|credit.?card|debit.?card|信用卡|卡號|簽帳金融卡)/i,
    // 名稱裡有「卡號」但不是信用卡
    cardExclude: /(會員|悠遊|一卡通|敬老|晶片卡|集點|借書|圖書|閱覽|禮物卡|禮券|學生證|貴賓|卡號末|後四碼|後4碼)/,
    creditCard: /(信用卡|簽帳金融卡|credit.?card|debit.?card)/i,
    // 健保卡號（12 碼）：政府發錢的真實登記會問；和信用卡號是兩回事
    nhiCard: /(健保\s*(?:IC\s*)?卡|\bnhi.?(?:card|no|num)|健保卡)/i,
    nhiPhrase: /健保\s*(?:IC\s*)?卡\s*(?:片)?\s*(?:卡號|號碼|號)?/gi,
    cvv: /(\bcvv2?\b|\bcvc2?\b|\bcvn\b|\bcsc\b|security.?code|安全碼|檢查碼|末三碼|背面.{0,4}三碼)/i,
    expiry: /(\bexp(iry|iration|ire)?\b|exp[_-]?(date|month|year|mm|yy)|mm\s*\/\s*yy|有效(期限|日期|年月|月年)|到期(日|年月))/i,
    otp: /(\botp\b|one.?time|驗證碼|簡訊碼|動態密碼|認證碼|簡訊密碼)/i,
    otpExclude: /(圖形|captcha|圖片|驗證圖)/i,
    idNumber: /(身分證|身份證|national.?id|統一證號|居留證)/i,
    bankAccount: /(銀行帳號|帳戶號碼|存款帳號|匯款帳號|網銀|網路銀行|使用者代號|bank.?account|account.?(number|no))/i,
    // 領錢要填的帳號：入帳帳號、撥款帳戶、存摺帳號、郵局局號
    payout: /((?:入帳|撥款|匯款|收款|領款|退款|存摺|金融|銀行|郵局|存款).{0,2}帳[號戶]|局號)/,
    bankCode: /((?:金融|往來|撥款|收款|入帳)?(?:機構|銀行|郵局|分行).{0,4}(?:代碼|代號)|(?:撥款|入帳|收款|往來)(?:銀行|金融機構)|bank.?(?:code|id)\b)/i,
    // 提款卡、晶片金融卡密碼：任何網站都不會要你在網頁上輸入
    pin: /(提款卡密碼|提款密碼|金融卡密碼|晶片(金融)?卡密碼|ATM\s*密碼|卡片密碼|\bATM\s*PIN\b|\bPIN\s*(code|碼)|暗証番号)/i,
  };
  const SKIP_TYPES = new Set(['hidden', 'checkbox', 'radio', 'submit', 'button', 'image', 'reset', 'file', 'range', 'color']);
  const typeOf = (el) => (el.type || '').toLowerCase();

  function isVisible(el) {
    return el.offsetWidth > 0 || el.offsetHeight > 0 || el.getClientRects().length > 0;
  }

  /** 這個元素裡有幾個要人填的欄位（最多數到 2） */
  function inputsIn(node) {
    let n = 0;
    for (const x of node.querySelectorAll('input, select, textarea')) if (!SKIP_TYPES.has(typeOf(x)) && ++n > 1) break;
    return n;
  }

  /** 欄位的說明文字：名稱、標籤、旁邊的字（near：只是外框裡的字，可能是宣傳文案） */
  function describe(el, near) {
    const parts = [el.name, el.id, el.placeholder, el.getAttribute('aria-label'), el.getAttribute('autocomplete'), el.title];
    if (el.labels) for (const l of el.labels) parts.push(l.innerText);
    // Google 表單等用 aria-labelledby 指到題目文字
    for (const id of (el.getAttribute('aria-labelledby') || '').split(/\s+/).slice(0, 4)) {
      const n = id && el.getRootNode().getElementById && el.getRootNode().getElementById(id);
      if (n) parts.push(String(n.innerText || '').slice(0, 80));
    }
    // 下拉選單的選項（「700 中華郵政」）不是標籤，要拿掉
    const own = el.tagName === 'SELECT' ? el.innerText || '' : '';
    const textOf = (node) => { const t = node.innerText || ''; return own ? t.replace(own, ' ') : t; };
    // 往上找「只包著這一個欄位」的外框（表格的一列、手機版表單的一列），用裡面的字當標籤
    for (let a = el.parentElement, i = 0; a && a !== document.body && i < 5; a = a.parentElement, i++) {
      const t = textOf(a);
      if (i > 0 && inputsIn(a) > 1) break;
      if (t.trim()) { if (t.length < 80) { parts.push(t); if (near && i > 0) near.push(t); } break; }
    }
    const prev = el.previousElementSibling;
    if (prev && prev.innerText && prev.innerText.length < 40) parts.push(prev.innerText);
    return parts.filter(Boolean).join(' ');
  }

  /** 收集所有可見輸入框，包含 open shadow DOM 與同網域 iframe 裡的 */
  function allInputs() {
    const out = [];
    const visit = (root, depth) => {
      if (!root || depth > 3 || out.length >= 200) return;
      for (const el of root.querySelectorAll('input, select')) {
        if (!SKIP_TYPES.has(typeOf(el)) && isVisible(el)) out.push(el);
        if (out.length >= 200) return;
      }
      for (const host of root.querySelectorAll('*')) {
        if (host.shadowRoot) visit(host.shadowRoot, depth + 1);
      }
      for (const frame of root.querySelectorAll('iframe')) {
        try { if (frame.contentDocument) visit(frame.contentDocument, depth + 1); } catch { /* 不同網域的 iframe 讀不到，由 frame.js 處理 */ }
      }
    };
    visit(document, 0);
    return out;
  }

  /** 是不是信用卡號欄位（健保卡號、借書證卡號不是） */
  function isCardField(info) {
    const t = info.replace(RE.nhiPhrase, ' ');
    return RE.card.test(t) && !RE.cardExclude.test(t) && (!RE.nhiCard.test(info) || RE.creditCard.test(t));
  }
  const isOtpField = (el, info) => (el.getAttribute('autocomplete') || '').toLowerCase() === 'one-time-code' || (RE.otp.test(info) && !RE.otpExclude.test(info));

  function detectFields() {
    const f = { card: false, cvv: false, expiry: false, password: false, otp: false, idNumber: false, nhiCard: false, bankAccount: false, payoutAccount: false, pin: false, contact: false };
    let shortRun = 0, bankCode = false, bareAccount = false;
    let name = false, phone = false;
    for (const el of allInputs()) {
      const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
      const type = typeOf(el);
      if (type === 'search') continue; // 搜尋框：旁邊寫什麼都不是在跟你要資料
      const near = [];
      const info = describe(el, near);
      const select = el.tagName === 'SELECT';
      // 「信用卡結帳滿千折百」下面的折扣碼欄位：外框的文字要寫到「卡號」才算
      const promo = type === 'email' || (near.length && !/卡號|card.?(?:num|no)/i.test(info) && !isCardField(near.reduce((s, x) => s.replace(x, ' '), info)));
      if (ac === 'cc-number' || (!promo && isCardField(info))) f.card = true;
      if (/姓名|\bname\b|full.?name|中文名/i.test(info) && !/帳|user.?name|使用者|會員名|公司/i.test(info)) name = true;
      if (type === 'tel' || /手機|行動電話|聯絡電話|\b(?:phone|mobile|tel)\b/i.test(info)) phone = true;
      if (ac === 'cc-csc' || RE.cvv.test(info)) f.cvv = true;
      if (ac.startsWith('cc-exp') || RE.expiry.test(info)) f.expiry = true;
      if (typeOf(el) === 'password') f.password = true;
      if (isOtpField(el, info)) f.otp = true;
      if (RE.idNumber.test(info)) f.idNumber = true;
      if (RE.bankAccount.test(info)) f.bankAccount = true;
      if (RE.pin.test(info)) f.pin = true;
      if (!select && RE.nhiCard.test(info)) f.nhiCard = true;
      if (RE.bankCode.test(info) || (select && [...el.options].slice(0, 80).filter((o) => /銀行|郵政|郵局|信用合作社|農會/.test(o.text)).length >= 3)) bankCode = true;
      if (!select && RE.payout.test(info)) f.payoutAccount = true;
      else if (!select && /帳號/.test(info)) bareAccount = true;
      if (/^[0x•*\d]{4}[\s-][0x•*\d]{4}[\s-][0x•*\d]{4}/i.test(el.placeholder || '')) f.card = true;
      // 拆成四格、每格四碼的卡號輸入框
      shortRun = el.maxLength === 4 ? shortRun + 1 : 0;
      if (shortRun >= 4) f.card = true;
    }
    // 只寫「帳號」的欄位：旁邊有銀行代碼、又沒有密碼欄，才是銀行帳號（不然是會員帳號）
    if (bankCode && bareAccount && !f.password) f.payoutAccount = true;
    // 同時要姓名和手機
    f.contact = name && phone;
    return f;
  }

  // ───────── 打字當下的判斷（只算出是非值）─────────
  function luhnValid(digits) {
    let sum = 0, dbl = false;
    for (let i = digits.length - 1; i >= 0; i--) {
      let d = digits.charCodeAt(i) - 48;
      if (dbl) { d *= 2; if (d > 9) d -= 9; }
      sum += d;
      dbl = !dbl;
    }
    return sum % 10 === 0;
  }
  function looksLikeCard(value) {
    const d = String(value || '').replace(/[\s-]/g, '');
    return /^\d{13,19}$/.test(d) && /^[2-6]/.test(d) && !/^(\d)\1+$/.test(d) && luhnValid(d);
  }
  const ID_LETTER = 'ABCDEFGHJKLMNPQRSTUVXYWZIO'; // 依序代表 10～35
  function looksLikeTwId(value) {
    const v = String(value || '').trim().toUpperCase();
    if (!/^[A-Z][12890]\d{8}$/.test(v)) return false;
    const n = ID_LETTER.indexOf(v[0]) + 10;
    let sum = Math.floor(n / 10) + (n % 10) * 9;
    for (let i = 1; i <= 8; i++) sum += Number(v[i]) * (9 - i);
    sum += Number(v[9]);
    return sum % 10 === 0;
  }
  const newTyped = () => ({ card: false, idNumber: false, otp: false, nhiCard: false, payoutAccount: false });
  /** 看剛輸入的內容是不是卡號、身分證、健保卡號、銀行帳號、驗證碼；有新的就更新 typed 並回傳 true */
  function noteTyped(el, typed, fields) {
    const v = String(el.value || '').trim();
    const digits = v.replace(/[\s-]/g, '');
    let changed = false;
    const set = (k) => { if (!typed[k]) { typed[k] = true; changed = true; } };
    if (looksLikeCard(v)) set('card');
    if (looksLikeTwId(v)) set('idNumber');
    if (/^\d{4,16}$/.test(digits)) {
      const info = describe(el);
      if (digits.length <= 8 && isOtpField(el, info)) set('otp');
      if (digits.length === 12 && RE.nhiCard.test(info)) set('nhiCard');
      else if (digits.length >= 7 && !typed.card && (RE.payout.test(info) || RE.bankAccount.test(info) || (fields && fields.payoutAccount && /帳號/.test(info)))) set('payoutAccount');
    }
    return changed;
  }

  // 「立即登記」「線上申領」：點下去要你做什麼的按鈕（不含內文裡的一般連結文字）
  const CLAIM_ACTION = /^(?:[▶►➤👉🔥\s]*)(?:(?:立即|馬上|線上|前往|開始|我要|點我|點此|立刻|快速|一鍵|確認)\s*(?:登記|領取|申領|申請|入帳|補登|領錢|領現)|登記(?:領取|入帳)|領取(?:現金|一萬|1萬|10,?000)|(?:登記|申領|領取)(?:入口|專區|連結|按鈕|去))/;
  function claimAction() {
    for (const el of [...document.querySelectorAll('button, input[type="button"], input[type="submit"], [role="button"], a')].slice(0, 800)) {
      const t = String(el.innerText || el.value || el.getAttribute('aria-label') || '').trim();
      if (t && t.length <= 16 && CLAIM_ACTION.test(t) && isVisible(el)) return t;
    }
    return null;
  }

  globalThis.OUG_fields = { RE, isVisible, describe, isCardField, allInputs, detectFields, newTyped, noteTyped, claimAction };
})();
