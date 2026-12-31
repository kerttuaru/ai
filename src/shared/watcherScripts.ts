import type { StationId } from './types.ts';

function sanitizeUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(trimmed) ? trimmed : 'http://localhost:3000';
}

export function buildPowerShellWatcher(
  baseUrl: string,
  stationId: StationId,
  filePath = 'C:\\SIME\\liveresults.htm',
  pollSeconds = 3,
): string {
  const safeBase = sanitizeUrl(baseUrl);
  const endpoint = `${safeBase}/api/stations/${stationId}/results`;
  const escapedPath = filePath.replace(/"/g, '`"');

  return `# SplitMerge Live — Windows Auto-Watcher for Station ${stationId}
# Watches the file written by SIME and uploads updates automatically whenever it changes.
# SIME keeps full exclusive control of its COM port; this script only reads the saved results file.

$FilePath = "${escapedPath}"
$Endpoint = "${endpoint}"
$PollSeconds = ${Math.max(1, Math.min(60, Math.round(pollSeconds)))}

$LastWrite = $null
Write-Host "Watching $FilePath -> $Endpoint (every \${PollSeconds}s). Press Ctrl+C to stop." -ForegroundColor Cyan

while ($true) {
  if (Test-Path -LiteralPath $FilePath) {
    $Info = Get-Item -LiteralPath $FilePath
    if ($null -eq $LastWrite -or $Info.LastWriteTimeUtc -ne $LastWrite) {
      try {
        $Bytes = [System.IO.File]::ReadAllBytes($FilePath)
        $Base64 = [Convert]::ToBase64String($Bytes)
        $Payload = @{
          fileName = $Info.Name
          base64   = $Base64
        } | ConvertTo-Json -Compress

        $Response = Invoke-RestMethod -Uri $Endpoint -Method Post -ContentType "application/json" -Body $Payload
        $LastWrite = $Info.LastWriteTimeUtc
        $Stamp = (Get-Date).ToString("HH:mm:ss")
        Write-Host "[\$Stamp] Uploaded $($Info.Name) — $($Response.parsedCount) runners synced" -ForegroundColor Green
      } catch {
        $Stamp = (Get-Date).ToString("HH:mm:ss")
        Write-Host "[\$Stamp] Upload failed: $($_.Exception.Message)" -ForegroundColor Yellow
      }
    }
  } else {
    Write-Host "Waiting for file: $FilePath" -ForegroundColor DarkGray
  }
  Start-Sleep -Seconds $PollSeconds
}
`;
}

export function buildPythonWatcher(
  baseUrl: string,
  stationId: StationId,
  filePath = 'C:\\SIME\\liveresults.htm',
  pollSeconds = 3,
): string {
  const safeBase = sanitizeUrl(baseUrl);
  const endpoint = `${safeBase}/api/stations/${stationId}/results`;
  const pyPath = filePath.replace(/\\/g, '\\\\').replace(/"/g, '\\"');

  return `#!/usr/bin/env python3
"""SplitMerge Live — Auto-Watcher for Station ${stationId} (zero external packages)."""
import base64
import json
import os
import time
import urllib.request
from datetime import datetime

FILE_PATH = r"${pyPath}"
ENDPOINT = "${endpoint}"
POLL_SECONDS = ${Math.max(1, Math.min(60, Math.round(pollSeconds)))}

last_mtime = None
last_size = None
print(f"Watching {FILE_PATH} -> {ENDPOINT} (every {POLL_SECONDS}s). Ctrl+C to stop.")

while True:
    if os.path.exists(FILE_PATH):
        stat = os.stat(FILE_PATH)
        if stat.st_mtime != last_mtime or stat.st_size != last_size:
            try:
                with open(FILE_PATH, "rb") as fh:
                    raw = fh.read()
                payload = json.dumps({
                    "fileName": os.path.basename(FILE_PATH),
                    "base64": base64.b64encode(raw).decode("ascii"),
                }).encode("utf-8")
                req = urllib.request.Request(
                    ENDPOINT,
                    data=payload,
                    headers={"Content-Type": "application/json"},
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=10) as resp:
                    body = json.loads(resp.read().decode("utf-8"))
                last_mtime = stat.st_mtime
                last_size = stat.st_size
                ts = datetime.now().strftime("%H:%M:%S")
                print(f"[{ts}] Synced {os.path.basename(FILE_PATH)} — {body.get('parsedCount', 0)} runners")
            except Exception as exc:
                ts = datetime.now().strftime("%H:%M:%S")
                print(f"[{ts}] Upload error: {exc}")
    else:
        print(f"Waiting for {FILE_PATH} ...")
    time.sleep(POLL_SECONDS)
`;
}

export function buildCurlCommand(
  baseUrl: string,
  stationId: StationId,
  filePath = 'liveresults.htm',
): string {
  const safeBase = sanitizeUrl(baseUrl);
  const safeFile = filePath.replace(/'/g, "'\\''");
  return `curl -X POST "${safeBase}/api/stations/${stationId}/results?fileName=${encodeURIComponent(filePath.split(/[\\/]/).pop() || 'liveresults.htm')}" -H "Content-Type: text/plain; charset=utf-8" --data-binary @'${safeFile}'`;
}
