import { RotateCcw, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { addManualEntry, deleteOverride, saveOverride } from '../lib/api';
import type { MergedRunner, RunnerStatus, StateSnapshot } from '../shared/types';

interface RunnerModalProps {
  open: boolean;
  runner: MergedRunner | null;
  defaultClass?: string;
  onClose: () => void;
  onSnapshot: (snapshot: StateSnapshot) => void;
  onNotify: (message: string, tone?: 'ok' | 'error') => void;
}

const STATUS_OPTIONS: Array<{ value: RunnerStatus; label: string }> = [
  { value: 'OK', label: 'OK (Finished)' },
  { value: 'MP', label: 'MP (Missing punch)' },
  { value: 'DSQ', label: 'DSQ (Disqualified)' },
  { value: 'DNF', label: 'DNF (Did not finish)' },
  { value: 'DNS', label: 'DNS (Did not start)' },
  { value: 'STARTED', label: 'Running (On course)' },
];

export function RunnerModal({ open, runner, defaultClass = 'M21', onClose, onSnapshot, onNotify }: RunnerModalProps) {
  const [name, setName] = useState('');
  const [club, setClub] = useState('');
  const [siCard, setSiCard] = useState('');
  const [className, setClassName] = useState(defaultClass);
  const [bib, setBib] = useState('');
  const [startTime, setStartTime] = useState('');
  const [finishTime, setFinishTime] = useState('');
  const [time, setTime] = useState('');
  const [status, setStatus] = useState<RunnerStatus>('OK');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (runner) {
      setName(runner.name);
      setClub(runner.club);
      setSiCard(runner.siCard);
      setClassName(runner.className);
      setBib(runner.bib ?? '');
      setStartTime(runner.startTime ?? '');
      setFinishTime(runner.finishTime ?? '');
      setTime(runner.timeSeconds !== null ? runner.timeFormatted : '');
      setStatus(runner.status === 'UNKNOWN' ? 'OK' : runner.status);
    } else {
      setName('');
      setClub('');
      setSiCard('');
      setClassName(defaultClass === '__all__' ? 'M21' : defaultClass);
      setBib('');
      setStartTime('');
      setFinishTime('');
      setTime('');
      setStatus('OK');
    }
  }, [open, runner, defaultClass]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      if (runner) {
        const snapshot = await saveOverride({
          mergeKey: runner.mergeKey,
          runner: {
            name: name.trim(),
            club: club.trim(),
            siCard: siCard.trim(),
            className: className.trim() || 'Open',
            bib: bib.trim(),
            startTime: startTime.trim(),
            finishTime: finishTime.trim(),
            time: time.trim(),
            status,
          },
        });
        onSnapshot(snapshot);
        onNotify(`Updated ${name.trim()}`);
      } else {
        const snapshot = await addManualEntry({
          name: name.trim(),
          club: club.trim(),
          siCard: siCard.trim(),
          className: className.trim() || 'Open',
          bib: bib.trim(),
          startTime: startTime.trim(),
          finishTime: finishTime.trim(),
          time: time.trim(),
          status,
        });
        onSnapshot(snapshot);
        onNotify(`Added ${name.trim()}`);
      }
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Save failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!runner) return;
    setSaving(true);
    try {
      const snapshot = await saveOverride({
        mergeKey: runner.mergeKey,
        runner: { deleted: true },
      });
      onSnapshot(snapshot);
      onNotify(`Removed ${runner.name} from merged output`);
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (!runner) return;
    setSaving(true);
    try {
      const snapshot = await deleteOverride(runner.mergeKey);
      onSnapshot(snapshot);
      onNotify(`Restored original readout for ${runner.name}`);
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Reset failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="runner-modal-title"
    >
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 id="runner-modal-title" className="font-display text-lg font-semibold text-slate-900">
            {runner ? 'Edit runner result' : 'Add runner manually'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block sm:col-span-2">
              <span className="text-xs font-medium text-slate-700">Name</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-700">Class</span>
              <input
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                required
                placeholder="M21"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-700">Club</span>
              <input
                value={club}
                onChange={(e) => setClub(e.target.value)}
                placeholder="OK Võru"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-700">SI Card</span>
              <input
                value={siCard}
                onChange={(e) => setSiCard(e.target.value)}
                placeholder="8012345"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-orange-600"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-700">Bib (optional)</span>
              <input
                value={bib}
                onChange={(e) => setBib(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-orange-600"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-700">Elapsed Time (MM:SS or H:MM:SS)</span>
              <input
                value={time}
                onChange={(e) => setTime(e.target.value)}
                placeholder="17:19"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-orange-600"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-700">Status</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as RunnerStatus)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-600"
              >
                {STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-700">Start Clock (optional)</span>
              <input
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                placeholder="11:02:00"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-orange-600"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-700">Finish Clock (optional)</span>
              <input
                value={finishTime}
                onChange={(e) => setFinishTime(e.target.value)}
                placeholder="11:19:19"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-orange-600"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <div className="flex items-center gap-2">
              {runner && (
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Hide runner
                </button>
              )}
              {runner?.isManualOverride && (
                <button
                  type="button"
                  onClick={() => void handleReset()}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Revert
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || !name.trim()}
                className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Saving...' : runner ? 'Save changes' : 'Add runner'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
