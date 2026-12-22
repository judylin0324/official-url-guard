// 政府發錢（普發現金、地方加碼）的現況，以及各縣市政府的官方網域。
//
// ⚠ 這份資料有時效性。更新時請改 asOf，並遵守兩條規則：
//   1. confirmed: true＝主辦機關自己的網站寫的；只有新聞報導的寫 false，畫面會標示「依新聞報導」。查不到就寫查不到。
//   2. site 只能是 .gov.tw／.gov.taipei（test/handout.test.mjs 會擋下其他網域）。官網還沒公布就寫 null，不要用猜的，
//      也不要拿上一輪的網址代替。
//
// 這份資料只用來「顯示說明」與「提高警覺」，不會讓任何網站變成官方：網站是不是官方，只看網域。

/** 22 縣市政府的官方網域（2026-12-22 逐一核對：每一個都在搜尋結果中看到該政府自己的頁面） */
export const LOCAL_GOVS = [
  { place: '基隆市', domain: 'klcg.gov.tw' },
  { place: '臺北市', domain: 'gov.taipei' },
  { place: '新北市', domain: 'ntpc.gov.tw' },
  { place: '桃園市', domain: 'tycg.gov.tw' },
  { place: '新竹市', domain: 'hccg.gov.tw' },
  { place: '新竹縣', domain: 'hsinchu.gov.tw' },
  { place: '苗栗縣', domain: 'miaoli.gov.tw' },
  { place: '臺中市', domain: 'taichung.gov.tw' },
  { place: '彰化縣', domain: 'chcg.gov.tw' },
  { place: '南投縣', domain: 'nantou.gov.tw' },
  { place: '雲林縣', domain: 'yunlin.gov.tw' },
  { place: '嘉義市', domain: 'chiayi.gov.tw' },
  { place: '嘉義縣', domain: 'cyhg.gov.tw' },
  { place: '臺南市', domain: 'tainan.gov.tw' },
  { place: '高雄市', domain: 'kcg.gov.tw' },
  { place: '屏東縣', domain: 'pthg.gov.tw' },
  { place: '宜蘭縣', domain: 'e-land.gov.tw' },
  { place: '花蓮縣', domain: 'hl.gov.tw' },
  { place: '臺東縣', domain: 'taitung.gov.tw' },
  { place: '澎湖縣', domain: 'penghu.gov.tw' },
  { place: '金門縣', domain: 'kinmen.gov.tw' },
  { place: '連江縣', domain: 'matsu.gov.tw' },
];

