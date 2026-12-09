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

export interface MatchedZoneDetail {
  zone: DispatchZone;
  polygon: PolygonShape;
  description: string;
}

export function findMatchingDispatchZoneDetail(
  lat: number,
  lng: number,
  zones: DispatchZone[]
): MatchedZoneDetail | null {
  const pt: LatLng = { lat, lng };
  for (const zone of zones) {
    if (!isPointInBoundingBox(lat, lng, zone.bbox)) continue;
    for (const shape of zone.polygons) {
      if (isPointInPolygonShape(pt, shape)) {
        return {
          zone,
          polygon: shape,
          description: (shape.description || zone.description || '').trim(),
        };
      }
    }
  }
  return null;
}

export function findMatchingDispatchZone(
  lat: number,
  lng: number,
  zones: DispatchZone[]
): DispatchZone | null {
  return findMatchingDispatchZoneDetail(lat, lng, zones)?.zone || null;
}

export function normalizeTrackingNumber(raw: string): string {
  return (raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '');
}

export function extractHkCityAndDistrict(rawAddress: string): {
  city: string;
  district: string;
} {
  const text = (rawAddress || '').replace(/\s+/g, ' ').trim();
  if (!text) return { city: '', district: '' };

  const districtMatches: Array<{ pattern: RegExp; label: string; defaultCity: string }> = [
    { pattern: /(元朗[区區]|Yuen\s*Long)/i, label: '元朗區', defaultCity: '新界' },
    { pattern: /(屯[门門][区區]|Tuen\s*Mun)/i, label: '屯門區', defaultCity: '新界' },
    { pattern: /(油尖旺[区區]|Yau\s*Tsim\s*Mong)/i, label: '油尖旺區', defaultCity: '九龍' },
    { pattern: /(深水埗[区區]|Sham\s*Shui\s*Po)/i, label: '深水埗區', defaultCity: '九龍' },
    { pattern: /(九[龙龍]城[区區]|Kowloon\s*City)/i, label: '九龍城區', defaultCity: '九龍' },
    { pattern: /([黄黃]大仙[区區]|Wong\s*Tai\s*Sin)/i, label: '黃大仙區', defaultCity: '九龍' },
    { pattern: /([观觀]塘[区區]|Kwun\s*Tong)/i, label: '觀塘區', defaultCity: '九龍' },
    { pattern: /(荃[湾灣][区區]|Tsuen\s*Wan)/i, label: '荃灣區', defaultCity: '新界' },
    { pattern: /(北[区區]|North\s*District)/i, label: '北區', defaultCity: '新界' },
    { pattern: /(大埔[区區]|Tai\s*Po)/i, label: '大埔區', defaultCity: '新界' },
    { pattern: /(西[贡貢][区區]|Sai\s*Kung)/i, label: '西貢區', defaultCity: '新界' },
    { pattern: /(沙田[区區]|Sha\s*Tin)/i, label: '沙田區', defaultCity: '新界' },
    { pattern: /(葵青[区區]|Kwai\s*Tsing)/i, label: '葵青區', defaultCity: '新界' },
    { pattern: /([离離][岛島][区區]|Islands)/i, label: '離島區', defaultCity: '新界' },
    { pattern: /(中西[区區]|Central\s*and\s*Western)/i, label: '中西區', defaultCity: '香港島' },
    { pattern: /([湾灣]仔[区區]|Wan\s*Chai)/i, label: '灣仔區', defaultCity: '香港島' },
    { pattern: /([东東][区區]|Eastern)/i, label: '東區', defaultCity: '香港島' },
    { pattern: /(南[区區]|Southern)/i, label: '南區', defaultCity: '香港島' },
  ];

  let district = '';
  let city = '';

  for (const d of districtMatches) {
    if (d.pattern.test(text)) {
      district = d.label;
      city = d.defaultCity;
      break;
    }
  }

  if (!city) {
    if (/(新界|\bN\.?T\.?\b|New\s*Territories)/i.test(text)) city = '新界';
    else if (/(九[龙龍]|Kowloon)/i.test(text)) city = '九龍';
    else if (/(香港[岛島]|港[岛島]|Hong\s*Kong\s*Island)/i.test(text)) city = '香港島';
  }

  return { city, district };
}

export function cleanHkAddressClient(rawAddress: string): string {
  return (rawAddress || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[，、；]+/g, ', ')
    .replace(/\bHong\s*kong\b/gi, 'Hong Kong')
    .replace(/\s+/g, ' ')
    .replace(/(香港特别行政区|香港特別行政區)/g, '香港')
    .replace(/(香港\s*){2,}/g, '香港')
    .replace(/((九龙|九龍|新界|香港岛|香港島)\s*){2,}/g, '$2 ')
    .replace(/(新界|九龙|九龍|香港岛|香港島)\s*([\u4e00-\u9fff]{1,4}[区區])\s*\1\s*\2/g, '$1 $2')
    .replace(/(([\u4e00-\u9fff]{2,4}[区區])\s*)\1+/g, '$1')
    .replace(/[。．.\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}
