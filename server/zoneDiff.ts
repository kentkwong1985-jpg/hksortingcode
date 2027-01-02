import type { DbDispatchZone, DbParcel } from './db.ts';

export type ZoneApplyMode = 'replace_all' | 'merge';

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface ZoneInput {
  id: string;
  code: string;
  name: string;
  description?: string;
  sourceField: string;
  color: string;
  bbox: { minLat: number; minLng: number; maxLat: number; maxLng: number };
  polygons: Array<{
    outer: LatLngPoint[];
    holes: Array<{ points: LatLngPoint[] }>;
    description?: string;
  }>;
}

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
  fromStatus: DbParcel['status'];
  toStatus: DbParcel['status'];
  changeType: 'code_change' | 'to_out_of_zone' | 'from_out_of_zone';
  count: number;
}

export interface ZoneRematchSample {
  trackingNumber: string;
  cleanedAddress: string;
  fromCode: string;
  toCode: string;
  fromStatus: DbParcel['status'];
  toStatus: DbParcel['status'];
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

export interface ParcelRematchUpdate {
  trackingNumber: string;
  dispatchCode: string;
  zoneName: string;
  zoneDescription: string;
  status: DbParcel['status'];
}

export function isPointInBoundingBox(
  lat: number,
  lng: number,
  bbox: { minLat: number; minLng: number; maxLat: number; maxLng: number }
): boolean {
  return lat >= bbox.minLat && lat <= bbox.maxLat && lng >= bbox.minLng && lng <= bbox.maxLng;
}

export function isPointInRing(point: LatLngPoint, ring: LatLngPoint[]): boolean {
  if (!Array.isArray(ring) || ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].lng;
    const yi = ring[i].lat;
    const xj = ring[j].lng;
    const yj = ring[j].lat;
    const intersect =
      yi > point.lat !== yj > point.lat &&
      point.lng < ((xj - xi) * (point.lat - yi)) / (yj - yi + 1e-15) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function isPointInPolygonShape(
  point: LatLngPoint,
  shape: { outer: LatLngPoint[]; holes?: Array<{ points: LatLngPoint[] }> }
): boolean {
  if (!isPointInRing(point, shape.outer)) return false;
  if (shape.holes && shape.holes.length > 0) {
    for (const hole of shape.holes) {
      if (isPointInRing(point, hole.points)) return false;
    }
  }
  return true;
}

export function findMatchingZoneDetail(
  lat: number,
  lng: number,
  zones: ZoneInput[]
): { zone: ZoneInput; description: string } | null {
  const pt: LatLngPoint = { lat, lng };
  for (const zone of zones) {
    if (!isPointInBoundingBox(lat, lng, zone.bbox)) continue;
    for (const shape of zone.polygons) {
      if (isPointInPolygonShape(pt, shape)) {
        return {
          zone,
          description: (shape.description || zone.description || '').trim(),
        };
      }
    }
  }
  return null;
}

function bboxesOverlap(
  a: { minLat: number; minLng: number; maxLat: number; maxLng: number },
  b: { minLat: number; minLng: number; maxLat: number; maxLng: number }
): boolean {
  return !(
    a.maxLat < b.minLat ||
    a.minLat > b.maxLat ||
    a.maxLng < b.minLng ||
    a.minLng > b.maxLng
  );
}

function canonicalRingString(points: LatLngPoint[]): string {
  if (!Array.isArray(points) || points.length === 0) return '';
  const rounded = points.map((p) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`);
  if (rounded.length > 1 && rounded[0] === rounded[rounded.length - 1]) {
    rounded.pop();
  }
  const n = rounded.length;
  if (n === 0) return '';

  const rotateToMin = (arr: string[]) => {
    let minIdx = 0;
    for (let i = 1; i < arr.length; i++) {
      if (arr[i] < arr[minIdx]) minIdx = i;
    }
    return [...arr.slice(minIdx), ...arr.slice(0, minIdx)].join(';');
  };

  const fwd = rotateToMin(rounded);
  const rev = rotateToMin([...rounded].reverse());
  return fwd < rev ? fwd : rev;
}

function buildGeometrySignature(zones: ZoneInput[]): string {
  const polySigs: string[] = [];
  for (const z of zones) {
    for (const poly of z.polygons || []) {
      const outer = canonicalRingString(poly.outer);
      const holes = (poly.holes || [])
        .map((h) => canonicalRingString(h.points))
        .filter(Boolean)
        .sort()
        .join('|');
      polySigs.push(`${outer}#${holes}`);
    }
  }
  polySigs.sort();
  return polySigs.join('||');
}

function buildDescriptionSignature(zones: ZoneInput[]): string {
  const descs = zones.map((z) => {
    const polyDescs = (z.polygons || [])
      .map((p) => (p.description || '').trim())
      .filter(Boolean)
      .sort()
      .join('|');
    return `${(z.description || '').trim()}::${polyDescs}`;
  });
  descs.sort();
  return descs.join(';;');
}

function groupByCode(zones: ZoneInput[]): Map<string, ZoneInput[]> {
  const map = new Map<string, ZoneInput[]>();
  for (const z of zones) {
    const code = z.code.trim();
    if (!code) continue;
    const list = map.get(code) || [];
    list.push(z);
    map.set(code, list);
  }
  return map;
}

function polygonShapesOverlap(
  a: { outer: LatLngPoint[]; holes?: Array<{ points: LatLngPoint[] }> },
  b: { outer: LatLngPoint[]; holes?: Array<{ points: LatLngPoint[] }> }
): boolean {
  if (!a.outer?.length || !b.outer?.length) return false;
  // Check vertices of A inside B
  for (const pt of a.outer) {
    if (isPointInPolygonShape(pt, b)) return true;
  }
  // Check vertices of B inside A
  for (const pt of b.outer) {
    if (isPointInPolygonShape(pt, a)) return true;
  }
  // Check centroids
  const centroidA: LatLngPoint = {
    lat: a.outer.reduce((s, p) => s + p.lat, 0) / a.outer.length,
    lng: a.outer.reduce((s, p) => s + p.lng, 0) / a.outer.length,
  };
  if (isPointInPolygonShape(centroidA, a) && isPointInPolygonShape(centroidA, b)) {
    return true;
  }
  const centroidB: LatLngPoint = {
    lat: b.outer.reduce((s, p) => s + p.lat, 0) / b.outer.length,
    lng: b.outer.reduce((s, p) => s + p.lng, 0) / b.outer.length,
  };
  if (isPointInPolygonShape(centroidB, b) && isPointInPolygonShape(centroidB, a)) {
    return true;
  }
  return false;
}

export function normalizeZoneInput(raw: ZoneInput): ZoneInput {
  let minLat = Infinity;
  let minLng = Infinity;
  let maxLat = -Infinity;
  let maxLng = -Infinity;
  for (const p of raw.polygons || []) {
    for (const pt of p.outer || []) {
      if (pt.lat < minLat) minLat = pt.lat;
      if (pt.lat > maxLat) maxLat = pt.lat;
      if (pt.lng < minLng) minLng = pt.lng;
      if (pt.lng > maxLng) maxLng = pt.lng;
    }
  }
  const bbox = Number.isFinite(minLat)
    ? { minLat, minLng, maxLat, maxLng }
    : raw.bbox || { minLat: 22.15, minLng: 113.82, maxLat: 22.57, maxLng: 114.44 };

  return {
    id: String(raw.id || `zone_${raw.code}`).slice(0, 128),
    code: String(raw.code || '').trim().slice(0, 64),
    name: String(raw.name || raw.code || '').trim().slice(0, 120),
    description: String(raw.description || '').trim().slice(0, 500),
    sourceField: String(raw.sourceField || 'name').trim().slice(0, 64),
    color: /^#[0-9a-fA-F]{6}$/.test(raw.color) ? raw.color : '#2563EB',
    bbox,
    polygons: (raw.polygons || []).slice(0, 50),
  };
}

export function buildFinalZoneSet(
  existingZones: DbDispatchZone[],
  uploadedZones: ZoneInput[],
  applyMode: ZoneApplyMode,
  removeOldCodes: string[] = []
): { finalZones: ZoneInput[]; keptExistingZones: DbDispatchZone[] } {
  const cleanUploaded = uploadedZones.map(normalizeZoneInput).filter((z) => z.code.length > 0);
  if (applyMode === 'replace_all') {
    return { finalZones: cleanUploaded, keptExistingZones: [] };
  }

  const uploadedCodeSet = new Set(cleanUploaded.map((z) => z.code));
  const removeSet = new Set(removeOldCodes.map((c) => c.trim()).filter(Boolean));
  const keptExistingZones = existingZones.filter(
    (z) => !uploadedCodeSet.has(z.code) && !removeSet.has(z.code)
  );

  // Place newly uploaded zones first so updated polygons take priority if boundaries slightly touch
  const finalZones: ZoneInput[] = [...cleanUploaded, ...keptExistingZones];
  return { finalZones, keptExistingZones };
}

export function computeZoneDiff(
  existingZones: DbDispatchZone[],
  finalZones: ZoneInput[]
): ZoneDiffSummary {
  const oldGroups = groupByCode(existingZones);
  const newGroups = groupByCode(finalZones);

  const addedCodes: string[] = [];
  const removedCodes: string[] = [];
  const modifiedCodes: string[] = [];
  const descChangedCodes: string[] = [];
  let unchangedCount = 0;

  for (const code of oldGroups.keys()) {
    if (!newGroups.has(code)) {
      removedCodes.push(code);
    }
  }

  for (const [code, newList] of newGroups.entries()) {
    const oldList = oldGroups.get(code);
    if (!oldList) {
      addedCodes.push(code);
      continue;
    }
    const oldGeom = buildGeometrySignature(oldList);
    const newGeom = buildGeometrySignature(newList);
    if (oldGeom !== newGeom) {
      modifiedCodes.push(code);
      continue;
    }
    const oldDesc = buildDescriptionSignature(oldList);
    const newDesc = buildDescriptionSignature(newList);
    if (oldDesc !== newDesc) {
      descChangedCodes.push(code);
    } else {
      unchangedCount++;
    }
  }

  addedCodes.sort();
  removedCodes.sort();
  modifiedCodes.sort();
  descChangedCodes.sort();

  return {
    addedCodes,
    removedCodes,
    modifiedCodes,
    descChangedCodes,
    unchangedCount,
  };
}

export function detectMergeOverlapWarnings(
  keptExistingZones: DbDispatchZone[],
  uploadedZones: ZoneInput[]
): ZoneOverlapWarning[] {
  const warnings: ZoneOverlapWarning[] = [];
  const seenPairs = new Set<string>();

  for (const u of uploadedZones) {
    for (const k of keptExistingZones) {
      if (u.code === k.code) continue;
      if (!bboxesOverlap(u.bbox, k.bbox)) continue;
      const key = `${u.code}::${k.code}`;
      if (seenPairs.has(key)) continue;

      let overlaps = false;
      for (const up of u.polygons || []) {
        for (const kp of k.polygons || []) {
          if (polygonShapesOverlap(up, kp)) {
            overlaps = true;
            break;
          }
        }
        if (overlaps) break;
      }

      if (overlaps) {
        seenPairs.add(key);
        warnings.push({ uploadedCode: u.code, existingCode: k.code });
      }
    }
  }

  return warnings;
}

export function computeZoneRematchPreview(params: {
  existingZones: DbDispatchZone[];
  uploadedZones: ZoneInput[];
  allParcels: DbParcel[];
  applyMode: ZoneApplyMode;
  removeOldCodes?: string[];
}): {
  finalZones: ZoneInput[];
  keptExistingZones: Array<{ code: string; name: string }>;
  diff: ZoneDiffSummary;
  overlapWarnings: ZoneOverlapWarning[];
  summary: ZoneRematchSummary;
  transitions: ZoneTransitionGroup[];
  sampleChanges: ZoneRematchSample[];
  updates: ParcelRematchUpdate[];
} {
  const { existingZones, uploadedZones, allParcels, applyMode, removeOldCodes = [] } = params;
  const { finalZones, keptExistingZones } = buildFinalZoneSet(
    existingZones,
    uploadedZones,
    applyMode,
    removeOldCodes
  );

  const diff = computeZoneDiff(existingZones, finalZones);
  const overlapWarnings =
    applyMode === 'merge'
      ? detectMergeOverlapWarnings(keptExistingZones, uploadedZones.map(normalizeZoneInput))
      : [];

  const removedSet = new Set(diff.removedCodes);
  const modifiedSet = new Set(diff.modifiedCodes);
  const descChangedSet = new Set(diff.descChangedCodes);
  const spatialChangeCodeSet = new Set([...diff.addedCodes, ...diff.modifiedCodes]);

  const changedBboxes = finalZones
    .filter((z) => spatialChangeCodeSet.has(z.code))
    .map((z) => z.bbox);

  // Also include old bboxes of modified/removed zones in case a parcel currently sits inside them with wrong/empty code
  const hasAnySpatialChange =
    diff.addedCodes.length > 0 ||
    diff.removedCodes.length > 0 ||
    diff.modifiedCodes.length > 0;

  let willChangeCodeCount = 0;
  let willBecomeOutOfZoneCount = 0;
  let willRecoverFromOutOfZoneCount = 0;
  let willUpdateDescOnlyCount = 0;
  let skippedNoCoordsAffectedZoneCount = 0;
  let skippedNoCoordsGeocodeFailCount = 0;
  let affectedManualResolvedCount = 0;
  let affectedScannedCount = 0;

  const transitionMap = new Map<string, ZoneTransitionGroup>();
  const sampleCandidates: ZoneRematchSample[] = [];
  const updates: ParcelRematchUpdate[] = [];

  for (const parcel of allParcels) {
    const hasCoords =
      typeof parcel.lat === 'number' &&
      Number.isFinite(parcel.lat) &&
      typeof parcel.lng === 'number' &&
      Number.isFinite(parcel.lng);

    const inRemovedOrModifiedCode =
      Boolean(parcel.dispatchCode) &&
      (removedSet.has(parcel.dispatchCode) || modifiedSet.has(parcel.dispatchCode));
    const inDescChangedCode =
      Boolean(parcel.dispatchCode) && descChangedSet.has(parcel.dispatchCode);

    if (!hasCoords) {
      if (inRemovedOrModifiedCode || inDescChangedCode) {
        skippedNoCoordsAffectedZoneCount++;
      } else if (hasAnySpatialChange && parcel.status === 'EXCEPTION_GEOCODE') {
        skippedNoCoordsGeocodeFailCount++;
      }
      continue;
    }

    const lat = parcel.lat as number;
    const lng = parcel.lng as number;
    const inChangedBbox =
      changedBboxes.length > 0 && changedBboxes.some((b) => isPointInBoundingBox(lat, lng, b));

    if (!inRemovedOrModifiedCode && !inDescChangedCode && !inChangedBbox) {
      continue;
    }

    const matched = findMatchingZoneDetail(lat, lng, finalZones);
    const nextCode = matched ? matched.zone.code : '';
    const nextZoneName = matched ? matched.zone.name : '';
    const nextDesc = matched ? matched.description : '';
    const nextStatus: DbParcel['status'] = matched ? 'MATCHED' : 'EXCEPTION_OUT_OF_ZONE';

    const codeChanged = nextCode !== parcel.dispatchCode;
    const descChanged = nextDesc !== (parcel.zoneDescription || '');
    const zoneNameChanged = nextZoneName !== (parcel.zoneName || '');

    if (!codeChanged && !descChanged && !zoneNameChanged) {
      continue;
    }

    // If only description/name changed and code stayed identical
    if (!codeChanged) {
      // Keep MANUAL_RESOLVED status intact when the new layer still agrees with the same code
      const preservedStatus: DbParcel['status'] =
        parcel.status === 'MANUAL_RESOLVED' ? 'MANUAL_RESOLVED' : nextStatus;

      willUpdateDescOnlyCount++;
      updates.push({
        trackingNumber: parcel.trackingNumber,
        dispatchCode: parcel.dispatchCode,
        zoneName: nextZoneName,
        zoneDescription: nextDesc,
        status: preservedStatus,
      });

      sampleCandidates.push({
        trackingNumber: parcel.trackingNumber,
        cleanedAddress: parcel.cleanedAddress,
        fromCode: parcel.dispatchCode || '無代碼',
        toCode: nextCode || '區外異常',
        fromStatus: parcel.status,
        toStatus: preservedStatus,
        changeType: 'desc_only',
        wasManualResolved: parcel.status === 'MANUAL_RESOLVED',
        scanCount: parcel.scanCount,
      });
      continue;
    }

    // Real dispatch code change (including split, move, recover from out-of-zone, or become out-of-zone)
    let changeType: ZoneTransitionGroup['changeType'] = 'code_change';
    if (!parcel.dispatchCode && nextCode) {
      changeType = 'from_out_of_zone';
      willRecoverFromOutOfZoneCount++;
    } else if (parcel.dispatchCode && !nextCode) {
      changeType = 'to_out_of_zone';
      willBecomeOutOfZoneCount++;
    }
    willChangeCodeCount++;

    if (parcel.status === 'MANUAL_RESOLVED') {
      affectedManualResolvedCount++;
    }
    if (parcel.scanCount > 0) {
      affectedScannedCount++;
    }

    const fromLabel = parcel.dispatchCode || '區外異常';
    const toLabel = nextCode || '區外異常';
    const tKey = `${fromLabel}>>>${toLabel}>>>${changeType}`;
    const existingGroup = transitionMap.get(tKey);
    if (existingGroup) {
      existingGroup.count++;
    } else {
      transitionMap.set(tKey, {
        fromCode: fromLabel,
        toCode: toLabel,
        fromStatus: parcel.status,
        toStatus: nextStatus,
        changeType,
        count: 1,
      });
    }

    updates.push({
      trackingNumber: parcel.trackingNumber,
      dispatchCode: nextCode,
      zoneName: nextZoneName,
      zoneDescription: nextDesc,
      status: nextStatus,
    });

    sampleCandidates.push({
      trackingNumber: parcel.trackingNumber,
      cleanedAddress: parcel.cleanedAddress,
      fromCode: fromLabel,
      toCode: toLabel,
      fromStatus: parcel.status,
      toStatus: nextStatus,
      changeType,
      wasManualResolved: parcel.status === 'MANUAL_RESOLVED',
      scanCount: parcel.scanCount,
    });
  }

  const transitions = Array.from(transitionMap.values()).sort((a, b) => b.count - a.count);

  const priorityRank = (s: ZoneRematchSample) => {
    if (s.changeType === 'to_out_of_zone') return 0;
    if (s.wasManualResolved && s.changeType !== 'desc_only') return 1;
    if (s.changeType === 'code_change') return 2;
    if (s.changeType === 'from_out_of_zone') return 3;
    return 4;
  };
  sampleCandidates.sort((a, b) => priorityRank(a) - priorityRank(b));

  const skippedNoCoordsCount =
    skippedNoCoordsAffectedZoneCount + skippedNoCoordsGeocodeFailCount;

  return {
    finalZones,
    keptExistingZones: keptExistingZones
      .map((z) => ({ code: z.code, name: z.name }))
      .sort((a, b) => a.code.localeCompare(b.code)),
    diff,
    overlapWarnings,
    summary: {
      willChangeCodeCount,
      willBecomeOutOfZoneCount,
      willRecoverFromOutOfZoneCount,
      willUpdateDescOnlyCount,
      skippedNoCoordsCount,
      skippedNoCoordsAffectedZoneCount,
      skippedNoCoordsGeocodeFailCount,
      affectedManualResolvedCount,
      affectedScannedCount,
      totalActionableCount: updates.length,
    },
    transitions,
    sampleChanges: sampleCandidates.slice(0, 60),
    updates,
  };
}