// status：planned 規劃中（還沒通過）｜announced 已公告、還沒開始｜open 開放中｜closed 已結束
//         ｜yearly 每年例行（電廠、工業區回饋金），不是普發，日期由公所決定
//         ｜void 只是提案或政見、沒有核定，根本領不到（詐騙很愛拿這種新聞來騙人）
// notBefore：在這一天之前「不可能」已經開放，早於這天還叫你登記的一定是假的。寧可寫早一點。
//            過了這天而資料沒更新，畫面會改成「請到官網確認」，不會再說「還沒開放」。
// closes：最後一天
// noSms：主辦機關自己寫明「不會用簡訊要你點連結」時的原文出處
export const HANDOUTS = {
  asOf: '2026-12-22',
  items: [
    {
      // 財政部 2026-12-04 新聞稿、行政院院會議案（兩份原文都讀過）。
      // 立法院 12/18 同意先行動支後可能提早，所以 notBefore 抓比媒體寫的 1/20、1/25 更早
      id: 'central-116', scope: 'central', place: '全國', issuer: '財政部', office: '財政部', officeSite: 'mof.gov.tw',
      title: '普發現金 1 萬元（116 年度）', amount: 10000, status: 'planned', confirmed: true,
      site: null, notBefore: '2027-01-05',
      when: '財政部說「尚未開始發放」，發放日由行政院指定，官方網站也「目前尚未公布」',
      how: '規劃 5 種領法：直接入帳、登記入帳、ATM 領現、郵局領現、造冊發放。上一輪登記只問身分證號（或居留證號）、健保卡號、金融機構代碼與帳號',
      sources: ['https://www.mof.gov.tw/singlehtml/384fb3077bb349ea973e7fc6f13b6974?cntId=78beacb247c84f02a108b61f890e54b4',
        'https://www.ey.gov.tw/Page/448DE008087A1971/331daa62-8dc4-4de4-8379-ab7f9545b4d5'],
    },
    {
      id: 'central-20000', scope: 'central', place: '全國', issuer: '立法院', office: '財政部', officeSite: 'mof.gov.tw',
      title: '中央普發 2 萬元（立法院版特別條例）', amount: 20000, status: 'void', confirmed: false,
      site: null,
      when: '立法院 2026/11/20 三讀，行政院長 12/4 宣布不副署，沒有生效，也沒有任何領取管道',
      how: '現在領不到。說可以登記領 2 萬元的都是假的',
      sources: ['https://www.storm.mg/lifestyle/11192614'],
    },
    {
      id: 'hualien-20000', scope: 'local', place: '花蓮縣', issuer: '花蓮縣政府', office: '花蓮縣政府', officeSite: 'hl.gov.tw',
      title: '花蓮縣 每人 2 萬元', amount: 20000, status: 'planned', confirmed: false,
      site: null, notBefore: '2027-02-01',
      when: '這是縣長當選人的承諾，還要送縣議會審查，說最快 2027 年 3 月。縣府網站查不到公告',
      how: '領取辦法還沒公布',
      sources: ['https://www.storm.mg/lifestyle/11192614', 'https://news.tvbs.com.tw/life/4067956'],
    },
    {
      id: 'hsinchu-city-6000', scope: 'local', place: '新竹市', issuer: '新竹市政府', office: '新竹市政府', officeSite: 'hccg.gov.tw',
      title: '新竹市 每人 6,000 元', amount: 6000, status: 'planned', confirmed: true,
      site: null, notBefore: '2027-01-05',
      when: '追加預算還要市議會通過，市府預計 2027 年第一季發放',
      how: '領取辦法還沒公布。上一輪（5,000 元）沒有申請網站，線上只能用「新竹通」App 登記',
      sources: ['https://dep-finance.hccg.gov.tw/ch/home.jsp?id=13&parentpath=0%2C2&mcustomize=municipalnews_view.jsp&toolsflag=Y&dataserno=411a951c-b55d-43d7-8479-0901871f1f8f&t=MunicipalNews&mserno=201604290002',
        'https://www.nownews.com/news/6901192'],
    },
    {
      // 公所公告原文讀過（2026-12-01）
      id: 'haiduan-10000', scope: 'local', place: '海端鄉', county: '臺東縣', issuer: '海端鄉公所', office: '臺東縣海端鄉公所', officeSite: 'haiduau.gov.tw',
      title: '臺東縣海端鄉 每人 1 萬元', amount: 10000, status: 'announced', confirmed: true,
      site: null, notBefore: '2027-01-23', closes: '2027-02-26',
      when: '2027/1/23 在各村辦公處發放，1/24 起到公所社會課領，2/26 下午 4:30 截止',
      how: '只能現場領：本人帶身分證正本和印章。沒有網路登記。公所公告寫明不會用簡訊要你點連結或輸入銀行帳號',
      noSms: true,
      sources: ['https://www.haiduau.gov.tw/home/index.php/2019-08-18-02-33-42/2535-1-116-1-23'],
    },
    {
      // 公所「發放要點」原文讀過（2026-12-11 發布）。新聞寫的「1/23 開放」是錯的
      id: 'yanping-5000', scope: 'local', place: '延平鄉', county: '臺東縣', issuer: '延平鄉公所', office: '臺東縣延平鄉公所', officeSite: 'ttypg.gov.tw',
      title: '臺東縣延平鄉 每人 5,000 元', amount: 5000, status: 'announced', confirmed: true,
      site: null, notBefore: '2027-01-16', closes: '2027-01-30',
      when: '2027/1/16 在各村活動中心發放，1/17 到 1/30 到鄉公所社會服務課領，逾期不補發',
      how: '只能現場領：本人帶身分證正本和印章。沒有網路登記',
      sources: ['https://www.ttypg.gov.tw/home/index.php/news-2/3843-2026-12-11-03-53-11'],
    },
    {
      id: 'toucheng-3000', scope: 'local', place: '頭城鎮', county: '宜蘭縣', issuer: '頭城鎮公所', office: '宜蘭縣頭城鎮公所', officeSite: 'toucheng.e-land.gov.tw',
      title: '宜蘭縣頭城鎮 每人 3,000 元', amount: 3000, status: 'closed', confirmed: false,
      site: null, closes: '2026-11-01',
      when: '一般鎮民 2026/11/1 已截止，逾期視同放棄。只剩 2026/12/31 前出生的新生兒可以辦到 2027/1/31',
      how: '新生兒由家長到鎮公所社會課臨櫃辦理，沒有網路登記。說其他人還能「補領」的，請先打電話問鎮公所',
      sources: ['https://www.nownews.com/news/6886381', 'https://www.nownews.com/news/6897796'],
    },
    {
      id: 'linnei-3600', scope: 'local', place: '林內鄉', county: '雲林縣', issuer: '林內鄉公所', office: '雲林縣林內鄉公所', officeSite: 'linnei.yunlin.gov.tw',
      title: '雲林縣林內鄉 每人 3,600 元', amount: 3600, status: 'open', confirmed: true,
      site: null, closes: '2026-12-31',
      when: '最後階段到 2026/12/31 截止（截止日依新聞報導）',
      how: '只收紙本申請，用匯款或支票領取，沒有網路登記。公所社會課 05-5892001 分機 253',
      sources: ['https://linnei.yunlin.gov.tw/News_Content.aspx?n=4066&sms=12649&s=596553', 'https://www.nownews.com/news/6902476'],
    },
    {
      id: 'huatan-6000', scope: 'local', place: '花壇鄉', county: '彰化縣', issuer: '花壇鄉公所', office: '彰化縣政府', officeSite: 'chcg.gov.tw',
      title: '彰化縣花壇鄉 每人 6,000 元', amount: 6000, status: 'closed', confirmed: false,
      site: null, closes: '2026-11-30',
      when: '2026/11/30 已截止補領',
      how: '現在說還能「補領」的，請先打電話問花壇鄉公所，不要點連結',
      sources: ['https://www.nownews.com/news/6882100'],
    },
    {
      id: 'zhutang-3000', scope: 'local', place: '竹塘鄉', county: '彰化縣', issuer: '竹塘鄉公所', office: '彰化縣政府', officeSite: 'chcg.gov.tw',
      title: '彰化縣竹塘鄉 每人 3,000 元', amount: 3000, status: 'closed', confirmed: false,
      site: null, closes: '2026-12-15',
      when: '2026/12/15 已截止，公所說逾期視同放棄、不補發',
      how: '現在說還能「補領」的，請先打電話問竹塘鄉公所，不要點連結',
      sources: ['https://www.nownews.com/news/6898974'],
    },
    // ── 每年例行的回饋金、福利金（電廠、工業區）：不是普發，但鄉民每年都會領到，詐騙也會拿來用 ──
    {
      id: 'xianxi-yearly', scope: 'local', place: '線西鄉', county: '彰化縣', issuer: '線西鄉公所', office: '彰化縣政府', officeSite: 'chcg.gov.tw',
      title: '彰化縣線西鄉 生活福利金', amount: null, status: 'yearly', confirmed: false,
      site: null,
      when: '2026 年每人 2,500 元，7/20 起在各村活動中心發放。2027 年鄉長說規劃每人 2,000 元，還沒看到公告',
      how: '在村活動中心現場領。日期和資格請打電話問線西鄉公所',
      sources: ['https://news.pts.org.tw/article/818443', 'https://udn.com/news/story/7325/9639000'],
    },
    {
      id: 'shengang-yearly', scope: 'local', place: '伸港鄉', county: '彰化縣', issuer: '伸港鄉公所', office: '彰化縣政府', officeSite: 'chcg.gov.tw',
      title: '彰化縣伸港鄉 生活扶助金 每年每人 1,000 元', amount: 1000, status: 'yearly', confirmed: false,
      site: null,
      when: '依鄉公所自治條例，每年以 4/1 設籍為準，由公所擇期發放。2026、2027 年的發放日期我們沒查到',
      how: '到各村指定地點現場領；要匯款的，依規定每年 4 到 5 月向村辦公處或公所民政課申請',
      sources: ['https://files.chcg.gov.tw/files/彰化縣伸港鄉發放居民生活扶助金自治條例_67_1100225.pdf', 'https://udn.com/news/story/7325/9409842'],
    },
    {
      id: 'mailiao-yearly', scope: 'local', place: '麥寮鄉', county: '雲林縣', issuer: '麥寮鄉公所', office: '雲林縣政府', officeSite: 'yunlin.gov.tw',
      title: '雲林縣麥寮鄉 六輕敦親睦鄰基金 每年每人 7,200 元', amount: 7200, status: 'yearly', confirmed: false,
      site: null,
      when: '往年都在農曆年前匯入帳戶。這一次的日期我們沒查到公告',
      how: '有設籍年限等資格。往年是匯入已登記的帳戶，外配、新生兒等要到公所申請；請打電話問麥寮鄉公所',
      sources: ['https://www.ctee.com.tw/news/20231017701527-431401', 'https://ec.ltn.com.tw/article/breakingnews/4181755'],
    },
    {
      id: 'taipei-void', scope: 'local', place: '臺北市', issuer: '臺北市政府', office: '臺北市政府', officeSite: 'gov.taipei',
      title: '臺北市 普發現金', amount: null, status: 'void', confirmed: true, site: null,
      when: '只是議員提案，市府財政局公開說明沒有普發的條件',
      how: '現在領不到。說可以登記的都是假的',
      sources: ['https://www.gov.taipei/News_Content.aspx?n=F0DDAF49B89E9413&sms=72544237BBE4C5F6&s=7B62B037A1DF5CBA'],
    },
    {
      id: 'taichung-void', scope: 'local', place: '臺中市', issuer: '臺中市政府', office: '臺中市政府', officeSite: 'taichung.gov.tw',
      title: '臺中市 普發現金', amount: null, status: 'void', confirmed: true, site: null,
      when: '只有政見和議員提案，沒有金額也沒有預算，市府說目前沒有餘裕',
      how: '現在領不到。說可以登記的都是假的',
      sources: ['https://www.taichung.gov.tw/8868/8872/9962/3142733'],
    },
  ],
};
