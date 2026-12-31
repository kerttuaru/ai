import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProjectZipBuffer } from './serverZip.ts';
import { generateLiveResultsHtml } from './src/shared/htmlGenerator.ts';
import { mergeStations } from './src/shared/merger.ts';
import { decodeUploadedBytes, formatSeconds, parseResultsText, parseTimeToSeconds, statusLabel } from './src/shared/parser.ts';
import { SAMPLE_STATION_1_HTML, SAMPLE_STATION_2_CSV } from './src/shared/sampleData.ts';
import {
  DEFAULT_OFFLINE_CONFIG,
  DEFAULT_SETTINGS,
  DEFAULT_STATIONS,
  type EventSettings,
  type NetworkAddressInfo,
  type NetworkInfo,
  type OfflineConfig,
  type OutputFileStatus,
  type PersistedState,
  type RunnerEntry,
  type RunnerStatus,
  type StateSnapshot,
  type StationId,
  type WatchPathStatus,
} from './src/shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const DATA_DIR = path.resolve(__dirname, 'data');
const STATE_FILE = path.resolve(DATA_DIR, 'event-state.json');

if (!STATE_FILE.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid state file path');
}

const MAX_WATCH_FILE_BYTES = 6 * 1024 * 1024;

function createInitialState(): PersistedState {
  return {
    settings: { ...DEFAULT_SETTINGS },
    stations: {
      '1': { ...DEFAULT_STATIONS['1'] },
      '2': { ...DEFAULT_STATIONS['2'] },
    },
    entriesByStation: {
      '1': [],
      '2': [],
    },
    manualEntries: [],
    manualOverrides: {},
    uploadLog: [],
    offlineConfig: { ...DEFAULT_OFFLINE_CONFIG },
    lastMergedAt: null,
  };
}

function loadState(): PersistedState {
  try {
    if (!fs.existsSync(STATE_FILE)) {
      return createInitialState();
    }
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    const base = createInitialState();
    return {
      settings: { ...base.settings, ...(parsed.settings ?? {}) },
      stations: {
        '1': { ...base.stations['1'], ...(parsed.stations?.['1'] ?? {}) },
        '2': { ...base.stations['2'], ...(parsed.stations?.['2'] ?? {}) },
      },
      entriesByStation: {
        '1': Array.isArray(parsed.entriesByStation?.['1']) ? parsed.entriesByStation['1'] : [],
        '2': Array.isArray(parsed.entriesByStation?.['2']) ? parsed.entriesByStation['2'] : [],
      },
      manualEntries: Array.isArray(parsed.manualEntries) ? parsed.manualEntries : [],
      manualOverrides: parsed.manualOverrides && typeof parsed.manualOverrides === 'object' ? parsed.manualOverrides : {},
      uploadLog: Array.isArray(parsed.uploadLog) ? parsed.uploadLog.slice(0, 60) : [],
      offlineConfig: { ...base.offlineConfig, ...(parsed.offlineConfig ?? {}) },
      lastMergedAt: parsed.lastMergedAt ?? null,
    };
  } catch {
    return createInitialState();
  }
}

let state: PersistedState = loadState();

interface WatchTracker {
  status: WatchPathStatus;
  lastMtimeMs: number | null;
  lastSize: number | null;
}

const watchTrackers: Record<StationId, WatchTracker> = {
  '1': {
    status: { path: state.offlineConfig.station1FilePath, exists: false, lastSyncedAt: null, lastError: null, lastParsedCount: null },
    lastMtimeMs: null,
    lastSize: null,
  },
  '2': {
    status: { path: state.offlineConfig.station2FilePath, exists: false, lastSyncedAt: null, lastError: null, lastParsedCount: null },
    lastMtimeMs: null,
    lastSize: null,
  },
};

const outputStatus: OutputFileStatus = {
  path: state.offlineConfig.outputFilePath,
  lastWrittenAt: null,
  lastError: null,
};

function sanitizeUserFilePath(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.replace(/\0/g, '').trim().replace(/^"(.*)"$/, '$1');
  if (cleaned.length > 400) return '';
  return cleaned;
}

