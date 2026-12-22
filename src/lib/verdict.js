// 整則訊息的燈號：擴充功能、LINE 機器人、Gmail、手機網頁都用這一份，不要在各入口另外寫。
//
// 規則：
//   1. 任何連結是「危險」→ 危險；是「可疑」→ 可疑。
//   2. 連結看起來沒問題，但話術或寄件人可疑 → 可疑。
//      平台連結（lin.ee、Google 表單…）不能把話術的警訊蓋掉：詐騙訊息本來就常附 LINE 連結。
//      例外：以政府發錢為名，又叫你操作 ATM、付手續費或交驗證碼 → 沒有連結也是危險。
//   3. 只有平台連結 → platform；其他 → null（沒有需要提醒的地方，不代表安全）。

export const LEVEL_RANK = { danger: 3, caution: 2, platform: 1 };
const SAFE_LEVELS = new Set(['official', 'gov', 'trusted', 'skip', 'invalid']);

/**
 * 一般小店的結帳頁：只因為「要刷卡、又不在名單裡」才亮黃燈，沒有冒充誰，也沒有其他嚴重線索。
 * 這種網站很多，畫面上不能講得像詐騙，不然使用者很快就會對警告麻木。
 * 只有「要刷卡」的才算：要你轉帳、給驗證碼或身分證字號的，不能說「不代表是詐騙」。
 * 除了「要你提供卡號，但我們不認識」這一條，其他都只能是小線索（15 分以下）；
 * 剛申請的網址、可疑的結尾、偷傳資料、藏字這些都不算小線索。
 */
export function isPlainShop(v) {
  if (!v || v.level !== 'caution' || v.impersonating || !v.page || !v.page.shop || !(v.page.asks || []).length) return false;
  if (v.page.asks.some((x) => x !== '信用卡資料') || (v.page.creds || []).some((x) => x !== '密碼')) return false;
  const strong = (v.reasons || []).filter((r) => r.weight > 0);
  // 網頁行為只有 10 分以下的（攔右鍵、離開前詢問）很多正常商店也會做
  if (strong.some((r) => ['flow', 'visual', 'chain'].includes(r.layer) || (r.layer === 'behavior' && r.weight > 10))) return false;
  return strong.filter((r) => r.weight > 15).every((r) => r.layer === 'content' && r.weight === 35);
}

/** 最需要注意的連結（先看燈號，再看分數）；官方、政府、已信任的網站不算 */
export function worstItem(items) {
  return [...(items || [])]
    .filter((v) => v && !SAFE_LEVELS.has(v.level))
    .sort((a, b) => (LEVEL_RANK[b.level] || 0) - (LEVEL_RANK[a.level] || 0) || (b.score || 0) - (a.score || 0))[0] || null;
}

/**
 * @param {object[]} items 每個連結的判斷結果
 * @param {string[]} notes 話術警訊
 * @param {{ problem?: string }|null} sender 寄件人
 * @param {boolean} severe 話術本身就能確定是詐騙（以政府發錢為名，叫你操作 ATM、付手續費、交驗證碼）
 * @returns {'danger'|'caution'|'platform'|null}
 */
export function overallVerdict(items, notes, sender, severe = false) {
  if (severe) return 'danger';
  const worst = worstItem(items);
  const rank = worst ? LEVEL_RANK[worst.level] || 0 : 0;
  if (rank >= LEVEL_RANK.caution) return worst.level;
  if ((notes && notes.length) || (sender && sender.problem)) return 'caution';
  return rank ? worst.level : null;
}

