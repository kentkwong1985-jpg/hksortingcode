import React from 'react';
import { AlertTriangle, FileSpreadsheet, Layers, Settings } from 'lucide-react';
import {
  DataScope,
  DispatchZone,
  ImportFilterPreferences,
  ParcelRecord,
  ParcelStats,
  ProviderStatus,
} from '../types/sortation';
import { ParcelImporter, ParcelStatusFilter } from './ParcelImporter';
import { ExceptionQueue } from './ExceptionQueue';
import { ZoneManager } from './ZoneManager';
import { SystemSettings } from './SystemSettings';

export type AdminTab = 'parcels' | 'exceptions' | 'zones' | 'settings';

interface AdminDashboardProps {
  activeTab: AdminTab;
  onChangeTab: (tab: AdminTab) => void;
  zones: DispatchZone[];
  parcels: ParcelRecord[];
  stats: ParcelStats;
  allStats: ParcelStats;
  exceptionParcels: ParcelRecord[];
  scope: DataScope;
  onScopeChange: (scope: DataScope) => void;
  statusFilter: ParcelStatusFilter;
  onStatusFilterChange: (status: ParcelStatusFilter) => void;
  searchTerm: string;
  onSearchTermChange: (q: string) => void;
  isLoadingParcels?: boolean;
  sseConnected: boolean;
  onRefresh: () => void;
  providerStatus: ProviderStatus;
  syncDays: number;
  onSaveSyncDays: (days: number) => Promise<void>;
  importFilterPrefs: ImportFilterPreferences;
  onSaveImportFilterPrefs: (prefs: ImportFilterPreferences) => Promise<void>;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  activeTab,
  onChangeTab,
  zones,
  parcels,
  stats,
  allStats,
  exceptionParcels,
  scope,
  onScopeChange,
  statusFilter,
  onStatusFilterChange,
  searchTerm,
  onSearchTermChange,
  isLoadingParcels,
  sseConnected,
  onRefresh,
  providerStatus,
  syncDays,
  onSaveSyncDays,
  importFilterPrefs,
  onSaveImportFilterPrefs,
}) => {
  const navItems: Array<{
    id: AdminTab;
    label: string;
    icon: React.ReactNode;
    meta?: string;
  }> = [
    {
      id: 'parcels',
      label: '運單匯入與列表',
      icon: <FileSpreadsheet className="w-4 h-4 shrink-0" />,
      meta: String(allStats.total),
    },
    {
      id: 'exceptions',
      label: '異常人工覆核',
      icon: <AlertTriangle className="w-4 h-4 shrink-0" />,
      meta: String(allStats.exceptions),
    },
    {
      id: 'zones',
      label: 'KML/KMZ 圖層',
      icon: <Layers className="w-4 h-4 shrink-0" />,
      meta: String(zones.length),
    },
    {
      id: 'settings',
      label: '系統設定',
      icon: <Settings className="w-4 h-4 shrink-0" />,
      meta: `${syncDays} 天`,
    },
  ];

  return (
    <div className="min-h-[calc(100vh-57px)] bg-slate-50 flex flex-col lg:flex-row">
      {/* Desktop Sidebar (240px) */}
      <aside className="hidden lg:flex w-60 shrink-0 flex-col bg-white border-r border-slate-200 p-4 space-y-1">
        <div className="px-3 py-2 text-xs font-semibold text-slate-400">
          分撥管理後台
        </div>

        {navItems.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeTab(item.id)}
              className={`w-full px-3 py-2.5 rounded-lg text-sm font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                active
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span className="flex items-center gap-2.5 whitespace-nowrap">
                {item.icon}
                {item.label}
              </span>
              {item.meta && (
                <span
                  className={`font-mono-tabular text-xs whitespace-nowrap ${
                    active ? 'text-slate-300' : 'text-slate-400'
                  }`}
                >
                  {item.meta}
                </span>
              )}
            </button>
          );
        })}

        <div className="mt-auto pt-4 border-t border-slate-200 px-3 space-y-3 text-xs text-slate-500">
          <div className="space-y-1">
            <div className="font-semibold text-slate-700">本地資料庫架構</div>
            <div className="flex items-center justify-between">
              <span>SQLite WAL</span>
              <span className={sseConnected ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                {sseConnected ? '即時同步中' : '重新連線中'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>掃描端同步</span>
              <button
                type="button"
                onClick={() => onChangeTab('settings')}
                className="font-mono-tabular text-blue-700 hover:text-blue-800 hover:underline cursor-pointer whitespace-nowrap"
              >
                近 {syncDays} 天
              </button>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-1">
            <div className="font-semibold text-slate-700">地理編碼引擎狀態</div>
            <div className="flex items-center justify-between">
              <span>MapTiler</span>
              <span className={providerStatus.maptilerConfigured ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                {providerStatus.maptilerConfigured ? '就緒' : '未設定'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>Google Maps</span>
              <span className={providerStatus.googleConfigured ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                {providerStatus.googleConfigured ? '就緒' : '未設定'}
              </span>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile / Tablet Sub-navigation */}
      <div className="lg:hidden bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-2 overflow-x-auto">
        {navItems.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeTab(item.id)}
              className={`px-3 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
              {item.meta && (
                <span className="font-mono-tabular opacity-75">({item.meta})</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 max-w-[1200px]">
        {activeTab === 'parcels' && (
          <ParcelImporter
            zones={zones}
            parcels={parcels}
            stats={stats}
            scope={scope}
            onScopeChange={onScopeChange}
            statusFilter={statusFilter}
            onStatusFilterChange={onStatusFilterChange}
            searchTerm={searchTerm}
            onSearchTermChange={onSearchTermChange}
            isLoadingParcels={isLoadingParcels}
            onRefresh={onRefresh}
            providerStatus={providerStatus}
            syncDays={syncDays}
            importFilterPrefs={importFilterPrefs}
            onSaveImportFilterPrefs={onSaveImportFilterPrefs}
            onJumpToExceptions={() => onChangeTab('exceptions')}
            onJumpToZones={() => onChangeTab('zones')}
          />
        )}
        {activeTab === 'exceptions' && (
          <ExceptionQueue
            zones={zones}
            exceptionParcels={exceptionParcels}
            providerStatus={providerStatus}
            onResolved={onRefresh}
          />
        )}
        {activeTab === 'zones' && (
          <ZoneManager activeZones={zones} onZonesSaved={onRefresh} />
        )}
        {activeTab === 'settings' && (
          <SystemSettings syncDays={syncDays} onSaveSyncDays={onSaveSyncDays} />
        )}
      </main>
    </div>
  );
};
