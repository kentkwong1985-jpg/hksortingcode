// Simplified -> Traditional Chinese character map focused on Hong Kong addresses,
// estates, courts, buildings, streets, and districts.
const SIMP_TO_TRAD_MAP: Record<string, string> = {
  门: '門',
  区: '區',
  湾: '灣',
  东: '東',
  龙: '龍',
  岛: '島',
  满: '滿',
  宝: '寶',
  兴: '興',
  爱: '愛',
  珑: '瓏',
  泽: '澤',
  丰: '豐',
  悦: '悅',
  丽: '麗',
  华: '華',
  荣: '榮',
  辉: '輝',
  荟: '薈',
  凯: '凱',
  汇: '匯',
  晋: '晉',
  轩: '軒',
  阁: '閣',
  园: '園',
  厦: '廈',
  楼: '樓',
  层: '層',
  铺: '鋪',
  号: '號',
  径: '徑',
  围: '圍',
  镇: '鎮',
  坝: '壩',
  岭: '嶺',
  桥: '橋',
  头: '頭',
  边: '邊',
  顶: '頂',
  滩: '灘',
  屿: '嶼',
  环: '環',
  观: '觀',
  黄: '黃',
  启: '啟',
  云: '雲',
  乐: '樂',
  蓝: '藍',
  钻: '鑽',
  广: '廣',
  场: '場',
  铁: '鐵',
  铜: '銅',
  锣: '鑼',
  锦: '錦',
  维: '維',
  亚: '亞',
  国: '國',
  际: '際',
  会: '會',
  业: '業',
  产: '產',
  银: '銀',
  邮: '郵',
  电: '電',
  旧: '舊',
  圣: '聖',
  贤: '賢',
  义: '義',
  礼: '禮',
  诚: '誠',
  实: '實',
  欢: '歡',
  庆: '慶',
  宁: '寧',
  静: '靜',
  洁: '潔',
  净: '淨',
  兰: '蘭',
  莲: '蓮',
  枫: '楓',
  杨: '楊',
  树: '樹',
  岗: '崗',
  涛: '濤',
  滨: '濱',
  济: '濟',
  润: '潤',
  浅: '淺',
  远: '遠',
  后: '後',
  内: '內',
  侧: '側',
  间: '間',
  对: '對',
  户: '戶',
  厅: '廳',
  馆: '館',
  庙: '廟',
  乡: '鄉',
  县: '縣',
  关: '關',
  车: '車',
  轮: '輪',
  机: '機',
  飞: '飛',
  过: '過',
  进: '進',
  归: '歸',
  来: '來',
  运: '運',
  递: '遞',
  处: '處',
  办: '辦',
  员: '員',
  学: '學',
  医: '醫',
  护: '護',
  卫: '衛',
  绿: '綠',
  红: '紅',
  阳: '陽',
  阴: '陰',
  风: '風',
  雾: '霧',
  热: '熱',
  凉: '涼',
  冻: '凍',
  温: '溫',
  湿: '濕',
  时: '時',
  钟: '鐘',
  点: '點',
  万: '萬',
  亿: '億',
  两: '兩',
  双: '雙',
  单: '單',
  独: '獨',
  专: '專',
  众: '眾',
  队: '隊',
  组: '組',
  团: '團',
  属: '屬',
  类: '類',
  种: '種',
  样: '樣',
  条: '條',
  个: '個',
  张: '張',
  块: '塊',
  节: '節',
  辆: '輛',
  栋: '棟',
  柜: '櫃',
  书: '書',
  画: '畫',
  图: '圖',
  记: '記',
  传: '傳',
  闻: '聞',
  报: '報',
  杂: '雜',
  纸: '紙',
  笔: '筆',
  权: '權',
  补: '補',
  贴: '貼',
  奖: '獎',
  规: '規',
  准: '準',
  复: '復',
  验: '驗',
  检: '檢',
  评: '評',
  价: '價',
  费: '費',
  资: '資',
  钱: '錢',
  币: '幣',
  账: '賬',
  税: '稅',
  储: '儲',
  贷: '貸',
  还: '還',
  证: '證',
  签: '簽',
  约: '約',
  议: '議',
  谈: '談',
  决: '決',
  选: '選',
  择: '擇',
  买: '買',
  卖: '賣',
  购: '購',
  销: '銷',
  订: '訂',
  货: '貨',
  摊: '攤',
  档: '檔',
  厂: '廠',
  仓: '倉',
  库: '庫',
  备: '備',
  装: '裝',
  输: '輸',
  载: '載',
  领: '領',
  发: '發',
  换: '換',
  坏: '壞',
  乱: '亂',
  错: '錯',
  误: '誤',
  够: '夠',
  余: '餘',
  优: '優',
  简: '簡',
  齐: '齊',
  离: '離',
  别: '別',
  动: '動',
  变: '變',
  转: '轉',
  迁: '遷',
  摇: '搖',
  摆: '擺',
  气: '氣',
  谨: '謹',
  严: '嚴',
  庄: '莊',
  畅: '暢',
  适: '適',
  当: '當',
  应: '應',
  请: '請',
  谢: '謝',
  赠: '贈',
  献: '獻',
  给: '給',
  赏: '賞',
  讲: '講',
  说: '說',
  话: '話',
  语: '語',
  词: '詞',
  读: '讀',
  写: '寫',
  寻: '尋',
  视: '視',
  见: '見',
  觉: '覺',
  听: '聽',
  举: '舉',
  扫: '掃',
  晒: '曬',
  梦: '夢',
  开: '開',
  闭: '閉',
  锁: '鎖',
  结: '結',
  挂: '掛',
  战: '戰',
  争: '爭',
  统: '統',
  驾: '駕',
  隐: '隱',
  显: '顯',
  现: '現',
  联: '聯',
  协: '協',
  恒: '恆',
  伟: '偉',
  杰: '傑',
  达: '達',
  顺: '順',
  晖: '暉',
  艺: '藝',
  岚: '嵐',
  恋: '戀',
  骏: '駿',
  驰: '馳',
  腾: '騰',
  骐: '麒',
  鸿: '鴻',
  鹰: '鷹',
  鹏: '鵬',
  鹤: '鶴',
  凤: '鳳',
  鸡: '雞',
  鹅: '鵝',
  鲤: '鯉',
  调: '調',
  榄: '欖',
  窝: '窩',
  贝: '貝',
  鸭: '鴨',
  鲗: '鰂',
  鱼: '魚',
  渔: '漁',
  罗: '羅',
  乌: '烏',
  迈: '邁',
  尔: '爾',
  叠: '疊',
  劲: '勁',
  胜: '勝',
  标: '標',
  盘: '盤',
  坚: '堅',
  营: '營',
  数: '數',
  码: '碼',
  马: '馬',
  将: '將',
  军: '軍',
  贡: '貢',
  锡: '錫',
  绣: '繡',
  绸: '綢',
  丝: '絲',
  欧: '歐',
  贸: '貿',
  讯: '訊',
  创: '創',
  聪: '聰',
  寿: '壽',
  禄: '祿',
  财: '財',
  娇: '嬌',
  艳: '豔',
  桦: '樺',
  峦: '巒',
  涧: '澗',
  渊: '淵',
  与: '與',
  鲜: '鮮',
  麦: '麥',
  齿: '齒',
  龟: '龜',
  锺: '鍾',
  体: '體',
  态: '態',
  总: '總',
  经: '經',
  纬: '緯',
  线: '線',
  纵: '縱',
  继: '繼',
  续: '續',
  综: '綜',
  缘: '緣',
  编: '編',
  网: '網',
  胶: '膠',
  致: '致',
  航: '航',
  舰: '艦',
  藏: '藏',
  虎: '虎',
  虑: '慮',
  蝉: '蟬',
  融: '融',
  览: '覽',
  解: '解',
  誉: '譽',
  贞: '貞',
  负: '負',
  质: '質',
  贺: '賀',
  贾: '賈',
  赞: '讚',
  赛: '賽',
  赖: '賴',
  超: '超',
  越: '越',
  造: '造',
  遗: '遺',
  邻: '鄰',
  郑: '鄭',
  鉴: '鑒',
  钢: '鋼',
  钦: '欽',
  钧: '鈞',
  铭: '銘',
  镜: '鏡',
  阶: '階',
  陆: '陸',
  陈: '陳',
  险: '險',
  随: '隨',
  灵: '靈',
  韩: '韓',
  韵: '韻',
  页: '頁',
  颂: '頌',
  颐: '頤',
  颖: '穎',
  颜: '顏',
  驻: '駐',
  驹: '駒',
  鸣: '鳴',
  黎: '黎',
};

