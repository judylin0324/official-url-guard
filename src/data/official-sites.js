// 官方網站清單（白名單）
//
// 欄位說明：
//   name      顯示名稱
//   category  類別；「政府機關／公用事業／銀行／證券金融／保險／支付／物流／加密貨幣」屬於高敏感類別，仿冒時加重計分
//   domains   官方網域（含其所有子網域）
//   home      「前往官方網站」按鈕的網址（省略時用 www.＋第一個網域）
//   keywords  網址中出現就可能是在冒用的品牌字（只放夠獨特的字，避免誤判）
//   aliases   網頁上出現這些名稱，代表頁面「自稱是」這個機構
//   anyText   true：aliases 出現在內文任何地方都算自稱（政府、郵政、電收等一般商家頁面很少提到的名稱）
//             false（預設）：只看標題、頁首、大標題、Logo 文字，避免「支援中國信託信用卡」這類說明被誤判
//   generic   true：網域名稱是一般英文單字（如 capital、family），不拿來做相似網址比對；也可以只列出部分網域
//
// 標註「依 Chrome 台灣熱門網站補入」的網域：同集團網站，名稱相符且在 2026/9 Chrome 台灣前 1 萬名熱門網站中（真實使用者大量造訪）
//   stems     夠獨特的品牌字，出現在網域開頭或結尾就算可疑（例：藍新的 neweb → newebservice.com）
//   global    true：跨國品牌。它在其他國家的網域（google.co.jp、carrefour.fr）只提示，不當成仿冒
//
// ⚠ 這份清單需要定期維護。新增網域前，請到該機構官方公告或「165 全民防騙網」確認。

import { LOCAL_GOVS } from './handouts.js';

// 內建清單的日期：線上清單比這個舊就不採用。改清單時一起更新
export const OFFICIAL_ASOF = '2026-12-22';

