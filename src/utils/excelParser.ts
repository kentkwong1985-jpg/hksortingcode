import * as XLSX from 'xlsx';
import {
  CarrierType,
  ParcelRecord,
  ParcelStatus,
  RawExcelParcelRow,
} from '../types/sortation';
import {
  cleanHkAddressClient,
  normalizeTrackingNumber,
} from './geoMath';
import {
  classifyParcelDistrict,
  extractJtSegmentFromThreeSegment,
} from './hkDistricts';

const HEADER_ALIASES = {
  trackingNumber: [
    '运单编号',
    '運單編號',
    '运单号',
    '運單號',
    'tracking_number',
    'trackingno',
    'waybill',
  ],
  city: ['收件人城市', '收件城市', '城市', 'city'],
  district: ['收件人区', '收件人區', '收件区', '收件區', '区域', '區域', 'district'],
  address: [
    '收件人详细地址',
    '收件人詳細地址',
    '收件详细地址',
    '收件詳細地址',
    '详细地址',
    '詳細地址',
    '地址',
    'address',
  ],
  jtSegment: ['段码', '段碼', 'jtsegment', 'segment'],
  jtThreeSegment: ['三段码', '三段碼', '3段码', '3段碼'],
  jtLetter: ['字母'],
  weight: ['订单重量', '訂單重量', '毛重(kg)', '毛重', '重量(kg)', '重量', 'weight'],
  secondWaybill: ['二段运单号', '二段運單號'],
};

function normalizeHeaderText(value: unknown): string {
  return String(value ?? '')
    .replace(/[\r\n\s]+/g, '')
    .trim()
    .toLowerCase();
}

function findHeaderIndex(
  headers: string[],
  candidates: string[],
  excludeSubstrings: string[] = []
): number {
  const normalizedHeaders = headers.map((h) => normalizeHeaderText(h));
  const normalizedExcludes = excludeSubstrings.map((x) => normalizeHeaderText(x));

  const isExcluded = (h: string) =>
    normalizedExcludes.length > 0 && normalizedExcludes.some((ex) => h.includes(ex));

  for (const c of candidates) {
    const target = normalizeHeaderText(c);
    const idx = normalizedHeaders.findIndex((h) => h === target && !isExcluded(h));
    if (idx !== -1) return idx;
  }

  for (let i = 0; i < normalizedHeaders.length; i++) {
    const h = normalizedHeaders[i];
    if (!h || isExcluded(h)) continue;
    if (candidates.some((c) => h.includes(normalizeHeaderText(c)))) {
      return i;
    }
  }
  return -1;
}

