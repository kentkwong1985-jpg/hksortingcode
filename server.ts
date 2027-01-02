import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  GOOGLE_GEOCODE_TTL_MS,
  MAX_SYNC_DAYS,
  MIN_SYNC_DAYS,
  applyZonesAndRematchInDb,
  exportParcels,
  getAllDispatchZones,
  getAllParcelsForZoneRematch,
  getCachedGeocodeEntry,
  getImportFilterPrefs,
  getParcelStats,
  getRecentSyncData,
  getSyncDays,
  purgeExpiredGoogleCoordinates,
  queryParcels,
  replaceAllDispatchZones,
  saveGeocodeCacheEntries,
  scanParcelInDb,
  setImportFilterPrefs,
  setSyncDays,
  updateParcelResolutionDb,
  upsertParcels,
} from './server/db.ts';
import type { DbDispatchZone, DbParcel } from './server/db.ts';
import {
  buildHkAddressQueries,
  normalizeHkBuildingCacheKey,
} from './server/hkAddress.ts';
import { computeZoneRematchPreview } from './server/zoneDiff.ts';
import type { ZoneApplyMode, ZoneInput } from './server/zoneDiff.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type ActiveProvider = 'maptiler' | 'google';

interface GeocodeQueryInput {
  id: string;
  address: string;
  city?: string;
  district?: string;
}

type CachedOrManualProvider = ActiveProvider | 'manual';

interface GeocodeResult {
  id: string;
  ok: boolean;
  lat: number | null;
  lng: number | null;
  provider: CachedOrManualProvider | 'none';
  confidence: string;
  formattedAddress: string;
  cached?: boolean;
  quotaExceeded?: boolean;
  error?: string;
}

interface CacheEntry {
  lat: number;
  lng: number;
  provider: CachedOrManualProvider;
  confidence: string;
  formattedAddress: string;
  expiresAt: number | null;
}

const HK_BOUNDS = {
  minLat: 22.13,
  maxLat: 22.58,
  minLng: 113.80,
  maxLng: 114.45,
};

const geocodeCache = new Map<string, CacheEntry>();
const inFlightGeocode = new Map<string, Promise<Omit<GeocodeResult, 'id'>>>();
const MAX_CACHE_SIZE = 6000;
const GOOGLE_TTL_MS = GOOGLE_GEOCODE_TTL_MS;

// Connected SSE clients for multi-device sync
const sseClients = new Set<Response>();

function broadcastSse(event: string, data: unknown) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

function isWithinHongKong(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= HK_BOUNDS.minLat &&
    lat <= HK_BOUNDS.maxLat &&
    lng >= HK_BOUNDS.minLng &&
    lng <= HK_BOUNDS.maxLng
  );
}

function setCache(key: string, entry: CacheEntry) {
  if (geocodeCache.size >= MAX_CACHE_SIZE) {
    const oldestKey = geocodeCache.keys().next().value;
    if (oldestKey) geocodeCache.delete(oldestKey);
  }
  geocodeCache.set(key, entry);
}

function getCache(key: string): CacheEntry | null {
  const entry = geocodeCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt !== null && Date.now() > entry.expiresAt) {
    geocodeCache.delete(key);
    return null;
  }
  return entry;
}

function lookupCachedGeocode(keysToCheck: string[]): CacheEntry | null {
  for (const key of keysToCheck) {
    if (!key) continue;
    const mem = getCache(key);
    if (mem) return mem;
  }

  const dbHit = getCachedGeocodeEntry(keysToCheck);
  if (dbHit) {
    const entry: CacheEntry = {
      lat: dbHit.lat,
      lng: dbHit.lng,
      provider: dbHit.provider,
      confidence: dbHit.confidence,
      formattedAddress: dbHit.formattedAddress,
      expiresAt: dbHit.expiresAt,
    };
    setCache(dbHit.cacheKey, entry);
    return entry;
  }

  return null;
}

const COARSE_MAPTILER_PLACE_TYPES = new Set([
  'continental_marine',
  'country',
  'timezone',
  'major_landform',
  'region',
  'subregion',
  'county',
  'joint_municipality',
  'municipality',
]);

async function fetchMapTilerWithRetry(url: string): Promise<globalThis.Response> {
  const res = await fetch(url);
  if (res.status === 429) {
    await new Promise((resolve) => setTimeout(resolve, 650));
    return fetch(url);
  }
  return res;
}

