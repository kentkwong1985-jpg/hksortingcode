import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { ZoneRematchPreviewResponse } from '../types/sortation';

interface ZoneRematchPreviewPanelProps {
  preview: ZoneRematchPreviewResponse;
  isPublishing: boolean;
  onConfirmPublish: () => void;
  onCancel: () => void;
  onQuickRemoveOverlappingCodes?: (codes: string[]) => void;
}

function formatChangeTypeLabel(
  changeType: 'code_change' | 'to_out_of_zone' | 'from_out_of_zone' | 'desc_only'
): { text: string; className: string } {
  if (changeType === 'to_out_of_zone') {
    return { text: '變為區外異常', className: 'text-amber-800 font-medium' };
  }
  if (changeType === 'from_out_of_zone') {
    return { text: '從區外恢復匹配', className: 'text-emerald-700 font-medium' };
  }
  if (changeType === 'desc_only') {
    return { text: '僅更新描述', className: 'text-slate-600' };
  }
  return { text: '分撥代碼變更', className: 'text-blue-700 font-medium' };
}

export const ZoneRematchPreviewPanel: React.FC<ZoneRematchPreviewPanelProps> = ({
  preview,
  isPublishing,
  onConfirmPublish,
  onCancel,
  onQuickRemoveOverlappingCodes,
}) => {
  const [showSamples, setShowSamples] = useState(false);

  const { diff, summary, transitions, sampleChanges, overlapWarnings } = preview;
  const overlappingOldCodes = Array.from(
    new Set(overlapWarnings.map((w) => w.existingCode))
  );

  const hasZoneChanges =
    diff.addedCodes.length > 0 ||
    diff.removedCodes.length > 0 ||
    diff.modifiedCodes.length > 0 ||
    diff.descChangedCodes.length > 0;

  return (
    <div className="bg-white border border-slate-300 rounded-xl overflow-hidden">
      {/* Header */}
      <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900">
            圖層變動與本地重算預覽（零 API 呼叫）
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            {preview.applyMode === 'merge' ? '局部合併更新' : '整份圖層取代'} · 套用後生效區域共{' '}
            <span className="font-mono-tabular font-semibold text-slate-900">
              {preview.finalZoneCount}
            </span>{' '}
            區（僅比對變動區，未呼叫 Google Maps 或 MapTiler）
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          disabled={isPublishing}
          className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap disabled:opacity-50"
        >
          關閉預覽
        </button>
      </div>

      <div className="p-5 space-y-4">
        {/* Zone Diff Summary Strip */}
        <div className="text-xs text-slate-700 space-y-1.5 pb-4 border-b border-slate-100">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-tabular">
            <span>
              新增{' '}
              <strong className={diff.addedCodes.length > 0 ? 'text-emerald-700' : 'text-slate-900'}>
                {diff.addedCodes.length}
              </strong>{' '}
              區
            </span>
            <span>
              邊界變動{' '}
              <strong className={diff.modifiedCodes.length > 0 ? 'text-blue-700' : 'text-slate-900'}>
                {diff.modifiedCodes.length}
              </strong>{' '}
              區
            </span>
            <span>
              移除{' '}
              <strong className={diff.removedCodes.length > 0 ? 'text-rose-700' : 'text-slate-900'}>
                {diff.removedCodes.length}
              </strong>{' '}
              區
            </span>
            <span>
              僅描述變動{' '}
              <strong className="text-slate-900">{diff.descChangedCodes.length}</strong> 區
            </span>
            <span className="text-slate-500">
              未變動 {diff.unchangedCount} 區（不觸碰該區訂單）
            </span>
          </div>

          {hasZoneChanges && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
              {diff.addedCodes.length > 0 && (
                <span>
                  新增：<span className="font-mono-tabular font-semibold text-emerald-800">{diff.addedCodes.join(', ')}</span>
                </span>
              )}
              {diff.modifiedCodes.length > 0 && (
                <span>
                  變動：<span className="font-mono-tabular font-semibold text-blue-800">{diff.modifiedCodes.join(', ')}</span>
                </span>
              )}
              {diff.removedCodes.length > 0 && (
                <span>
                  移除：<span className="font-mono-tabular font-semibold text-rose-800">{diff.removedCodes.join(', ')}</span>
                </span>
              )}
              {diff.descChangedCodes.length > 0 && (
                <span>
                  改描述：<span className="font-mono-tabular font-semibold text-slate-800">{diff.descChangedCodes.join(', ')}</span>
                </span>
              )}
            </div>
          )}
        </div>

        {/* Merge Overlap Warning */}
        {overlapWarnings.length > 0 && (
          <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-semibold">
                  偵測到新圖層與保留的舊區存在多邊形重疊
                </div>
                <div className="font-mono-tabular text-amber-800">
                  {overlapWarnings
                    .slice(0, 6)
                    .map((w) => `${w.uploadedCode} ∩ ${w.existingCode}`)
                    .join('、')}
                  {overlapWarnings.length > 6 ? ` 等 ${overlapWarnings.length} 組` : ''}
                </div>
              </div>
            </div>
            {onQuickRemoveOverlappingCodes && overlappingOldCodes.length > 0 && (
              <button
                type="button"
                onClick={() => onQuickRemoveOverlappingCodes(overlappingOldCodes)}
                className="px-3 py-1.5 bg-amber-900 hover:bg-amber-800 text-white text-xs font-medium rounded-md cursor-pointer whitespace-nowrap shrink-0"
              >
                一併移除舊區 ({overlappingOldCodes.join(', ')}) 並重算
              </button>
            )}
          </div>
        )}

        {/* Impact KPI Row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="border border-slate-200 rounded-lg p-3.5 bg-white">
            <div className="text-xs font-medium text-slate-500">將更新分撥代碼</div>
            <div className="mt-1 text-2xl font-bold text-slate-900 font-mono-tabular">
              {summary.willChangeCodeCount}
            </div>
            {summary.willRecoverFromOutOfZoneCount > 0 && (
              <div className="mt-0.5 text-[11px] text-emerald-700 font-mono-tabular">
                含區外恢復 {summary.willRecoverFromOutOfZoneCount} 筆
              </div>
            )}
          </div>

          <div className="border border-slate-200 rounded-lg p-3.5 bg-white">
            <div className="text-xs font-medium text-slate-500">變為區外異常</div>
            <div
              className={`mt-1 text-2xl font-bold font-mono-tabular ${
                summary.willBecomeOutOfZoneCount > 0 ? 'text-amber-700' : 'text-slate-900'
              }`}
            >
              {summary.willBecomeOutOfZoneCount}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              座標落於新多邊形外
            </div>
          </div>

          <div className="border border-slate-200 rounded-lg p-3.5 bg-white">
            <div className="text-xs font-medium text-slate-500">僅更新區域描述</div>
            <div className="mt-1 text-2xl font-bold text-slate-900 font-mono-tabular">
              {summary.willUpdateDescOnlyCount}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              分撥代碼維持不變
            </div>
          </div>

          <div className="border border-slate-200 rounded-lg p-3.5 bg-white">
            <div className="text-xs font-medium text-slate-500">無座標已略過</div>
            <div className="mt-1 text-2xl font-bold text-slate-700 font-mono-tabular">
              {summary.skippedNoCoordsCount}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 font-mono-tabular">
              受變動區 {summary.skippedNoCoordsAffectedZoneCount} · 定位失敗{' '}
              {summary.skippedNoCoordsGeocodeFailCount}
            </div>
          </div>
        </div>

        {/* Manual / Scanned Risk Note */}
        {(summary.affectedManualResolvedCount > 0 || summary.affectedScannedCount > 0) && (
          <div className="text-xs text-amber-800 flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1 font-medium">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              請留意受影響訂單包含：
            </span>
            {summary.affectedManualResolvedCount > 0 && (
              <span className="font-mono-tabular">
                原人工覆核訂單 <strong>{summary.affectedManualResolvedCount}</strong> 筆（將依新圖層重算）
              </span>
            )}
            {summary.affectedScannedCount > 0 && (
              <span className="font-mono-tabular">
                現場已到倉掃描 <strong>{summary.affectedScannedCount}</strong> 筆（會保留掃描次數與時間）
              </span>
            )}
          </div>
        )}

        {/* Code Transitions Summary */}
        {transitions.length > 0 ? (
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700">分撥代碼轉換彙總</span>
              <span className="font-mono-tabular text-slate-500">
                共 {transitions.length} 組變化
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-100 text-slate-500">
                    <th className="py-2 px-4 font-medium">原代碼 → 新代碼</th>
                    <th className="py-2 px-4 font-medium">變化類型</th>
                    <th className="py-2 px-4 font-medium text-right">影響筆數</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {transitions.map((t) => {
                    const label = formatChangeTypeLabel(t.changeType);
                    return (
                      <tr key={`${t.fromCode}-${t.toCode}-${t.changeType}`} className="hover:bg-slate-50">
                        <td className="py-2 px-4 font-mono-tabular font-semibold text-slate-900">
                          <span className="inline-flex items-center gap-2">
                            <span className={t.changeType === 'from_out_of_zone' ? 'text-amber-700' : 'text-slate-700'}>
                              {t.fromCode}
                            </span>
                            <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className={t.changeType === 'to_out_of_zone' ? 'text-amber-700' : 'text-emerald-700'}>
                              {t.toCode}
                            </span>
                          </span>
                        </td>
                        <td className={`py-2 px-4 ${label.className}`}>{label.text}</td>
                        <td className="py-2 px-4 text-right font-mono-tabular font-bold text-slate-900">
                          {t.count}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : summary.willUpdateDescOnlyCount === 0 ? (
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600">
            {hasZoneChanges
              ? '圖層將套用更新，但目前沒有具座標的既有訂單需要調整分撥代碼。'
              : '新舊圖層幾何與現有訂單分撥結果完全一致，無須重新計算任何訂單。'}
          </div>
        ) : null}

        {/* Collapsible Sample Changes */}
        {sampleChanges.length > 0 && (
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <button
              type="button"
              onClick={() => setShowSamples((v) => !v)}
              className="w-full px-4 py-2.5 bg-slate-50 hover:bg-slate-100 flex items-center justify-between text-xs font-medium text-slate-700 cursor-pointer"
            >
              <span>
                {showSamples ? '收起' : '展開'}受影響運單明細（顯示前 {sampleChanges.length} 筆）
              </span>
              {showSamples ? (
                <ChevronUp className="w-4 h-4 text-slate-500" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-500" />
              )}
            </button>

            {showSamples && (
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 text-xs">
                {sampleChanges.map((s) => {
                  const lbl = formatChangeTypeLabel(s.changeType);
                  return (
                    <div
                      key={s.trackingNumber}
                      className="px-4 py-2 flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-1 hover:bg-slate-50"
                    >
                      <span className="font-mono-tabular font-semibold text-slate-900 shrink-0 w-36">
                        {s.trackingNumber}
                      </span>
                      <span className="font-mono-tabular shrink-0 w-36 inline-flex items-center gap-1.5">
                        <span className="text-slate-600">{s.fromCode}</span>
                        <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                        <span className={s.changeType === 'to_out_of_zone' ? 'text-amber-700 font-semibold' : 'text-emerald-700 font-semibold'}>
                          {s.toCode}
                        </span>
                      </span>
                      <span className="shrink-0 w-28 text-[11px] text-slate-500">
                        {lbl.text}
                        {s.wasManualResolved ? ' · 原人工' : ''}
                        {s.scanCount > 0 ? ` · 已掃${s.scanCount}` : ''}
                      </span>
                      <span className="flex-1 min-w-0 truncate text-slate-700" title={s.cleanedAddress}>
                        {s.cleanedAddress}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Commit Footer */}
      <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-slate-600 font-mono-tabular">
          預計更新 <strong className="text-slate-900">{summary.totalActionableCount}</strong> 筆訂單
          {summary.skippedNoCoordsCount > 0 ? ` · 略過無座標 ${summary.skippedNoCoordsCount} 筆` : ''}
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={isPublishing}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            取消
          </button>
          <button
            type="button"
            onClick={onConfirmPublish}
            disabled={isPublishing}
            className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <Check className="w-4 h-4" />
            {isPublishing
              ? '套用圖層與本地重算中...'
              : summary.totalActionableCount > 0
              ? `確認發布圖層並更新 ${summary.totalActionableCount} 筆訂單`
              : '確認發布圖層'}
          </button>
        </div>
      </div>
    </div>
  );
};
