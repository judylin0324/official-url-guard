// 把判斷引擎（src/lib、src/data）串成一段程式碼，給手機網頁（build-web.mjs）與 Gmail（build-gmail.mjs）共用。
// 新增引擎檔案時只要改這裡的清單：依相依順序排列，被用到的放前面。
// 所有檔案會放在同一個函式裡，所以「最外層的名稱」不能重複（重複時打包會直接失敗）。
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const ENGINE_FILES = [
  'src/lib/domain.js', 'src/data/handouts.js', 'src/data/known-fakes.js', 'src/lib/handout.js', 'src/data/official-sites.js', 'src/data/risk-data.js', 'src/data/label-model.js',
  'src/data/payment-data.js', 'src/lib/label-model-core.js', 'src/data/project.js', 'src/lib/verdict.js', 'src/lib/checker.js',
];

/** 依序串接檔案，拿掉 import／export 關鍵字 */
export function bundleEngine(files = ENGINE_FILES) {
  const code = files.map((f) => {
    const part = readFileSync(path.join(root, f), 'utf8')
      .replace(/^import[\s\S]*?from\s+'[^']+';\s*$/gm, '')
      .replace(/^export\s+(const|function|class|let)\s/gm, '$1 ');
    if (/^\s*(import|export)\s/m.test(part)) throw new Error(`${f} 還有未處理的 import/export`);
    return `// ── ${f} ──\n${part}`;
  }).join('\n');
  // 只檢查語法，不執行：抓出最外層名稱重複（例如兩個檔案都宣告 ORDER）
  new vm.Script(`(function () {\n${code}\n})`, { filename: 'engine-bundle.js' });
  return code;
}