export function toTraditionalHkChinese(input: string): string {
  if (!input) return '';
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    out += SIMP_TO_TRAD_MAP[ch] || ch;
  }
  return out;
}

const DISTRICT_SHORT_NAMES = [
  '屯門',
  '元朗',
  '天水圍',
  '荃灣',
  '葵青',
  '青衣',
  '葵涌',
  '沙田',
  '馬鞍山',
  '大埔',
  '北區',
  '粉嶺',
  '上水',
  '西貢',
  '將軍澳',
  '離島',
  '東涌',
  '油尖旺',
  '尖沙咀',
  '旺角',
  '油麻地',
  '深水埗',
  '長沙灣',
  '荔枝角',
  '九龍城',
  '紅磡',
  '土瓜灣',
  '啟德',
  '黃大仙',
  '鑽石山',
  '觀塘',
  '九龍灣',
  '牛頭角',
  '中西區',
  '中環',
  '上環',
  '西環',
  '灣仔',
  '銅鑼灣',
  '東區',
  '北角',
  '鰂魚涌',
  '太古',
  '筲箕灣',
  '柴灣',
  '南區',
  '香港仔',
  '鴨脷洲',
];

function sanitizeUrlPathUnsafeChars(input: string): string {
  return input
    .replace(/[;?#|<>\[\]{}]+/g, ' ')
    .replace(/\//g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripFlatFloorUnitTokens(input: string): string {
  return input
    .replace(/\b(?:ug|lg|g|m|b|[0-9]{1,2})\s*\/\s*f\b/gi, ' ')
    .replace(/\b(flat|rm|room|unit|suite|apt|floor|flr|blk|block|tower|phase|shop|stall|no\.?)\s*[a-z0-9&-]*\b/gi, ' ')
    .replace(/\b[0-9]{1,2}\s*f\b/gi, ' ')
    .replace(/[A-Za-z0-9-]{1,6}\s*室/g, ' ')
    .replace(/(?:地下|地庫|閣樓|天台|平台)/g, ' ')
    .replace(/第?[0-9一二三四五六七八九十百零]{1,3}[期座]/g, ' ')
    .replace(/[0-9一二三四五六七八九十百]+[樓層]/g, ' ')
    .replace(/[A-Za-z0-9-]+號?[鋪舖]/g, ' ')
    .replace(/(?:東|南|西|北|[A-Za-z])[座翼]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function segmentChineseTokens(input: string): string {
  return input
    // Keep "公路XX段" intact instead of splitting right after "公路"
    .replace(/((?:邨|苑|花園|山莊|廣場|中心|大廈|閣|樓|大道|大馬路|馬路|道|街|徑|巷|里|圍|村|海灣|海岸|居|軒|豪庭|半島|號))(?=[\u4e00-\u9fffA-Za-z0-9])/g, '$1 ')
    .replace(/(公路(?![\u4e00-\u9fff]{1,6}段)|(?<!公)路)(?=[\u4e00-\u9fffA-Za-z0-9])/g, '$1 ')
    .replace(/([\u4e00-\u9fff]{1,6}段)(?=[\u4e00-\u9fffA-Za-z0-9])/g, '$1 ')
    .replace(/([\u4e00-\u9fff])([0-9]+(?:[-–][0-9]+)?號)/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractDistrictShortName(text: string, district?: string): string {
  const combined = `${district || ''} ${text}`;
  for (const name of DISTRICT_SHORT_NAMES) {
    if (combined.includes(name)) return name;
  }
  const m = (district || '').match(/([\u4e00-\u9fff]{2,4})區/);
  return m ? m[1] : '';
}

function isBareAdminOrDistrict(q: string): boolean {
  const t = q
    .replace(/[,.\s]+/g, '')
    .replace(/(香港特別行政區|香港|新界|九龍|香港島|HongKong)/gi, '')
    .trim();
  if (!t) return true;
  if (/^[\u4e00-\u9fff]{1,4}區$/.test(t)) return true;
  return DISTRICT_SHORT_NAMES.includes(t);
}

export function buildHkAddressQueries(
  rawAddress: string,
  city?: string,
  district?: string,
  provider: 'maptiler' | 'google' = 'maptiler'
): string[] {
  let cleaned = (rawAddress || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[，、；]+/g, ', ')
    .replace(/\bHong\s*kong\b/gi, 'Hong Kong')
    .replace(/\s+/g, ' ')
    .replace(/[。．.\s]+$/g, '')
    .trim();

  cleaned = cleaned
    .replace(/(香港特别行政区|香港特別行政區)/g, '香港')
    .replace(/(香港\s*){2,}/g, '香港')
    .replace(/((九龙|九龍|新界|香港岛|香港島)\s*){2,}/g, '$2 ')
    .replace(/(新界|九龙|九龍|香港岛|香港島)\s*([\u4e00-\u9fff]{1,4}[区區])\s*\1\s*\2/g, '$1 $2')
    .replace(/(([\u4e00-\u9fff]{2,4}[区區])\s*)\1+/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return [];

  const tradCleaned = toTraditionalHkChinese(cleaned);
  const tradDistrict = toTraditionalHkChinese(district || '');
  const tradCity = toTraditionalHkChinese(city || '');
  const districtShort = extractDistrictShortName(tradCleaned, tradDistrict);

  const withHk = (q: string) => {
    const t = q.trim().replace(/^[,.\s]+|[,.\s]+$/g, '');
    if (!t) return '';
    if (/(hong\s*kong|\bhk\b|香港)$/i.test(t)) return t;
    return `${t}, Hong Kong`;
  };

  const queries: string[] = [];
  const pushQuery = (q: string) => {
    const sanitized = sanitizeUrlPathUnsafeChars(q).replace(/^[,.\s]+|[,.\s]+$/g, '');
    if (!sanitized || isBareAdminOrDistrict(sanitized)) return;
    queries.push(sanitized);
  };

  const coreNoAdmin = tradCleaned
    .replace(/^(?:香港\s*)+/g, '')
    .replace(/^(?:新界|九龍|香港島)\s*/g, '')
    .replace(/^[\u4e00-\u9fff]{2,4}區\s*/g, '')
    .replace(/^(?:新界|九龍|香港島)\s*/g, '')
    .replace(/^[\u4e00-\u9fff]{2,4}區\s*/g, '')
    .trim();

  const strippedCore = segmentChineseTokens(stripFlatFloorUnitTokens(coreNoAdmin));
  const coreHasChinese = /[\u4e00-\u9fff]/.test(strippedCore);

  if (provider === 'google') {
    pushQuery(withHk(tradCleaned));
    if (cleaned !== tradCleaned) {
      pushQuery(withHk(cleaned));
    }
    if (strippedCore) {
      const ctx = [tradDistrict, tradCity].filter(Boolean).join(' ');
      pushQuery(withHk(ctx && !strippedCore.includes(districtShort || '___') ? `${strippedCore}, ${ctx}` : strippedCore));
    }
  } else {
    if (strippedCore) {
      if (coreHasChinese && districtShort && !strippedCore.includes(districtShort)) {
        pushQuery(`${districtShort} ${strippedCore}`);
      }
      pushQuery(strippedCore);
    }
  }

  // Extract structured Chinese road + number (e.g. "屯門鄉事會路 83號", "青山公路青山灣段 385號")
  const roadNumMatches = Array.from(
    tradCleaned.matchAll(
      /([\u4e00-\u9fff]{2,12}(?:公路[\u4e00-\u9fff]{0,6}段?|大道|大馬路|馬路|道|路|街|徑|巷|里))\s*([0-9]+(?:[-–][0-9]+)?號)/g
    )
  );
  for (const m of roadNumMatches) {
    const roadNum = `${m[1]} ${m[2]}`;
    if (districtShort && !roadNum.includes(districtShort)) {
      pushQuery(`${roadNum} ${districtShort}`);
    }
    pushQuery(roadNum);
  }

  // Extract estates, courts, malls, buildings, villages (e.g. "滿田邨", "大興邨", "掃管笏村")
  const landmarkMatches = Array.from(
    strippedCore.matchAll(
      /([\u4e00-\u9fff]{2,8}(?:邨|苑|花園|山莊|廣場|中心|大廈|商業大廈|工業大廈|工業中心|豪庭|半島|海灣|海岸|居|軒|閣|樓|村))/g
    )
  ).map((m) => m[1]);

  if (landmarkMatches.length >= 2) {
    const pair = `${landmarkMatches[0]} ${landmarkMatches[1]}`;
    if (districtShort) pushQuery(`${pair} ${districtShort}`);
    pushQuery(pair);
  }

  // Also capture standalone estate/development name immediately following a street number (e.g. "83號 瓏門", "385號 嘉熙")
  const postNumNameMatches = Array.from(
    strippedCore.matchAll(/[0-9]+(?:[-–][0-9]+)?號\s+([\u4e00-\u9fff]{2,6})/g)
  ).map((m) => m[1]);

  for (const name of postNumNameMatches) {
    if (!isBareAdminOrDistrict(name)) {
      if (districtShort) pushQuery(`${name} ${districtShort}`);
      pushQuery(name);
    }
  }

  for (const lm of landmarkMatches) {
    if (lm.length < 2) continue;
    if (districtShort && !lm.includes(districtShort)) {
      pushQuery(`${lm} ${districtShort}`);
    }
    pushQuery(lm);
  }

  // Extract road name alone without house number as Chinese fallback
  const roadOnlyMatches = Array.from(
    strippedCore.matchAll(/([\u4e00-\u9fff]{2,12}(?:公路[\u4e00-\u9fff]{0,6}段?|大道|大馬路|馬路|道|路|街|徑|巷|里))/g)
  ).map((m) => m[1]);
  for (const road of roadOnlyMatches) {
    if (districtShort && !road.includes(districtShort)) {
      pushQuery(`${road} ${districtShort}`);
    }
    pushQuery(road);
  }

  // Extract English address portion cleanly
  const englishMatches = cleaned.match(/[A-Za-z0-9][A-Za-z0-9\s,.'/-]{5,}/g);
  if (englishMatches && englishMatches.length > 0) {
    const longestEn = stripFlatFloorUnitTokens(
      englishMatches
        .sort((a, b) => b.length - a.length)[0]
        .replace(/(\d+)(?!(?:st|nd|rd|th|f|fl)\b)([a-z]{3,})/gi, '$1 $2')
    )
      .replace(/^[,.\s-]+|[,.\s-]+$/g, '')
      .trim();

    if (longestEn.length > 4 && !isBareAdminOrDistrict(longestEn)) {
      if (provider === 'maptiler') {
        pushQuery(longestEn);
      }
      pushQuery(withHk(longestEn));
    }
  }

  if (provider === 'maptiler' && queries.length === 0) {
    pushQuery(tradCleaned);
  }

  return Array.from(new Set(queries)).slice(0, 8);
}

/**
 * Produces a deterministic building-level cache key in Traditional Chinese / lowercase ASCII.
 * Strips vertical unit/floor tokens (e.g. "12樓", "A室", "Flat A/6F", "G/F") while preserving
 * horizontal identifiers (street numbers, blocks/towers, phases, estates, and districts).
 */
export function normalizeHkBuildingCacheKey(
  rawAddress: string,
  city?: string,
  district?: string
): string {
  const cleaned = (rawAddress || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[，、；。．]+/g, ' ')
    .replace(/\bHong\s*kong\b/gi, 'Hong Kong')
    .replace(/(香港特别行政区|香港特別行政區)/g, '香港')
    .replace(/(香港\s*){2,}/g, '香港')
    .replace(/((九龙|九龍|新界|香港岛|香港島)\s*){2,}/g, '$2 ')
    .replace(/(新界|九龙|九龍|香港岛|香港島)\s*([\u4e00-\u9fff]{1,4}[区區])\s*\1\s*\2/g, '$1 $2')
    .replace(/(([\u4e00-\u9fff]{2,4}[区區])\s*)\1+/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';

  const trad = toTraditionalHkChinese(cleaned);
  const tradDistrict = toTraditionalHkChinese(district || '').trim();
  const tradCity = toTraditionalHkChinese(city || '').trim();

  // Strip only vertical floor/flat/room tokens; keep block/tower/phase/street numbers intact
  const buildingLevel = trad
    .replace(/\b(?:flat|rm|room|unit|suite|apt)\s*[a-z0-9&-]*\s*(?:\/\s*(?:ug|lg|g|m|b|[0-9]{1,2})\s*f)?\b/gi, ' ')
    .replace(/\b(?:ug|lg|g|m|b|[0-9]{1,2})\s*\/\s*f\b/gi, ' ')
    .replace(/\b(?:floor|flr)\s*[a-z0-9-]*\b/gi, ' ')
    .replace(/\b[0-9]{1,2}\s*f\b/gi, ' ')
    .replace(/[A-Za-z0-9-]{1,6}\s*室/g, ' ')
    .replace(/[0-9一二三四五六七八九十百]+[樓層]/g, ' ')
    .replace(/(?:地下|地庫|閣樓|天台|平台)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const base = buildingLevel.length >= 3 ? buildingLevel : trad;
  const withContext =
    tradDistrict && !base.includes(tradDistrict.replace(/區$/, ''))
      ? `${tradCity} ${tradDistrict} ${base}`
      : base;

  return withContext
    .toLowerCase()
    .replace(/[\s,.'"/\\-]+/g, '')
    .slice(0, 240);
}

