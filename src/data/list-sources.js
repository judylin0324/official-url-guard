// 公開的涉詐網域清單來源。任一來源失敗時，其他來源照常更新。
//
// 兩層設計：
// 1. FEED：本專案每天用 GitHub Actions 把標示 inFeed 的來源彙整成一份清單（tools/build-feed.mjs），
//    發布在專案網站。擴充功能與 Gmail 收件匣過濾優先下載這一份：比較小、已淨化，
//    而且新增來源或來源搬家時，只要改這個檔案，不用等使用者更新擴充功能。
//    有兩個檔案：blocklist-full.txt 是全部來源；blocklist.txt 少了標示 fullOnly 的來源，留給已經安裝的舊版
//    （v0.11.0 以前一次收到六萬多筆就會更新失敗，見 tools/feed-core.mjs 的 LEGACY_MAX）。
// 2. LIST_SOURCES：原始來源。彙整清單下載不到、太舊，或裡面沒有某個來源的資料時，改由使用者的電腦直接下載；
//    沒有標示 inFeed 的來源（GitHub 的機器抓不到的）一律由使用者的電腦直接下載。
//
// 新增來源：在 LIST_SOURCES 加一筆。國外也能下載的加上 inFeed: true，隔天就會出現在彙整清單裡。
import { PROJECT } from './project.js';

export const FEED = {
  id: 'feed', name: '官網守門員彙整清單（每天更新）',
  url: PROJECT.pages + 'blocklist-full.txt',
  metaUrl: PROJECT.pages + 'blocklist-meta.json',
  page: PROJECT.home + '/tree/main/feed',
  minCount: 1000, // 筆數少於這個數字視為清單壞了，改用原始來源
  maxAgeDays: 4, // 超過這麼多天沒更新視為彙整流程停擺，改用原始來源
};

export const LIST_SOURCES = [
  {
    id: 'twnic', name: 'TWNIC 停止解析詐騙網址（社群整理）', inFeed: true, minCount: 100,
    url: 'https://raw.githubusercontent.com/lf94878964/Taiwan-Blocked-Domains/main/blocked_domains.txt',
    page: 'https://github.com/lf94878964/Taiwan-Blocked-Domains',
  },
  {
    id: 'g0v165', name: '165 假投資（博弈）網站（g0v 鏡像）', inFeed: true, minCount: 100,
    url: 'https://raw.githubusercontent.com/g0v-data/165-data/main/gamble.csv',
    page: 'https://github.com/g0v-data/165-data',
  },
  {
    // 資料到 2025-12-31 為止；之後改由下面的「遭停止解析涉詐網站」每月更新
    id: 'moi165', name: '165 假投資（博弈）網站（內政部官方）', inFeed: true, minCount: 100,
    url: 'https://opdadm.moi.gov.tw/api/v1/no-auth/resource/api/dataset/033197D4-70F4-45EB-9FB8-6D83532B999A/resource/A00B1802-6A4A-42B4-B842-B66A2D937DAE/download',
    page: 'https://data.gov.tw/dataset/160055',
  },
  {
    // 每月更新、原始檔約 12 MB，所以放進彙整清單，不要讓每台電腦每天各自下載。
    // 超過十萬筆，舊版擴充功能收不下，所以只放進完整清單（fullOnly）
    id: 'npa165', name: '165 遭停止解析涉詐網站（警政署官方，每月更新）', inFeed: true, fullOnly: true, minCount: 1000,
    url: 'https://opdadm.moi.gov.tw/api/v1/no-auth/resource/api/dataset/29E8E643-88ED-4952-B21E-BD42A3B7108C/resource/7A4100BE-F63A-44E4-BC2D-5CDB69858C4C/download',
    page: 'https://data.gov.tw/dataset/176455',
  },
];
