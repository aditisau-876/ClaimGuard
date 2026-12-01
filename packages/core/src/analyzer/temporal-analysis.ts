
import type { Predicate } from "@claimguard/shared";

export interface TemporalWindow {
  start: number;
  end: number;
}

const NEGATIVE_INFINITY = Number.NEGATIVE_INFINITY;
const POSITIVE_INFINITY = Number.POSITIVE_INFINITY;

const FULL_WINDOW: TemporalWindow = {
  start: NEGATIVE_INFINITY,
  end: POSITIVE_INFINITY,
};

function normalize(windows: TemporalWindow[]): TemporalWindow[] {
  const valid = windows
    .filter((window) => window.start < window.end)
    .sort((a, b) => a.start - b.start);

  const result: TemporalWindow[] = [];

  for (const window of valid) {
    const previous = result[result.length - 1];

    if (!previous || window.start > previous.end) {
      result.push({ ...window });
    } else {
      previous.end = Math.max(previous.end, window.end);
    }
  }

  return result;
}

function intersect(
  first: TemporalWindow[],
  second: TemporalWindow[],
): TemporalWindow[] {
  const result: TemporalWindow[] = [];

  for (const a of first) {
    for (const b of second) {
      const start = Math.max(a.start, b.start);
      const end = Math.min(a.end, b.end);

      if (start < end) {
        result.push({ start, end });
      }
    }
  }

  return normalize(result);
}

function complement(
  windows: TemporalWindow[],
): TemporalWindow[] {
  const normalized = normalize(windows);

  if (normalized.length === 0) {
    return [{ ...FULL_WINDOW }];
  }

  const result: TemporalWindow[] = [];
  let cursor = NEGATIVE_INFINITY;

  for (const window of normalized) {
    if (cursor < window.start) {
      result.push({
        start: cursor,
        end: window.start,
      });
    }

    cursor = Math.max(cursor, window.end);
  }

  if (cursor < POSITIVE_INFINITY) {
    result.push({
      start: cursor,
      end: POSITIVE_INFINITY,
    });
  }

  return result;
}

function union(
  ...groups: TemporalWindow[][]
): TemporalWindow[] {
  return normalize(groups.flat());
}

/**
 * Convert a predicate to the time intervals during which it evaluates true.
 *
 * Relative predicates are anchored to balanceCreatedAt. When that value
 * is estimated, callers should report the approximation separately.
 */
export function getPredicateWindows(
  predicate: Predicate,
  balanceCreatedAt: number,
): TemporalWindow[] {
  switch (predicate.kind) {
    case "unconditional":
      return [{ ...FULL_WINDOW }];

    case "beforeAbsolute":
      return [
        {
          start: NEGATIVE_INFINITY,
          end: Number(predicate.timestamp),
        },
      ];

    case "beforeRelative":
      return [
        {
          start: NEGATIVE_INFINITY,
          end: balanceCreatedAt + Number(predicate.seconds),
        },
      ];

    case "not":
      return complement(
        getPredicateWindows(
          predicate.predicate,
          balanceCreatedAt,
        ),
      );

    case "and":
      return predicate.predicates.reduce(
        (windows, child) =>
          intersect(
            windows,
            getPredicateWindows(child, balanceCreatedAt),
          ),
        [{ ...FULL_WINDOW }],
      );

    case "or":
      return union(
        ...predicate.predicates.map((child) =>
          getPredicateWindows(child, balanceCreatedAt),
        ),
      );
  }
}

/**
 * Returns true if a predicate has at least one possible time window.
 */
export function isPredicateSatisfiable(
  predicate: Predicate,
  balanceCreatedAt: number,
): boolean {
  return getPredicateWindows(
    predicate,
    balanceCreatedAt,
  ).length > 0;
}

/**
 * Returns true when a predicate can be true at the given time.
 */
export function isPredicateTrueAt(
  predicate: Predicate,
  balanceCreatedAt: number,
  currentTime: number,
): boolean {
  return getPredicateWindows(
    predicate,
    balanceCreatedAt,
  ).some(
    (window) =>
      currentTime >= window.start &&
      currentTime < window.end,
  );
}

/**
 * Find whether the predicate includes relative-time rules.
 */
export function containsRelativePredicate(
  predicate: Predicate,
): boolean {
  switch (predicate.kind) {
    case "beforeRelative":
      return true;

    case "not":
      return containsRelativePredicate(predicate.predicate);

    case "and":
    case "or":
      return predicate.predicates.some(
        containsRelativePredicate,
      );

    case "unconditional":
    case "beforeAbsolute":
      return false;
  }
}

/**
 * Find whether a predicate is always true across the timeline.
 */
export function isPredicateAlwaysTrue(
  predicate: Predicate,
  balanceCreatedAt: number,
): boolean {
  const windows = getPredicateWindows(
    predicate,
    balanceCreatedAt,
  );

  return (
    windows.length === 1 &&
    windows[0]?.start === NEGATIVE_INFINITY &&
    windows[0]?.end === POSITIVE_INFINITY
  );
}

/**
 * Find whether a predicate has any claim window after a timestamp.
 */
export function hasClaimWindowAfter(
  predicate: Predicate,
  balanceCreatedAt: number,
  timestamp: number,
): boolean {
  return getPredicateWindows(
    predicate,
    balanceCreatedAt,
  ).some((window) => window.end > timestamp);
}