function getNetworkInfo(): NetworkInfo {
  const ifaces = os.networkInterfaces();
  const addresses: NetworkAddressInfo[] = [];

  for (const [name, list] of Object.entries(ifaces)) {
    if (!list) continue;
    for (const entry of list) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      const lower = name.toLowerCase();
      const isEthernetLike =
        lower.includes('ethernet') ||
        lower.startsWith('eth') ||
        lower.startsWith('en') ||
        lower.includes('lan') ||
        entry.address.startsWith('169.254.');
      addresses.push({ name, address: entry.address, isEthernetLike });
    }
  }

  addresses.sort((a, b) => {
    const score = (item: NetworkAddressInfo) => {
      if (item.address.startsWith('192.168.10.')) return 0;
      if (item.isEthernetLike && !item.address.startsWith('169.254.')) return 1;
      if (item.address.startsWith('192.168.') || item.address.startsWith('10.')) return 2;
      if (item.address.startsWith('169.254.')) return 3;
      return 4;
    };
    return score(a) - score(b);
  });

  return {
    port: PORT,
    addresses,
    primaryIp: addresses[0]?.address ?? null,
  };
}

function persistState(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpFile = `${STATE_FILE}.tmp`;
    if (!tmpFile.startsWith(DATA_DIR + path.sep)) return;
    fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmpFile, STATE_FILE);
  } catch (err) {
    console.error('Failed to persist state:', err);
  }
}

function writeOutputHtmlToDisk(html: string): void {
  const targetRaw = sanitizeUserFilePath(state.offlineConfig.outputFilePath);
  outputStatus.path = targetRaw;
  if (!targetRaw) {
    outputStatus.lastError = null;
    return;
  }
  if (!/\.(htm|html)$/i.test(targetRaw)) {
    outputStatus.lastError = 'Output file path must end in .htm or .html';
    return;
  }

  try {
    const resolved = path.resolve(targetRaw);
    const parent = path.dirname(resolved);
    if (!fs.existsSync(parent)) {
      fs.mkdirSync(parent, { recursive: true });
    }
    const tmpPath = `${resolved}.tmp`;
    fs.writeFileSync(tmpPath, html, 'utf8');
    fs.renameSync(tmpPath, resolved);
    outputStatus.lastWrittenAt = new Date().toISOString();
    outputStatus.lastError = null;
  } catch (err) {
    outputStatus.lastError = err instanceof Error ? err.message : 'Could not write output file';
  }
}

function getSnapshot(): StateSnapshot {
  return {
    state,
    merged: mergeStations(state),
    watchStatus: {
      '1': { ...watchTrackers['1'].status },
      '2': { ...watchTrackers['2'].status },
      output: { ...outputStatus },
    },
    network: getNetworkInfo(),
  };
}

// SSE client registry
const sseClients = new Set<express.Response>();

function broadcastState(): void {
  const payload = JSON.stringify(getSnapshot());
  for (const res of sseClients) {
    try {
      res.write(`event: state\ndata: ${payload}\n\n`);
    } catch {
      sseClients.delete(res);
    }
  }
}

function saveAndBroadcast(): StateSnapshot {
  state.lastMergedAt = new Date().toISOString();
  persistState();
  const merged = mergeStations(state);
  if (state.offlineConfig.outputFilePath) {
    const html = generateLiveResultsHtml(state.settings, state.stations, merged);
    writeOutputHtmlToDisk(html);
  }
  const snapshot: StateSnapshot = {
    state,
    merged,
    watchStatus: {
      '1': { ...watchTrackers['1'].status },
      '2': { ...watchTrackers['2'].status },
      output: { ...outputStatus },
    },
    network: getNetworkInfo(),
  };
  const payload = JSON.stringify(snapshot);
  for (const res of sseClients) {
    try {
      res.write(`event: state\ndata: ${payload}\n\n`);
    } catch {
      sseClients.delete(res);
    }
  }
  return snapshot;
}

