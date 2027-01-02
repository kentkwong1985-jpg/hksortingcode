import {
  AppSettings,
  DataScope,
  DispatchZone,
  GeocodeProvider,
  ParcelRecord,
  ParcelStats,
  ParcelStatus,
  ScanLogRecord,
  ScanResultStatus,
  ZoneApplyMode,
  ZonePublishResponse,
  ZoneRematchPreviewResponse,
} from '../types/sortation';

export interface RecentSyncPayload {
  zones: DispatchZone[];
  parcels: ParcelRecord[];
  scanLogs: ScanLogRecord[];
  cutoffMs: number;
  syncDays: number;
}

export async function fetchRecentSyncData(): Promise<RecentSyncPayload> {
  const res = await fetch('/api/sync/recent');
  if (!res.ok) {
    throw new Error(`同步近期資料失敗 (${res.status})`);
  }
  return (await res.json()) as RecentSyncPayload;
}

export async function fetchAppSettings(): Promise<AppSettings> {
  const res = await fetch('/api/settings');
  if (!res.ok) {
    throw new Error(`讀取系統設定失敗 (${res.status})`);
  }
  return (await res.json()) as AppSettings;
}

export async function updateAppSettings(payload: Partial<AppSettings>): Promise<AppSettings> {
  const res = await fetch('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    let detail = '';
    try {
      const errBody = (await res.json()) as { error?: string };
      if (errBody.error) detail = `：${errBody.error}`;
    } catch {
      // ignore non-json error body
    }
    throw new Error(`儲存系統設定失敗 (${res.status})${detail}`);
  }
  return (await res.json()) as AppSettings;
}

export async function fetchAdminParcels(params: {
  scope: DataScope;
  status?: string;
  search?: string;
  limit?: number;
}): Promise<{ parcels: ParcelRecord[]; stats: ParcelStats; scope: DataScope }> {
  const qs = new URLSearchParams({
    scope: params.scope,
    status: params.status || 'ALL',
    search: params.search || '',
    limit: String(params.limit || 500),
  });
  const res = await fetch(`/api/parcels?${qs.toString()}`);
  if (!res.ok) {
    throw new Error(`查詢運單失敗 (${res.status})`);
  }
  return (await res.json()) as {
    parcels: ParcelRecord[];
    stats: ParcelStats;
    scope: DataScope;
  };
}

export async function fetchParcelsForExport(params: {
  scope: DataScope;
  status?: string;
  search?: string;
}): Promise<ParcelRecord[]> {
  const qs = new URLSearchParams({
    scope: params.scope,
    status: params.status || 'ALL',
    search: params.search || '',
  });
  const res = await fetch(`/api/parcels/export?${qs.toString()}`);
  if (!res.ok) {
    throw new Error(`匯出查詢失敗 (${res.status})`);
  }
  const data = (await res.json()) as { parcels: ParcelRecord[] };
  return data.parcels;
}

export async function saveDispatchZonesLocal(zones: DispatchZone[]): Promise<DispatchZone[]> {
  const res = await fetch('/api/zones', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ zones }),
  });
  if (!res.ok) {
    throw new Error(`儲存分撥區域失敗 (${res.status})`);
  }
  const data = (await res.json()) as { zones: DispatchZone[] };
  return data.zones;
}

export async function previewZoneRematchLocal(params: {
  zones: DispatchZone[];
  applyMode: ZoneApplyMode;
  removeOldCodes?: string[];
}): Promise<ZoneRematchPreviewResponse> {
  const res = await fetch('/api/zones/preview-rematch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    let detail = '';
    try {
      const errBody = (await res.json()) as { error?: string };
      if (errBody.error) detail = `：${errBody.error}`;
    } catch {
      // ignore non-json
    }
    throw new Error(`試算圖層影響失敗 (${res.status})${detail}`);
  }
  return (await res.json()) as ZoneRematchPreviewResponse;
}

export async function publishZonesWithRematchLocal(params: {
  zones: DispatchZone[];
  applyMode: ZoneApplyMode;
  removeOldCodes?: string[];
}): Promise<ZonePublishResponse> {
  const res = await fetch('/api/zones/publish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    let detail = '';
    try {
      const errBody = (await res.json()) as { error?: string };
      if (errBody.error) detail = `：${errBody.error}`;
    } catch {
      // ignore non-json
    }
    throw new Error(`發布圖層並重算失敗 (${res.status})${detail}`);
  }
  return (await res.json()) as ZonePublishResponse;
}

export async function upsertParcelsBatchLocal(parcels: ParcelRecord[]): Promise<void> {
  const CHUNK_SIZE = 500;
  for (let i = 0; i < parcels.length; i += CHUNK_SIZE) {
    const chunk = parcels.slice(i, i + CHUNK_SIZE);
    const res = await fetch('/api/parcels/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ parcels: chunk }),
    });
    if (!res.ok) {
      throw new Error(`寫入本地資料庫失敗 (${res.status})`);
    }
  }
}

export async function updateParcelResolutionLocal(
  trackingNumber: string,
  payload: {
    city: string;
    district: string;
    cleanedAddress: string;
    lat: number | null;
    lng: number | null;
    geocodeProvider: GeocodeProvider;
    geocodeConfidence: string;
    geocodeExpiresAt: number | null;
    dispatchCode: string;
    zoneName: string;
    zoneDescription?: string;
    status: ParcelStatus;
  }
): Promise<ParcelRecord> {
  const res = await fetch(`/api/parcels/${encodeURIComponent(trackingNumber)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`更新運單分撥結果失敗 (${res.status})`);
  }
  const data = (await res.json()) as { parcel: ParcelRecord };
  return data.parcel;
}

export async function scanParcelLocal(
  trackingNumber: string,
  deviceLabel: string
): Promise<{
  resultStatus: ScanResultStatus;
  parcel: ParcelRecord | null;
  previousScanCount: number;
  log: ScanLogRecord;
}> {
  const res = await fetch('/api/scan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trackingNumber, deviceLabel }),
  });
  if (!res.ok) {
    throw new Error(`掃描查詢失敗 (${res.status})`);
  }
  return (await res.json()) as {
    resultStatus: ScanResultStatus;
    parcel: ParcelRecord | null;
    previousScanCount: number;
    log: ScanLogRecord;
  };
}

export function subscribeLocalSyncEvents(handlers: {
  onZonesUpdated: () => void;
  onParcelsUpdated: () => void;
  onScanRecorded: (payload: { log: ScanLogRecord; parcel: ParcelRecord | null }) => void;
  onSettingsUpdated?: (payload: Partial<AppSettings>) => void;
  onConnectionError?: () => void;
}): () => void {
  const es = new EventSource('/api/events');

  es.addEventListener('zones_updated', () => handlers.onZonesUpdated());
  es.addEventListener('parcels_updated', () => handlers.onParcelsUpdated());
  es.addEventListener('settings_updated', (e) => {
    try {
      const data = JSON.parse((e as MessageEvent).data) as Partial<AppSettings>;
      if (typeof data.syncDays === 'number' || data.importFilterPrefs) {
        handlers.onSettingsUpdated?.(data);
      }
    } catch {
      // ignore malformed payload
    }
  });
  es.addEventListener('scan_recorded', (e) => {
    try {
      const data = JSON.parse((e as MessageEvent).data) as {
        log: ScanLogRecord;
        parcel: ParcelRecord | null;
      };
      handlers.onScanRecorded(data);
    } catch {
      handlers.onParcelsUpdated();
    }
  });

  es.onerror = () => {
    handlers.onConnectionError?.();
  };

  return () => {
    es.close();
  };
}
