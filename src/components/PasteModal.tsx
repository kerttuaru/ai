import { X } from 'lucide-react';
import { useState } from 'react';
import { uploadStationText } from '../lib/api';
import type { StateSnapshot, StationId } from '../shared/types';

interface PasteModalProps {
  stationId: StationId | null;
  stationLabel: string;
  onClose: () => void;
  onSnapshot: (snapshot: StateSnapshot) => void;
  onNotify: (message: string, tone?: 'ok' | 'error') => void;
}

export function PasteModal({ stationId, stationLabel, onClose, onSnapshot, onNotify }: PasteModalProps) {
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'replace' | 'append'>('replace');
  const [submitting, setSubmitting] = useState(false);

  if (!stationId) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setSubmitting(true);
    try {
      const res = await uploadStationText(stationId, text, `pasted-s${stationId}.txt`, mode);
      onSnapshot(res.snapshot);
      onNotify(`Station ${stationId}: imported ${res.parsedCount} runners (${res.format})`);
      setText('');
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to parse pasted text', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="paste-modal-title"
    >
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 id="paste-modal-title" className="font-display text-lg font-semibold text-slate-900">
            Paste results into {stationLabel}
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
          <p className="text-sm text-slate-600">
            Paste raw HTML from <span className="font-mono">liveresults.htm</span>, semicolon CSV, IOF XML, or plain text lines copied from SIME.
          </p>

          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={10}
            placeholder={'Nr;Nimi;Klubi;SI;Klass;Aeg;Staatus\n1;Märt Kõiv;OK Võru;8012115;M21;17:19;OK'}
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
            autoFocus
          />

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4 text-sm text-slate-700">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="paste-mode"
                  checked={mode === 'replace'}
                  onChange={() => setMode('replace')}
                  className="accent-orange-700"
                />
                Replace station list
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="paste-mode"
                  checked={mode === 'append'}
                  onChange={() => setMode('append')}
                  className="accent-orange-700"
                />
                Append to existing
              </label>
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
                disabled={submitting || !text.trim()}
                className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {submitting ? 'Importing...' : 'Import results'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
