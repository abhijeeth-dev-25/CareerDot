import { useCallback, useEffect, useState } from 'react';
import { getProfileStateClient } from '@/src/shared/messaging/profileClient';
import {
  ProfileCollectionSchema,
  STORAGE_KEYS,
  type ProfileCollection,
} from '@/src/shared/storage';

const EMPTY_PROFILE: ProfileCollection = {
  drafts: [],
  activeDraftId: null,
  snapshots: [],
  sessions: [],
  observations: [],
};

export interface ProfileViewState {
  loading: boolean;
  profile: ProfileCollection;
  refresh: () => Promise<void>;
}

export function useProfileState(): ProfileViewState {
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<ProfileCollection>(EMPTY_PROFILE);

  const refresh = useCallback(async () => {
    const res = await getProfileStateClient();
    if (res.ok) {
      setProfile(res.data);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const res = await getProfileStateClient();
      if (cancelled) return;
      if (res.ok) {
        setProfile(res.data);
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
      const profileChange = changes[STORAGE_KEYS.PROFILE];
      if (!profileChange) {
        return;
      }
      const parsed = ProfileCollectionSchema.safeParse(profileChange.newValue);
      if (parsed.success) {
        setProfile(parsed.data);
      }
    };

    browser.storage.onChanged.addListener(handleStorageChanged);
    return () => {
      cancelled = true;
      browser.storage.onChanged.removeListener(handleStorageChanged);
    };
  }, []);

  return { loading, profile, refresh };
}
