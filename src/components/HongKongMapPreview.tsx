/// <reference types="google.maps" />
import React, { useEffect, useMemo, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  InfoWindow,
  Map as GoogleMapView,
  Pin,
  useMap,
} from '@vis.gl/react-google-maps';
import { Layers, MapPin } from 'lucide-react';
import { DispatchZone, LatLng } from '../types/sortation';

interface MapPointMarker {
  id: string;
  label: string;
  lat: number;
  lng: number;
  color?: string;
}

interface HongKongMapPreviewProps {
  zones: DispatchZone[];
  markers?: MapPointMarker[];
  selectedZoneCode?: string | null;
  focusPoint?: LatLng | null;
  onSelectZone?: (zone: DispatchZone) => void;
  onPickCoordinate?: (coord: LatLng) => void;
  heightClassName?: string;
}

const HK_BOUNDS = {
  minLat: 22.14,
  maxLat: 22.57,
  minLng: 113.82,
  maxLng: 114.44,
};

function GoogleZonePolygons({
  zones,
  selectedZoneCode,
  onSelectZone,
  onPickCoordinate,
}: {
  zones: DispatchZone[];
  selectedZoneCode?: string | null;
  onSelectZone?: (zone: DispatchZone) => void;
  onPickCoordinate?: (coord: LatLng) => void;
}) {
  const map = useMap();

  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps?.Polygon) return;

    const instances: google.maps.Polygon[] = [];

    zones.forEach((zone) => {
      const isSelected = selectedZoneCode === zone.code;
      zone.polygons.forEach((poly) => {
        const paths: google.maps.LatLngLiteral[][] = [poly.outer];
        if (poly.holes && poly.holes.length > 0) {
          poly.holes.forEach((h) => paths.push(h.points));
        }

        const gPoly = new google.maps.Polygon({
          paths,
          strokeColor: zone.color,
          strokeOpacity: isSelected ? 1 : 0.85,
          strokeWeight: isSelected ? 2.5 : 1.5,
          fillColor: zone.color,
          fillOpacity: isSelected ? 0.36 : 0.16,
          map,
          clickable: Boolean(onSelectZone || onPickCoordinate),
        });

        if (onSelectZone || onPickCoordinate) {
          gPoly.addListener('click', (e: google.maps.MapMouseEvent) => {
            if (onPickCoordinate && e.latLng) {
              onPickCoordinate({ lat: e.latLng.lat(), lng: e.latLng.lng() });
            }
            if (onSelectZone) {
              onSelectZone(zone);
            }
          });
        }

        instances.push(gPoly);
      });
    });

    const mapClickListener = onPickCoordinate
      ? map.addListener('click', (e: google.maps.MapMouseEvent) => {
          if (e.latLng) {
            onPickCoordinate({ lat: e.latLng.lat(), lng: e.latLng.lng() });
          }
        })
      : null;

    return () => {
      instances.forEach((p) => p.setMap(null));
      if (mapClickListener) {
        google.maps.event.removeListener(mapClickListener);
      }
    };
  }, [map, zones, selectedZoneCode, onSelectZone, onPickCoordinate]);

  return null;
}

function GoogleMapFocusSync({ focusPoint }: { focusPoint?: LatLng | null }) {
  const map = useMap();

  useEffect(() => {
    if (!map || !focusPoint) return;
    map.panTo(focusPoint);
    const currentZoom = map.getZoom();
    if (typeof currentZoom !== 'number' || currentZoom < 14) {
      map.setZoom(15);
    }
  }, [map, focusPoint?.lat, focusPoint?.lng]);

  return null;
}

