import { ThemePreferenceSchema, type ThemePreference } from '@/src/shared/theme/theme';
import type { StorageAdapter } from './adapter';
import { CareerDotStorageError } from './errors';
import { CAREERDOT_STORAGE_KEYS, PRE_MIGRATION_BACKUP_KEY, STORAGE_KEYS } from './keys';
import {
  CURRENT_SCHEMA_VERSION,
  ProfileCollectionSchema,
  RadarCollectionSchema,
  SchedulerCollectionSchema,
  SchemaMetaSchema,
  TrackerCollectionSchema,
  UserSettingsSchema,
  WorkspaceDataSchema,
  createDefaultMeta,
  createDefaultWorkspaceData,
  type SchemaMeta,
  type UserSettings,
  type WorkspaceData,
} from './schemas';

export type MigrationStep = (state: Record<string, unknown>, now: Date) => Record<string, unknown>;

/**
 * Registry of sequential schema migrations keyed by source version.
 */
export const SCHEMA_MIGRATIONS: Record<number, MigrationStep> = {
  1: (state) => {
    const rawScheduler =
      (state[STORAGE_KEYS.SCHEDULER] as Record<string, unknown> | undefined) ?? {};
    const rawTasks = Array.isArray(rawScheduler['tasks']) ? rawScheduler['tasks'] : [];
    const rawLogs = Array.isArray(rawScheduler['logs']) ? rawScheduler['logs'] : [];

    const tasks = rawTasks.map((t) => {
      const task = t as Record<string, unknown>;
      return {
        ...task,
        notificationsEnabled:
          typeof task['notificationsEnabled'] === 'boolean' ? task['notificationsEnabled'] : true,
      };
    });

    const logs = rawLogs.map((l) => {
      const log = l as Record<string, unknown>;
      return {
        ...log,
        taskName: typeof log['taskName'] === 'string' ? log['taskName'] : 'Scheduled Reminder',
        triggerSource:
          log['triggerSource'] === 'manual' || log['triggerSource'] === 'recovery'
            ? log['triggerSource']
            : 'scheduled',
        scheduledFor:
          typeof log['scheduledFor'] === 'string' ? log['scheduledFor'] : log['startedAt'],
      };
    });

    const completedKeys = Array.isArray(rawScheduler['completedKeys'])
      ? rawScheduler['completedKeys']
      : [];

    return {
      ...state,
      [STORAGE_KEYS.SCHEDULER]: {
        tasks,
        logs,
        completedKeys,
      },
    };
  },
  2: (state) => {
    const rawProfile = (state[STORAGE_KEYS.PROFILE] as Record<string, unknown> | undefined) ?? {};
    const legacyDraft = rawProfile['draft'] as Record<string, unknown> | null | undefined;
    const legacySnapshots = Array.isArray(rawProfile['snapshots']) ? rawProfile['snapshots'] : [];

    const drafts: Record<string, unknown>[] =
      legacyDraft && typeof legacyDraft === 'object'
        ? [
            {
              ...legacyDraft,
              name:
                typeof legacyDraft['name'] === 'string' ? legacyDraft['name'] : 'Primary Profile',
              projectHighlights: Array.isArray(legacyDraft['projectHighlights'])
                ? legacyDraft['projectHighlights']
                : [],
              preferredLocations: Array.isArray(legacyDraft['preferredLocations'])
                ? legacyDraft['preferredLocations']
                : [],
              createdAt:
                typeof legacyDraft['createdAt'] === 'string'
                  ? legacyDraft['createdAt']
                  : legacyDraft['updatedAt'],
            },
          ]
        : [];

    const activeDraftId = drafts[0] && typeof drafts[0]['id'] === 'string' ? drafts[0]['id'] : null;

    const snapshots = legacySnapshots.map((s) => {
      const snap = s as Record<string, unknown>;
      return {
        ...snap,
        projectHighlights: Array.isArray(snap['projectHighlights'])
          ? snap['projectHighlights']
          : [],
        preferredLocations: Array.isArray(snap['preferredLocations'])
          ? snap['preferredLocations']
          : [],
        source: snap['source'] === 'naukri' ? 'naukri_confirmed' : 'manual',
      };
    });

    return {
      ...state,
      [STORAGE_KEYS.PROFILE]: {
        drafts,
        activeDraftId,
        snapshots,
        sessions: [],
        observations: [],
      },
    };
  },
  3: (state) => {
    const rawRadar = (state[STORAGE_KEYS.RADAR] as Record<string, unknown> | undefined) ?? {};
    const rawSearches = Array.isArray(rawRadar['savedSearches']) ? rawRadar['savedSearches'] : [];
    const rawJobs = Array.isArray(rawRadar['jobs']) ? rawRadar['jobs'] : [];

    const savedSearches = rawSearches.map((s) => {
      const item = s as Record<string, unknown>;
      return {
        ...item,
        targetRoles: Array.isArray(item['targetRoles']) ? item['targetRoles'] : [],
        preferredLocations: Array.isArray(item['preferredLocations'])
          ? item['preferredLocations']
          : typeof item['location'] === 'string' && item['location'].trim()
            ? [item['location'].trim()]
            : [],
        remotePreference:
          typeof item['remotePreference'] === 'string' ? item['remotePreference'] : 'any',
        employmentTypes: Array.isArray(item['employmentTypes']) ? item['employmentTypes'] : [],
        fresherOnly: typeof item['fresherOnly'] === 'boolean' ? item['fresherOnly'] : false,
        platforms: Array.isArray(item['platforms'])
          ? item['platforms']
          : ['naukri', 'linkedin', 'wellfound'],
      };
    });

    const jobs = rawJobs.map((j) => {
      const item = j as Record<string, unknown>;
      return {
        ...item,
        workArrangement:
          typeof item['workArrangement'] === 'string' ? item['workArrangement'] : 'unknown',
        employmentType:
          typeof item['employmentType'] === 'string' ? item['employmentType'] : 'unknown',
        requiredSkills: Array.isArray(item['requiredSkills']) ? item['requiredSkills'] : [],
        preferredSkills: Array.isArray(item['preferredSkills']) ? item['preferredSkills'] : [],
        mandatoryQualifications: Array.isArray(item['mandatoryQualifications'])
          ? item['mandatoryQualifications']
          : [],
        fresherEligibility:
          typeof item['fresherEligibility'] === 'string' ? item['fresherEligibility'] : 'unknown',
        availabilityStatus:
          typeof item['availabilityStatus'] === 'string' ? item['availabilityStatus'] : 'unknown',
        lifecycleStatus:
          typeof item['lifecycleStatus'] === 'string' ? item['lifecycleStatus'] : 'new',
      };
    });

    return {
      ...state,
      [STORAGE_KEYS.RADAR]: {
        ...rawRadar,
        savedSearches,
        jobs,
        searchReviews: Array.isArray(rawRadar['searchReviews']) ? rawRadar['searchReviews'] : [],
      },
    };
  },
  4: (state) => {
    const rawTracker = (state[STORAGE_KEYS.TRACKER] as Record<string, unknown> | undefined) ?? {};
    const rawApps = Array.isArray(rawTracker['applications']) ? rawTracker['applications'] : [];
    const mapLegacyStatus = (raw: unknown): string => {
      if (raw === 'saved') return 'preparing';
      if (raw === 'interviewing') return 'interview';
      return typeof raw === 'string' ? raw : 'preparing';
    };

    const applications = rawApps.map((a) => {
      const app = a as Record<string, unknown>;
      const rawHistory = Array.isArray(app['statusHistory']) ? app['statusHistory'] : [];
      return {
        ...app,
        status: mapLegacyStatus(app['status']),
        source: typeof app['source'] === 'string' ? app['source'] : 'job_radar',
        events: Array.isArray(app['events']) ? app['events'] : [],
        statusHistory: rawHistory.map((h) => {
          const entry = h as Record<string, unknown>;
          return {
            ...entry,
            status: mapLegacyStatus(entry['status']),
          };
        }),
      };
    });

    const rawScheduler =
      (state[STORAGE_KEYS.SCHEDULER] as Record<string, unknown> | undefined) ?? {};
    const rawTasks = Array.isArray(rawScheduler['tasks']) ? rawScheduler['tasks'] : [];
    const tasks = rawTasks.map((t) => {
      const task = t as Record<string, unknown>;
      return {
        ...task,
        recurrenceMode:
          task['recurrenceMode'] === 'once' || task['recurrenceMode'] === 'weekly'
            ? task['recurrenceMode']
            : 'weekly',
      };
    });

    return {
      ...state,
      [STORAGE_KEYS.TRACKER]: {
        ...rawTracker,
        applications,
      },
      [STORAGE_KEYS.SCHEDULER]: {
        ...rawScheduler,
        tasks,
      },
    };
  },
};