function applyParsedStationResults(
  stationId: StationId,
  rawText: string,
  fileName: string,
  encoding: string,
  mode: 'replace' | 'append' = 'replace',
): {
  parsedCount: number;
  skippedLines: number;
  format: string;
  encoding: string;
  snapshot: StateSnapshot;
} {
  const parsed = parseResultsText(rawText, stationId, fileName, encoding);
  const now = new Date().toISOString();

  if (mode === 'append') {
    state.entriesByStation[stationId] = [
      ...state.entriesByStation[stationId],
      ...parsed.entries,
    ];
  } else {
    state.entriesByStation[stationId] = parsed.entries;
  }

  const station = state.stations[stationId];
  station.lastFileName = fileName;
  station.lastUpdatedAt = now;
  station.lastFormat = parsed.format;
  station.lastEncoding = parsed.encoding;
  station.entryCount = state.entriesByStation[stationId].length;
  station.uploadCount += 1;

  if (
    parsed.detectedEventTitle &&
    state.settings.eventTitle === DEFAULT_SETTINGS.eventTitle &&
    !/live\s*results/i.test(parsed.detectedEventTitle)
  ) {
    state.settings.eventTitle = parsed.detectedEventTitle.slice(0, 90);
  }

  state.uploadLog = [
    {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      stationId,
      stationLabel: station.label,
      fileName,
      format: parsed.format,
      encoding: parsed.encoding,
      parsedCount: parsed.entries.length,
      skippedCount: parsed.skippedLines,
      timestamp: now,
    },
    ...state.uploadLog,
  ].slice(0, 60);

  const snapshot = saveAndBroadcast();
  return {
    parsedCount: parsed.entries.length,
    skippedLines: parsed.skippedLines,
    format: parsed.format,
    encoding: parsed.encoding,
    snapshot,
  };
}

function pollSingleWatchedPath(stationId: StationId, rawPath: string, force = false): boolean {
  const tracker = watchTrackers[stationId];
  const filePath = sanitizeUserFilePath(rawPath);
  tracker.status.path = filePath;

  if (!filePath) {
    tracker.status.exists = false;
    tracker.status.lastError = null;
    return false;
  }

  try {
    if (!fs.existsSync(filePath)) {
      tracker.status.exists = false;
      tracker.status.lastError = 'File not found yet';
      return false;
    }
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) {
      tracker.status.exists = false;
      tracker.status.lastError = 'Path is a folder — point to the results file';
      return false;
    }
    if (stat.size > MAX_WATCH_FILE_BYTES) {
      tracker.status.exists = true;
      tracker.status.lastError = 'File exceeds 6 MB limit';
      return false;
    }
    tracker.status.exists = true;
    tracker.status.lastError = null;

    const changed =
      force ||
      tracker.lastMtimeMs !== stat.mtimeMs ||
      tracker.lastSize !== stat.size;
    if (!changed) {
      return false;
    }

    const buf = fs.readFileSync(filePath);
    if (buf.length === 0) return false;
    const decoded = decodeUploadedBytes(new Uint8Array(buf));
    const fileName = sanitizeFileName(path.basename(filePath));
    const result = applyParsedStationResults(stationId, decoded.text, fileName, decoded.encoding, 'replace');

    tracker.lastMtimeMs = stat.mtimeMs;
    tracker.lastSize = stat.size;
    tracker.status.lastSyncedAt = new Date().toISOString();
    tracker.status.lastParsedCount = result.parsedCount;
    return true;
  } catch (err) {
    tracker.status.exists = false;
    tracker.status.lastError = err instanceof Error ? err.message : 'Cannot read file';
    return false;
  }
}

let watchTimer: ReturnType<typeof setInterval> | null = null;

function restartOfflineWatcher(): void {
  if (watchTimer) {
    clearInterval(watchTimer);
    watchTimer = null;
  }
  watchTrackers['1'].status.path = state.offlineConfig.station1FilePath;
  watchTrackers['2'].status.path = state.offlineConfig.station2FilePath;
  outputStatus.path = state.offlineConfig.outputFilePath;

  if (!state.offlineConfig.watchEnabled) return;
  const intervalMs = Math.max(1000, Math.min(30000, (state.offlineConfig.pollSeconds || 2) * 1000));

  pollSingleWatchedPath('1', state.offlineConfig.station1FilePath);
  pollSingleWatchedPath('2', state.offlineConfig.station2FilePath);

  watchTimer = setInterval(() => {
    pollSingleWatchedPath('1', state.offlineConfig.station1FilePath);
    pollSingleWatchedPath('2', state.offlineConfig.station2FilePath);
  }, intervalMs);
}

function isValidStationId(value: string): value is StationId {
  return value === '1' || value === '2';
}

function sanitizeFileName(raw: unknown): string {
  const s = String(raw ?? 'results.htm')
    .replace(/[\r\n\0\\/]+/g, '_')
    .trim()
    .slice(0, 120);
  return s || 'results.htm';
}

