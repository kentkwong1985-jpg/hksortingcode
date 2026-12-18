import React, { useEffect, useState } from 'react';
import { Check, CheckCircle2 } from 'lucide-react';

interface SystemSettingsProps {
  syncDays: number;
  onSaveSyncDays: (days: number) => Promise<void>;
}

const PRESET_DAYS = [1, 3, 7, 14, 30];
const DEFAULT_SYNC_DAYS = 7;
const MIN_SYNC_DAYS = 1;
const MAX_SYNC_DAYS = 365;

export const SystemSettings: React.FC<SystemSettingsProps> = ({
  syncDays,
  onSaveSyncDays,
}) => {
  const [inputValue, setInputValue] = useState(String(syncDays));
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    setInputValue(String(syncDays));
  }, [syncDays]);

  const parsedValue = Number(inputValue.trim());
  const isValid =
    inputValue.trim() !== '' &&
    Number.isFinite(parsedValue) &&
    Number.isInteger(parsedValue) &&
    parsedValue >= MIN_SYNC_DAYS &&
    parsedValue <= MAX_SYNC_DAYS;
  const isUnchanged = isValid && parsedValue === syncDays;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);

    if (!isValid) {
      setErrorMsg(`請輸入 ${MIN_SYNC_DAYS} 至 ${MAX_SYNC_DAYS} 之間的整數。`);
      return;
    }

    setIsSaving(true);
    try {
      await onSaveSyncDays(parsedValue);
      setStatusMsg(
        `已將同步日數更新為近 ${parsedValue} 天，所有已連線的現場掃描端與後台檢視已即時重新同步。`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '儲存設定失敗');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">系統設定</h1>
        <p className="text-sm text-slate-600 mt-1">
          管理同步至現場掃描端的近期資料範圍，儲存後將持久化於本地資料庫並即時套用至所有連線裝置。
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-xl p-6 max-w-2xl space-y-6"
      >
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900">
              現場掃描端同步日數
            </h2>
            <span className="text-xs text-slate-500 font-mono-tabular">
              目前生效：近 {syncDays} 天
            </span>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed">
            決定預先同步至現場掃描端的近期活躍運單、最近掃描紀錄，以及後台「近期活躍」篩選範圍（預設 7 天）。所有歷史運單仍永久保存於本地 SQLite 資料庫，現場掃描任何舊單號皆可即時查核。
          </p>
        </div>

        {/* Quick presets */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-slate-700">快速選擇</div>
          <div className="flex flex-wrap items-center gap-2">
            {PRESET_DAYS.map((day) => {
              const active = isValid && parsedValue === day;
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => {
                    setInputValue(String(day));
                    setErrorMsg(null);
                    setStatusMsg(null);
                  }}
                  className={`px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer font-mono-tabular ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {day === DEFAULT_SYNC_DAYS ? `${day} 天（預設）` : `${day} 天`}
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom integer input */}
        <div className="space-y-2">
          <label
            htmlFor="scanner-sync-days-input"
            className="block text-xs font-semibold text-slate-700"
          >
            自訂同步日數
          </label>
          <div className="flex items-center gap-3">
            <input
              id="scanner-sync-days-input"
              type="number"
              inputMode="numeric"
              min={MIN_SYNC_DAYS}
              max={MAX_SYNC_DAYS}
              step={1}
              value={inputValue}
              onChange={(e) => {
                setInputValue(e.target.value);
                setErrorMsg(null);
                setStatusMsg(null);
              }}
              className="w-32 px-3 py-2 text-sm font-mono-tabular font-semibold text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
            />
            <span className="text-sm text-slate-600 whitespace-nowrap">
              天（{MIN_SYNC_DAYS}–{MAX_SYNC_DAYS}）
            </span>
          </div>
          {!isValid && inputValue.trim() !== '' && (
            <p className="text-xs text-rose-600">
              請輸入 {MIN_SYNC_DAYS} 至 {MAX_SYNC_DAYS} 之間的整數。
            </p>
          )}
        </div>

        {errorMsg && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700">
            {errorMsg}
          </div>
        )}

        {statusMsg && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}

        <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-500">
            歷史運單永久保留 · 變更後不影響已掃描紀錄
          </div>
          <button
            type="submit"
            disabled={isSaving || !isValid || isUnchanged}
            className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Check className="w-4 h-4" />
            {isSaving ? '儲存中...' : '儲存並即時同步'}
          </button>
        </div>
      </form>
    </div>
  );
};