export interface InitializeStorageOptions {
  legacyTheme?: ThemePreference | undefined;
  checkLegacyTheme?: boolean | undefined;
  now?: Date | undefined;
  migrations?: Record<number, MigrationStep> | undefined;
  targetVersion?: number | undefined;
}

export interface InitializeStorageResult {
  meta: SchemaMeta;
  settings: UserSettings;
  migratedLegacyTheme: boolean;
  migratedSchema: boolean;
}

function parseWorkspaceCollections(raw: Record<string, unknown>): WorkspaceData {
  const settings = UserSettingsSchema.safeParse(raw[STORAGE_KEYS.SETTINGS]);
  const profile = ProfileCollectionSchema.safeParse(raw[STORAGE_KEYS.PROFILE]);
  const radar = RadarCollectionSchema.safeParse(raw[STORAGE_KEYS.RADAR]);
  const scheduler = SchedulerCollectionSchema.safeParse(raw[STORAGE_KEYS.SCHEDULER]);
  const tracker = TrackerCollectionSchema.safeParse(raw[STORAGE_KEYS.TRACKER]);

  const invalidKeys: string[] = [];
  if (!settings.success) invalidKeys.push(STORAGE_KEYS.SETTINGS);
  if (!profile.success) invalidKeys.push(STORAGE_KEYS.PROFILE);
  if (!radar.success) invalidKeys.push(STORAGE_KEYS.RADAR);
  if (!scheduler.success) invalidKeys.push(STORAGE_KEYS.SCHEDULER);
  if (!tracker.success) invalidKeys.push(STORAGE_KEYS.TRACKER);

  if (invalidKeys.length > 0) {
    throw new CareerDotStorageError(
      'CORRUPTED_DATA',
      `Stored workspace data failed validation for: ${invalidKeys.join(', ')}. Existing data was preserved without overwriting.`,
    );
  }

  const workspace = WorkspaceDataSchema.safeParse({
    settings: settings.data,
    profile: profile.data,
    radar: radar.data,
    scheduler: scheduler.data,
    tracker: tracker.data,
  });

  if (!workspace.success) {
    throw new CareerDotStorageError(
      'CORRUPTED_DATA',
      'Stored workspace failed referential integrity validation. Existing data was preserved without overwriting.',
      workspace.error,
    );
  }

  return workspace.data;
}

