import { Edit3, FileSpreadsheet } from 'lucide-react';
import { statusLabel } from '../shared/parser';
import type { EventSettings, MergedClass, MergedRunner } from '../shared/types';

interface ResultsTableProps {
  classes: MergedClass[];
  settings: EventSettings;
  searchQuery: string;
  selectedClass: string;
  onEditRunner: (runner: MergedRunner) => void;
  onInspectConflict: (mergeKey: string) => void;
  onLoadSample: () => void;
}

export function ResultsTable({
  classes,
  settings,
  searchQuery,
  selectedClass,
  onEditRunner,
  onInspectConflict,
  onLoadSample,
}: ResultsTableProps) {
  const q = searchQuery.trim().toLowerCase();

  const filteredClasses = classes
    .filter((cls) => selectedClass === '__all__' || cls.className === selectedClass)
    .map((cls) => ({
      ...cls,
      runners: q
        ? cls.runners.filter((r) =>
            `${r.name} ${r.club} ${r.siCard} ${r.className} ${r.bib ?? ''}`
              .toLowerCase()
              .includes(q),
          )
        : cls.runners,
    }))
    .filter((cls) => cls.runners.length > 0);

  if (classes.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl px-6 py-16 text-center">
        <FileSpreadsheet className="w-8 h-8 text-slate-400 mx-auto mb-3" aria-hidden="true" />
        <h3 className="font-display text-lg font-semibold text-slate-900">
          No results merged yet
        </h3>
        <p className="mt-1.5 text-sm text-slate-600 max-w-md mx-auto">
          Upload or auto-watch SIME exports from Computer 1 and Computer 2 above to build one live, auto-refreshing <span className="font-mono text-slate-800">liveresults.htm</span> file.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onLoadSample}
            className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Load sample race (2 computers)
          </button>
        </div>
      </div>
    );
  }

  if (filteredClasses.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl px-6 py-12 text-center">
        <p className="text-sm text-slate-600">
          No runners match &ldquo;{searchQuery}&rdquo;.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {filteredClasses.map((cls) => (
        <section
          key={cls.className}
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 py-3 border-b border-slate-200 bg-slate-50/80">
            <h3 className="font-display text-base font-semibold text-slate-900">
              {cls.className}
            </h3>
            <p className="text-xs text-slate-500 tabular-nums">
              <span>{cls.finishedCount} finished</span>
              {cls.issueCount > 0 && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span>{cls.issueCount} MP/DSQ/DNF/DNS</span>
                </>
              )}
              <span aria-hidden="true"> · </span>
              <span>{cls.totalCount} total</span>
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 pl-5 pr-3 text-right w-14">Pos</th>
                  {settings.showBib && <th className="py-2.5 px-3 text-right w-14">Bib</th>}
                  <th className="py-2.5 px-3 text-left">Name</th>
                  {settings.showClub && <th className="py-2.5 px-3 text-left hidden sm:table-cell">Club</th>}
                  {settings.showSiCard && <th className="py-2.5 px-3 text-right w-28 hidden md:table-cell">SI Card</th>}
                  {settings.showClockTimes && (
                    <>
                      <th className="py-2.5 px-3 text-right w-24 hidden lg:table-cell">Start</th>
                      <th className="py-2.5 px-3 text-right w-24 hidden lg:table-cell">Finish</th>
                    </>
                  )}
                  <th className="py-2.5 px-3 text-right w-24">Time</th>
                  <th className="py-2.5 px-3 text-right w-20 hidden sm:table-cell">Behind</th>
                  <th className="py-2.5 px-3 text-center w-20">Status</th>
                  <th className="py-2.5 px-3 text-center w-24 hidden md:table-cell">Source</th>
                  <th className="py-2.5 pl-2 pr-4 text-right w-12">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cls.runners.map((r) => {
                  const isIssue =
                    r.status === 'MP' ||
                    r.status === 'DSQ' ||
                    r.status === 'DNF' ||
                    r.status === 'DNS';
                  const isRunning = r.status === 'STARTED';
                  const srcLabel =
                    r.source === 'both'
                      ? `Both (S${r.chosenFrom === 'manual' ? 'M' : r.chosenFrom})`
                      : r.source === 'manual'
                        ? 'Manual'
                        : `S${r.source}`;

                  return (
                    <tr
                      key={r.mergeKey}
                      className={`hover:bg-slate-50/90 transition-colors ${isIssue ? 'text-slate-500' : 'text-slate-900'}`}
                    >
                      <td className="py-2.5 pl-5 pr-3 text-right font-mono tabular-nums font-semibold">
                        {r.placeDisplay || '—'}
                      </td>
                      {settings.showBib && (
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500">
                          {r.bib || '—'}
                        </td>
                      )}
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-900">
                          {r.name}
                          {r.isManualOverride && (
                            <span className="ml-2 text-xs font-normal text-slate-500">
                              Edited
                            </span>
                          )}
                        </div>
                        {settings.showClub && r.club && (
                          <div className="text-xs text-slate-500 sm:hidden">{r.club}</div>
                        )}
                      </td>
                      {settings.showClub && (
                        <td className="py-2.5 px-3 text-slate-600 hidden sm:table-cell">
                          {r.club || '—'}
                        </td>
                      )}
                      {settings.showSiCard && (
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500 hidden md:table-cell">
                          {r.siCard || '—'}
                        </td>
                      )}
                      {settings.showClockTimes && (
                        <>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500 hidden lg:table-cell">
                            {r.startTime || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500 hidden lg:table-cell">
                            {r.finishTime || '—'}
                          </td>
                        </>
                      )}
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                        {r.timeFormatted}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500 hidden sm:table-cell">
                        {r.behindFormatted}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-center text-xs font-semibold ${
                          isIssue
                            ? 'text-red-700'
                            : isRunning
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                        }`}
                      >
                        {statusLabel(r.status)}
                      </td>
                      <td className="py-2.5 px-3 text-center text-xs hidden md:table-cell">
                        {r.hasConflict ? (
                          <button
                            type="button"
                            onClick={() => onInspectConflict(r.mergeKey)}
                            className="font-medium text-orange-700 hover:underline underline-offset-2 whitespace-nowrap cursor-pointer"
                            title="Conflict detected between Station 1 and Station 2 — click to resolve"
                          >
                            Conflict
                          </button>
                        ) : (
                          <span className="font-mono text-slate-500 whitespace-nowrap">
                            {srcLabel}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pl-2 pr-4 text-right">
                        <button
                          type="button"
                          onClick={() => onEditRunner(r)}
                          className="p-1.5 text-slate-400 hover:text-slate-900 rounded-md transition-colors cursor-pointer"
                          title={`Edit ${r.name}`}
                          aria-label={`Edit ${r.name}`}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}
