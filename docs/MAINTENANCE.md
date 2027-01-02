# 官網守門員 維護手冊

平常不需要做任何事：清單每天自動更新，測試與發布都是自動的。這份手冊列出「需要人處理」的情況與做法。架構見 [ARCHITECTURE.md](ARCHITECTURE.md)。

## 例行檢查

| 頻率 | 看什麼 | 在哪裡看 | 正常的樣子 |
|---|---|---|---|
| 每週 | GitHub Actions 有沒有失敗 | repo 的 Actions 分頁 | 全部綠色 |
| 每週 | 有沒有新的誤判／漏判回報、清單來源異常 | repo 的 Issues 分頁 | 沒有標籤 `feed-health` 的未結 Issue |
| 每週 | 每週評估報告 | `reports/eval-latest.txt` | 命中率沒有明顯下降；熱門網站誤判沒有增加 |
| 每季 | 補齊 Logo 指紋 | 見下方 | |
| 每週 | LINE 機器人的通報彙整 | Issues 分頁標籤 `line-reports` | 見下方「LINE 使用者通報彙整」 |
| 每季 | 小模型是否需要重新訓練 | 每週評估報告最後一段 | |

## 遇到狀況怎麼辦

### LINE 使用者通報彙整（每週一的 `line-reports` Issue）

表格的「建議處理」欄已經依目前的判斷分好類：

- **漏判**（使用者說是詐騙，但目前判為「不在清單」）：打開範例路徑確認（用不會登入任何帳號的瀏覽器），是詐騙就到網詐通報查詢網通報，並比照「有人回報漏判」補規則。
- **可能誤判**（誤判回報比詐騙通報多）：比照「有人回報誤判」處理。
- **使用者認為官方網站是詐騙**：多半是使用者誤會；如果是官方網站被冒用（例如官方的短網址、表單被濫用），再考慮調整。
- 處理完關閉 Issue。

### 政府發錢有新消息（官網公布、開放登記、縣市加碼）

改 `src/data/handouts.js` 一個檔案就好，推上 GitHub 後擴充功能與手機網頁隔天會自動更新（LINE 機器人會自動重新部署；Gmail 要重新貼上）。

1. **先看官方公告原文**，不要只看新聞或搜尋摘要。看不到原文的，`confirmed` 填 `false`，畫面會註明「依新聞報導」。
2. 改最上面的 `asOf`（資料日期），再改那一筆的 `status`：`planned`（還沒核定）、`announced`（已公告、還沒開始）、`open`（發放中）、`closed`（截止）、`yearly`（每年例行的回饋金）、`void`（沒有核定）。有 `opens`、`closes` 日期的會自動換狀態。
3. `site`（登記官網）只能填 `.gov.tw` 或 `.gov.taipei`，**公告裡寫了才填**；沒有線上登記就留 `null`。
4. `sources` 放公告網址。執行 `npm test`，`test/handout.test.mjs` 會檢查格式與網域。

> 中央 1 萬元的登記官網在 2026-12-22 還沒公布。公布當天最重要的就是更新 `central-116` 這一筆：沒更新前，從 2027-01-05 起會顯示「可能已開始，請到官網確認」，不會誤說「還沒開放」。

### LINE 機器人沒有回應

1. 打開 `設定結果.txt` 裡的 `LINE_BOT_URL`，應該看到 `"ok": true` 與涉詐清單筆數。打不開：到 Cloudflare 後台 Workers & Pages 看部署狀態。
2. LINE Developers 的 Messaging API 分頁按 Webhook 旁的「Verify」，應該顯示 Success。失敗：Channel secret 可能換過，重新執行 `line-bot/setup.cmd`。
3. Cloudflare 後台 → 這個 Worker → Logs，看錯誤訊息。出現「Exceeded CPU」：免費方案的 10 毫秒不夠，改用付費方案。
4. Channel access token 重新產生過：重新執行 `line-bot/setup.cmd`（會沿用 KV 與通報 API 密鑰）。

### 改 LINE 機器人的回覆文字或卡片

1. 改 `line-bot/src/messages.js`。
2. `node --test test/line-bot.test.mjs`（會檢查 LINE 的長度與格式限制）。
3. 推到 `main` 後自動部署；改了卡片版面再跑一次 `npm run validate`（在 `line-bot/`，需要 Channel access token）。

### 涉詐清單來源異常（收到標籤 `feed-health` 的 Issue）

每日彙整發現某個來源下載失敗或筆數驟降時會自動開 Issue。清單仍照常發布（沿用該來源上次成功的資料），所以不緊急。

1. 看 Issue 裡是哪個來源、什麼問題。
2. 打開 `src/data/list-sources.js` 裡該來源的 `page`，確認來源是不是搬家、改檔名或停止維護。
3. 搬家：改 `url`。停止維護：刪除那一筆（並考慮找替代來源）。筆數真的大幅減少（來源自己清理了舊資料）：刪除 `feed/sources/<id>.txt` 後重跑，讓它接受新的筆數。
4. 推送後到 Actions 手動執行「每日涉詐清單彙整」。恢復正常後 Issue 會自動關閉。

警政署的停止解析名單（`npa165`）每月更新一次。官方如果改成每年重新開始累計，筆數會驟降，彙整會沿用舊資料並開 Issue：確認檔案內容正常後，照第 3 步刪除 `feed/sources/npa165.txt` 重跑。

