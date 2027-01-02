# 官網守門員 架構說明

這份文件說明各部分怎麼分工、資料怎麼流動，以及要加新功能時該動哪裡。日常維護步驟見 [MAINTENANCE.md](MAINTENANCE.md)。

## 四層架構

```
使用者入口（在哪裡偵測）
  ├─ Chrome／Edge 擴充功能      manifest.json、src/background.js、src/content.js、src/pages/
  │    ├─ 訊息轉接層            src/adapters/message-sites.js（信箱、簡訊、通訊軟體網頁版，一個網站一筆設定）
  │    └─ 「被騙了怎麼辦」      src/content/rescue.js（擴充功能與手機網頁共用同一段文字）
  ├─ 手機檢查網頁（可安裝成 App）web/template.html、web/manifest.webmanifest、web/sw.js
  ├─ 安裝說明頁                 web/install.html（截圖在 web/img/）
  ├─ 教學影片頁                 web/video.html（影片和封面在 web/video/）
  ├─ Gmail 收件匣過濾            gmail/Code.gs（在使用者自己的 Google 帳號執行）
  └─ LINE 機器人                 line-bot/（Cloudflare Worker；唯一在雲端判斷的入口，訊息不保存）
        │  送入：網址、網頁訊號、訊息文字
        ▼
判斷引擎（怎麼判斷；純計算，不碰瀏覽器 API，所有入口共用同一份）
  src/lib/checker.js   assessUrl（網址）、assessPage（網頁內容）、assessMessage（簡訊／Email）
  src/lib/verdict.js   整則訊息的燈號與結論文字、一般小店的判斷（所有入口共用，不要另外計算）
  src/lib/domain.js、qr.js、image-hash.js、label-model-core.js
        ▲  載入：清單與參數
        │
資料（拿什麼比對；與程式分開，每天線上更新）
  src/data/official-sites.js   官方網站清單（人工維護，唯一一定要人確認的資料）
  src/data/handouts.js         政府發錢的現況（人工查證；發布成 handouts.json 每天線上更新）
  feed/blocklist-full.txt      每日彙整的涉詐網域清單（自動）；blocklist.txt 是給舊版的小清單
  src/data/logo-hashes.js      官網 Logo 指紋（自動，每週）
  src/data/risk-data.js、payment-data.js、label-model.js   風險參數、金流、小模型
        ▲  發布更新
        │
自動化（怎麼保持最新；全部是 GitHub Actions，不需要自己的伺服器）
  test.yml          每次推送：單元測試、端對端測試
  daily-feed.yml    每天：彙整涉詐清單、來源健檢（異常自動開 Issue）
  logo-hashes.yml   每週：重建 Logo 指紋
  weekly-eval.yml   每週：用真實詐騙資料量測命中率與誤判
  pages.yml         發布手機網頁、安裝說明、最新安裝檔、各種清單到 GitHub Pages
  line-bot.yml      程式變更、每日清單彙整完成後：重新部署 LINE 機器人
  line-reports.yml  每週：LINE 使用者的通報、誤判／漏判回報整理成 Issue
  release.yml       推版本標籤：打包擴充功能與 Gmail 指令碼
```

設計原則：

1. **判斷只寫一次。** 新增入口不重寫判斷邏輯，只負責把網址或訊息文字送進引擎。`tools/build-web.mjs`、`tools/build-gmail.mjs` 把同一份引擎打包給手機網頁與 Gmail，檔案清單在 `tools/build-engine.mjs`。整則訊息的燈號也只算一次（`src/lib/verdict.js`）。
2. **判斷在使用者的裝置上完成。** 不上傳瀏覽紀錄與輸入內容；連網只為了下載清單。例外是 LINE 機器人（LINE 的訊息只能送到伺服器處理）：訊息判斷完就丟掉，只保存使用者主動按下的通報（網域、路徑、次數）。
3. **資料與程式分開。** 清單類資料放在專案網站（GitHub Pages），擴充功能每天下載，不用等改版。
4. **下載的資料一律先檢查。** 涉詐清單先剔除官方與政府網域（`sanitizeDomains`）；官方清單通過 `validateRemoteOfficial` 才採用，內建清單沒有的新網域只標「待確認」；發放現況通過 `validateHandouts`（官網只能是政府網域）才採用。任何一份線上資料被竄改，都不能把官方網站擋掉，也不能把詐騙網域變成官方。
5. **看實際目的地，不看畫面上的字。** 連結文字、按鈕、程式碼都可以造假或隱藏；判斷用的是真正的 `href`、程式裡的跳轉網址，以及瀏覽器實際要連線的網址（最後一道防線，藏多深都攔得到）。
6. **訊息不能放在網址裡。** 網址（`?` 後面）會送到伺服器，也會出現在 Referer。手機網頁的分享由 `web/sw.js` 在手機上收下；其他程式帶入訊息用 `#text=`。改這裡要跑 `node test/web-share.mjs`。
7. **故意寫壞的內容不能讓檢查停掉。** 解不開的編碼只略過那一個；Gmail 遇到判斷不了的信標成「請小心」，不當成沒問題。
8. **畫面文字寫給不懂電腦的人看。** 順序固定：這是什麼 → 現在該做什麼 → 一兩個理由，其他收起來。「查不到」不等於「安全」。用詞規則在 [TECHNICAL.md](TECHNICAL.md)，`test/verdict.test.mjs` 會檢查。
9. **會壞的地方要有人知道。** 清單來源異常自動開 Issue；訊息網站改版找不到訊息時，工具列視窗會顯示提示。

