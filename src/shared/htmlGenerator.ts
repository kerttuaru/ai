import { statusLabel } from './parser.ts';
import type { EventSettings, MergeOutput, StationId, StationMeta } from './types.ts';

export function escapeHtml(input: string | number | null | undefined): string {
  const s = String(input ?? '');
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function slugId(input: string): string {
  return 'cls-' + input.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function formatClock(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
}

export function generateLiveResultsHtml(
  settings: EventSettings,
  stations: Record<StationId, StationMeta>,
  merged: MergeOutput,
  generatedAtIso = new Date().toISOString(),
): string {
  const isDark = settings.outputTheme === 'arena-dark';
  const isCompact = settings.outputTheme === 'compact-print';
  const refreshSec = Math.max(0, Math.min(300, Math.round(settings.refreshIntervalSeconds || 0)));

  const colors = isDark
    ? {
        bg: '#0b1120',
        surface: '#111827',
        border: '#1f2937',
        text: '#f1f5f9',
        muted: '#94a3b8',
        accent: '#f97316',
        rowAlt: '#0f172a',
        headerBg: '#0b1120',
        ok: '#4ade80',
        issue: '#f87171',
        running: '#fbbf24',
        navBg: '#1e293b',
      }
    : {
        bg: isCompact ? '#ffffff' : '#f4f6f8',
        surface: '#ffffff',
        border: '#e2e8f0',
        text: '#0f172a',
        muted: '#64748b',
        accent: '#c2410c',
        rowAlt: '#f8fafc',
        headerBg: '#0f172a',
        ok: '#15803d',
        issue: '#b91c1c',
        running: '#b45309',
        navBg: '#ffffff',
      };

  const metaRefresh = refreshSec > 0
    ? `<meta http-equiv="refresh" content="${refreshSec}">`
    : '';

  const classLinks = settings.showClassNav && merged.classes.length > 0
    ? `<nav class="class-nav" aria-label="Jump to class">
        <a href="#top" class="cls-link cls-all">All (${merged.summary.totalRunners})</a>
        ${merged.classes
          .map(
            (cls) =>
              `<a href="#${escapeHtml(slugId(cls.className))}" class="cls-link" data-class="${escapeHtml(cls.className)}">${escapeHtml(cls.className)} <span class="cls-count">${cls.finishedCount}/${cls.totalCount}</span></a>`,
          )
          .join('\n        ')}
      </nav>`
    : '';

  const classSections = merged.classes.length === 0
    ? `<div class="empty-state">
        <h2>Waiting for readout results</h2>
        <p>No results have been uploaded yet from ${escapeHtml(stations['1'].label)} or ${escapeHtml(stations['2'].label)}.</p>
      </div>`
    : merged.classes
        .map((cls) => {
          const rows = cls.runners
            .map((r) => {
              const isIssue = r.status === 'MP' || r.status === 'DSQ' || r.status === 'DNF' || r.status === 'DNS';
              const isRunning = r.status === 'STARTED';
              const rowClass = isIssue ? 'row-issue' : isRunning ? 'row-running' : '';
              const sourceText = r.source === 'both'
                ? 'S1+S2'
                : r.source === 'manual'
                  ? 'MAN'
                  : `S${r.source}`;
              const searchKey = `${r.name} ${r.club} ${r.siCard} ${r.className} ${r.bib ?? ''}`.toLowerCase();
              return `<tr class="${rowClass}" data-search="${escapeHtml(searchKey)}">
              <td class="col-pos num">${escapeHtml(r.placeDisplay || '—')}</td>
              ${settings.showBib ? `<td class="col-bib num muted">${escapeHtml(r.bib || '—')}</td>` : ''}
              <td class="col-name"><strong>${escapeHtml(r.name)}</strong>${!settings.showClub ? '' : `<span class="mobile-club">${escapeHtml(r.club)}</span>`}</td>
              ${settings.showClub ? `<td class="col-club">${escapeHtml(r.club || '—')}</td>` : ''}
              ${settings.showSiCard ? `<td class="col-si num muted">${escapeHtml(r.siCard || '—')}</td>` : ''}
              ${settings.showClockTimes ? `<td class="col-clock num muted">${escapeHtml(r.startTime || '—')}</td><td class="col-clock num muted">${escapeHtml(r.finishTime || '—')}</td>` : ''}
              <td class="col-time num">${escapeHtml(r.timeFormatted)}</td>
              <td class="col-behind num muted">${escapeHtml(r.behindFormatted)}</td>
              <td class="col-status ${isIssue ? 'st-issue' : isRunning ? 'st-running' : 'st-ok'}">${escapeHtml(statusLabel(r.status))}</td>
              ${settings.showSource ? `<td class="col-src muted">${escapeHtml(sourceText)}</td>` : ''}
            </tr>`;
            })
            .join('\n            ');

          return `<section class="class-block" id="${escapeHtml(slugId(cls.className))}" data-class-block="${escapeHtml(cls.className)}">
        <div class="class-head">
          <h2>${escapeHtml(cls.className)}</h2>
          <span class="class-meta">${cls.finishedCount} finished${cls.issueCount > 0 ? ` · ${cls.issueCount} MP/DSQ/DNF/DNS` : ''} · ${cls.totalCount} total</span>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th class="col-pos">Pos</th>
                ${settings.showBib ? '<th class="col-bib">Bib</th>' : ''}
                <th class="col-name">Name</th>
                ${settings.showClub ? '<th class="col-club">Club</th>' : ''}
                ${settings.showSiCard ? '<th class="col-si">SI Card</th>' : ''}
                ${settings.showClockTimes ? '<th class="col-clock">Start</th><th class="col-clock">Finish</th>' : ''}
                <th class="col-time">Time</th>
                <th class="col-behind">Behind</th>
                <th class="col-status">Status</th>
                ${settings.showSource ? '<th class="col-src">Src</th>' : ''}
              </tr>
            </thead>
            <tbody>
            ${rows}
            </tbody>
          </table>
        </div>
      </section>`;
        })
        .join('\n      ');

  const safeSpeed = Math.max(10, Math.min(120, Math.round(settings.autoScrollSpeed || 35)));
  const inlineScript = `
  (function() {
    var refreshSec = ${refreshSec};
    var autoScroll = ${settings.enableAutoScroll ? 'true' : 'false'};
    var scrollSpeed = ${safeSpeed};
    var countdownEl = document.getElementById('refresh-countdown');
    var clockEl = document.getElementById('live-clock');
    var searchEl = document.getElementById('runner-search');

    function updateClock() {
      if (!clockEl) return;
      var now = new Date();
      clockEl.textContent = now.toTimeString().slice(0, 8);
    }
    updateClock();
    setInterval(updateClock, 1000);

    if (refreshSec > 0 && countdownEl) {
      var remaining = refreshSec;
      countdownEl.textContent = 'Refresh in ' + remaining + 's';
      setInterval(function() {
        remaining = remaining > 1 ? remaining - 1 : refreshSec;
        countdownEl.textContent = 'Refresh in ' + remaining + 's';
      }, 1000);
    }

    if (searchEl) {
      searchEl.addEventListener('input', function() {
        var q = searchEl.value.trim().toLowerCase();
        var blocks = document.querySelectorAll('[data-class-block]');
        blocks.forEach(function(block) {
          var rows = block.querySelectorAll('tbody tr');
          var visible = 0;
          rows.forEach(function(row) {
            var key = row.getAttribute('data-search') || '';
            var match = !q || key.indexOf(q) !== -1;
            row.hidden = !match;
            if (match) visible++;
          });
          block.hidden = visible === 0 && q.length > 0;
        });
      });
    }

    if (autoScroll) {
      var paused = false;
      window.addEventListener('wheel', function() { paused = true; }, { passive: true });
      window.addEventListener('touchstart', function() { paused = true; }, { passive: true });
      var direction = 1;
      var acc = 0;
      setInterval(function() {
        if (paused) return;
        var maxScroll = document.documentElement.scrollHeight - window.innerHeight;
        if (maxScroll <= 10) return;
        acc += scrollSpeed / 30;
        if (acc < 1) return;
        var step = Math.floor(acc);
        acc -= step;
        var next = window.scrollY + direction * step;
        if (next >= maxScroll) {
          direction = -1;
          next = maxScroll;
        } else if (next <= 0) {
          direction = 1;
          next = 0;
        }
        window.scrollTo(0, next);
      }, 33);
    }
  })();`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  ${metaRefresh}
  <title>${escapeHtml(settings.eventTitle)} — Live Results</title>
  <style>
    :root {
      color-scheme: ${isDark ? 'dark' : 'light'};
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: ${colors.bg};
      color: ${colors.text};
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      font-size: ${isCompact ? '13px' : '15px'};
      line-height: 1.4;
    }
    a { color: inherit; }
    .topbar {
      background: ${colors.headerBg};
      color: #f8fafc;
      border-bottom: 3px solid ${colors.accent};
      padding: ${isCompact ? '14px 20px' : '22px 24px'};
    }
    .topbar-inner {
      max-width: 1200px;
      margin: 0 auto;
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      justify-content: space-between;
      gap: 12px 24px;
    }
    .event-title {
      margin: 0;
      font-size: ${isCompact ? '20px' : '28px'};
      font-weight: 700;
      letter-spacing: -0.02em;
      line-height: 1.15;
    }
    .event-sub {
      margin: 6px 0 0;
      font-size: 13px;
      color: #cbd5e1;
    }
    .meta-right {
      text-align: right;
      font-size: 12px;
      color: #cbd5e1;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .meta-right strong {
      color: #ffffff;
      font-size: 16px;
      display: block;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    }
    .container {
      max-width: 1200px;
      margin: 0 auto;
      padding: ${isCompact ? '14px 20px 32px' : '20px 24px 48px'};
    }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 16px;
      font-size: 12px;
      color: ${colors.muted};
    }
    .search-input {
      background: ${colors.surface};
      color: ${colors.text};
      border: 1px solid ${colors.border};
      border-radius: 6px;
      padding: 7px 12px;
      font-size: 13px;
      min-width: 220px;
    }
    .search-input:focus {
      outline: 2px solid ${colors.accent};
      outline-offset: 1px;
    }
    .class-nav {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-bottom: 20px;
    }
    .cls-link {
      text-decoration: none;
      background: ${colors.navBg};
      border: 1px solid ${colors.border};
      border-radius: 6px;
      padding: 5px 10px;
      font-size: 13px;
      font-weight: 600;
      white-space: nowrap;
    }
    .cls-link:hover {
      border-color: ${colors.accent};
      color: ${colors.accent};
    }
    .cls-count {
      font-weight: 400;
      color: ${colors.muted};
      font-variant-numeric: tabular-nums;
    }
    .class-block {
      background: ${colors.surface};
      border: 1px solid ${colors.border};
      border-radius: 8px;
      margin-bottom: ${isCompact ? '14px' : '22px'};
      overflow: hidden;
      break-inside: avoid;
    }
    .class-head {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      padding: ${isCompact ? '9px 14px' : '12px 18px'};
      border-bottom: 1px solid ${colors.border};
      background: ${colors.rowAlt};
    }
    .class-head h2 {
      margin: 0;
      font-size: ${isCompact ? '15px' : '18px'};
      font-weight: 700;
      letter-spacing: -0.01em;
    }
    .class-meta {
      font-size: 12px;
      color: ${colors.muted};
      font-variant-numeric: tabular-nums;
    }
    .table-wrap {
      overflow-x: auto;
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    thead th {
      text-align: left;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.03em;
      color: ${colors.muted};
      padding: ${isCompact ? '6px 10px' : '8px 14px'};
      border-bottom: 1px solid ${colors.border};
      white-space: nowrap;
    }
    tbody td {
      padding: ${isCompact ? '5px 10px' : '8px 14px'};
      border-bottom: 1px solid ${colors.border};
      vertical-align: middle;
    }
    tbody tr:last-child td {
      border-bottom: none;
    }
    tbody tr:nth-child(even) {
      background: ${colors.rowAlt};
    }
    .num {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .muted { color: ${colors.muted}; }
    .col-pos { width: 54px; text-align: right; font-weight: 600; }
    .col-bib { width: 56px; text-align: right; }
    .col-si { width: 104px; text-align: right; }
    .col-clock { width: 88px; text-align: right; }
    .col-time { width: 96px; text-align: right; font-weight: 700; }
    .col-behind { width: 84px; text-align: right; }
    .col-status { width: 72px; text-align: center; font-weight: 600; font-size: 12px; }
    .col-src { width: 56px; text-align: center; font-size: 11px; font-family: ui-monospace, monospace; }
    thead th.col-pos, thead th.col-bib, thead th.col-si, thead th.col-clock, thead th.col-time, thead th.col-behind {
      text-align: right;
    }
    thead th.col-status, thead th.col-src {
      text-align: center;
    }
    .st-ok { color: ${colors.ok}; }
    .st-issue { color: ${colors.issue}; }
    .st-running { color: ${colors.running}; }
    .row-issue td.col-name { opacity: 0.85; }
    .mobile-club { display: none; font-size: 12px; font-weight: 400; color: ${colors.muted}; margin-top: 2px; }
    .empty-state {
      background: ${colors.surface};
      border: 1px solid ${colors.border};
      border-radius: 8px;
      padding: 48px 24px;
      text-align: center;
      color: ${colors.muted};
    }
    .empty-state h2 {
      margin: 0 0 8px;
      color: ${colors.text};
      font-size: 18px;
    }
    footer {
      max-width: 1200px;
      margin: 0 auto;
      padding: 16px 24px 36px;
      font-size: 12px;
      color: ${colors.muted};
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 8px 16px;
      border-top: 1px solid ${colors.border};
    }
    @media (max-width: 680px) {
      .col-club, .col-si, .col-clock, .col-src { display: none; }
      .mobile-club { display: block; }
      .topbar-inner { flex-direction: column; align-items: flex-start; }
      .meta-right { text-align: left; }
    }
    @media print {
      .toolbar, .class-nav { display: none; }
      body { background: #fff; color: #000; }
      .topbar { background: #fff; color: #000; border-bottom: 2px solid #000; padding: 10px 0; }
      .event-sub, .meta-right { color: #333; }
      .meta-right strong { color: #000; }
      .container { padding: 10px 0; }
    }
  </style>
</head>
<body id="top">
  <header class="topbar">
    <div class="topbar-inner">
      <div>
        <h1 class="event-title">${escapeHtml(settings.eventTitle)}</h1>
        <p class="event-sub">${escapeHtml([settings.eventSubtitle, settings.venue, settings.eventDate].filter(Boolean).join(' · '))}</p>
      </div>
      <div class="meta-right">
        <strong id="live-clock">${escapeHtml(formatClock(generatedAtIso))}</strong>
        <span id="refresh-countdown">${refreshSec > 0 ? `Auto-refresh ${refreshSec}s` : 'Manual refresh'}</span>
      </div>
    </div>
  </header>

  <main class="container">
    <div class="toolbar">
      <span>${merged.summary.classCount} classes · ${merged.summary.finishedCount} finished · ${escapeHtml(stations['1'].label)} (${stations['1'].entryCount}) + ${escapeHtml(stations['2'].label)} (${stations['2'].entryCount})</span>
      <input id="runner-search" class="search-input" type="search" placeholder="Search runner, club, SI..." aria-label="Search results">
    </div>

    ${classLinks}

    ${classSections}
  </main>

  <footer>
    <span>${escapeHtml(settings.footerNote)}</span>
    <span>Updated ${escapeHtml(formatClock(generatedAtIso))} · S1: ${escapeHtml(formatClock(stations['1'].lastUpdatedAt))} · S2: ${escapeHtml(formatClock(stations['2'].lastUpdatedAt))}</span>
  </footer>

  <script>${inlineScript}</script>
</body>
</html>
`;
}