/**
 * Pure sequential migration pipeline (`fromVersion -> ... -> targetVersion`).
 */
export function runMigrationPipeline(
  fromVersion: number,
  targetVersion: number,
  rawState: Record<string, unknown>,
  now: Date,
  migrations: Record<number, MigrationStep> = SCHEMA_MIGRATIONS,
): Record<string, unknown> {
  let current = structuredClone(rawState);
  for (let version = fromVersion; version < targetVersion; version += 1) {
    const step = migrations[version];
    if (!step) {
      throw new CareerDotStorageError(
        'MIGRATION_FAILED',
        `Missing migration step from schema v${String(version)} to v${String(version + 1)}.`,
      );
    }
    current = step(current, now);
  }
  return current;
}

/**
 * Idempotently initializes or migrates CareerDot storage in chrome.storage.local.
 * Never overwrites corrupted data or unsupported future schema versions.
 */
export async function initializeOrMigrateStorage(
  adapter: StorageAdapter,
  options: InitializeStorageOptions = {},
): Promise<InitializeStorageResult> {
  const now = options.now ?? new Date();
  const targetVersion = options.targetVersion ?? CURRENT_SCHEMA_VERSION;
  const migrations = options.migrations ?? SCHEMA_MIGRATIONS;

  const raw = await adapter.get([...CAREERDOT_STORAGE_KEYS, PRE_MIGRATION_BACKUP_KEY]);
  const rawMeta = raw[STORAGE_KEYS.META];

  const hasAnyCollection = CAREERDOT_STORAGE_KEYS.some(
    (key) => key !== STORAGE_KEYS.META && raw[key] !== undefined,
  );

  // Fresh install: no meta and no existing CareerDot keys.
  if (rawMeta === undefined && !hasAnyCollection) {
    const validLegacyTheme = ThemePreferenceSchema.safeParse(options.legacyTheme);
    const initialTheme: ThemePreference = validLegacyTheme.success
      ? validLegacyTheme.data
      : 'system';
    const checkedFromUi = validLegacyTheme.success || options.checkLegacyTheme === true;
    const meta = createDefaultMeta(now, checkedFromUi);
    const defaults = createDefaultWorkspaceData(now, initialTheme);

    await adapter.set({
      [STORAGE_KEYS.META]: meta,
      [STORAGE_KEYS.SETTINGS]: defaults.settings,
      [STORAGE_KEYS.PROFILE]: defaults.profile,
      [STORAGE_KEYS.RADAR]: defaults.radar,
      [STORAGE_KEYS.SCHEDULER]: defaults.scheduler,
      [STORAGE_KEYS.TRACKER]: defaults.tracker,
    });

    return {
      meta,
      settings: defaults.settings,
      migratedLegacyTheme: validLegacyTheme.success,
      migratedSchema: false,
    };
  }

  // If collections exist without meta, treat as corrupted/incomplete rather than overwriting.
  if (rawMeta === undefined) {
    throw new CareerDotStorageError(
      'CORRUPTED_DATA',
      'Storage metadata is missing while workspace collections exist. Existing data was preserved.',
    );
  }

  const parsedMeta = SchemaMetaSchema.safeParse(rawMeta);
  if (!parsedMeta.success) {
    throw new CareerDotStorageError(
      'CORRUPTED_DATA',
      'Storage metadata is corrupted. Existing data was preserved without overwriting.',
    );
  }

  const meta = parsedMeta.data;

  // Reject unsupported future schema versions without modifying stored data.
  if (meta.schemaVersion > targetVersion) {
    throw new CareerDotStorageError(
      'UNSUPPORTED_VERSION',
      `Stored schema version (v${String(meta.schemaVersion)}) is newer than supported version (v${String(targetVersion)}).`,
    );
  }

  // Current version: fill only missing collections if any, and validate everything.
  if (meta.schemaVersion === targetVersion) {
    const defaults = createDefaultWorkspaceData(now, 'system');
    const missingWrites: Record<string, unknown> = {};
    const merged: Record<string, unknown> = { ...raw };

    const collectionDefaults: Record<string, unknown> = {
      [STORAGE_KEYS.SETTINGS]: defaults.settings,
      [STORAGE_KEYS.PROFILE]: defaults.profile,
      [STORAGE_KEYS.RADAR]: defaults.radar,
      [STORAGE_KEYS.SCHEDULER]: defaults.scheduler,
      [STORAGE_KEYS.TRACKER]: defaults.tracker,
    };

    for (const [key, defaultVal] of Object.entries(collectionDefaults)) {
      if (merged[key] === undefined) {
        merged[key] = defaultVal;
        missingWrites[key] = defaultVal;
      }
    }

    const validated = parseWorkspaceCollections(merged);
    const validLegacyTheme = ThemePreferenceSchema.safeParse(options.legacyTheme);
    let nextMeta = meta;
    let nextSettings = validated.settings;
    let migratedLegacyTheme = false;

    if (meta.legacyThemeChecked !== true) {
      if (validLegacyTheme.success && validated.settings.theme === 'system') {
        nextSettings = {
          ...validated.settings,
          theme: validLegacyTheme.data,
          updatedAt: now.toISOString(),
        };
        nextMeta = { ...meta, legacyThemeChecked: true };
        missingWrites[STORAGE_KEYS.SETTINGS] = nextSettings;
        missingWrites[STORAGE_KEYS.META] = nextMeta;
        migratedLegacyTheme = true;
      } else if (options.checkLegacyTheme === true || validLegacyTheme.success) {
        nextMeta = { ...meta, legacyThemeChecked: true };
        missingWrites[STORAGE_KEYS.META] = nextMeta;
      }
    }

    if (Object.keys(missingWrites).length > 0) {
      await adapter.set(missingWrites);
    }

    // Clean up any leftover backup key once current version is confirmed valid.
    if (raw[PRE_MIGRATION_BACKUP_KEY] !== undefined) {
      await adapter.remove(PRE_MIGRATION_BACKUP_KEY);
    }

    return {
      meta: nextMeta,
      settings: nextSettings,
      migratedLegacyTheme,
      migratedSchema: false,
    };
  }

  // Schema upgrade needed (meta.schemaVersion < targetVersion).
  // Only use PRE_MIGRATION_BACKUP_KEY if its recorded fromVersion matches meta.schemaVersion,
  // preventing a stale marker from ever restoring older data over a newer committed workspace.
  const backupRaw = raw[PRE_MIGRATION_BACKUP_KEY];
  let sourceState: Record<string, unknown> | null = null;
  if (backupRaw && typeof backupRaw === 'object' && !Array.isArray(backupRaw)) {
    const candidate = backupRaw as Record<string, unknown>;
    if (
      candidate['fromVersion'] === meta.schemaVersion &&
      candidate['state'] &&
      typeof candidate['state'] === 'object' &&
      !Array.isArray(candidate['state'])
    ) {
      sourceState = candidate['state'] as Record<string, unknown>;
    } else if (
      candidate['fromVersion'] === undefined &&
      candidate[STORAGE_KEYS.SETTINGS] !== undefined
    ) {
      sourceState = candidate;
    }
  }

  if (!sourceState) {
    sourceState = {
      [STORAGE_KEYS.SETTINGS]: raw[STORAGE_KEYS.SETTINGS],
      [STORAGE_KEYS.PROFILE]: raw[STORAGE_KEYS.PROFILE],
      [STORAGE_KEYS.RADAR]: raw[STORAGE_KEYS.RADAR],
      [STORAGE_KEYS.SCHEDULER]: raw[STORAGE_KEYS.SCHEDULER],
      [STORAGE_KEYS.TRACKER]: raw[STORAGE_KEYS.TRACKER],
    };
    await adapter.set({
      [PRE_MIGRATION_BACKUP_KEY]: {
        fromVersion: meta.schemaVersion,
        state: sourceState,
      },
    });
  }

  const migratedRaw = runMigrationPipeline(
    meta.schemaVersion,
    targetVersion,
    sourceState,
    now,
    migrations,
  );

  const migratedWorkspace = WorkspaceDataSchema.safeParse({
    settings: migratedRaw[STORAGE_KEYS.SETTINGS],
    profile: migratedRaw[STORAGE_KEYS.PROFILE],
    radar: migratedRaw[STORAGE_KEYS.RADAR],
    scheduler: migratedRaw[STORAGE_KEYS.SCHEDULER],
    tracker: migratedRaw[STORAGE_KEYS.TRACKER],
  });

  if (!migratedWorkspace.success) {
    throw new CareerDotStorageError(
      'MIGRATION_FAILED',
      'Migrated workspace failed schema validation. Pre-migration backup was preserved.',
      migratedWorkspace.error,
    );
  }

  const nextMeta: SchemaMeta = {
    schemaVersion: targetVersion,
    installedAt: meta.installedAt,
    lastMigratedAt: now.toISOString(),
    ...(meta.legacyThemeChecked !== undefined
      ? { legacyThemeChecked: meta.legacyThemeChecked }
      : {}),
    workspaceEpoch: meta.workspaceEpoch ?? crypto.randomUUID(),
  };

  await adapter.set({
    [STORAGE_KEYS.META]: nextMeta,
    [STORAGE_KEYS.SETTINGS]: migratedWorkspace.data.settings,
    [STORAGE_KEYS.PROFILE]: migratedWorkspace.data.profile,
    [STORAGE_KEYS.RADAR]: migratedWorkspace.data.radar,
    [STORAGE_KEYS.SCHEDULER]: migratedWorkspace.data.scheduler,
    [STORAGE_KEYS.TRACKER]: migratedWorkspace.data.tracker,
  });

  await adapter.remove(PRE_MIGRATION_BACKUP_KEY);

  return {
    meta: nextMeta,
    settings: migratedWorkspace.data.settings,
    migratedLegacyTheme: false,
    migratedSchema: true,
  };
}
