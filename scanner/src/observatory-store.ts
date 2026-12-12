
import { mkdir, readFile } from "node:fs/promises";
import * as path from "node:path";

import { atomicWriteTextFile } from "./atomic-file.js";
import { withScannerFileLock } from "./file-lock.js";

import type {
  ObservatoryScanRecord,
  ObservatorySnapshot,
  ObservatoryStore,
} from "./observatory-types.js";
import type { ObservatoryScanMetricsSnapshot } from "./observatory-scan-metrics.js";

const HISTORY_LIMIT = 100;

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isNonNegativeInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function isNonNegativeFiniteNumber(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0
  );
}

function isValidDateString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    Number.isFinite(Date.parse(value))
  );
}

function isValidStatistics(value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }

  const keys = [
    "scanned",
    "critical",
    "high",
    "medium",
    "low",
    "info",
    "balancesWithFindings",
  ];

  return (
    keys.every((key) => isNonNegativeInteger(value[key])) &&
    (value.balancesWithFindings as number) <=
      (value.scanned as number)
  );
}

function isValidScanRecord(
  value: unknown,
): value is ObservatoryScanRecord {
  if (!isRecord(value)) {
    return false;
  }

  const validStatuses = ["running", "completed", "failed"];

  if (
    typeof value.id !== "string" ||
    value.id.trim().length === 0 ||
    !validStatuses.includes(String(value.status)) ||
    !isValidDateString(value.startedAt) ||
    !(
      isValidDateString(value.finishedAt) ||
      value.finishedAt === null
    ) ||
    !isNonNegativeInteger(value.scannedThisRun) ||
    typeof value.completed !== "boolean" ||
    typeof value.stoppedBecauseOfLimit !== "boolean" ||
    !isValidStatistics(value.statistics) ||
    !(
      value.error === undefined ||
      typeof value.error === "string"
    )
  ) {
    return false;
  }

  if (value.status === "running" && value.finishedAt !== null) {
    return false;
  }

  if (value.status !== "running" && value.finishedAt === null) {
    return false;
  }

  if (value.status === "failed" && typeof value.error !== "string") {
    return false;
  }

  return true;
}


function isValidScanMetrics(
  value: unknown,
): value is ObservatoryScanMetricsSnapshot {
  if (!isRecord(value)) return false;

  const counters = [
    "totalScans",
    "activeScans",
    "completedScans",
    "failedScans",
    "totalRecordsProcessed",
  ];

  if (
    !counters.every((key) => isNonNegativeInteger(value[key])) ||
    !isNonNegativeFiniteNumber(value.totalDurationMs) ||
    value.activeScans !== 0 ||
    (value.completedScans as number) + (value.failedScans as number) !==
      value.totalScans ||
    typeof value.averageDurationMs !== "number" ||
    !Number.isFinite(value.averageDurationMs) ||
    value.averageDurationMs < 0 ||
    !(value.lastStartedAt === null ||
      isNonNegativeFiniteNumber(value.lastStartedAt)) ||
    !(value.lastFinishedAt === null ||
      isNonNegativeFiniteNumber(value.lastFinishedAt))
  ) {
    return false;
  }

  const finishedScans =
    (value.completedScans as number) + (value.failedScans as number);
  const expectedAverage = finishedScans === 0
    ? 0
    : (value.totalDurationMs as number) / finishedScans;

  return (
    Math.abs((value.averageDurationMs as number) - expectedAverage) < 0.000001 &&
    (value.totalScans === 0
      ? value.lastStartedAt === null && value.lastFinishedAt === null
      : value.lastStartedAt !== null && value.lastFinishedAt !== null)
  );
}

