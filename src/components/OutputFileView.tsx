import { Check, Code2, Copy, Download, ExternalLink } from 'lucide-react';
import { useMemo, useState } from 'react';
import { updateSettings } from '../lib/api';
import { downloadTextFile } from '../lib/fileWatcher';
import { generateLiveResultsHtml } from '../shared/htmlGenerator';
import type {
  ConflictStrategy,
  DedupeKey,
  EventSettings,
  MergeOutput,
  OutputTheme,
  StateSnapshot,
  StationId,
  StationMeta,
} from '../shared/types';

interface OutputFileViewProps {
  settings: EventSettings;
  stations: Record<StationId, StationMeta>;
  merged: MergeOutput;
  onSnapshot: (snapshot: StateSnapshot) => void;
  onNotify: (message: string, tone?: 'ok' | 'error') => void;
}

export function OutputFileView({
  settings,
  stations,
  merged,
  onSnapshot,
  onNotify,
}: OutputFileViewProps) {
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedHtml, setCopiedHtml] = useState(false);
  const [showRaw, setShowRaw] = useState(false);

  const liveUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/liveresults.htm`
      : 'http://localhost:3000/liveresults.htm';

  const generatedHtml = useMemo(
    () => generateLiveResultsHtml(settings, stations, merged),
    [settings, stations, merged],
  );

  const patchSetting = async (patch: Partial<EventSettings>) => {
    try {
      const snapshot = await updateSettings(patch);
      onSnapshot(snapshot);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save setting', 'error');
    }
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(liveUrl);
      setCopiedUrl(true);
      onNotify('Copied live liveresults.htm URL');
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      onNotify('Could not copy URL', 'error');
    }
  };

  const handleCopyHtml = async () => {
    try {
      await navigator.clipboard.writeText(generatedHtml);
      setCopiedHtml(true);
      onNotify('Copied full HTML source');
      window.setTimeout(() => setCopiedHtml(false), 2000);
    } catch {
      onNotify('Could not copy HTML', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Live Endpoint Banner */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Live auto-refreshing output file
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Point any arena screen, TV browser, or participant phone to this URL — or download the standalone file for offline/FTP hosting.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <code className="rounded-md bg-slate-50 border border-slate-200 px-3 py-1.5 text-xs font-mono text-slate-800 truncate max-w-full">
              {liveUrl}
            </code>
            <button
              type="button"
              onClick={() => void handleCopyUrl()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md hover:bg-slate-50 text-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
              Copy URL
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <a
            href="/liveresults.htm"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium border border-slate-300 text-slate-800 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <ExternalLink className="w-4 h-4" />
            Open live display
          </a>
          <button
            type="button"
            onClick={() => {
              downloadTextFile('liveresults.htm', generatedHtml, 'text/html;charset=utf-8');
              onNotify('Downloaded liveresults.htm');
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Download liveresults.htm
          </button>
        </div>
      </section>

      {/* Split Configurator + Live Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <h3 className="font-display text-base font-semibold text-slate-900">
            Display &amp; merge settings
          </h3>

          <div className="space-y-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Event title</span>
              <input
                value={settings.eventTitle}
                onChange={(e) => void patchSetting({ eventTitle: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-700">Subtitle</span>
              <input
                value={settings.eventSubtitle}
                onChange={(e) => void patchSetting({ eventSubtitle: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-medium text-slate-700">Venue</span>
                <input
                  value={settings.venue}
                  onChange={(e) => void patchSetting({ venue: e.target.value })}
                  placeholder="City Park"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-slate-700">Date</span>
                <input
                  type="date"
                  value={settings.eventDate}
                  onChange={(e) => void patchSetting({ eventDate: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
              </label>
            </div>
          </div>

          <div className="border-t border-slate-100 pt-4 space-y-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Auto-refresh interval</span>
              <select
                value={settings.refreshIntervalSeconds}
                onChange={(e) => void patchSetting({ refreshIntervalSeconds: Number(e.target.value) })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-600"
              >
                <option value={5}>Every 5 seconds</option>
                <option value={10}>Every 10 seconds</option>
                <option value={15}>Every 15 seconds</option>
                <option value={30}>Every 30 seconds</option>
                <option value={60}>Every 60 seconds</option>
                <option value={0}>Manual refresh only</option>
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-700">HTML theme</span>
              <select
                value={settings.outputTheme}
                onChange={(e) => void patchSetting({ outputTheme: e.target.value as OutputTheme })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-600"
              >
                <option value="arena-light">Arena Light (daylight / web)</option>
                <option value="arena-dark">Arena Dark (projector / evening)</option>
                <option value="compact-print">Compact Print (dense sheet)</option>
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-700">Duplicate matching key</span>
              <select
                value={settings.dedupeKey}
                onChange={(e) => void patchSetting({ dedupeKey: e.target.value as DedupeKey })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-600"
              >
                <option value="si_then_name">SI Card first, then Name + Class</option>
                <option value="name_class">Name + Class only</option>
                <option value="si_only">SI Card only</option>
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-700">Conflict rule</span>
              <select
                value={settings.conflictStrategy}
                onChange={(e) => void patchSetting({ conflictStrategy: e.target.value as ConflictStrategy })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-600"
              >
                <option value="latest">Latest readout wins</option>
                <option value="valid_first">Valid OK result over error</option>
                <option value="fastest">Fastest time wins</option>
                <option value="station_1">Always prefer Station 1</option>
                <option value="station_2">Always prefer Station 2</option>
              </select>
            </label>
          </div>

          <div className="border-t border-slate-100 pt-4 space-y-2.5 text-sm text-slate-700">
            <p className="text-xs font-medium text-slate-500">Visible columns &amp; behavior</p>
            {(
              [
                ['showClub', 'Show club column'],
                ['showSiCard', 'Show SI card number'],
                ['showSource', 'Show source station (S1 / S2)'],
                ['showClockTimes', 'Show start & finish clock times'],
                ['showBib', 'Show bib number column'],
                ['showClassNav', 'Show class jump bar'],
                ['enableAutoScroll', 'Auto-scroll smoothly on arena screens'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings[key]}
                  onChange={(e) => void patchSetting({ [key]: e.target.checked })}
                  className="rounded border-slate-300 accent-orange-700"
                />
                <span>{label}</span>
              </label>
            ))}

            {settings.enableAutoScroll && (
              <label className="block pt-1 pl-6">
                <span className="text-xs text-slate-600">Scroll speed ({settings.autoScrollSpeed} px/s)</span>
                <input
                  type="range"
                  min={15}
                  max={100}
                  value={settings.autoScrollSpeed}
                  onChange={(e) => void patchSetting({ autoScrollSpeed: Number(e.target.value) })}
                  className="mt-1 w-full accent-orange-700"
                />
              </label>
            )}
          </div>

          <label className="block border-t border-slate-100 pt-4">
            <span className="text-xs font-medium text-slate-700">Footer note</span>
            <input
              value={settings.footerNote}
              onChange={(e) => void patchSetting({ footerNote: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
            />
          </label>
        </section>

        <section className="xl:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-slate-200 bg-slate-50/80">
            <div className="text-xs text-slate-600 tabular-nums">
              <span className="font-semibold text-slate-900">liveresults.htm preview</span>
              <span aria-hidden="true"> · </span>
              <span>{(generatedHtml.length / 1024).toFixed(1)} KB standalone</span>
              <span aria-hidden="true"> · </span>
              <span>{settings.refreshIntervalSeconds > 0 ? `meta refresh ${settings.refreshIntervalSeconds}s` : 'manual refresh'}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyHtml()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium border border-slate-200 bg-white rounded-md hover:bg-slate-50 text-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedHtml ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                Copy HTML
              </button>
              <button
                type="button"
                onClick={() => setShowRaw((v) => !v)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium border border-slate-200 bg-white rounded-md hover:bg-slate-50 text-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Code2 className="w-3.5 h-3.5" />
                {showRaw ? 'Show preview' : 'View HTML'}
              </button>
            </div>
          </div>

          {showRaw ? (
            <pre className="p-4 text-xs font-mono bg-slate-950 text-slate-100 overflow-auto h-[680px] leading-relaxed">
              <code>{generatedHtml}</code>
            </pre>
          ) : (
            <iframe
              title="Preview of liveresults.htm"
              srcDoc={generatedHtml}
              sandbox=""
              className="w-full h-[680px] border-0 bg-white"
            />
          )}
        </section>
      </div>
    </div>
  );
}
