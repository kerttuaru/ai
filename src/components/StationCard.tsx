import { ClipboardPaste, Eye, EyeOff, FolderUp, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { uploadStationFile, updateStationMeta } from '../lib/api';
import { formatShortTime, pickLocalFileToWatch, supportsFileWatching, type WatchedFileHandle } from '../lib/fileWatcher';
import type { StateSnapshot, StationId, StationMeta } from '../shared/types';

interface StationCardProps {
  station: StationMeta;
  onSnapshot: (snapshot: StateSnapshot) => void;
  onOpenPaste: (stationId: StationId) => void;
  onNotify: (message: string, tone?: 'ok' | 'error') => void;
}

export function StationCard({ station, onSnapshot, onOpenPaste, onNotify }: StationCardProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [editingMeta, setEditingMeta] = useState(false);
  const [labelDraft, setLabelDraft] = useState(station.label);
  const [comDraft, setComDraft] = useState(station.comPort);
  const [watchingHandle, setWatchingHandle] = useState<WatchedFileHandle | null>(null);
  const lastModifiedRef = useRef<number>(0);

  useEffect(() => {
    if (!editingMeta) {
      setLabelDraft(station.label);
      setComDraft(station.comPort);
    }
  }, [station.label, station.comPort, editingMeta]);

  // Poll watched local file whenever active (detects SIME overwriting liveresults.htm on disk/network share)
  useEffect(() => {
    if (!watchingHandle) return;
    let active = true;

    const checkFile = async () => {
      try {
        const file = await watchingHandle.getFile();
        if (!active) return;
        if (file.lastModified !== lastModifiedRef.current) {
          lastModifiedRef.current = file.lastModified;
          setUploading(true);
          const result = await uploadStationFile(station.id, file);
          if (!active) return;
          onSnapshot(result.snapshot);
          onNotify(`Station ${station.id} auto-synced ${file.name} (${result.parsedCount} runners)`);
        }
      } catch {
        if (active) {
          onNotify(`Lost access to watched file for Station ${station.id}`, 'error');
          setWatchingHandle(null);
        }
      } finally {
        if (active) setUploading(false);
      }
    };

    void checkFile();
    const timer = window.setInterval(() => void checkFile(), 2500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [watchingHandle, station.id, onSnapshot, onNotify]);

  const handleFiles = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const res = await uploadStationFile(station.id, file);
      onSnapshot(res.snapshot);
      onNotify(`Station ${station.id}: parsed ${res.parsedCount} runners (${res.format})`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Upload failed', 'error');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleToggleWatch = async () => {
    if (watchingHandle) {
      setWatchingHandle(null);
      lastModifiedRef.current = 0;
      onNotify(`Stopped watching file on Station ${station.id}`);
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
      onNotify('Could not open file picker for watching', 'error');
    }
  };

  const handleSaveMeta = async () => {
    try {
      const snapshot = await updateStationMeta(station.id, {
        label: labelDraft.trim() || `Computer ${station.id}`,
        comPort: comDraft.trim(),
      });
      onSnapshot(snapshot);
      setEditingMeta(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update station', 'error');
    }
  };

  const handleClear = async () => {
    try {
      const res = await fetch(`/api/stations/${station.id}/results`, { method: 'DELETE' });
      const snapshot = (await res.json()) as StateSnapshot;
      if (res.ok) {
        onSnapshot(snapshot);
        onNotify(`Cleared Station ${station.id} results`);
      }
    } catch {
      onNotify('Could not clear station', 'error');
    }
  };

  const canWatch = supportsFileWatching();

  return (
    <section
      className="flex flex-col bg-white border border-slate-200 rounded-xl p-5"
      aria-label={station.label}
    >
      {/* Header Row */}
      <div className="flex items-start justify-between gap-4 mb-3">
        <div className="min-w-0 flex-1">
          {editingMeta ? (
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={labelDraft}
                onChange={(e) => setLabelDraft(e.target.value)}
                className="border border-slate-300 rounded-md px-2.5 py-1 text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
                placeholder="Station name"
                aria-label="Station name"
              />
              <input
                value={comDraft}
                onChange={(e) => setComDraft(e.target.value)}
                className="border border-slate-300 rounded-md px-2.5 py-1 text-sm font-mono text-slate-700 w-24 focus:outline-none focus:ring-2 focus:ring-orange-600"
                placeholder="COM3"
                aria-label="COM port"
              />
              <button
                type="button"
                onClick={() => void handleSaveMeta()}
                className="px-3 py-1 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setEditingMeta(false)}
                className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-baseline gap-2.5 flex-wrap">
                <h2 className="font-display text-base font-semibold text-slate-900 truncate">
                  {station.label}
                </h2>
                <button
                  type="button"
                  onClick={() => setEditingMeta(true)}
                  className="text-xs text-slate-500 hover:text-orange-700 underline-offset-2 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Edit
                </button>
              </div>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                <span>S{station.id}</span>
                {station.comPort && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span className="font-mono">{station.comPort}</span>
                  </>
                )}
                <span aria-hidden="true"> · </span>
                <span>{station.entryCount} runners</span>
                <span aria-hidden="true"> · </span>
                <span>Updated {formatShortTime(station.lastUpdatedAt)}</span>
              </p>
            </>
          )}
        </div>
        <a
          href={`/upload/${station.id}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs font-medium text-slate-600 hover:text-orange-700 whitespace-nowrap shrink-0 pt-0.5"
        >
          Open uploader
        </a>
      </div>

      {/* Dropzone */}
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
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        role="button"
        tabIndex={0}
        className={`flex-1 flex flex-col items-center justify-center text-center rounded-lg border border-dashed px-4 py-5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-600 ${
          dragging
            ? 'border-orange-600 bg-orange-50'
            : 'border-slate-300 bg-slate-50/70 hover:border-slate-400 hover:bg-slate-50'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".htm,.html,.csv,.tsv,.txt,.xml"
          className="sr-only"
          onChange={(e) => void handleFiles(e.target.files)}
        />
        <Upload className="w-5 h-5 text-slate-500 mb-2" aria-hidden="true" />
        <p className="text-sm font-medium text-slate-800">
          {uploading
            ? 'Reading results...'
            : station.lastFileName
              ? `Drop new file to update ${station.lastFileName}`
              : 'Drop SIME results file or click to browse'}
        </p>
        <p className="mt-1 text-xs text-slate-500">
          {station.lastFormat
            ? `Last format: ${station.lastFormat} · Encoding: ${station.lastEncoding ?? 'utf-8'}`
            : 'Supports .htm, .html, .csv, .txt, and IOF .xml'}
        </p>
      </div>

      {/* Controls */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          {canWatch ? (
            <button
              type="button"
              onClick={() => void handleToggleWatch()}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                watchingHandle
                  ? 'border-orange-600 bg-orange-50 text-orange-800'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {watchingHandle ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {watchingHandle ? `Stop watching ${watchingHandle.name}` : 'Watch local file'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FolderUp className="w-3.5 h-3.5" />
              Choose file
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenPaste(station.id)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            Paste data
          </button>
        </div>
        {station.entryCount > 0 && (
          <button
            type="button"
            onClick={() => void handleClear()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-slate-500 hover:text-red-700 whitespace-nowrap shrink-0 cursor-pointer"
            title="Clear this station's results"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear
          </button>
        )}
      </div>
    </section>
  );
}
