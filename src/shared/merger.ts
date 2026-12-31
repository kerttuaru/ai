import { formatBehind, formatSeconds, statusLabel } from './parser.ts';
import type {
  ConflictStrategy,
  DedupeKey,
  MergeConflict,
  MergedClass,
  MergedRunner,
  MergeOutput,
  PersistedState,
  RunnerEntry,
  RunnerStatus,
} from './types.ts';

function normalizeToken(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export function computeMergeKey(entry: RunnerEntry, dedupeKey: DedupeKey): string {
  const si = entry.siCard.replace(/[^0-9A-Za-z]/g, '').toLowerCase();
  const nameKey = normalizeToken(entry.name);
  const classKey = normalizeToken(entry.className || 'open');

  if (dedupeKey === 'si_only') {
    return si ? `si:${si}` : `nc:${classKey}:${nameKey}`;
  }
  if (dedupeKey === 'name_class') {
    return `nc:${classKey}:${nameKey}`;
  }
  // Default: si_then_name
  if (si) {
    return `si:${si}`;
  }
  return `nc:${classKey}:${nameKey}`;
}

const STATUS_RANK: Record<RunnerStatus, number> = {
  OK: 1,
  MP: 2,
  DSQ: 3,
  DNF: 4,
  DNS: 5,
  STARTED: 6,
  UNKNOWN: 7,
};

function isFinishedValid(entry: RunnerEntry): boolean {
  return entry.status === 'OK' && entry.timeSeconds !== null;
}

function entriesDiffer(a: RunnerEntry, b: RunnerEntry): boolean {
  if (a.status !== b.status) return true;
  if (a.timeSeconds !== b.timeSeconds) return true;
  if (normalizeToken(a.className) !== normalizeToken(b.className)) return true;
  return false;
}

function pickWinner(
  a: RunnerEntry,
  b: RunnerEntry,
  strategy: ConflictStrategy,
): { winner: RunnerEntry; reason: string } {
  if (strategy === 'station_1') {
    return { winner: a, reason: 'Station 1 priority rule' };
  }
  if (strategy === 'station_2') {
    return { winner: b, reason: 'Station 2 priority rule' };
  }

  if (strategy === 'valid_first') {
    const aValid = isFinishedValid(a);
    const bValid = isFinishedValid(b);
    if (aValid && !bValid) return { winner: a, reason: 'Valid OK result preferred' };
    if (bValid && !aValid) return { winner: b, reason: 'Valid OK result preferred' };
    const aTime = Date.parse(a.receivedAt) || 0;
    const bTime = Date.parse(b.receivedAt) || 0;
    return bTime >= aTime
      ? { winner: b, reason: 'Newer valid readout' }
      : { winner: a, reason: 'Newer valid readout' };
  }

  if (strategy === 'fastest') {
    if (isFinishedValid(a) && isFinishedValid(b)) {
      if ((a.timeSeconds ?? Infinity) <= (b.timeSeconds ?? Infinity)) {
        return { winner: a, reason: 'Fastest recorded time' };
      }
      return { winner: b, reason: 'Fastest recorded time' };
    }
    if (isFinishedValid(a)) return { winner: a, reason: 'Valid finish time available' };
    if (isFinishedValid(b)) return { winner: b, reason: 'Valid finish time available' };
  }

  // Default: latest (still prefer a finished result over STARTED if one station finished!)
  if (a.status === 'STARTED' && b.status !== 'STARTED') {
    return { winner: b, reason: 'Finished readout replaced active runner' };
  }
  if (b.status === 'STARTED' && a.status !== 'STARTED') {
    return { winner: a, reason: 'Finished readout replaced active runner' };
  }

  const aTs = Date.parse(a.receivedAt) || 0;
  const bTs = Date.parse(b.receivedAt) || 0;
  if (bTs > aTs) return { winner: b, reason: 'Latest readout timestamp' };
  if (aTs > bTs) return { winner: a, reason: 'Latest readout timestamp' };
  return { winner: b, reason: 'Most recent sync' };
}

function naturalClassCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function sortClassRunners(a: MergedRunner, b: MergedRunner): number {
  const rankA = STATUS_RANK[a.status];
  const rankB = STATUS_RANK[b.status];
  if (rankA !== rankB) return rankA - rankB;

  if (a.status === 'OK' && b.status === 'OK') {
    const tA = a.timeSeconds ?? Number.MAX_SAFE_INTEGER;
    const tB = b.timeSeconds ?? Number.MAX_SAFE_INTEGER;
    if (tA !== tB) return tA - tB;
  }

  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
}

export function mergeStations(state: PersistedState): MergeOutput {
  const { settings, entriesByStation, manualEntries, manualOverrides } = state;
  const byKey = new Map<string, { s1?: RunnerEntry; s2?: RunnerEntry; manual?: RunnerEntry }>();

  for (const entry of entriesByStation['1']) {
    const key = computeMergeKey(entry, settings.dedupeKey);
    const existing = byKey.get(key) ?? {};
    // Keep latest duplicate within the same station
    if (!existing.s1 || isFinishedValid(entry) || !isFinishedValid(existing.s1)) {
      existing.s1 = entry;
    }
    byKey.set(key, existing);
  }

  for (const entry of entriesByStation['2']) {
    const key = computeMergeKey(entry, settings.dedupeKey);
    const existing = byKey.get(key) ?? {};
    if (!existing.s2 || isFinishedValid(entry) || !isFinishedValid(existing.s2)) {
      existing.s2 = entry;
    }
    byKey.set(key, existing);
  }

  for (const entry of manualEntries) {
    const key = computeMergeKey(entry, settings.dedupeKey);
    const existing = byKey.get(key) ?? {};
    existing.manual = entry;
    byKey.set(key, existing);
  }

  const conflicts: MergeConflict[] = [];
  const mergedList: MergedRunner[] = [];
  let station1OnlyCount = 0;
  let station2OnlyCount = 0;
  let bothStationsCount = 0;

  for (const [mergeKey, group] of byKey.entries()) {
    const override = manualOverrides[mergeKey];
    if (override?.runner?.deleted) {
      continue;
    }

    const { s1, s2, manual } = group;
    let chosen: RunnerEntry;
    let source: '1' | '2' | 'both' | 'manual';
    let chosenFrom: '1' | '2' | 'manual';
    let hasConflict = false;
    let conflictId: string | undefined;

    if (s1 && s2) {
      bothStationsCount++;
      source = 'both';
      const differs = entriesDiffer(s1, s2);
      const { winner, reason } = pickWinner(s1, s2, settings.conflictStrategy);

      if (override?.preferStation === '1') {
        chosen = s1;
        chosenFrom = '1';
      } else if (override?.preferStation === '2') {
        chosen = s2;
        chosenFrom = '2';
      } else if (manual) {
        chosen = manual;
        chosenFrom = 'manual';
      } else {
        chosen = winner;
        chosenFrom = winner.stationId === '2' ? '2' : '1';
      }

      if (differs) {
        hasConflict = true;
        conflictId = `cf-${mergeKey}`;
        const isResolvedManually = Boolean(override?.preferStation || override?.runner || manual);
        conflicts.push({
          id: conflictId,
          mergeKey,
          runnerName: chosen.name,
          className: chosen.className,
          siCard: chosen.siCard || s1.siCard || s2.siCard,
          station1: s1,
          station2: s2,
          chosenStation: chosenFrom,
          resolutionReason: override?.preferStation
            ? `Manual choice: Station ${override.preferStation}`
            : reason,
          isResolvedManually,
        });
      }
    } else if (manual) {
      chosen = manual;
      source = 'manual';
      chosenFrom = 'manual';
    } else if (s1) {
      station1OnlyCount++;
      chosen = s1;
      source = '1';
      chosenFrom = '1';
    } else if (s2) {
      station2OnlyCount++;
      chosen = s2;
      source = '2';
      chosenFrom = '2';
    } else {
      continue;
    }

    // Apply any field-level manual override
    const patch = override?.runner;
    const finalStatus: RunnerStatus = patch?.status ?? chosen.status;
    const finalTimeSeconds = patch && 'timeSeconds' in patch ? (patch.timeSeconds ?? null) : chosen.timeSeconds;
    const finalClass = patch?.className?.trim() || chosen.className || 'Open';

    mergedList.push({
      mergeKey,
      place: null,
      placeDisplay: '',
      bib: patch?.bib ?? chosen.bib,
      name: patch?.name?.trim() || chosen.name,
      club: patch?.club ?? chosen.club,
      siCard: patch?.siCard ?? chosen.siCard,
      className: finalClass,
      startTime: patch?.startTime ?? chosen.startTime,
      finishTime: patch?.finishTime ?? chosen.finishTime,
      timeSeconds: finalTimeSeconds,
      timeFormatted:
        finalTimeSeconds !== null && (finalStatus === 'OK' || finalStatus === 'UNKNOWN')
          ? formatSeconds(finalTimeSeconds)
          : finalTimeSeconds !== null
            ? formatSeconds(finalTimeSeconds)
            : statusLabel(finalStatus),
      behindSeconds: null,
      behindFormatted: '',
      status: finalStatus,
      source,
      chosenFrom,
      hasConflict,
      conflictId,
      receivedAt: override?.updatedAt ?? chosen.receivedAt,
      isManualOverride: Boolean(override),
    });
  }

  // Group by class and compute rankings + time behind leader
  const classMap = new Map<string, MergedRunner[]>();
  for (const runner of mergedList) {
    const bucket = classMap.get(runner.className) ?? [];
    bucket.push(runner);
    classMap.set(runner.className, bucket);
  }

  const classNames = [...classMap.keys()].sort(naturalClassCompare);
  const classes: MergedClass[] = [];
  const flatRunners: MergedRunner[] = [];
  let finishedCount = 0;
  let issueCount = 0;

  for (const className of classNames) {
    const runners = classMap.get(className)!.sort(sortClassRunners);
    let leaderTime: number | null = null;
    let lastTime: number | null = null;
    let lastPlace = 0;
    let classFinished = 0;
    let classIssues = 0;

    runners.forEach((runner, idx) => {
      if (runner.status === 'OK' && runner.timeSeconds !== null) {
        classFinished++;
        finishedCount++;
        if (leaderTime === null) {
          leaderTime = runner.timeSeconds;
        }
        if (lastTime !== null && runner.timeSeconds === lastTime) {
          runner.place = lastPlace;
        } else {
          runner.place = idx + 1;
          lastPlace = runner.place;
          lastTime = runner.timeSeconds;
        }
        runner.placeDisplay = `${runner.place}.`;
        const diff = runner.timeSeconds - leaderTime;
        runner.behindSeconds = diff;
        runner.behindFormatted = diff === 0 ? '—' : formatBehind(diff);
      } else {
        runner.place = null;
        runner.placeDisplay = runner.status === 'STARTED' ? '' : statusLabel(runner.status);
        runner.behindSeconds = null;
        runner.behindFormatted = '';
        if (runner.status === 'MP' || runner.status === 'DSQ' || runner.status === 'DNF' || runner.status === 'DNS') {
          classIssues++;
          issueCount++;
        }
      }
      flatRunners.push(runner);
    });

    classes.push({
      className,
      totalCount: runners.length,
      finishedCount: classFinished,
      issueCount: classIssues,
      runners,
    });
  }

  const unresolvedConflictCount = conflicts.filter((c) => !c.isResolvedManually).length;

  return {
    classes,
    flatRunners,
    conflicts,
    summary: {
      totalRunners: flatRunners.length,
      finishedCount,
      issueCount,
      classCount: classes.length,
      station1OnlyCount,
      station2OnlyCount,
      bothStationsCount,
      conflictCount: conflicts.length,
      unresolvedConflictCount,
    },
  };
}
