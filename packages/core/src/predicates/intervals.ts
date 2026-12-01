import type { TimeInterval } from "@claimguard/shared";

export function normalizeIntervals(
  intervals: TimeInterval[],
): TimeInterval[] {
  const valid = intervals
    .filter(
      (interval) =>
        Number.isFinite(interval.start) &&
        (Number.isFinite(interval.end) || interval.end === Infinity) &&
        interval.start < interval.end,
    )
    .sort((a, b) => a.start - b.start);

  const merged: TimeInterval[] = [];

  for (const current of valid) {
    const previous = merged.at(-1);

    if (!previous || current.start > previous.end) {
      merged.push({ ...current });
      continue;
    }

    previous.end = Math.max(previous.end, current.end);
  }

  return merged;
}

export function unionIntervals(
  ...groups: TimeInterval[][]
): TimeInterval[] {
  return normalizeIntervals(groups.flat());
}

export function intersectIntervals(
  first: TimeInterval[],
  second: TimeInterval[],
): TimeInterval[] {
  const a = normalizeIntervals(first);
  const b = normalizeIntervals(second);

  const result: TimeInterval[] = [];
  let i = 0;
  let j = 0;

  while (i < a.length && j < b.length) {
    const start = Math.max(a[i]!.start, b[j]!.start);
    const end = Math.min(a[i]!.end, b[j]!.end);

    if (start < end) {
      result.push({ start, end });
    }

    if (a[i]!.end < b[j]!.end) {
      i++;
    } else {
      j++;
    }
  }

  return normalizeIntervals(result);
}

export function complementIntervals(
  intervals: TimeInterval[],
  bounds: TimeInterval,
): TimeInterval[] {
  if (bounds.start >= bounds.end) {
    return [];
  }

  const clipped = intersectIntervals(intervals, [bounds]);
  const result: TimeInterval[] = [];
  let cursor = bounds.start;

  for (const interval of clipped) {
    if (cursor < interval.start) {
      result.push({
        start: cursor,
        end: interval.start,
      });
    }

    cursor = Math.max(cursor, interval.end);
  }

  if (cursor < bounds.end) {
    result.push({
      start: cursor,
      end: bounds.end,
    });
  }

  return result;
}

export function intervalContains(
  intervals: TimeInterval[],
  timestamp: number,
): boolean {
  return normalizeIntervals(intervals).some(
    (interval) => timestamp >= interval.start && timestamp < interval.end,
  );
}

export function intervalDuration(
  intervals: TimeInterval[],
): number {
  return normalizeIntervals(intervals).reduce(
    (total, interval) => total + interval.end - interval.start,
    0,
  );
}