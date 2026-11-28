import { useCallback, useEffect, useState } from 'react';
import { getRadarStateClient } from '@/src/shared/messaging/radarClient';
import { RadarCollectionSchema, STORAGE_KEYS, type RadarCollection } from '@/src/shared/storage';

const EMPTY_RADAR: RadarCollection = {
  savedSearches: [],
  jobs: [],
  searchReviews: [],
};

export interface RadarViewState {
  loading: boolean;
  radar: RadarCollection;
  refresh: () => Promise<void>;
}

export function useRadarState(): RadarViewState {
  const [loading, setLoading] = useState(true);
  const [radar, setRadar] = useState<RadarCollection>(EMPTY_RADAR);

  const refresh = useCallback(async () => {
    const res = await getRadarStateClient();
    if (res.ok) {
      setRadar(res.data);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const res = await getRadarStateClient();
      if (cancelled) return;
      if (res.ok) {
        setRadar(res.data);
      }
      setLoading(false);
    };
    void load();

    const handleStorageChanged = (
      changes: Record<string, { newValue?: unknown }>,
      areaName: string,
    ) => {
      if (areaName !== 'local') {
        return;
      }
      const radarChange = changes[STORAGE_KEYS.RADAR];
      if (!radarChange) {
        return;
      }
      const parsed = RadarCollectionSchema.safeParse(radarChange.newValue);
      if (parsed.success) {
        setRadar(parsed.data);
      }
    };

    browser.storage.onChanged.addListener(handleStorageChanged);
    return () => {
      cancelled = true;
      browser.storage.onChanged.removeListener(handleStorageChanged);
    };
  }, []);

  return { loading, radar, refresh };
}
