import type { RunnerEntry, RunnerStatus, StationId } from './types.ts';

export interface ParseResult {
  entries: RunnerEntry[];
  format: 'HTML Table' | 'HTML Preformatted' | 'CSV / Delimited' | 'IOF XML' | 'Plain Text';
  encoding: string;
  detectedEventTitle?: string;
  skippedLines: number;
}

const ENTITY_MAP: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  otilde: 'õ',
  Otilde: 'Õ',
  auml: 'ä',
  Auml: 'Ä',
  ouml: 'ö',
  Ouml: 'Ö',
  uuml: 'ü',
  Uuml: 'Ü',
  scaron: 'š',
  Scaron: 'Š',
  zcaron: 'ž',
  Zcaron: 'Ž',
  aring: 'å',
  Aring: 'Å',
  oslash: 'ø',
  Oslash: 'Ø',
  aelig: 'æ',
  AElig: 'Æ',
};

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&([a-zA-Z]+);/g, (match, name: string) => ENTITY_MAP[name] ?? match);
}

/**
 * Decodes raw uploaded bytes into text, honoring BOM and HTML meta charset,
 * with automatic fallback to windows-1252 for classic Estonian/Nordic SIME files.
 */
export function decodeUploadedBytes(bytes: Uint8Array): { text: string; encoding: string } {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return {
      text: new TextDecoder('utf-8').decode(bytes.subarray(3)),
      encoding: 'utf-8-bom',
    };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), encoding: 'utf-16le' };
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { text: new TextDecoder('utf-16be').decode(bytes.subarray(2)), encoding: 'utf-16be' };
  }

  // Peek ASCII header for declared charset
  const headLen = Math.min(bytes.length, 2048);
  let head = '';
  for (let i = 0; i < headLen; i++) {
    head += bytes[i] < 128 ? String.fromCharCode(bytes[i]) : ' ';
  }
  const charsetMatch = head.match(/charset\s*=\s*["']?([a-zA-Z0-9_-]+)/i);
  const declared = charsetMatch?.[1]?.toLowerCase() ?? '';
  if (declared === 'windows-1252' || declared === 'cp1252' || declared === 'iso-8859-1' || declared === 'latin1') {
    try {
      return { text: new TextDecoder('windows-1252').decode(bytes), encoding: declared };
    } catch {
      // fall through
    }
  }
  if (declared === 'windows-1257' || declared === 'iso-8859-13') {
    try {
      return { text: new TextDecoder(declared).decode(bytes), encoding: declared };
    } catch {
      // fall through
    }
  }

  // Strict UTF-8 check
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { text, encoding: 'utf-8' };
  } catch {
    try {
      return { text: new TextDecoder('windows-1252').decode(bytes), encoding: 'windows-1252' };
    } catch {
      return { text: new TextDecoder('utf-8').decode(bytes), encoding: 'utf-8-lossy' };
    }
  }
}

export function stripTags(html: string): string {
  const withoutComments = html.replace(/<!--[\s\S]*?-->/g, ' ');
  const withoutTags = withoutComments.replace(/<[^>]+>/g, ' ');
  return decodeHtmlEntities(withoutTags).replace(/\s+/g, ' ').trim();
}

