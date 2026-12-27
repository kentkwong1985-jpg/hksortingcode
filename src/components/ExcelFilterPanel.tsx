import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  CarrierType,
  DistrictSourceMode,
  ImportFilterMode,
  RawExcelParcelRow,
} from '../types/sortation';
import {
  HK_DISTRICT_GROUPS,
  UNKNOWN_DISTRICT_LABEL,
  UNKNOWN_SEGMENT_LABEL,
} from '../utils/hkDistricts';

export interface ExcelFilterPanelProps {
  fileName: string;
  carrier: CarrierType;
  hasWeightColumn: boolean;
  hasJtSegmentColumn: boolean;
  skippedBlankOrDupCount: number;
  strippedPiiCount: number;
  rows: RawExcelParcelRow[];
  filterMode: ImportFilterMode;
  onFilterModeChange: (mode: ImportFilterMode) => void;
  districtSource: DistrictSourceMode;
  onDistrictSourceChange: (source: DistrictSourceMode) => void;
  selectedDistricts: string[];
  onSelectedDistrictsChange: (next: string[]) => void;
  selectedJtSegments: string[];
  onSelectedJtSegmentsChange: (next: string[]) => void;
  newSegmentCodes: string[];
  hasSavedPrefs: boolean;
  onApplySavedPrefs: () => void;
  onClearFile: () => void;
  selectedRowCount: number;
  skippedByFilterCount: number;
}

type PreviewTab = 'selected' | 'skipped' | 'mismatch';

function getRowEffectiveDistrict(
  row: RawExcelParcelRow,
  districtSource: DistrictSourceMode
): string {
  const raw =
    districtSource === 'declared'
      ? row.declaredDistrict || row.parsedDistrict
      : row.parsedDistrict || row.declaredDistrict;
  return raw || UNKNOWN_DISTRICT_LABEL;
}

function formatCarrierName(carrier: CarrierType): string {
  if (carrier === 'jt') return '極兔 J&T';
  if (carrier === 'deppon') return '德邦 Deppon';
  return '通用表格';
}

