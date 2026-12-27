import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Pencil,
  Play,
  Search,
  Upload,
} from 'lucide-react';
import {
  ActiveGeocodeEngine,
  DataScope,
  DispatchZone,
  DistrictSourceMode,
  ImportFilterMode,
  ImportFilterPreferences,
  ParcelRecord,
  ParcelStats,
  ParcelStatus,
  ProviderStatus,
  RawExcelParcelRow,
} from '../types/sortation';
import {
  ParsedExcelManifest,
  downloadSampleExcelTemplate,
  exportParcelsToExcel,
  parseParcelExcel,
} from '../utils/excelParser';
import { findMatchingDispatchZoneDetail } from '../utils/geoMath';
import {
  UNKNOWN_DISTRICT_LABEL,
  UNKNOWN_SEGMENT_LABEL,
  getCityForHkDistrict,
} from '../utils/hkDistricts';
import { geocodeBatchAddresses } from '../services/geocodeClient';
import {
  fetchParcelsForExport,
  upsertParcelsBatchLocal,
} from '../services/localDbService';
import { ParcelEditModal } from './ParcelEditModal';
import { ExcelFilterPanel } from './ExcelFilterPanel';

export type ParcelStatusFilter =
  | 'ALL'
  | 'MATCHED'
  | 'EXCEPTION'
  | 'MANUAL_RESOLVED'
  | 'SCANNED';

interface ParcelImporterProps {
  zones: DispatchZone[];
  parcels: ParcelRecord[];
  stats: ParcelStats;
  scope: DataScope;
  onScopeChange: (scope: DataScope) => void;
  statusFilter: ParcelStatusFilter;
  onStatusFilterChange: (status: ParcelStatusFilter) => void;
  searchTerm: string;
  onSearchTermChange: (q: string) => void;
  isLoadingParcels?: boolean;
  onRefresh: () => void;
  providerStatus: ProviderStatus;
  syncDays: number;
  importFilterPrefs: ImportFilterPreferences;
  onSaveImportFilterPrefs: (prefs: ImportFilterPreferences) => Promise<void>;
  onJumpToExceptions: () => void;
  onJumpToZones: () => void;
}

const GOOGLE_TTL_MS = 29 * 24 * 60 * 60 * 1000;