function isValidSnapshot(
  value: unknown,
): value is ObservatorySnapshot {
  if (!isRecord(value)) {
    return false;
  }

  const statuses = [
    "idle",
    "running",
    "completed",
    "failed",
  ];

  if (
    value.version !== 1 ||
    !statuses.includes(String(value.status)) ||
    !(
      isValidDateString(value.lastStartedAt) ||
      value.lastStartedAt === null
    ) ||
    !(
      isValidDateString(value.lastCompletedAt) ||
      value.lastCompletedAt === null
    ) ||
    !Array.isArray(value.history) ||
    value.history.length > HISTORY_LIMIT ||
    !isValidDateString(value.updatedAt) ||
    (value.scanMetrics !== undefined && !isValidScanMetrics(value.scanMetrics))
  ) {
    return false;
  }

  if (
    value.latestScan !== null &&
    !isValidScanRecord(value.latestScan)
  ) {
    return false;
  }

  if (!value.history.every(isValidScanRecord)) {
    return false;
  }

  if (
    value.status === "idle" &&
    value.latestScan !== null
  ) {
    return false;
  }

  if (
    value.status === "running" &&
    value.latestScan?.status !== "running"
  ) {
    return false;
  }

  if (
    (value.status === "completed" || value.status === "failed") &&
    value.latestScan?.status !== value.status
  ) {
    return false;
  }

  return true;
}

function cloneScanRecord(
  record: ObservatoryScanRecord,
): ObservatoryScanRecord {
  return {
    ...record,
    statistics: { ...record.statistics },
  };
}

function cloneSnapshot(
  snapshot: ObservatorySnapshot,
): ObservatorySnapshot {
  return {
    ...snapshot,
    latestScan:
      snapshot.latestScan === null
        ? null
        : cloneScanRecord(snapshot.latestScan),
    history: snapshot.history.map(cloneScanRecord),
    ...(snapshot.scanMetrics
      ? { scanMetrics: { ...snapshot.scanMetrics } }
      : {}),
  };
}

function isNotFoundError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "ENOENT"
  );
}

export function createEmptyObservatorySnapshot(): ObservatorySnapshot {
  return {
    version: 1,
    status: "idle",
    lastStartedAt: null,
    lastCompletedAt: null,
    latestScan: null,
    history: [],
    updatedAt: new Date().toISOString(),
  };
}

export class FileObservatoryStore implements ObservatoryStore {
  private readonly filePath: string;

  constructor(filePath: string) {
    if (
      typeof filePath !== "string" ||
      filePath.trim().length === 0
    ) {
      throw new Error(
        "Observatory snapshot file path must not be empty.",
      );
    }

    this.filePath = path.resolve(filePath);
  }

  async load(): Promise<ObservatorySnapshot | null> {
    await mkdir(path.dirname(this.filePath), {
      recursive: true,
    });

    return withScannerFileLock(this.filePath, async () => {
      let content: string;

      try {
        content = await readFile(this.filePath, "utf8");
      } catch (error: unknown) {
        if (isNotFoundError(error)) {
          return null;
        }

        throw error;
      }

      let parsed: unknown;

      try {
        parsed = JSON.parse(content);
      } catch {
        throw new Error(
          "Observatory snapshot contains invalid JSON. " +
            "The existing file was preserved.",
        );
      }

      if (!isValidSnapshot(parsed)) {
        throw new Error(
          "Observatory snapshot has an unsupported or invalid format. " +
            "The existing file was preserved.",
        );
      }

      return cloneSnapshot(parsed);
    });
  }

  async save(snapshot: ObservatorySnapshot): Promise<void> {
    if (!isValidSnapshot(snapshot)) {
      throw new Error(
        "Cannot save an invalid Observatory snapshot.",
      );
    }

    const snapshotCopy = cloneSnapshot(snapshot);
    const contents = `${JSON.stringify(snapshotCopy, null, 2)}\n`;

    await mkdir(path.dirname(this.filePath), {
      recursive: true,
    });

    await withScannerFileLock(this.filePath, async () => {
      await atomicWriteTextFile(
        this.filePath,
        contents,
        { createDirectory: true },
      );
    });
  }
}

export function limitObservatoryHistory(
  history: ObservatoryScanRecord[],
  limit = HISTORY_LIMIT,
): ObservatoryScanRecord[] {
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new Error(
      "History limit must be a positive integer.",
    );
  }

  return history.slice(0, limit).map(cloneScanRecord);
}
