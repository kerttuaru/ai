import { Download, ExternalLink, Plus, RotateCcw, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ConflictsView } from './components/ConflictsView';
import { OutputFileView } from './components/OutputFileView';
import { PasteModal } from './components/PasteModal';
import { ResultsTable } from './components/ResultsTable';
import { RunnerModal } from './components/RunnerModal';
import { StationCard } from './components/StationCard';
import { StationsSetupView } from './components/StationsSetupView';
import { StationUploaderPage } from './components/StationUploaderPage';
import { fetchState, loadSampleRace, resetAllData, subscribeToState, updateSettings } from './lib/api';
import { downloadTextFile, formatShortTime } from './lib/fileWatcher';
import { generateLiveResultsHtml } from './shared/htmlGenerator';
import type { ConflictStrategy, MergedRunner, StateSnapshot, StationId } from './shared/types';

type ActiveTab = 'live' | 'stations' | 'conflicts' | 'output';

interface ToastState {
  message: string;
  tone: 'ok' | 'error';
}

export default function App() {
  // Handle dedicated volunteer uploader routes (/upload/1 and /upload/2)
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
  if (pathname === '/upload/1') return <StationUploaderPage stationId="1" />;
  if (pathname === '/upload/2') return <StationUploaderPage stationId="2" />;

  return <OperatorConsole />;
}

