import { Check, Copy, Download, ExternalLink, FolderSync, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { syncOfflineFilesNow, updateOfflineConfig } from '../lib/api';
import { downloadTextFile, formatShortTime } from '../lib/fileWatcher';
import type { StateSnapshot, StationId } from '../shared/types';
import { buildCurlCommand, buildPowerShellWatcher, buildPythonWatcher } from '../shared/watcherScripts';

interface StationsSetupViewProps {
  snapshot: StateSnapshot;
  onSnapshot: (snapshot: StateSnapshot) => void;
  onNotify: (message: string, tone?: 'ok' | 'error') => void;
}

export function StationsSetupView({ snapshot, onSnapshot, onNotify }: StationsSetupViewProps) {
  const { stations, offlineConfig } = snapshot.state;
  const watchStatus = snapshot.watchStatus;
  const network = snapshot.network;
  const port = network?.port ?? 3000;

  const detectedDefaultBase =
    network?.primaryIp
      ? `http://${network.primaryIp}:${port}`
      : typeof window !== 'undefined'
        ? window.location.origin
        : 'http://192.168.10.1:3000';

  const [baseUrlOverride, setBaseUrlOverride] = useState(detectedDefaultBase);
  const [station1Path, setStation1Path] = useState(offlineConfig.station1FilePath);
  const [station2Path, setStation2Path] = useState(offlineConfig.station2FilePath);
  const [outputPath, setOutputPath] = useState(offlineConfig.outputFilePath);
  const [pollSeconds, setPollSeconds] = useState(offlineConfig.pollSeconds || 2);
  const [savingPaths, setSavingPaths] = useState(false);
  const [syncingNow, setSyncingNow] = useState(false);

  const [selectedStation, setSelectedStation] = useState<StationId>('2');
  const [scriptLang, setScriptLang] = useState<'powershell' | 'python' | 'curl'>('powershell');
  const [scriptFilePath, setScriptFilePath] = useState('C:\\SIME\\liveresults.htm');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    setStation1Path(offlineConfig.station1FilePath);
    setStation2Path(offlineConfig.station2FilePath);
    setOutputPath(offlineConfig.outputFilePath);
    setPollSeconds(offlineConfig.pollSeconds || 2);
  }, [
    offlineConfig.station1FilePath,
    offlineConfig.station2FilePath,
    offlineConfig.outputFilePath,
    offlineConfig.pollSeconds,
  ]);

  const effectiveBaseUrl = baseUrlOverride.trim().replace(/\/+$/, '') || detectedDefaultBase;

  const scriptText =
    scriptLang === 'powershell'
      ? buildPowerShellWatcher(effectiveBaseUrl, selectedStation, scriptFilePath, pollSeconds)
      : scriptLang === 'python'
        ? buildPythonWatcher(effectiveBaseUrl, selectedStation, scriptFilePath, pollSeconds)
        : buildCurlCommand(effectiveBaseUrl, selectedStation, scriptFilePath);

  const scriptFileName =
    scriptLang === 'powershell'
      ? `watch_station_${selectedStation}.ps1`
      : scriptLang === 'python'
        ? `watch_station_${selectedStation}.py`
        : `push_station_${selectedStation}.sh`;

  const copyText = async (id: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      onNotify(`Copied ${label}`);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      onNotify('Could not copy to clipboard', 'error');
    }
  };

  const handleSaveOfflineConfig = async (enableWatch?: boolean) => {
    setSavingPaths(true);
    try {
      const next = await updateOfflineConfig({
        station1FilePath: station1Path.trim(),
        station2FilePath: station2Path.trim(),
        outputFilePath: outputPath.trim(),
        pollSeconds: Math.max(1, Math.min(30, Number(pollSeconds) || 2)),
        ...(enableWatch !== undefined ? { watchEnabled: enableWatch } : {}),
      });
      onSnapshot(next);
      onNotify(
        enableWatch === true
          ? 'Auto-sync started — watching configured files'
          : enableWatch === false
            ? 'Auto-sync paused'
            : 'Saved offline folder paths',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save offline paths', 'error');
    } finally {
      setSavingPaths(false);
    }
  };

  const handleSyncNow = async () => {
    setSyncingNow(true);
    try {
      const next = await syncOfflineFilesNow();
      onSnapshot(next);
      onNotify('Checked both file paths and refreshed liveresults.htm');
    } catch {
      onNotify('Could not sync watched files', 'error');
    } finally {
      setSyncingNow(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Simple 4-Step Offline Ethernet Checklist */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-slate-900">
              Offline Ethernet cable setup (simple steps)
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              No internet is needed on race day. Run this app on Computer 1 and connect Computer 2 with any standard Ethernet cable.
            </p>
          </div>
          <a
            href="/api/download/project.zip"
            download="splitmerge-live-offline.zip"
            onClick={() => onNotify('Downloading splitmerge-live-offline.zip')}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            Download offline app (.zip)
          </a>
        </div>

        <ol className="mt-5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5 text-sm">
          <li className="space-y-1.5">
            <p className="text-xs font-semibold text-orange-700 tabular-nums">01. Plug in cable</p>
            <p className="font-medium text-slate-900">Connect Laptop 1 &amp; Laptop 2</p>
            <p className="text-xs text-slate-600 leading-relaxed">
              Plug an Ethernet cable directly between both laptops. If setting manual IPv4 addresses, use <span className="font-mono text-slate-800">192.168.10.1</span> on Laptop 1 and <span className="font-mono text-slate-800">192.168.10.2</span> on Laptop 2 (subnet <span className="font-mono text-slate-800">255.255.255.0</span>).
            </p>
          </li>

          <li className="space-y-1.5">
            <p className="text-xs font-semibold text-orange-700 tabular-nums">02. Start on Laptop 1</p>
            <p className="font-medium text-slate-900">Double-click START_OFFLINE.bat</p>
            <p className="text-xs text-slate-600 leading-relaxed">
              Run <span className="font-mono text-slate-800">SETUP_FIRST_TIME.bat</span> once while online beforehand. On race day, double-click <span className="font-mono text-slate-800">START_OFFLINE.bat</span> and keep the window open.
            </p>
          </li>

          <li className="space-y-1.5">
            <p className="text-xs font-semibold text-orange-700 tabular-nums">03. Link Laptop 2</p>
            <p className="font-medium text-slate-900">Share folder or open uploader</p>
            <p className="text-xs text-slate-600 leading-relaxed">
              Either enter both SIME file paths right below (e.g. <span className="font-mono text-slate-800">\\192.168.10.2\SIME\liveresults.htm</span>), or open <span className="font-mono text-slate-800">{effectiveBaseUrl}/upload/2</span> on Laptop 2.
            </p>
          </li>

          <li className="space-y-1.5">
            <p className="text-xs font-semibold text-orange-700 tabular-nums">04. Display results</p>
            <p className="font-medium text-slate-900">Open liveresults.htm</p>
            <p className="text-xs text-slate-600 leading-relaxed">
              Press <span className="font-medium text-slate-800">Open liveresults.htm</span> on your display screen — or set an auto-save output path below so it updates directly on disk every time a runner finishes.
            </p>
          </li>
        </ol>
      </section>

      {/* Server-Side Direct File Watching & Auto-Save (Ideal for Offline Ethernet) */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h3 className="font-display text-lg font-semibold text-slate-900">
              Automatic folder sync &amp; auto-save (runs on Laptop 1)
            </h3>
            <p className="mt-1 text-sm text-slate-600">
              Point directly to SIME&apos;s output files on Laptop 1 and over the Ethernet cable share from Laptop 2. The merged <span className="font-mono text-slate-800">liveresults.htm</span> updates automatically without keeping extra browser tabs open.
            </p>
          </div>
          <p className="text-xs font-medium text-slate-600 tabular-nums pt-1">
            Status: {offlineConfig.watchEnabled ? `Watching every ${offlineConfig.pollSeconds}s` : 'Paused'}
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <label className="block">
            <span className="text-xs font-medium text-slate-700">Station 1 file path (this laptop)</span>
            <input
              value={station1Path}
              onChange={(e) => setStation1Path(e.target.value)}
              placeholder="C:\SIME\liveresults.htm"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-orange-600"
            />
            <span className="mt-1 block text-xs text-slate-500 tabular-nums">
              {watchStatus?.['1'].lastError
                ? watchStatus['1'].lastError
                : watchStatus?.['1'].lastSyncedAt
                  ? `Synced ${formatShortTime(watchStatus['1'].lastSyncedAt)} · ${watchStatus['1'].lastParsedCount ?? 0} runners`
                  : 'Leave blank if uploading manually or via browser'}
            </span>
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-700">Station 2 file path (shared folder over cable)</span>
            <input
              value={station2Path}
              onChange={(e) => setStation2Path(e.target.value)}
              placeholder="\\192.168.10.2\SIME\liveresults.htm"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-orange-600"
            />
            <span className="mt-1 block text-xs text-slate-500 tabular-nums">
              {watchStatus?.['2'].lastError
                ? watchStatus['2'].lastError
                : watchStatus?.['2'].lastSyncedAt
                  ? `Synced ${formatShortTime(watchStatus['2'].lastSyncedAt)} · ${watchStatus['2'].lastParsedCount ?? 0} runners`
                  : 'Example: \\\\192.168.10.2\\SIME\\liveresults.htm'}
            </span>
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-700">Auto-save combined liveresults.htm to disk (optional)</span>
            <input
              value={outputPath}
              onChange={(e) => setOutputPath(e.target.value)}
              placeholder="C:\SIME\merged\liveresults.htm"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-orange-600"
            />
            <span className="mt-1 block text-xs text-slate-500 tabular-nums">
              {watchStatus?.output.lastError
                ? watchStatus.output.lastError
                : watchStatus?.output.lastWrittenAt
                  ? `Saved to disk at ${formatShortTime(watchStatus.output.lastWrittenAt)}`
                  : 'Updates automatically whenever either computer adds a result'}
            </span>
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-700">Check interval (seconds)</span>
            <input
              type="number"
              min={1}
              max={30}
              value={pollSeconds}
              onChange={(e) => setPollSeconds(Number(e.target.value) || 2)}
              className="mt-1 w-full max-w-[140px] rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-orange-600"
            />
            <span className="mt-1 block text-xs text-slate-500">
              Recommended: 2 seconds for sprint finishes
            </span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            disabled={savingPaths}
            onClick={() => void handleSaveOfflineConfig(!offlineConfig.watchEnabled)}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              offlineConfig.watchEnabled
                ? 'bg-orange-700 text-white hover:bg-orange-800'
                : 'bg-slate-900 text-white hover:bg-slate-800'
            }`}
          >
            <FolderSync className="w-4 h-4" />
            {offlineConfig.watchEnabled ? 'Pause auto-sync' : 'Start auto-sync'}
          </button>

          <button
            type="button"
            disabled={savingPaths}
            onClick={() => void handleSaveOfflineConfig()}
            className="px-4 py-2 text-sm font-medium border border-slate-300 bg-white text-slate-800 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Save paths
          </button>

          <button
            type="button"
            disabled={syncingNow || (!station1Path.trim() && !station2Path.trim())}
            onClick={() => void handleSyncNow()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium border border-slate-200 bg-white text-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingNow ? 'animate-spin' : ''}`} />
            Sync now
          </button>
        </div>
      </section>

      {/* Network Address Picker + Direct Uploader Links */}
      <section className="space-y-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex-1 min-w-[260px]">
              <h3 className="font-display text-base font-semibold text-slate-900">
                Laptop 1 address (used in Laptop 2 links &amp; scripts)
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Pick the Ethernet IP detected on this laptop, or type <span className="font-mono">http://192.168.10.1:{port}</span> manually.
              </p>
            </div>
            <input
              value={baseUrlOverride}
              onChange={(e) => setBaseUrlOverride(e.target.value)}
              aria-label="Server base URL"
              className="w-full sm:w-80 rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-orange-600"
            />
          </div>

          {network && network.addresses.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-xs text-slate-500">Detected:</span>
              {network.addresses.map((addr) => {
                const candidate = `http://${addr.address}:${port}`;
                const active = effectiveBaseUrl === candidate;
                return (
                  <button
                    key={`${addr.name}-${addr.address}`}
                    type="button"
                    onClick={() => setBaseUrlOverride(candidate)}
                    className={`px-2.5 py-1 text-xs font-mono rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {addr.address} ({addr.name})
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(['1', '2'] as const).map((id) => {
            const st = stations[id];
            const uploadUrl = `${effectiveBaseUrl}/upload/${id}`;
            const apiUrl = `${effectiveBaseUrl}/api/stations/${id}/results`;
            return (
              <div key={id} className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-3">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    {st.label}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    <span>Station {id}</span>
                    {st.comPort && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono">{st.comPort}</span>
                      </>
                    )}
                    <span aria-hidden="true"> · </span>
                    <span>{st.entryCount} runners loaded</span>
                  </p>
                </div>

                <div className="space-y-2 text-xs">
                  <div>
                    <span className="text-slate-500 block mb-1">Open this link in Chrome/Edge on Laptop {id}:</span>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 truncate rounded-md bg-slate-50 border border-slate-200 px-2.5 py-1.5 font-mono text-slate-800">
                        {uploadUrl}
                      </code>
                      <button
                        type="button"
                        onClick={() => void copyText(`up-${id}`, uploadUrl, `Station ${id} uploader URL`)}
                        className="p-1.5 border border-slate-200 rounded-md hover:bg-slate-50 text-slate-600 cursor-pointer shrink-0"
                        title="Copy uploader URL"
                      >
                        {copiedId === `up-${id}` ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                      <a
                        href={`/upload/${id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-1.5 border border-slate-200 rounded-md hover:bg-slate-50 text-slate-600 shrink-0"
                        title="Open uploader page"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>

                  <div>
                    <span className="text-slate-500 block mb-1">Direct upload endpoint:</span>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 truncate rounded-md bg-slate-50 border border-slate-200 px-2.5 py-1.5 font-mono text-slate-800">
                        {apiUrl}
                      </code>
                      <button
                        type="button"
                        onClick={() => void copyText(`api-${id}`, apiUrl, `Station ${id} API URL`)}
                        className="p-1.5 border border-slate-200 rounded-md hover:bg-slate-50 text-slate-600 cursor-pointer shrink-0"
                        title="Copy API URL"
                      >
                        {copiedId === `api-${id}` ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Auto-Watcher Script Generator */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
          <div>
            <h3 className="font-display text-lg font-semibold text-slate-900">
              Optional watcher script (if not sharing Windows folders)
            </h3>
            <p className="mt-1 text-sm text-slate-600">
              Pre-filled with <span className="font-mono text-slate-800">{effectiveBaseUrl}</span>. Run on Laptop {selectedStation} to push SIME&apos;s output file over the Ethernet cable whenever it updates.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['1', '2'] as const).map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => setSelectedStation(id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedStation === id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Station {id}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
          <label className="block sm:col-span-2">
            <span className="text-xs font-medium text-slate-700">Path to SIME output file on Laptop {selectedStation}</span>
            <input
              value={scriptFilePath}
              onChange={(e) => setScriptFilePath(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-orange-600"
              placeholder="C:\SIME\liveresults.htm"
            />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-700">Check interval (seconds)</span>
            <input
              type="number"
              min={1}
              max={60}
              value={pollSeconds}
              onChange={(e) => setPollSeconds(Number(e.target.value) || 2)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-orange-600"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'powershell', label: 'Windows PowerShell' },
                { id: 'python', label: 'Python' },
                { id: 'curl', label: 'curl one-liner' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setScriptLang(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  scriptLang === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void copyText('script', scriptText, scriptFileName)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md hover:bg-slate-50 text-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedId === 'script' ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
              Copy script
            </button>
            <button
              type="button"
              onClick={() => {
                downloadTextFile(scriptFileName, scriptText);
                onNotify(`Downloaded ${scriptFileName}`);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download {scriptFileName}
            </button>
          </div>
        </div>

        <pre className="w-full overflow-x-auto rounded-lg bg-slate-950 text-slate-100 p-4 text-xs font-mono leading-relaxed">
          <code>{scriptText}</code>
        </pre>

        <p className="mt-3 text-xs text-slate-500">
          {scriptLang === 'powershell' &&
            `On Windows Laptop ${selectedStation}, right-click ${scriptFileName} and choose "Run with PowerShell" (or run: powershell -ExecutionPolicy Bypass -File .\\${scriptFileName}).`}
          {scriptLang === 'python' &&
            `Runs on Windows, macOS, or Linux with standard Python 3 (no extra packages): python3 ${scriptFileName}`}
          {scriptLang === 'curl' &&
            'Run anytime to push a single file update over the cable.'}
        </p>
      </section>
    </div>
  );
}