## 一次判斷的資料流（擴充功能）

| 時機 | 誰負責 | 做什麼 |
|---|---|---|
| 送出請求前 | `background.js` 的 declarativeNetRequest 規則 | 涉詐清單與自訂封鎖的網域直接導到警告頁 |
| 導航時 | `background.js` → `assessUrl` | 仿冒網址顯示警告頁；結果存進分頁狀態、更新徽章 |
| 網頁載入後 | `content.js` 擷取訊號 → `background.js` → `assessPage` | 比對「自稱是誰」「要你做什麼」與網址 |
| 網頁載入後 | `content.js` 用 `src/content/hidden-links.js` 掃描按鈕、內嵌程式；外部 .js 檔交給 `background.js` 下載掃描 | 找出藏在按鈕與程式裡的跳轉網址（先解開常見混淆），通往仿冒網址就提醒 |
| 網頁程式執行時 | `page-links.js`（網頁環境）→ `content.js` | 觀察解碼函式輸出、`window.open`、伺服器回傳的資料裡出現的網域，交給引擎檢查 |
| 開信、看訊息時 | `content.js` 依 `src/adapters/message-sites.js` 讀取內容 → `assessMessage` | 信件上方警告；簡訊與聊天訊息浮動警告或外框 |
| 內嵌框架載入後 | `src/content/frame.js` → `background.js` | 回報框架裡有哪些欄位與文字（不含輸入內容），和外層網頁一起判斷 |
| 送出卡號、驗證碼、身分證＋入帳帳號前 | `content.js`、`page-watch.js` | 送出前確認；偵測打字途中偷傳卡號 |
| 導航過程中 | `background.js` 的 `webNavigation`、`webRequest.onBeforeRedirect` | 記下這個分頁的**來源鏈**：伺服器轉址、網頁程式轉址的每一站，以及從哪個分頁（例如 Google 訊息）點過來；存在 `storage.session`，判斷網頁時一起交給引擎 |
| 網頁程式執行時 | `page-behavior.js`（網頁環境）→ `content.js` | 觀察**網頁行為**與**資料流向**：帶資料送出的請求送到哪些網域、剪貼簿被寫入電腦指令、困住上一頁、debugger 陷阱、封鎖右鍵。只回報網域與是非值，不記錄輸入內容。`content.js` 準備好時送 `behavior-hello`，補收網頁一載入就發生的行為 |
| 網頁載入後 | `content.js` 的 `collectVisual()` | 看**畫面**：網頁畫出來的假網址列（必須在密碼、卡號、驗證碼欄位附近，且顯示完整網址或鎖頭）、頁首寫的網址、整頁圖片化、「按 Win+R 貼上」的假驗證指示 |

引擎（`assessPage`）把每條理由標上層別 `layer`：`url`（網址）、`content`（網頁內容）、`visual`（畫面）、`behavior`（網頁行為）、`flow`（資料流向）、`chain`（來源）。計分方式不變（最強一條全額、其餘減半）；工具列視窗依層分組顯示，全頁警告在深層理由前加上層別標籤。

## LINE 機器人的資料流