const VALID_STATUSES: Set<RunnerStatus> = new Set([
  'OK',
  'MP',
  'DSQ',
  'DNF',
  'DNS',
  'STARTED',
  'UNKNOWN',
]);

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);

  // Body parsers with generous 6MB limit for full HTML/XML exports
  app.use(express.json({ limit: '6mb' }));
  app.use(
    express.text({
      type: ['text/*', 'application/xml', 'application/xhtml+xml'],
      limit: '6mb',
    }),
  );
  app.use(
    express.raw({
      type: ['application/octet-stream'],
      limit: '6mb',
    }),
  );

  // Real standalone auto-refreshing liveresults.htm endpoint
  app.get('/liveresults.htm', (_req, res) => {
    const merged = mergeStations(state);
    const html = generateLiveResultsHtml(state.settings, state.stations, merged);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(html);
  });

  // Also allow direct download with Content-Disposition attachment
  app.get('/api/download/liveresults.htm', (_req, res) => {
    const merged = mergeStations(state);
    const html = generateLiveResultsHtml(state.settings, state.stations, merged);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="liveresults.htm"');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(html);
  });

  // Direct offline app ZIP download (no GitHub required)
  app.get('/api/download/project.zip', (_req, res) => {
    try {
      const zipBuffer = buildProjectZipBuffer(__dirname);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="splitmerge-live-offline.zip"');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Length', String(zipBuffer.length));
      res.send(zipBuffer);
    } catch (err) {
      console.error('Failed to build project zip:', err);
      res.status(500).json({ error: 'Could not build offline ZIP package.' });
    }
  });

  // Current merged state
  app.get('/api/state', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getSnapshot());
  });

  // Server-Sent Events stream for instant updates across console + uploaders
  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    sseClients.add(res);
    res.write(`event: state\ndata: ${JSON.stringify(getSnapshot())}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(res);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
  });

  // Receive results from Station 1 or Station 2 (supports JSON, base64, raw HTML/CSV/XML/text)
  app.post('/api/stations/:id/results', (req, res) => {
    const stationId = req.params.id;
    if (!isValidStationId(stationId)) {
      res.status(400).json({ error: 'Station ID must be 1 or 2.' });
      return;
    }

    let rawText = '';
    let encoding = 'utf-8';
    let fileName = sanitizeFileName(req.query.fileName ?? `station-${stationId}.htm`);
    let mode: 'replace' | 'append' = req.query.mode === 'append' ? 'append' : 'replace';

    if (typeof req.body === 'string') {
      rawText = req.body;
    } else if (Buffer.isBuffer(req.body)) {
      const decoded = decodeUploadedBytes(new Uint8Array(req.body));
      rawText = decoded.text;
      encoding = decoded.encoding;
    } else if (req.body && typeof req.body === 'object') {
      const body = req.body as {
        text?: unknown;
        base64?: unknown;
        fileName?: unknown;
        mode?: unknown;
        entries?: unknown;
      };
      if (body.fileName) fileName = sanitizeFileName(body.fileName);
      if (body.mode === 'append') mode = 'append';

      if (typeof body.base64 === 'string' && body.base64.trim()) {
        const buffer = Buffer.from(body.base64, 'base64');
        const decoded = decodeUploadedBytes(new Uint8Array(buffer));
        rawText = decoded.text;
        encoding = decoded.encoding;
      } else if (typeof body.text === 'string') {
        rawText = body.text;
      } else if (Array.isArray(body.entries)) {
        rawText = JSON.stringify(body.entries);
      }
    }

    if (!rawText.trim()) {
      res.status(400).json({ error: 'No results data received.' });
      return;
    }

    const result = applyParsedStationResults(stationId, rawText, fileName, encoding, mode);
    res.json({
      ok: true,
      stationId,
      fileName,
      ...result,
    });
  });

  // Update station label / COM port note
  app.patch('/api/stations/:id', (req, res) => {
    const stationId = req.params.id;
    if (!isValidStationId(stationId)) {
      res.status(400).json({ error: 'Station ID must be 1 or 2.' });
      return;
    }
    const body = (req.body ?? {}) as { label?: unknown; comPort?: unknown };
    const station = state.stations[stationId];
    if (typeof body.label === 'string' && body.label.trim()) {
      station.label = body.label.trim().slice(0, 60);
    }
    if (typeof body.comPort === 'string') {
      station.comPort = body.comPort.trim().slice(0, 24);
    }
    res.json(saveAndBroadcast());
  });

  // Clear a single station's results
  app.delete('/api/stations/:id/results', (req, res) => {
    const stationId = req.params.id;
    if (!isValidStationId(stationId)) {
      res.status(400).json({ error: 'Station ID must be 1 or 2.' });
      return;
    }
    state.entriesByStation[stationId] = [];
    state.stations[stationId].entryCount = 0;
    state.stations[stationId].lastFileName = null;
    state.stations[stationId].lastFormat = null;
    state.stations[stationId].lastEncoding = null;
    state.stations[stationId].lastUpdatedAt = new Date().toISOString();
    res.json(saveAndBroadcast());
  });

  // Update event & output settings
  app.patch('/api/settings', (req, res) => {
    const body = (req.body ?? {}) as Partial<EventSettings>;
    const s = state.settings;
    if (typeof body.eventTitle === 'string') s.eventTitle = body.eventTitle.trim().slice(0, 120) || DEFAULT_SETTINGS.eventTitle;
    if (typeof body.eventSubtitle === 'string') s.eventSubtitle = body.eventSubtitle.trim().slice(0, 160);
    if (typeof body.eventDate === 'string') s.eventDate = body.eventDate.trim().slice(0, 32);
    if (typeof body.venue === 'string') s.venue = body.venue.trim().slice(0, 100);
    if (typeof body.footerNote === 'string') s.footerNote = body.footerNote.trim().slice(0, 200);
    if (typeof body.refreshIntervalSeconds === 'number' && Number.isFinite(body.refreshIntervalSeconds)) {
      s.refreshIntervalSeconds = Math.max(0, Math.min(300, Math.round(body.refreshIntervalSeconds)));
    }
    if (typeof body.autoScrollSpeed === 'number' && Number.isFinite(body.autoScrollSpeed)) {
      s.autoScrollSpeed = Math.max(10, Math.min(120, Math.round(body.autoScrollSpeed)));
    }
    if (
      body.conflictStrategy &&
      ['latest', 'valid_first', 'fastest', 'station_1', 'station_2'].includes(body.conflictStrategy)
    ) {
      s.conflictStrategy = body.conflictStrategy;
    }
    if (
      body.dedupeKey &&
      ['si_then_name', 'name_class', 'si_only'].includes(body.dedupeKey)
    ) {
      s.dedupeKey = body.dedupeKey;
    }
    if (
      body.outputTheme &&
      ['arena-light', 'arena-dark', 'compact-print'].includes(body.outputTheme)
    ) {
      s.outputTheme = body.outputTheme;
    }
    for (const key of ['showClub', 'showSiCard', 'showSource', 'showClockTimes', 'showBib', 'showClassNav', 'enableAutoScroll'] as const) {
      if (typeof body[key] === 'boolean') {
        s[key] = body[key];
      }
    }
    res.json(saveAndBroadcast());
  });

  // Resolve conflict or override a runner
  app.post('/api/overrides', (req, res) => {
    const body = (req.body ?? {}) as {
      mergeKey?: unknown;
      preferStation?: unknown;
      runner?: Record<string, unknown>;
    };
    const mergeKey = typeof body.mergeKey === 'string' ? body.mergeKey.trim() : '';
    if (!mergeKey || mergeKey.length > 160) {
      res.status(400).json({ error: 'Invalid mergeKey.' });
      return;
    }

    const existing = state.manualOverrides[mergeKey];
    const nextOverride = {
      mergeKey,
      preferStation:
        body.preferStation === '1' || body.preferStation === '2'
          ? body.preferStation
          : body.preferStation === null
            ? undefined
            : existing?.preferStation,
      runner: existing?.runner ? { ...existing.runner } : undefined,
      updatedAt: new Date().toISOString(),
    };

    if (body.runner && typeof body.runner === 'object') {
      const r = body.runner;
      const patch: Partial<RunnerEntry> & { deleted?: boolean } = {
        ...(nextOverride.runner ?? {}),
      };
      if (typeof r.deleted === 'boolean') patch.deleted = r.deleted;
      if (typeof r.name === 'string') patch.name = r.name.trim().slice(0, 100);
      if (typeof r.club === 'string') patch.club = r.club.trim().slice(0, 100);
      if (typeof r.siCard === 'string') patch.siCard = r.siCard.trim().slice(0, 32);
      if (typeof r.className === 'string') patch.className = r.className.trim().slice(0, 40);
      if (typeof r.bib === 'string') patch.bib = r.bib.trim().slice(0, 20);
      if (typeof r.startTime === 'string') patch.startTime = r.startTime.trim().slice(0, 20);
      if (typeof r.finishTime === 'string') patch.finishTime = r.finishTime.trim().slice(0, 20);
      if (typeof r.status === 'string' && VALID_STATUSES.has(r.status as RunnerStatus)) {
        patch.status = r.status as RunnerStatus;
      }
      if ('time' in r) {
        const secs = typeof r.time === 'string' ? parseTimeToSeconds(r.time) : null;
        patch.timeSeconds = secs;
        patch.timeFormatted = secs !== null ? formatSeconds(secs) : statusLabel(patch.status ?? 'UNKNOWN');
      } else if (typeof r.timeSeconds === 'number' && Number.isFinite(r.timeSeconds)) {
        patch.timeSeconds = Math.max(0, Math.round(r.timeSeconds));
        patch.timeFormatted = formatSeconds(patch.timeSeconds);
      }
      nextOverride.runner = patch;
    }

    state.manualOverrides[mergeKey] = nextOverride;
    res.json(saveAndBroadcast());
  });

  // Reset a manual override back to station data
  app.delete('/api/overrides/:mergeKey', (req, res) => {
    const mergeKey = decodeURIComponent(req.params.mergeKey);
    if (mergeKey in state.manualOverrides) {
      delete state.manualOverrides[mergeKey];
      res.json(saveAndBroadcast());
      return;
    }
    res.json(getSnapshot());
  });

  // Add a runner manually
  app.post('/api/manual-entries', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = String(body.name ?? '').trim().slice(0, 100);
    if (!name) {
      res.status(400).json({ error: 'Runner name is required.' });
      return;
    }
    const statusRaw = String(body.status ?? 'OK');
    const status: RunnerStatus = VALID_STATUSES.has(statusRaw as RunnerStatus)
      ? (statusRaw as RunnerStatus)
      : 'OK';
    const timeSeconds = parseTimeToSeconds(typeof body.time === 'string' ? body.time : '');
    const entry: RunnerEntry = {
      id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      stationId: 'manual',
      bib: String(body.bib ?? '').trim().slice(0, 20) || undefined,
      name,
      club: String(body.club ?? '').trim().slice(0, 100),
      siCard: String(body.siCard ?? '').trim().slice(0, 32),
      className: String(body.className ?? 'M21').trim().slice(0, 40) || 'Open',
      startTime: String(body.startTime ?? '').trim().slice(0, 20) || undefined,
      finishTime: String(body.finishTime ?? '').trim().slice(0, 20) || undefined,
      timeSeconds,
      timeFormatted: timeSeconds !== null ? formatSeconds(timeSeconds) : statusLabel(status),
      status,
      receivedAt: new Date().toISOString(),
      sourceOrder: state.manualEntries.length + 1,
    };
    state.manualEntries.push(entry);
    res.json(saveAndBroadcast());
  });

  // Load realistic sample dual-station event
  app.post('/api/sample', (_req, res) => {
    const now1 = new Date(Date.now() - 42000).toISOString();
    const now2 = new Date().toISOString();
    const p1 = parseResultsText(SAMPLE_STATION_1_HTML, '1', 'sime_com3_liveresults.htm', 'utf-8');
    const p2 = parseResultsText(SAMPLE_STATION_2_CSV, '2', 'sime_com4_export.csv', 'utf-8');

    p1.entries.forEach((e) => { e.receivedAt = now1; });
    p2.entries.forEach((e) => { e.receivedAt = now2; });

    state.settings.eventTitle = 'Tartu Kevad Sprint';
    state.settings.eventSubtitle = 'Combined live results from Finish A & Finish B';
    state.settings.venue = 'Toomemägi Park, Tartu';
    state.entriesByStation['1'] = p1.entries;
    state.entriesByStation['2'] = p2.entries;
    state.manualEntries = [];
    state.manualOverrides = {};

    state.stations['1'] = {
      ...state.stations['1'],
      label: 'Computer 1 · Finish A',
      comPort: 'COM3',
      lastFileName: 'sime_com3_liveresults.htm',
      lastUpdatedAt: now1,
      lastFormat: p1.format,
      lastEncoding: p1.encoding,
      entryCount: p1.entries.length,
      uploadCount: state.stations['1'].uploadCount + 1,
    };
    state.stations['2'] = {
      ...state.stations['2'],
      label: 'Computer 2 · Finish B',
      comPort: 'COM4',
      lastFileName: 'sime_com4_export.csv',
      lastUpdatedAt: now2,
      lastFormat: p2.format,
      lastEncoding: p2.encoding,
      entryCount: p2.entries.length,
      uploadCount: state.stations['2'].uploadCount + 1,
    };

    state.uploadLog = [
      {
        id: `log-${Date.now()}-2`,
        stationId: '2' as StationId,
        stationLabel: state.stations['2'].label,
        fileName: 'sime_com4_export.csv',
        format: p2.format,
        encoding: p2.encoding,
        parsedCount: p2.entries.length,
        skippedCount: p2.skippedLines,
        timestamp: now2,
      },
      {
        id: `log-${Date.now()}-1`,
        stationId: '1' as StationId,
        stationLabel: state.stations['1'].label,
        fileName: 'sime_com3_liveresults.htm',
        format: p1.format,
        encoding: p1.encoding,
        parsedCount: p1.entries.length,
        skippedCount: p1.skippedLines,
        timestamp: now1,
      },
      ...state.uploadLog,
    ].slice(0, 60);

    res.json(saveAndBroadcast());
  });

  // Reset all race data (preserve offline path config? No, clear entries and reset cleanly)
  app.post('/api/reset', (_req, res) => {
    const savedOffline = { ...state.offlineConfig };
    state = createInitialState();
    state.offlineConfig = savedOffline;
    watchTrackers['1'].lastMtimeMs = null;
    watchTrackers['1'].lastSize = null;
    watchTrackers['2'].lastMtimeMs = null;
    watchTrackers['2'].lastSize = null;
    res.json(saveAndBroadcast());
  });

  // Network info for offline Ethernet cable connections
  app.get('/api/network-info', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getNetworkInfo());
  });

  // Configure server-side local / shared-folder watching & auto-save liveresults.htm
  app.patch('/api/offline-config', (req, res) => {
    const body = (req.body ?? {}) as Partial<OfflineConfig>;
    if (typeof body.station1FilePath === 'string') {
      const nextPath = sanitizeUserFilePath(body.station1FilePath);
      if (nextPath !== state.offlineConfig.station1FilePath) {
        watchTrackers['1'].lastMtimeMs = null;
        watchTrackers['1'].lastSize = null;
      }
      state.offlineConfig.station1FilePath = nextPath;
    }
    if (typeof body.station2FilePath === 'string') {
      const nextPath = sanitizeUserFilePath(body.station2FilePath);
      if (nextPath !== state.offlineConfig.station2FilePath) {
        watchTrackers['2'].lastMtimeMs = null;
        watchTrackers['2'].lastSize = null;
      }
      state.offlineConfig.station2FilePath = nextPath;
    }
    if (typeof body.outputFilePath === 'string') {
      state.offlineConfig.outputFilePath = sanitizeUserFilePath(body.outputFilePath);
    }
    if (typeof body.watchEnabled === 'boolean') {
      state.offlineConfig.watchEnabled = body.watchEnabled;
    }
    if (typeof body.pollSeconds === 'number' && Number.isFinite(body.pollSeconds)) {
      state.offlineConfig.pollSeconds = Math.max(1, Math.min(30, Math.round(body.pollSeconds)));
    }
    restartOfflineWatcher();
    res.json(saveAndBroadcast());
  });

  // Force an immediate read of both watched paths
  app.post('/api/offline-config/sync-now', (_req, res) => {
    pollSingleWatchedPath('1', state.offlineConfig.station1FilePath, true);
    pollSingleWatchedPath('2', state.offlineConfig.station2FilePath, true);
    res.json(saveAndBroadcast());
  });

  // Keep SSE set tidy on broadcast helper reference check
  void broadcastState;

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  restartOfflineWatcher();

  app.listen(PORT, '0.0.0.0', () => {
    const net = getNetworkInfo();
    console.log('');
    console.log('=== SplitMerge Live is running (Offline Ready) ===');
    console.log(`This computer:   http://localhost:${PORT}`);
    console.log(`Live HTML page:  http://localhost:${PORT}/liveresults.htm`);
    if (net.primaryIp) {
      console.log(`Computer 2 URL:  http://${net.primaryIp}:${PORT}/upload/2`);
      console.log(`LAN Results URL: http://${net.primaryIp}:${PORT}/liveresults.htm`);
    }
    console.log('==================================================');
    console.log('');
  });
}

startServer().catch((err) => {
  console.error('Fatal server error:', err);
  process.exit(1);
});
