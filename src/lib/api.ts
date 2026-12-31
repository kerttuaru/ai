import type { EventSettings, OfflineConfig, RunnerStatus, StateSnapshot, StationId } from '../shared/types';
import { arrayBufferToBase64 } from './fileWatcher';

export interface UploadResponse {
  ok: boolean;
  stationId: StationId;
  fileName: string;
  format: string;
  encoding: string;
  parsedCount: number;
  skippedLines: number;
  snapshot: StateSnapshot;
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export async function fetchState(): Promise<StateSnapshot> {
  const res = await fetch('/api/state', { cache: 'no-store' });
  return parseJsonOrThrow<StateSnapshot>(res);
}

export function subscribeToState(
  onSnapshot: (snapshot: StateSnapshot) => void,
  onConnectionChange?: (connected: boolean) => void,
): () => void {
  const es = new EventSource('/api/events');

  es.addEventListener('state', (event) => {
    try {
      const snapshot = JSON.parse((event as MessageEvent).data) as StateSnapshot;
      onSnapshot(snapshot);
      onConnectionChange?.(true);
    } catch {
      // ignore malformed frame
    }
  });

  es.onopen = () => {
    onConnectionChange?.(true);
  };

  es.onerror = () => {
    onConnectionChange?.(false);
  };

  return () => {
    es.close();
  };
}

export async function uploadStationFile(
  stationId: StationId,
  file: File,
  mode: 'replace' | 'append' = 'replace',
): Promise<UploadResponse> {
  const buffer = await file.arrayBuffer();
  const base64 = arrayBufferToBase64(buffer);
  const res = await fetch(`/api/stations/${stationId}/results`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName: file.name, base64, mode }),
  });
  return parseJsonOrThrow<UploadResponse>(res);
}

export async function uploadStationText(
  stationId: StationId,
  text: string,
  fileName: string,
  mode: 'replace' | 'append' = 'replace',
): Promise<UploadResponse> {
  const res = await fetch(`/api/stations/${stationId}/results`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName, text, mode }),
  });
  return parseJsonOrThrow<UploadResponse>(res);
}

export async function updateStationMeta(
  stationId: StationId,
  patch: { label?: string; comPort?: string },
): Promise<StateSnapshot> {
  const res = await fetch(`/api/stations/${stationId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return parseJsonOrThrow<StateSnapshot>(res);
}

export async function clearStationResults(stationId: StationId): Promise<StateSnapshot> {
  const res = await fetch(`/api/stations/${stationId}/results`, { method: 'DELETE' });
  return parseJsonOrThrow<StateSnapshot>(res);
}

export async function updateSettings(patch: Partial<EventSettings>): Promise<StateSnapshot> {
  const res = await fetch('/api/settings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return parseJsonOrThrow<StateSnapshot>(res);
}

export async function saveOverride(payload: {
  mergeKey: string;
  preferStation?: '1' | '2' | null;
  runner?: {
    deleted?: boolean;
    name?: string;
    club?: string;
    siCard?: string;
    className?: string;
    bib?: string;
    startTime?: string;
    finishTime?: string;
    time?: string;
    status?: RunnerStatus;
  };
}): Promise<StateSnapshot> {
  const res = await fetch('/api/overrides', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<StateSnapshot>(res);
}

export async function deleteOverride(mergeKey: string): Promise<StateSnapshot> {
  const res = await fetch(`/api/overrides/${encodeURIComponent(mergeKey)}`, {
    method: 'DELETE',
  });
  return parseJsonOrThrow<StateSnapshot>(res);
}

export async function addManualEntry(payload: {
  name: string;
  club: string;
  siCard: string;
  className: string;
  bib?: string;
  startTime?: string;
  finishTime?: string;
  time: string;
  status: RunnerStatus;
}): Promise<StateSnapshot> {
  const res = await fetch('/api/manual-entries', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<StateSnapshot>(res);
}

export async function loadSampleRace(): Promise<StateSnapshot> {
  const res = await fetch('/api/sample', { method: 'POST' });
  return parseJsonOrThrow<StateSnapshot>(res);
}

export async function resetAllData(): Promise<StateSnapshot> {
  const res = await fetch('/api/reset', { method: 'POST' });
  return parseJsonOrThrow<StateSnapshot>(res);
}

export async function updateOfflineConfig(patch: Partial<OfflineConfig>): Promise<StateSnapshot> {
  const res = await fetch('/api/offline-config', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return parseJsonOrThrow<StateSnapshot>(res);
}

export async function syncOfflineFilesNow(): Promise<StateSnapshot> {
  const res = await fetch('/api/offline-config/sync-now', { method: 'POST' });
  return parseJsonOrThrow<StateSnapshot>(res);
}