function parseOptionalWeight(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const cleaned = String(raw).replace(/[^\d.-]/g, '').trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function detectCarrierType(params: {
  hasJtSegmentHeader: boolean;
  hasJtThreeSegmentHeader: boolean;
  hasSecondWaybillHeader: boolean;
  hasRecipientDistrictHeader: boolean;
  trackingNumbers: string[];
}): CarrierType {
  if (params.hasJtSegmentHeader || params.hasJtThreeSegmentHeader) {
    return 'jt';
  }
  if (params.hasSecondWaybillHeader) {
    return 'deppon';
  }

  let jtPrefixCount = 0;
  let dpkPrefixCount = 0;
  for (const tn of params.trackingNumbers) {
    if (tn.startsWith('JT')) jtPrefixCount++;
    else if (tn.startsWith('DPK')) dpkPrefixCount++;
  }

  if (jtPrefixCount > 0 && jtPrefixCount >= dpkPrefixCount && jtPrefixCount >= Math.ceil(params.trackingNumbers.length * 0.4)) {
    return 'jt';
  }
  if (dpkPrefixCount > 0 && dpkPrefixCount >= Math.ceil(params.trackingNumbers.length * 0.4)) {
    return 'deppon';
  }
  if (params.hasRecipientDistrictHeader) {
    return 'deppon';
  }
  return 'generic';
}

export interface ParsedExcelManifest {
  rows: RawExcelParcelRow[];
  skippedCount: number;
  carrier: CarrierType;
  hasWeightColumn: boolean;
  hasJtSegmentColumn: boolean;
  strippedPiiCount: number;
  mismatchCount: number;
  shortAddressCount: number;
  detectedColumns: Record<string, string | null>;
}

export async function parseParcelExcel(file: File): Promise<ParsedExcelManifest> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('Excel 檔案中沒有可用的工作表');
  }

  const sheet = workbook.Sheets[firstSheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });

  if (matrix.length === 0) {
    throw new Error('工作表內沒有任何資料列');
  }

  // Auto-detect header row within the first 6 rows in case of title/banner rows
  let headerRowIdx = -1;
  let headers: string[] = [];
  let trackingIdx = -1;
  let addressIdx = -1;

  const maxScanRows = Math.min(matrix.length, 6);
  for (let r = 0; r < maxScanRows; r++) {
    const candidateHeaders = (matrix[r] || []).map((cell) => String(cell ?? '').trim());
    // Always lock on 「运单编号」 and exclude 「二段运单号」
    const tIdx = findHeaderIndex(candidateHeaders, HEADER_ALIASES.trackingNumber, ['二段']);
    const aIdx = findHeaderIndex(candidateHeaders, HEADER_ALIASES.address);
    if (tIdx !== -1 && aIdx !== -1) {
      headerRowIdx = r;
      headers = candidateHeaders;
      trackingIdx = tIdx;
      addressIdx = aIdx;
      break;
    }
  }

  if (headerRowIdx === -1) {
    headers = (matrix[0] || []).map((cell) => String(cell ?? '').trim());
    trackingIdx = findHeaderIndex(headers, HEADER_ALIASES.trackingNumber, ['二段']);
    addressIdx = findHeaderIndex(headers, HEADER_ALIASES.address);
    if (trackingIdx === -1) {
      throw new Error('找不到「运单编号」欄位，請確認 Excel 表頭格式');
    }
    if (addressIdx === -1) {
      throw new Error('找不到「收件详细地址」或「收件人详细地址」欄位，請確認 Excel 表頭格式');
    }
    headerRowIdx = 0;
  }

  const cityIdx = findHeaderIndex(headers, HEADER_ALIASES.city);
  const districtIdx = findHeaderIndex(headers, HEADER_ALIASES.district);
  // Make sure 段码 does not accidentally match 三段码
  const jtSegmentIdx = findHeaderIndex(headers, HEADER_ALIASES.jtSegment, ['三段', '3段']);
  const jtThreeSegmentIdx = findHeaderIndex(headers, HEADER_ALIASES.jtThreeSegment);
  const jtLetterIdx = findHeaderIndex(headers, HEADER_ALIASES.jtLetter);
  const weightIdx = findHeaderIndex(headers, HEADER_ALIASES.weight);
  const secondWaybillIdx = findHeaderIndex(headers, HEADER_ALIASES.secondWaybill);

  const seen = new Set<string>();
  const intermediateRows: Array<{
    trackingNumber: string;
    colCity: string;
    colDistrict: string;
    rawAddress: string;
    jtSegmentCode: string;
    jtThreeSegmentCode: string;
    jtLetter: string;
    weightKg: number | null;
  }> = [];
  let skippedCount = 0;

  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const row = matrix[r];
    if (!Array.isArray(row)) {
      skippedCount++;
      continue;
    }

    const rawTracking = String(row[trackingIdx] ?? '');
    const trackingNumber = normalizeTrackingNumber(rawTracking);
    const rawAddress = String(row[addressIdx] ?? '').trim();

    if (!trackingNumber || trackingNumber.length < 2 || !rawAddress) {
      skippedCount++;
      continue;
    }

    if (seen.has(trackingNumber)) {
      skippedCount++;
      continue;
    }
    seen.add(trackingNumber);

    const colCity = cityIdx !== -1 ? String(row[cityIdx] ?? '').trim().slice(0, 64) : '';
    const colDistrict = districtIdx !== -1 ? String(row[districtIdx] ?? '').trim().slice(0, 64) : '';
    const jtThreeSegmentCode =
      jtThreeSegmentIdx !== -1 ? String(row[jtThreeSegmentIdx] ?? '').trim().slice(0, 64) : '';
    let jtSegmentCode =
      jtSegmentIdx !== -1
        ? String(row[jtSegmentIdx] ?? '').trim().toUpperCase().slice(0, 32)
        : '';
    if (!jtSegmentCode && jtThreeSegmentCode) {
      jtSegmentCode = extractJtSegmentFromThreeSegment(jtThreeSegmentCode);
    }
    const jtLetter =
      jtLetterIdx !== -1 ? String(row[jtLetterIdx] ?? '').trim().slice(0, 16) : '';
    const weightKg = weightIdx !== -1 ? parseOptionalWeight(row[weightIdx]) : null;

    // PII fields (收件人姓名 / 收件人电话) are intentionally ignored and never read or persisted
    intermediateRows.push({
      trackingNumber: trackingNumber.slice(0, 64),
      colCity,
      colDistrict,
      rawAddress,
      jtSegmentCode,
      jtThreeSegmentCode,
      jtLetter,
      weightKg,
    });
  }

  const carrier = detectCarrierType({
    hasJtSegmentHeader: jtSegmentIdx !== -1,
    hasJtThreeSegmentHeader: jtThreeSegmentIdx !== -1,
    hasSecondWaybillHeader: secondWaybillIdx !== -1,
    hasRecipientDistrictHeader: districtIdx !== -1,
    trackingNumbers: intermediateRows.map((x) => x.trackingNumber),
  });

  let strippedPiiCount = 0;
  let mismatchCount = 0;
  let shortAddressCount = 0;

  const rows: RawExcelParcelRow[] = intermediateRows.map((item) => {
    const classification = classifyParcelDistrict({
      rawAddress: item.rawAddress,
      columnDistrict: item.colDistrict,
      columnCity: item.colCity,
    });
    if (classification.strippedPii) strippedPiiCount++;
    if (classification.districtMismatch) mismatchCount++;
    if (classification.isShortAddress) shortAddressCount++;

    const cleanedAddress = cleanHkAddressClient(classification.cleanedRawAddress);

    return {
      trackingNumber: item.trackingNumber,
      carrier,
      city: classification.parsedCity || classification.declaredCity || item.colCity,
      district: classification.parsedDistrict || classification.declaredDistrict || item.colDistrict,
      declaredDistrict: classification.declaredDistrict,
      declaredCity: classification.declaredCity || item.colCity,
      parsedDistrict: classification.parsedDistrict,
      parsedCity: classification.parsedCity,
      districtMismatch: classification.districtMismatch,
      isShortAddress: classification.isShortAddress,
      strippedPii: classification.strippedPii,
      jtSegmentCode: item.jtSegmentCode,
      jtThreeSegmentCode: item.jtThreeSegmentCode,
      jtLetter: item.jtLetter,
      weightKg: item.weightKg,
      rawAddress: classification.cleanedRawAddress,
      cleanedAddress,
    };
  });

  return {
    rows,
    skippedCount,
    carrier,
    hasWeightColumn: weightIdx !== -1,
    hasJtSegmentColumn: jtSegmentIdx !== -1 || jtThreeSegmentIdx !== -1,
    strippedPiiCount,
    mismatchCount,
    shortAddressCount,
    detectedColumns: {
      trackingNumber: headers[trackingIdx] || null,
      city: cityIdx !== -1 ? headers[cityIdx] : null,
      district: districtIdx !== -1 ? headers[districtIdx] : null,
      address: headers[addressIdx] || null,
      jtSegment: jtSegmentIdx !== -1 ? headers[jtSegmentIdx] : null,
      jtThreeSegment: jtThreeSegmentIdx !== -1 ? headers[jtThreeSegmentIdx] : null,
      weight: weightIdx !== -1 ? headers[weightIdx] : null,
    },
  };
}