export const ExcelFilterPanel: React.FC<ExcelFilterPanelProps> = ({
  fileName,
  carrier,
  hasWeightColumn,
  hasJtSegmentColumn,
  skippedBlankOrDupCount,
  strippedPiiCount,
  rows,
  filterMode,
  onFilterModeChange,
  districtSource,
  onDistrictSourceChange,
  selectedDistricts,
  onSelectedDistrictsChange,
  selectedJtSegments,
  onSelectedJtSegmentsChange,
  newSegmentCodes,
  hasSavedPrefs,
  onApplySavedPrefs,
  onClearFile,
  selectedRowCount,
  skippedByFilterCount,
}) => {
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewTab, setPreviewTab] = useState<PreviewTab>('selected');

  const canUseJtSegment = carrier === 'jt' || hasJtSegmentColumn;

  const districtStats = useMemo(() => {
    const counts = new Map<string, number>();
    const mismatchByDist = new Map<string, number>();
    let totalMismatch = 0;
    let totalShort = 0;

    for (const r of rows) {
      const dist = getRowEffectiveDistrict(r, districtSource);
      counts.set(dist, (counts.get(dist) || 0) + 1);
      if (r.districtMismatch) {
        totalMismatch++;
        mismatchByDist.set(dist, (mismatchByDist.get(dist) || 0) + 1);
      }
      if (r.isShortAddress) {
        totalShort++;
      }
    }

    return {
      counts,
      mismatchByDist,
      totalMismatch,
      totalShort,
      unknownCount: counts.get(UNKNOWN_DISTRICT_LABEL) || 0,
    };
  }, [rows, districtSource]);

  const segmentStats = useMemo(() => {
    const counts = new Map<string, number>();
    const distFreq = new Map<string, Map<string, number>>();

    for (const r of rows) {
      const seg = r.jtSegmentCode || UNKNOWN_SEGMENT_LABEL;
      counts.set(seg, (counts.get(seg) || 0) + 1);
      const d = getRowEffectiveDistrict(r, districtSource);
      if (d !== UNKNOWN_DISTRICT_LABEL) {
        let m = distFreq.get(seg);
        if (!m) {
          m = new Map<string, number>();
          distFreq.set(seg, m);
        }
        m.set(d, (m.get(d) || 0) + 1);
      }
    }

    const items = Array.from(counts.entries())
      .sort(([a], [b]) => {
        if (a === UNKNOWN_SEGMENT_LABEL) return 1;
        if (b === UNKNOWN_SEGMENT_LABEL) return -1;
        return a.localeCompare(b, 'en');
      })
      .map(([code, count]) => {
        const freq = distFreq.get(code);
        let topDistrict = '';
        let topCount = 0;
        if (freq) {
          for (const [d, c] of freq.entries()) {
            if (c > topCount) {
              topDistrict = d;
              topCount = c;
            }
          }
        }
        return { code, count, topDistrict };
      });

    return items;
  }, [rows, districtSource]);

  const selectedDistrictSet = useMemo(() => new Set(selectedDistricts), [selectedDistricts]);
  const selectedSegmentSet = useMemo(() => new Set(selectedJtSegments), [selectedJtSegments]);

  const allPresentDistricts = useMemo(
    () => Array.from(districtStats.counts.keys()),
    [districtStats.counts]
  );

  const allPresentSegments = useMemo(
    () => segmentStats.map((s) => s.code),
    [segmentStats]
  );

  const handleToggleDistrict = (dist: string) => {
    const next = new Set(selectedDistrictSet);
    if (next.has(dist)) next.delete(dist);
    else next.add(dist);
    onSelectedDistrictsChange(Array.from(next));
  };

  const handleToggleSegment = (code: string) => {
    const next = new Set(selectedSegmentSet);
    if (next.has(code)) next.delete(code);
    else next.add(code);
    onSelectedJtSegmentsChange(Array.from(next));
  };

  const handleSelectAll = () => {
    if (filterMode === 'jt_segment' && canUseJtSegment) {
      onSelectedJtSegmentsChange(allPresentSegments);
    } else {
      onSelectedDistrictsChange(allPresentDistricts);
    }
  };

  const handleSelectNone = () => {
    if (filterMode === 'jt_segment' && canUseJtSegment) {
      onSelectedJtSegmentsChange([]);
    } else {
      onSelectedDistrictsChange([]);
    }
  };

  const handleInvert = () => {
    if (filterMode === 'jt_segment' && canUseJtSegment) {
      const next = allPresentSegments.filter((c) => !selectedSegmentSet.has(c));
      onSelectedJtSegmentsChange(next);
    } else {
      const next = allPresentDistricts.filter((d) => !selectedDistrictSet.has(d));
      onSelectedDistrictsChange(next);
    }
  };

  const isRowSelected = (r: RawExcelParcelRow) => {
    if (filterMode === 'jt_segment' && canUseJtSegment) {
      return selectedSegmentSet.has(r.jtSegmentCode || UNKNOWN_SEGMENT_LABEL);
    }
    return selectedDistrictSet.has(getRowEffectiveDistrict(r, districtSource));
  };

  const previewRows = useMemo(() => {
    if (previewTab === 'mismatch') {
      return rows.filter((r) => r.districtMismatch);
    }
    if (previewTab === 'skipped') {
      return rows.filter((r) => !isRowSelected(r));
    }
    return rows.filter((r) => isRowSelected(r));
  }, [rows, previewTab, filterMode, canUseJtSegment, districtSource, selectedDistrictSet, selectedSegmentSet]);

  const handleJumpMismatch = () => {
    setPreviewOpen(true);
    setPreviewTab('mismatch');
  };

  return (
    <div className="border border-slate-200 rounded-xl bg-white overflow-hidden">
      {/* Carrier & Data Diagnostics Header */}
      <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-700">
          <span className="font-semibold text-slate-900">
            已辨識：{formatCarrierName(carrier)}
          </span>
          <span className="text-slate-300">|</span>
          <span className="truncate max-w-[200px] sm:max-w-xs text-slate-600" title={fileName}>
            {fileName}
          </span>
          <span className="text-slate-300">|</span>
          <span className="font-mono-tabular text-slate-800">
            有效 {rows.length} 筆
          </span>
          {skippedBlankOrDupCount > 0 && (
            <span className="text-slate-500 font-mono-tabular">
              （已剔除空白/重複 {skippedBlankOrDupCount} 筆）
            </span>
          )}
          {carrier === 'jt' && !hasWeightColumn && (
            <span className="text-slate-500">· 未含重量欄（已略過重量）</span>
          )}
          {strippedPiiCount > 0 && (
            <span className="text-slate-500 font-mono-tabular">
              · 已清理地址內嵌個資 {strippedPiiCount} 筆
            </span>
          )}
          {districtStats.totalShort > 0 && (
            <span className="text-amber-700 font-mono-tabular">
              · 過短地址 {districtStats.totalShort} 筆
            </span>
          )}
          {districtStats.totalMismatch > 0 && (
            <button
              type="button"
              onClick={handleJumpMismatch}
              className="text-amber-800 font-semibold hover:underline inline-flex items-center gap-1 cursor-pointer font-mono-tabular"
            >
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              疑似錯標 {districtStats.totalMismatch} 筆
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onClearFile}
          className="text-xs font-medium text-slate-500 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
        >
          <X className="w-3.5 h-3.5" />
          移除檔案
        </button>
      </div>

      {/* Filter Controls Toolbar */}
      <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {/* Segmented Control: HK 18 Districts vs J&T Segment Codes */}
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => onFilterModeChange('district')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                filterMode === 'district' || !canUseJtSegment
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              香港 18 區
            </button>
            <button
              type="button"
              disabled={!canUseJtSegment}
              onClick={() => onFilterModeChange('jt_segment')}
              title={!canUseJtSegment ? '此檔案無極兔「段码」欄位' : undefined}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                !canUseJtSegment
                  ? 'text-slate-400 cursor-not-allowed'
                  : filterMode === 'jt_segment'
                  ? 'bg-white text-slate-900 shadow-sm cursor-pointer'
                  : 'text-slate-600 hover:text-slate-900 cursor-pointer'
              }`}
            >
              極兔段碼{!canUseJtSegment ? '（無此欄）' : ''}
            </button>
          </div>

          {/* District source switch when mismatches exist */}
          {districtStats.totalMismatch > 0 && (
            <div className="inline-flex items-center gap-2 text-xs text-slate-600">
              <span className="whitespace-nowrap">歸類依據：</span>
              <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md">
                <button
                  type="button"
                  onClick={() => onDistrictSourceChange('smart')}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    districtSource === 'smart'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  智慧地址解析
                </button>
                <button
                  type="button"
                  onClick={() => onDistrictSourceChange('declared')}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    districtSource === 'declared'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  原始欄位
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Quick Actions */}
        <div className="flex flex-wrap items-center gap-3 text-xs font-medium">
          <button
            type="button"
            onClick={handleSelectAll}
            className="text-blue-700 hover:text-blue-800 hover:underline cursor-pointer whitespace-nowrap"
          >
            全選
          </button>
          <button
            type="button"
            onClick={handleSelectNone}
            className="text-slate-600 hover:text-slate-900 hover:underline cursor-pointer whitespace-nowrap"
          >
            全不選
          </button>
          <button
            type="button"
            onClick={handleInvert}
            className="text-slate-600 hover:text-slate-900 hover:underline cursor-pointer whitespace-nowrap"
          >
            反選
          </button>
          {hasSavedPrefs && (
            <button
              type="button"
              onClick={onApplySavedPrefs}
              className="text-slate-700 hover:text-slate-900 hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" />
              套用上次偏好
            </button>
          )}
        </div>
      </div>

      {/* New J&T Segment Alert */}
      {filterMode === 'jt_segment' && canUseJtSegment && newSegmentCodes.length > 0 && (
        <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
          <span>
            偵測到上次偏好未包含的新段碼（預設未勾選，避免誤匯入）：
            <span className="font-mono-tabular font-semibold ml-1">
              {newSegmentCodes.join(', ')}
            </span>
          </span>
        </div>
      )}

      {/* Selection Matrix */}
      <div className="p-4 space-y-4">
        {filterMode === 'jt_segment' && canUseJtSegment ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
            {segmentStats.map(({ code, count, topDistrict }) => {
              const checked = selectedSegmentSet.has(code);
              const isNew = newSegmentCodes.includes(code);
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => handleToggleSegment(code)}
                  className={`px-3 py-2.5 rounded-lg border text-left transition-colors cursor-pointer flex flex-col gap-0.5 ${
                    checked
                      ? 'border-slate-900 bg-slate-900/5 text-slate-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono-tabular text-sm font-bold">
                      <span
                        className={`w-3.5 h-3.5 rounded-[4px] border flex items-center justify-center shrink-0 ${
                          checked
                            ? 'bg-slate-900 border-slate-900 text-white'
                            : 'border-slate-300 bg-white'
                        }`}
                      >
                        {checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                      </span>
                      {code}
                    </span>
                    <span className="font-mono-tabular text-xs font-semibold text-slate-600">
                      {count}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 pl-5 truncate">
                    {topDistrict || '待定位'}
                    {isNew ? ' · 新' : ''}
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="space-y-3">
            {HK_DISTRICT_GROUPS.map((group) => (
              <div key={group.region} className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-500">
                  {group.region}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-2">
                  {group.districts.map((dist) => {
                    const count = districtStats.counts.get(dist) || 0;
                    const mismatchCount = districtStats.mismatchByDist.get(dist) || 0;
                    const checked = selectedDistrictSet.has(dist);
                    const empty = count === 0;
                    return (
                      <button
                        key={dist}
                        type="button"
                        onClick={() => handleToggleDistrict(dist)}
                        className={`px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer flex items-center justify-between gap-1.5 ${
                          checked
                            ? 'border-slate-900 bg-slate-900/5 text-slate-900'
                            : empty
                            ? 'border-slate-100 bg-slate-50/70 text-slate-400 hover:border-slate-200 hover:text-slate-600'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          <span
                            className={`w-3.5 h-3.5 rounded-[4px] border flex items-center justify-center shrink-0 ${
                              checked
                                ? 'bg-slate-900 border-slate-900 text-white'
                                : empty
                                ? 'border-slate-200 bg-white'
                                : 'border-slate-300 bg-white'
                            }`}
                          >
                            {checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                          </span>
                          <span className="text-xs font-medium truncate">
                            {dist}
                            {mismatchCount > 0 ? (
                              <span
                                className="text-amber-600 ml-0.5 font-semibold"
                                title={`其中 ${mismatchCount} 筆疑似錯標`}
                              >
                                *
                              </span>
                            ) : null}
                          </span>
                        </span>
                        <span
                          className={`font-mono-tabular text-xs shrink-0 ${
                            empty ? 'text-slate-300' : 'text-slate-600 font-semibold'
                          }`}
                        >
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            {districtStats.unknownCount > 0 && (
              <div className="space-y-1.5 pt-1 border-t border-slate-100">
                <div className="text-xs font-semibold text-amber-700">其他</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleDistrict(UNKNOWN_DISTRICT_LABEL)}
                    className={`px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer flex items-center justify-between gap-1.5 ${
                      selectedDistrictSet.has(UNKNOWN_DISTRICT_LABEL)
                        ? 'border-amber-700 bg-amber-50 text-amber-950'
                        : 'border-amber-200 bg-white text-amber-800 hover:bg-amber-50/50'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <span
                        className={`w-3.5 h-3.5 rounded-[4px] border flex items-center justify-center shrink-0 ${
                          selectedDistrictSet.has(UNKNOWN_DISTRICT_LABEL)
                            ? 'bg-amber-700 border-amber-700 text-white'
                            : 'border-amber-300 bg-white'
                        }`}
                      >
                        {selectedDistrictSet.has(UNKNOWN_DISTRICT_LABEL) && (
                          <Check className="w-2.5 h-2.5 stroke-[3]" />
                        )}
                      </span>
                      <span className="text-xs font-medium truncate">
                        {UNKNOWN_DISTRICT_LABEL}
                      </span>
                    </span>
                    <span className="font-mono-tabular text-xs font-semibold shrink-0">
                      {districtStats.unknownCount}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Collapsible Detail Preview + Live Selection Summary */}
      <div className="border-t border-slate-200 bg-slate-50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-mono-tabular font-semibold text-slate-900">
            已選中 {selectedRowCount} 筆
          </span>
          <span className="text-slate-300">·</span>
          <span className="font-mono-tabular text-slate-600">
            將略過 {skippedByFilterCount} 筆（不定位也不寫入資料庫）
          </span>
          {districtStats.totalMismatch > 0 && filterMode === 'district' && (
            <span className="text-amber-700">
              （標記 * 者含疑似錯標）
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setPreviewOpen((v) => !v)}
          className="text-slate-700 hover:text-slate-900 font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
        >
          {previewOpen ? '收起明細預覽' : '展開明細預覽'}
          {previewOpen ? (
            <ChevronUp className="w-3.5 h-3.5" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" />
          )}
        </button>
      </div>

      {previewOpen && (
        <div className="border-t border-slate-200 bg-white">
          <div className="px-4 py-2 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
              <button
                type="button"
                onClick={() => setPreviewTab('selected')}
                className={`px-2.5 py-1 rounded font-medium cursor-pointer whitespace-nowrap font-mono-tabular ${
                  previewTab === 'selected'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                待匯入 ({selectedRowCount})
              </button>
              <button
                type="button"
                onClick={() => setPreviewTab('skipped')}
                className={`px-2.5 py-1 rounded font-medium cursor-pointer whitespace-nowrap font-mono-tabular ${
                  previewTab === 'skipped'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                將略過 ({skippedByFilterCount})
              </button>
              {districtStats.totalMismatch > 0 && (
                <button
                  type="button"
                  onClick={() => setPreviewTab('mismatch')}
                  className={`px-2.5 py-1 rounded font-medium cursor-pointer whitespace-nowrap font-mono-tabular ${
                    previewTab === 'mismatch'
                      ? 'bg-white text-amber-800 shadow-sm'
                      : 'text-amber-700 hover:text-amber-900'
                  }`}
                >
                  疑似錯標 ({districtStats.totalMismatch})
                </button>
              )}
            </div>
            <span className="text-slate-400 font-mono-tabular">
              顯示前 {Math.min(previewRows.length, 25)} / {previewRows.length} 筆
            </span>
          </div>

          {previewRows.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-slate-500">
              此分類目前沒有符合條件的運單。
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 text-xs">
              {previewRows.slice(0, 25).map((r) => {
                const effDist = getRowEffectiveDistrict(r, districtSource);
                return (
                  <div
                    key={r.trackingNumber}
                    className="px-4 py-2 flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-1 hover:bg-slate-50"
                  >
                    <span className="font-mono-tabular font-semibold text-slate-900 shrink-0 w-36">
                      {r.trackingNumber}
                    </span>
                    {canUseJtSegment && (
                      <span className="font-mono-tabular text-slate-600 shrink-0 w-12">
                        {r.jtSegmentCode || '—'}
                      </span>
                    )}
                    <span className="shrink-0 w-40 truncate">
                      {r.districtMismatch ? (
                        <span className="text-amber-800 font-medium">
                          原:{r.declaredDistrict || '—'} → 實:{r.parsedDistrict || '—'}
                        </span>
                      ) : (
                        <span className="text-slate-600">{effDist}</span>
                      )}
                    </span>
                    <span
                      className={`flex-1 min-w-0 truncate ${
                        r.isShortAddress ? 'text-amber-700 font-medium' : 'text-slate-700'
                      }`}
                      title={r.cleanedAddress}
                    >
                      {r.cleanedAddress}
                      {r.isShortAddress ? '（地址過短）' : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
