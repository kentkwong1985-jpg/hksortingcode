export interface HkDistrictGroup {
  region: '香港島' | '九龍' | '新界';
  districts: string[];
}

export const HK_DISTRICT_GROUPS: HkDistrictGroup[] = [
  {
    region: '香港島',
    districts: ['中西區', '灣仔區', '東區', '南區'],
  },
  {
    region: '九龍',
    districts: ['油尖旺區', '深水埗區', '九龍城區', '黃大仙區', '觀塘區'],
  },
  {
    region: '新界',
    districts: [
      '葵青區',
      '荃灣區',
      '屯門區',
      '元朗區',
      '北區',
      '大埔區',
      '沙田區',
      '西貢區',
      '離島區',
    ],
  },
];

export const ALL_HK_DISTRICTS: string[] = HK_DISTRICT_GROUPS.flatMap((g) => g.districts);

export const UNKNOWN_DISTRICT_LABEL = '未辨識行政區';
export const UNKNOWN_SEGMENT_LABEL = '未標示段碼';

const DISTRICT_TO_CITY: Record<string, string> = {};
for (const group of HK_DISTRICT_GROUPS) {
  for (const d of group.districts) {
    DISTRICT_TO_CITY[d] = group.region;
  }
}

export function getCityForHkDistrict(district: string): string {
  return DISTRICT_TO_CITY[district] || '';
}

const EXPLICIT_DISTRICT_RULES: Array<{ pattern: RegExp; district: string }> = [
  { pattern: /(中西[区區]|Central\s*(?:&|and)\s*Western)/i, district: '中西區' },
  { pattern: /([湾灣]仔[区區]|Wan\s*Chai\s*District)/i, district: '灣仔區' },
  { pattern: /([东東][区區]|Eastern\s*District)/i, district: '東區' },
  { pattern: /(南[区區]|Southern\s*District)/i, district: '南區' },
  { pattern: /(油尖旺[区區]|Yau\s*Tsim\s*Mong)/i, district: '油尖旺區' },
  { pattern: /(深水埗[区區]|Sham\s*Shui\s*Po)/i, district: '深水埗區' },
  { pattern: /(九[龙龍]城[区區]|Kowloon\s*City)/i, district: '九龍城區' },
  { pattern: /([黄黃]大仙[区區]|Wong\s*Tai\s*Sin)/i, district: '黃大仙區' },
  { pattern: /([观觀]塘[区區]|Kwun\s*Tong)/i, district: '觀塘區' },
  { pattern: /(葵青[区區]|Kwai\s*Tsing)/i, district: '葵青區' },
  { pattern: /(荃[湾灣][区區]|Tsuen\s*Wan)/i, district: '荃灣區' },
  { pattern: /(屯[门門][区區]|Tuen\s*Mun)/i, district: '屯門區' },
  { pattern: /(元朗[区區]|Yuen\s*Long)/i, district: '元朗區' },
  { pattern: /(北[区區]|North\s*District)/i, district: '北區' },
  { pattern: /(大埔[区區]|Tai\s*Po)/i, district: '大埔區' },
  { pattern: /(沙田[区區]|Sha\s*Tin)/i, district: '沙田區' },
  { pattern: /(西[贡貢][区區]|Sai\s*Kung)/i, district: '西貢區' },
  { pattern: /([离離][岛島][区區]|Islands\s*District)/i, district: '離島區' },
];

