export interface WatchedFileHandle {
  name: string;
  getFile: () => Promise<File>;
}

interface PickerWindow extends Window {
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    types?: Array<{
      description: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<WatchedFileHandle[]>;
}

export function supportsFileWatching(): boolean {
  return typeof window !== 'undefined' && typeof (window as PickerWindow).showOpenFilePicker === 'function';
}

export async function pickLocalFileToWatch(): Promise<WatchedFileHandle | null> {
  const win = window as PickerWindow;
  if (!win.showOpenFilePicker) {
    return null;
  }
  const handles = await win.showOpenFilePicker({
    multiple: false,
    types: [
      {
        description: 'Orienteering results (HTM, HTML, CSV, TXT, XML)',
        accept: {
          'text/html': ['.htm', '.html'],
          'text/csv': ['.csv'],
          'text/plain': ['.txt', '.tsv'],
          'application/xml': ['.xml'],
        },
      },
    ],
  });
  return handles[0] ?? null;
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function downloadTextFile(filename: string, content: string, mimeType = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function formatShortTime(iso: string | null): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Never';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
}
