import React, { useMemo, useState } from 'react';
import { Check, FileUp, Map as MapIcon, Sparkles, Upload } from 'lucide-react';
import { DispatchZone, ParsedKmlFeature } from '../types/sortation';
import {
  buildSampleHongKongKml,
  mapFeaturesToDispatchZones,
  parseKmlOrKmz,
} from '../utils/kmlParser';
import { saveDispatchZonesLocal } from '../services/localDbService';
import { HongKongMapPreview } from './HongKongMapPreview';

interface ZoneManagerProps {
  activeZones: DispatchZone[];
  onZonesSaved?: () => void;
}

export const ZoneManager: React.FC<ZoneManagerProps> = ({ activeZones, onZonesSaved }) => {
  const [stagedFeatures, setStagedFeatures] = useState<ParsedKmlFeature[] | null>(null);
  const [availableFields, setAvailableFields] = useState<string[]>([]);
  const [selectedField, setSelectedField] = useState<string>('name');
  const [selectedZoneCode, setSelectedZoneCode] = useState<string | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const previewZones = useMemo(() => {
    if (!stagedFeatures) return activeZones;
    return mapFeaturesToDispatchZones(stagedFeatures, selectedField);
  }, [stagedFeatures, selectedField, activeZones]);

  const handleFileUpload = async (file: File) => {
    setIsParsing(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const parsed = await parseKmlOrKmz(file);
      setStagedFeatures(parsed.features);
      setAvailableFields(parsed.availableFields);

      // Prefer dispatch_code / code / ExtendedData field if present
      const preferred =
        parsed.availableFields.find((f) =>
          /^(dispatch_code|code|分撥代碼|分拨代码|zone|area)$/i.test(f)
        ) || parsed.availableFields[0] || 'name';
      setSelectedField(preferred);
      setStatusMsg(`已解析 ${file.name}（共 ${parsed.features.length} 個多邊形地標），請確認欄位對應後發布至本地資料庫。`);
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

  const handlePublishZones = async () => {
    if (!stagedFeatures || previewZones.length === 0) return;
    setIsSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await saveDispatchZonesLocal(previewZones);
      setStagedFeatures(null);
      setStatusMsg(`已成功將 ${previewZones.length} 個分撥區域多邊形寫入本地 SQLite 資料庫並同步所有設備。`);
      onZonesSaved?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '本地資料庫寫入失敗');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">KML / KMZ 分撥圖層管理</h1>
          <p className="text-sm text-slate-600 mt-1">
            匯入包含香港各分撥區多邊形的 KML 或 KMZ 檔案，指定分撥代碼欄位並同步至所有現場掃描端。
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
                  onChange={(e) => setSelectedField(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-blue-600"
                >
                  {availableFields.map((field) => (
                    <option key={field} value={field}>
                      {field === 'name' ? '地標名稱 (<name>)' : `擴展屬性 (${field})`}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handlePublishZones}
                  disabled={isSaving}
                  className="flex-1 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium rounded-lg inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Check className="w-4 h-4" />
                  {isSaving ? '寫入資料庫中...' : `確認發布 (${previewZones.length} 區)`}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStagedFeatures(null);
                    setStatusMsg(null);
                  }}
                  className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap"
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

      {/* Zones Data Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <MapIcon className="w-4 h-4 text-slate-500" />
            <h2 className="text-sm font-semibold text-slate-900">
              {stagedFeatures ? '待發布圖層預覽清單' : '本地資料庫生效中分撥區域清單'}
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