function formatHkDateTime(ts?: number | null): string {
  if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) return '';
  return new Date(ts).toLocaleString('zh-HK', {
    timeZone: 'Asia/Hong_Kong',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function formatParcelStatusLabel(status: ParcelStatus): string {
  if (status === 'MATCHED') return '已匹配';
  if (status === 'MANUAL_RESOLVED') return '已人工覆核';
  if (status === 'EXCEPTION_OUT_OF_ZONE') return '異常 · 區外座標';
  return '異常 · 無法定位';
}

function formatCarrierLabel(carrier?: CarrierType): string {
  if (carrier === 'jt') return '極兔 J&T';
  if (carrier === 'deppon') return '德邦 Deppon';
  return '通用';
}

export function exportParcelsToExcel(
  parcels: ParcelRecord[],
  filenamePrefix = 'HK_SortHub_分撥報表'
): number {
  const rows = parcels.map((p) => ({
    运单编号: p.trackingNumber,
    物流商: formatCarrierLabel(p.carrier),
    極兔段碼: p.jtSegmentCode || '',
    極兔三段碼: p.jtThreeSegmentCode || '',
    分撥代碼: p.dispatchCode || '',
    分撥區域名稱: p.zoneName || '',
    區域描述: p.zoneDescription || '',
    分撥狀態: formatParcelStatusLabel(p.status),
    行政區: p.district || p.city || '',
    清洗後派送地址: p.cleanedAddress,
    定位引擎: p.geocodeProvider,
    掃描次數: p.scanCount,
    最新掃描時間: formatHkDateTime(p.scannedAt),
    更新時間: formatHkDateTime(p.updatedAt),
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 20 },
    { wch: 12 },
    { wch: 10 },
    { wch: 18 },
    { wch: 14 },
    { wch: 20 },
    { wch: 30 },
    { wch: 16 },
    { wch: 12 },
    { wch: 48 },
    { wch: 12 },
    { wch: 10 },
    { wch: 22 },
    { wch: 22 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '分撥與掃描報表');

  const stamp = new Date()
    .toLocaleString('sv-SE', { timeZone: 'Asia/Hong_Kong' })
    .replace(/[: ]/g, '-')
    .slice(0, 16);

  XLSX.writeFile(wb, `${filenamePrefix}_${stamp}.xlsx`);
  return rows.length;
}

export function downloadSampleExcelTemplate() {
  const sampleRows = [
    {
      序号: 1,
      运单编号: 'DPK365150264050',
      '毛重(kg)': 1,
      配送方式: '宅配',
      品名: '日用品包裹',
      收件人国家: 'HK',
      收件人省份: '香港特别行政区',
      收件人城市: '九龙',
      收件人区: '九龙城区',
      收件人详细地址: '九龙启德沐和街2号A座启枫阁722室',
    },
    {
      序号: 2,
      运单编号: 'DPK365150203024',
      '毛重(kg)': 1,
      配送方式: '宅配',
      品名: '服飾包裹',
      收件人国家: 'HK',
      收件人省份: '香港特别行政区',
      收件人城市: '新界',
      收件人区: '沙田区',
      收件人详细地址: '香港特别行政区新界沙田区Winners lodge 13 Ma Yeung path sha tin NT',
    },
    {
      序号: 3,
      运单编号: 'DPK365150263639',
      '毛重(kg)': 1,
      配送方式: '宅配',
      品名: '女裝包裹',
      收件人国家: 'HK',
      收件人省份: '香港特别行政区',
      收件人城市: '九龙',
      收件人区: '深水埗区',
      收件人详细地址: '香港特别行政区九龙深水埗区香港特别行政区九龙深水埗区FlatA/6F Block 1 , Caldecott hill , 2Caldecott Road , Cheung Sha Wan Kowloon',
    },
    {
      序号: 4,
      运单编号: 'DPK365150263939',
      '毛重(kg)': 1.04,
      配送方式: '宅配',
      品名: '護膚品包裹',
      收件人国家: 'HK',
      收件人省份: '香港特别行政区',
      收件人城市: '新界',
      收件人区: '大埔区',
      收件人详细地址: '香港大埔山塘路8号天钻第七座地下F室',
    },
    {
      序号: 5,
      运单编号: 'DPK365150262081',
      '毛重(kg)': 2.16,
      配送方式: '宅配',
      品名: '美妝儀器',
      收件人国家: 'HK',
      收件人省份: '香港特别行政区',
      收件人城市: '新界',
      收件人区: '沙田区',
      收件人详细地址: '区W 901 , Wu Yee Sun College , The Chinese University Of Hong Kong',
    },
  ];

  const ws = XLSX.utils.json_to_sheet(sampleRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '運單清表');
  XLSX.writeFile(wb, 'HK_SortHub_範例運單.xlsx');
}
