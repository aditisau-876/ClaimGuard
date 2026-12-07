
import { mkdir, readFile } from "node:fs/promises";
import * as path from "node:path";

import { atomicWriteTextFile } from "./atomic-file.js";

import type {
  ObservatoryScanRecord,
  ObservatorySnapshot,
  ObservatoryStore,
} from "./observatory-types.js";

const HISTORY_LIMIT = 100;

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isNonNegativeNumber(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0
  );
}

function isValidDateString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    Number.isFinite(Date.parse(value))
  );
}

function isValidStatistics(value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }

  return [
    "scanned",
    "critical",
    "high",
    "medium",
    "low",
    "info",
    "balancesWithFindings",
  ].every((key) => isNonNegativeNumber(value[key]));
}

function isValidScanRecord(
  value: unknown,
): value is ObservatoryScanRecord {
  if (!isRecord(value)) {
    return false;
  }

  const validStatuses = ["running", "completed", "failed"];

  return (
    typeof value.id === "string" &&
    value.id.length > 0 &&
    validStatuses.includes(String(value.status)) &&
    isValidDateString(value.startedAt) &&
    (
      isValidDateString(value.finishedAt) ||
      value.finishedAt === null
    ) &&
    isNonNegativeNumber(value.scannedThisRun) &&
    typeof value.completed === "boolean" &&
    typeof value.stoppedBecauseOfLimit === "boolean" &&
    isValidStatistics(value.statistics) &&
    (
      value.error === undefined ||
      typeof value.error === "string"
    )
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
    !isValidDateString(value.updatedAt)
  ) {
    return false;
  }

  if (
    value.latestScan !== null &&
    !isValidScanRecord(value.latestScan)
  ) {
    return false;
  }

  return value.history.every(isValidScanRecord);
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
  constructor(private readonly filePath: string) {
    if (filePath.trim().length === 0) {
      throw new Error(
        "Observatory snapshot file path must not be empty.",
      );
    }
  }

  async load(): Promise<ObservatorySnapshot | null> {
    let content: string;

    try {
      content = await readFile(this.filePath, "utf8");
    } catch (error: unknown) {
      if (
        isRecord(error) &&
        error.code === "ENOENT"
      ) {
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

    return parsed;
  }

  async save(snapshot: ObservatorySnapshot): Promise<void> {
    if (!isValidSnapshot(snapshot)) {
      throw new Error(
        "Cannot save an invalid Observatory snapshot.",
      );
    }

    const resolvedPath = path.resolve(this.filePath);
    const directory = path.dirname(resolvedPath);

    await mkdir(directory, { recursive: true });

    await atomicWriteTextFile(
      resolvedPath,
      JSON.stringify(snapshot, null, 2),
    );
  }
}

export function limitObservatoryHistory(
  history: ObservatoryScanRecord[],
  limit = HISTORY_LIMIT,
): ObservatoryScanRecord[] {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new Error(
      "History limit must be a positive integer.",
    );
  }

  return history.slice(0, limit);
}