名單誤列了正牌網站或很多人共用的正常服務（例如新加坡交易所、電子報平台的登入頁）：查證後把網域加進 `src/lib/blocklist.js` 的 `KNOWN_GOOD`，並寫上是誰、來自哪份清單。推送後等下一次每日彙整就會生效，使用者不用重新安裝。加入新的清單來源時，先和 Tranco、Chrome 台灣熱門網站比對一次。

### 有人回報誤判（正常網站被警告）

1. 確認網域真的屬於該機構（官方公告、165 全民防騙網）。
2. 是官方網站：加進 `src/data/official-sites.js`。是一般網站被規則誤判：在 `test/corpus.mjs` 的 `LEGIT` 加上這個網址，再調整 `src/lib/checker.js` 讓測試通過。
3. `npm test` 通過後推送。官方清單會在幾分鐘內發布，使用者隔天自動更新。

### 有人回報漏判（詐騙沒有被警告）

1. 網址類：在 `test/corpus.mjs` 的 `SCAM` 加上樣式（改成虛構範例，不要放真實詐騙網址），調整規則。
2. 訊息類：在 `test/checker.test.mjs` 加一則案例（移除個資與追蹤代碼）。
3. 單一網址：請回報者同時到網詐通報查詢網通報，進了 165／TWNIC 清單就會自動攔截。

### 信箱、簡訊或通訊軟體網頁版沒有顯示警告

多半是對方網站改版。工具列視窗會顯示「讀不到這個畫面上的訊息，沒辦法自動檢查」。

1. 在該網站按 F12，找出訊息文字所在元素的選擇器。
2. 修改 `src/adapters/message-sites.js` 裡那個網站的 `message`（聊天）或 `body`（信箱）。
3. 在 `test/e2e.mjs` 的模擬頁面補上新的版面，確認測試通過。

### 補齊 Logo 指紋（要用台灣的網路）

GitHub 的機器在國外，許多台灣政府與銀行網站擋國外連線，要在台灣的電腦上補跑（上次：2026/11/12，422／446 個機構有指紋）。需要先安裝 Node.js 22 以上：

```bash
npm install --no-save playwright@1.63.0
npx playwright install chromium
node tools/build-logo-hashes.mjs
```

完成後把 `src/data/logo-hashes.js` 提交到 GitHub。之後每週的自動更新會沿用這些指紋。

Windows 可以直接雙擊：

- `tools\build-logo-hashes.cmd`：全部重建（20–40 分鐘）。
- `tools\build-logo-hashes-missing.cmd`：只補還沒有指紋的機構，並開啟看得到的瀏覽器視窗（幾分鐘）。有些網站在背景模式下不提供圖片，用一般視窗才抓得到；遇到驗證畫面的網站會跳過。

### 發行新版本

1. 改 `manifest.json` 與 `package.json` 的 `version`。
2. `npm test` 與 `test/` 裡的各個瀏覽器測試（`e2e`、`e2e-handout`、`e2e-ux`、`e2e-tamper`、`web-ui`、`web-share`）通過後推送到 `main`。「發布網站」會把新的安裝檔與版本號放上安裝說明頁，舊版使用者的工具列視窗會出現「有新版本」。
3. 要留一份正式紀錄時，再推版本標籤（例如 `v0.11.0`）；「打包發行版」會自動建立 GitHub Release 並附上 zip。
4. 已上架商店的話，把 `download/official-url-guard-store.zip`（或 `node tools/build-zip.mjs dist/store.zip --store`）上傳到商店後台，見 [STORE.md](STORE.md)。

安裝步驟的畫面有改（例如 Chrome 換了按鈕位置）時，重拍 `web/img/` 的截圖，並更新 `web/install.html`。`edge-load-icons.png` 是 Edge 視窗窄於約 1130 像素、按鈕只剩圖示的樣子；`two.png`、`edge-two.png` 是新舊兩個版本並存的樣子。

教學影片是 `web/video/guide.mp4`（1280×720、H.264、約 24 MB），封面是 `poster.jpg`，播放頁是 `web/video.html`。安裝步驟或畫面大改時，影片也要重拍。換影片時檔名不變，並一起改 `web/video.html` 裡每一段的開始時間（`data-t` 和畫面上的時間、程式裡 `#step1` 的時間、「3 分 50 秒」）。`qr.svg` 是影片頁網址的 QR Code，用 `test/qr-encode.mjs` 產生。影片會永久留在版本紀錄裡，讓儲存庫變大，不要為了小修改常常換；單一檔案不能超過 GitHub 的 100 MB 上限。

下載檔的網址固定是 `download/official-url-guard.zip`。存到電腦時的檔名帶版本號（`official-url-guard-0.11.0.zip`），由 `build-pages.mjs` 填進 `web/install.html` 的 `{{VERSION}}`；發行版的附檔用同樣的名字。

## 本機開發

```bash
npm test                    # 單元測試（Node.js 22+，不需要安裝任何套件）
node test/e2e.mjs           # 端對端測試（需要 playwright 與 Chromium，約 3 分鐘）
node test/e2e-handout.mjs   # 政府發錢的端對端測試（約 30 秒，可和上一個同時跑）
node test/e2e-ux.mjs        # 用真的滑鼠鍵盤走一般人的流程
node test/e2e-tamper.mjs    # 網頁想辦法讓警告失效時擋不擋得住
node test/web-ui.mjs        # 手機網頁與安裝說明
node tools/build-feed.mjs   # 試跑涉詐清單彙整
node tools/build-pages.mjs  # 產生 GitHub Pages 網站內容到 _site/
node tools/build-zip.mjs    # 產生擴充功能安裝檔到 dist/
```