// Secondary area/estate/street rules ordered carefully to resolve prefix-vs-body mismatches
// (e.g. J&T prefix "九龙 油尖旺区" with actual body "沙田博康邨..." or "22 Olympic Avenue ... Kai Tak")
const BODY_LOCATION_RULES: Array<{ pattern: RegExp; district: string }> = [
  // Hong Kong Island
  { pattern: /(中[环環]|上[环環]|西[营營][盘盤]|石塘咀|[坚堅]尼地城|金[钟鐘]|半山|金融街|四季[汇匯]|\bCentral\b|\bSheung\s*Wan\b|\bAdmiralty\b|\bSai\s*Ying\s*Pun\b|\bKennedy\s*Town\b|\bMid-?Levels\b)/i, district: '中西區' },
  { pattern: /([湾灣]仔|[铜銅][锣鑼][湾灣]|跑[马馬]地|大坑|天后|渣甸山|\bWan\s*Chai\b|\bCauseway\s*Bay\b|\bHappy\s*Valley\b|\bTin\s*Hau\b)/i, district: '灣仔區' },
  { pattern: /(北角|炮台山|[鱼鰂][鱼魚]涌|太古城|太古坊|西[湾灣]河|筲箕[湾灣]|柴[湾灣]|小西[湾灣]|杏花[邨村]|\bNorth\s*Point\b|\bQuarry\s*Bay\b|\bTaikoo\b|\bSai\s*Wan\s*Ho\b|\bShau\s*Kei\s*Wan\b|\bChai\s*Wan\b)/i, district: '東區' },
  { pattern: /(香港仔|[鸭鴨][脷利]洲|[黄黃]竹坑|薄扶林|[贝貝]沙[湾灣]|赤柱|[浅淺]水[湾灣]|深水[湾灣]|石澳|\bAberdeen\b|\bAp\s*Lei\s*Chau\b|\bWong\s*Chuk\s*Hang\b|\bPok\s*Fu\s*Lam\b|\bStanley\b|\bRepulse\s*Bay\b)/i, district: '南區' },

  // Kowloon — check Kai Tak / Olympic Avenue before Mong Kok / Olympic station
  { pattern: /([启啟]德|沐[泰和寧安]街|土瓜[湾灣]|[红紅][磡勘]|[黄黃]埔|何文田|九[龙龍]塘|[马馬][头頭][围圍]|必嘉坊|機利士南路|\bKai\s*Tak\b|\bOlympic\s*Avenue\b|\bTo\s*Kwa\s*Wan\b|\bHung\s*Hom\b|\bWhampoa\b|\bHo\s*Man\s*Tin\b|\bKowloon\s*Tong\b)/i, district: '九龍城區' },
  { pattern: /(尖沙咀|佐敦|油麻地|旺角|太子|大角咀|柯士甸|西九[龙龍]|彌敦道|弥敦道|廣東道|广东道|上海街|廟街|庙街|寶勒巷|宝勒巷|加連威老道|加连威老道|漆咸道南|西洋菜|洗衣街|通菜街|亞皆老街|亚皆老街|碧街|窩打老道|窝打老道|奧海城|奥海城|朗豪坊|海港城|\bTsim\s*Sha\s*Tsui\b|\bTsim\s*ShaTsui\b|\bTST\b|\bJordan\b|\bYau\s*Ma\s*Tei\b|\bYaumatei\b|\bMong\s*Kok\b|\bMongkok\b|\bPrince\s*Edward\b|\bTai\s*Kok\s*Tsui\b|\bAustin\b|\bCanton\s*Road\b|\bNathan\s*Road\b|\bTemple\s*Street\b|\bWoosung\s*Street\b|\bBattery\s*Street\b|\bKnutsford\b|\bMody\s*Road\b)/i, district: '油尖旺區' },
  { pattern: /([长長]沙[湾灣]|荔枝角|美孚|石[硖硤]尾|又一村|白田|昂船洲|深水埗|青山道|荔枝角道|汝州街|福[华華]街|大南街|\bCheung\s*Sha\s*Wan\b|\bLai\s*Chi\s*Kok\b|\bMei\s*Foo\b|\bShek\s*Kip\s*Mei\b)/i, district: '深水埗區' },
  { pattern: /(慈[云雲]山|[钻鑽]石山|新蒲[岗崗]|竹[园園]|[乐樂]富|彩虹|[凤鳳]德道|龍翔道|龙翔道|[横橫][头頭]磡|[黄黃]大仙|啟鑽|启钻|坪石|\bDiamond\s*Hill\b|\bSan\s*Po\s*Kong\b|\bTsz\s*Wan\s*Shan\b|\bLok\s*Fu\b|\bChoi\s*Hung\b)/i, district: '黃大仙區' },
  { pattern: /([观觀]塘|牛[头頭]角|九[龙龍][湾灣]|[蓝藍]田|油塘|秀茂坪|[顺順]利|[顺順]天|安達|安达|安泰|茶果[岭嶺]|鯉安苑|鲤安苑|麗晶花園|丽晶花园|麗港城|丽港城|企業廣場|企业广场|鴻圖道|鸿图道|開源道|开源道|成業街|成业街|偉業街|伟业街|興業街|兴业街|巧明街|宏照道|宏光道|彩興路|曉麗苑|晓丽苑|曉明街|晓明街|翠屏|德田|廣田|广田|\bKowloon\s*Bay\b|\bNgau\s*Tau\s*Kok\b|\bLam\s*Tin\b|\bYau\s*Tong\b|\bSau\s*Mau\s*Ping\b)/i, district: '觀塘區' },

  // New Territories
  { pattern: /(元朗|天水[围圍]|洪水[桥橋]|[锦錦]田|八[乡鄉]|石[岗崗]|流浮山|屏山|米埔|落馬洲|落马洲|新田|潭尾|[锦錦]上路|[锦錦][绣繡]花[园園]|朗屏|大棠|尚[悦悅]|十八[乡鄉]|白沙村|凹[头頭]|YOHO|Wetland\s*Seasons|Kingswood\s*Villas|\bYuen\s*Long\b|\bTin\s*Shui\s*Wai\b|\bHung\s*Shui\s*Kiu\b|\bKam\s*Tin\b|\bPat\s*Heung\b|\bLau\s*Fau\s*Shan\b|\bTai\s*Tong\b|\bShui\s*Tau\b|\bPok\s*O\s*i\b|\bPok\s*Wai\b|\bSheung\s*Tsuen\b|\bSan\s*Tin\b)/i, district: '元朗區' },
  { pattern: /(屯[门門]|[蓝藍]地|[扫掃]管笏|大[榄欖]|小[榄欖]|龍鼓灘|龙鼓滩|黃金海岸|黄金海岸|兆康|良景|田景|欣寶路|欣宝路|友[爱愛]|安定|湖景|蝴蝶[湾灣]|三[圣聖]|山景|大[兴興]|鳴琴路|鸣琴路|杯渡路|業旺|业旺|建發街|建发街|屯興|屯兴|虹橋|虹桥|滿田|满田|Novoland|OMA\s*BY\s*THE\s*SEA|The\s*Carmel|\bTuen\s*Mun\b|\bGold\s*Coast\b|\bSo\s*Kwun\s*Wat\b|\bLam\s*Tei\b|\bSiu\s*Hong\b|\bTsing\s*Fuk\b|\bSiu\s*Lam\b|\bTai\s*Lam\b)/i, district: '屯門區' },
  { pattern: /(沙田|大[围圍]|火炭|[马馬]鞍山|博康|[沥瀝]源|小[沥瀝]源|第一城|富豪花[园園]|曾大屋|新城市|禾[輋]|水泉澳|烏溪沙|乌溪沙|恒康街|石門|石门|\bSha\s*Tin\b|\bShatin\b|\bTai\s*Wai\b|\bFo\s*Tan\b|\bMa\s*On\s*Shan\b)/i, district: '沙田區' },
  { pattern: /(上水|粉[岭嶺]|打鼓[岭嶺]|沙[头頭]角|古洞|皇后山|坪[輋]|華明|华明|聯和墟|联和墟|天平|祥華|祥华|彩[园園]|景盛|龍馬|龙马|高埔北村|虎地坳|寶運路|宝运路|\bSheung\s*Shui\b|\bFanling\b|\bFan\s*Ling\b|\bTa\s*Kwu\s*Ling\b|\bSha\s*Tau\s*Kok\b)/i, district: '北區' },
  { pattern: /(大埔|太和|太湖|三門仔|三门仔|白石角|林村|比華利山|露輝路|露辉路|廣福|广福|富善|富亨|明雅苑|運頭塘|运头塘|\bTai\s*Po\b|\bTai\s*Wo\b|\bPak\s*Shek\s*Kok\b)/i, district: '大埔區' },
  { pattern: /(將軍澳|将军澳|西[贡貢]|[调調]景[岭嶺]|坑口|寶琳|宝琳|康城|清水[湾灣]|尚德|翠林|景林|厚德|日出康城|\bTseung\s*Kwan\s*O\b|\bTKO\b|\bSai\s*Kung\b|\bHang\s*Hau\b|\bPo\s*Lam\b|\bLOHAS\s*Park\b)/i, district: '西貢區' },
  { pattern: /(荃[湾灣]|梨木樹|深井|青龍頭|青龙头|馬灣|马湾|珀麗灣|愉景新城|楊屋道|杨屋道|德士古道|海濱花園|海滨花园|\bTsuen\s*Wan\b|\bSham\s*Tseng\b|\bMa\s*Wan\b)/i, district: '荃灣區' },
  { pattern: /(葵涌|葵芳|葵[兴興]|青衣|荔景|石蔭|石荫|石籬|石篱|大窩口|大窝口|華景|华景|浩景|\bKwai\s*Chung\b|\bKwai\s*Fong\b|\bKwai\s*Hing\b|\bTsing\s*Yi\b|\bLai\s*King\b)/i, district: '葵青區' },
  { pattern: /([东東]涌|大嶼山|大屿山|愉景[湾灣]|[长長]洲|南丫[岛島]|梅[窝窩]|坪洲|大澳|機場|机场|赤鱲角|東薈城|东荟城|\bTung\s*Chung\b|\bLantau\b|\bDiscovery\s*Bay\b|\bCheung\s*Chau\b|\bLamma\b|\bMui\s*Wo\b|\bChek\s*Lap\s*Kok\b)/i, district: '離島區' },
];

