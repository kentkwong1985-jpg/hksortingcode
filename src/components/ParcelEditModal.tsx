import React, { useEffect, useMemo, useState } from 'react';
import { Check, RefreshCw, X } from 'lucide-react';
import {
  ActiveGeocodeEngine,
  DispatchZone,
  GeocodeProvider,
  LatLng,
  ParcelRecord,
  ProviderStatus,
} from '../types/sortation';
import { geocodeBatchAddresses } from '../services/geocodeClient';
import { updateParcelResolutionLocal } from '../services/localDbService';
import { extractHkCityAndDistrict, findMatchingDispatchZoneDetail } from '../utils/geoMath';
import { HongKongMapPreview } from './HongKongMapPreview';

interface ParcelEditModalProps {
  parcel: ParcelRecord;
  zones: DispatchZone[];
  providerStatus: ProviderStatus;
  onClose: () => void;
  onSaved: (updated: ParcelRecord) => void;
}

const GOOGLE_TTL_MS = 29 * 24 * 60 * 60 * 1000;

function getStatusLabel(status: ParcelRecord['status']): string {
  if (status === 'MATCHED') return '已匹配';
  if (status === 'MANUAL_RESOLVED') return '已人工覆核';
  if (status === 'EXCEPTION_OUT_OF_ZONE') return '異常 · 區外座標';
  return '異常 · 無法定位';
}