export const OFFICIAL_SITES = [
  // ───────── 政府與公共服務（.gov.tw 本身已自動視為政府網域，這裡列出是為了顯示名稱與比對冒名）─────────
  { name: '中華郵政', category: '政府機關', domains: ['post.gov.tw'], keywords: ['chunghwapost', 'twpost', 'posttw', 'post+'], aliases: ['中華郵政', 'Chunghwa Post'], anyText: true },
  { name: '監理服務網（交通部公路局）', category: '政府機關', domains: ['mvdis.gov.tw', 'thb.gov.tw'], keywords: ['mvdis'], aliases: ['監理服務網', '監理站', '監理所', '公路局', '公路總局', '交通違規罰鍰'], anyText: true },
  { name: '臺北市政府', category: '政府機關', domains: ['gov.taipei'], keywords: [], aliases: ['臺北市政府', '台北市政府', '臺北市停車管理工程處', '台北市停車管理工程處'], anyText: true },
  // 其他縣市政府：網域名稱多半是地名（taichung、tainan），不拿來做相似比對（generic），否則 taichung-hotel.com 也會被當成冒名
  ...LOCAL_GOVS.filter((g) => g.domain !== 'gov.taipei').map((g) => ({
    name: `${g.place}政府`, category: '政府機關', domains: [g.domain], generic: true, keywords: [],
    aliases: g.place.startsWith('臺') ? [`${g.place}政府`, `${g.place.replace('臺', '台')}政府`] : [`${g.place}政府`],
  })),
  { name: '財政部電子發票整合服務平台', category: '政府機關', domains: ['einvoice.nat.gov.tw'], home: 'www.einvoice.nat.gov.tw', keywords: ['einvoice'], aliases: ['電子發票整合服務平台'], anyText: true },
  { name: '財政部稅務入口網', category: '政府機關', domains: ['etax.nat.gov.tw', 'mof.gov.tw'], home: 'www.etax.nat.gov.tw', keywords: [], aliases: ['財政部', '國稅局', '地方稅務局', '稅務入口網'], anyText: true },
  { name: '財政部關務署（EZ WAY 易利委）', category: '政府機關', domains: ['customs.gov.tw'], generic: true, keywords: ['ezway'], aliases: ['關務署', '易利委', 'EZ WAY', 'EZWAY'], anyText: true },
  { name: '衛生福利部中央健康保險署', category: '政府機關', domains: ['nhi.gov.tw'], keywords: ['nhi'], aliases: ['健保署', '中央健康保險署', '全民健康保險'], anyText: true },
  { name: '165 全民防騙網（內政部警政署）', category: '政府機關', domains: ['165.npa.gov.tw', 'npa.gov.tw'], home: '165.npa.gov.tw', keywords: [], aliases: ['警政署', '165全民防騙', '刑事警察局'], anyText: true },
  { name: '網詐通報查詢網（數位發展部）', category: '政府機關', domains: ['fraudbuster.digiat.org.tw', 'moda.gov.tw'], home: 'fraudbuster.digiat.org.tw', keywords: [], aliases: ['數位發展部', '網詐通報'], anyText: true },
  { name: '台灣自來水公司', category: '公用事業', domains: ['water.gov.tw'], generic: true, keywords: [], aliases: ['台灣自來水', '臺灣自來水', '自來水公司'], anyText: true },
  { name: '台灣電力公司', category: '公用事業', domains: ['taipower.com.tw'], keywords: ['taipower'], aliases: ['台灣電力', '臺灣電力', '台電公司', 'Taipower'], anyText: true },
  { name: '台灣中油', category: '公用事業', domains: ['cpc.com.tw'], keywords: [], aliases: ['台灣中油', '臺灣中油'], anyText: true },
  { name: '遠通電收（ETC）', category: '公用事業', domains: ['fetc.net.tw'], keywords: ['fetc', 'etag'], aliases: ['遠通電收', 'eTag', 'ETC通行費', '高速公路通行費'], anyText: true },
  { name: '全國繳費網（銀行公會）', category: '支付', domains: ['ba.org.tw'], home: 'ebill.ba.org.tw', keywords: [], aliases: ['全國繳費網'], anyText: true },
  { name: '國營臺灣鐵路公司', category: '公用事業', domains: ['railway.gov.tw'], generic: true, keywords: ['railway+', 'twrailway'], aliases: ['臺鐵', '台鐵', '臺灣鐵路', '台灣鐵路'], anyText: true },
  { name: '臺北捷運', category: '公用事業', domains: ['metro.taipei'], keywords: [], aliases: ['臺北捷運', '台北捷運'] },
  { name: '高雄捷運', category: '公用事業', domains: ['krtc.com.tw'], keywords: ['krtc'], aliases: ['高雄捷運'] },
  { name: '桃園捷運', category: '公用事業', domains: ['tymetro.com.tw'], keywords: ['tymetro'], aliases: ['桃園捷運'] },
  { name: '台灣高鐵', category: '公用事業', domains: ['thsrc.com.tw'], keywords: ['thsrc'], aliases: ['台灣高鐵', '臺灣高鐵', '高鐵'] },

  // ───────── 銀行 ─────────
  { name: '臺灣銀行', category: '銀行', domains: ['bot.com.tw'], keywords: [], aliases: ['臺灣銀行', '台灣銀行'] },
  { name: '臺灣土地銀行', category: '銀行', domains: ['landbank.com.tw'], keywords: ['landbank'], aliases: ['土地銀行'] },
  { name: '合作金庫商業銀行', category: '銀行', domains: ['tcb-bank.com.tw'], keywords: [], aliases: ['合作金庫'] },
  { name: '第一商業銀行', category: '銀行', domains: ['firstbank.com.tw'], keywords: [], aliases: ['第一銀行'] },
  { name: '華南商業銀行', category: '銀行', domains: ['hncb.com.tw'], keywords: ['hncb'], aliases: ['華南銀行'] },
  { name: '彰化商業銀行', category: '銀行', domains: ['bankchb.com'], keywords: ['bankchb'], aliases: ['彰化銀行'] },
  { name: '上海商業儲蓄銀行', category: '銀行', domains: ['scsb.com.tw'], keywords: ['scsb'], aliases: ['上海商銀', '上海商業儲蓄銀行'] },
  { name: '台北富邦銀行', category: '銀行', domains: ['fubon.com', 'taipeifubon.com.tw', 'efubon.com.tw', 'fubon.org'], keywords: ['fubon'], aliases: ['台北富邦', '富邦銀行', 'Taipei Fubon'] }, // efubon 依 Chrome 台灣熱門網站補入
  { name: '國泰世華銀行', category: '銀行', domains: ['cathaybk.com.tw', 'cathay-cube.com.tw'], keywords: ['cathay'], aliases: ['國泰世華', 'Cathay United Bank'] }, // CUBE 依 Chrome 台灣熱門網站補入
  { name: '兆豐國際商業銀行', category: '銀行', domains: ['megabank.com.tw'], keywords: ['megabank'], aliases: ['兆豐銀行', '兆豐國際商業銀行'] },
  { name: '中國信託商業銀行', category: '銀行', domains: ['ctbcbank.com'], keywords: ['ctbc'], aliases: ['中國信託', '中信銀行', 'CTBC Bank'] },
  { name: '玉山銀行', category: '銀行', domains: ['esunbank.com', 'esunbank.com.tw'], keywords: ['esun'], aliases: ['玉山銀行', 'E.SUN Bank'] },
  { name: '台新銀行', category: '銀行', domains: ['taishinbank.com.tw', 'richart.tw', 'taishin.com'], keywords: ['taishin', 'richart'], aliases: ['台新銀行', 'Richart', 'Taishin Bank'] }, // taishin.com 依 Chrome 台灣熱門網站補入
  { name: '永豐銀行', category: '銀行', domains: ['sinopac.com'], home: 'bank.sinopac.com', keywords: ['sinopac'], aliases: ['永豐銀行'] },
  { name: '元大銀行', category: '銀行', domains: ['yuantabank.com.tw'], keywords: ['yuanta'], aliases: ['元大銀行'] },
  { name: '凱基銀行', category: '銀行', domains: ['kgibank.com.tw', 'kgibank.com'], keywords: ['kgibank'], aliases: ['凱基銀行'] }, // kgibank.com 為網路銀行，依 Chrome 台灣熱門網站補入
  { name: '新光銀行', category: '銀行', domains: ['skbank.com.tw'], keywords: ['skbank'], aliases: ['新光銀行'] },
  { name: '聯邦銀行', category: '銀行', domains: ['ubot.com.tw'], keywords: [], aliases: ['聯邦銀行'] },
  { name: '遠東商銀', category: '銀行', domains: ['feib.com.tw'], keywords: [], aliases: ['遠東商銀'] },
  { name: '臺灣中小企業銀行', category: '銀行', domains: ['tbb.com.tw'], keywords: [], aliases: ['臺灣企銀', '台灣企銀'] },
  { name: '高雄銀行', category: '銀行', domains: ['bok.com.tw'], keywords: [], aliases: ['高雄銀行'] },
  { name: '京城銀行', category: '銀行', domains: ['ktb.com.tw'], keywords: [], aliases: ['京城銀行'] },
  { name: '陽信銀行', category: '銀行', domains: ['sunnybank.com.tw'], keywords: ['sunnybank'], aliases: ['陽信銀行'] },
  { name: '安泰銀行', category: '銀行', domains: ['entiebank.com.tw'], keywords: ['entie'], aliases: ['安泰銀行'] },
  { name: '板信商業銀行', category: '銀行', domains: ['bop.com.tw'], keywords: [], aliases: ['板信銀行', '板信商銀'] },
  { name: '三信商業銀行', category: '銀行', domains: ['cotabank.com.tw'], keywords: ['cotabank'], aliases: ['三信商銀'] },
  { name: '華泰商業銀行', category: '銀行', domains: ['hwataibank.com.tw', 'hwatai.com.tw'], keywords: ['hwatai'], aliases: ['華泰銀行'] },
  { name: '瑞興商業銀行', category: '銀行', domains: ['taipeistarbank.com.tw'], keywords: [], aliases: ['瑞興銀行'] },
  { name: '星展銀行（台灣）', category: '銀行', domains: ['dbs.com.tw', 'dbs.com'], keywords: [], aliases: ['星展銀行'], global: true },
  { name: '渣打國際商業銀行', category: '銀行', domains: ['sc.com'], keywords: [], aliases: ['渣打銀行'], global: true },
  { name: '滙豐（台灣）商業銀行', category: '銀行', domains: ['hsbc.com.tw', 'hsbc.com', 'hsbcnet.com'], keywords: ['hsbc'], aliases: ['滙豐銀行', '匯豐銀行'], global: true },
  { name: '王道銀行', category: '銀行', domains: ['o-bank.com'], keywords: ['obank'], aliases: ['王道銀行'] },
  { name: '將來銀行', category: '銀行', domains: ['nextbank.com.tw'], keywords: ['nextbank'], aliases: ['將來銀行'] },
  { name: '連線商業銀行（LINE Bank）', category: '銀行', domains: ['linebank.com.tw'], keywords: ['linebank'], aliases: ['連線銀行', 'LINE Bank'] },
  { name: '樂天國際商業銀行', category: '銀行', domains: ['rakuten-bank.com.tw'], keywords: [], aliases: ['樂天國際商業銀行', '樂天銀行'], global: true },

  // ───────── 證券、金融基礎設施、保險 ─────────
  { name: '臺灣證券交易所', category: '證券金融', domains: ['twse.com.tw'], keywords: ['twse'], aliases: ['證券交易所', '證交所'] },
  { name: '證券櫃檯買賣中心', category: '證券金融', domains: ['tpex.org.tw'], keywords: ['tpex'], aliases: ['櫃買中心'] },
  { name: '臺灣期貨交易所', category: '證券金融', domains: ['taifex.com.tw'], keywords: ['taifex'], aliases: ['期貨交易所'] },
  { name: '臺灣集中保管結算所', category: '證券金融', domains: ['tdcc.com.tw'], keywords: ['tdcc'], aliases: ['集保結算所', '集保'] },
  { name: '財金資訊公司', category: '證券金融', domains: ['fisc.com.tw'], keywords: [], aliases: ['財金資訊'] },
  { name: '財團法人金融聯合徵信中心', category: '證券金融', domains: ['jcic.org.tw'], keywords: ['jcic'], aliases: ['聯合徵信中心', '聯徵中心'] },
  { name: '聯合信用卡處理中心', category: '證券金融', domains: ['nccc.com.tw'], keywords: ['nccc'], aliases: ['聯合信用卡處理中心'] },
  { name: '元大證券', category: '證券金融', domains: ['yuanta.com.tw', 'yuanta-consulting.com.tw', 'yuanta.com'], keywords: ['yuanta'], aliases: ['元大證券'] },
  { name: '凱基證券', category: '證券金融', domains: ['kgi.com.tw'], keywords: [], aliases: ['凱基證券'] },
  { name: '群益金鼎證券', category: '證券金融', domains: ['capital.com.tw'], keywords: [], aliases: ['群益證券', '群益金鼎'], generic: true },
  { name: '永豐金證券', category: '證券金融', domains: ['sinotrade.com.tw', 'sinotrade.github.io'], keywords: ['sinotrade'], aliases: ['永豐金證券'] },
  { name: '國泰證券', category: '證券金融', domains: ['cathaysec.com.tw'], keywords: [], aliases: ['國泰證券'] },
  { name: '統一綜合證券', category: '證券金融', domains: ['pscnet.com.tw'], keywords: ['pscnet'], aliases: ['統一證券'] },
  { name: '元富證券', category: '證券金融', domains: ['masterlink.com.tw'], keywords: [], aliases: ['元富證券'], generic: true },
  { name: '華南永昌證券', category: '證券金融', domains: ['entrust.com.tw'], keywords: [], aliases: ['華南永昌'], generic: true },
  { name: '國泰產險', category: '保險', domains: ['cathay-ins.com.tw'], keywords: [], aliases: ['國泰產險'] }, // 依 Chrome 台灣熱門網站補入
  { name: '南山產物保險', category: '保險', domains: ['nanshangeneral.com.tw'], keywords: [], aliases: ['南山產險', '南山產物'] }, // 依 Chrome 台灣熱門網站補入
  { name: '國泰人壽', category: '保險', domains: ['cathaylife.com.tw'], keywords: [], aliases: ['國泰人壽'] },
  { name: '南山人壽', category: '保險', domains: ['nanshanlife.com.tw'], keywords: ['nanshan'], aliases: ['南山人壽'] },
  { name: '新光人壽', category: '保險', domains: ['skl.com.tw'], keywords: [], aliases: ['新光人壽'] },

  // ───────── 支付、金流、電子票證 ─────────
  { name: '台灣 Pay', category: '支付', domains: ['taiwanpay.com.tw'], keywords: ['taiwanpay'], aliases: ['台灣Pay', '台灣 Pay'] },
  { name: '街口支付', category: '支付', domains: ['jkopay.com'], keywords: ['jkopay', 'jko'], aliases: ['街口支付'] },
  { name: '全支付', category: '支付', domains: ['pxpayplus.com', 'pxpay.com.tw'], keywords: ['pxpay'], aliases: ['全支付'] },
  { name: '悠遊卡公司', category: '支付', domains: ['easycard.com.tw'], keywords: ['easycard'], aliases: ['悠遊卡', '悠遊付'] },
  { name: '一卡通票證公司', category: '支付', domains: ['i-pass.com.tw', 'ipasspay.com.tw'], keywords: ['ipass'], aliases: ['一卡通'] },
  { name: '歐付寶', category: '支付', domains: ['opay.tw'], keywords: [], aliases: ['歐付寶'] },
  { name: '綠界科技', category: '支付', domains: ['ecpay.com.tw'], keywords: ['ecpay'], aliases: ['綠界科技'] },
  { name: '藍新金流', category: '支付', domains: ['newebpay.com'], keywords: ['newebpay'], stems: ['neweb'], aliases: ['藍新金流'] },
  { name: 'PayPal', category: '支付', domains: ['paypal.com', 'paypal.me'], keywords: ['paypal'], aliases: ['PayPal'], global: true },

  // ───────── 電信 ─────────
  { name: '中華電信', category: '電信', domains: ['cht.com.tw', 'hinet.net', 'emome.net'], keywords: ['hinet', 'cht', 'chunghwatelecom'], aliases: ['中華電信', 'Chunghwa Telecom'] },
  { name: '台灣大哥大', category: '電信', domains: ['taiwanmobile.com'], keywords: ['taiwanmobile'], aliases: ['台灣大哥大', 'Taiwan Mobile'] },
  { name: '遠傳電信', category: '電信', domains: ['fetnet.net'], keywords: ['fetnet'], aliases: ['遠傳電信', 'Far EasTone'] },
  { name: '亞太電信', category: '電信', domains: ['aptg.com.tw'], keywords: ['aptg'], aliases: ['亞太電信'] },

  // ───────── 物流 ─────────
  { name: '統一速達（黑貓宅急便）', category: '物流', domains: ['t-cat.com.tw'], keywords: ['tcat'], aliases: ['黑貓宅急便', '統一速達'] },
  { name: '新竹物流', category: '物流', domains: ['hct.com.tw'], keywords: [], aliases: ['新竹物流'] },
  { name: '嘉里大榮物流', category: '物流', domains: ['kerrytj.com'], keywords: ['kerrytj'], aliases: ['嘉里大榮'] },

  // ───────── 購物、零售、票務 ─────────
  { name: '蝦皮購物', category: '購物', domains: ['shopee.tw', 'shopee.com'], home: 'shopee.tw', keywords: ['shopee'], stems: ['shopee'], global: true, aliases: ['蝦皮購物', 'Shopee'] },
  { name: 'momo 購物網', category: '購物', domains: ['momoshop.com.tw'], keywords: ['momoshop'], aliases: ['momo購物', 'momo 購物'] },
  { name: 'PChome 24h 購物', category: '購物', domains: ['pchome.com.tw'], keywords: ['pchome'], stems: ['pchome', 'pc24'], aliases: ['PChome'] },
  { name: 'Yahoo 奇摩', category: '購物', domains: ['yahoo.com'], home: 'tw.yahoo.com', keywords: [], aliases: ['Yahoo奇摩', 'Yahoo 奇摩'], global: true },
  { name: '樂天市場', category: '購物', domains: ['rakuten.com.tw', 'rakuten.com', 'rakuten.co.jp', 'rakuten.net'], keywords: ['rakuten'], aliases: ['樂天市場'], global: true },
  { name: '淘寶', category: '購物', domains: ['taobao.com'], keywords: ['taobao'], aliases: ['淘寶'], global: true },
  { name: 'Carousell 旋轉拍賣', category: '購物', domains: ['carousell.com'], home: 'tw.carousell.com', keywords: ['carousell'], aliases: ['旋轉拍賣', 'Carousell'], global: true },
  { name: 'Pinkoi', category: '購物', domains: ['pinkoi.com'], keywords: ['pinkoi'], aliases: ['Pinkoi'], global: true },
  { name: '露天拍賣', category: '購物', domains: ['ruten.com.tw'], keywords: ['ruten'], aliases: ['露天拍賣'] },
  { name: '博客來', category: '購物', domains: ['books.com.tw'], keywords: [], aliases: ['博客來'], generic: true },
  { name: '東森購物', category: '購物', domains: ['etmall.com.tw', 'etmall.com'], keywords: ['etmall'], aliases: ['東森購物'] },
  { name: '酷澎 Coupang', category: '購物', domains: ['coupang.com'], home: 'www.tw.coupang.com', keywords: ['coupang'], aliases: ['酷澎', 'Coupang'], global: true },
  { name: '統一超商 7-ELEVEN', category: '購物', domains: ['7-11.com.tw', 'ibon.com.tw'], keywords: ['ibon'], aliases: ['統一超商', '7-ELEVEN'] },
  // 假「賣貨便」金流簽署頁是二手拍賣常見騙局，所以內文提到就算自稱
  { name: '7-ELEVEN 賣貨便', category: '購物', domains: ['myship.7-11.com.tw'], home: 'myship.7-11.com.tw', keywords: ['myship'], aliases: ['賣貨便'], anyText: true },
  { name: '全家便利商店', category: '購物', domains: ['family.com.tw', 'famiport.com.tw'], keywords: ['famiport'], aliases: ['全家便利商店'], generic: true },
  { name: '萊爾富', category: '購物', domains: ['hilife.com.tw'], keywords: [], aliases: ['萊爾富'] },
  { name: 'OK 超商', category: '購物', domains: ['okmart.com.tw'], keywords: [], aliases: ['OK超商'] },
  { name: '家樂福', category: '購物', domains: ['carrefour.com.tw'], keywords: ['carrefour'], aliases: ['家樂福'], global: true },
  { name: '全聯福利中心', category: '購物', domains: ['pxmart.com.tw'], keywords: ['pxmart'], aliases: ['全聯福利中心'] },
  { name: '好市多 Costco', category: '購物', domains: ['costco.com.tw'], keywords: ['costco'], aliases: ['好市多', 'Costco'], global: true },
  { name: '屈臣氏', category: '購物', domains: ['watsons.com.tw'], keywords: [], aliases: ['屈臣氏'], global: true },
  { name: '康是美', category: '購物', domains: ['cosmed.com.tw'], keywords: [], aliases: ['康是美'], generic: true },
  { name: '誠品', category: '購物', domains: ['eslite.com'], keywords: ['eslite'], aliases: ['誠品'] },
  { name: '拓元售票', category: '購物', domains: ['tixcraft.com'], keywords: ['tixcraft'], aliases: ['拓元'] },
  { name: 'KKTIX', category: '購物', domains: ['kktix.com', 'kktix.cc'], keywords: ['kktix'], aliases: ['KKTIX'] },
  { name: '年代售票', category: '購物', domains: ['ticket.com.tw'], keywords: [], aliases: ['年代售票'], generic: true },
  { name: '寬宏售票', category: '購物', domains: ['kham.com.tw'], keywords: [], aliases: ['寬宏售票'] },
  { name: 'foodpanda', category: '生活服務', domains: ['foodpanda.com.tw'], keywords: ['foodpanda'], aliases: ['foodpanda'], global: true },
  { name: 'Uber / Uber Eats', category: '生活服務', domains: ['uber.com', 'ubereats.com'], keywords: ['ubereats'], aliases: ['Uber Eats'], global: true },
  { name: '591 房屋交易', category: '生活服務', domains: ['591.com.tw'], keywords: [], aliases: ['591房屋交易'] },
  { name: '104 人力銀行', category: '生活服務', domains: ['104.com.tw'], keywords: [], aliases: ['104人力銀行'] },
  { name: '1111 人力銀行', category: '生活服務', domains: ['1111.com.tw'], keywords: [], aliases: ['1111人力銀行'] },
  { name: 'Dcard', category: '生活服務', domains: ['dcard.tw'], keywords: ['dcard'], aliases: [] },
  { name: 'PTT', category: '生活服務', domains: ['ptt.cc'], keywords: [], aliases: [] },

  // ───────── 交通、旅遊 ─────────
  { name: '中華航空', category: '交通旅遊', domains: ['china-airlines.com'], keywords: ['chinaairlines'], aliases: ['中華航空'] },
  { name: '長榮航空', category: '交通旅遊', domains: ['evaair.com'], keywords: ['evaair'], aliases: ['長榮航空'] },
  { name: '星宇航空', category: '交通旅遊', domains: ['starlux-airlines.com'], keywords: ['starlux'], aliases: ['星宇航空'] },
  { name: '國泰航空', category: '交通旅遊', domains: ['cathaypacific.com'], keywords: [], aliases: ['國泰航空'], global: true },
  { name: '台灣虎航', category: '交通旅遊', domains: ['tigerairtw.com'], keywords: ['tigerair'], aliases: ['台灣虎航'] },
  { name: 'KKday', category: '交通旅遊', domains: ['kkday.com'], keywords: ['kkday'], aliases: ['KKday'] },
  { name: 'Klook', category: '交通旅遊', domains: ['klook.com'], keywords: ['klook'], aliases: ['Klook'], global: true },
  { name: 'Booking.com', category: '交通旅遊', domains: ['booking.com'], keywords: [], aliases: ['Booking.com'], generic: true, global: true },
  { name: 'Agoda', category: '交通旅遊', domains: ['agoda.com'], keywords: ['agoda'], aliases: ['Agoda'], global: true },
  { name: 'Trip.com', category: '交通旅遊', domains: ['trip.com'], keywords: [], aliases: ['Trip.com'], generic: true, global: true },
  { name: 'Airbnb', category: '交通旅遊', domains: ['airbnb.com', 'airbnb.com.tw'], keywords: ['airbnb'], aliases: ['Airbnb'], global: true },

  // ───────── 加密貨幣交易所 ─────────
  { name: 'MaiCoin / MAX 交易所', category: '加密貨幣', domains: ['maicoin.com'], keywords: ['maicoin'], aliases: ['MaiCoin'] },
  { name: 'BitoPro 幣託', category: '加密貨幣', domains: ['bitopro.com'], keywords: ['bitopro'], aliases: ['BitoPro', '幣託'] },
  { name: 'Binance 幣安', category: '加密貨幣', domains: ['binance.com'], keywords: ['binance'], aliases: ['Binance', '幣安'], global: true },
  { name: 'Coinbase', category: '加密貨幣', domains: ['coinbase.com'], keywords: ['coinbase'], aliases: ['Coinbase'], global: true },

  // ───────── 國際網路服務 ─────────
  { name: 'Google', category: '網路服務', domains: ['google.com', 'google.com.tw', 'youtube.com', 'youtu.be', 'gmail.com', 'forms.gle', 'youtube-nocookie.com', 'googleapps.com', 'googleapis.com', 'gstatic.com'], keywords: ['google', 'gmail'], aliases: [], global: true },
  { name: 'Apple', category: '網路服務', domains: ['apple.com', 'icloud.com'], keywords: ['apple', 'icloud', 'appleid'], aliases: ['Apple ID'], global: true },
  { name: 'Microsoft', category: '網路服務', domains: ['microsoft.com', 'live.com', 'outlook.com', 'office.com', 'office365.com', 'microsoftonline.com'], generic: ['live.com', 'outlook.com', 'office.com'], keywords: ['microsoft', 'outlook', 'office365'], aliases: ['Microsoft 帳戶'], global: true },
  { name: 'Meta（Facebook／Instagram／WhatsApp）', category: '網路服務', domains: ['facebook.com', 'instagram.com', 'whatsapp.com', 'messenger.com', 'threads.net', 'threads.com'], keywords: ['facebook', 'instagram', 'whatsapp'], aliases: [], global: true },
  { name: 'LINE', category: '網路服務', domains: ['line.me', 'lin.ee', 'line-apps.com', 'line-scdn.net'], home: 'line.me', keywords: ['linepay', 'line+'], aliases: ['LINE Pay'], global: true },
  { name: 'X（Twitter）', category: '網路服務', domains: ['x.com', 'twitter.com'], home: 'x.com', keywords: [], aliases: [], global: true },
  { name: 'TikTok', category: '網路服務', domains: ['tiktok.com'], keywords: ['tiktok'], aliases: [], global: true },
  { name: 'Telegram', category: '網路服務', domains: ['telegram.org', 't.me', 'telegra.ph'], keywords: ['telegram'], aliases: [], global: true },
  { name: 'Amazon', category: '網路服務', domains: ['amazon.com', 'amazon.co.jp', 'amazonaws.com'], keywords: ['amazon'], aliases: [], global: true },
  { name: 'Netflix', category: '網路服務', domains: ['netflix.com'], keywords: ['netflix'], aliases: ['Netflix'], global: true },
  { name: 'Disney+', category: '網路服務', domains: ['disneyplus.com'], keywords: ['disneyplus'], aliases: ['Disney+'], global: true },
  { name: 'Spotify', category: '網路服務', domains: ['spotify.com'], keywords: ['spotify'], aliases: [], global: true },
  { name: 'Steam', category: '網路服務', domains: ['steampowered.com', 'steamcommunity.com'], keywords: ['steampowered', 'steamcommunity'], aliases: [], global: true },
  // 假客服、假投資常叫被害人安裝遠端遙控軟體，詐團會架假下載頁（anydesk-en.com）
  { name: 'AnyDesk 遠端桌面', category: '網路服務', domains: ['anydesk.com'], keywords: ['anydesk'], aliases: [], global: true },
  { name: 'TeamViewer 遠端桌面', category: '網路服務', domains: ['teamviewer.com'], keywords: ['teamviewer'], aliases: [], global: true },
  { name: 'GitHub', category: '網路服務', domains: ['github.com'], keywords: [], aliases: [], global: true },
  { name: '維基百科', category: '網路服務', domains: ['wikipedia.org', 'wikimedia.org'], keywords: [], aliases: [], global: true },

  // ───────── 第四版擴充：每個網域都出現在 2026/9 Chrome 台灣熱門網站（用 tools/verify-domains.mjs 核對）─────────
  // 醫療
  { name: '長庚醫院', category: '醫療', domains: ['cgmh.org.tw'], keywords: [], aliases: [] },
  { name: '馬偕紀念醫院', category: '醫療', domains: ['mmh.org.tw'], keywords: [], aliases: [] },
  { name: '國泰綜合醫院', category: '醫療', domains: ['cgh.org.tw'], keywords: [], aliases: [] },
  { name: '新光吳火獅紀念醫院', category: '醫療', domains: ['skh.org.tw'], keywords: [], aliases: [] },
  { name: '亞東紀念醫院', category: '醫療', domains: ['femh.org.tw'], keywords: [], aliases: [] },
  { name: '彰化基督教醫院', category: '醫療', domains: ['cch.org.tw'], keywords: [], aliases: [] },
  { name: '奇美醫院', category: '醫療', domains: ['chimei.org.tw'], keywords: [], aliases: [] },
  { name: '高雄醫學大學附設醫院', category: '醫療', domains: ['kmuh.org.tw'], keywords: [], aliases: [] },
  { name: '臺北醫學大學附設醫院', category: '醫療', domains: ['tmuh.org.tw'], keywords: [], aliases: [] },
  { name: '雙和醫院', category: '醫療', domains: ['shh.org.tw'], keywords: [], aliases: [] },
  { name: '振興醫院', category: '醫療', domains: ['chgh.org.tw'], keywords: [], aliases: [] },
  { name: '中山醫學大學附設醫院', category: '醫療', domains: ['csh.org.tw'], keywords: [], aliases: [] },
  { name: '光田綜合醫院', category: '醫療', domains: ['ktgh.com.tw'], keywords: [], aliases: [] },
  { name: '童綜合醫院', category: '醫療', domains: ['sltung.com.tw'], keywords: [], aliases: [] },
  { name: '義大醫院', category: '醫療', domains: ['edah.org.tw'], keywords: [], aliases: [] },
  { name: '慈濟醫療', category: '醫療', domains: ['tzuchi.com.tw'], keywords: [], aliases: [] },
  { name: '秀傳醫療', category: '醫療', domains: ['show.org.tw'], keywords: [], aliases: [] },
  { name: '和信治癌中心醫院', category: '醫療', domains: ['kfsyscc.org'], keywords: [], aliases: [] },
  { name: '恩主公醫院', category: '醫療', domains: ['eck.org.tw'], keywords: [], aliases: [] },
  { name: '澄清綜合醫院', category: '醫療', domains: ['ccgh.com.tw'], keywords: [], aliases: [] },
  { name: '聖保祿醫院', category: '醫療', domains: ['sph.org.tw'], keywords: [], aliases: [] },
  { name: '大千綜合醫院', category: '醫療', domains: ['dachien.com.tw'], keywords: [], aliases: [] },
  { name: '嘉義基督教醫院', category: '醫療', domains: ['cych.org.tw'], keywords: [], aliases: [] },
  { name: '屏東基督教醫院', category: '醫療', domains: ['ptch.org.tw'], keywords: [], aliases: [] },
  { name: '門諾醫院', category: '醫療', domains: ['mch.org.tw'], keywords: [], aliases: [] },
  { name: '萬芳醫院', category: '醫療', domains: ['wanfang.gov.tw'], keywords: [], aliases: [] },
  { name: '台北仁愛醫院', category: '醫療', domains: ['jah.org.tw'], keywords: [], aliases: [] },
  { name: '臺安醫院', category: '醫療', domains: ['tahsda.org.tw'], keywords: [], aliases: [] },
  { name: '博仁綜合醫院', category: '醫療', domains: ['pojen.com.tw'], keywords: [], aliases: [] },
  { name: '敏盛綜合醫院', category: '醫療', domains: ['e-ms.com.tw'], keywords: [], aliases: [] },
  // 保險
  { name: '台灣人壽', category: '保險', domains: ['taiwanlife.com'], keywords: [], aliases: ['台灣人壽'], generic: true },
  { name: '全球人壽', category: '保險', domains: ['transglobe.com.tw'], keywords: ['transglobe'], aliases: ['全球人壽'] },
  { name: '遠雄人壽', category: '保險', domains: ['fglife.com.tw'], keywords: ['fglife'], aliases: ['遠雄人壽'] },
  { name: '三商美邦人壽', category: '保險', domains: ['mli.com.tw'], keywords: [], aliases: ['三商美邦人壽'] },
  { name: '凱基人壽', category: '保險', domains: ['kgilife.com.tw'], keywords: ['kgilife'], aliases: ['凱基人壽'] },
  { name: '新安東京海上產險', category: '保險', domains: ['tmnewa.com.tw'], keywords: ['tmnewa'], aliases: ['新安東京海上產險'] },
  { name: '和泰產險', category: '保險', domains: ['hotains.com.tw'], keywords: ['hotains'], aliases: ['和泰產險'] },
  { name: '泰安產險', category: '保險', domains: ['taian.com.tw'], keywords: [], aliases: ['泰安產險'], generic: true },
  { name: '第一產險', category: '保險', domains: ['firstins.com.tw'], keywords: [], aliases: ['第一產險'] },
  { name: '兆豐產險', category: '保險', domains: ['cki.com.tw'], keywords: [], aliases: ['兆豐產險'] },
  { name: '臺銀人壽', category: '保險', domains: ['twfhclife.com.tw'], keywords: [], aliases: ['臺銀人壽'] },
  { name: '保誠人壽', category: '保險', domains: ['pcalife.com.tw'], keywords: ['pcalife'], aliases: ['保誠人壽'] },
  { name: '安聯人壽', category: '保險', domains: ['allianz.com.tw'], keywords: ['allianz'], aliases: ['安聯人壽'] },
  { name: '友邦人壽', category: '保險', domains: ['aia.com.tw'], keywords: [], aliases: ['友邦人壽'] },
  { name: '宏泰人壽', category: '保險', domains: ['hontai.com.tw'], keywords: [], aliases: ['宏泰人壽'] },
  { name: '元大人壽', category: '保險', domains: ['yuantalife.com.tw'], keywords: [], aliases: ['元大人壽'] },
  { name: '法國巴黎人壽', category: '保險', domains: ['cardif.com.tw'], keywords: [], aliases: ['法國巴黎人壽'] },
  { name: '合作金庫人壽', category: '保險', domains: ['tcb-life.com.tw'], keywords: [], aliases: ['合作金庫人壽'] },
  { name: '保險事業發展中心', category: '保險', domains: ['tii.org.tw'], keywords: [], aliases: ['保險事業發展中心'] },
  { name: '安達產險', category: '保險', domains: ['chubb.com'], keywords: ['chubb'], aliases: ['安達產險'], global: true },
  // 銀行
  { name: '台中商業銀行', category: '銀行', domains: ['tcbbank.com.tw'], keywords: ['tcbbank'], aliases: ['台中商業銀行'] },
  { name: '全國農業金庫', category: '銀行', domains: ['agribank.com.tw'], keywords: ['agribank'], aliases: ['全國農業金庫'] },
  // 證券金融
  { name: '臺灣票據交換所', category: '證券金融', domains: ['twnch.org.tw'], keywords: [], aliases: ['臺灣票據交換所'] },
  { name: '金融消費評議中心', category: '證券金融', domains: ['foi.org.tw'], keywords: [], aliases: ['金融消費評議中心'] },
  { name: '中華民國證券商業同業公會', category: '證券金融', domains: ['csa.org.tw'], keywords: [], aliases: ['中華民國證券商業同業公會'] },
  { name: '投信投顧公會', category: '證券金融', domains: ['sitca.org.tw'], keywords: [], aliases: ['投信投顧公會'] },
  { name: '兆豐證券', category: '證券金融', domains: ['emega.com.tw'], keywords: [], aliases: ['兆豐證券'] },
  { name: '第一金證券', category: '證券金融', domains: ['firstsec.com.tw'], keywords: [], aliases: ['第一金證券'] },
  { name: '中國信託證券', category: '證券金融', domains: ['ctbcsec.com'], keywords: ['ctbcsec'], aliases: ['中國信託證券'] },
  { name: '玉山證券', category: '證券金融', domains: ['esunsec.com.tw'], keywords: ['esunsec'], aliases: ['玉山證券'] },
  { name: '台新證券', category: '證券金融', domains: ['tssco.com.tw'], keywords: [], aliases: ['台新證券'] },
  { name: '康和證券', category: '證券金融', domains: ['concords.com.tw'], keywords: ['concords'], aliases: ['康和證券'] },
  { name: '新光證券', category: '證券金融', domains: ['skis.com.tw'], keywords: [], aliases: ['新光證券'] },
  { name: '合庫證券', category: '證券金融', domains: ['tcfhc-sec.com.tw'], keywords: [], aliases: ['合庫證券'] },
  { name: '臺銀證券', category: '證券金融', domains: ['twfhcsec.com.tw'], keywords: [], aliases: ['臺銀證券'] },
  { name: '元大期貨', category: '證券金融', domains: ['yuantafutures.com.tw'], keywords: [], aliases: ['元大期貨'] },
  { name: '群益期貨', category: '證券金融', domains: ['capitalfutures.com.tw'], keywords: [], aliases: ['群益期貨'] },
  { name: '元大投信', category: '證券金融', domains: ['yuantafunds.com'], keywords: ['yuantafunds'], aliases: ['元大投信'] },
  { name: '國泰投信', category: '證券金融', domains: ['cathaysite.com.tw'], keywords: [], aliases: ['國泰投信'] },
  { name: '群益投信', category: '證券金融', domains: ['capitalfund.com.tw'], keywords: [], aliases: ['群益投信'] },
  { name: '復華投信', category: '證券金融', domains: ['fhtrust.com.tw'], keywords: ['fhtrust'], aliases: ['復華投信'] },
  { name: '統一投信', category: '證券金融', domains: ['ezmoney.com.tw'], keywords: ['ezmoney'], aliases: ['統一投信'] },
  { name: '野村投信', category: '證券金融', domains: ['nomurafunds.com.tw'], keywords: ['nomurafunds'], aliases: ['野村投信'] },
  { name: '安聯投信', category: '證券金融', domains: ['allianzgi.com.tw', 'allianzgi.com'], keywords: [], aliases: ['安聯投信'], global: true },
  { name: '鋒裕匯理投信', category: '證券金融', domains: ['amundi.com.tw'], keywords: ['amundi'], aliases: ['鋒裕匯理投信'] },
  { name: '兆豐投信', category: '證券金融', domains: ['megafunds.com.tw'], keywords: ['megafunds'], aliases: ['兆豐投信'] },
  { name: '第一金投信', category: '證券金融', domains: ['fsitc.com.tw'], keywords: [], aliases: ['第一金投信'] },
  { name: '中國信託投信', category: '證券金融', domains: ['ctbcinvestments.com'], keywords: [], aliases: ['中國信託投信'] },
  { name: '台新投信', category: '證券金融', domains: ['tsit.com.tw'], keywords: [], aliases: ['台新投信'] },
  { name: '凱基投信', category: '證券金融', domains: ['kgifund.com.tw'], keywords: ['kgifund'], aliases: ['凱基投信'] },
  { name: '富蘭克林華美投信', category: '證券金融', domains: ['franklin.com.tw'], keywords: [], aliases: ['富蘭克林華美投信'] },
  { name: '三竹資訊', category: '證券金融', domains: ['mitake.com.tw'], keywords: ['mitake'], aliases: ['三竹資訊'] },
  // 支付
  { name: 'icash Pay', category: '支付', domains: ['icashpay.com.tw'], keywords: ['icashpay'], aliases: [] },
  { name: '橘子支付', category: '支付', domains: ['gamapay.com.tw'], keywords: ['gamapay'], aliases: ['橘子支付'] },
  { name: '全盈+PAY', category: '支付', domains: ['pluspay.com.tw'], keywords: ['pluspay'], aliases: ['全盈+PAY'] },
  { name: 'ezPay 簡單付', category: '支付', domains: ['ezpay.com.tw'], keywords: ['ezpay'], aliases: ['ezPay 簡單付'] },
  { name: '紅陽科技', category: '支付', domains: ['esafe.com.tw'], keywords: [], aliases: ['紅陽科技'] },
  { name: '台灣行動支付', category: '支付', domains: ['twmp.com.tw'], keywords: [], aliases: ['台灣行動支付'] },
  { name: 'Visa', category: '支付', domains: ['visa.com.tw'], keywords: [], aliases: [], global: true },
  { name: 'American Express', category: '支付', domains: ['americanexpress.com'], keywords: ['americanexpress'], aliases: [], global: true },
  // 物流
  { name: '台灣宅配通', category: '物流', domains: ['e-can.com.tw'], keywords: ['ecan'], aliases: ['台灣宅配通'] },
  { name: 'DHL', category: '物流', domains: ['dhl.com'], keywords: [], aliases: [], global: true },
  { name: 'FedEx', category: '物流', domains: ['fedex.com'], keywords: ['fedex'], aliases: [], global: true },
  { name: 'UPS', category: '物流', domains: ['ups.com'], keywords: [], aliases: [], global: true },
  { name: '順豐速運', category: '物流', domains: ['sf-express.com'], keywords: ['sfexpress'], aliases: ['順豐速運'], global: true },
  { name: 'Lalamove', category: '物流', domains: ['lalamove.com'], keywords: ['lalamove'], aliases: [], global: true },
  // 購物
  { name: 'friDay 購物', category: '購物', domains: ['friday.tw'], keywords: [], aliases: [], generic: true },
  { name: '生活市集', category: '購物', domains: ['buy123.com.tw'], keywords: [], aliases: [] },
  { name: '486 團購', category: '購物', domains: ['486shop.com'], keywords: [], aliases: [] },
  { name: '松果購物', category: '購物', domains: ['pcone.com.tw'], keywords: [], aliases: [] },
  { name: '森森購物', category: '購物', domains: ['u-mall.com.tw'], keywords: [], aliases: [] },
  { name: '天貓', category: '購物', domains: ['tmall.com'], keywords: ['tmall'], aliases: [], global: true },
  { name: '京東', category: '購物', domains: ['jd.com'], keywords: [], aliases: [], global: true },
  { name: 'Temu', category: '購物', domains: ['temu.com'], keywords: ['temu'], aliases: [], global: true },
  { name: 'SHEIN', category: '購物', domains: ['shein.com'], keywords: ['shein'], aliases: [], global: true },
  { name: 'AliExpress', category: '購物', domains: ['aliexpress.com'], keywords: ['aliexpress'], aliases: [], global: true },
  { name: '寶雅', category: '購物', domains: ['poya.com.tw'], keywords: [], aliases: [] },
  { name: '大潤發', category: '購物', domains: ['rt-mart.com.tw'], keywords: ['rtmart'], aliases: [] },
  { name: '愛買', category: '購物', domains: ['fe-amart.com.tw'], keywords: [], aliases: [] },
  { name: '美廉社', category: '購物', domains: ['simplemart.com.tw'], keywords: ['simplemart'], aliases: [] },
  { name: '全國電子', category: '購物', domains: ['elifemall.com.tw'], keywords: ['elifemall'], aliases: [] },
  { name: '小米', category: '購物', domains: ['mi.com'], keywords: [], aliases: [], global: true },
  { name: '華碩', category: '購物', domains: ['asus.com'], keywords: [], aliases: [], global: true },
  { name: '宏碁', category: '購物', domains: ['acer.com'], keywords: [], aliases: [], global: true },
  { name: 'Samsung', category: '購物', domains: ['samsung.com', 'samsungcsportal.com'], keywords: ['samsung'], aliases: [], global: true },
  { name: 'Sony', category: '購物', domains: ['sony.com.tw'], keywords: [], aliases: [], global: true },
  { name: 'HTC', category: '購物', domains: ['htc.com'], keywords: [], aliases: [], global: true },
  { name: 'OPPO', category: '購物', domains: ['oppo.com'], keywords: [], aliases: [], global: true },
  { name: 'UNIQLO', category: '購物', domains: ['uniqlo.com'], keywords: ['uniqlo'], aliases: [], global: true },
  { name: 'NET', category: '購物', domains: ['net-fashion.net'], keywords: [], aliases: [] },
  { name: 'H&M', category: '購物', domains: ['hm.com'], keywords: [], aliases: [], global: true },
  { name: 'ZARA', category: '購物', domains: ['zara.com'], keywords: [], aliases: [], global: true },
  { name: 'Nike', category: '購物', domains: ['nike.com'], keywords: [], aliases: [], global: true },
  { name: 'adidas', category: '購物', domains: ['adidas.com.tw'], keywords: ['adidas'], aliases: [], global: true },
  { name: 'IKEA', category: '購物', domains: ['ikea.com.tw'], keywords: [], aliases: [], global: true },
  { name: '無印良品', category: '購物', domains: ['muji.com'], keywords: [], aliases: [], global: true },
  { name: '特力屋', category: '購物', domains: ['trplus.com.tw'], keywords: [], aliases: [] },
  { name: 'HOLA', category: '購物', domains: ['hola.com.tw'], keywords: [], aliases: [] },
  { name: '金石堂', category: '購物', domains: ['kingstone.com.tw'], keywords: ['kingstone'], aliases: [] },
  { name: '讀冊生活', category: '購物', domains: ['taaze.tw'], keywords: ['taaze'], aliases: [] },
  { name: '三民書局', category: '購物', domains: ['sanmin.com.tw'], keywords: [], aliases: [], generic: true },
  { name: '麥當勞', category: '購物', domains: ['mcdonalds.com'], keywords: ['mcdonalds'], aliases: [], global: true },
  { name: '肯德基', category: '購物', domains: ['kfcclub.com.tw'], keywords: ['kfcclub'], aliases: [] },
  { name: '星巴克', category: '購物', domains: ['starbucks.com.tw'], keywords: ['starbucks'], aliases: [], global: true },
  { name: '摩斯漢堡', category: '購物', domains: ['mos.com.tw'], keywords: [], aliases: [] },
  { name: '必勝客', category: '購物', domains: ['pizzahut.com.tw'], keywords: ['pizzahut'], aliases: [], global: true },
  { name: '達美樂', category: '購物', domains: ['dominos.com.tw'], keywords: ['dominos'], aliases: [], global: true },
  { name: '路易莎咖啡', category: '購物', domains: ['louisacoffee.co'], keywords: ['louisacoffee'], aliases: [] },
  { name: 'OPENTIX 兩廳院售票', category: '購物', domains: ['opentix.life'], keywords: ['opentix'], aliases: [] },
  { name: '遠大售票', category: '購物', domains: ['ticketplus.com.tw'], keywords: ['ticketplus'], aliases: [] },
  { name: '樂屋網', category: '購物', domains: ['rakuya.com.tw'], keywords: ['rakuya'], aliases: [] },
  { name: '信義房屋', category: '購物', domains: ['sinyi.com.tw', 'sinyiglobal.com'], keywords: [], aliases: [] },
  { name: '永慶房屋', category: '購物', domains: ['yungching.com.tw'], keywords: ['yungching'], aliases: [] },
  { name: '住商不動產', category: '購物', domains: ['hbhousing.com.tw'], keywords: [], aliases: [] },
  { name: 'yes123 求職網', category: '購物', domains: ['yes123.com.tw'], keywords: [], aliases: [] },
  { name: '518 熊班', category: '購物', domains: ['518.com.tw'], keywords: [], aliases: [] },
  { name: 'Cake 求職', category: '購物', domains: ['cake.me'], keywords: [], aliases: [] },
  { name: 'eBay', category: '購物', domains: ['ebay.com'], keywords: [], aliases: [], global: true },
  { name: 'Etsy', category: '購物', domains: ['etsy.com'], keywords: [], aliases: [], global: true },
  // 交通旅遊
  { name: '雄獅旅遊', category: '交通旅遊', domains: ['liontravel.com'], keywords: ['liontravel'], aliases: [] },
  { name: '易遊網', category: '交通旅遊', domains: ['eztravel.com.tw'], keywords: ['eztravel'], aliases: [] },
  { name: '可樂旅遊', category: '交通旅遊', domains: ['colatour.com.tw'], keywords: ['colatour'], aliases: [] },
  { name: '東南旅遊', category: '交通旅遊', domains: ['settour.com.tw'], keywords: ['settour'], aliases: [] },
  { name: '燦星旅遊', category: '交通旅遊', domains: ['startravel.com.tw'], keywords: [], aliases: [] },
  { name: 'Expedia', category: '交通旅遊', domains: ['expedia.com.tw'], keywords: ['expedia'], aliases: [], global: true },
  { name: 'Hotels.com', category: '交通旅遊', domains: ['hotels.com'], keywords: [], aliases: [], generic: true, global: true },
  { name: 'Skyscanner', category: '交通旅遊', domains: ['skyscanner.com.tw'], keywords: ['skyscanner'], aliases: [], global: true },
  { name: '日本航空', category: '交通旅遊', domains: ['jal.co.jp'], keywords: [], aliases: [], global: true },
  { name: '全日空', category: '交通旅遊', domains: ['ana.co.jp'], keywords: [], aliases: [], global: true },
  { name: '樂桃航空', category: '交通旅遊', domains: ['flypeach.com'], keywords: [], aliases: [], global: true },
  { name: '酷航', category: '交通旅遊', domains: ['flyscoot.com'], keywords: [], aliases: [], global: true },
  { name: '捷星航空', category: '交通旅遊', domains: ['jetstar.com'], keywords: ['jetstar'], aliases: [], global: true },
  { name: '華信航空', category: '交通旅遊', domains: ['mandarin-airlines.com'], keywords: [], aliases: [] },
  { name: '立榮航空', category: '交通旅遊', domains: ['uniair.com.tw'], keywords: ['uniair'], aliases: [] },
  { name: '統聯客運', category: '交通旅遊', domains: ['ubus.com.tw'], keywords: [], aliases: [] },
  { name: '國光客運', category: '交通旅遊', domains: ['kingbus.com.tw'], keywords: ['kingbus'], aliases: [] },
  { name: '和運租車', category: '交通旅遊', domains: ['easyrent.com.tw'], keywords: ['easyrent'], aliases: [] },
  { name: 'iRent', category: '交通旅遊', domains: ['irentcar.com.tw'], keywords: ['irentcar'], aliases: [] },
  { name: '格上租車', category: '交通旅遊', domains: ['car-plus.com.tw'], keywords: [], aliases: [] },
  { name: '台灣大車隊', category: '交通旅遊', domains: ['55688.com.tw'], keywords: [], aliases: [] },
  { name: 'Gogoro', category: '交通旅遊', domains: ['gogoro.com'], keywords: ['gogoro'], aliases: [], global: true },
  { name: 'YouBike 微笑單車', category: '交通旅遊', domains: ['youbike.com.tw', 'youbike2.com'], keywords: ['youbike'], aliases: [] },
  { name: 'WeMo Scooter', category: '交通旅遊', domains: ['wemoscooter.com'], keywords: ['wemoscooter'], aliases: [] },
  // 公用事業
  { name: '大台北瓦斯', category: '公用事業', domains: ['taipeigas.com.tw'], keywords: [], aliases: ['大台北瓦斯'] },
  { name: '欣欣天然氣', category: '公用事業', domains: ['shinshingas.com.tw'], keywords: [], aliases: ['欣欣天然氣'] },
  { name: '新海瓦斯', category: '公用事業', domains: ['shinhaigas.com.tw'], keywords: [], aliases: ['新海瓦斯'] },
  { name: '陽明山瓦斯', category: '公用事業', domains: ['ymsgas.com.tw'], keywords: [], aliases: ['陽明山瓦斯'] },
  { name: '欣湖天然氣', category: '公用事業', domains: ['shinhugas.com.tw'], keywords: [], aliases: ['欣湖天然氣'] },
  // 新聞媒體
  { name: '聯合新聞網', category: '新聞媒體', domains: ['udn.com'], keywords: ['udnnews',  'newsudn'], aliases: [] },
  { name: '自由時報', category: '新聞媒體', domains: ['ltn.com.tw'], keywords: [], aliases: [] },
  { name: '中時新聞網', category: '新聞媒體', domains: ['chinatimes.com'], keywords: ['chinatimes'], aliases: [] },
  { name: 'ETtoday 新聞雲', category: '新聞媒體', domains: ['ettoday.net'], keywords: ['ettoday'], aliases: [] },
  { name: '三立新聞網', category: '新聞媒體', domains: ['setn.com'], keywords: [], aliases: [] },
  { name: 'TVBS 新聞', category: '新聞媒體', domains: ['tvbs.com.tw'], keywords: [], aliases: [] },
  { name: '中央社', category: '新聞媒體', domains: ['cna.com.tw'], keywords: [], aliases: [] },
  { name: '風傳媒', category: '新聞媒體', domains: ['storm.mg'], keywords: [], aliases: [], generic: true },
  { name: '今周刊', category: '新聞媒體', domains: ['businesstoday.com.tw'], keywords: ['businesstoday'], aliases: [] },
  { name: '天下雜誌', category: '新聞媒體', domains: ['cw.com.tw'], keywords: [], aliases: [] },
  { name: 'CMoney', category: '新聞媒體', domains: ['cmoney.tw'], keywords: ['cmoney'], aliases: [] },
  { name: '鉅亨網', category: '新聞媒體', domains: ['cnyes.com'], keywords: ['cnyes'], aliases: [] },
  { name: '工商時報', category: '新聞媒體', domains: ['ctee.com.tw'], keywords: [], aliases: [] },
  { name: 'NOWnews', category: '新聞媒體', domains: ['nownews.com'], keywords: ['nownews'], aliases: [] },
  { name: '鏡週刊', category: '新聞媒體', domains: ['mirrormedia.mg'], keywords: ['mirrormedia'], aliases: [] },
  { name: '公視', category: '新聞媒體', domains: ['pts.org.tw'], keywords: [], aliases: [] },
  { name: '民視新聞', category: '新聞媒體', domains: ['ftvnews.com.tw'], keywords: ['ftvnews'], aliases: [] },
  { name: '東森新聞', category: '新聞媒體', domains: ['ebc.net.tw'], keywords: [], aliases: [] },
  { name: 'CTWANT', category: '新聞媒體', domains: ['ctwant.com'], keywords: ['ctwant'], aliases: [] },
  { name: '商業周刊', category: '新聞媒體', domains: ['businessweekly.com.tw'], keywords: ['businessweekly'], aliases: [] },
  { name: '關鍵評論網', category: '新聞媒體', domains: ['thenewslens.com'], keywords: ['thenewslens'], aliases: [] },
  { name: '報導者', category: '新聞媒體', domains: ['twreporter.org'], keywords: ['twreporter'], aliases: [] },
  { name: 'MoneyDJ', category: '新聞媒體', domains: ['moneydj.com'], keywords: ['moneydj'], aliases: [] },
  { name: '財訊', category: '新聞媒體', domains: ['wealth.com.tw'], keywords: [], aliases: [], generic: true },
  { name: '遠見雜誌', category: '新聞媒體', domains: ['gvm.com.tw'], keywords: [], aliases: [] },
  { name: '數位時代', category: '新聞媒體', domains: ['bnext.com.tw'], keywords: [], aliases: [] },
  { name: 'iThome', category: '新聞媒體', domains: ['ithome.com.tw'], keywords: ['ithome'], aliases: [] },
  { name: '中天新聞', category: '新聞媒體', domains: ['ctitv.com.tw'], keywords: [], aliases: [] },
  { name: '台視新聞', category: '新聞媒體', domains: ['ttv.com.tw'], keywords: [], aliases: [] },
  { name: '華視新聞', category: '新聞媒體', domains: ['cts.com.tw'], keywords: [], aliases: [] },
  { name: '中央廣播電台', category: '新聞媒體', domains: ['rti.org.tw'], keywords: [], aliases: [] },
  { name: '新頭殼', category: '新聞媒體', domains: ['newtalk.tw'], keywords: [], aliases: [], generic: true },
  { name: '上報', category: '新聞媒體', domains: ['upmedia.mg'], keywords: ['upmedia'], aliases: [] },
  { name: '壹蘋新聞網', category: '新聞媒體', domains: ['nextapple.com'], keywords: ['nextapple'], aliases: [] },
  { name: 'MSN', category: '新聞媒體', domains: ['msn.com'], keywords: [], aliases: [] },
  // 事實查核：常引用詐騙內容來破解，不要誤判
  { name: '台灣事實查核中心', category: '新聞媒體', domains: ['tfc-taiwan.org.tw'], generic: true, keywords: [], aliases: [] },
  { name: 'MyGoPen', category: '新聞媒體', domains: ['mygopen.com'], generic: true, keywords: [], aliases: [] },
  { name: 'Cofacts 真的假的', category: '新聞媒體', domains: ['cofacts.tw'], generic: true, keywords: [], aliases: [] },
  // 遊戲點數
  { name: 'MyCard', category: '遊戲點數', domains: ['mycard520.com.tw'], keywords: ['mycard'], aliases: [] },
  { name: 'GASH 樂點', category: '遊戲點數', domains: ['gashpoint.com'], keywords: ['gashpoint'], aliases: [] },
  { name: '遊戲橘子', category: '遊戲點數', domains: ['gamania.com'], keywords: ['gamania'], aliases: [] },
  { name: 'beanfun!', category: '遊戲點數', domains: ['beanfun.com'], keywords: ['beanfun'], aliases: [] },
  { name: 'Garena', category: '遊戲點數', domains: ['garena.tw', 'garena.com'], keywords: ['garena'], aliases: [], global: true },
  { name: '巴哈姆特', category: '遊戲點數', domains: ['gamer.com.tw'], keywords: [], aliases: [], generic: true },
  { name: 'PlayStation', category: '遊戲點數', domains: ['playstation.com'], keywords: ['playstation'], aliases: [], global: true },
  { name: 'Nintendo', category: '遊戲點數', domains: ['nintendo.com'], keywords: ['nintendo'], aliases: [], global: true },
  // 加密貨幣
  { name: 'OKX', category: '加密貨幣', domains: ['okx.com'], keywords: [], aliases: [], global: true },
  { name: 'Bybit', category: '加密貨幣', domains: ['bybit.com'], keywords: ['bybit'], aliases: [], global: true },
  { name: 'Pionex 派網', category: '加密貨幣', domains: ['pionex.com'], keywords: ['pionex'], aliases: [], global: true },
  { name: 'BingX', category: '加密貨幣', domains: ['bingx.com'], keywords: ['bingx'], aliases: [], global: true },
  { name: 'Bitget', category: '加密貨幣', domains: ['bitget.com'], keywords: ['bitget'], aliases: [], global: true },
  { name: 'KuCoin', category: '加密貨幣', domains: ['kucoin.com'], keywords: ['kucoin'], aliases: [], global: true },
  { name: 'Crypto.com', category: '加密貨幣', domains: ['crypto.com'], keywords: [], aliases: [], generic: true, global: true },
  { name: 'Kraken', category: '加密貨幣', domains: ['kraken.com'], keywords: [], aliases: [], generic: true, global: true },
  { name: 'Bitfinex', category: '加密貨幣', domains: ['bitfinex.com'], keywords: ['bitfinex'], aliases: [], global: true },
  { name: 'HTX', category: '加密貨幣', domains: ['htx.com'], keywords: [], aliases: [], global: true },
  { name: 'MEXC', category: '加密貨幣', domains: ['mexc.com'], keywords: [], aliases: [], global: true },
  { name: 'XREX', category: '加密貨幣', domains: ['xrex.io'], keywords: [], aliases: [], global: true },
  { name: 'HOYA BIT', category: '加密貨幣', domains: ['hoyabit.com'], keywords: ['hoyabit'], aliases: [], global: true },
  // 網路服務
  { name: 'Zoom', category: '網路服務', domains: ['zoom.us'], keywords: [], aliases: [], global: true },
  { name: 'Dropbox', category: '網路服務', domains: ['dropbox.com'], keywords: ['dropbox'], aliases: [], global: true },
  { name: 'Adobe', category: '網路服務', domains: ['adobe.com'], keywords: ['adobe'], aliases: [], global: true },
  { name: 'Canva', category: '網路服務', domains: ['canva.com'], keywords: [], aliases: [], global: true },
  { name: 'Notion', category: '網路服務', domains: ['notion.so'], keywords: [], aliases: [], generic: true, global: true },
  { name: 'OpenAI / ChatGPT', category: '網路服務', domains: ['openai.com',  'chatgpt.com'], keywords: ['openai',  'chatgpt'], aliases: [], global: true },
  { name: 'Anthropic / Claude', category: '網路服務', domains: ['claude.ai',  'anthropic.com'], keywords: [], aliases: [], global: true },
  { name: 'Discord', category: '網路服務', domains: ['discord.com'], keywords: [], aliases: [], generic: true, global: true },
  { name: 'WeChat 微信', category: '網路服務', domains: ['wechat.com'], keywords: ['wechat'], aliases: [], global: true },
  { name: 'KKBOX', category: '網路服務', domains: ['kkbox.com'], keywords: ['kkbox'], aliases: [], global: true },
  { name: 'LINE TV', category: '網路服務', domains: ['linetv.tw'], keywords: [], aliases: [], global: true },
  { name: 'myVideo', category: '網路服務', domains: ['myvideo.net.tw'], keywords: [], aliases: [], global: true },
  { name: 'CATCHPLAY', category: '網路服務', domains: ['catchplay.com'], keywords: ['catchplay'], aliases: [], global: true },
  { name: 'DocuSign', category: '網路服務', domains: ['docusign.com'], keywords: ['docusign'], aliases: [], global: true },
  { name: 'WeTransfer', category: '網路服務', domains: ['wetransfer.com'], keywords: ['wetransfer'], aliases: [], global: true },
  { name: 'Shopify', category: '網路服務', domains: ['shopify.com'], keywords: ['shopify'], aliases: [], global: true },
  { name: 'Wix', category: '網路服務', domains: ['wix.com'], keywords: [], aliases: [], global: true },
  { name: 'Cloudflare', category: '網路服務', domains: ['cloudflare.com'], keywords: ['cloudflare'], aliases: [], global: true },

  // ───────── 日本（每個網域都出現在 2026/9 Chrome 日本熱門網站）─────────
  { name: '日本国税庁（e-Tax）', category: '政府機關', domains: ['nta.go.jp'], keywords: [], aliases: ['国税庁', 'e-Tax', 'e‑Tax', '国税電子申告', '税務署', '確定申告書等作成コーナー'], anyText: true },
  { name: '日本年金機構', category: '政府機關', domains: ['nenkin.go.jp'], keywords: [], aliases: ['日本年金機構', 'ねんきんネット'], anyText: true },
  { name: 'マイナポータル（デジタル庁）', category: '政府機關', domains: ['myna.go.jp', 'digital.go.jp'], generic: ['digital.go.jp'], keywords: [], aliases: ['マイナポータル', 'マイナポイント', 'デジタル庁'], anyText: true },
  { name: '日本警察庁', category: '政府機關', domains: ['npa.go.jp'], keywords: [], aliases: ['警察庁'], anyText: true },
  { name: '日本総務省', category: '政府機關', domains: ['soumu.go.jp'], keywords: [], aliases: ['総務省'], anyText: true },
  { name: '日本厚生労働省', category: '政府機關', domains: ['mhlw.go.jp'], keywords: [], aliases: ['厚生労働省'], anyText: true },
  { name: '日本金融庁', category: '政府機關', domains: ['fsa.go.jp'], keywords: [], aliases: ['金融庁'], anyText: true },
  { name: '日本郵便', category: '物流', domains: ['japanpost.jp'], keywords: ['japanpost'], aliases: ['日本郵便', 'ゆうパック', 'Japan Post'], anyText: true },
  { name: 'ヤマト運輸（クロネコヤマト）', category: '物流', domains: ['kuronekoyamato.co.jp'], keywords: ['kuronekoyamato'], aliases: ['ヤマト運輸', 'クロネコヤマト'], anyText: true },
  { name: '佐川急便', category: '物流', domains: ['sagawa-exp.co.jp'], keywords: ['sagawa'], aliases: ['佐川急便'], anyText: true },
  { name: '西濃運輸', category: '物流', domains: ['seino.co.jp'], keywords: [], aliases: ['西濃運輸'] },
  { name: '三井住友カード', category: '銀行', domains: ['smbc-card.com', 'vpass.ne.jp', 'vpassticket.jp'], keywords: ['smbccard'], aliases: ['三井住友カード', 'Vpass'] },
  { name: '三井住友銀行', category: '銀行', domains: ['smbc.co.jp'], keywords: ['smbc'], aliases: ['三井住友銀行'] },
  { name: '三菱UFJ（銀行・ニコス）', category: '銀行', domains: ['mufg.jp', 'mufgcard.com'], keywords: ['mufg'], aliases: ['三菱UFJ銀行', '三菱UFJニコス', 'MUFG'] },
  { name: 'みずほ銀行', category: '銀行', domains: ['mizuhobank.co.jp', 'mizuho-sc.com', 'mizuho-fg.co.jp'], keywords: ['mizuho'], aliases: ['みずほ銀行'] },
  { name: 'りそな銀行', category: '銀行', domains: ['resonabank.co.jp', 'resona-gr.co.jp', 'resona-tb.co.jp', 'resonacard.co.jp'], keywords: ['resona'], aliases: ['りそな銀行'] },
  { name: 'ゆうちょ銀行', category: '銀行', domains: ['jp-bank.japanpost.jp'], keywords: ['yucho', 'jpbank'], aliases: ['ゆうちょ銀行'], anyText: true },
  { name: 'イオンカード', category: '銀行', domains: ['aeon.co.jp', 'aeon.com'], keywords: [], aliases: ['イオンカード', 'イオン銀行'] },
  { name: 'エポスカード', category: '銀行', domains: ['eposcard.co.jp'], keywords: ['eposcard'], aliases: ['エポスカード'] },
  { name: 'JCB（日本）', category: '銀行', domains: ['jcb.co.jp'], keywords: ['myjcb'], aliases: ['JCBカード', 'MyJCB'] },
  { name: 'セゾンカード', category: '銀行', domains: ['saisoncard.co.jp'], keywords: [], aliases: ['セゾンカード'] },
  { name: '楽天カード・楽天銀行', category: '銀行', domains: ['rakuten-card.co.jp', 'rakuten-bank.co.jp', 'rakuten-bank.net'], keywords: [], aliases: ['楽天カード', '楽天銀行'] },
  { name: 'PayPay', category: '支付', domains: ['paypay.ne.jp', 'paypay-bank.co.jp', 'paypay-card.co.jp', 'paypay-sec.co.jp'], keywords: ['paypay'], aliases: ['PayPay'] },
  { name: 'SBI証券', category: '證券金融', domains: ['sbisec.co.jp'], keywords: ['sbisec'], aliases: ['SBI証券'] },
  { name: '野村證券', category: '證券金融', domains: ['nomura.co.jp'], keywords: [], aliases: ['野村證券'] },
  { name: '東京電力', category: '公用事業', domains: ['tepco.co.jp'], keywords: ['tepco'], aliases: ['東京電力'] },
  { name: '関西電力', category: '公用事業', domains: ['kepco.co.jp', 'kepco.jp'], keywords: ['kepco'], aliases: ['関西電力'] },
  { name: '東京ガス', category: '公用事業', domains: ['tokyo-gas.co.jp'], keywords: [], aliases: ['東京ガス'] },
  { name: 'NTTドコモ', category: '電信', domains: ['docomo.ne.jp'], keywords: ['docomo'], aliases: ['ドコモ', 'docomo'] },
  { name: 'au（KDDI）', category: '電信', domains: ['au.com', 'kddi.com'], keywords: ['kddi'], aliases: ['KDDI', 'au PAY'] },
  { name: 'SoftBank', category: '電信', domains: ['softbank.jp', 'softbankbb.co.jp'], keywords: ['softbank'], aliases: ['ソフトバンク'] },
  { name: 'ETC利用照会サービス', category: '公用事業', domains: ['etc-meisai.jp'], keywords: ['etcmeisai'], aliases: ['ETC利用照会'], anyText: true },
  { name: 'NEXCO東日本', category: '公用事業', domains: ['e-nexco.co.jp'], keywords: ['nexco'], aliases: ['NEXCO東日本'], anyText: true },
  { name: 'NEXCO中日本', category: '公用事業', domains: ['c-nexco.co.jp'], keywords: [], aliases: ['NEXCO中日本'], anyText: true },
  { name: 'JR東日本（えきねっと）', category: '交通旅遊', domains: ['jreast.co.jp', 'eki-net.com'], keywords: ['ekinet', 'jreast'], aliases: ['えきねっと', 'JR東日本', 'モバイルSuica'] },
  { name: 'メルカリ', category: '購物', domains: ['mercari.com'], keywords: ['mercari'], aliases: ['メルカリ'], global: true },
  { name: 'ZOZOTOWN', category: '購物', domains: ['zozo.jp'], keywords: ['zozotown'], aliases: ['ZOZOTOWN'] },
  { name: 'Yahoo! JAPAN', category: '網路服務', domains: ['yahoo.co.jp'], keywords: [], aliases: ['Yahoo! JAPAN', 'ヤフオク'], global: true },
];

