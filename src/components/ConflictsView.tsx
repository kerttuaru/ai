import { saveOverride } from '../lib/api';
import { formatShortTime } from '../lib/fileWatcher';
import { statusLabel } from '../shared/parser';
import type { MergeConflict, StateSnapshot, StationId, StationMeta, UploadLogEntry } from '../shared/types';

interface ConflictsViewProps {
  conflicts: MergeConflict[];
  uploadLog: UploadLogEntry[];
  stations: Record<StationId, StationMeta>;
  highlightMergeKey?: string | null;
  onSnapshot: (snapshot: StateSnapshot) => void;
  onNotify: (message: string, tone?: 'ok' | 'error') => void;
}

export function ConflictsView({
  conflicts,
  uploadLog,
  stations,
  highlightMergeKey,
  onSnapshot,
  onNotify,
}: ConflictsViewProps) {
  const choose = async (conflict: MergeConflict, preferStation: '1' | '2' | null) => {
    try {
      const snapshot = await saveOverride({
        mergeKey: conflict.mergeKey,
        preferStation,
      });
      onSnapshot(snapshot);
      onNotify(
        preferStation
          ? `Kept Station ${preferStation} for ${conflict.runnerName}`
          : `Restored auto rule for ${conflict.runnerName}`,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save choice', 'error');
    }
  };

  return (
    <div className="space-y-8">
      <section>
        <div className="mb-4">
          <h2 className="font-display text-xl font-semibold text-slate-900">
            Duplicate &amp; conflict resolution
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            When the same runner appears on both readout computers with a different time, status, or class, compare both readouts side by side and choose which one belongs in <span className="font-mono">liveresults.htm</span>.
          </p>
        </div>

        {conflicts.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-800">No conflicting readouts detected</p>
            <p className="mt-1 text-xs text-slate-500">
              Identical duplicates read on both stations are merged automatically into one row.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {conflicts.map((cf) => {
              const isHighlighted = highlightMergeKey === cf.mergeKey;
              return (
                <div
                  key={cf.id}
                  className={`bg-white border rounded-xl p-5 ${
                    isHighlighted ? 'border-orange-600 ring-1 ring-orange-600' : 'border-slate-200'
                  }`}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
                    <div>
                      <h3 className="font-display text-base font-semibold text-slate-900">
                        {cf.runnerName}
                      </h3>
                      <p className="text-xs text-slate-500 tabular-nums">
                        <span>{cf.className}</span>
                        {cf.siCard && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span className="font-mono">SI {cf.siCard}</span>
                          </>
                        )}
                        <span aria-hidden="true"> · </span>
                        <span>Active: {cf.resolutionReason}</span>
                      </p>
                    </div>
                    {cf.isResolvedManually && (
                      <button
                        type="button"
                        onClick={() => void choose(cf, null)}
                        className="text-xs text-slate-600 hover:text-slate-900 underline underline-offset-2 cursor-pointer"
                      >
                        Reset to auto rule
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div
                      className={`rounded-lg border p-4 ${
                        cf.chosenStation === '1'
                          ? 'border-slate-900 bg-slate-50'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="text-xs font-semibold text-slate-700">
                          {stations['1'].label}
                        </span>
                        <span className="text-xs text-slate-500 font-mono tabular-nums">
                          {formatShortTime(cf.station1.receivedAt)}
                        </span>
                      </div>
                      <p className="font-mono tabular-nums text-lg font-semibold text-slate-900">
                        {cf.station1.timeFormatted}{' '}
                        <span className="text-xs font-sans font-semibold text-slate-600">
                          {statusLabel(cf.station1.status)}
                        </span>
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {cf.station1.className} · {cf.station1.club || 'No club'}
                      </p>
                      <button
                        type="button"
                        onClick={() => void choose(cf, '1')}
                        className={`mt-3 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                          cf.chosenStation === '1'
                            ? 'bg-slate-900 text-white'
                            : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {cf.chosenStation === '1' ? 'Selected (Station 1)' : 'Use Station 1'}
                      </button>
                    </div>

                    <div
                      className={`rounded-lg border p-4 ${
                        cf.chosenStation === '2'
                          ? 'border-slate-900 bg-slate-50'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="text-xs font-semibold text-slate-700">
                          {stations['2'].label}
                        </span>
                        <span className="text-xs text-slate-500 font-mono tabular-nums">
                          {formatShortTime(cf.station2.receivedAt)}
                        </span>
                      </div>
                      <p className="font-mono tabular-nums text-lg font-semibold text-slate-900">
                        {cf.station2.timeFormatted}{' '}
                        <span className="text-xs font-sans font-semibold text-slate-600">
                          {statusLabel(cf.station2.status)}
                        </span>
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {cf.station2.className} · {cf.station2.club || 'No club'}
                      </p>
                      <button
                        type="button"
                        onClick={() => void choose(cf, '2')}
                        className={`mt-3 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                          cf.chosenStation === '2'
                            ? 'bg-slate-900 text-white'
                            : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {cf.chosenStation === '2' ? 'Selected (Station 2)' : 'Use Station 2'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section>
        <h2 className="font-display text-lg font-semibold text-slate-900 mb-3">
          Recent station uploads
        </h2>
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {uploadLog.length === 0 ? (
            <p className="px-5 py-8 text-sm text-slate-500 text-center">
              Uploads from Station 1 and Station 2 will appear here.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                    <th className="py-2.5 pl-5 pr-3 text-left">Time</th>
                    <th className="py-2.5 px-3 text-left">Station</th>
                    <th className="py-2.5 px-3 text-left">File</th>
                    <th className="py-2.5 px-3 text-left">Format</th>
                    <th className="py-2.5 px-3 text-left">Encoding</th>
                    <th className="py-2.5 pl-3 pr-5 text-right">Parsed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {uploadLog.map((entry) => (
                    <tr key={entry.id}>
                      <td className="py-2.5 pl-5 pr-3 font-mono tabular-nums text-xs text-slate-500">
                        {formatShortTime(entry.timestamp)}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-900">
                        {entry.stationLabel}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs text-slate-700">
                        {entry.fileName}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-600">{entry.format}</td>
                      <td className="py-2.5 px-3 font-mono text-xs text-slate-500">
                        {entry.encoding}
                      </td>
                      <td className="py-2.5 pl-3 pr-5 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {entry.parsedCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