export const ParcelEditModal: React.FC<ParcelEditModalProps> = ({
  parcel,
  zones,
  providerStatus,
  onClose,
  onSaved,
}) => {
  const [editAddress, setEditAddress] = useState(parcel.cleanedAddress);
  const [selectedZoneCode, setSelectedZoneCode] = useState(
    parcel.dispatchCode || zones[0]?.code || ''
  );
  const [editDescription, setEditDescription] = useState(parcel.zoneDescription || '');
  const [pickedCoord, setPickedCoord] = useState<LatLng | null>(
    parcel.lat != null && parcel.lng != null ? { lat: parcel.lat, lng: parcel.lng } : null
  );
  const [focusPoint, setFocusPoint] = useState<LatLng | null>(
    parcel.lat != null && parcel.lng != null ? { lat: parcel.lat, lng: parcel.lng } : null
  );
  const [activeProvider, setActiveProvider] = useState<GeocodeProvider>(parcel.geocodeProvider);
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'info' | 'success' | 'error'; text: string } | null>(
    null
  );

  // Close modal on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, isSaving]);

  const selectedZone = useMemo(
    () => zones.find((z) => z.code === selectedZoneCode) || null,
    [zones, selectedZoneCode]
  );

  const hasCustomExistingCode = Boolean(
    parcel.dispatchCode && !zones.some((z) => z.code === parcel.dispatchCode)
  );

  const handleZoneDropdownChange = (code: string) => {
    setSelectedZoneCode(code);
    const zone = zones.find((z) => z.code === code);
    if (zone) {
      setEditDescription(zone.description || '');
    }
    setFeedback(null);
  };

  const handleRetryGeocode = async (engine: ActiveGeocodeEngine) => {
    const trimmed = editAddress.trim();
    if (!trimmed) {
      setFeedback({ tone: 'error', text: '請輸入有效的香港派送地址再重新定位。' });
      return;
    }

    setIsGeocoding(true);
    setFeedback(null);
    try {
      const extracted = extractHkCityAndDistrict(trimmed);
      const results = await geocodeBatchAddresses(
        [
          {
            id: parcel.trackingNumber,
            address: trimmed,
            city: extracted.city || parcel.city,
            district: extracted.district || parcel.district,
          },
        ],
        engine,
        false
      );
      const res = results[0];
      if (!res || !res.ok || res.lat == null || res.lng == null) {
        setFeedback({
          tone: 'error',
          text: `${engine === 'google' ? 'Google Maps' : 'MapTiler'} 無法定位此地址：${res?.error || '無匹配結果'}`,
        });
        return;
      }

      const nextCoord = { lat: res.lat, lng: res.lng };
      setPickedCoord(nextCoord);
      setFocusPoint(nextCoord);
      setActiveProvider(engine);

      const matched = findMatchingDispatchZoneDetail(res.lat, res.lng, zones);
      if (matched) {
        setSelectedZoneCode(matched.zone.code);
        setEditDescription(matched.description || matched.zone.description || '');
        setFeedback({
          tone: 'success',
          text: `重新定位成功 (${res.lat.toFixed(5)}, ${res.lng.toFixed(5)})，自動命中分撥代碼 ${matched.zone.code}，請點擊「儲存修改並同步」。`,
        });
      } else {
        setFeedback({
          tone: 'info',
          text: `已取得新座標 (${res.lat.toFixed(5)}, ${res.lng.toFixed(5)})，但不在現有 KML 多邊形內，請手動選擇分撥代碼。`,
        });
      }
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : '重新定位失敗',
      });
    } finally {
      setIsGeocoding(false);
    }
  };

  const handleMapPickCoordinate = (coord: LatLng) => {
    setPickedCoord(coord);
    setActiveProvider('manual');
    const matched = findMatchingDispatchZoneDetail(coord.lat, coord.lng, zones);
    if (matched) {
      setSelectedZoneCode(matched.zone.code);
      setEditDescription(matched.description || matched.zone.description || '');
      setFeedback({
        tone: 'success',
        text: `已於地圖標記座標 (${coord.lat.toFixed(5)}, ${coord.lng.toFixed(5)})，對應分撥代碼 ${matched.zone.code}。`,
      });
    } else {
      setFeedback({
        tone: 'info',
        text: `已於地圖標記座標 (${coord.lat.toFixed(5)}, ${coord.lng.toFixed(5)})，該點位在多邊形外，請手動選擇分撥代碼。`,
      });
    }
  };

  const handleSave = async () => {
    if (!selectedZoneCode.trim()) {
      setFeedback({ tone: 'error', text: '請選擇分撥代碼後再儲存。' });
      return;
    }

    setIsSaving(true);
    setFeedback(null);

    const trimmedAddress = editAddress.trim() || parcel.cleanedAddress;
    const extracted = extractHkCityAndDistrict(trimmedAddress);
    const finalCity = extracted.city || parcel.city;
    const finalDistrict = extracted.district || parcel.district;

    const finalZoneName =
      selectedZone?.name ||
      (selectedZoneCode === parcel.dispatchCode ? parcel.zoneName : '');

    try {
      const updated = await updateParcelResolutionLocal(parcel.trackingNumber, {
        city: finalCity,
        district: finalDistrict,
        cleanedAddress: trimmedAddress,
        lat: pickedCoord?.lat ?? parcel.lat,
        lng: pickedCoord?.lng ?? parcel.lng,
        geocodeProvider: activeProvider,
        geocodeConfidence: 'MANUAL_RESOLVED',
        geocodeExpiresAt:
          activeProvider === 'google' ? Date.now() + GOOGLE_TTL_MS : null,
        dispatchCode: selectedZoneCode.trim(),
        zoneName: finalZoneName,
        zoneDescription: editDescription.trim(),
        status: 'MANUAL_RESOLVED',
      });
      onSaved(updated);
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : '儲存修改失敗',
      });
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="parcel-edit-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSaving) {
          onClose();
        }
      }}
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl my-auto overflow-hidden shadow-xl">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2
              id="parcel-edit-modal-title"
              className="text-base font-bold text-slate-900 flex items-center gap-2.5 flex-wrap"
            >
              <span>修改運單分撥結果</span>
              <span className="font-mono-tabular text-blue-700">
                {parcel.trackingNumber}
              </span>
            </h2>
            <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500 flex-wrap">
              <span>目前狀態：{getStatusLabel(parcel.status)}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">
                原分撥代碼：{parcel.dispatchCode || '未指派'}
              </span>
              {pickedCoord && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">
                    {pickedCoord.lat.toFixed(5)}, {pickedCoord.lng.toFixed(5)}
                  </span>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="關閉視窗"
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5 max-h-[calc(100vh-180px)] overflow-y-auto">
          {/* Dispatch Code & Zone Description */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
            <div className="sm:col-span-5">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                指派正確分撥代碼
              </label>
              <select
                value={selectedZoneCode}
                onChange={(e) => handleZoneDropdownChange(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg font-mono-tabular font-semibold text-slate-900 focus:outline-none focus:border-blue-600"
              >
                {zones.length === 0 && !hasCustomExistingCode && (
                  <option value="">尚未設定 KML 分撥區域</option>
                )}
                {hasCustomExistingCode && (
                  <option value={parcel.dispatchCode}>
                    {parcel.dispatchCode} — {parcel.zoneName || '原分撥代碼'}
                  </option>
                )}
                {zones.map((z) => (
                  <option key={z.id} value={z.code}>
                    {z.code} — {z.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-7">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                區域描述（掃描端顯示）
              </label>
              <input
                type="text"
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                placeholder="選擇分撥區域後自動帶入，可按需微調"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          {/* Address & Re-geocode */}
          <div className="space-y-2.5 pt-4 border-t border-slate-100">
            <label className="block text-xs font-semibold text-slate-700">
              派送地址（可修正錯字後重新定位）
            </label>
            <input
              type="text"
              value={editAddress}
              onChange={(e) => setEditAddress(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-blue-600"
            />
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={isGeocoding || !providerStatus.maptilerConfigured}
                onClick={() => handleRetryGeocode('maptiler')}
                className="px-3.5 py-2 text-xs font-medium bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 text-slate-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isGeocoding ? 'animate-spin' : ''}`} />
                使用 MapTiler 重新定位
              </button>
              <button
                type="button"
                disabled={isGeocoding || !providerStatus.googleConfigured}
                onClick={() => handleRetryGeocode('google')}
                className="px-3.5 py-2 text-xs font-medium bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 text-slate-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isGeocoding ? 'animate-spin' : ''}`} />
                使用 Google Maps 重新定位
              </button>
            </div>
          </div>

          {feedback && (
            <div
              className={`p-3 rounded-lg border text-xs ${
                feedback.tone === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-700'
                  : feedback.tone === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* Interactive Map Picker */}
          <HongKongMapPreview
            zones={zones}
            selectedZoneCode={selectedZoneCode}
            focusPoint={focusPoint}
            markers={
              pickedCoord
                ? [
                    {
                      id: parcel.trackingNumber,
                      label: `${parcel.trackingNumber}${selectedZoneCode ? ` (${selectedZoneCode})` : ''}`,
                      lat: pickedCoord.lat,
                      lng: pickedCoord.lng,
                      color: '#2563EB',
                    },
                  ]
                : []
            }
            onPickCoordinate={handleMapPickCoordinate}
            heightClassName="h-[300px]"
          />
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            取消
          </button>
          <button
            type="button"
            disabled={isSaving || !selectedZoneCode.trim()}
            onClick={handleSave}
            className="px-5 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Check className="w-4 h-4" />
            {isSaving ? '儲存中...' : '儲存修改並同步'}
          </button>
        </div>
      </div>
    </div>
  );
};