function OperatorConsole() {
  const [snapshot, setSnapshot] = useState<StateSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<ActiveTab>('live');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedClass, setSelectedClass] = useState('__all__');
  const [pasteStation, setPasteStation] = useState<StationId | null>(null);
  const [runnerModalOpen, setRunnerModalOpen] = useState(false);
  const [editingRunner, setEditingRunner] = useState<MergedRunner | null>(null);
  const [highlightConflictKey, setHighlightConflictKey] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const notify = useCallback((message: string, tone: 'ok' | 'error' = 'ok') => {
    setToast({ message, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    let active = true;
    fetchState()
      .then((data) => {
        if (active) {
          setSnapshot(data);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) setLoading(false);
      });

    const unsubscribe = subscribeToState((next) => {
      if (active) {
        setSnapshot(next);
        setLoading(false);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // Reset selected class if that class disappears after re-import
  useEffect(() => {
    if (!snapshot || selectedClass === '__all__') return;
    const exists = snapshot.merged.classes.some((c) => c.className === selectedClass);
    if (!exists) setSelectedClass('__all__');
  }, [snapshot, selectedClass]);

  const liveHtml = useMemo(() => {
    if (!snapshot) return '';
    return generateLiveResultsHtml(snapshot.state.settings, snapshot.state.stations, snapshot.merged);
  }, [snapshot]);

  const handleDownloadHtml = () => {
    if (!liveHtml) return;
    downloadTextFile('liveresults.htm', liveHtml, 'text/html;charset=utf-8');
    notify('Downloaded liveresults.htm');
  };

  const handleLoadSample = async () => {
    try {
      const next = await loadSampleRace();
      setSnapshot(next);
      setSelectedClass('__all__');
      notify('Loaded sample race from Computer 1 (HTML) and Computer 2 (CSV)');
    } catch {
      notify('Could not load sample race', 'error');
    }
  };

  const handleReset = async () => {
    if (!confirmReset) {
      setConfirmReset(true);
      window.setTimeout(() => setConfirmReset(false), 4000);
      return;
    }
    try {
      const next = await resetAllData();
      setSnapshot(next);
      setConfirmReset(false);
      setSelectedClass('__all__');
      setSearchQuery('');
      notify('Cleared all station results');
    } catch {
      notify('Could not reset event', 'error');
    }
  };

  const handleStrategyChange = async (strategy: ConflictStrategy) => {
    try {
      const next = await updateSettings({ conflictStrategy: strategy });
      setSnapshot(next);
    } catch {
      notify('Could not update merge rule', 'error');
    }
  };

  const unresolvedConflicts = snapshot?.merged.summary.unresolvedConflictCount ?? 0;

  return (
    <div className="min-h-screen bg-[#F4F6F8] text-slate-900 flex flex-col">
      {/* Strict 3-zone Top Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-6 py-3.5">
        <div className="max-w-[1280px] mx-auto flex items-center justify-between gap-8">
          {/* Zone 1: Single brand wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('live')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            SplitMerge Live
          </button>

          {/* Zone 2: Clean text nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium" aria-label="Main navigation">
            {(
              [
                { id: 'live', label: 'Merge & Live' },
                { id: 'stations', label: 'Stations & Scripts' },
                {
                  id: 'conflicts',
                  label: unresolvedConflicts > 0 ? `Conflicts (${unresolvedConflicts})` : 'Conflicts',
                },
                { id: 'output', label: 'Output File' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  if (item.id !== 'conflicts') setHighlightConflictKey(null);
                }}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === item.id
                    ? 'border-orange-700 text-slate-900'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Single primary CTA */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleDownloadHtml}
              disabled={!snapshot}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Download liveresults.htm
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Tab Bar */}
      <nav className="md:hidden bg-white border-b border-slate-200 px-4 flex items-center gap-5 overflow-x-auto text-sm font-medium">
        {(
          [
            { id: 'live', label: 'Live' },
            { id: 'stations', label: 'Stations' },
            {
              id: 'conflicts',
              label: unresolvedConflicts > 0 ? `Conflicts (${unresolvedConflicts})` : 'Conflicts',
            },
            { id: 'output', label: 'Output' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveTab(item.id)}
            className={`py-3 border-b-2 whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === item.id
                ? 'border-orange-700 text-slate-900'
                : 'border-transparent text-slate-600'
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {/* Inline Feedback Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 rounded-lg px-4 py-2.5 text-sm font-medium shadow-md border ${
            toast.tone === 'error'
              ? 'bg-red-900 text-white border-red-800'
              : 'bg-slate-900 text-white border-slate-800'
          }`}
        >
          {toast.message}
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-[1280px] w-full mx-auto px-6 py-7">
        {loading || !snapshot ? (
          <div className="space-y-6">
            <div className="h-12 w-72 bg-slate-200/70 rounded-lg animate-pulse" />
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="h-52 bg-white border border-slate-200 rounded-xl animate-pulse" />
              <div className="h-52 bg-white border border-slate-200 rounded-xl animate-pulse" />
            </div>
            <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
          </div>
        ) : (
          <>
            {activeTab === 'live' && (
              <div className="space-y-6">
                {/* Event Title & Unboxed Summary Strip */}
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 [text-wrap:balance]">
                      {snapshot.state.settings.eventTitle}
                    </h1>
                    <p className="mt-1.5 text-sm text-slate-500 tabular-nums">
                      <span>{snapshot.merged.summary.classCount} classes</span>
                      <span aria-hidden="true"> · </span>
                      <span>{snapshot.merged.summary.finishedCount} finished</span>
                      <span aria-hidden="true"> · </span>
                      <span>{snapshot.merged.summary.totalRunners} total</span>
                      {snapshot.merged.summary.conflictCount > 0 && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <button
                            type="button"
                            onClick={() => setActiveTab('conflicts')}
                            className="font-medium text-orange-700 hover:underline underline-offset-2 cursor-pointer"
                          >
                            {snapshot.merged.summary.conflictCount} duplicate conflicts
                          </button>
                        </>
                      )}
                      {snapshot.state.lastMergedAt && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span>Merged {formatShortTime(snapshot.state.lastMergedAt)}</span>
                        </>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href="/liveresults.htm"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      Open liveresults.htm
                    </a>
                    <button
                      type="button"
                      onClick={() => void handleReset()}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 cursor-pointer ${
                        confirmReset
                          ? 'border-red-600 bg-red-50 text-red-800'
                          : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                      }`}
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      {confirmReset ? 'Click again to clear all' : 'Clear all'}
                    </button>
                  </div>
                </div>

                {/* Balanced 2-Station Feed Cards */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
                  <StationCard
                    station={snapshot.state.stations['1']}
                    onSnapshot={setSnapshot}
                    onOpenPaste={(id) => setPasteStation(id)}
                    onNotify={notify}
                  />
                  <StationCard
                    station={snapshot.state.stations['2']}
                    onSnapshot={setSnapshot}
                    onOpenPaste={(id) => setPasteStation(id)}
                    onNotify={notify}
                  />
                </div>

                {/* Results Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                    <div className="relative flex-1 min-w-[200px] max-w-xs">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search runner, club, SI..."
                        aria-label="Search merged results"
                        className="w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
                      />
                    </div>

                    <select
                      value={snapshot.state.settings.conflictStrategy}
                      onChange={(e) => void handleStrategyChange(e.target.value as ConflictStrategy)}
                      aria-label="Duplicate merge rule"
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-orange-600 cursor-pointer"
                    >
                      <option value="latest">Rule: Latest readout wins</option>
                      <option value="valid_first">Rule: Valid OK over error</option>
                      <option value="fastest">Rule: Fastest time wins</option>
                      <option value="station_1">Rule: Prefer Station 1</option>
                      <option value="station_2">Rule: Prefer Station 2</option>
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setEditingRunner(null);
                      setRunnerModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    Add runner
                  </button>
                </div>

                {/* Interactive Class Filter Tabs */}
                {snapshot.merged.classes.length > 0 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    <button
                      type="button"
                      onClick={() => setSelectedClass('__all__')}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        selectedClass === '__all__'
                          ? 'bg-slate-900 text-white'
                          : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      All classes ({snapshot.merged.summary.totalRunners})
                    </button>
                    {snapshot.merged.classes.map((cls) => (
                      <button
                        key={cls.className}
                        type="button"
                        onClick={() => setSelectedClass(cls.className)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                          selectedClass === cls.className
                            ? 'bg-slate-900 text-white'
                            : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {cls.className} ({cls.finishedCount}/{cls.totalCount})
                      </button>
                    ))}
                  </div>
                )}

                {/* Merged Results Table */}
                <ResultsTable
                  classes={snapshot.merged.classes}
                  settings={snapshot.state.settings}
                  searchQuery={searchQuery}
                  selectedClass={selectedClass}
                  onEditRunner={(runner) => {
                    setEditingRunner(runner);
                    setRunnerModalOpen(true);
                  }}
                  onInspectConflict={(mergeKey) => {
                    setHighlightConflictKey(mergeKey);
                    setActiveTab('conflicts');
                  }}
                  onLoadSample={() => void handleLoadSample()}
                />
              </div>
            )}

            {activeTab === 'stations' && (
              <StationsSetupView
                snapshot={snapshot}
                onSnapshot={setSnapshot}
                onNotify={notify}
              />
            )}

            {activeTab === 'conflicts' && (
              <ConflictsView
                conflicts={snapshot.merged.conflicts}
                uploadLog={snapshot.state.uploadLog}
                stations={snapshot.state.stations}
                highlightMergeKey={highlightConflictKey}
                onSnapshot={setSnapshot}
                onNotify={notify}
              />
            )}

            {activeTab === 'output' && (
              <OutputFileView
                settings={snapshot.state.settings}
                stations={snapshot.state.stations}
                merged={snapshot.merged}
                onSnapshot={setSnapshot}
                onNotify={notify}
              />
            )}
          </>
        )}
      </main>

      {/* Modals */}
      <PasteModal
        stationId={pasteStation}
        stationLabel={pasteStation ? snapshot?.state.stations[pasteStation].label ?? `Station ${pasteStation}` : ''}
        onClose={() => setPasteStation(null)}
        onSnapshot={(next) => setSnapshot(next)}
        onNotify={notify}
      />

      <RunnerModal
        open={runnerModalOpen}
        runner={editingRunner}
        defaultClass={selectedClass}
        onClose={() => {
          setRunnerModalOpen(false);
          setEditingRunner(null);
        }}
        onSnapshot={(next) => setSnapshot(next)}
        onNotify={notify}
      />
    </div>
  );
}
