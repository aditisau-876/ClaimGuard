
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
  restore(snapshot: ObservatoryScanMetricsSnapshot): void;
  recordInterruptedScan(startedAt: number, finishedAt: number): void;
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

  function restore(snapshot: ObservatoryScanMetricsSnapshot): void {
    if (activeScans !== 0 || totalScans !== 0) {
      throw new Error(
        "Scan metrics can only be restored before scan activity begins.",
      );
    }

    const counters = [
      snapshot.totalScans,
      snapshot.activeScans,
      snapshot.completedScans,
      snapshot.failedScans,
      snapshot.totalRecordsProcessed,
    ];

    if (
      !counters.every((value) =>
        Number.isSafeInteger(value) && value >= 0,
      ) ||
      !Number.isFinite(snapshot.totalDurationMs) ||
      snapshot.totalDurationMs < 0 ||
      snapshot.activeScans !== 0 ||
      snapshot.completedScans + snapshot.failedScans !== snapshot.totalScans ||
      !Number.isFinite(snapshot.averageDurationMs) ||
      snapshot.averageDurationMs < 0 ||
      !(
        snapshot.lastStartedAt === null ||
        (Number.isFinite(snapshot.lastStartedAt) && snapshot.lastStartedAt >= 0)
      ) ||
      !(
        snapshot.lastFinishedAt === null ||
        (Number.isFinite(snapshot.lastFinishedAt) && snapshot.lastFinishedAt >= 0)
      ) ||
      Math.abs(
        snapshot.averageDurationMs -
          (snapshot.totalScans === 0
            ? 0
            : snapshot.totalDurationMs / snapshot.totalScans),
      ) >= 0.000001 ||
      (snapshot.totalScans === 0 &&
        (snapshot.lastStartedAt !== null || snapshot.lastFinishedAt !== null)) ||
      (snapshot.totalScans > 0 &&
        (snapshot.lastStartedAt === null || snapshot.lastFinishedAt === null))
    ) {
      throw new Error("Cannot restore invalid Observatory scan metrics.");
    }

    totalScans = snapshot.totalScans;
    activeScans = 0;
    completedScans = snapshot.completedScans;
    failedScans = snapshot.failedScans;
    totalRecordsProcessed = snapshot.totalRecordsProcessed;
    totalDurationMs = snapshot.totalDurationMs;
    lastStartedAt = snapshot.lastStartedAt;
    lastFinishedAt = snapshot.lastFinishedAt;
  }

  function recordInterruptedScan(
    startedAt: number,
    finishedAt: number,
  ): void {
    if (
      !Number.isFinite(startedAt) || startedAt < 0 ||
      !Number.isFinite(finishedAt) || finishedAt < 0
    ) {
      throw new Error("Interrupted scan timestamps must be valid non-negative numbers.");
    }

    if (
      totalScans >= Number.MAX_SAFE_INTEGER ||
      failedScans >= Number.MAX_SAFE_INTEGER
    ) {
      throw new Error("Scan metrics counter capacity has been exceeded.");
    }

    const durationMs = Math.max(0, finishedAt - startedAt);
    if (!Number.isFinite(totalDurationMs + durationMs)) {
      throw new Error("Scan duration metrics capacity has been exceeded.");
    }

    totalScans += 1;
    failedScans += 1;
    totalDurationMs += durationMs;
    lastStartedAt = startedAt;
    lastFinishedAt = finishedAt;
  }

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
      const durationMs = Math.max(
        0,
        finishedAt - startedAt,
      );

      if (!Number.isFinite(totalDurationMs + durationMs)) {
        throw new Error("Scan duration metrics capacity has been exceeded.");
      }

      finished = true;
      activeScans = Math.max(0, activeScans - 1);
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
    restore,
    recordInterruptedScan,
  });
}