export function parseTimeToSeconds(raw: string | undefined | null): number | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(',', '.').replace(/^\+/, '');
  if (!cleaned || /^[-–—.]+$/.test(cleaned)) return null;

  // Reject non-time status tokens
  if (/^(mp|dq|dsq|dnf|dns|ot|nc|ov|vale|katk|ei\s*start|disk|puud|puudu|hyl|kesk|didnot)/i.test(cleaned)) {
    return null;
  }

  // H:MM:SS or HH:MM:SS (also allow dot separator used by Finnish/Estonian SIME)
  const hms = cleaned.match(/^(\d{1,2})[:.](\d{2})[:.](\d{2})(?:\.\d+)?$/);
  if (hms) {
    const h = Number.parseInt(hms[1], 10);
    const m = Number.parseInt(hms[2], 10);
    const s = Number.parseInt(hms[3], 10);
    if (m < 60 && s < 60) {
      return h * 3600 + m * 60 + s;
    }
  }

  // MM:SS or MMM:SS
  const ms = cleaned.match(/^(\d{1,3})[:.](\d{2})(?:\.\d+)?$/);
  if (ms) {
    const m = Number.parseInt(ms[1], 10);
    const s = Number.parseInt(ms[2], 10);
    if (s < 60) {
      return m * 60 + s;
    }
  }

  // Pure integer seconds (only if reasonable race time >= 10s, < 86400s)
  if (/^\d{2,5}$/.test(cleaned)) {
    const secs = Number.parseInt(cleaned, 10);
    if (secs >= 10 && secs < 86400) {
      return secs;
    }
  }

  // "45m 12s" or "1h 02m 15s"
  const human = cleaned.match(/^(?:(\d+)h\s*)?(?:(\d+)m\s*)?(\d+)s$/i);
  if (human) {
    const h = Number.parseInt(human[1] ?? '0', 10);
    const m = Number.parseInt(human[2] ?? '0', 10);
    const s = Number.parseInt(human[3] ?? '0', 10);
    return h * 3600 + m * 60 + s;
  }

  return null;
}

export function formatSeconds(totalSeconds: number | null): string {
  if (totalSeconds === null || !Number.isFinite(totalSeconds) || totalSeconds < 0) {
    return '—';
  }
  const rounded = Math.round(totalSeconds);
  const h = Math.floor(rounded / 3600);
  const m = Math.floor((rounded % 3600) / 60);
  const s = rounded % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (h > 0) {
    return `${h}:${pad(m)}:${pad(s)}`;
  }
  return `${m}:${pad(s)}`;
}

export function formatBehind(behindSeconds: number | null): string {
  if (behindSeconds === null || !Number.isFinite(behindSeconds)) return '';
  if (behindSeconds <= 0) return '';
  return `+${formatSeconds(behindSeconds)}`;
}

export function parseStatus(raw: string | undefined | null, timeRaw?: string | null): RunnerStatus {
  const combined = `${raw ?? ''} ${timeRaw ?? ''}`.trim().toLowerCase();
  if (!combined) return 'UNKNOWN';

  if (/\b(mp|mispunch|mis-punch|missing\s*punch|vale|puuduv|ei\s*leitud|pm|hyl|m\.p\.|m\s*p)\b/.test(combined)) {
    return 'MP';
  }
  if (/\b(dsq|dq|disq|disqualified|disk|diskval|tühist)\b/.test(combined)) {
    return 'DSQ';
  }
  if (/\b(dnf|katk|katkestas|kesk|keskeytti|did\s*not\s*finish|ei\s*lõp)\b/.test(combined)) {
    return 'DNF';
  }
  if (/\b(dns|puudub|ei\s*start|did\s*not\s*start|absent|mitte\s*start)\b/.test(combined)) {
    return 'DNS';
  }
  if (/\b(started|running|rajal|aktiivne|on\s*course|live|open|startinud)\b/.test(combined)) {
    return 'STARTED';
  }
  if (/\b(ok|finished|fin|korras|aktiiv)\b/.test(combined)) {
    return 'OK';
  }

  const parsedTime = parseTimeToSeconds(timeRaw ?? raw);
  if (parsedTime !== null) {
    return 'OK';
  }

  return 'UNKNOWN';
}

export function statusLabel(status: RunnerStatus): string {
  switch (status) {
    case 'OK':
      return 'OK';
    case 'MP':
      return 'MP';
    case 'DSQ':
      return 'DSQ';
    case 'DNF':
      return 'DNF';
    case 'DNS':
      return 'DNS';
    case 'STARTED':
      return 'Running';
    default:
      return '—';
  }
}

type ColumnRole =
  | 'pos'
  | 'bib'
  | 'name'
  | 'firstName'
  | 'lastName'
  | 'club'
  | 'si'
  | 'class'
  | 'start'
  | 'finish'
  | 'time'
  | 'behind'
  | 'status'
  | 'unknown';

