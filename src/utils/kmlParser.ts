import JSZip from 'jszip';
import { DispatchZone, LatLng, ParsedKmlFeature, PolygonShape } from '../types/sortation';
import { computeBoundingBox } from './geoMath';

const ZONE_PALETTE = [
  '#2563EB',
  '#0D9488',
  '#D97706',
  '#7C3AED',
  '#DB2777',
  '#059669',
  '#DC2626',
  '#4F46E5',
  '#0284C7',
  '#EA580C',
  '#65A30D',
  '#9333EA',
];

function parseCoordinatesText(raw: string): LatLng[] {
  const points: LatLng[] = [];
  const tokens = raw.trim().split(/\s+/);
  for (const token of tokens) {
    const parts = token.split(',');
    if (parts.length < 2) continue;
    const lng = Number(parts[0]);
    const lat = Number(parts[1]);
    if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      points.push({ lat, lng });
    }
  }
  return points;
}

function getDirectElementsByTag(el: Element, localName: string): Element[] {
  const matches: Element[] = [];
  const children = el.getElementsByTagName('*');
  for (let i = 0; i < children.length; i++) {
    if (children[i].localName === localName) {
      matches.push(children[i]);
    }
  }
  return matches;
}

function parsePolygonElement(polyEl: Element): PolygonShape | null {
  const outerBoundaries = getDirectElementsByTag(polyEl, 'outerBoundaryIs');
  if (outerBoundaries.length === 0) return null;

  const outerCoordsEls = getDirectElementsByTag(outerBoundaries[0], 'coordinates');
  if (outerCoordsEls.length === 0) return null;

  const outer = parseCoordinatesText(outerCoordsEls[0].textContent || '');
  if (outer.length < 3) return null;

  const innerBoundaries = getDirectElementsByTag(polyEl, 'innerBoundaryIs');
  const holes: Array<{ points: LatLng[] }> = [];
  for (const innerEl of innerBoundaries) {
    const coordEls = getDirectElementsByTag(innerEl, 'coordinates');
    if (coordEls.length > 0) {
      const holePts = parseCoordinatesText(coordEls[0].textContent || '');
      if (holePts.length >= 3) {
        holes.push({ points: holePts });
      }
    }
  }

  return { outer, holes };
}

function extractExtendedData(placemark: Element): Record<string, string> {
  const props: Record<string, string> = {};

  const dataEls = getDirectElementsByTag(placemark, 'Data');
  for (const d of dataEls) {
    const key = d.getAttribute('name')?.trim();
    if (!key) continue;
    const valueEls = getDirectElementsByTag(d, 'value');
    const val = (valueEls[0]?.textContent || '').trim();
    if (val) props[key] = val;
  }

  const simpleDataEls = getDirectElementsByTag(placemark, 'SimpleData');
  for (const sd of simpleDataEls) {
    const key = sd.getAttribute('name')?.trim();
    if (!key) continue;
    const val = (sd.textContent || '').trim();
    if (val) props[key] = val;
  }

  return props;
}

function cleanKmlDescription(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim()
    .slice(0, 500);
}

export async function parseKmlOrKmz(file: File): Promise<{
  features: ParsedKmlFeature[];
  availableFields: string[];
}> {
  let kmlText = '';
  const lowerName = file.name.toLowerCase();

  if (lowerName.endsWith('.kmz')) {
    const buffer = await file.arrayBuffer();
    const zip = await JSZip.loadAsync(buffer);
    const kmlFile =
      zip.file('doc.kml') ||
      Object.values(zip.files).find((entry) => !entry.dir && entry.name.toLowerCase().endsWith('.kml'));

    if (!kmlFile) {
      throw new Error('KMZ 壓縮檔內找不到 .kml 檔案');
    }
    kmlText = await kmlFile.async('string');
  } else {
    kmlText = await file.text();
  }

  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(kmlText, 'application/xml');
  const parserError = xmlDoc.querySelector('parsererror');
  if (parserError) {
    throw new Error('KML XML 格式解析失敗，請確認檔案未損毀');
  }

  const placemarks = Array.from(xmlDoc.getElementsByTagName('*')).filter(
    (el) => el.localName === 'Placemark'
  );

  const features: ParsedKmlFeature[] = [];
  const fieldSet = new Set<string>(['name']);

  placemarks.forEach((pm, idx) => {
    const nameEl = Array.from(pm.children).find((c) => c.localName === 'name');
    const descEl = Array.from(pm.children).find((c) => c.localName === 'description');
    const name = (nameEl?.textContent || '').trim() || `Zone-${idx + 1}`;
    const extended = extractExtendedData(pm);
    const rawDesc = (descEl?.textContent || extended.description || '').trim();
    const description = cleanKmlDescription(rawDesc);

    Object.keys(extended).forEach((k) => fieldSet.add(k));

    const polygonEls = getDirectElementsByTag(pm, 'Polygon');
    const polygons: PolygonShape[] = [];
    for (const polyEl of polygonEls) {
      const parsed = parsePolygonElement(polyEl);
      if (parsed) {
        polygons.push(description ? { ...parsed, description } : parsed);
      }
    }

    if (polygons.length > 0) {
      features.push({
        id: `kml-${idx + 1}`,
        name,
        description,
        properties: {
          name,
          ...extended,
        },
        polygons,
        bbox: computeBoundingBox(polygons),
      });
    }
  });

  if (features.length === 0) {
    throw new Error('檔案中找不到任何包含多邊形 (<Polygon>) 的地標資料');
  }

  return {
    features,
    availableFields: Array.from(fieldSet),
  };
}

