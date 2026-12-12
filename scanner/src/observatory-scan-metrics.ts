
export type ObservatoryScanOutcome =
  | "completed"
  | "failed";

export interface ObservatoryScanMetricsSnapshot {
  totalScans: number;
  activeScans: number;
  completedScans: number;
  failedScans: number;
  totalRecordsProcessed: number;
  totalDurationMs: number;
  averageDurationMs: number;
  lastStartedAt: number | null;
  lastFinishedAt: number | null;
}

export interface ObservatoryScanMetricsOptions {
  clock?: () => number;
}

export interface ObservatoryScanTracker {
  recordProgress(recordsProcessed: number): void;
  finish(outcome: ObservatoryScanOutcome): void;
}

export interface ObservatoryScanMetrics {
  beginScan(): ObservatoryScanTracker;
  snapshot(): ObservatoryScanMetricsSnapshot;
}

function readClock(clock: () => number): number {
  const value = clock();

  if (!Number.isFinite(value) || value < 0) {
    throw new Error(
      "The scan metrics clock returned an invalid timestamp.",
    );
  }

  return value;
}

function validateRecordCount(value: number): void {
  if (
    !Number.isSafeInteger(value) ||
    value < 0
  ) {
    throw new Error(
      "Processed record count must be a non-negative safe integer.",
    );
  }
}

export function createObservatoryScanMetrics(
  options: ObservatoryScanMetricsOptions = {},
): ObservatoryScanMetrics {
  const clock = options.clock ?? Date.now;

  let totalScans = 0;
  let activeScans = 0;
  let completedScans = 0;
  let failedScans = 0;
  let totalRecordsProcessed = 0;
  let totalDurationMs = 0;

  let lastStartedAt: number | null = null;
  let lastFinishedAt: number | null = null;

  function beginScan(): ObservatoryScanTracker {
    const startedAt = readClock(clock);

    if (
      totalScans >= Number.MAX_SAFE_INTEGER ||
      activeScans >= Number.MAX_SAFE_INTEGER
    ) {
      throw new Error(
        "Scan metrics counter capacity has been exceeded.",
      );
    }

    totalScans += 1;
    activeScans += 1;
    lastStartedAt = startedAt;

    let finished = false;
    let scanRecordsProcessed = 0;

    function recordProgress(recordsProcessed: number): void {
      if (finished) {
        throw new Error(
          "Cannot update progress after a scan has finished.",
        );
      }

      validateRecordCount(recordsProcessed);

      if (recordsProcessed < scanRecordsProcessed) {
        throw new Error(
          "Scan progress cannot move backwards.",
        );
      }

      const difference =
        recordsProcessed - scanRecordsProcessed;

      if (
        totalRecordsProcessed >
        Number.MAX_SAFE_INTEGER - difference
      ) {
        throw new Error(
          "Processed record metrics capacity has been exceeded.",
        );
      }

      totalRecordsProcessed += difference;
      scanRecordsProcessed = recordsProcessed;
    }

    function finish(outcome: ObservatoryScanOutcome): void {
      if (finished) {
        return;
      }

      if (
        outcome !== "completed" &&
        outcome !== "failed"
      ) {
        throw new Error(
          "Invalid scan completion outcome.",
        );
      }

      const finishedAt = readClock(clock);

      finished = true;
      activeScans = Math.max(0, activeScans - 1);

      const durationMs = Math.max(
        0,
        finishedAt - startedAt,
      );

      totalDurationMs += durationMs;
      lastFinishedAt = finishedAt;

      if (outcome === "completed") {
        completedScans += 1;
      } else {
        failedScans += 1;
      }
    }

    return Object.freeze({
      recordProgress,
      finish,
    });
  }

  function snapshot(): ObservatoryScanMetricsSnapshot {
    return Object.freeze({
      totalScans,
      activeScans,
      completedScans,
      failedScans,
      totalRecordsProcessed,
      totalDurationMs,
      averageDurationMs:
        completedScans + failedScans === 0
          ? 0
          : totalDurationMs /
            (completedScans + failedScans),
      lastStartedAt,
      lastFinishedAt,
    });
  }

  return Object.freeze({
    beginScan,
    snapshot,
  });
}