function classifyHeader(rawHeader: string): ColumnRole {
  const h = rawHeader.toLowerCase().replace(/[^a-z0-9õäöüšžåøæ\s-]/gi, '').trim();
  if (!h) return 'unknown';

  if (/^(pos|place|pl|rank|koht|sij|sijoitus|plac|platz|rk|#)$/.test(h)) return 'pos';
  if (/^(bib|nr|no|num|stno|number|rinnanum|rinn|startnr)$/.test(h)) return 'bib';
  if (/^(first\s*name|given|eesnimi|etunimi|vorname)$/.test(h)) return 'firstName';
  if (/^(last\s*name|surname|family|perenimi|perekonnanimi|sukunimi|nachname)$/.test(h)) return 'lastName';
  if (/^(name|nimi|runner|athlete|competitor|namn|võistleja|voistleja)$/.test(h)) return 'name';
  if (/^(club|org|organisation|organization|team|klubi|seura|klubb|verein|city|linn|maakond|maa)$/.test(h)) return 'club';
  if (/^(si|sicard|si-card|si\s*card|card|chip|kiip|emit|ecard|si\s*nr|chipnr|kaardi\s*nr|kaart)$/.test(h)) return 'si';
  if (/^(class|klass|category|cat|course|rada|sarja|kl|võistlusklass|voistlusklass)$/.test(h)) return 'class';
  if (/^(start|start\s*time|stardiaeg|lähtö|lähtöaika)$/.test(h)) return 'start';
  if (/^(finish|finish\s*time|finiš|finis|lõpp|maali|maaliaika)$/.test(h)) return 'finish';
  if (/^(time|result|elapsed|net|aeg|tulemus|aika|tid|zeit|fin\s*time|total)$/.test(h)) return 'time';
  if (/^(behind|diff|gap|loss|kaotus|vahe|ero|efter|rückstand|\+-)$/.test(h)) return 'behind';
  if (/^(status|state|stat|staatus|märkus|markus|tulos|comment|note)$/.test(h)) return 'status';

  if (h.includes('si') || h.includes('chip') || h.includes('kiip')) return 'si';
  if (h.includes('club') || h.includes('klubi') || h.includes('seura')) return 'club';
  if (h.includes('class') || h.includes('klass') || h.includes('sarja') || h.includes('rada')) return 'class';
  if (h.includes('name') || h.includes('nimi')) return 'name';
  if (h.includes('time') || h.includes('aeg') || h.includes('aika')) return 'time';
  if (h.includes('behind') || h.includes('diff') || h.includes('kaotus') || h.includes('ero')) return 'behind';
  if (h.includes('status') || h.includes('staatus')) return 'status';

  return 'unknown';
}

function isLikelyClassHeading(text: string): string | null {
  const clean = text.replace(/[:\-–—]+\s*$/, '').trim();
  if (!clean || clean.length > 42) return null;
  if (/^(pos|place|koht|name|nimi|club|klubi|si|time|aeg|results|tulemused|liveresults|live results|updated|uuendatud)/i.test(clean)) {
    return null;
  }
  // Remove trailing count like "M21 (14)" or "M21 - 2.4 km"
  const stripped = clean
    .replace(/\s*\(\d+\s*(?:runners|võistlejat|participants|osalejat)?\)\s*$/i, '')
    .replace(/\s*[-–]\s*\d+[.,]?\d*\s*(?:km|m|kp|controls?)\b.*$/i, '')
    .replace(/\s+\d+[.,]\d+\s*km\b.*$/i, '')
    .trim();
  if (!stripped || stripped.length > 32) return null;

  // Classic orienteering classes: M21, N21, M21A, N45, H21E, D16, MN10, Rada 1, Course A, Open, Vaba
  if (
    /^(?:[MNHD]|MN|HD)\s*\d{1,2}[A-Z0-9+-]{0,4}$/i.test(stripped) ||
    /^(?:rada|course|klass|class|sarja|open|vaba|algajad|easy|short|long|sprint|elite|tervis)\s*[A-Z0-9+-]{0,8}$/i.test(stripped) ||
    /^[A-ZÕÄÖÜ]{1,4}\d{1,2}[A-Z]?$/i.test(stripped)
  ) {
    return stripped;
  }
  return null;
}

function makeEntryId(stationId: StationId | 'manual', idx: number, siCard: string, name: string): string {
  const slug = (siCard || name).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12) || 'runner';
  return `s${stationId}-${idx}-${slug}`;
}

function buildEntryFromCells(
  cells: string[],
  columnMap: Map<ColumnRole, number>,
  currentClass: string,
  stationId: StationId,
  order: number,
  receivedAt: string,
): RunnerEntry | null {
  const get = (role: ColumnRole): string => {
    const idx = columnMap.get(role);
    if (idx === undefined || idx >= cells.length) return '';
    return cells[idx].trim();
  };

  let name = get('name');
  if (!name) {
    const first = get('firstName');
    const last = get('lastName');
    if (first || last) {
      name = `${first} ${last}`.trim();
    }
  }
  if (!name) return null;

  // Skip repeated header rows
  const nameLower = name.toLowerCase();
  if (nameLower === 'name' || nameLower === 'nimi' || nameLower === 'runner' || nameLower === 'võistleja') {
    return null;
  }
  // Skip class divider rows inside tables
  if (cells.filter(Boolean).length === 1) {
    return null;
  }

  const className = get('class') || currentClass || 'Open';
  const club = get('club');
  const siCard = get('si').replace(/[^0-9A-Za-z-]/g, '');
  const bib = get('bib').replace(/[^0-9A-Za-z-]/g, '');
  const startTime = get('start');
  const finishTime = get('finish');
  const timeRaw = get('time');
  const statusRaw = get('status');

  const status = parseStatus(statusRaw, timeRaw);
  const timeSeconds = status === 'MP' || status === 'DSQ' || status === 'DNF' || status === 'DNS'
    ? parseTimeToSeconds(timeRaw)
    : parseTimeToSeconds(timeRaw);

  const finalStatus: RunnerStatus =
    status === 'UNKNOWN' ? (timeSeconds !== null ? 'OK' : 'UNKNOWN') : status;

  return {
    id: makeEntryId(stationId, order, siCard, name),
    stationId,
    bib: bib || undefined,
    name,
    club,
    siCard,
    className,
    startTime: startTime || undefined,
    finishTime: finishTime || undefined,
    timeSeconds,
    timeFormatted: timeSeconds !== null ? formatSeconds(timeSeconds) : statusLabel(finalStatus),
    status: finalStatus,
    rawLine: cells.join(' | '),
    receivedAt,
    sourceOrder: order,
  };
}

function inferColumnMapFromRow(cells: string[]): Map<ColumnRole, number> {
  const map = new Map<ColumnRole, number>();
  // Look for time or status cell first
  let timeIdx = -1;
  for (let i = cells.length - 1; i >= 0; i--) {
    const c = cells[i].trim();
    if (!c) continue;
    if (parseTimeToSeconds(c) !== null && /[:.]/.test(c)) {
      timeIdx = i;
      break;
    }
  }
  if (timeIdx !== -1) {
    map.set('time', timeIdx);
  }
  // Check status token
  for (let i = 0; i < cells.length; i++) {
    if (/^(ok|mp|dsq|dq|dnf|dns|vale|katk|puudub|started|running)$/i.test(cells[i].trim())) {
      map.set('status', i);
      break;
    }
  }
  // First column if numeric / "1." is pos
  let cursor = 0;
  if (/^\d{1,3}\.?$/.test(cells[0]?.trim() ?? '')) {
    map.set('pos', 0);
    cursor = 1;
  }
  // Check for bib or SI card (5-9 digit number)
  for (let i = cursor; i < cells.length; i++) {
    if (i === timeIdx || i === map.get('status')) continue;
    const c = cells[i].trim();
    if (/^\d{5,9}$/.test(c) && !map.has('si')) {
      map.set('si', i);
    } else if (/^\d{1,4}$/.test(c) && !map.has('bib') && i < 3) {
      map.set('bib', i);
    } else if (!map.has('name') && /[a-zA-ZõäöüšžÕÄÖÜŠŽ]{2,}/.test(c)) {
      map.set('name', i);
    } else if (map.has('name') && !map.has('club') && /[a-zA-ZõäöüšžÕÄÖÜŠŽ]{2,}/.test(c) && !/^\+/.test(c)) {
      map.set('club', i);
    }
  }
  return map;
}

function parseHeaderRow(cells: string[]): Map<ColumnRole, number> | null {
  const map = new Map<ColumnRole, number>();
  let matched = 0;
  cells.forEach((cell, idx) => {
    const role = classifyHeader(cell);
    if (role !== 'unknown' && !map.has(role)) {
      map.set(role, idx);
      matched++;
    }
  });
  const hasName = map.has('name') || map.has('firstName') || map.has('lastName');
  const hasDataCol = map.has('time') || map.has('status') || map.has('si') || map.has('club') || map.has('class');
  if (matched >= 2 && (hasName || (map.has('si') && hasDataCol))) {
    return map;
  }
  return null;
}

function parseIofXml(xml: string, stationId: StationId, receivedAt: string): ParseResult {
  const entries: RunnerEntry[] = [];
  let order = 0;

  const titleMatch = xml.match(/<Event[^>]*>[\s\S]*?<Name[^>]*>([\s\S]*?)<\/Name>/i);
  const detectedEventTitle = titleMatch ? stripTags(titleMatch[1]) : undefined;

  const classRegex = /<ClassResult[^>]*>([\s\S]*?)<\/ClassResult>/gi;
  let classMatch: RegExpExecArray | null;
  while ((classMatch = classRegex.exec(xml)) !== null) {
    const block = classMatch[1];
    const classNameMatch = block.match(/<Class[^>]*>[\s\S]*?<Name[^>]*>([\s\S]*?)<\/Name>/i)
      || block.match(/<ClassShortName[^>]*>([\s\S]*?)<\/ClassShortName>/i);
    const className = classNameMatch ? stripTags(classNameMatch[1]) : 'Open';

    const personRegex = /<PersonResult[^>]*>([\s\S]*?)<\/PersonResult>/gi;
    let personMatch: RegExpExecArray | null;
    while ((personMatch = personRegex.exec(block)) !== null) {
      const pBlock = personMatch[1];
      const given = stripTags(pBlock.match(/<Given[^>]*>([\s\S]*?)<\/Given>/i)?.[1] ?? '');
      const family = stripTags(pBlock.match(/<Family[^>]*>([\s\S]*?)<\/Family>/i)?.[1] ?? '');
      const name = `${given} ${family}`.trim();
      if (!name) continue;

      const clubMatch = pBlock.match(/<Organisation[^>]*>[\s\S]*?<Name[^>]*>([\s\S]*?)<\/Name>/i)
        || pBlock.match(/<Club[^>]*>[\s\S]*?<Name[^>]*>([\s\S]*?)<\/Name>/i);
      const club = clubMatch ? stripTags(clubMatch[1]) : '';

      const siMatch = pBlock.match(/<ControlCard[^>]*>([\s\S]*?)<\/ControlCard>/i)
        || pBlock.match(/<CCard[^>]*>[\s\S]*?<CCardId[^>]*>([\s\S]*?)<\/CCardId>/i);
      const siCard = siMatch ? stripTags(siMatch[1]) : '';

      const bibMatch = pBlock.match(/<BibNumber[^>]*>([\s\S]*?)<\/BibNumber>/i);
      const bib = bibMatch ? stripTags(bibMatch[1]) : '';

      const resultBlock = pBlock.match(/<Result[^>]*>([\s\S]*?)<\/Result>/i)?.[1] ?? pBlock;
      const timeRaw = stripTags(resultBlock.match(/<Time[^>]*>([\s\S]*?)<\/Time>/i)?.[1] ?? '');
      const statusRaw = stripTags(resultBlock.match(/<Status[^>]*>([\s\S]*?)<\/Status>/i)?.[1] ?? '');
      const startIso = stripTags(resultBlock.match(/<StartTime[^>]*>([\s\S]*?)<\/StartTime>/i)?.[1] ?? '');
      const finishIso = stripTags(resultBlock.match(/<FinishTime[^>]*>([\s\S]*?)<\/FinishTime>/i)?.[1] ?? '');

      const timeSeconds = parseTimeToSeconds(timeRaw);
      const statusMap: Record<string, RunnerStatus> = {
        ok: 'OK',
        missingpunch: 'MP',
        mispunch: 'MP',
        disqualified: 'DSQ',
        didnotfinish: 'DNF',
        didnotstart: 'DNS',
        active: 'STARTED',
      };
      const normalizedStatus =
        statusMap[statusRaw.toLowerCase().replace(/[^a-z]/g, '')] ?? parseStatus(statusRaw, timeRaw);

      order++;
      entries.push({
        id: makeEntryId(stationId, order, siCard, name),
        stationId,
        bib: bib || undefined,
        name,
        club,
        siCard,
        className,
        startTime: startIso ? startIso.slice(11, 19) || startIso : undefined,
        finishTime: finishIso ? finishIso.slice(11, 19) || finishIso : undefined,
        timeSeconds,
        timeFormatted: timeSeconds !== null ? formatSeconds(timeSeconds) : statusLabel(normalizedStatus),
        status: normalizedStatus,
        receivedAt,
        sourceOrder: order,
      });
    }
  }

  return {
    entries,
    format: 'IOF XML',
    encoding: 'utf-8',
    detectedEventTitle,
    skippedLines: 0,
  };
}

function parseDelimitedLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseCsvOrDelimited(text: string, stationId: StationId, receivedAt: string): ParseResult {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return { entries: [], format: 'CSV / Delimited', encoding: 'utf-8', skippedLines: 0 };
  }

  const sample = lines.slice(0, 8).join('\n');
  const count = (ch: string) => sample.split(ch).length - 1;
  const semiCount = count(';');
  const tabCount = count('\t');
  const commaCount = count(',');
  const delimiter = semiCount >= tabCount && semiCount >= commaCount && semiCount > 0
    ? ';'
    : tabCount >= commaCount && tabCount > 0
      ? '\t'
      : ',';

  const entries: RunnerEntry[] = [];
  let columnMap: Map<ColumnRole, number> | null = null;
  let currentClass = 'Open';
  let order = 0;
  let skipped = 0;

  for (const line of lines) {
    const cells = parseDelimitedLine(line, delimiter);
    if (cells.length === 1) {
      const maybeClass = isLikelyClassHeading(cells[0]);
      if (maybeClass) currentClass = maybeClass;
      continue;
    }
    if (!columnMap) {
      const maybeHeader = parseHeaderRow(cells);
      if (maybeHeader) {
        columnMap = maybeHeader;
        continue;
      }
    }
    const activeMap = columnMap ?? inferColumnMapFromRow(cells);
    order++;
    const entry = buildEntryFromCells(cells, activeMap, currentClass, stationId, order, receivedAt);
    if (entry) {
      entries.push(entry);
    } else {
      skipped++;
    }
  }

  return {
    entries,
    format: 'CSV / Delimited',
    encoding: 'utf-8',
    skippedLines: skipped,
  };
}

