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
  if (r.overall === 'danger') return { level: 'danger', icon: '✕', title: '這則訊息很可能是詐騙', todo: '不要點連結、不要回覆，也不要打訊息裡的電話。' };
  if (r.overall === 'caution' || r.overall === 'platform') return { level: 'caution', icon: '!', title: '這則訊息有可疑的地方，先不要照做', todo: '想確認的話，自己上官方網站查，或打 165 問。' };
  if (r.noUrl && r.ownUrl) return { level: 'unknown', icon: '–', title: '裡面只有官網守門員自己的網址', todo: '那是檢查訊息用的網頁，可以打開。要檢查別的訊息，請把那則訊息貼上來。' };
  if (r.noUrl) return { level: 'unknown', icon: '?', title: '訊息裡沒有網址，看不出真假，先不要照做', todo: '說是你的家人朋友，就打你原本存的電話問他本人，不要打訊息裡的新號碼。要你轉帳、給驗證碼、加 LINE 的，先打 165 問。' };
  if (r.items.length && r.items.every((v) => ['official', 'gov'].includes(v.level))) return { level: 'official', icon: '✓', title: '裡面的連結是官方網站', todo: '網址沒問題。訊息說的事，還是自己到官網查一次比較保險。' };
  return { level: 'unknown', icon: '?', title: '查不出來，先不要點', todo: '我們不認識裡面的網站，不能確定是真是假。先問傳給你的人（用你原本就有的電話）。要你付錢、填身分證或帳號的，先打 165。' };
}
