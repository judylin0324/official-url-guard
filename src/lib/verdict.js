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
