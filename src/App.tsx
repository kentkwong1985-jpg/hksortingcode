import { useCallback, useEffect, useState } from 'react';
import {
  fetchAdminParcels,
  fetchAppSettings,
  fetchRecentSyncData,
  subscribeLocalSyncEvents,
  updateAppSettings,
} from './services/localDbService';
import { fetchProviderStatus } from './services/geocodeClient';
import {
  DataScope,
  DispatchZone,
  ImportFilterPreferences,
  ParcelRecord,
  ParcelStats,
  ProviderStatus,
  ScanLogRecord,
} from './types/sortation';
import { AdminDashboard, AdminTab } from './components/AdminDashboard';
import { ParcelStatusFilter } from './components/ParcelImporter';
import { ScannerTerminal } from './components/ScannerTerminal';
import { ErrorBoundary } from './components/ErrorBoundary';

type AppMode = 'scanner' | 'admin';

const EMPTY_STATS: ParcelStats = { total: 0, matched: 0, exceptions: 0, scanned: 0 };

function AppContent() {
  const [mode, setMode] = useState<AppMode>(() =>
    typeof window !== 'undefined' && window.innerWidth < 1024 ? 'scanner' : 'admin'
  );
  const [adminTab, setAdminTab] = useState<AdminTab>('parcels');

  const [zones, setZones] = useState<DispatchZone[]>([]);
  const [scannerRecentParcels, setScannerRecentParcels] = useState<ParcelRecord[]>([]);
  const [scanLogs, setScanLogs] = useState<ScanLogRecord[]>([]);

  const [adminScope, setAdminScope] = useState<DataScope>('recent');
  const [syncDays, setSyncDays] = useState<number>(7);
  const [importFilterPrefs, setImportFilterPrefs] = useState<ImportFilterPreferences>({
    filterMode: 'district',
    selectedDistricts: [],
    selectedJtSegments: [],
    districtSource: 'smart',
    hasSavedPrefs: false,
  });
  const [statusFilter, setStatusFilter] = useState<ParcelStatusFilter>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [adminParcels, setAdminParcels] = useState<ParcelRecord[]>([]);
  const [adminStats, setAdminStats] = useState<ParcelStats>(EMPTY_STATS);
  const [allStats, setAllStats] = useState<ParcelStats>(EMPTY_STATS);
  const [exceptionParcels, setExceptionParcels] = useState<ParcelRecord[]>([]);
  const [isLoadingParcels, setIsLoadingParcels] = useState(false);

  const [providerStatus, setProviderStatus] = useState<ProviderStatus>({
    maptilerConfigured: false,
    googleConfigured: false,
  });
  const [sseConnected, setSseConnected] = useState(true);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  const refreshRecentSync = useCallback(async () => {
    try {
      const recent = await fetchRecentSyncData();
      setZones(recent.zones);
      setScannerRecentParcels(recent.parcels);
      setScanLogs(recent.scanLogs);
      if (typeof recent.syncDays === 'number' && Number.isFinite(recent.syncDays)) {
        setSyncDays(recent.syncDays);
      }
      setSyncError(null);
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : '無法連線至本地資料庫');
    }
  }, []);

  const refreshAdminData = useCallback(async () => {
    setIsLoadingParcels(true);
    try {
      const [filteredRes, exceptionsRes] = await Promise.all([
        fetchAdminParcels({
          scope: adminScope,
          status: statusFilter,
          search: searchTerm,
          limit: 500,
        }),
        fetchAdminParcels({
          scope: 'all',
          status: 'EXCEPTION',
          limit: 500,
        }),
      ]);

      setAdminParcels(filteredRes.parcels);
      setAdminStats(filteredRes.stats);
      setExceptionParcels(exceptionsRes.parcels);
      setAllStats(exceptionsRes.stats);
      setSyncError(null);
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : '無法讀取運單資料');
    } finally {
      setIsLoadingParcels(false);
    }
  }, [adminScope, statusFilter, searchTerm]);

  const refreshAll = useCallback(async () => {
    await Promise.all([refreshRecentSync(), refreshAdminData()]);
  }, [refreshRecentSync, refreshAdminData]);

  useEffect(() => {
    fetchProviderStatus().then(setProviderStatus).catch(() => {});
    fetchAppSettings()
      .then((settings) => {
        if (typeof settings.syncDays === 'number' && Number.isFinite(settings.syncDays)) {
          setSyncDays(settings.syncDays);
        }
        if (settings.importFilterPrefs) {
          setImportFilterPrefs(settings.importFilterPrefs);
        }
      })
      .catch(() => {});
    refreshRecentSync();
  }, [refreshRecentSync]);

  useEffect(() => {
    const timer = setTimeout(() => {
      refreshAdminData();
    }, searchTerm ? 180 : 0);
    return () => clearTimeout(timer);
  }, [refreshAdminData, searchTerm]);

  useEffect(() => {
    const unsubscribe = subscribeLocalSyncEvents({
      onZonesUpdated: () => {
        setSseConnected(true);
        refreshAll();
      },
      onParcelsUpdated: () => {
        setSseConnected(true);
        refreshAll();
      },
      onScanRecorded: () => {
        setSseConnected(true);
        refreshAll();
      },
      onSettingsUpdated: (payload) => {
        setSseConnected(true);
        if (typeof payload.syncDays === 'number') {
          setSyncDays(payload.syncDays);
        }
        if (payload.importFilterPrefs) {
          setImportFilterPrefs(payload.importFilterPrefs);
        }
        refreshAll();
      },
      onConnectionError: () => {
        setSseConnected(false);
      },
    });

    return unsubscribe;
  }, [refreshAll]);

  const handleSaveSyncDays = useCallback(
    async (nextDays: number) => {
      const saved = await updateAppSettings({ syncDays: nextDays });
      setSyncDays(saved.syncDays);
      await refreshAll();
    },
    [refreshAll]
  );

  const handleSaveImportFilterPrefs = useCallback(
    async (prefs: ImportFilterPreferences) => {
      const saved = await updateAppSettings({ importFilterPrefs: prefs });
      if (saved.importFilterPrefs) {
        setImportFilterPrefs(saved.importFilterPrefs);
      } else {
        setImportFilterPrefs({ ...prefs, hasSavedPrefs: true });
      }
    },
    []
  );

  const navigateTo = (targetMode: AppMode, tab?: AdminTab) => {
    setMode(targetMode);
    if (tab) setAdminTab(tab);
  };

  return (
    <div className="min-h-screen flex flex-col">
      {gmpQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Three-Zone Top Bar Contract */}
      <header
        className={`h-14 px-4 sm:px-6 border-b flex items-center justify-between gap-8 sticky top-0 z-40 ${
          mode === 'scanner'
            ? 'bg-slate-950 border-slate-800 text-slate-50'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        {/* Zone 1: Single-element wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            navigateTo('scanner');
          }}
          className="text-lg font-bold tracking-tight font-display whitespace-nowrap shrink-0"
        >
          HK SortHub
        </a>

        {/* Zone 2: Concise single-line navigation links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
          <button
            type="button"
            onClick={() => navigateTo('scanner')}
            className={`py-1 whitespace-nowrap shrink-0 cursor-pointer border-b-2 transition-colors ${
              mode === 'scanner'
                ? 'border-blue-500 text-white'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            現場掃描端
          </button>
          <button
            type="button"
            onClick={() => navigateTo('admin', 'parcels')}
            className={`py-1 whitespace-nowrap shrink-0 cursor-pointer border-b-2 transition-colors ${
              mode === 'admin' && adminTab === 'parcels'
                ? 'border-blue-600 text-slate-900'
                : mode === 'scanner'
                ? 'border-transparent text-slate-300 hover:text-white'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            運單與計算
          </button>
          <button
            type="button"
            onClick={() => navigateTo('admin', 'exceptions')}
            className={`py-1 whitespace-nowrap shrink-0 cursor-pointer border-b-2 transition-colors ${
              mode === 'admin' && adminTab === 'exceptions'
                ? 'border-blue-600 text-slate-900'
                : mode === 'scanner'
                ? 'border-transparent text-slate-300 hover:text-white'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            異常覆核
          </button>
          <button
            type="button"
            onClick={() => navigateTo('admin', 'zones')}
            className={`py-1 whitespace-nowrap shrink-0 cursor-pointer border-b-2 transition-colors ${
              mode === 'admin' && adminTab === 'zones'
                ? 'border-blue-600 text-slate-900'
                : mode === 'scanner'
                ? 'border-transparent text-slate-300 hover:text-white'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            KML/KMZ 圖層
          </button>
          <button
            type="button"
            onClick={() => navigateTo('admin', 'settings')}
            className={`py-1 whitespace-nowrap shrink-0 cursor-pointer border-b-2 transition-colors ${
              mode === 'admin' && adminTab === 'settings'
                ? 'border-blue-600 text-slate-900'
                : mode === 'scanner'
                ? 'border-transparent text-slate-300 hover:text-white'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            系統設定
          </button>
        </nav>

        {/* Zone 3: Single primary contextual CTA */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={() => navigateTo(mode === 'scanner' ? 'admin' : 'scanner')}
            className={`px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'scanner'
                ? 'bg-white text-slate-950 hover:bg-slate-200'
                : 'bg-slate-900 text-white hover:bg-slate-800'
            }`}
          >
            {mode === 'scanner' ? '管理後台' : '現場掃描'}
          </button>
        </div>
      </header>

      {syncError && (
        <div className="bg-rose-50 border-b border-rose-200 px-4 py-2 text-xs text-rose-800 text-center font-mono-tabular">
          本地同步錯誤：{syncError}
        </div>
      )}

      {mode === 'scanner' ? (
        <ScannerTerminal
          recentLogs={scanLogs}
          zones={zones}
          recentParcelsCount={scannerRecentParcels.length}
          syncDays={syncDays}
          onScanSuccess={refreshAll}
        />
      ) : (
        <AdminDashboard
          activeTab={adminTab}
          onChangeTab={setAdminTab}
          zones={zones}
          parcels={adminParcels}
          stats={adminStats}
          allStats={allStats}
          exceptionParcels={exceptionParcels}
          scope={adminScope}
          onScopeChange={setAdminScope}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          searchTerm={searchTerm}
          onSearchTermChange={setSearchTerm}
          isLoadingParcels={isLoadingParcels}
          sseConnected={sseConnected}
          onRefresh={refreshAll}
          providerStatus={providerStatus}
          syncDays={syncDays}
          onSaveSyncDays={handleSaveSyncDays}
          importFilterPrefs={importFilterPrefs}
          onSaveImportFilterPrefs={handleSaveImportFilterPrefs}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
