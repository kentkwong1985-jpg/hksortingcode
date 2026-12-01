import * as XLSX from 'xlsx';
import { ParcelRecord, ParcelStatus, RawExcelParcelRow } from '../types/sortation';
import { cleanHkAddressClient, normalizeTrackingNumber } from './geoMath';

const HEADER_ALIASES = {
  trackingNumber: ['运单编号', '運單編號', '运单号', '運單號', 'tracking_number', 'trackingno', 'waybill'],
  city: ['收件人城市', '城市', 'city'],
  district: ['收件人区', '收件人區', '区域', '區域', 'district'],
  address: ['收件人详细地址', '收件人詳細地址', '详细地址', '詳細地址', '地址', 'address'],
};

function findHeaderKey(headers: string[], candidates: string[]): string | null {
  const normalizedMap = new Map<string, string>();
  headers.forEach((h) => normalizedMap.set(h.trim().toLowerCase(), h));

  for (const c of candidates) {
    const found = normalizedMap.get(c.toLowerCase());
    if (found) return found;
  }

  // Fuzzy substring fallback
  for (const h of headers) {
    const low = h.trim().toLowerCase();
    if (candidates.some((c) => low.includes(c.toLowerCase()))) {
      return h;
    }
  }
  return null;
}

export async function parseParcelExcel(file: File): Promise<{
  rows: RawExcelParcelRow[];
  skippedCount: number;
  detectedColumns: Record<string, string | null>;
}> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('Excel 檔案中沒有可用的工作表');
  }

  const sheet = workbook.Sheets[firstSheetName];
  const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

  if (jsonRows.length === 0) {
    throw new Error('工作表內沒有任何資料列');
  }

  const headers = Object.keys(jsonRows[0]);
  const trackingCol = findHeaderKey(headers, HEADER_ALIASES.trackingNumber);
  const cityCol = findHeaderKey(headers, HEADER_ALIASES.city);
  const districtCol = findHeaderKey(headers, HEADER_ALIASES.district);
  const addressCol = findHeaderKey(headers, HEADER_ALIASES.address);

  if (!trackingCol) {
    throw new Error('找不到「运单编号」欄位，請確認 Excel 表頭格式');
  }
  if (!addressCol) {
    throw new Error('找不到「收件人详细地址」欄位，請確認 Excel 表頭格式');
  }

  const seen = new Set<string>();
  const rows: RawExcelParcelRow[] = [];
  let skippedCount = 0;

  for (const row of jsonRows) {
    const rawTracking = String(row[trackingCol] ?? '');
    const trackingNumber = normalizeTrackingNumber(rawTracking);
    const rawAddress = String(row[addressCol] ?? '').trim();

    if (!trackingNumber || trackingNumber.length < 2 || !rawAddress) {
      skippedCount++;
      continue;
    }

    if (seen.has(trackingNumber)) {
      skippedCount++;
      continue;
    }
    seen.add(trackingNumber);

    const city = cityCol ? String(row[cityCol] ?? '').trim().slice(0, 64) : '';
    const district = districtCol ? String(row[districtCol] ?? '').trim().slice(0, 64) : '';

    // PII fields (收件人姓名 / 收件人电话) are intentionally ignored and never persisted
    rows.push({
      trackingNumber: trackingNumber.slice(0, 64),
      city,
      district,
      rawAddress,
      cleanedAddress: cleanHkAddressClient(rawAddress),
    });
  }

  return {
    rows,
    skippedCount,
    detectedColumns: {
      trackingNumber: trackingCol,
      city: cityCol,
      district: districtCol,
      address: addressCol,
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

export function exportParcelsToExcel(
  parcels: ParcelRecord[],
  filenamePrefix = 'HK_SortHub_分撥報表'
): number {
  const rows = parcels.map((p) => ({
    运单编号: p.trackingNumber,
    分撥代碼: p.dispatchCode || '',
    分撥區域名稱: p.zoneName || '',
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
    { wch: 14 },
    { wch: 20 },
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