async function geocodeWithMapTiler(
  query: string,
  apiKey: string
): Promise<{
  ok: boolean;
  lat?: number;
  lng?: number;
  confidence?: string;
  formattedAddress?: string;
  quotaExceeded?: boolean;
  authError?: boolean;
  error?: string;
}> {
  const safeQuery = query.replace(/[;?#]+/g, ' ').replace(/\//g, ' ').replace(/\s+/g, ' ').trim();
  if (!safeQuery) {
    return { ok: false, error: 'Empty MapTiler query' };
  }

  const lang = /[\u4e00-\u9fff]/.test(safeQuery) ? 'zh-Hant,en' : 'en,zh-Hant';
  const bboxParam = `${HK_BOUNDS.minLng},${HK_BOUNDS.minLat},${HK_BOUNDS.maxLng},${HK_BOUNDS.maxLat}`;
  const url = `https://api.maptiler.com/geocoding/${encodeURIComponent(safeQuery)}.json?key=${encodeURIComponent(apiKey)}&country=hk&bbox=${bboxParam}&language=${lang}&limit=5`;

  const res = await fetchMapTilerWithRetry(url);

  if (res.status === 429) {
    return { ok: false, quotaExceeded: true, error: 'MapTiler rate/quota limit reached (429)' };
  }
  if (res.status === 401 || res.status === 403) {
    const bodyText = (await res.text().catch(() => '')).slice(0, 120);
    const hint = bodyText.toLowerCase().includes('origin') || bodyText.toLowerCase().includes('referer')
      ? 'Referer/Origin restricted'
      : 'Invalid or restricted API key';
    return { ok: false, authError: true, error: `MapTiler HTTP ${res.status} (${hint})` };
  }
  if (!res.ok) {
    return { ok: false, error: `MapTiler HTTP ${res.status}` };
  }

  const data = (await res.json()) as {
    features?: Array<{
      geometry?: { coordinates?: [number, number] };
      properties?: { place_name?: string; place_type?: string[] };
      place_type?: string[];
      relevance?: number;
      place_name?: string;
    }>;
  };

  const features = data.features || [];
  if (features.length === 0) {
    return { ok: false, error: 'No MapTiler match' };
  }

  let rejectedCoarse = false;
  let rejectedOutOfBounds = false;

  for (const feature of features) {
    const coords = feature?.geometry?.coordinates;
    if (!coords || coords.length < 2) continue;

    const [lng, lat] = coords;
    if (!isWithinHongKong(lat, lng)) {
      rejectedOutOfBounds = true;
      continue;
    }

    const placeTypes = feature?.place_type || feature?.properties?.place_type || [];
    if (placeTypes.length > 0 && placeTypes.every((t) => COARSE_MAPTILER_PLACE_TYPES.has(t))) {
      rejectedCoarse = true;
      continue;
    }

    const relevance = typeof feature?.relevance === 'number' ? feature.relevance : 0.8;
    return {
      ok: true,
      lat,
      lng,
      confidence: `${Math.round(relevance * 100)}% (${placeTypes[0] || 'point'})`,
      formattedAddress: feature?.place_name || feature?.properties?.place_name || safeQuery,
    };
  }

  if (rejectedCoarse) {
    return { ok: false, error: 'MapTiler match too coarse' };
  }
  if (rejectedOutOfBounds) {
    return { ok: false, error: 'Result outside Hong Kong bounds' };
  }
  return { ok: false, error: 'No MapTiler match' };
}

async function geocodeWithGoogleMaps(
  query: string,
  apiKey: string
): Promise<{ ok: boolean; lat?: number; lng?: number; confidence?: string; formattedAddress?: string; quotaExceeded?: boolean; error?: string }> {
  const v4Params = new URLSearchParams({
    regionCode: 'hk',
    languageCode: 'zh-HK',
    'locationBias.rectangle.low.latitude': HK_BOUNDS.minLat.toString(),
    'locationBias.rectangle.low.longitude': HK_BOUNDS.minLng.toString(),
    'locationBias.rectangle.high.latitude': HK_BOUNDS.maxLat.toString(),
    'locationBias.rectangle.high.longitude': HK_BOUNDS.maxLng.toString(),
  });

  const v4Url = `https://geocode.googleapis.com/v4/geocode/address/${encodeURIComponent(query)}?${v4Params.toString()}`;
  const v4Res = await fetch(v4Url, {
    method: 'GET',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
      'X-Goog-FieldMask': 'results.placeId,results.location,results.formattedAddress,results.granularity,results.postalAddress,results.types',
    },
  });

  if (v4Res.status === 429) {
    return { ok: false, quotaExceeded: true, error: 'Google Maps quota exceeded (429)' };
  }

  if (v4Res.ok) {
    const v4Data = (await v4Res.json()) as {
      results?: Array<{
        location?: { latitude?: number; longitude?: number };
        formattedAddress?: string;
        granularity?: string;
        types?: string[];
      }>;
    };

    const top = v4Data.results?.[0];
    const lat = top?.location?.latitude;
    const lng = top?.location?.longitude;
    if (typeof lat === 'number' && typeof lng === 'number' && isWithinHongKong(lat, lng)) {
      const types = top?.types || [];
      if (types.includes('country') || (types.includes('political') && top?.granularity === 'APPROXIMATE' && types.length === 1)) {
        return { ok: false, error: 'Google match too coarse' };
      }
      return {
        ok: true,
        lat,
        lng,
        confidence: top?.granularity || 'GEOCODED',
        formattedAddress: top?.formattedAddress || query,
      };
    }
    return { ok: false, error: 'No Google v4 match in HK' };
  }

  if (v4Res.status === 403 || v4Res.status === 404) {
    const v3Url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(query)}&components=country:HK&region=hk&language=zh-HK&key=${encodeURIComponent(apiKey)}`;
    const v3Res = await fetch(v3Url);
    if (v3Res.status === 429) {
      return { ok: false, quotaExceeded: true, error: 'Google Maps quota exceeded (429)' };
    }
    if (!v3Res.ok) {
      return { ok: false, error: `Google Maps HTTP ${v3Res.status}` };
    }
    const v3Data = (await v3Res.json()) as {
      status?: string;
      error_message?: string;
      results?: Array<{
        geometry?: { location?: { lat: number; lng: number }; location_type?: string };
        formatted_address?: string;
        types?: string[];
      }>;
    };

    if (v3Data.status === 'OVER_QUERY_LIMIT' || v3Data.status === 'RESOURCE_EXHAUSTED') {
      return { ok: false, quotaExceeded: true, error: v3Data.error_message || v3Data.status };
    }

    if (v3Data.status !== 'OK' || !v3Data.results?.length) {
      return { ok: false, error: v3Data.status || 'ZERO_RESULTS' };
    }

    const top = v3Data.results[0];
    const lat = top.geometry?.location?.lat;
    const lng = top.geometry?.location?.lng;
    if (typeof lat !== 'number' || typeof lng !== 'number' || !isWithinHongKong(lat, lng)) {
      return { ok: false, error: 'Result outside Hong Kong bounds' };
    }

    if (top.types?.includes('country') && top.geometry?.location_type === 'APPROXIMATE') {
      return { ok: false, error: 'Google match too coarse (country centroid)' };
    }

    return {
      ok: true,
      lat,
      lng,
      confidence: top.geometry?.location_type || 'GEOCODED',
      formattedAddress: top.formatted_address || query,
    };
  }

  return { ok: false, error: `Google Maps v4 HTTP ${v4Res.status}` };
}

async function resolveSingleAddress(
  item: GeocodeQueryInput,
  primaryProvider: ActiveProvider,
  enableFallback: boolean,
  keys: { maptiler?: string; google?: string }
): Promise<GeocodeResult> {
  const primaryQueries = buildHkAddressQueries(item.address, item.city, item.district, primaryProvider);
  if (primaryQueries.length === 0) {
    return {
      id: item.id,
      ok: false,
      lat: null,
      lng: null,
      provider: 'none',
      confidence: 'EMPTY',
      formattedAddress: '',
      error: 'Empty address',
    };
  }

  const providersToTry: ActiveProvider[] = [primaryProvider];
  if (enableFallback) {
    const secondary: ActiveProvider = primaryProvider === 'maptiler' ? 'google' : 'maptiler';
    if ((secondary === 'maptiler' && keys.maptiler) || (secondary === 'google' && keys.google)) {
      providersToTry.push(secondary);
    }
  }

  const buildingKey = normalizeHkBuildingCacheKey(item.address, item.city, item.district);
  const queriesByProvider = new Map<ActiveProvider, string[]>();
  const cacheKeysToCheck: string[] = [];

  if (buildingKey) {
    cacheKeysToCheck.push(`addr:manual:${buildingKey}`);
  }

  for (const provider of providersToTry) {
    const queries =
      provider === primaryProvider
        ? primaryQueries
        : buildHkAddressQueries(item.address, item.city, item.district, provider);
    queriesByProvider.set(provider, queries);

    if (buildingKey) {
      cacheKeysToCheck.push(`addr:${provider}:${buildingKey}`);
    }
    for (const q of queries) {
      cacheKeysToCheck.push(`q:${provider}:${q.toLowerCase()}`);
    }
  }

  const cachedHit = lookupCachedGeocode(cacheKeysToCheck);
  if (cachedHit) {
    return {
      id: item.id,
      ok: true,
      lat: cachedHit.lat,
      lng: cachedHit.lng,
      provider: cachedHit.provider,
      confidence: cachedHit.confidence,
      formattedAddress: cachedHit.formattedAddress,
      cached: true,
    };
  }

  const inFlightKey = `${primaryProvider}:${enableFallback ? '1' : '0'}:${buildingKey || primaryQueries[0].toLowerCase()}`;
  const existingInFlight = inFlightGeocode.get(inFlightKey);
  if (existingInFlight) {
    const shared = await existingInFlight;
    return {
      id: item.id,
      ...shared,
      cached: shared.ok ? true : shared.cached,
    };
  }

  const workPromise = (async (): Promise<Omit<GeocodeResult, 'id'>> => {
    let lastError = 'Address not found';
    let quotaExceeded = false;

    for (const provider of providersToTry) {
      const apiKey = provider === 'maptiler' ? keys.maptiler : keys.google;
      if (!apiKey) {
        lastError = `${provider === 'maptiler' ? 'MAPTILER_API_KEY' : 'GOOGLE_MAPS_API_KEY'} not configured`;
        continue;
      }

      const queries = queriesByProvider.get(provider) || [];

      for (const q of queries) {
        const queryCacheKey = `q:${provider}:${q.toLowerCase()}`;
        const perQueryHit = lookupCachedGeocode([
          ...(buildingKey ? [`addr:${provider}:${buildingKey}`] : []),
          queryCacheKey,
        ]);
        if (perQueryHit) {
          return {
            ok: true,
            lat: perQueryHit.lat,
            lng: perQueryHit.lng,
            provider: perQueryHit.provider,
            confidence: perQueryHit.confidence,
            formattedAddress: perQueryHit.formattedAddress,
            cached: true,
          };
        }

        const result =
          provider === 'maptiler'
            ? await geocodeWithMapTiler(q, apiKey)
            : await geocodeWithGoogleMaps(q, apiKey);

        if (result.quotaExceeded) {
          quotaExceeded = true;
          lastError = result.error || 'Quota exceeded';
          break;
        }

        if ('authError' in result && result.authError) {
          lastError = result.error || 'Authentication error';
          break;
        }

        if (result.ok && typeof result.lat === 'number' && typeof result.lng === 'number') {
          const expiresAt = provider === 'google' ? Date.now() + GOOGLE_TTL_MS : null;
          const entry: CacheEntry = {
            lat: result.lat,
            lng: result.lng,
            provider,
            confidence: result.confidence || 'GEOCODED',
            formattedAddress: result.formattedAddress || q,
            expiresAt,
          };

          const entriesToSave: Array<{
            cacheKey: string;
            provider: ActiveProvider;
            queryText: string;
            lat: number;
            lng: number;
            confidence: string;
            formattedAddress: string;
            expiresAt: number | null;
          }> = [];

          setCache(queryCacheKey, entry);
          entriesToSave.push({
            cacheKey: queryCacheKey,
            provider,
            queryText: q,
            lat: entry.lat,
            lng: entry.lng,
            confidence: entry.confidence,
            formattedAddress: entry.formattedAddress,
            expiresAt,
          });

          if (buildingKey) {
            const addrCacheKey = `addr:${provider}:${buildingKey}`;
            setCache(addrCacheKey, entry);
            entriesToSave.push({
              cacheKey: addrCacheKey,
              provider,
              queryText: item.address,
              lat: entry.lat,
              lng: entry.lng,
              confidence: entry.confidence,
              formattedAddress: entry.formattedAddress,
              expiresAt,
            });
          }

          saveGeocodeCacheEntries(entriesToSave);

          return {
            ok: true,
            lat: entry.lat,
            lng: entry.lng,
            provider,
            confidence: entry.confidence,
            formattedAddress: entry.formattedAddress,
            cached: false,
          };
        }

        lastError = result.error || lastError;
      }
    }

    return {
      ok: false,
      lat: null,
      lng: null,
      provider: 'none',
      confidence: 'FAILED',
      formattedAddress: primaryQueries[0] || item.address,
      quotaExceeded,
      error: lastError,
    };
  })();

  inFlightGeocode.set(inFlightKey, workPromise);
  try {
    const resolved = await workPromise;
    return { id: item.id, ...resolved };
  } finally {
    inFlightGeocode.delete(inFlightKey);
  }
}

async function runWithConcurrency<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let idx = 0;

  async function next() {
    while (idx < items.length) {
      const current = idx++;
      results[current] = await worker(items[current]);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => next());
  await Promise.all(workers);
  return results;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // SSE stream for multi-device synchronization
  app.get('/api/events', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    res.write(`event: connected\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`);
    sseClients.add(res);

    const heartbeat = setInterval(() => {
      try {
        res.write(': heartbeat\n\n');
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(res);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(res);
    });
  });

  // App settings (scanner sync window days + Excel import district/segment filter preferences)
  app.get('/api/settings', (_req: Request, res: Response) => {
    try {
      res.json({
        syncDays: getSyncDays(),
        importFilterPrefs: getImportFilterPrefs(),
      });
    } catch (err) {
      console.error('Get settings error:', err);
      res.status(500).json({ error: 'Failed to load settings' });
    }
  });

  app.put('/api/settings', (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as {
        syncDays?: unknown;
        importFilterPrefs?: {
          filterMode?: unknown;
          selectedDistricts?: unknown;
          selectedJtSegments?: unknown;
          districtSource?: unknown;
        };
      };

      let savedSyncDays = getSyncDays();
      if (body.syncDays !== undefined) {
        const parsed = typeof body.syncDays === 'number' ? body.syncDays : Number(body.syncDays);
        if (
          !Number.isFinite(parsed) ||
          !Number.isInteger(parsed) ||
          parsed < MIN_SYNC_DAYS ||
          parsed > MAX_SYNC_DAYS
        ) {
          res.status(400).json({
            error: `同步日數必須為 ${MIN_SYNC_DAYS} 至 ${MAX_SYNC_DAYS} 之間的整數`,
          });
          return;
        }
        savedSyncDays = setSyncDays(parsed);
      }

      let savedFilterPrefs = getImportFilterPrefs();
      if (body.importFilterPrefs && typeof body.importFilterPrefs === 'object') {
        savedFilterPrefs = setImportFilterPrefs(body.importFilterPrefs);
      }

      broadcastSse('settings_updated', {
        syncDays: savedSyncDays,
        importFilterPrefs: savedFilterPrefs,
        ts: Date.now(),
      });
      res.json({
        syncDays: savedSyncDays,
        importFilterPrefs: savedFilterPrefs,
      });
    } catch (err) {
      console.error('Update settings error:', err);
      res.status(500).json({ error: 'Failed to save settings' });
    }
  });

  // Recent sync endpoint for mobile/tablet scanner terminals (configurable days window)
  app.get('/api/sync/recent', (_req: Request, res: Response) => {
    try {
      purgeExpiredGoogleCoordinates();
      const payload = getRecentSyncData();
      res.json(payload);
    } catch (err) {
      console.error('Sync recent error:', err);
      res.status(500).json({ error: 'SQLite sync query failed' });
    }
  });

  // Dispatch Zones CRUD
  app.get('/api/zones', (_req: Request, res: Response) => {
    try {
      res.json({ zones: getAllDispatchZones() });
    } catch (err) {
      console.error('Get zones error:', err);
      res.status(500).json({ error: 'Failed to load dispatch zones' });
    }
  });

  app.post('/api/zones/preview-rematch', (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as {
        zones?: ZoneInput[];
        applyMode?: unknown;
        removeOldCodes?: unknown;
      };
      if (!Array.isArray(body.zones) || body.zones.length === 0) {
        res.status(400).json({ error: 'zones array required' });
        return;
      }

      purgeExpiredGoogleCoordinates();
      const applyMode: ZoneApplyMode = body.applyMode === 'merge' ? 'merge' : 'replace_all';
      const removeOldCodes = Array.isArray(body.removeOldCodes)
        ? body.removeOldCodes.map((c) => String(c || '').trim()).filter(Boolean)
        : [];

      const existingZones = getAllDispatchZones();
      const allParcels = getAllParcelsForZoneRematch();

      const preview = computeZoneRematchPreview({
        existingZones,
        uploadedZones: body.zones,
        allParcels,
        applyMode,
        removeOldCodes,
      });

      res.json({
        applyMode,
        finalZoneCount: preview.finalZones.length,
        keptExistingZones: preview.keptExistingZones,
        diff: preview.diff,
        overlapWarnings: preview.overlapWarnings,
        summary: preview.summary,
        transitions: preview.transitions,
        sampleChanges: preview.sampleChanges,
      });
    } catch (err) {
      console.error('Preview zone rematch error:', err);
      res.status(500).json({ error: '圖層差異試算失敗，請檢查 KML 幾何資料' });
    }
  });

  app.post('/api/zones/publish', (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as {
        zones?: ZoneInput[];
        applyMode?: unknown;
        removeOldCodes?: unknown;
      };
      if (!Array.isArray(body.zones) || body.zones.length === 0) {
        res.status(400).json({ error: 'zones array required' });
        return;
      }

      purgeExpiredGoogleCoordinates();
      const applyMode: ZoneApplyMode = body.applyMode === 'merge' ? 'merge' : 'replace_all';
      const removeOldCodes = Array.isArray(body.removeOldCodes)
        ? body.removeOldCodes.map((c) => String(c || '').trim()).filter(Boolean)
        : [];

      const existingZones = getAllDispatchZones();
      const allParcels = getAllParcelsForZoneRematch();

      const preview = computeZoneRematchPreview({
        existingZones,
        uploadedZones: body.zones,
        allParcels,
        applyMode,
        removeOldCodes,
      });

      const result = applyZonesAndRematchInDb(
        preview.finalZones.map((z) => ({
          id: z.id,
          code: z.code,
          name: z.name,
          description: z.description || '',
          sourceField: z.sourceField,
          color: z.color,
          bbox: z.bbox,
          polygons: z.polygons,
        })),
        preview.updates
      );

      broadcastSse('zones_updated', { count: result.zones.length, ts: Date.now() });
      if (result.updatedParcelCount > 0) {
        broadcastSse('parcels_updated', {
          count: result.updatedParcelCount,
          source: 'zone_rematch',
          ts: Date.now(),
        });
      }

      res.json({
        zones: result.zones,
        diff: preview.diff,
        summary: preview.summary,
        updatedParcelCount: result.updatedParcelCount,
      });
    } catch (err) {
      console.error('Publish zones with rematch error:', err);
      res.status(500).json({ error: '圖層發布與本地重算失敗，資料庫已自動回滾' });
    }
  });

  app.put('/api/zones', (req: Request, res: Response) => {
    try {
      const { zones } = req.body as { zones?: Omit<DbDispatchZone, 'updatedAt'>[] };
      if (!Array.isArray(zones)) {
        res.status(400).json({ error: 'zones array required' });
        return;
      }
      const saved = replaceAllDispatchZones(zones);
      broadcastSse('zones_updated', { count: saved.length, ts: Date.now() });
      res.json({ zones: saved });
    } catch (err) {
      console.error('Save zones error:', err);
      res.status(500).json({ error: 'Failed to save dispatch zones' });
    }
  });

  // Parcels queries & export
  app.get('/api/parcels', (req: Request, res: Response) => {
    try {
      const scope =
        req.query.scope === 'recent' || req.query.scope === '3d' ? 'recent' : 'all';
      const status = typeof req.query.status === 'string' ? req.query.status : 'ALL';
      const search = typeof req.query.search === 'string' ? req.query.search : '';
      const limit = Number(req.query.limit || 500);

      const parcels = queryParcels({ scope, status, search, limit });
      const stats = getParcelStats(scope);
      res.json({ parcels, stats, scope, syncDays: getSyncDays() });
    } catch (err) {
      console.error('Query parcels error:', err);
      res.status(500).json({ error: 'Failed to query parcels' });
    }
  });

  app.get('/api/parcels/export', (req: Request, res: Response) => {
    try {
      const scope =
        req.query.scope === 'recent' || req.query.scope === '3d' ? 'recent' : 'all';
      const status = typeof req.query.status === 'string' ? req.query.status : 'ALL';
      const search = typeof req.query.search === 'string' ? req.query.search : '';

      const parcels = exportParcels({ scope, status, search });
      res.json({ parcels, scope });
    } catch (err) {
      console.error('Export parcels error:', err);
      res.status(500).json({ error: 'Failed to export parcels' });
    }
  });

  app.post('/api/parcels/batch', (req: Request, res: Response) => {
    try {
      const { parcels } = req.body as { parcels?: DbParcel[] };
      if (!Array.isArray(parcels) || parcels.length === 0) {
        res.status(400).json({ error: 'parcels array required' });
        return;
      }
      const count = upsertParcels(parcels);
      broadcastSse('parcels_updated', { count, ts: Date.now() });
      res.json({ ok: true, count });
    } catch (err) {
      console.error('Batch upsert parcels error:', err);
      res.status(500).json({ error: 'Failed to save parcels batch' });
    }
  });

  app.patch('/api/parcels/:trackingNumber', (req: Request, res: Response) => {
    try {
      const trackingNumber = String(req.params.trackingNumber || '');
      const updated = updateParcelResolutionDb(trackingNumber, req.body);
      if (!updated) {
        res.status(404).json({ error: 'Parcel not found' });
        return;
      }
      broadcastSse('parcels_updated', { trackingNumber: updated.trackingNumber, ts: Date.now() });
      res.json({ parcel: updated });
    } catch (err) {
      console.error('Update parcel error:', err);
      res.status(500).json({ error: 'Failed to update parcel' });
    }
  });

  // Warehouse barcode scan endpoint (queries permanent SQLite table + records scan log)
  app.post('/api/scan', (req: Request, res: Response) => {
    try {
      const { trackingNumber, deviceLabel } = req.body as {
        trackingNumber?: string;
        deviceLabel?: string;
      };
      if (!trackingNumber || typeof trackingNumber !== 'string') {
        res.status(400).json({ error: 'trackingNumber is required' });
        return;
      }
      const result = scanParcelInDb(trackingNumber, deviceLabel || 'PDA-Camera');
      broadcastSse('scan_recorded', {
        log: result.log,
        parcel: result.parcel,
        ts: Date.now(),
      });
      res.json(result);
    } catch (err) {
      console.error('Scan parcel error:', err);
      res.status(500).json({ error: 'Failed to record parcel scan' });
    }
  });

  // Geocoding provider status & proxy
  app.get('/api/providers/status', (_req: Request, res: Response) => {
    const maptilerKey = process.env.MAPTILER_API_KEY;
    const googleKey = process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY;
    res.json({
      maptilerConfigured: Boolean(maptilerKey && !maptilerKey.startsWith('MY_')),
      googleConfigured: Boolean(googleKey && !googleKey.startsWith('MY_')),
    });
  });

  app.post('/api/geocode/batch', async (req: Request, res: Response) => {
    try {
      const { queries, primaryProvider, enableFallback } = req.body as {
        queries?: GeocodeQueryInput[];
        primaryProvider?: ActiveProvider;
        enableFallback?: boolean;
      };

      if (!Array.isArray(queries) || queries.length === 0) {
        res.status(400).json({ error: 'queries array is required' });
        return;
      }

      if (queries.length > 50) {
        res.status(400).json({ error: 'Maximum 50 queries per batch request' });
        return;
      }

      const provider: ActiveProvider = primaryProvider === 'google' ? 'google' : 'maptiler';
      const keys = {
        maptiler: process.env.MAPTILER_API_KEY && !process.env.MAPTILER_API_KEY.startsWith('MY_')
          ? process.env.MAPTILER_API_KEY
          : undefined,
        google:
          (process.env.GOOGLE_MAPS_API_KEY && !process.env.GOOGLE_MAPS_API_KEY.startsWith('MY_')
            ? process.env.GOOGLE_MAPS_API_KEY
            : undefined) ||
          (process.env.VITE_GOOGLE_MAPS_API_KEY && !process.env.VITE_GOOGLE_MAPS_API_KEY.startsWith('MY_')
            ? process.env.VITE_GOOGLE_MAPS_API_KEY
            : undefined),
      };

      const concurrency = provider === 'maptiler' ? 3 : 4;
      const results = await runWithConcurrency(queries, concurrency, (item) =>
        resolveSingleAddress(item, provider, Boolean(enableFallback), keys)
      );

      res.json({ results });
    } catch (error) {
      console.error('Geocode batch error:', error);
      res.status(500).json({ error: 'Internal geocoding proxy failure' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`HK SortHub local SQLite server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
