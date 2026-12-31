export type StationId = '1' | '2';

export type RunnerStatus =
  | 'OK'
  | 'MP'
  | 'DSQ'
  | 'DNF'
  | 'DNS'
  | 'STARTED'
  | 'UNKNOWN';

export type ConflictStrategy =
  | 'latest'
  | 'valid_first'
  | 'fastest'
  | 'station_1'
  | 'station_2';

export type DedupeKey = 'si_then_name' | 'name_class' | 'si_only';

export type OutputTheme = 'arena-light' | 'arena-dark' | 'compact-print';

export interface RunnerEntry {
  id: string;
  stationId: StationId | 'manual';
  bib?: string;
  name: string;
  club: string;
  siCard: string;
  className: string;
  startTime?: string;
  finishTime?: string;
  timeSeconds: number | null;
  timeFormatted: string;
  status: RunnerStatus;
  rawLine?: string;
  receivedAt: string;
  sourceOrder: number;
}

export interface StationMeta {
  id: StationId;
  label: string;
  comPort: string;
  lastFileName: string | null;
  lastUpdatedAt: string | null;
  lastFormat: string | null;
  lastEncoding: string | null;
  entryCount: number;
  uploadCount: number;
}

export interface MergedRunner {
  mergeKey: string;
  place: number | null;
  placeDisplay: string;
  bib?: string;
  name: string;
  club: string;
  siCard: string;
  className: string;
  startTime?: string;
  finishTime?: string;
  timeSeconds: number | null;
  timeFormatted: string;
  behindSeconds: number | null;
  behindFormatted: string;
  status: RunnerStatus;
  source: '1' | '2' | 'both' | 'manual';
  chosenFrom: '1' | '2' | 'manual';
  hasConflict: boolean;
  conflictId?: string;
  receivedAt: string;
  isManualOverride: boolean;
}

export interface MergeConflict {
  id: string;
  mergeKey: string;
  runnerName: string;
  className: string;
  siCard: string;
  station1: RunnerEntry;
  station2: RunnerEntry;
  chosenStation: '1' | '2' | 'manual';
  resolutionReason: string;
  isResolvedManually: boolean;
}

export interface MergedClass {
  className: string;
  totalCount: number;
  finishedCount: number;
  issueCount: number;
  runners: MergedRunner[];
}

export interface UploadLogEntry {
  id: string;
  stationId: StationId | 'manual';
  stationLabel: string;
  fileName: string;
  format: string;
  encoding: string;
  parsedCount: number;
  skippedCount: number;
  timestamp: string;
}

export interface EventSettings {
  eventTitle: string;
  eventSubtitle: string;
  eventDate: string;
  venue: string;
  refreshIntervalSeconds: number;
  conflictStrategy: ConflictStrategy;
  dedupeKey: DedupeKey;
  outputTheme: OutputTheme;
  showClub: boolean;
  showSiCard: boolean;
  showSource: boolean;
  showClockTimes: boolean;
  showBib: boolean;
  showClassNav: boolean;
  enableAutoScroll: boolean;
  autoScrollSpeed: number;
  footerNote: string;
}

export interface ManualOverride {
  mergeKey: string;
  preferStation?: '1' | '2';
  runner?: Partial<RunnerEntry> & {
    deleted?: boolean;
  };
  updatedAt: string;
}

export interface OfflineConfig {
  station1FilePath: string;
  station2FilePath: string;
  outputFilePath: string;
  watchEnabled: boolean;
  pollSeconds: number;
}

export interface WatchPathStatus {
  path: string;
  exists: boolean;
  lastSyncedAt: string | null;
  lastError: string | null;
  lastParsedCount: number | null;
}

export interface OutputFileStatus {
  path: string;
  lastWrittenAt: string | null;
  lastError: string | null;
}

export interface NetworkAddressInfo {
  name: string;
  address: string;
  isEthernetLike: boolean;
}

export interface NetworkInfo {
  port: number;
  addresses: NetworkAddressInfo[];
  primaryIp: string | null;
}

export interface PersistedState {
  settings: EventSettings;
  stations: Record<StationId, StationMeta>;
  entriesByStation: Record<StationId, RunnerEntry[]>;
  manualEntries: RunnerEntry[];
  manualOverrides: Record<string, ManualOverride>;
  uploadLog: UploadLogEntry[];
  offlineConfig: OfflineConfig;
  lastMergedAt: string | null;
}

export interface MergeSummary {
  totalRunners: number;
  finishedCount: number;
  issueCount: number;
  classCount: number;
  station1OnlyCount: number;
  station2OnlyCount: number;
  bothStationsCount: number;
  conflictCount: number;
  unresolvedConflictCount: number;
}

export interface MergeOutput {
  classes: MergedClass[];
  flatRunners: MergedRunner[];
  conflicts: MergeConflict[];
  summary: MergeSummary;
}

export interface StateSnapshot {
  state: PersistedState;
  merged: MergeOutput;
  watchStatus?: {
    '1': WatchPathStatus;
    '2': WatchPathStatus;
    output: OutputFileStatus;
  };
  network?: NetworkInfo;
}

export const DEFAULT_OFFLINE_CONFIG: OfflineConfig = {
  station1FilePath: '',
  station2FilePath: '',
  outputFilePath: '',
  watchEnabled: false,
  pollSeconds: 2,
};

export const DEFAULT_SETTINGS: EventSettings = {
  eventTitle: 'Live Orienteering Results',
  eventSubtitle: 'Combined readout from two timing stations',
  eventDate: new Date().toISOString().slice(0, 10),
  venue: '',
  refreshIntervalSeconds: 10,
  conflictStrategy: 'latest',
  dedupeKey: 'si_then_name',
  outputTheme: 'arena-light',
  showClub: true,
  showSiCard: true,
  showSource: true,
  showClockTimes: false,
  showBib: false,
  showClassNav: true,
  enableAutoScroll: false,
  autoScrollSpeed: 35,
  footerNote: 'Preliminary results · Auto-refreshes automatically',
};

export const DEFAULT_STATIONS: Record<StationId, StationMeta> = {
  '1': {
    id: '1',
    label: 'Computer 1 · Finish A',
    comPort: 'COM3',
    lastFileName: null,
    lastUpdatedAt: null,
    lastFormat: null,
    lastEncoding: null,
    entryCount: 0,
    uploadCount: 0,
  },
  '2': {
    id: '2',
    label: 'Computer 2 · Finish B',
    comPort: 'COM4',
    lastFileName: null,
    lastUpdatedAt: null,
    lastFormat: null,
    lastEncoding: null,
    entryCount: 0,
    uploadCount: 0,
  },
};
