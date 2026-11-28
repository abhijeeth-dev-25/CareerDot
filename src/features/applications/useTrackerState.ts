import { useCallback, useEffect, useState } from 'react';
import { getTrackerStateClient } from '@/src/shared/messaging/applicationClient';
import {
  STORAGE_KEYS,
  TrackerCollectionSchema,
  type TrackerCollection,
} from '@/src/shared/storage';

const EMPTY_TRACKER: TrackerCollection = {
  applications: [],
};

export interface TrackerViewState {
  loading: boolean;
  tracker: TrackerCollection;
  refresh: () => Promise<void>;
}

export function useTrackerState(): TrackerViewState {
  const [loading, setLoading] = useState(true);
  const [tracker, setTracker] = useState<TrackerCollection>(EMPTY_TRACKER);

  const refresh = useCallback(async () => {
    const res = await getTrackerStateClient();
    if (res.ok) {
      setTracker(res.data);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const res = await getTrackerStateClient();
      if (cancelled) return;
      if (res.ok) {
        setTracker(res.data);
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
      const trackerChange = changes[STORAGE_KEYS.TRACKER];
      if (!trackerChange) {
        return;
      }
      const parsed = TrackerCollectionSchema.safeParse(trackerChange.newValue);
      if (parsed.success) {
        setTracker(parsed.data);
      }
    };

    browser.storage.onChanged.addListener(handleStorageChanged);
    return () => {
      cancelled = true;
      browser.storage.onChanged.removeListener(handleStorageChanged);
    };
  }, []);

  return { loading, tracker, refresh };
}