/** 整則訊息的結論：給不懂電腦的人看的一句話，加上現在該做什麼（擴充功能和手機網頁共用） */
export function messageVerdict(r) {
  const items = r.items || [];
  const allOfficial = items.length > 0 && items.every((v) => ['official', 'gov'].includes(v.level));
  if (r.overall === 'danger') return { level: 'danger', icon: '✕', title: '這則訊息很可能是詐騙', todo: `${items.length ? '不要點連結、' : ''}不要回覆，也不要打訊息裡的電話。` };
  if (r.overall === 'caution') {
    // 詐騙訊息常放一個真的官網讓人安心，再叫你打假電話、加 LINE
    if (allOfficial) return { level: 'caution', icon: '!', title: '網址是真的，但這則訊息有可疑的地方', todo: '不要打訊息裡的電話、不要加 LINE，也不要給驗證碼。要確認，就打提款卡或信用卡背面的號碼，或打 165 問。' };
    if (r.noUrl) return { level: 'caution', icon: '!', title: '這則訊息有可疑的地方，先不要照做', todo: '不要回覆，也不要打訊息裡的電話。不確定就打 165 問。' };
    return { level: 'caution', icon: '!', title: '這則訊息有可疑的地方，先不要照做', todo: '想確認的話，自己上官方網站查，或打 165 問。' };
  }
  if (r.overall === 'platform') {
    const open = items.filter((v) => v.level === 'platform').every((v) => v.openPlace) && items.find((v) => v.openPlace);
    if (open) return { level: 'platform', icon: '?', title: `連結是 ${open.openPlace} 的頁面，誰都能放`, todo: '看看可以，但不要照裡面說的去付錢、填資料、裝 App 或加 LINE。' };
    return { level: 'platform', icon: '?', title: '這個連結誰都能做，看不出真假', todo: '認識的人傳的，先問他是不是他本人傳的。不認識的人傳的，不要點，也不要加好友。' };
  }
  if (r.noUrl && r.ownUrl) return { level: 'unknown', icon: '–', title: '裡面只有官網守門員自己的網址', todo: '那是檢查訊息用的網頁，可以打開。要檢查別的訊息，請把那則訊息貼上來。' };
  if (r.noUrl) {
    if (r.topic === 'code') return { level: 'unknown', icon: '?', title: '這是驗證碼，誰都不要給', todo: '你正在登入或付款，才會收到驗證碼。不是你自己在操作，就是有人想用你的帳號：不要理他，打給那家公司或銀行（用卡片背面、帳單上的號碼）。' };
    if (r.topic === 'org') return { level: 'unknown', icon: '?', title: '看不出真假，先不要打訊息裡的電話', todo: '想確認，就打你原本就有的號碼（提款卡背面、帳單上的），或自己上它的官網查。要你轉帳、給驗證碼、加 LINE 的，先打 165 問。' };
    if (r.topic === 'unreadable') return { level: 'unknown', icon: '?', title: '這段文字我們看不懂，沒辦法判斷', todo: '可能只複製到一小段，或是圖片、外文、亂碼。請回去把整則訊息重新複製一次。還是不行，先不要照做，打 165 問。' };
    if (r.topic === 'quiet') return { level: 'unknown', icon: '–', title: '沒有看到要你付錢或給資料的地方', todo: '裡面也沒有網址。之後如果要你轉帳、給驗證碼或加 LINE，先停下來，打 165 問。' };
    return { level: 'unknown', icon: '?', title: '看不出真假，先不要照做', todo: '不要打訊息裡的電話。說是你的家人朋友，就打你原本存的電話問他本人；說是銀行或公司，就打卡片背面或帳單上的號碼。要你轉帳、給驗證碼、加 LINE 的，先打 165 問。' };
  }
  if (allOfficial) return { level: 'official', icon: '✓', title: '裡面的連結是官方網站', todo: '網址是真的，但訊息不一定是真的。要辦事，自己打開官網或 App 辦，不要打訊息裡的電話，也不要給人驗證碼。' };
  if (items.length && items.every((v) => v.ownShort)) return { level: 'unknown', icon: '?', title: `看起來是「${items[0].ownShort}」的短網址，但不能確定`, todo: `不用點連結。要繳費、查帳單或包裹，自己打開「${items[0].ownShort}」的 App 或官網就看得到。` };
  return { level: 'unknown', icon: '?', title: '查不出來，先不要點', todo: '我們不認識裡面的網站，不能確定是真是假。先問傳給你的人（用你原本就有的電話）。要你付錢、填身分證或帳號的，先打 165。' };
}
