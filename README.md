# 官網守門員

**幫你看出假網站、假簡訊的防詐騙工具。** 免費，不用註冊，不收集你的資料。

## 開始使用

### 手機：收到奇怪的簡訊或 LINE

打開這個網頁，把訊息貼上去，就告訴你是不是詐騙。不用安裝。

👉 **<https://judylin0324.github.io/official-url-guard/>**

### 電腦：上網時自動保護

裝在 Chrome 或 Edge 瀏覽器。遇到假的繳費、領錢、登入網頁，會先擋下來，並告訴你真的網站在哪裡。

👉 **[一步一步安裝（有圖）](https://judylin0324.github.io/official-url-guard/install.html)**

👉 **[看教學影片](https://judylin0324.github.io/official-url-guard/video.html)**（12 分鐘，手機和電腦都有教，有聲音和字幕）

已經裝過、要換成新版本：[看怎麼更新](https://judylin0324.github.io/official-url-guard/install.html#update)

## 你會看到什麼

| 顏色 | 意思 | 你要做什麼 |
|---|---|---|
| 🔴 紅色 ✕ | 很可能是詐騙 | 離開，什麼都不要填 |
| 🟠 黃色 ! | 有可疑的地方 | 先不要付錢，也不要填卡號、身分證或密碼 |
| ⚪ 灰色 ? | 我們不認識 | 不代表有問題，也**不代表安全**。付錢前先確認 |
| 🟢 綠色 ✓ | 官方網站 | 網址是對的 |

## 已經被騙了？

1. **填了信用卡**：馬上打卡片背面的客服電話，請銀行停卡。
2. **轉帳了**：馬上打給你的銀行，再打 **165** 或 **110**。越快越好。
3. 對話、網址、轉帳紀錄先不要刪，報案用得到。

## 常見問題

**它會看到我的密碼或信用卡嗎？**
檢查都在你自己的電腦或手機上做，不會傳出去。詳細說明在[隱私權政策](https://judylin0324.github.io/official-url-guard/privacy.html)。

**裝了就不會被騙嗎？**
沒有任何工具能抓到全部的詐騙。它沒有警告，也不代表一定安全。不確定就打 **165**（警察的反詐騙電話，24 小時）。

**這是政府做的嗎？**
不是，是民間做的工具。

**它擋錯了，或是沒抓到詐騙？**
請[告訴我們](https://github.com/judylin0324/official-url-guard/issues/new/choose)（要有 GitHub 帳號，內容會公開，請不要寫個人資料）。

## 進階

這兩個需要自己設定，會多花一點時間，不裝也沒關係：

- **Gmail 自動過濾**：在你自己的 Google 帳號裡檢查新信，把詐騙信移出收件匣。做法見 [gmail/README.md](gmail/README.md)。
- **LINE 機器人**：把可疑訊息轉傳給它就會回覆結果。需要自己架設，做法見 [line-bot/README.md](line-bot/README.md)。

給開發者：[技術說明](docs/TECHNICAL.md)、[架構](docs/ARCHITECTURE.md)、[維護手冊](docs/MAINTENANCE.md)、[上架商店](docs/STORE.md)。