// 官方平台上「任何人都能建立內容」的地方：網域是真的，但內容不代表官方。
// 很可能是官方服務、但還沒查到官方公告可以確認的網域：不判危險，只提醒從官方 App 或官網查看
// （名稱像品牌，網址規則原本會判成冒名）
export const UNCONFIRMED_SERVICE_DOMAINS = {
  'ibongift.com': { service: '統一超商「i禮讚」電子禮券', how: '請改從 i禮讚 App 或 gift.ibon.com.tw 查看票券' },
};

export const USER_CONTENT_RULES = [
  { host: 'sites.google.com', note: 'Google 協作平台網站（任何人都能建立）' },
  { host: 'docs.google.com', note: 'Google 文件／表單（任何人都能建立）' },
  { host: 'forms.gle', note: 'Google 表單短網址（任何人都能建立）' },
  { host: 'drive.google.com', note: 'Google 雲端硬碟的分享檔案（任何人都能上傳）' },
  { host: 'script.google.com', note: 'Google Apps Script 網頁（任何人都能建立）' },
  { host: 'line.me', path: /^\/(ti|R)\//i, note: 'LINE 加好友／群組邀請（任何人都能建立帳號）' },
  { host: 'liff.line.me', note: 'LINE 內嵌網頁（第三方開發者可建立）' },
  { host: 'lin.ee', note: 'LINE 官方帳號短網址（任何商家都能申請）' },
  { host: 't.me', note: 'Telegram 帳號或群組（任何人都能建立）' },
  { host: 'telegra.ph', note: 'Telegraph 文章（任何人都能匿名發布）' },
  { suffix: 'amazonaws.com', note: 'Amazon 雲端儲存空間（任何人都能放檔案）' },
  { suffix: 'googleapis.com', path: /^\/(storage|download)\//, note: 'Google 雲端儲存空間（任何人都能放檔案）' },
  { host: 'storage.googleapis.com', note: 'Google 雲端儲存空間（任何人都能放檔案）' },
  // 網域是大公司的，但表單、網頁、檔案是任何人都能放的：不能因為網域是官方就當成安全
  { host: 'forms.office.com', note: 'Microsoft 表單（任何人都能建立）' },
  { host: 'forms.cloud.microsoft', note: 'Microsoft 表單（任何人都能建立）' },
  { host: 'forms.microsoft.com', note: 'Microsoft 表單（任何人都能建立）' },
  { host: 'notion.so', path: /[0-9a-f]{32}/i, note: 'Notion 公開頁面（任何人都能建立）' },
  { host: 'www.notion.so', path: /[0-9a-f]{32}/i, note: 'Notion 公開頁面（任何人都能建立）' },
  { host: 'canva.com', path: /^\/design\//i, note: 'Canva 設計頁面（任何人都能建立）' },
  { host: 'www.canva.com', path: /^\/design\//i, note: 'Canva 設計頁面（任何人都能建立）' },
  { host: 'dropbox.com', path: /^\/(s|scl|sh)\//i, note: 'Dropbox 分享檔案（任何人都能上傳）' },
  { host: 'www.dropbox.com', path: /^\/(s|scl|sh)\//i, note: 'Dropbox 分享檔案（任何人都能上傳）' },
  { host: 'github.com', path: /\/releases\/download\//i, note: 'GitHub 上的下載檔案（任何人都能上傳）' },
];

// 自稱是政府機關時使用的名稱：出現在要求填寫付款或個資的頁面，網址卻不是 .gov.tw，就非常可疑。
export const GOV_ALIASES = [
  '停車管理處', '停車管理工程處', '停管處', '停車場管理處', '交通局', '交通部', '監理所', '監理站', '公路局', '公路總局',
  '地方稅務局', '國稅局', '財政部', '衛生福利部', '健保署', '警政署', '刑事警察局', '警察局', '法務部', '地檢署',
  '地方法院', '區公所', '市政府', '縣政府', '戶政事務所', '數位發展部', '環境部', '體育署', '教育部', '國民健康署',
  '國健署', '勞動部', '勞保局', '內政部', '經濟部', '行政院', '國庫署', '鄉公所', '鎮公所', '市公所',
];

// 台灣常被冒用的政府補助／發放名目：頁面提到它們，就等於自稱是政府（真正的活動網站都在 .gov.tw）
export const GOV_PROGRAMS = [
  '普發現金', '普發一萬', '普發6000', '運動幣', '動滋券', '健康幣', '振興券', '三倍券', '五倍券', '國旅券', '藝FUN券',
  '農遊券', '客庄券', '租金補貼', '育兒津貼', '電費補貼', '紓困金', '紓困補助', '防疫補助',
];

// 「領獎型」誘餌：中獎、抽獎、點數到期、補助領取（搭配付款或驗證碼要求時非常可疑）
export const BENEFIT_THEMES = [
  ...GOV_PROGRAMS, '中獎', '抽獎', '抽中', '恭喜您', '恭喜你', '幸運轉盤', '獲得獎品', '獎金', '獎品', '免費領取',
  '限時領取', '領取資格', '點數即將到期', '點數到期', '點數兌換', '紅利點數', '紅利兌換', '里程即將到期', '到期失效',
  '回饋金', '補助款', '退費', '發票中獎', '領獎',
  '還付金', '還付', '給付金', '当選', 'ポイント失効', 'refund', 'reward', 'prize', 'gift card', 'congratulations',
];

/**
 * 機構自己的短網址：查到的是銀行網頁摘要、新聞報導或賣家在用，還沒直接看到機構的公告原文，而且短網址本來就看不出會連到哪裡，
 * 所以不標成官方，只是不再說它「假冒」。確認公告原文後，才能搬進上面的官方清單。
 */
export const OWN_SHORT_HOSTS = {
  'cht.tw': '中華電信',
  'cathaybk.tw': '國泰世華銀行',
  'esun.co': '玉山銀行',
  'shp.ee': '蝦皮購物',
};

/** 網站是真的，但上面的網頁、影片、App 誰都能放：只在檢查訊息裡的連結時使用（直接逛這些網站時照常當官方網站） */
export const OPEN_PLACES = [
  { re: /^(?:[a-z0-9-]+\.)?(?:facebook\.com|fb\.com|fb\.me|fb\.watch)$/, name: 'Facebook', what: '專頁、社團和貼文' },
  { re: /^(?:[a-z0-9-]+\.)?instagram\.com$/, name: 'Instagram', what: '帳號和貼文' },
  { re: /^(?:[a-z0-9-]+\.)?threads\.(?:net|com)$/, name: 'Threads', what: '帳號和貼文' },
  { re: /^(?:[a-z0-9-]+\.)?tiktok\.com$/, name: 'TikTok', what: '帳號和影片' },
  { re: /^(?:(?:www|m|mobile)\.)?(?:x|twitter)\.com$/, name: 'X', what: '帳號和貼文' },
  { re: /^(?:(?:www|m)\.)?(?:youtube\.com|youtu\.be)$/, name: 'YouTube', what: '頻道和影片' },
  { re: /^play\.google\.com$/, path: /^\/store\/apps/, name: 'Google 的 App 商店', what: 'App' },
  { re: /^apps\.apple\.com$/, path: /\/app\//, name: 'Apple 的 App 商店', what: 'App' },
];

// 詐騙繳費頁常見名目（刻意不放「逾期」「未繳」「包裹」這類一般商店也常用的字，降低誤判）
export const PAYMENT_THEMES = [
  '停車費', '停車繳費', '路邊停車', '逾期未繳', '尚未繳納', '補繳', '欠費', '滯納金', '罰單', '罰鍰', '交通違規',
  '通行費', 'eTag', '重新投遞', '投遞失敗', '地址不完整', '地址有誤', '包裹滯留', '關稅', '退稅', '稅款',
  '健保費', '電費', '水費', '瓦斯費', '帳戶凍結', '帳戶異常', '解除分期', '驗證身分', '驗證身份', '保證金', '解凍金',
  '退款', '重複繳款', '重複扣款', '重複付款', '帳單異常',
  // 日文
  '未納', '未払い', '滞納', '差し押さえ', '再配達', '配達できませんでした', '不在通知', '利用停止', '料金のお支払い', '本人確認',
  // 英文
  'unpaid', 'overdue', 'outstanding balance', 'toll', 'redelivery', 'delivery failed', 'package could not be delivered', 'account suspended',
];

// 「要你付錢」的文字線索：轉帳／匯款指示、超商代碼、加密貨幣
export const TRANSFER_KEYWORDS = [
  '轉帳', '匯款', '轉入帳號', '匯入帳號', '收款帳號', '虛擬帳號', 'ATM', '銀行代碼', '銀行代號', '戶名', '無摺存款',
];
export const STORE_CODE_KEYWORDS = ['超商代碼', '繳費代碼', '代碼繳費', 'ibon', 'FamiPort', 'Life-ET', 'OK go', '超商條碼'];
export const CRYPTO_KEYWORDS = ['USDT', 'TRC20', 'TRC-20', 'ERC20', 'ERC-20', '泰達幣', '錢包地址', '虛擬貨幣', '比特幣'];

// 假投資導流頁：合法投顧不得保證獲利，所以這些「保證」字眼本身就是違法招攬的跡象
export const INVESTMENT_GUARANTEE = [
  '保證獲利', '穩賺不賠', '穩賺', '零風險', '無風險投資', '保本保息', '保證收益', '帶單', '內線消息', '日賺', '月賺', '包賺',
  '必漲', '獲利保證', '虧損全賠', '保證翻倍',
];
export const INVESTMENT_HYPE = [
  '飆股', '漲停', '翻倍', '高報酬', '投資群組', '股票群組', '免費領取', '老師帶', '投資顧問', '勝率', '主力', '抄底', '加入群組',
];
// 這些字出現多次，通常是新聞或防詐宣導頁在「報導」詐騙，不是詐騙頁本身
export const ANTI_FRAUD_WORDS = ['詐騙', '詐團', '詐欺', '警方', '165', '受害', '被騙', '報案', '防詐'];
