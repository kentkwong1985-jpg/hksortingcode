import {
  ActiveGeocodeEngine,
  GeocodeBatchItemResponse,
  ProviderStatus,
} from '../types/sortation';

export async function fetchProviderStatus(): Promise<ProviderStatus> {
  const res = await fetch('/api/providers/status');
  if (!res.ok) {
    return { maptilerConfigured: false, googleConfigured: false };
  }
  return (await res.json()) as ProviderStatus;
}

export async function geocodeBatchAddresses(
  queries: Array<{ id: string; address: string; city?: string; district?: string }>,
  primaryProvider: ActiveGeocodeEngine,
  enableFallback: boolean
): Promise<GeocodeBatchItemResponse[]> {
  const res = await fetch('/api/geocode/batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      queries,
      primaryProvider,
      enableFallback,
    }),
  });

  if (res.status === 429) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    throw new Error('地理編碼服務請求過於頻繁或配額已達上限 (429)');
  }

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`地理編碼代理錯誤 (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as { results: GeocodeBatchItemResponse[] };
  if (data.results.some((r) => r.quotaExceeded)) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
  return data.results;
}