function parsePlainTextLines(text: string, stationId: StationId, receivedAt: string): ParseResult {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const entries: RunnerEntry[] = [];
  let currentClass = 'Open';
  let order = 0;
  let skipped = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || /^[-=_*]{4,}$/.test(line)) continue;

    // Check class heading
    const heading = isLikelyClassHeading(line);
    if (heading && !/\d{1,2}:\d{2}/.test(line)) {
      currentClass = heading;
      continue;
    }

    // Try tab / multi-space split (common in SIME <pre> exports)
    const parts = line.split(/\t+|\s{2,}/).map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      const maybeHeader = parseHeaderRow(parts);
      if (maybeHeader) continue;
      const map = inferColumnMapFromRow(parts);
      order++;
      const entry = buildEntryFromCells(parts, map, currentClass, stationId, order, receivedAt);
      if (entry) {
        entries.push(entry);
        continue;
      }
    }

    // Regex fallback for single-space lines like: "1. Kerttu Aru OK Võru 8012345 42:18"
    const m = line.match(
      /^(?:(\d{1,3})\.?\s+)?([A-Za-zõäöüšžÕÄÖÜŠŽ\-'\s]{3,36}?)\s+(?:(\d{5,9})\s+)?(\d{1,2}[:.]\d{2}(?:[:.]\d{2})?|MP|DSQ|DQ|DNF|DNS|Vale|Katk\.?|Puudub)(?:\s+.*)?$/i,
    );
    if (m) {
      const rawNameAndClub = m[2].trim();
      const siCard = m[3] ?? '';
      const timeOrStatus = m[4].trim();
      const status = parseStatus(timeOrStatus, timeOrStatus);
      const timeSeconds = parseTimeToSeconds(timeOrStatus);
      order++;
      entries.push({
        id: makeEntryId(stationId, order, siCard, rawNameAndClub),
        stationId,
        name: rawNameAndClub,
        club: '',
        siCard,
        className: currentClass,
        timeSeconds,
        timeFormatted: timeSeconds !== null ? formatSeconds(timeSeconds) : statusLabel(status),
        status: status === 'UNKNOWN' && timeSeconds !== null ? 'OK' : status,
        rawLine: line,
        receivedAt,
        sourceOrder: order,
      });
      continue;
    }

    skipped++;
  }

  return {
    entries,
    format: 'Plain Text',
    encoding: 'utf-8',
    skippedLines: skipped,
  };
}