export function normalizeHkDistrictName(raw: string): string {
  const s = (raw || '').trim();
  if (!s) return '';
  for (const rule of EXPLICIT_DISTRICT_RULES) {
    if (rule.pattern.test(s)) return rule.district;
  }
  return '';
}

export function normalizeHkRegionCity(raw: string): string {
  const s = (raw || '').trim();
  if (!s) return '';
  if (/(香港[岛島]|港[岛島]|Hong\s*Kong\s*Island)/i.test(s)) return '香港島';
  if (/(九[龙龍]|Kowloon)/i.test(s)) return '九龍';
  if (/(新界|\bN\.?T\.?\b|New\s*Territories)/i.test(s)) return '新界';
  return '';
}

/**
 * Strips pasted recipient PII blocks embedded inside carrier address fields
 * (seen in Deppon manifests, e.g. "收件人: ... 手机号码: ... 所在地区: ... 详细地址: ...").
 */
export function stripEmbeddedPiiNoise(rawAddress: string): {
  cleanedRaw: string;
  strippedPii: boolean;
  embeddedRegionHint: string;
} {
  const normalized = (rawAddress || '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!normalized) {
    return { cleanedRaw: '', strippedPii: false, embeddedRegionHint: '' };
  }

  let strippedPii = false;
  let embeddedRegionHint = '';

  const regionMatch = normalized.match(/所在地[区區]\s*[:：]\s*([^詳详收手电電聯联]+?)(?=(?:詳[細细]地址|详细地址|收件人|手[机機]|电[话話]|電[話话]|$))/i);
  if (regionMatch?.[1]) {
    embeddedRegionHint = regionMatch[1].trim();
  }

  const detailMatch = normalized.match(/(?:詳[細细]地址|详细地址)\s*[:：]\s*(.+)$/i);
  if (detailMatch?.[1]) {
    const beforeDetail = normalized.slice(0, detailMatch.index ?? 0);
    const hasPiiMarkers = /(收件人|手[机機]號?碼?|电[话話]|電[話话]|所在地[区區])\s*[:：]/i.test(beforeDetail);
    if (hasPiiMarkers) {
      strippedPii = true;
      const bodyOnly = detailMatch[1].trim();
      const regionPrefix = embeddedRegionHint || beforeDetail.replace(/(收件人|手[机機]號?碼?|电[话話]|電[話话]|所在地[区區])\s*[:：][^ ]*/gi, '').trim();
      const combined = regionPrefix && !bodyOnly.startsWith(regionPrefix)
        ? `${regionPrefix} ${bodyOnly}`
        : bodyOnly;
      return {
        cleanedRaw: combined.replace(/\s+/g, ' ').trim(),
        strippedPii,
        embeddedRegionHint,
      };
    }
  }

  // Fallback: remove inline "收件人: xxx" or "手机号码: 12345678" fragments if present
  const withoutInlinePii = normalized
    .replace(/(?:收件人|聯[絡络]人|联[系系]人)\s*[:：]\s*[^\s,，;；]+/gi, () => {
      strippedPii = true;
      return ' ';
    })
    .replace(/(?:手[机機]號?碼?|聯[絡络]電[話话]|联系电话|電[話话]|电话)\s*[:：]\s*[+\d\-()\s]{6,20}/gi, () => {
      strippedPii = true;
      return ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();

  return { cleanedRaw: withoutInlinePii, strippedPii, embeddedRegionHint };
}

/**
 * Strips leading SAR / region / district prefixes so the body can be checked independently
 * for district-vs-address mismatches.
 */
function stripLeadingAdminPrefix(text: string): {
  prefixDistrict: string;
  prefixCity: string;
  bodyText: string;
} {
  let rest = (text || '').trim();
  let prefixDistrict = '';
  let prefixCity = '';

  const sarPattern = /^(?:(?:港澳|中國|中国)?香港(?:特別行政區|特别行政区|\s*SAR)|(?:HK|Hong\s*Kong\s*SAR))\s*/i;
  rest = rest.replace(sarPattern, '').trim();

  // Strip up to 2 duplicated leading region + district prefixes
  for (let pass = 0; pass < 2; pass++) {
    const regionMatch = rest.match(/^(?:香港(?=\s*(?:九[龙龍]|新界|香港[岛島]|港[岛島])))?\s*(九[龙龍]|新界|香港[岛島]|港[岛島])(?:\s+|(?=(?:中西|灣仔|湾仔|東|东|南|油尖旺|深水埗|九龍城|九龙城|黃大仙|黄大仙|觀塘|观塘|葵青|荃灣|荃湾|屯門|屯门|元朗|北|大埔|沙田|西貢|西贡|離島|离岛)[区區]))/i);
    if (regionMatch) {
      if (!prefixCity) prefixCity = normalizeHkRegionCity(regionMatch[1]);
      rest = rest.slice(regionMatch[0].length).trim();
    }

    const distMatch = rest.match(
      /^(中西[区區]|[湾灣]仔[区區]|[东東][区區]|南[区區]|油尖旺[区區]|深水埗[区區]|九[龙龍]城[区區]|[黄黃]大仙[区區]|[观觀]塘[区區]|葵青[区區]|荃[湾灣][区區]|屯[门門][区區]|元朗[区區]|北[区區]|大埔[区區]|沙田[区區]|西[贡貢][区區]|[离離][岛島][区區])\s*/i
    );
    if (distMatch) {
      if (!prefixDistrict) prefixDistrict = normalizeHkDistrictName(distMatch[1]);
      rest = rest.slice(distMatch[0].length).trim();
    }

    // Also handle another repeated "香港特別行政區" inside duplicated J&T prefixes
    const innerSar = rest.match(/^香港(?:特別行政區|特别行政区)\s*/i);
    if (innerSar) {
      rest = rest.slice(innerSar[0].length).trim();
    } else if (!regionMatch && !distMatch) {
      break;
    }
  }

  return { prefixDistrict, prefixCity, bodyText: rest };
}

export function inferDistrictFromAddressBody(bodyText: string): {
  district: string;
  city: string;
} | null {
  const s = (bodyText || '').trim();
  if (!s) return null;

  for (const rule of EXPLICIT_DISTRICT_RULES) {
    if (rule.pattern.test(s)) {
      return { district: rule.district, city: getCityForHkDistrict(rule.district) };
    }
  }

  for (const rule of BODY_LOCATION_RULES) {
    if (rule.pattern.test(s)) {
      return { district: rule.district, city: getCityForHkDistrict(rule.district) };
    }
  }

  return null;
}

export function isSuspiciouslyShortAddress(cleanedAddress: string): boolean {
  const compact = (cleanedAddress || '').replace(/[\s,，.。;；]+/g, '');
  if (!compact || compact.length <= 4) return true;
  const genericOnly = /^(?:香港)?(?:特別行政區|特别行政区)?(?:香港|九龍|九龙|新界|香港島|香港岛|HongKong)?(?:中西|灣仔|湾仔|東|东|南|油尖旺|深水埗|九龍城|九龙城|黃大仙|黄大仙|觀塘|观塘|葵青|荃灣|荃湾|屯門|屯门|元朗|北|大埔|沙田|西貢|西贡|離島|离岛)?(?:區|区)?$/i;
  if (genericOnly.test(compact)) return true;
  return false;
}

export interface DistrictClassificationResult {
  declaredDistrict: string;
  declaredCity: string;
  parsedDistrict: string;
  parsedCity: string;
  districtMismatch: boolean;
  isShortAddress: boolean;
  strippedPii: boolean;
  cleanedRawAddress: string;
}

export function classifyParcelDistrict(params: {
  rawAddress: string;
  columnDistrict?: string;
  columnCity?: string;
}): DistrictClassificationResult {
  const { cleanedRaw, strippedPii, embeddedRegionHint } = stripEmbeddedPiiNoise(params.rawAddress);
  const { prefixDistrict, prefixCity, bodyText } = stripLeadingAdminPrefix(cleanedRaw);

  const colDistrict = normalizeHkDistrictName(params.columnDistrict || '');
  const colCity = normalizeHkRegionCity(params.columnCity || '');
  const embeddedDistrict = normalizeHkDistrictName(embeddedRegionHint);
  const embeddedCity = normalizeHkRegionCity(embeddedRegionHint);

  const declaredDistrict = colDistrict || prefixDistrict || embeddedDistrict || '';
  const declaredCity =
    colCity || prefixCity || embeddedCity || getCityForHkDistrict(declaredDistrict) || '';

  const bodyInferred =
    inferDistrictFromAddressBody(bodyText) ||
    (colDistrict && prefixDistrict && prefixDistrict !== colDistrict
      ? { district: prefixDistrict, city: prefixCity || getCityForHkDistrict(prefixDistrict) }
      : null);
  const parsedDistrict = bodyInferred?.district || declaredDistrict || '';
  const parsedCity = bodyInferred?.city || declaredCity || getCityForHkDistrict(parsedDistrict) || '';

  const districtMismatch = Boolean(
    declaredDistrict &&
      bodyInferred?.district &&
      declaredDistrict !== bodyInferred.district
  );

  const isShortAddress = isSuspiciouslyShortAddress(bodyText || cleanedRaw);

  return {
    declaredDistrict,
    declaredCity,
    parsedDistrict,
    parsedCity,
    districtMismatch,
    isShortAddress,
    strippedPii,
    cleanedRawAddress: cleanedRaw,
  };
}

export function extractJtSegmentFromThreeSegment(threeSegmentCode: string): string {
  const parts = (threeSegmentCode || '')
    .split(/[,，\s]+/)
    .map((p) => p.trim().toUpperCase())
    .filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i--) {
    if (/^[A-Z]{1,3}\d{1,3}$/.test(parts[i])) {
      return parts[i];
    }
  }
  return '';
}