function formatScanTimestamp(ts?: number | null): string {
  if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) return '—';
  return new Date(ts).toLocaleString('zh-HK', {
    timeZone: 'Asia/Hong_Kong',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export const ParcelImporter: React.FC<ParcelImporterProps> = ({
  zones,
  parcels,
  stats,
  scope,
  onScopeChange,
  statusFilter,
  onStatusFilterChange,
  searchTerm,
  onSearchTermChange,
  isLoadingParcels,
  onRefresh,
  providerStatus,
  syncDays,
  importFilterPrefs,
  onSaveImportFilterPrefs,
  onJumpToExceptions,
  onJumpToZones,
}) => {
  const [stagedFileName, setStagedFileName] = useState<string>('');
  const [stagedManifest, setStagedManifest] = useState<ParsedExcelManifest | null>(null);
  const [filterMode, setFilterMode] = useState<ImportFilterMode>('district');
  const [districtSource, setDistrictSource] = useState<DistrictSourceMode>('smart');
  const [selectedDistricts, setSelectedDistricts] = useState<string[]>([]);
  const [selectedJtSegments, setSelectedJtSegments] = useState<string[]>([]);
  const [newSegmentCodes, setNewSegmentCodes] = useState<string[]>([]);

  const [primaryProvider, setPrimaryProvider] = useState<ActiveGeocodeEngine>(
    providerStatus.maptilerConfigured
      ? 'maptiler'
      : providerStatus.googleConfigured
      ? 'google'
      : 'maptiler'
  );
  const [hasChosenProvider, setHasChosenProvider] = useState(false);
  const [enableFallback, setEnableFallback] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0, matched: 0, exceptions: 0 });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [editingParcel, setEditingParcel] = useState<ParcelRecord | null>(null);

  useEffect(() => {
    if (hasChosenProvider) return;
    if (providerStatus.maptilerConfigured) {
      setPrimaryProvider('maptiler');
    } else if (providerStatus.googleConfigured) {
      setPrimaryProvider('google');
    }
  }, [providerStatus.maptilerConfigured, providerStatus.googleConfigured, hasChosenProvider]);

  const applyPrefsToManifest = (
    manifest: ParsedExcelManifest,
    prefs: ImportFilterPreferences
  ) => {
    const canUseSegment = manifest.carrier === 'jt' || manifest.hasJtSegmentColumn;
    const presentDistricts = new Set<string>();
    const presentSegments = new Set<string>();
    const nextDistrictSource: DistrictSourceMode = prefs.hasSavedPrefs
      ? prefs.districtSource
      : 'smart';

    for (const r of manifest.rows) {
      const dist =
        nextDistrictSource === 'declared'
          ? r.declaredDistrict || r.parsedDistrict
          : r.parsedDistrict || r.declaredDistrict;
      presentDistricts.add(dist || UNKNOWN_DISTRICT_LABEL);
      if (canUseSegment) {
        presentSegments.add(r.jtSegmentCode || UNKNOWN_SEGMENT_LABEL);
      }
    }

    setDistrictSource(nextDistrictSource);

    if (prefs.hasSavedPrefs) {
      const nextMode: ImportFilterMode =
        prefs.filterMode === 'jt_segment' && canUseSegment ? 'jt_segment' : 'district';
      setFilterMode(nextMode);
      setSelectedDistricts(
        Array.from(presentDistricts).filter((d) => prefs.selectedDistricts.includes(d))
      );

      if (canUseSegment) {
        const savedSegSet = new Set(prefs.selectedJtSegments);
        const segList = Array.from(presentSegments);
        const savedWasConfigured = savedSegSet.size > 0;
        if (savedWasConfigured) {
          setSelectedJtSegments(segList.filter((s) => savedSegSet.has(s)));
          setNewSegmentCodes(
            segList
              .filter((s) => s !== UNKNOWN_SEGMENT_LABEL && !savedSegSet.has(s))
              .sort((a, b) => a.localeCompare(b, 'en'))
          );
        } else {
          // If user saved district preferences before ever uploading a J&T sheet, default all segments checked once
          setSelectedJtSegments(prefs.filterMode === 'jt_segment' ? [] : segList);
          setNewSegmentCodes([]);
        }
      } else {
        setSelectedJtSegments([]);
        setNewSegmentCodes([]);
      }
    } else {
      setFilterMode('district');
      setSelectedDistricts(Array.from(presentDistricts));
      setSelectedJtSegments(canUseSegment ? Array.from(presentSegments) : []);
      setNewSegmentCodes([]);
    }
  };

  const handleExcelSelect = async (file: File) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const parsed = await parseParcelExcel(file);
      if (parsed.rows.length === 0) {
        setErrorMsg('檔案中找不到任何有效宅配運單（請確認「运单编号」與地址欄位是否齊全）。');
        setStagedManifest(null);
        setStagedFileName('');
        return;
      }
      setStagedFileName(file.name);
      setStagedManifest(parsed);
      applyPrefsToManifest(parsed, importFilterPrefs);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Excel 解析失敗');
    }
  };

  const filteredStagedRows = useMemo(() => {
    if (!stagedManifest) return [];
    const canUseSegment = stagedManifest.carrier === 'jt' || stagedManifest.hasJtSegmentColumn;
    if (filterMode === 'jt_segment' && canUseSegment) {
      const segSet = new Set(selectedJtSegments);
      return stagedManifest.rows.filter((r) =>
        segSet.has(r.jtSegmentCode || UNKNOWN_SEGMENT_LABEL)
      );
    }
    const distSet = new Set(selectedDistricts);
    return stagedManifest.rows.filter((r) => {
      const d =
        districtSource === 'declared'
          ? r.declaredDistrict || r.parsedDistrict
          : r.parsedDistrict || r.declaredDistrict;
      return distSet.has(d || UNKNOWN_DISTRICT_LABEL);
    });
  }, [stagedManifest, filterMode, districtSource, selectedDistricts, selectedJtSegments]);

  const skippedByFilterCount = stagedManifest
    ? Math.max(0, stagedManifest.rows.length - filteredStagedRows.length)
    : 0;

  const handleClearStagedFile = () => {
    setStagedManifest(null);
    setStagedFileName('');
    setNewSegmentCodes([]);
    setErrorMsg(null);
    setStatusMsg(null);
  };

  const handleRunBatchSortation = async () => {
    if (!stagedManifest || filteredStagedRows.length === 0) return;
    if (zones.length === 0) {
      setErrorMsg('本地資料庫尚未設定任何 KML/KMZ 分撥多邊形，請先前往「KML/KMZ 圖層」發布分撥區域。');
      return;
    }

    const rowsToProcess = filteredStagedRows;
    const skippedCountByFilter = stagedManifest.rows.length - rowsToProcess.length;
    const canUseSegment = stagedManifest.carrier === 'jt' || stagedManifest.hasJtSegmentColumn;

    // Persist operator filter preferences (non-blocking)
    const prefsToSave: ImportFilterPreferences = {
      filterMode: canUseSegment ? filterMode : importFilterPrefs.filterMode,
      selectedDistricts:
        filterMode === 'district' || !canUseSegment
          ? selectedDistricts
          : importFilterPrefs.selectedDistricts,
      selectedJtSegments:
        canUseSegment && filterMode === 'jt_segment'
          ? selectedJtSegments
          : importFilterPrefs.selectedJtSegments,
      districtSource,
      hasSavedPrefs: true,
    };
    onSaveImportFilterPrefs(prefsToSave).catch(() => {});

    setIsProcessing(true);
    setErrorMsg(null);
    setStatusMsg(null);

    const total = rowsToProcess.length;
    let done = 0;
    let matched = 0;
    let exceptions = 0;
    setProgress({ done: 0, total, matched: 0, exceptions: 0 });

    const CHUNK_SIZE = 25;
    const processedRecords: ParcelRecord[] = [];
    let geocodeFailed = 0;
    let outOfZone = 0;
    let cachedReusedCount = 0;
    const errorCounts = new Map<string, number>();

    try {
      const resolveRowAdmin = (r: RawExcelParcelRow) => {
        const effDist =
          districtSource === 'declared'
            ? r.declaredDistrict || r.parsedDistrict
            : r.parsedDistrict || r.declaredDistrict;
        const effCity =
          districtSource === 'declared'
            ? r.declaredCity || getCityForHkDistrict(effDist) || r.city
            : r.parsedCity || getCityForHkDistrict(effDist) || r.city;
        return { city: effCity, district: effDist };
      };

      // Deduplicate identical addresses within the SELECTED batch before hitting /api/geocode/batch
      const makeBatchKey = (r: RawExcelParcelRow) => {
        const admin = resolveRowAdmin(r);
        return `${r.cleanedAddress.toLowerCase().replace(/\s+/g, '')}|${admin.city}|${admin.district}`;
      };

      const uniqueReps: RawExcelParcelRow[] = [];
      const seenKeys = new Set<string>();
      for (const row of rowsToProcess) {
        const k = makeBatchKey(row);
        if (!seenKeys.has(k)) {
          seenKeys.add(k);
          uniqueReps.push(row);
        }
      }

      const geoByKey = new Map<string, Awaited<ReturnType<typeof geocodeBatchAddresses>>[number]>();
      let processedUnique = 0;

      for (let i = 0; i < uniqueReps.length; i += CHUNK_SIZE) {
        const chunk = uniqueReps.slice(i, i + CHUNK_SIZE);
        const geoResults = await geocodeBatchAddresses(
          chunk.map((r) => {
            const admin = resolveRowAdmin(r);
            return {
              id: r.trackingNumber,
              address: r.rawAddress,
              city: admin.city,
              district: admin.district,
            };
          }),
          primaryProvider,
          enableFallback
        );

        const resultMap = new Map(geoResults.map((g) => [g.id, g]));
        for (const rep of chunk) {
          const g = resultMap.get(rep.trackingNumber);
          if (g) {
            geoByKey.set(makeBatchKey(rep), g);
          }
          processedUnique++;
        }

        const approxDone = Math.min(
          total,
          Math.round((processedUnique / Math.max(uniqueReps.length, 1)) * total)
        );
        setProgress({ done: approxDone, total, matched, exceptions });
      }

      const countedRepKeys = new Set<string>();

      for (const row of rowsToProcess) {
        const key = makeBatchKey(row);
        const admin = resolveRowAdmin(row);
        const geo = geoByKey.get(key);
        const isFirstOccurrence = !countedRepKeys.has(key);
        countedRepKeys.add(key);

        if (geo?.ok && (!isFirstOccurrence || geo.cached)) {
          cachedReusedCount++;
        }

        let status: ParcelStatus = 'EXCEPTION_GEOCODE';
        let dispatchCode = '';
        let zoneName = '';
        let zoneDescription = '';
        let lat: number | null = null;
        let lng: number | null = null;

        if (geo && geo.ok && typeof geo.lat === 'number' && typeof geo.lng === 'number') {
          lat = geo.lat;
          lng = geo.lng;
          const matchedDetail = findMatchingDispatchZoneDetail(lat, lng, zones);
          if (matchedDetail) {
            status = 'MATCHED';
            dispatchCode = matchedDetail.zone.code;
            zoneName = matchedDetail.zone.name;
            zoneDescription = matchedDetail.description;
            matched++;
          } else {
            status = 'EXCEPTION_OUT_OF_ZONE';
            exceptions++;
            outOfZone++;
          }
        } else {
          status = 'EXCEPTION_GEOCODE';
          exceptions++;
          geocodeFailed++;
          const reason = geo?.error || 'Address not found';
          errorCounts.set(reason, (errorCounts.get(reason) || 0) + 1);
        }

        processedRecords.push({
          trackingNumber: row.trackingNumber,
          city: admin.city,
          district: admin.district,
          cleanedAddress: row.cleanedAddress,
          lat,
          lng,
          geocodeProvider: geo?.provider || 'none',
          geocodeConfidence: geo?.confidence || (geo?.error ? geo.error.slice(0, 64) : 'FAILED'),
          geocodeExpiresAt: geo?.provider === 'google' ? Date.now() + GOOGLE_TTL_MS : null,
          dispatchCode,
          zoneName,
          zoneDescription,
          status,
          scanCount: 0,
          scannedAt: null,
          carrier: row.carrier,
          jtSegmentCode: row.jtSegmentCode || '',
          jtThreeSegmentCode: row.jtThreeSegmentCode || '',
        });

        done++;
      }

      setProgress({ done: total, total, matched, exceptions });

      await upsertParcelsBatchLocal(processedRecords);
      setStagedManifest(null);
      setStagedFileName('');
      setNewSegmentCodes([]);

      const topError = Array.from(errorCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0];
      const detailParts: string[] = [];
      if (skippedCountByFilter > 0) {
        detailParts.push(`已依篩選略過 ${skippedCountByFilter} 筆`);
      }
      if (cachedReusedCount > 0) {
        detailParts.push(`複用舊座標/同地址快取 ${cachedReusedCount} 筆，免重複呼叫 API`);
      }
      if (geocodeFailed > 0) {
        detailParts.push(`無法定位 ${geocodeFailed} 筆${topError ? `（主因：${topError}）` : ''}`);
      }
      if (outOfZone > 0) {
        detailParts.push(`區外座標 ${outOfZone} 筆（座標不在 KML 多邊形內）`);
      }
      const detailSuffix = detailParts.length > 0 ? ` [${detailParts.join('；')}]` : '';

      setStatusMsg(
        `批次計算完成並已寫入本地 SQLite 資料庫：共處理 ${total} 筆宅配運單，成功分撥 ${matched} 筆，異常待覆核 ${exceptions} 筆${detailSuffix}。`
      );
      onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '批次地理編碼或寫入本地資料庫失敗');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleExportReport = async () => {
    setIsExporting(true);
    setErrorMsg(null);
    try {
      const exportList = await fetchParcelsForExport({
        scope,
        status: statusFilter,
        search: searchTerm,
      });
      if (exportList.length === 0) {
        setErrorMsg('目前篩選範圍內沒有可匯出的運單資料。');
        return;
      }
      const count = exportParcelsToExcel(exportList);
      setStatusMsg(`已匯出 ${count} 筆含分撥代碼與最新掃描時間的 Excel 報表。`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '匯出 Excel 報表失敗');
    } finally {
      setIsExporting(false);
    }
  };

  const renderStatusText = (p: ParcelRecord) => {
    if (p.status === 'MATCHED') {
      return <span className="text-emerald-700 font-medium">已匹配</span>;
    }
    if (p.status === 'MANUAL_RESOLVED') {
      return <span className="text-blue-700 font-medium">已人工覆核</span>;
    }
    if (p.status === 'EXCEPTION_OUT_OF_ZONE') {
      return <span className="text-amber-700 font-medium">異常 · 區外座標</span>;
    }
    return (
      <span
        className="text-rose-700 font-medium"
        title={p.geocodeConfidence || 'FAILED'}
      >
        異常 · 無法定位{p.geocodeConfidence ? ` (${p.geocodeConfidence})` : ''}
      </span>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">運單匯入與分撥計算</h1>
          <p className="text-sm text-slate-600 mt-1">
            匯入宅配 Excel 清表（索引「运单编号」），永久保存於本地 SQLite 資料庫並自動同步近 {syncDays} 天數據至現場掃描端。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={isExporting}
            onClick={handleExportReport}
            className="px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4" />
            {isExporting ? '匯出報表中...' : '匯出分撥報表 (.xlsx)'}
          </button>

          <button
            type="button"
            onClick={downloadSampleExcelTemplate}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-slate-500" />
            下載範例 Excel
          </button>
        </div>
      </div>

      {/* Warning if no KML/KMZ zones exist */}
      {zones.length === 0 && (
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm text-amber-900">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
            <span>本地資料庫尚未建立任何 KML/KMZ 分撥多邊形，匯入前請先上傳分撥圖層。</span>
          </div>
          <button
            type="button"
            onClick={onJumpToZones}
            className="px-3.5 py-1.5 bg-amber-900 text-white text-xs font-medium rounded-lg hover:bg-amber-800 cursor-pointer whitespace-nowrap"
          >
            前往設定圖層
          </button>
        </div>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">
            {scope === 'recent' ? `近 ${syncDays} 天總運單數` : '歷史永久總運單數'}
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-900 font-mono-tabular">
            {stats.total}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">已完成分撥代碼</div>
          <div className="mt-1 text-2xl font-bold text-emerald-700 font-mono-tabular">
            {stats.matched}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center justify-between gap-2">
          <div>
            <div className="text-xs font-medium text-slate-500">異常待人工覆核</div>
            <div className="mt-1 text-2xl font-bold text-amber-600 font-mono-tabular">
              {stats.exceptions}
            </div>
          </div>
          {stats.exceptions > 0 && (
            <button
              type="button"
              onClick={onJumpToExceptions}
              className="px-3 py-1.5 text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200 rounded-lg hover:bg-amber-100 cursor-pointer whitespace-nowrap"
            >
              立即覆核
            </button>
          )}
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">現場已到倉掃描</div>
          <div className="mt-1 text-2xl font-bold text-blue-600 font-mono-tabular">
            {stats.scanned}
          </div>
        </div>
      </div>

      {/* Upload & Provider Control Panel */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <label className="lg:col-span-6 border-2 border-dashed border-slate-300 hover:border-blue-500 rounded-xl p-6 flex flex-col items-center justify-center text-center cursor-pointer transition-colors">
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleExcelSelect(f);
                e.currentTarget.value = '';
              }}
            />
            <Upload className="w-8 h-8 text-slate-400 mb-2" />
            <p className="text-sm font-semibold text-slate-800">
              上傳宅配運單 Excel (.xlsx / .xls / .csv)
            </p>
            <p className="text-xs text-slate-500 mt-1">
              支援極兔（可缺重量欄）與德邦車紙（索引「运单编号」），上傳後可篩選香港 18 區或極兔段碼並自動略過收件人個資
            </p>
          </label>

          <div className="lg:col-span-6 flex flex-col justify-between space-y-4 bg-slate-50 border border-slate-200 rounded-xl p-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">
                  選擇地理編碼 API 引擎
                </span>
                <span className="text-xs text-slate-500">僅解析香港地址</span>
              </div>

              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-200/80 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setHasChosenProvider(true);
                    setPrimaryProvider('maptiler');
                  }}
                  className={`px-3 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    primaryProvider === 'maptiler'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  MapTiler API {providerStatus.maptilerConfigured ? '· 已連線' : '· 未設金鑰'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHasChosenProvider(true);
                    setPrimaryProvider('google');
                  }}
                  className={`px-3 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    primaryProvider === 'google'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Google Maps API {providerStatus.googleConfigured ? '· 已連線' : '· 未設金鑰'}
                </button>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={enableFallback}
                  onChange={(e) => setEnableFallback(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span>主引擎無法定位時，自動切換另一引擎補查（提高命中率）</span>
              </label>

              {!providerStatus.maptilerConfigured && primaryProvider === 'maptiler' && (
                <p className="text-xs text-amber-700">
                  提示：伺服器環境尚未偵測到 MAPTILER_API_KEY，請於 Secrets 設定或切換使用 Google Maps API。
                </p>
              )}
            </div>

            <button
              type="button"
              disabled={!stagedManifest || filteredStagedRows.length === 0 || isProcessing || zones.length === 0}
              onClick={handleRunBatchSortation}
              className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium rounded-lg inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Play className="w-4 h-4" />
              {isProcessing
                ? `批次定位與分撥中 (${progress.done}/${progress.total})...`
                : stagedManifest
                ? filteredStagedRows.length > 0
                  ? `開始定位並匯入 ${filteredStagedRows.length} 筆訂單`
                  : '請至少勾選一個行政區或段碼'
                : '請先選擇 Excel 檔案'}
            </button>
          </div>
        </div>

        {/* Progress Bar */}
        {isProcessing && progress.total > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-600 font-mono-tabular">
              <span>進度：{progress.done} / {progress.total}</span>
              <span>已匹配 {progress.matched} · 異常 {progress.exceptions}</span>
            </div>
            <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-600 transition-all duration-200"
                style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
              />
            </div>
          </div>
        )}

        {/* District / J&T Segment Filter & Preview Panel before running */}
        {stagedManifest && !isProcessing && (
          <ExcelFilterPanel
            fileName={stagedFileName}
            carrier={stagedManifest.carrier}
            hasWeightColumn={stagedManifest.hasWeightColumn}
            hasJtSegmentColumn={stagedManifest.hasJtSegmentColumn}
            skippedBlankOrDupCount={stagedManifest.skippedCount}
            strippedPiiCount={stagedManifest.strippedPiiCount}
            rows={stagedManifest.rows}
            filterMode={filterMode}
            onFilterModeChange={setFilterMode}
            districtSource={districtSource}
            onDistrictSourceChange={setDistrictSource}
            selectedDistricts={selectedDistricts}
            onSelectedDistrictsChange={setSelectedDistricts}
            selectedJtSegments={selectedJtSegments}
            onSelectedJtSegmentsChange={setSelectedJtSegments}
            newSegmentCodes={newSegmentCodes}
            hasSavedPrefs={Boolean(importFilterPrefs.hasSavedPrefs)}
            onApplySavedPrefs={() => applyPrefsToManifest(stagedManifest, importFilterPrefs)}
            onClearFile={handleClearStagedFile}
            selectedRowCount={filteredStagedRows.length}
            skippedByFilterCount={skippedByFilterCount}
          />
        )}

        {errorMsg && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700">
            {errorMsg}
          </div>
        )}
        {statusMsg && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}
      </div>

      {/* Live SQLite Parcels Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {/* Scope Toggle: Recent Configurable Days vs All Historical Records */}
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => onScopeChange('recent')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  scope === 'recent'
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                近 {syncDays} 天活躍
              </button>
              <button
                type="button"
                onClick={() => onScopeChange('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  scope === 'all'
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                全部歷史紀錄
              </button>
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
              {(
                [
                  ['ALL', '全部'],
                  ['MATCHED', '已匹配'],
                  ['EXCEPTION', '異常待覆核'],
                  ['MANUAL_RESOLVED', '已人工覆核'],
                  ['SCANNED', '已到倉掃描'],
                ] as Array<[ParcelStatusFilter, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => onStatusFilterChange(key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    statusFilter === key
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => onSearchTermChange(e.target.value)}
              placeholder="搜尋运单编号、分撥代碼或地址..."
              className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </div>
        </div>

        {parcels.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <FileSpreadsheet className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm text-slate-600">
              {isLoadingParcels
                ? '正在查詢本地 SQLite 資料庫...'
                : stats.total === 0
                ? '本地資料庫尚無運單資料，請上傳 Excel 檔案進行地理編碼與分撥計算。'
                : '沒有符合目前篩選條件的運單紀錄。'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-4">运单编号</th>
                  <th className="py-2.5 px-4">分撥代碼</th>
                  <th className="py-2.5 px-4">狀態</th>
                  <th className="py-2.5 px-4">行政區</th>
                  <th className="py-2.5 px-4">清洗後派送地址</th>
                  <th className="py-2.5 px-4">引擎</th>
                  <th className="py-2.5 px-4 text-right">掃描次數</th>
                  <th className="py-2.5 px-4 text-right">最新掃描時間</th>
                  <th className="py-2.5 px-4 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {parcels.map((p) => (
                  <tr key={p.trackingNumber} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono-tabular font-semibold text-slate-900 whitespace-nowrap">
                      {p.trackingNumber}
                    </td>
                    <td className="py-2.5 px-4 font-mono-tabular font-bold text-sm text-slate-900 whitespace-nowrap">
                      {p.dispatchCode || '—'}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      {renderStatusText(p)}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                      <span>{p.district || p.city || '—'}</span>
                      {p.jtSegmentCode ? (
                        <span className="ml-1.5 font-mono-tabular text-[11px] text-slate-400">
                          {p.jtSegmentCode}
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 max-w-md truncate" title={p.cleanedAddress}>
                      {p.cleanedAddress}
                    </td>
                    <td className="py-2.5 px-4 font-mono-tabular text-slate-500 whitespace-nowrap">
                      {p.geocodeProvider}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular text-slate-800 whitespace-nowrap">
                      {p.scanCount}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular text-slate-500 whitespace-nowrap">
                      {formatScanTimestamp(p.scannedAt)}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setEditingParcel(p)}
                        className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 hover:text-slate-900 rounded-md inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Pencil className="w-3 h-3" />
                        修改
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editingParcel && (
        <ParcelEditModal
          parcel={editingParcel}
          zones={zones}
          providerStatus={providerStatus}
          onClose={() => setEditingParcel(null)}
          onSaved={(updated) => {
            setEditingParcel(null);
            setErrorMsg(null);
            setStatusMsg(
              `已更新運單 ${updated.trackingNumber} 的分撥代碼為 ${updated.dispatchCode}，現場掃描端已即時同步。`
            );
            onRefresh();
          }}
        />
      )}
    </div>
  );
};