function SvgVectorHongKongMap({
  zones,
  markers,
  selectedZoneCode,
  onSelectZone,
  onPickCoordinate,
}: HongKongMapPreviewProps) {
  const width = 900;
  const height = 560;

  const bounds = useMemo(() => {
    if (zones.length === 0 && (!markers || markers.length === 0)) {
      return HK_BOUNDS;
    }
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;

    zones.forEach((z) => {
      if (z.bbox.minLat < minLat) minLat = z.bbox.minLat;
      if (z.bbox.maxLat > maxLat) maxLat = z.bbox.maxLat;
      if (z.bbox.minLng < minLng) minLng = z.bbox.minLng;
      if (z.bbox.maxLng > maxLng) maxLng = z.bbox.maxLng;
    });

    markers?.forEach((m) => {
      if (m.lat < minLat) minLat = m.lat;
      if (m.lat > maxLat) maxLat = m.lat;
      if (m.lng < minLng) minLng = m.lng;
      if (m.lng > maxLng) maxLng = m.lng;
    });

    if (!Number.isFinite(minLat)) return HK_BOUNDS;

    const padLat = Math.max((maxLat - minLat) * 0.12, 0.02);
    const padLng = Math.max((maxLng - minLng) * 0.12, 0.02);
    return {
      minLat: minLat - padLat,
      maxLat: maxLat + padLat,
      minLng: minLng - padLng,
      maxLng: maxLng + padLng,
    };
  }, [zones, markers]);

  const project = (lat: number, lng: number) => {
    const x = ((lng - bounds.minLng) / Math.max(bounds.maxLng - bounds.minLng, 0.001)) * width;
    const y =
      height -
      ((lat - bounds.minLat) / Math.max(bounds.maxLat - bounds.minLat, 0.001)) * height;
    return { x, y };
  };

  const unproject = (clientX: number, clientY: number, rect: DOMRect): LatLng => {
    const xRatio = (clientX - rect.left) / rect.width;
    const yRatio = (clientY - rect.top) / rect.height;
    const lng = bounds.minLng + xRatio * (bounds.maxLng - bounds.minLng);
    const lat = bounds.maxLat - yRatio * (bounds.maxLat - bounds.minLat);
    return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
  };

  return (
    <div className="relative w-full h-full bg-slate-900 overflow-hidden select-none">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="xMidYMid meet"
        className={`w-full h-full ${onPickCoordinate ? 'cursor-crosshair' : ''}`}
        onClick={(e) => {
          if (!onPickCoordinate) return;
          const rect = e.currentTarget.getBoundingClientRect();
          onPickCoordinate(unproject(e.clientX, e.clientY, rect));
        }}
      >
        <defs>
          <pattern id="hkGrid" width="45" height="45" patternUnits="userSpaceOnUse">
            <path
              d="M 45 0 L 0 0 0 45"
              fill="none"
              stroke="rgba(148, 163, 184, 0.12)"
              strokeWidth="1"
            />
          </pattern>
        </defs>
        <rect width={width} height={height} fill="url(#hkGrid)" />

        {zones.map((zone) => {
          const isSelected = selectedZoneCode === zone.code;
          const centerLat = (zone.bbox.minLat + zone.bbox.maxLat) / 2;
          const centerLng = (zone.bbox.minLng + zone.bbox.maxLng) / 2;
          const centerPt = project(centerLat, centerLng);

          return (
            <g
              key={zone.id}
              className="cursor-pointer"
              onClick={(e) => {
                if (onSelectZone) {
                  onSelectZone(zone);
                }
                if (onPickCoordinate) {
                  e.stopPropagation();
                  const svg = e.currentTarget.ownerSVGElement;
                  if (svg) {
                    onPickCoordinate(
                      unproject(e.clientX, e.clientY, svg.getBoundingClientRect())
                    );
                  }
                }
              }}
            >
              {zone.polygons.map((poly, pIdx) => {
                const outerPts = poly.outer
                  .map((pt) => {
                    const p = project(pt.lat, pt.lng);
                    return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                  })
                  .join(' ');
                return (
                  <polygon
                    key={pIdx}
                    points={outerPts}
                    fill={zone.color}
                    fillOpacity={isSelected ? 0.42 : 0.2}
                    stroke={zone.color}
                    strokeWidth={isSelected ? 2.5 : 1.5}
                    strokeLinejoin="round"
                  />
                );
              })}

              <text
                x={centerPt.x}
                y={centerPt.y}
                textAnchor="middle"
                dominantBaseline="middle"
                fill="#f8fafc"
                fontSize="12"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
                className="pointer-events-none"
                style={{ textShadow: '0 1px 3px rgba(0,0,0,0.9)' }}
              >
                {zone.code}
              </text>
            </g>
          );
        })}

        {markers?.map((m) => {
          const pt = project(m.lat, m.lng);
          return (
            <g key={m.id} className="pointer-events-none">
              <circle
                cx={pt.x}
                cy={pt.y}
                r={6}
                fill={m.color || '#F59E0B'}
                stroke="#FFFFFF"
                strokeWidth={2}
              />
              <text
                x={pt.x}
                y={pt.y - 12}
                textAnchor="middle"
                fill="#FDE68A"
                fontSize="11"
                fontWeight="600"
                fontFamily="JetBrains Mono, monospace"
                style={{ textShadow: '0 1px 2px rgba(0,0,0,0.95)' }}
              >
                {m.label}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="absolute bottom-3 left-3 bg-slate-950/80 border border-slate-700 px-3 py-1.5 rounded-md text-xs text-slate-300 font-mono-tabular pointer-events-none">
        WGS84 · {bounds.minLat.toFixed(3)}–{bounds.maxLat.toFixed(3)}N,{' '}
        {bounds.minLng.toFixed(3)}–{bounds.maxLng.toFixed(3)}E
      </div>
    </div>
  );
}

export const HongKongMapPreview: React.FC<HongKongMapPreviewProps> = ({
  zones,
  markers = [],
  selectedZoneCode,
  focusPoint,
  onSelectZone,
  onPickCoordinate,
  heightClassName = 'h-[440px]',
}) => {
  const googleClientKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
  const hasGoogleClientKey = Boolean(
    googleClientKey && !googleClientKey.startsWith('MY_')
  );

  const [renderMode, setRenderMode] = useState<'google' | 'vector'>(
    hasGoogleClientKey ? 'google' : 'vector'
  );
  const [activeMarker, setActiveMarker] = useState<MapPointMarker | null>(null);

  return (
    <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
      <div className="flex items-center justify-between gap-4 px-4 py-2.5 border-b border-slate-200 bg-slate-50">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-600">
          <Layers className="w-4 h-4 text-slate-500" />
          <span>香港分撥多邊形空間視圖</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-tabular text-slate-800">{zones.length} 個區域</span>
          {onPickCoordinate && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-blue-600 font-medium">點擊地圖可手動標記座標</span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setRenderMode('vector')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              renderMode === 'vector'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            矢量幾何檢視
          </button>
          {hasGoogleClientKey && (
            <button
              type="button"
              onClick={() => setRenderMode('google')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                renderMode === 'google'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Google Maps 底圖
            </button>
          )}
        </div>
      </div>

      <div className={`w-full ${heightClassName}`}>
        {renderMode === 'google' && hasGoogleClientKey && googleClientKey ? (
          <APIProvider
            apiKey={googleClientKey}
            language="zh-HK"
            region="HK"
            libraries={['marker']}
          >
            <GoogleMapView
              mapId="DEMO_MAP_ID"
              defaultCenter={{ lat: 22.336, lng: 114.175 }}
              defaultZoom={11}
              gestureHandling="greedy"
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              style={{ width: '100%', height: '100%' }}
            >
              <GoogleZonePolygons
                zones={zones}
                selectedZoneCode={selectedZoneCode}
                onSelectZone={onSelectZone}
                onPickCoordinate={onPickCoordinate}
              />
              <GoogleMapFocusSync focusPoint={focusPoint} />

              {markers.map((m) => (
                <AdvancedMarker
                  key={m.id}
                  position={{ lat: m.lat, lng: m.lng }}
                  onClick={() => setActiveMarker(m)}
                  title={m.label}
                >
                  <Pin
                    background={m.color || '#2563EB'}
                    borderColor="#1E293B"
                    glyphColor="#FFFFFF"
                  />
                </AdvancedMarker>
              ))}

              {activeMarker && (
                <InfoWindow
                  position={{ lat: activeMarker.lat, lng: activeMarker.lng }}
                  onCloseClick={() => setActiveMarker(null)}
                >
                  <div className="p-1 text-xs text-slate-900 font-mono-tabular">
                    <div className="font-semibold flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-blue-600" />
                      {activeMarker.label}
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      {activeMarker.lat.toFixed(5)}, {activeMarker.lng.toFixed(5)}
                    </div>
                  </div>
                </InfoWindow>
              )}
            </GoogleMapView>
          </APIProvider>
        ) : (
          <SvgVectorHongKongMap
            zones={zones}
            markers={markers}
            selectedZoneCode={selectedZoneCode}
            onSelectZone={onSelectZone}
            onPickCoordinate={onPickCoordinate}
          />
        )}
      </div>
    </div>
  );
};
