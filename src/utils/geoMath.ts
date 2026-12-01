import { BoundingBox, DispatchZone, LatLng, PolygonShape } from '../types/sortation';

export function computeBoundingBox(polygons: PolygonShape[]): BoundingBox {
  let minLat = Infinity;
  let minLng = Infinity;
  let maxLat = -Infinity;
  let maxLng = -Infinity;

  for (const poly of polygons) {
    for (const pt of poly.outer) {
      if (pt.lat < minLat) minLat = pt.lat;
      if (pt.lat > maxLat) maxLat = pt.lat;
      if (pt.lng < minLng) minLng = pt.lng;
      if (pt.lng > maxLng) maxLng = pt.lng;
    }
  }

  if (!Number.isFinite(minLat)) {
    return { minLat: 22.15, minLng: 113.82, maxLat: 22.57, maxLng: 114.44 };
  }

  return { minLat, minLng, maxLat, maxLng };
}

export function isPointInBoundingBox(lat: number, lng: number, bbox: BoundingBox): boolean {
  return lat >= bbox.minLat && lat <= bbox.maxLat && lng >= bbox.minLng && lng <= bbox.maxLng;
}

/**
 * Ray-casting algorithm for point-in-polygon ring check.
 */
export function isPointInRing(point: LatLng, ring: LatLng[]): boolean {
  if (ring.length < 3) return false;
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

export function isPointInPolygonShape(point: LatLng, shape: PolygonShape): boolean {
  if (!isPointInRing(point, shape.outer)) return false;
  if (shape.holes && shape.holes.length > 0) {
    for (const hole of shape.holes) {
      if (isPointInRing(point, hole.points)) return false;
    }
  }
  return true;
}

export function findMatchingDispatchZone(
  lat: number,
  lng: number,
  zones: DispatchZone[]
): DispatchZone | null {
  const pt: LatLng = { lat, lng };
  for (const zone of zones) {
    if (!isPointInBoundingBox(lat, lng, zone.bbox)) continue;
    for (const shape of zone.polygons) {
      if (isPointInPolygonShape(pt, shape)) {
        return zone;
      }
    }
  }
  return null;
}

export function normalizeTrackingNumber(raw: string): string {
  return (raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '');
}

export function cleanHkAddressClient(rawAddress: string): string {
  return (rawAddress || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[，、；]+/g, ', ')
    .replace(/\s+/g, ' ')
    .replace(/(香港特别行政区|香港特別行政區)/g, '香港')
    .replace(/(香港\s*){2,}/g, '香港')
    .replace(/((九龙|九龍|新界|香港岛|香港島)\s*){2,}/g, '$2')
    .trim()
    .slice(0, 300);
}