function parseHtmlDocument(html: string, stationId: StationId, receivedAt: string): ParseResult {
  // Strip script/style blocks safely without running anything
  const sanitized = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');

  const titleMatch = sanitized.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
    || sanitized.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const detectedEventTitle = titleMatch ? stripTags(titleMatch[1]) : undefined;

  // Tokenize sequentially so we capture class headings appearing right before each table
  const tokenRegex = /(<h[1-5][^>]*>[\s\S]*?<\/h[1-5]>|<caption[^>]*>[\s\S]*?<\/caption>|<tr[^>]*>[\s\S]*?(?=<tr[^>]*>|<\/table>|$)|<p[^>]*>[\s\S]*?<\/p>|<div[^>]*class=["'][^"']*(?:class|header|title|klass)[^"']*["'][^>]*>[\s\S]*?<\/div>)/gi;

  const entries: RunnerEntry[] = [];
  let currentClass = 'Open';
  let columnMap: Map<ColumnRole, number> | null = null;
  let order = 0;
  let skipped = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(sanitized)) !== null) {
    const token = match[1];
    if (/^<tr/i.test(token)) {
      const cells: string[] = [];
      const cellRegex = /<(?:td|th)[^>]*>([\s\S]*?)(?=<\/(?:td|th)>|<td|<th|<\/tr>|$)/gi;
      let cellMatch: RegExpExecArray | null;
      while ((cellMatch = cellRegex.exec(token)) !== null) {
        cells.push(stripTags(cellMatch[1]));
      }
      const nonEmpty = cells.filter(Boolean);
      if (nonEmpty.length === 0) continue;

      if (nonEmpty.length === 1) {
        const maybeClass = isLikelyClassHeading(nonEmpty[0]);
        if (maybeClass) {
          currentClass = maybeClass;
          columnMap = null;
        }
        continue;
      }

      const maybeHeader = parseHeaderRow(cells);
      if (maybeHeader) {
        columnMap = maybeHeader;
        continue;
      }

      const activeMap = columnMap ?? inferColumnMapFromRow(cells);
      order++;
      const entry = buildEntryFromCells(cells, activeMap, currentClass, stationId, order, receivedAt);
      if (entry) {
        entries.push(entry);
      } else {
        skipped++;
      }
    } else {
      const text = stripTags(token);
      const maybeClass = isLikelyClassHeading(text);
      if (maybeClass) {
        currentClass = maybeClass;
        columnMap = null;
      }
    }
  }

  if (entries.length > 0) {
    return {
      entries,
      format: 'HTML Table',
      encoding: 'utf-8',
      detectedEventTitle,
      skippedLines: skipped,
    };
  }

  // Fallback for SIME HTML files using <pre> monospace output
  const preBlocks = [...sanitized.matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/gi)].map((m) =>
    decodeHtmlEntities(m[1].replace(/<[^>]+>/g, '')),
  );
  if (preBlocks.length > 0) {
    const preParsed = parsePlainTextLines(preBlocks.join('\n'), stationId, receivedAt);
    return {
      ...preParsed,
      format: 'HTML Preformatted',
      detectedEventTitle,
    };
  }

  // Last fallback: convert line-breaking HTML tags to newlines and parse plain text
  const flattened = decodeHtmlEntities(
    sanitized
      .replace(/<(?:br|\/p|\/div|\/tr|\/h[1-6]|\/li)[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  );
  const textParsed = parsePlainTextLines(flattened, stationId, receivedAt);
  return {
    ...textParsed,
    detectedEventTitle,
  };
}

export function parseResultsText(
  rawText: string,
  stationId: StationId,
  fileName = 'upload.txt',
  encoding = 'utf-8',
): ParseResult {
  const receivedAt = new Date().toISOString();
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return { entries: [], format: 'Plain Text', encoding, skippedLines: 0 };
  }

  const lowerName = fileName.toLowerCase();

  // JSON array support (for custom API integrations)
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const rows = Array.isArray(parsed)
        ? parsed
        : (parsed && typeof parsed === 'object' && Array.isArray((parsed as { entries?: unknown[] }).entries))
          ? (parsed as { entries: unknown[] }).entries
          : null;
      if (rows) {
        const entries: RunnerEntry[] = [];
        rows.forEach((item, i) => {
          if (!item || typeof item !== 'object') return;
          const r = item as Record<string, unknown>;
          const name = String(r.name ?? '').trim();
          if (!name) return;
          const timeRaw = r.time !== undefined ? String(r.time) : '';
          const timeSeconds = typeof r.timeSeconds === 'number' && Number.isFinite(r.timeSeconds)
            ? r.timeSeconds
            : parseTimeToSeconds(timeRaw);
          const status = parseStatus(String(r.status ?? ''), timeRaw);
          const siCard = String(r.siCard ?? r.si ?? '').trim();
          entries.push({
            id: makeEntryId(stationId, i + 1, siCard, name),
            stationId,
            bib: r.bib ? String(r.bib).trim() : undefined,
            name,
            club: String(r.club ?? '').trim(),
            siCard,
            className: String(r.className ?? r.class ?? 'Open').trim() || 'Open',
            startTime: r.startTime ? String(r.startTime).trim() : undefined,
            finishTime: r.finishTime ? String(r.finishTime).trim() : undefined,
            timeSeconds,
            timeFormatted: timeSeconds !== null ? formatSeconds(timeSeconds) : statusLabel(status),
            status: status === 'UNKNOWN' && timeSeconds !== null ? 'OK' : status,
            receivedAt,
            sourceOrder: i + 1,
          });
        });
        return {
          entries,
          format: 'CSV / Delimited',
          encoding,
          skippedLines: rows.length - entries.length,
        };
      }
    } catch {
      // fall through to other formats
    }
  }

  // IOF XML
  if (lowerName.endsWith('.xml') || /<(?:ResultList|ClassResult|PersonResult)\b/i.test(trimmed)) {
    const res = parseIofXml(trimmed, stationId, receivedAt);
    return { ...res, encoding };
  }

  // HTML
  if (
    lowerName.endsWith('.htm') ||
    lowerName.endsWith('.html') ||
    /<(?:html|table|tr|td|pre|body)\b/i.test(trimmed)
  ) {
    const res = parseHtmlDocument(trimmed, stationId, receivedAt);
    return { ...res, encoding };
  }

  // CSV / TSV / Semicolon
  const firstLines = trimmed.split(/\r?\n/).slice(0, 5).join('\n');
  if (
    lowerName.endsWith('.csv') ||
    lowerName.endsWith('.tsv') ||
    /[;\t]/.test(firstLines) ||
    (firstLines.match(/,/g)?.length ?? 0) >= 4
  ) {
    const res = parseCsvOrDelimited(trimmed, stationId, receivedAt);
    return { ...res, encoding };
  }

  const res = parsePlainTextLines(trimmed, stationId, receivedAt);
  return { ...res, encoding };
}
