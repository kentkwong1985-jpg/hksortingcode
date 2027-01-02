export type GeocodeProvider = 'maptiler' | 'google' | 'manual' | 'none';

export type ActiveGeocodeEngine = 'maptiler' | 'google';

export type ParcelStatus =
  | 'MATCHED'
  | 'EXCEPTION_GEOCODE'
  | 'EXCEPTION_OUT_OF_ZONE'
  | 'MANUAL_RESOLVED';

export type ScanResultStatus = 'SUCCESS' | 'DUPLICATE' | 'EXCEPTION' | 'NOT_FOUND';

export type DataScope = 'recent' | 'all';

export type CarrierType = 'jt' | 'deppon' | 'generic';

export type ImportFilterMode = 'district' | 'jt_segment';

export type DistrictSourceMode = 'smart' | 'declared';

export interface ImportFilterPreferences {
  filterMode: ImportFilterMode;
  selectedDistricts: string[];
  selectedJtSegments: string[];
  districtSource: DistrictSourceMode;
  hasSavedPrefs?: boolean;
}

export interface AppSettings {
  syncDays: number;
  importFilterPrefs?: ImportFilterPreferences;
}

export interface LatLng {
  lat: number;
  lng: number;
}

export interface PolygonShape {
  outer: LatLng[];
  holes: Array<{ points: LatLng[] }>;
  description?: string;
}

export interface BoundingBox {
  minLat: number;
  minLng: number;
  maxLat: number;
  maxLng: number;
}

export interface DispatchZone {
  id: string;
  code: string;
  name: string;
  description?: string;
  sourceField: string;
  color: string;
  bbox: BoundingBox;
  polygons: PolygonShape[];
  updatedAt?: number;
}

export interface ParsedKmlFeature {
  id: string;
  name: string;
  description: string;
  properties: Record<string, string>;
  polygons: PolygonShape[];
  bbox: BoundingBox;
}

export interface ParcelRecord {
  trackingNumber: string;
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
  scanCount: number;
  scannedAt?: number | null;
  carrier?: CarrierType;
  jtSegmentCode?: string;
  jtThreeSegmentCode?: string;
  createdAt?: number;
  updatedAt?: number;
}

export interface ParcelStats {
  total: number;
  matched: number;
  exceptions: number;
  scanned: number;
}

export interface ScanLogRecord {
  id?: string;
  trackingNumber: string;
  dispatchCode: string;
  resultStatus: ScanResultStatus;
  deviceLabel: string;
  timestamp?: number;
}

export interface RawExcelParcelRow {
  trackingNumber: string;
  carrier: CarrierType;
  city: string;
  district: string;
  declaredDistrict: string;
  declaredCity: string;
  parsedDistrict: string;
  parsedCity: string;
  districtMismatch: boolean;
  isShortAddress: boolean;
  strippedPii: boolean;
  jtSegmentCode: string;
  jtThreeSegmentCode: string;
  jtLetter: string;
  weightKg: number | null;
  rawAddress: string;
  cleanedAddress: string;
}

export interface GeocodeBatchItemResponse {
  id: string;
  ok: boolean;
  lat: number | null;
  lng: number | null;
  provider: GeocodeProvider;
  confidence: string;
  formattedAddress: string;
  cached?: boolean;
  quotaExceeded?: boolean;
  error?: string;
}

export interface ProviderStatus {
  maptilerConfigured: boolean;
  googleConfigured: boolean;
}

export type ZoneApplyMode = 'replace_all' | 'merge';

export interface ZoneDiffSummary {
  addedCodes: string[];
  removedCodes: string[];
  modifiedCodes: string[];
  descChangedCodes: string[];
  unchangedCount: number;
}

export interface ZoneOverlapWarning {
  uploadedCode: string;
  existingCode: string;
}

export interface ZoneTransitionGroup {
  fromCode: string;
  toCode: string;
  fromStatus: ParcelStatus;
  toStatus: ParcelStatus;
  changeType: 'code_change' | 'to_out_of_zone' | 'from_out_of_zone';
  count: number;
}

export interface ZoneRematchSample {
  trackingNumber: string;
  cleanedAddress: string;
  fromCode: string;
  toCode: string;
  fromStatus: ParcelStatus;
  toStatus: ParcelStatus;
  changeType: 'code_change' | 'to_out_of_zone' | 'from_out_of_zone' | 'desc_only';
  wasManualResolved: boolean;
  scanCount: number;
}

export interface ZoneRematchSummary {
  willChangeCodeCount: number;
  willBecomeOutOfZoneCount: number;
  willRecoverFromOutOfZoneCount: number;
  willUpdateDescOnlyCount: number;
  skippedNoCoordsCount: number;
  skippedNoCoordsAffectedZoneCount: number;
  skippedNoCoordsGeocodeFailCount: number;
  affectedManualResolvedCount: number;
  affectedScannedCount: number;
  totalActionableCount: number;
}

export interface ZoneRematchPreviewResponse {
  applyMode: ZoneApplyMode;
  finalZoneCount: number;
  keptExistingZones: Array<{ code: string; name: string }>;
  diff: ZoneDiffSummary;
  overlapWarnings: ZoneOverlapWarning[];
  summary: ZoneRematchSummary;
  transitions: ZoneTransitionGroup[];
  sampleChanges: ZoneRematchSample[];
}

export interface ZonePublishResponse {
  zones: DispatchZone[];
  diff: ZoneDiffSummary;
  summary: ZoneRematchSummary;
  updatedParcelCount: number;
}

