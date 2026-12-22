// 財政部在上一輪普發現金（2025 年 11 月）公布過的偽冒網站。
// 名單依媒體轉述財政部公布的內容整理；比對「這個主機名稱本身或它底下的子網域」，不會連累同一個平台的其他人。
// 出處：
//   https://www.cna.com.tw/news/afe/202511280066.aspx（停止解析 11 個假網站）
//   https://money.udn.com/money/story/7307/9168735
//   https://tw.stock.yahoo.com/news/認明-gov-普發現金假網站-全民-1-024732491.html
// 這些網址大多已停止解析，但同一批人常重新啟用或換後綴，新的由網址特徵（checker.js 的 payoutLookalike）判斷。
export const KNOWN_FAKES = new Set([
  '10000gov.vip', '10.000gov.tw', '10000gov-tw.com', 'twmof.xyz', 'twmof.info', 'mofy-gov.net',
  'cgbs.shop', 'cgsss.info', 'jdgj.site', 'subsidy1.carrd.co', '154-219-97-183.cprapid.com',
]);
