import React, { useMemo, useState } from 'react';
import { Check, Eye, FileUp, Map as MapIcon, Sparkles, Upload } from 'lucide-react';
import {
  DispatchZone,
  ParsedKmlFeature,
  ZoneApplyMode,
  ZoneRematchPreviewResponse,
} from '../types/sortation';
import {
  buildSampleHongKongKml,
  mapFeaturesToDispatchZones,
  parseKmlOrKmz,
} from '../utils/kmlParser';
import {
  previewZoneRematchLocal,
  publishZonesWithRematchLocal,
} from '../services/localDbService';
import { HongKongMapPreview } from './HongKongMapPreview';
import { ZoneRematchPreviewPanel } from './ZoneRematchPreviewPanel';

interface ZoneManagerProps {
  activeZones: DispatchZone[];
  onZonesSaved?: () => void;
}

export const ZoneManager: React.FC<ZoneManagerProps> = ({ activeZones, onZonesSaved }) => {
  const [stagedFeatures, setStagedFeatures] = useState<ParsedKmlFeature[] | null>(null);
  const [availableFields, setAvailableFields] = useState<string[]>([]);
  const [selectedField, setSelectedField] = useState<string>('name');
  const [applyMode, setApplyMode] = useState<ZoneApplyMode>('replace_all');
  const [removeOldCodes, setRemoveOldCodes] = useState<string[]>([]);
  const [selectedZoneCode, setSelectedZoneCode] = useState<string | null>(null);
  const [rematchPreview, setRematchPreview] = useState<ZoneRematchPreviewResponse | null>(null);

  const [isParsing, setIsParsing] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const stagedZones = useMemo(() => {
    if (!stagedFeatures) return [];
    return mapFeaturesToDispatchZones(stagedFeatures, selectedField);
  }, [stagedFeatures, selectedField]);

  const uploadedCodeSet = useMemo(
    () => new Set(stagedZones.map((z) => z.code)),
    [stagedZones]
  );

  // Existing zones not present in uploaded file (candidates to remove during merge split e.g. old WTS)
  const removableExistingZones = useMemo(() => {
    if (applyMode !== 'merge' || !stagedFeatures) return [];
    return activeZones.filter((z) => !uploadedCodeSet.has(z.code));
  }, [applyMode, stagedFeatures, activeZones, uploadedCodeSet]);

  const previewZones = useMemo(() => {
    if (!stagedFeatures) return activeZones;
    if (applyMode === 'merge') {
      const removeSet = new Set(removeOldCodes);
      const kept = activeZones.filter(
        (z) => !uploadedCodeSet.has(z.code) && !removeSet.has(z.code)
      );
      return [...stagedZones, ...kept];
    }
    return stagedZones;
  }, [stagedFeatures, activeZones, applyMode, stagedZones, uploadedCodeSet, removeOldCodes]);

  const resetPreview = () => {
    setRematchPreview(null);
    setErrorMsg(null);
  };

  const handleFileUpload = async (file: File) => {
    setIsParsing(true);
    setErrorMsg(null);
    setStatusMsg(null);
    setRematchPreview(null);
    setRemoveOldCodes([]);
    try {
      const parsed = await parseKmlOrKmz(file);
      setStagedFeatures(parsed.features);
      setAvailableFields(parsed.availableFields);

      const preferred =
        parsed.availableFields.find((f) =>
          /^(dispatch_code|code|分撥代碼|分拨代码|zone|area)$/i.test(f)
        ) || parsed.availableFields[0] || 'name';
      setSelectedField(preferred);
      setStatusMsg(
        `已解析 ${file.name}（共 ${parsed.features.length} 個多邊形地標），請確認欄位與套用方式後點擊「預覽影響並準備發布」。`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'KML/KMZ 解析失敗');
    } finally {
      setIsParsing(false);
    }
  };

  const handleLoadDemoKml = async () => {
    const kmlText = buildSampleHongKongKml();
    const demoFile = new File([kmlText], 'hk_demo_zones.kml', {
      type: 'application/vnd.google-earth.kml+xml',
    });
    await handleFileUpload(demoFile);
  };

  const runDryRunPreview = async (
    overrideMode?: ZoneApplyMode,
    overrideRemoveCodes?: string[]
  ) => {
    if (!stagedFeatures || stagedZones.length === 0) return;
    setIsPreviewing(true);
    setErrorMsg(null);
    try {
      const modeToUse = overrideMode ?? applyMode;
      const removeToUse = overrideRemoveCodes ?? removeOldCodes;
      const result = await previewZoneRematchLocal({
        zones: stagedZones,
        applyMode: modeToUse,
        removeOldCodes: modeToUse === 'merge' ? removeToUse : [],
      });
      setRematchPreview(result);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '試算圖層影響失敗');
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleConfirmPublish = async () => {
    if (!stagedFeatures || stagedZones.length === 0) return;
    setIsSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const result = await publishZonesWithRematchLocal({
        zones: stagedZones,
        applyMode,
        removeOldCodes: applyMode === 'merge' ? removeOldCodes : [],
      });
      setStagedFeatures(null);
      setRematchPreview(null);
      setRemoveOldCodes([]);

      const parts: string[] = [`已發布 ${result.zones.length} 個分撥區域`];
      if (result.updatedParcelCount > 0) {
        parts.push(`本地零 API 重算更新 ${result.updatedParcelCount} 筆受影響訂單`);
      } else {
        parts.push('無既有訂單需要更改分撥代碼');
      }
      if (result.summary.skippedNoCoordsCount > 0) {
        parts.push(`略過無座標訂單 ${result.summary.skippedNoCoordsCount} 筆`);
      }
      setStatusMsg(`${parts.join('，')}，並已即時同步至所有現場掃描端。`);
      onZonesSaved?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '發布圖層並重算失敗');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleRemoveOldCode = (code: string) => {
    setRemoveOldCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
    resetPreview();
  };

  const handleQuickRemoveOverlapping = async (codes: string[]) => {
    const merged = Array.from(new Set([...removeOldCodes, ...codes]));
    setRemoveOldCodes(merged);
    await runDryRunPreview('merge', merged);
  };

  const handleCancelStaging = () => {
    setStagedFeatures(null);
    setRematchPreview(null);
    setRemoveOldCodes([]);
    setStatusMsg(null);
    setErrorMsg(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">KML / KMZ 分撥圖層管理</h1>
          <p className="text-sm text-slate-600 mt-1">
            匯入或更新香港分撥多邊形，發布前可預覽影響筆數並以既有座標零 API 本地重算受變動區域的訂單。
          </p>
        </div>

        <button
          type="button"
          onClick={handleLoadDemoKml}
          className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Sparkles className="w-4 h-4 text-blue-600" />
          載入香港示範圖層
        </button>
      </div>

      {/* Upload Dropzone & Field Mapping */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-4">
          <label className="border-2 border-dashed border-slate-300 hover:border-blue-500 rounded-xl p-6 text-center cursor-pointer transition-colors block">
            <input
              type="file"
              accept=".kml,.kmz"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFileUpload(f);
                e.currentTarget.value = '';
              }}
            />
            <Upload className="w-8 h-8 text-slate-400 mx-auto mb-2" />
            <p className="text-sm font-semibold text-slate-800">
              {isParsing ? '正在解壓與解析幾何資料...' : '點擊或拖曳上傳 .kml / .kmz 檔案'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              支援 Polygon、MultiGeometry 及 innerBoundaryIs 內環挖空
            </p>
          </label>

          {stagedFeatures && (
            <div className="space-y-3 pt-2 border-t border-slate-200">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  選擇代表「分撥代碼」的 XML 欄位
                </label>
                <select
                  value={selectedField}
                  onChange={(e) => {
                    setSelectedField(e.target.value);
                    resetPreview();
                  }}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-blue-600"
                >
                  {availableFields.map((field) => (
                    <option key={field} value={field}>
                      {field === 'name' ? '地標名稱 (<name>)' : `擴展屬性 (${field})`}
                    </option>
                  ))}
                </select>
              </div>

              {/* Apply Mode Segmented Control */}
              {activeZones.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-700">圖層套用方式</div>
                  <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                    <button
                      type="button"
                      onClick={() => {
                        setApplyMode('replace_all');
                        setRemoveOldCodes([]);
                        resetPreview();
                      }}
                      className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        applyMode === 'replace_all'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      整份圖層取代
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setApplyMode('merge');
                        resetPreview();
                      }}
                      className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        applyMode === 'merge'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      局部合併更新
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {applyMode === 'replace_all'
                      ? '以本次檔案作為完整圖層，系統仍只會重算有變動的區域。'
                      : '僅新增或覆蓋本次檔案包含的區，其他未上傳的既有區域將保留。'}
                  </p>
                </div>
              )}

              {/* Optional Old Zone Removal Checklist for Split Updates in Merge Mode */}
              {applyMode === 'merge' && removableExistingZones.length > 0 && (
                <div className="space-y-1.5 p-3 bg-slate-50 border border-slate-200 rounded-lg">
                  <div className="text-[11px] font-semibold text-slate-700">
                    同步移除的舊區（選填，如拆分舊 WTS 時勾選）
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                    {removableExistingZones.map((z) => {
                      const checked = removeOldCodes.includes(z.code);
                      return (
                        <button
                          key={z.id}
                          type="button"
                          onClick={() => handleToggleRemoveOldCode(z.code)}
                          className={`px-2 py-1 rounded border text-xs font-mono-tabular inline-flex items-center gap-1 cursor-pointer transition-colors ${
                            checked
                              ? 'border-rose-700 bg-rose-50 text-rose-800 font-semibold'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {checked && <Check className="w-3 h-3" />}
                          {z.code}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => runDryRunPreview()}
                  disabled={isPreviewing || isSaving}
                  className="flex-1 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-medium rounded-lg inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Eye className="w-4 h-4" />
                  {isPreviewing ? '試算影響中...' : '預覽影響並準備發布'}
                </button>
                <button
                  type="button"
                  onClick={handleCancelStaging}
                  disabled={isSaving}
                  className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  取消預覽
                </button>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700">
              {errorMsg}
            </div>
          )}

          {statusMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">
              {statusMsg}
            </div>
          )}
        </div>

        {/* Right: Map Preview */}
        <div className="lg:col-span-7">
          <HongKongMapPreview
            zones={previewZones}
            selectedZoneCode={selectedZoneCode}
            onSelectZone={(z) => setSelectedZoneCode(z.code)}
            heightClassName="h-[380px]"
          />
        </div>
      </div>

      {/* Zero-API Rematch Dry-Run Preview Panel */}
      {stagedFeatures && rematchPreview && (
        <ZoneRematchPreviewPanel
          preview={rematchPreview}
          isPublishing={isSaving}
          onConfirmPublish={handleConfirmPublish}
          onCancel={() => setRematchPreview(null)}
          onQuickRemoveOverlappingCodes={
            applyMode === 'merge' ? handleQuickRemoveOverlapping : undefined
          }
        />
      )}

      {/* Zones Data Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <MapIcon className="w-4 h-4 text-slate-500" />
            <h2 className="text-sm font-semibold text-slate-900">
              {stagedFeatures ? '套用後圖層預覽清單' : '本地資料庫生效中分撥區域清單'}
            </h2>
          </div>
          <span className="text-xs text-slate-500 font-mono-tabular">
            共 {previewZones.length} 個分撥代碼
          </span>
        </div>

        {previewZones.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <FileUp className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm text-slate-600">
              尚未匯入任何分撥區域圖層，請上傳 KML/KMZ 檔案或點擊上方「載入香港示範圖層」。
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-4">圖層色標</th>
                  <th className="py-2.5 px-4">分撥代碼</th>
                  <th className="py-2.5 px-4">區域名稱</th>
                  <th className="py-2.5 px-4">描述 (&lt;description&gt;)</th>
                  <th className="py-2.5 px-4">來源欄位</th>
                  <th className="py-2.5 px-4 text-right">多邊形數</th>
                  <th className="py-2.5 px-4 text-right">頂點總數</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {previewZones.map((zone) => {
                  const vertexCount = zone.polygons.reduce(
                    (acc, p) => acc + p.outer.length,
                    0
                  );
                  const isSelected = selectedZoneCode === zone.code;
                  return (
                    <tr
                      key={zone.id}
                      onClick={() => setSelectedZoneCode(zone.code)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-2.5 px-4">
                        <span
                          className="inline-block w-4 h-4 rounded-sm border border-slate-300 align-middle"
                          style={{ backgroundColor: zone.color }}
                        />
                      </td>
                      <td className="py-2.5 px-4 font-mono-tabular font-bold text-slate-900">
                        {zone.code}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">{zone.name}</td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 max-w-xs truncate" title={zone.description || ''}>
                        {zone.description || '—'}
                      </td>
                      <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-500">
                        {zone.sourceField}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular text-slate-700">
                        {zone.polygons.length}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular text-slate-700">
                        {vertexCount}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