| 時機 | 誰負責 | 做什麼 |
|---|---|---|
| 收到 Webhook | `line-bot/src/worker.js` | 驗證 `x-line-signature`，不對就拒絕 |
| 文字訊息 | `line-bot/src/analyze.js` → `assessMessage` | 短網址先向短網址服務問出目的地，再和其他連結一起判斷 |
| 回覆 | `line-bot/src/messages.js` | 一對一：結果卡片＋話術提醒＋快速回覆；群組：只在危險時引用該訊息提醒 |
| 按「一鍵通報」 | `worker.js` → `store.js` | KV 記錄網域與次數（使用者只存雜湊、同一人不重算），回覆複製通報內容與網詐通報網按鈕 |
| 每週 | `line-reports.yml` → `/api/reports` | 用目前的引擎重新判斷每個被通報的網域，開 Issue 給維護者 |

涉詐清單在部署時打包進 Worker（`tools/build-line-bot.mjs`），判斷資料在 Worker 啟動時建好；Cloudflare 免費方案每個請求只有 10 毫秒 CPU，這樣每則訊息只需要 1–5 毫秒。清單更新靠「每日彙整完成 → 重新部署」。

## 涉詐清單的兩層來源

```
原始來源（TWNIC 社群整理、165 假投資官方檔與 g0v 鏡像、警政署每月的停止解析名單）
   │  每天 03:17，GitHub Actions：下載 → 健檢 → 合併 → 淨化 → 拿掉重複的子網域
   ▼
feed/blocklist-full.txt ──發布──▶ https://judylin0324.github.io/official-url-guard/blocklist-full.txt
feed/blocklist.txt（不含標示 fullOnly 的來源）──▶ 同一個網站的 blocklist.txt，只給 v0.11.0 以前的擴充功能
                                   │
擴充功能、Gmail 過濾 ◀──每天下載──┘     下載不到、太舊（超過 4 天）、筆數異常 → 自動改抓原始來源
彙整清單裡缺了某個來源的資料（GitHub 的機器抓不到）→ 擴充功能直接下載那一個來源
```

來源清單只有一個地方：`src/data/list-sources.js`。加上 `inFeed: true` 的來源由每日彙整處理，隔天就會出現在所有使用者的清單裡，不必發新版。超過幾萬筆的來源要再加 `fullOnly: true`：v0.11.0 以前的擴充功能一次收到六萬多筆會更新失敗。

## 要加東西時動哪裡

| 想做的事 | 改哪裡 | 要補的測試 |
|---|---|---|
| 新增官方網站 | `src/data/official-sites.js` | `npm test`（語料不能新增誤判） |
| 新增涉詐清單來源 | `src/data/list-sources.js` | `node tools/build-feed.mjs` 試跑一次 |
| 支援新的信箱或通訊軟體網頁版；網站改版修選擇器 | `src/adapters/message-sites.js` | `test/adapters.test.mjs`、`test/e2e.mjs` 加一個模擬頁 |
| 新的詐騙手法（關鍵字、名目） | `src/lib/checker.js`、`src/data/official-sites.js` | `test/checker.test.mjs` 加真實案例 |
| 新的入口 | 新資料夾；直接匯入 `src/lib/checker.js`（LINE 機器人的做法），或用 `tools/build-web.mjs` 的方式打包 | 比照 `test/line-bot.test.mjs` 用模擬的平台執行 |
| LINE 機器人的回覆文字、卡片版面 | `line-bot/src/messages.js` | `test/line-bot.test.mjs`（含 LINE 的長度限制）；部署後 `npm run validate` |

## 尚未完成（依優先順序）

1. LINE 機器人已完成，等待部署：需要申請 LINE 官方帳號與 Cloudflare 帳號，執行 `line-bot/setup.cmd`（見 `line-bot/README.md`）。部署後要在真實的 LINE 上確認卡片版面。
2. 上架 Chrome 線上應用程式商店、Edge 外掛商店（文案與步驟已備妥，見 [STORE.md](STORE.md)）；上架後使用者按一下就能安裝，也會自動更新。Firefox 版（含 Android）。
3. 程式重整：`checker.js`、`content.js`、`background.js` 依職責拆檔；判斷規則裡的詞彙表資料化並線上更新。
4. 23 個機構還沒有 Logo 指紋（2026/11/12 在台灣補跑後 422／446 個有指紋，11/29 每週更新後 423 個）：多半是網站要求通過驗證畫面或連不上（中國信託、王道銀行、拓元售票等）。
5. 裝置端 AI 尚未在真正內建模型的 Chrome 上驗證。
6. 簡訊與通訊軟體網頁版的選擇器只用模擬頁面測試過，需要在真實帳號上確認。