export function mapFeaturesToDispatchZones(
  features: ParsedKmlFeature[],
  codeField: string
): DispatchZone[] {
  // Merge multiple polygons sharing the same dispatch code while preserving each polygon's description
  const grouped = new Map<
    string,
    { code: string; name: string; descriptions: string[]; polygons: PolygonShape[]; color: string }
  >();

  let colorIdx = 0;
  features.forEach((feat, i) => {
    const rawCode = (feat.properties[codeField] || feat.name || `ZONE_${i + 1}`).trim();
    const code = rawCode.slice(0, 64);
    const existing = grouped.get(code);
    if (existing) {
      existing.polygons.push(...feat.polygons);
      if (feat.description && !existing.descriptions.includes(feat.description)) {
        existing.descriptions.push(feat.description);
      }
    } else {
      grouped.set(code, {
        code,
        name: feat.name.slice(0, 120),
        descriptions: feat.description ? [feat.description] : [],
        polygons: [...feat.polygons],
        color: ZONE_PALETTE[colorIdx++ % ZONE_PALETTE.length],
      });
    }
  });

  return Array.from(grouped.values()).map((g, idx) => {
    const safeId =
      g.code
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 60) || `zone_${idx + 1}`;

    return {
      id: `${safeId}_${idx + 1}`,
      code: g.code,
      name: g.name,
      description: g.descriptions.join(' · ').slice(0, 500),
      sourceField: codeField,
      color: g.color,
      bbox: computeBoundingBox(g.polygons),
      polygons: g.polygons.slice(0, 50),
    };
  });
}

/**
 * Generates sample Hong Kong KML text covering major urban & New Territories delivery zones
 * so operators can test the pipeline before uploading production KML/KMZ files.
 */
export function buildSampleHongKongKml(): string {
  const sampleZones = [
    {
      code: 'KLN-KT01',
      name: '九龍城 / 啟德 / 黃大仙',
      description: 'B1 幹線車隊 · 啟德跑道區及九龍城唐樓線',
      coords: '114.172,22.345 114.218,22.345 114.218,22.308 114.172,22.308 114.172,22.345',
    },
    {
      code: 'KLN-SSP02',
      name: '深水埗 / 荔枝角 / 油尖旺',
      description: 'B2 西九龍線 · 旺角/尖沙咀商廈及長沙灣工廈',
      coords: '114.132,22.348 114.172,22.348 114.172,22.295 114.132,22.295 114.132,22.348',
    },
    {
      code: 'KLN-KTW03',
      name: '觀塘 / 將軍澳',
      description: 'B3 東九龍線 · 觀塘工廈區及將軍澳新市鎮',
      coords: '114.218,22.340 114.285,22.340 114.285,22.285 114.218,22.285 114.218,22.340',
    },
    {
      code: 'NT-ST01',
      name: '沙田 / 馬鞍山 / 火炭',
      description: 'N1 新界東線 · 沙田市中心、火炭及馬鞍山',
      coords: '114.165,22.435 114.250,22.435 114.250,22.362 114.165,22.362 114.165,22.435',
    },
    {
      code: 'NT-TP02',
      name: '大埔 / 粉嶺 / 上水',
      description: 'N2 新界北線 · 大埔墟、太和及粉嶺上水',
      coords: '114.100,22.525 114.230,22.525 114.230,22.435 114.100,22.435 114.100,22.525',
    },
    {
      code: 'NT-TW03',
      name: '荃灣 / 葵青 / 屯門 / 元朗',
      description: 'N3 新界西線 · 屯元天村屋及荃灣葵青區',
      coords: '113.940,22.470 114.165,22.470 114.165,22.348 113.940,22.348 113.940,22.470',
    },
    {
      code: 'HKI-CE01',
      name: '港島中西區 / 灣仔 / 東區',
      description: 'H1 港島幹線 · 經西隧/東隧直派港島沿岸',
      coords: '114.120,22.295 114.260,22.295 114.260,22.240 114.120,22.240 114.120,22.295',
    },
  ];

  const placemarks = sampleZones
    .map(
      (z) => `
    <Placemark>
      <name>${z.name}</name>
      <description>${z.description}</description>
      <ExtendedData>
        <Data name="dispatch_code"><value>${z.code}</value></Data>
      </ExtendedData>
      <Polygon>
        <outerBoundaryIs>
          <LinearRing>
            <coordinates>${z.coords}</coordinates>
          </LinearRing>
        </outerBoundaryIs>
      </Polygon>
    </Placemark>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>香港中轉倉示範分撥區圖層</name>
    ${placemarks}
  </Document>
</kml>`;
}
