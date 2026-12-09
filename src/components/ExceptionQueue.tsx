import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, RefreshCw } from 'lucide-react';
import {
  ActiveGeocodeEngine,
  DispatchZone,
  LatLng,
  ParcelRecord,
  ProviderStatus,
} from '../types/sortation';
import { geocodeBatchAddresses } from '../services/geocodeClient';
import { updateParcelResolutionLocal } from '../services/localDbService';
import { findMatchingDispatchZoneDetail } from '../utils/geoMath';
import { HongKongMapPreview } from './HongKongMapPreview';

interface ExceptionQueueProps {
  zones: DispatchZone[];
  exceptionParcels: ParcelRecord[];
  providerStatus: ProviderStatus;
  onResolved?: () => void;
}

const GOOGLE_TTL_MS = 29 * 24 * 60 * 60 * 1000;

export const ExceptionQueue: React.FC<ExceptionQueueProps> = ({
  zones,
  exceptionParcels,
  providerStatus,
  onResolved,
}) => {

  const [selectedTracking, setSelectedTracking] = useState<string>('');
  const selectedParcel = useMemo(
    () =>
      exceptionParcels.find((p) => p.trackingNumber === selectedTracking) ||
      exceptionParcels[0] ||
      null,
    [exceptionParcels, selectedTracking]
  );

  const [editAddress, setEditAddress] = useState('');
  const [selectedZoneCode, setSelectedZoneCode] = useState('');
  const [pickedCoord, setPickedCoord] = useState<LatLng | null>(null);
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedParcel) return;
    setEditAddress(selectedParcel.cleanedAddress);
    setSelectedZoneCode(zones[0]?.code || '');
    setPickedCoord(
      selectedParcel.lat != null && selectedParcel.lng != null
        ? { lat: selectedParcel.lat, lng: selectedParcel.lng }
        : null
    );
    setFeedback(null);
  }, [selectedParcel?.trackingNumber, zones]);

  const handleRetryGeocode = async (engine: ActiveGeocodeEngine) => {
    if (!selectedParcel) return;
    setIsGeocoding(true);
    setFeedback(null);
    try {
      const results = await geocodeBatchAddresses(
        [
          {
            id: selectedParcel.trackingNumber,
            address: editAddress,
            city: selectedParcel.city,
            district: selectedParcel.district,
          },
        ],
        engine,
        false
      );
      const res = results[0];
      if (!res || !res.ok || res.lat == null || res.lng == null) {
        setFeedback(`${engine === 'google' ? 'Google Maps' : 'MapTiler'} 仍無法定位此地址：${res?.error || '無匹配結果'}`);
        return;
      }

      setPickedCoord({ lat: res.lat, lng: res.lng });
      const matched = findMatchingDispatchZoneDetail(res.lat, res.lng, zones);
      if (matched) {
        setSelectedZoneCode(matched.zone.code);
        setFeedback(`定位成功並自動命中分撥代碼 ${matched.zone.code}，請點擊「確認指派並同步」儲存。`);
      } else {
        setFeedback(`已取得座標 (${res.lat.toFixed(5)}, ${res.lng.toFixed(5)})，但仍不在現有多邊形內，請手動指定分撥代碼。`);
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : '重新定位失敗');
    } finally {
      setIsGeocoding(false);
    }
  };

  const handleMapPickCoordinate = (coord: LatLng) => {
    setPickedCoord(coord);
    const matched = findMatchingDispatchZoneDetail(coord.lat, coord.lng, zones);
    if (matched) {
      setSelectedZoneCode(matched.zone.code);
      setFeedback(`已選取座標 (${coord.lat.toFixed(5)}, ${coord.lng.toFixed(5)})，對應區域為 ${matched.zone.code}。`);
    } else {
      setFeedback(`已選取座標 (${coord.lat.toFixed(5)}, ${coord.lng.toFixed(5)})，請於右側下拉選單指定分撥代碼。`);
    }
  };

  const handleSaveManualResolution = async () => {
    if (!selectedParcel || !selectedZoneCode) return;
    setIsSaving(true);
    setFeedback(null);
    const zone = zones.find((z) => z.code === selectedZoneCode);
    const coord = pickedCoord || (
      selectedParcel.lat != null && selectedParcel.lng != null
        ? { lat: selectedParcel.lat, lng: selectedParcel.lng }
        : null
    );
    const matchedDetail = coord ? findMatchingDispatchZoneDetail(coord.lat, coord.lng, zones) : null;
    const resolvedDescription =
      (matchedDetail && matchedDetail.zone.code === selectedZoneCode ? matchedDetail.description : '') ||
      zone?.description ||
      '';

    try {
      await updateParcelResolutionLocal(selectedParcel.trackingNumber, {
        city: selectedParcel.city,
        district: selectedParcel.district,
        cleanedAddress: editAddress,
        lat: pickedCoord?.lat ?? selectedParcel.lat,
        lng: pickedCoord?.lng ?? selectedParcel.lng,
        geocodeProvider: pickedCoord ? 'manual' : selectedParcel.geocodeProvider,
        geocodeConfidence: 'MANUAL_RESOLVED',
        geocodeExpiresAt:
          selectedParcel.geocodeProvider === 'google'
            ? Date.now() + GOOGLE_TTL_MS
            : null,
        dispatchCode: selectedZoneCode,
        zoneName: zone?.name || '',
        zoneDescription: resolvedDescription,
        status: 'MANUAL_RESOLVED',
      });
      setFeedback(`已儲存 ${selectedParcel.trackingNumber} -> ${selectedZoneCode}，現場掃描端已同步更新。`);
      onResolved?.();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : '儲存失敗');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">異常人工覆核工作台</h1>
        <p className="text-sm text-slate-600 mt-1">
          處理無法解析經緯度或座標落於分撥區外的宅配包裹，修正後即時同步給所有現場掃描端。
        </p>
      </div>

      {exceptionParcels.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
          <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
          <h2 className="text-lg font-semibold text-slate-900">目前沒有異常待覆核包裹</h2>
          <p className="text-sm text-slate-500">
            所有已匯入的宅配運單均已成功分配分撥代碼。
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Exception List */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between text-xs font-semibold text-slate-700">
              <span>待覆核隊列</span>
              <span className="font-mono-tabular text-amber-700">
                {exceptionParcels.length} 筆異常
              </span>
            </div>

            <div className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto">
              {exceptionParcels.map((p) => {
                const isSelected = selectedParcel?.trackingNumber === p.trackingNumber;
                return (
                  <button
                    key={p.trackingNumber}
                    type="button"
                    onClick={() => setSelectedTracking(p.trackingNumber)}
                    className={`w-full text-left p-4 transition-colors cursor-pointer ${
                      isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-tabular font-bold text-sm text-slate-900">
                        {p.trackingNumber}
                      </span>
                      <span className="text-xs font-medium text-amber-700">
                        {p.status === 'EXCEPTION_OUT_OF_ZONE' ? '區外座標' : '無法定位'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600 line-clamp-2">
                      {p.cleanedAddress}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Resolution Workbench */}
          {selectedParcel && (
            <div className="lg:col-span-7 space-y-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                  <div>
                    <div className="text-xs text-slate-500">正在覆核運單</div>
                    <div className="text-lg font-bold font-mono-tabular text-slate-900">
                      {selectedParcel.trackingNumber}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs font-medium text-amber-700">
                    <AlertTriangle className="w-4 h-4" />
                    <span>
                      {selectedParcel.status === 'EXCEPTION_OUT_OF_ZONE'
                        ? '座標不在任何多邊形內'
                        : `無法定位 (${selectedParcel.geocodeConfidence})`}
                    </span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    調整地址關鍵字並重新定位
                  </label>
                  <input
                    type="text"
                    value={editAddress}
                    onChange={(e) => setEditAddress(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={isGeocoding || !providerStatus.maptilerConfigured}
                    onClick={() => handleRetryGeocode('maptiler')}
                    className="px-3.5 py-2 text-xs font-medium bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 text-slate-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isGeocoding ? 'animate-spin' : ''}`} />
                    使用 MapTiler 重試
                  </button>

                  <button
                    type="button"
                    disabled={isGeocoding || !providerStatus.googleConfigured}
                    onClick={() => handleRetryGeocode('google')}
                    className="px-3.5 py-2 text-xs font-medium bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 text-slate-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isGeocoding ? 'animate-spin' : ''}`} />
                    使用 Google Maps 重試
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-2 border-t border-slate-200 items-end">
                  <div className="sm:col-span-7">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      指派分撥代碼
                    </label>
                    <select
                      value={selectedZoneCode}
                      onChange={(e) => setSelectedZoneCode(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg font-mono-tabular font-semibold text-slate-900 focus:outline-none focus:border-blue-600"
                    >
                      {zones.map((z) => (
                        <option key={z.id} value={z.code}>
                          {z.code} — {z.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-5">
                    <button
                      type="button"
                      disabled={isSaving || !selectedZoneCode}
                      onClick={handleSaveManualResolution}
                      className="w-full py-2 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium rounded-lg inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Check className="w-4 h-4" />
                      {isSaving ? '儲存中...' : '確認指派並同步'}
                    </button>
                  </div>
                </div>

                {feedback && (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800">
                    {feedback}
                  </div>
                )}
              </div>

              <HongKongMapPreview
                zones={zones}
                selectedZoneCode={selectedZoneCode}
                markers={
                  pickedCoord
                    ? [
                        {
                          id: selectedParcel.trackingNumber,
                          label: selectedParcel.trackingNumber,
                          lat: pickedCoord.lat,
                          lng: pickedCoord.lng,
                          color: '#D97706',
                        },
                      ]
                    : []
                }
                onSelectZone={(z) => setSelectedZoneCode(z.code)}
                onPickCoordinate={handleMapPickCoordinate}
                heightClassName="h-[340px]"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
