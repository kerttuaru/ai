import { ArrowLeft, Eye, EyeOff, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { fetchState, subscribeToState, uploadStationFile } from '../lib/api';
import { formatShortTime, pickLocalFileToWatch, supportsFileWatching, type WatchedFileHandle } from '../lib/fileWatcher';
import type { StateSnapshot, StationId } from '../shared/types';

interface StationUploaderPageProps {
  stationId: StationId;
}

export function StationUploaderPage({ stationId }: StationUploaderPageProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [snapshot, setSnapshot] = useState<StateSnapshot | null>(null);
  const [dragging, setDragging] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [watchingHandle, setWatchingHandle] = useState<WatchedFileHandle | null>(null);
  const lastModifiedRef = useRef<number>(0);

  useEffect(() => {
    void fetchState().then(setSnapshot).catch(() => {});
    return subscribeToState(setSnapshot);
  }, []);

  useEffect(() => {
    if (!watchingHandle) return;
    let active = true;

    const poll = async () => {
      try {
        const file = await watchingHandle.getFile();
        if (!active) return;
        if (file.lastModified !== lastModifiedRef.current) {
          lastModifiedRef.current = file.lastModified;
          setUploading(true);
          setErrorMessage(null);
          const res = await uploadStationFile(stationId, file);
          if (!active) return;
          setSnapshot(res.snapshot);
          setStatusMessage(`Auto-synced ${file.name} (${res.parsedCount} runners) at ${formatShortTime(new Date().toISOString())}`);
        }
      } catch {
        if (active) {
          setErrorMessage('Lost access to watched file. Click Watch local file again.');
          setWatchingHandle(null);
        }
      } finally {
        if (active) setUploading(false);
      }
    };

    void poll();
    const timer = window.setInterval(() => void poll(), 2000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [watchingHandle, stationId]);

  const handleFiles = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setUploading(true);
    setErrorMessage(null);
    try {
      const res = await uploadStationFile(stationId, file);
      setSnapshot(res.snapshot);
      setStatusMessage(`Uploaded ${file.name} — ${res.parsedCount} runners merged into liveresults.htm`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleWatch = async () => {
    if (watchingHandle) {
      setWatchingHandle(null);
      lastModifiedRef.current = 0;
      setStatusMessage('Stopped automatic file watching.');
      return;
    }
    try {
      const handle = await pickLocalFileToWatch();
      if (handle) {
        lastModifiedRef.current = 0;
        setWatchingHandle(handle);
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setErrorMessage('Could not start local file watch.');
    }
  };

  const station = snapshot?.state.stations[stationId];

  return (
    <div className="min-h-screen bg-[#F4F6F8] text-slate-900 flex flex-col">
      <header className="bg-white border-b border-slate-200 px-6 py-4">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-4">
          <a href="/" className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            SplitMerge Live
          </a>
          <a
            href="/"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to console
          </a>
        </div>
      </header>

      <main className="flex-1 max-w-2xl w-full mx-auto px-6 py-10">
        <div className="bg-white border border-slate-200 rounded-xl p-8">
          <h1 className="font-display text-2xl font-semibold text-slate-900">
            {station?.label ?? `Computer ${stationId}`}
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Dedicated uploader for readout station {stationId}
            {station?.comPort ? ` (${station.comPort})` : ''}. Every update merges straight into the shared <span className="font-mono text-slate-800">liveresults.htm</span> file.
          </p>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              void handleFiles(e.dataTransfer.files);
            }}
            onClick={() => inputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                inputRef.current?.click();
              }
            }}
            className={`mt-6 flex flex-col items-center justify-center text-center rounded-xl border-2 border-dashed px-6 py-14 cursor-pointer transition-colors ${
              dragging
                ? 'border-orange-600 bg-orange-50'
                : 'border-slate-300 bg-slate-50 hover:border-slate-400'
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".htm,.html,.csv,.tsv,.txt,.xml"
              className="sr-only"
              onChange={(e) => void handleFiles(e.target.files)}
            />
            <Upload className="w-7 h-7 text-slate-500 mb-3" aria-hidden="true" />
            <p className="text-base font-medium text-slate-900">
              {uploading ? 'Sending results...' : 'Drop SIME file here or click to select'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Accepts .htm, .html, .csv, .txt, and IOF .xml
            </p>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            {supportsFileWatching() ? (
              <button
                type="button"
                onClick={() => void handleWatch()}
                className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border transition-colors cursor-pointer ${
                  watchingHandle
                    ? 'border-orange-600 bg-orange-50 text-orange-800'
                    : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                }`}
              >
                {watchingHandle ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                {watchingHandle ? `Stop watching ${watchingHandle.name}` : 'Watch local SIME file automatically'}
              </button>
            ) : (
              <span className="text-xs text-slate-500">
                Tip: Use Chrome or Edge to auto-watch a local file, or run the PowerShell script from the console.
              </span>
            )}

            <a
              href="/liveresults.htm"
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm font-medium text-orange-700 hover:underline underline-offset-2 whitespace-nowrap shrink-0"
            >
              View combined liveresults.htm
            </a>
          </div>

          {statusMessage && (
            <p className="mt-5 text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-2.5">
              {statusMessage}
            </p>
          )}
          {errorMessage && (
            <p className="mt-5 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5">
              {errorMessage}
            </p>
          )}

          {station && (
            <div className="mt-6 pt-5 border-t border-slate-100 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2 tabular-nums">
              <span>Current station count: {station.entryCount} runners</span>
              <span>Last synced: {formatShortTime(station.lastUpdatedAt)}</span>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
