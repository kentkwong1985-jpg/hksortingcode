import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import { normalizeHkBuildingCacheKey } from './hkAddress.ts';

export const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_SYNC_DAYS = 7;
export const MIN_SYNC_DAYS = 1;
export const MAX_SYNC_DAYS = 365;
export const GOOGLE_GEOCODE_TTL_MS = 29 * 24 * 60 * 60 * 1000;

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'sortation.db');

fs.mkdirSync(DATA_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS dispatch_zones (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    source_field TEXT NOT NULL,
    color TEXT NOT NULL,
    bbox_json TEXT NOT NULL,
    polygons_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS parcels (
    tracking_number TEXT PRIMARY KEY,
    city TEXT NOT NULL,
    district TEXT NOT NULL,
    cleaned_address TEXT NOT NULL,
    lat REAL,
    lng REAL,
    geocode_provider TEXT NOT NULL,
    geocode_confidence TEXT NOT NULL,
    geocode_expires_at INTEGER,
    dispatch_code TEXT NOT NULL,
    zone_name TEXT NOT NULL,
    zone_description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL,
    scan_count INTEGER NOT NULL DEFAULT 0,
    scanned_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_parcels_updated_at ON parcels(updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_parcels_status ON parcels(status);
  CREATE INDEX IF NOT EXISTS idx_parcels_scanned_at ON parcels(scanned_at DESC);

  CREATE TABLE IF NOT EXISTS scan_logs (
    id TEXT PRIMARY KEY,
    tracking_number TEXT NOT NULL,
    dispatch_code TEXT NOT NULL,
    result_status TEXT NOT NULL,
    device_label TEXT NOT NULL,
    timestamp INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_scan_logs_timestamp ON scan_logs(timestamp DESC);

  CREATE TABLE IF NOT EXISTS geocode_cache (
    cache_key TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    query_text TEXT NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    confidence TEXT NOT NULL,
    formatted_address TEXT NOT NULL,
    expires_at INTEGER,
    updated_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_geocode_cache_expires ON geocode_cache(expires_at);

  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
`);

function ensureColumnExists(tableName: string, columnName: string, columnDef: string) {
  const cols = db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name?: string }>;
  if (!cols.some((c) => c.name === columnName)) {
    db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDef}`);
  }
}

ensureColumnExists('dispatch_zones', 'description', "TEXT NOT NULL DEFAULT ''");
ensureColumnExists('parcels', 'zone_description', "TEXT NOT NULL DEFAULT ''");
ensureColumnExists('parcels', 'carrier', "TEXT NOT NULL DEFAULT ''");
ensureColumnExists('parcels', 'jt_segment_code', "TEXT NOT NULL DEFAULT ''");
ensureColumnExists('parcels', 'jt_three_segment_code', "TEXT NOT NULL DEFAULT ''");

const SYNC_DAYS_SETTING_KEY = 'scanner_sync_days';
const IMPORT_FILTER_PREFS_KEY = 'import_filter_prefs';

export interface DbImportFilterPreferences {
  filterMode: 'district' | 'jt_segment';
  selectedDistricts: string[];
  selectedJtSegments: string[];
  districtSource: 'smart' | 'declared';
  hasSavedPrefs: boolean;
}

const DEFAULT_IMPORT_FILTER_PREFS: DbImportFilterPreferences = {
  filterMode: 'district',
  selectedDistricts: [],
  selectedJtSegments: [],
  districtSource: 'smart',
  hasSavedPrefs: false,
};

export function getImportFilterPrefs(): DbImportFilterPreferences {
  const row = db
    .prepare('SELECT value FROM app_settings WHERE key = ?')
    .get(IMPORT_FILTER_PREFS_KEY) as { value?: string } | undefined;
  if (!row || typeof row.value !== 'string') {
    return { ...DEFAULT_IMPORT_FILTER_PREFS };
  }
  try {
    const parsed = JSON.parse(row.value) as Partial<DbImportFilterPreferences>;
    return {
      filterMode: parsed.filterMode === 'jt_segment' ? 'jt_segment' : 'district',
      selectedDistricts: Array.isArray(parsed.selectedDistricts)
        ? parsed.selectedDistricts.map((x) => String(x).trim()).filter(Boolean).slice(0, 30)
        : [],
      selectedJtSegments: Array.isArray(parsed.selectedJtSegments)
        ? parsed.selectedJtSegments
            .map((x) => String(x).trim().toUpperCase())
            .filter(Boolean)
            .slice(0, 200)
        : [],
      districtSource: parsed.districtSource === 'declared' ? 'declared' : 'smart',
      hasSavedPrefs: true,
    };
  } catch {
    return { ...DEFAULT_IMPORT_FILTER_PREFS };
  }
}

export function setImportFilterPrefs(prefs: {
  filterMode?: unknown;
  selectedDistricts?: unknown;
  selectedJtSegments?: unknown;
  districtSource?: unknown;
}): DbImportFilterPreferences {
  const current = getImportFilterPrefs();
  const next: DbImportFilterPreferences = {
    filterMode:
      prefs.filterMode === 'jt_segment' || prefs.filterMode === 'district'
        ? prefs.filterMode
        : current.filterMode,
    selectedDistricts: Array.isArray(prefs.selectedDistricts)
      ? Array.from(
          new Set(
            prefs.selectedDistricts
              .map((x) => String(x ?? '').trim().slice(0, 32))
              .filter(Boolean)
          )
        ).slice(0, 30)
      : current.selectedDistricts,
    selectedJtSegments: Array.isArray(prefs.selectedJtSegments)
      ? Array.from(
          new Set(
            prefs.selectedJtSegments
              .map((x) => String(x ?? '').trim().toUpperCase().slice(0, 32))
              .filter(Boolean)
          )
        ).slice(0, 200)
      : current.selectedJtSegments,
    districtSource:
      prefs.districtSource === 'declared' || prefs.districtSource === 'smart'
        ? prefs.districtSource
        : current.districtSource,
    hasSavedPrefs: true,
  };

  const now = Date.now();
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      updated_at = excluded.updated_at
  `).run(
    IMPORT_FILTER_PREFS_KEY,
    JSON.stringify({
      filterMode: next.filterMode,
      selectedDistricts: next.selectedDistricts,
      selectedJtSegments: next.selectedJtSegments,
      districtSource: next.districtSource,
    }),
    now
  );
  return next;
}

export function getSyncDays(): number {
  const row = db
    .prepare('SELECT value FROM app_settings WHERE key = ?')
    .get(SYNC_DAYS_SETTING_KEY) as { value?: string } | undefined;
  if (!row || typeof row.value !== 'string') {
    return DEFAULT_SYNC_DAYS;
  }
  const parsed = Number.parseInt(row.value, 10);
  if (!Number.isFinite(parsed) || parsed < MIN_SYNC_DAYS || parsed > MAX_SYNC_DAYS) {
    return DEFAULT_SYNC_DAYS;
  }
  return parsed;
}

export function setSyncDays(days: number): number {
  const normalized = Math.min(MAX_SYNC_DAYS, Math.max(MIN_SYNC_DAYS, Math.round(days)));
  const now = Date.now();
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      updated_at = excluded.updated_at
  `).run(SYNC_DAYS_SETTING_KEY, String(normalized), now);
  return normalized;
}

export interface DbDispatchZone {
  id: string;
  code: string;
  name: string;
  description: string;
  sourceField: string;
  color: string;
  bbox: { minLat: number; minLng: number; maxLat: number; maxLng: number };
  polygons: Array<{
    outer: Array<{ lat: number; lng: number }>;
    holes: Array<{ points: Array<{ lat: number; lng: number }> }>;
    description?: string;
  }>;
  updatedAt: number;
}

export interface DbParcel {
  trackingNumber: string;
  city: string;
  district: string;
  cleanedAddress: string;
  lat: number | null;
  lng: number | null;
  geocodeProvider: 'maptiler' | 'google' | 'manual' | 'none';
  geocodeConfidence: string;
  geocodeExpiresAt: number | null;
  dispatchCode: string;
  zoneName: string;
  zoneDescription: string;
  status: 'MATCHED' | 'EXCEPTION_GEOCODE' | 'EXCEPTION_OUT_OF_ZONE' | 'MANUAL_RESOLVED';
  scanCount: number;
  scannedAt: number | null;
  carrier?: 'jt' | 'deppon' | 'generic';
  jtSegmentCode?: string;
  jtThreeSegmentCode?: string;
  createdAt: number;
  updatedAt: number;
}

export interface DbScanLog {
  id: string;
  trackingNumber: string;
  dispatchCode: string;
  resultStatus: 'SUCCESS' | 'DUPLICATE' | 'EXCEPTION' | 'NOT_FOUND';
  deviceLabel: string;
  timestamp: number;
}

export interface ParcelStats {
  total: number;
  matched: number;
  exceptions: number;
  scanned: number;
}

function mapZoneRow(row: Record<string, unknown>): DbDispatchZone {
  return {
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    description: String(row.description || ''),
    sourceField: String(row.source_field),
    color: String(row.color),
    bbox: JSON.parse(String(row.bbox_json)),
    polygons: JSON.parse(String(row.polygons_json)),
    updatedAt: Number(row.updated_at),
  };
}

function mapParcelRow(row: Record<string, unknown>, zoneDescMap?: Map<string, string>): DbParcel {
  const dispatchCode = String(row.dispatch_code || '');
  const storedDesc = String(row.zone_description || '');
  const resolvedDesc = storedDesc || (dispatchCode && zoneDescMap?.get(dispatchCode)) || '';

  return {
    trackingNumber: String(row.tracking_number),
    city: String(row.city || ''),
    district: String(row.district || ''),
    cleanedAddress: String(row.cleaned_address || ''),
    lat: typeof row.lat === 'number' ? row.lat : null,
    lng: typeof row.lng === 'number' ? row.lng : null,
    geocodeProvider: (row.geocode_provider as DbParcel['geocodeProvider']) || 'none',
    geocodeConfidence: String(row.geocode_confidence || ''),
    geocodeExpiresAt: typeof row.geocode_expires_at === 'number' ? row.geocode_expires_at : null,
    dispatchCode,
    zoneName: String(row.zone_name || ''),
    zoneDescription: resolvedDesc,
    status: (row.status as DbParcel['status']) || 'EXCEPTION_GEOCODE',
    scanCount: Number(row.scan_count || 0),
    scannedAt: typeof row.scanned_at === 'number' ? row.scanned_at : null,
    carrier:
      row.carrier === 'jt' || row.carrier === 'deppon' || row.carrier === 'generic'
        ? row.carrier
        : undefined,
    jtSegmentCode: String(row.jt_segment_code || ''),
    jtThreeSegmentCode: String(row.jt_three_segment_code || ''),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

function getZoneDescriptionMap(): Map<string, string> {
  const map = new Map<string, string>();
  const rows = db
    .prepare('SELECT code, description FROM dispatch_zones')
    .all() as Array<{ code?: string; description?: string }>;
  for (const r of rows) {
    if (r.code && r.description) {
      map.set(String(r.code), String(r.description));
    }
  }
  return map;
}

function mapScanLogRow(row: Record<string, unknown>): DbScanLog {
  return {
    id: String(row.id),
    trackingNumber: String(row.tracking_number),
    dispatchCode: String(row.dispatch_code || ''),
    resultStatus: row.result_status as DbScanLog['resultStatus'],
    deviceLabel: String(row.device_label || 'Scanner'),
    timestamp: Number(row.timestamp),
  };
}

export interface DbGeocodeCacheEntry {
  cacheKey: string;
  provider: 'maptiler' | 'google' | 'manual';
  queryText: string;
  lat: number;
  lng: number;
  confidence: string;
  formattedAddress: string;
  expiresAt: number | null;
  updatedAt: number;
}

/**
 * Purges expired Google Maps raw lat/lng cache (>30 days) per ToS while permanently keeping dispatch codes and scan records.
 */
export function purgeExpiredGoogleCoordinates(): number {
  const now = Date.now();
  const stmt = db.prepare(`
    UPDATE parcels
    SET lat = NULL, lng = NULL, geocode_expires_at = NULL
    WHERE geocode_provider = 'google'
      AND geocode_expires_at IS NOT NULL
      AND geocode_expires_at < ?
  `);
  const info = stmt.run(now);
  db.prepare(`
    DELETE FROM geocode_cache
    WHERE expires_at IS NOT NULL
      AND expires_at < ?
  `).run(now);
  return Number(info.changes || 0);
}

purgeExpiredGoogleCoordinates();

export function getCachedGeocodeEntry(cacheKeys: string[]): DbGeocodeCacheEntry | null {
  if (!cacheKeys.length) return null;
  const now = Date.now();
  const stmt = db.prepare(`
    SELECT cache_key, provider, query_text, lat, lng, confidence, formatted_address, expires_at, updated_at
    FROM geocode_cache
    WHERE cache_key = ?
      AND (expires_at IS NULL OR expires_at > ?)
  `);

  for (const key of cacheKeys) {
    if (!key) continue;
    const row = stmt.get(key, now) as Record<string, unknown> | undefined;
    if (row && typeof row.lat === 'number' && typeof row.lng === 'number') {
      return {
        cacheKey: String(row.cache_key),
        provider: (row.provider as DbGeocodeCacheEntry['provider']) || 'google',
        queryText: String(row.query_text || ''),
        lat: row.lat,
        lng: row.lng,
        confidence: String(row.confidence || 'CACHED'),
        formattedAddress: String(row.formatted_address || ''),
        expiresAt: typeof row.expires_at === 'number' ? row.expires_at : null,
        updatedAt: Number(row.updated_at || now),
      };
    }
  }

  return null;
}

export function saveGeocodeCacheEntries(
  entries: Array<{
    cacheKey: string;
    provider: 'maptiler' | 'google' | 'manual';
    queryText: string;
    lat: number;
    lng: number;
    confidence: string;
    formattedAddress: string;
    expiresAt: number | null;
  }>
): void {
  if (!entries.length) return;
  const now = Date.now();
  const stmt = db.prepare(`
    INSERT INTO geocode_cache (
      cache_key, provider, query_text, lat, lng, confidence, formatted_address, expires_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(cache_key) DO UPDATE SET
      provider = excluded.provider,
      query_text = excluded.query_text,
      lat = excluded.lat,
      lng = excluded.lng,
      confidence = excluded.confidence,
      formatted_address = excluded.formatted_address,
      expires_at = excluded.expires_at,
      updated_at = excluded.updated_at
  `);

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const e of entries) {
      if (!e.cacheKey) continue;
      stmt.run(
        e.cacheKey.slice(0, 300),
        e.provider,
        (e.queryText || '').slice(0, 300),
        e.lat,
        e.lng,
        (e.confidence || 'GEOCODED').slice(0, 64),
        (e.formattedAddress || '').slice(0, 300),
        typeof e.expiresAt === 'number' ? e.expiresAt : null,
        now
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    console.error('Failed to persist geocode cache entries:', err);
  }
}

function seedGeocodeCacheFromExistingParcels(): void {
  const now = Date.now();
  const rows = db
    .prepare(
      `
      SELECT city, district, cleaned_address, lat, lng, geocode_provider, geocode_confidence, geocode_expires_at, updated_at
      FROM parcels
      WHERE lat IS NOT NULL
        AND lng IS NOT NULL
        AND geocode_provider IN ('google', 'maptiler', 'manual')
        AND (geocode_expires_at IS NULL OR geocode_expires_at > ?)
      ORDER BY CASE WHEN geocode_provider = 'manual' THEN 0 ELSE 1 END, updated_at DESC
      LIMIT 10000
    `
    )
    .all(now) as Array<Record<string, unknown>>;

  if (rows.length === 0) return;

  const insertStmt = db.prepare(`
    INSERT OR IGNORE INTO geocode_cache (
      cache_key, provider, query_text, lat, lng, confidence, formatted_address, expires_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const r of rows) {
      const cleaned = String(r.cleaned_address || '');
      const city = String(r.city || '');
      const district = String(r.district || '');
      const provider = String(r.geocode_provider) as 'google' | 'maptiler' | 'manual';
      const lat = r.lat as number;
      const lng = r.lng as number;
      const buildingKey = normalizeHkBuildingCacheKey(cleaned, city, district);
      if (!buildingKey) continue;

      const expiresAt =
        typeof r.geocode_expires_at === 'number'
          ? r.geocode_expires_at
          : provider === 'google'
          ? now + GOOGLE_GEOCODE_TTL_MS
          : null;

      insertStmt.run(
        `addr:${provider}:${buildingKey}`.slice(0, 300),
        provider,
        cleaned.slice(0, 300),
        lat,
        lng,
        String(r.geocode_confidence || 'CACHED').slice(0, 64),
        cleaned.slice(0, 300),
        expiresAt,
        Number(r.updated_at || now)
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    console.error('Seed geocode cache error:', err);
  }
}

seedGeocodeCacheFromExistingParcels();

export function getAllDispatchZones(): DbDispatchZone[] {
  const rows = db
    .prepare(`SELECT * FROM dispatch_zones ORDER BY code ASC`)
    .all() as Record<string, unknown>[];
  return rows.map(mapZoneRow);
}

export function getAllParcelsForZoneRematch(): DbParcel[] {
  const rows = db
    .prepare(
      `SELECT tracking_number, city, district, cleaned_address, lat, lng,
              geocode_provider, geocode_confidence, geocode_expires_at,
              dispatch_code, zone_name, zone_description, status,
              scan_count, scanned_at, carrier, jt_segment_code, jt_three_segment_code,
              created_at, updated_at
       FROM parcels`
    )
    .all() as Record<string, unknown>[];
  const zoneDescMap = getZoneDescriptionMap();
  return rows.map((r) => mapParcelRow(r, zoneDescMap));
}

export function applyZonesAndRematchInDb(
  zones: Omit<DbDispatchZone, 'updatedAt'>[],
  parcelUpdates: Array<{
    trackingNumber: string;
    dispatchCode: string;
    zoneName: string;
    zoneDescription: string;
    status: DbParcel['status'];
  }>
): { zones: DbDispatchZone[]; updatedParcelCount: number } {
  const now = Date.now();
  let updatedParcelCount = 0;

  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec('DELETE FROM dispatch_zones');
    const insertZoneStmt = db.prepare(`
      INSERT INTO dispatch_zones (id, code, name, description, source_field, color, bbox_json, polygons_json, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const z of zones) {
      insertZoneStmt.run(
        z.id.slice(0, 128),
        z.code.slice(0, 64),
        z.name.slice(0, 120),
        (z.description || '').slice(0, 500),
        z.sourceField.slice(0, 64),
        /^#[0-9a-fA-F]{6}$/.test(z.color) ? z.color : '#2563EB',
        JSON.stringify(z.bbox),
        JSON.stringify(z.polygons.slice(0, 50)),
        now
      );
    }

    if (parcelUpdates.length > 0) {
      const updateParcelStmt = db.prepare(`
        UPDATE parcels SET
          dispatch_code = ?,
          zone_name = ?,
          zone_description = ?,
          status = ?,
          updated_at = ?
        WHERE tracking_number = ?
      `);

      for (const u of parcelUpdates) {
        const info = updateParcelStmt.run(
          (u.dispatchCode || '').slice(0, 64),
          (u.zoneName || '').slice(0, 120),
          (u.zoneDescription || '').slice(0, 500),
          u.status,
          now,
          u.trackingNumber
        );
        updatedParcelCount += Number(info.changes || 0);
      }
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return { zones: getAllDispatchZones(), updatedParcelCount };
}

export function replaceAllDispatchZones(zones: Omit<DbDispatchZone, 'updatedAt'>[]): DbDispatchZone[] {
  return applyZonesAndRematchInDb(zones, []).zones;
}

export function upsertParcels(
  items: Array<
    Omit<DbParcel, 'createdAt' | 'updatedAt' | 'scanCount' | 'scannedAt' | 'zoneDescription'> & {
      zoneDescription?: string;
      scanCount?: number;
      scannedAt?: number | null;
    }
  >
): number {
  const now = Date.now();
  db.exec('BEGIN IMMEDIATE');
  try {
    const stmt = db.prepare(`
      INSERT INTO parcels (
        tracking_number, city, district, cleaned_address,
        lat, lng, geocode_provider, geocode_confidence, geocode_expires_at,
        dispatch_code, zone_name, zone_description, status, scan_count, scanned_at,
        carrier, jt_segment_code, jt_three_segment_code, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(tracking_number) DO UPDATE SET
        city = excluded.city,
        district = excluded.district,
        cleaned_address = excluded.cleaned_address,
        lat = excluded.lat,
        lng = excluded.lng,
        geocode_provider = excluded.geocode_provider,
        geocode_confidence = excluded.geocode_confidence,
        geocode_expires_at = excluded.geocode_expires_at,
        dispatch_code = excluded.dispatch_code,
        zone_name = excluded.zone_name,
        zone_description = excluded.zone_description,
        status = excluded.status,
        carrier = CASE WHEN excluded.carrier != '' THEN excluded.carrier ELSE parcels.carrier END,
        jt_segment_code = CASE WHEN excluded.jt_segment_code != '' THEN excluded.jt_segment_code ELSE parcels.jt_segment_code END,
        jt_three_segment_code = CASE WHEN excluded.jt_three_segment_code != '' THEN excluded.jt_three_segment_code ELSE parcels.jt_three_segment_code END,
        updated_at = excluded.updated_at
    `);

    for (const p of items) {
      const tracking = p.trackingNumber.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 64);
      if (tracking.length < 2) continue;

      stmt.run(
        tracking,
        (p.city || '').slice(0, 64),
        (p.district || '').slice(0, 64),
        (p.cleanedAddress || '未知地址').slice(0, 300),
        typeof p.lat === 'number' ? p.lat : null,
        typeof p.lng === 'number' ? p.lng : null,
        p.geocodeProvider || 'none',
        (p.geocodeConfidence || '').slice(0, 64),
        typeof p.geocodeExpiresAt === 'number' ? p.geocodeExpiresAt : null,
        (p.dispatchCode || '').slice(0, 64),
        (p.zoneName || '').slice(0, 120),
        (p.zoneDescription || '').slice(0, 500),
        p.status,
        typeof p.scanCount === 'number' ? Math.max(0, p.scanCount) : 0,
        typeof p.scannedAt === 'number' ? p.scannedAt : null,
        p.carrier === 'jt' || p.carrier === 'deppon' || p.carrier === 'generic' ? p.carrier : '',
        (p.jtSegmentCode || '').trim().toUpperCase().slice(0, 32),
        (p.jtThreeSegmentCode || '').trim().slice(0, 64),
        now,
        now
      );
    }

    db.exec('COMMIT');
    purgeExpiredGoogleCoordinates();
    return items.length;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function updateParcelResolutionDb(
  trackingNumber: string,
  payload: {
    city: string;
    district: string;
    cleanedAddress: string;
    lat: number | null;
    lng: number | null;
    geocodeProvider: DbParcel['geocodeProvider'];
    geocodeConfidence: string;
    geocodeExpiresAt: number | null;
    dispatchCode: string;
    zoneName: string;
    zoneDescription?: string;
    status: DbParcel['status'];
  }
): DbParcel | null {
  const id = trackingNumber.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 64);
  const now = Date.now();
  const stmt = db.prepare(`
    UPDATE parcels SET
      city = ?,
      district = ?,
      cleaned_address = ?,
      lat = ?,
      lng = ?,
      geocode_provider = ?,
      geocode_confidence = ?,
      geocode_expires_at = ?,
      dispatch_code = ?,
      zone_name = ?,
      zone_description = ?,
      status = ?,
      updated_at = ?
    WHERE tracking_number = ?
  `);

  stmt.run(
    (payload.city || '').slice(0, 64),
    (payload.district || '').slice(0, 64),
    (payload.cleanedAddress || '未知地址').slice(0, 300),
    payload.lat,
    payload.lng,
    payload.geocodeProvider,
    (payload.geocodeConfidence || '').slice(0, 64),
    payload.geocodeExpiresAt,
    (payload.dispatchCode || '').slice(0, 64),
    (payload.zoneName || '').slice(0, 120),
    (payload.zoneDescription || '').slice(0, 500),
    payload.status,
    now,
    id
  );

  const row = db
    .prepare('SELECT * FROM parcels WHERE tracking_number = ?')
    .get(id) as Record<string, unknown> | undefined;

  if (
    payload.geocodeProvider === 'manual' &&
    typeof payload.lat === 'number' &&
    typeof payload.lng === 'number'
  ) {
    const buildingKey = normalizeHkBuildingCacheKey(
      payload.cleanedAddress,
      payload.city,
      payload.district
    );
    if (buildingKey) {
      saveGeocodeCacheEntries([
        {
          cacheKey: `addr:manual:${buildingKey}`,
          provider: 'manual',
          queryText: payload.cleanedAddress,
          lat: payload.lat,
          lng: payload.lng,
          confidence: 'MANUAL_RESOLVED',
          formattedAddress: payload.cleanedAddress,
          expiresAt: null,
        },
      ]);
    }
  }

  return row ? mapParcelRow(row, getZoneDescriptionMap()) : null;
}

export type ParcelScope = 'recent' | 'all' | '3d';

function buildParcelFilterClause(params: {
  scope?: ParcelScope;
  status?: string;
  search?: string;
}): { whereSql: string; args: Array<string | number> } {
  const clauses: string[] = [];
  const args: Array<string | number> = [];

  if (params.scope === 'recent' || params.scope === '3d') {
    const cutoff = Date.now() - getSyncDays() * DAY_MS;
    clauses.push('(updated_at >= ? OR created_at >= ? OR (scanned_at IS NOT NULL AND scanned_at >= ?))');
    args.push(cutoff, cutoff, cutoff);
  }

  if (params.status && params.status !== 'ALL') {
    if (params.status === 'EXCEPTION') {
      clauses.push("status IN ('EXCEPTION_GEOCODE', 'EXCEPTION_OUT_OF_ZONE')");
    } else if (params.status === 'SCANNED') {
      clauses.push('scan_count > 0');
    } else if (params.status === 'MATCHED') {
      clauses.push("status IN ('MATCHED', 'MANUAL_RESOLVED')");
    } else {
      clauses.push('status = ?');
      args.push(params.status);
    }
  }

  const q = (params.search || '').trim();
  if (q) {
    const like = `%${q}%`;
    clauses.push(
      '(tracking_number LIKE ? OR dispatch_code LIKE ? OR cleaned_address LIKE ? OR district LIKE ?)'
    );
    args.push(like, like, like, like);
  }

  return {
    whereSql: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '',
    args,
  };
}

export function getParcelStats(scope: ParcelScope = 'all'): ParcelStats {
  const { whereSql, args } = buildParcelFilterClause({ scope });
  const row = db
    .prepare(
      `
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status IN ('MATCHED', 'MANUAL_RESOLVED') THEN 1 ELSE 0 END) as matched,
        SUM(CASE WHEN status IN ('EXCEPTION_GEOCODE', 'EXCEPTION_OUT_OF_ZONE') THEN 1 ELSE 0 END) as exceptions,
        SUM(CASE WHEN scan_count > 0 THEN 1 ELSE 0 END) as scanned
      FROM parcels
      ${whereSql}
    `
    )
    .get(...args) as Record<string, unknown>;

  return {
    total: Number(row?.total || 0),
    matched: Number(row?.matched || 0),
    exceptions: Number(row?.exceptions || 0),
    scanned: Number(row?.scanned || 0),
  };
}

export function queryParcels(params: {
  scope?: ParcelScope;
  status?: string;
  search?: string;
  limit?: number;
}): DbParcel[] {
  const { whereSql, args } = buildParcelFilterClause(params);
  const limitVal = Math.min(Math.max(params.limit || 500, 1), 10000);
  const rows = db
    .prepare(
      `SELECT * FROM parcels ${whereSql} ORDER BY updated_at DESC LIMIT ?`
    )
    .all(...args, limitVal) as Record<string, unknown>[];
  const zoneDescMap = getZoneDescriptionMap();
  return rows.map((r) => mapParcelRow(r, zoneDescMap));
}

export function exportParcels(params: {
  scope?: ParcelScope;
  status?: string;
  search?: string;
}): DbParcel[] {
  const { whereSql, args } = buildParcelFilterClause(params);
  const rows = db
    .prepare(`SELECT * FROM parcels ${whereSql} ORDER BY updated_at DESC`)
    .all(...args) as Record<string, unknown>[];
  const zoneDescMap = getZoneDescriptionMap();
  return rows.map((r) => mapParcelRow(r, zoneDescMap));
}

/**
 * Queries the permanent parcels table on barcode scan and atomically increments scan_count + logs scan event.
 */
export function scanParcelInDb(
  rawCode: string,
  deviceLabel: string
): {
  resultStatus: DbScanLog['resultStatus'];
  parcel: DbParcel | null;
  previousScanCount: number;
  log: DbScanLog;
} {
  const trackingNumber = rawCode
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 64);

  const now = Date.now();
  const logId = `log_${now}_${Math.random().toString(36).slice(2, 8)}`;

  db.exec('BEGIN IMMEDIATE');
  try {
    const existingRow = db
      .prepare('SELECT * FROM parcels WHERE tracking_number = ?')
      .get(trackingNumber) as Record<string, unknown> | undefined;

    let parcel: DbParcel | null = existingRow
      ? mapParcelRow(existingRow, getZoneDescriptionMap())
      : null;
    let resultStatus: DbScanLog['resultStatus'] = 'NOT_FOUND';
    let previousScanCount = 0;

    if (parcel) {
      previousScanCount = parcel.scanCount;
      if (
        parcel.status === 'EXCEPTION_GEOCODE' ||
        parcel.status === 'EXCEPTION_OUT_OF_ZONE' ||
        !parcel.dispatchCode
      ) {
        resultStatus = 'EXCEPTION';
      } else if (parcel.scanCount > 0) {
        resultStatus = 'DUPLICATE';
      } else {
        resultStatus = 'SUCCESS';
      }

      db.prepare(
        `
        UPDATE parcels
        SET scan_count = scan_count + 1,
            scanned_at = ?,
            updated_at = ?
        WHERE tracking_number = ?
      `
      ).run(now, now, trackingNumber);

      parcel = {
        ...parcel,
        scanCount: previousScanCount + 1,
        scannedAt: now,
        updatedAt: now,
      };
    }

    const log: DbScanLog = {
      id: logId,
      trackingNumber,
      dispatchCode: parcel?.dispatchCode || '',
      resultStatus,
      deviceLabel: (deviceLabel || 'PDA-Camera').slice(0, 64),
      timestamp: now,
    };

    db.prepare(
      `
      INSERT INTO scan_logs (id, tracking_number, dispatch_code, result_status, device_label, timestamp)
      VALUES (?, ?, ?, ?, ?, ?)
    `
    ).run(
      log.id,
      log.trackingNumber,
      log.dispatchCode,
      log.resultStatus,
      log.deviceLabel,
      log.timestamp
    );

    db.exec('COMMIT');
    return { resultStatus, parcel, previousScanCount, log };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function getRecentSyncData(): {
  zones: DbDispatchZone[];
  parcels: DbParcel[];
  scanLogs: DbScanLog[];
  cutoffMs: number;
  syncDays: number;
} {
  const syncDays = getSyncDays();
  const cutoffMs = Date.now() - syncDays * DAY_MS;
  const zones = getAllDispatchZones();
  const zoneDescMap = new Map(zones.map((z) => [z.code, z.description]));

  const parcelRows = db
    .prepare(
      `
      SELECT * FROM parcels
      WHERE updated_at >= ? OR created_at >= ? OR (scanned_at IS NOT NULL AND scanned_at >= ?)
      ORDER BY updated_at DESC
      LIMIT 3000
    `
    )
    .all(cutoffMs, cutoffMs, cutoffMs) as Record<string, unknown>[];

  const logRows = db
    .prepare(
      `
      SELECT * FROM scan_logs
      WHERE timestamp >= ?
      ORDER BY timestamp DESC
      LIMIT 50
    `
    )
    .all(cutoffMs) as Record<string, unknown>[];

  return {
    zones,
    parcels: parcelRows.map((r) => mapParcelRow(r, zoneDescMap)),
    scanLogs: logRows.map(mapScanLogRow),
    cutoffMs,
    syncDays,
  };
}
