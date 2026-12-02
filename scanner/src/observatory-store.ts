
import {
  mkdir,
  readFile,
  rename,
  writeFile,
} from "node:fs/promises";

import { randomUUID } from "node:crypto";
import * as path from "node:path";

import type {
  ObservatoryScanRecord,
  ObservatorySnapshot,
  ObservatoryStore,
} from "./observatory-types.js";

const HISTORY_LIMIT = 100;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonNegativeNumber(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0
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
    validStatuses.includes(String(value.status)) &&
    typeof value.startedAt === "string" &&
    (typeof value.finishedAt === "string" ||
      value.finishedAt === null) &&
    isNonNegativeNumber(value.scannedThisRun) &&
    typeof value.completed === "boolean" &&
    typeof value.stoppedBecauseOfLimit === "boolean" &&
    isValidStatistics(value.statistics) &&
    (value.error === undefined || typeof value.error === "string")
  );
}

function isValidSnapshot(
  value: unknown,
): value is ObservatorySnapshot {
  if (!isRecord(value)) {
    return false;
  }

  const statuses = ["idle", "running", "completed", "failed"];

  const validNullableDate = (date: unknown) =>
    typeof date === "string" || date === null;

  if (
    value.version !== 1 ||
    !statuses.includes(String(value.status)) ||
    !validNullableDate(value.lastStartedAt) ||
    !validNullableDate(value.lastCompletedAt) ||
    !Array.isArray(value.history) ||
    typeof value.updatedAt !== "string"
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
  constructor(private readonly filePath: string) {}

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
        "Observatory snapshot contains invalid JSON.",
      );
    }

    if (!isValidSnapshot(parsed)) {
      throw new Error(
        "Observatory snapshot has an unsupported or invalid format.",
      );
    }

    return parsed;
  }

  async save(snapshot: ObservatorySnapshot): Promise<void> {
    const resolvedPath = path.resolve(this.filePath);
    const directory = path.dirname(resolvedPath);

    await mkdir(directory, { recursive: true });

    const temporaryPath =
      `${resolvedPath}.${randomUUID()}.tmp`;

    try {
      await writeFile(
        temporaryPath,
        JSON.stringify(snapshot, null, 2),
        {
          encoding: "utf8",
          flag: "wx",
        },
      );

      await rename(temporaryPath, resolvedPath);
    } catch (error) {
      throw error;
    }
  }
}

export function limitObservatoryHistory(
  history: ObservatoryScanRecord[],
  limit = HISTORY_LIMIT,
): ObservatoryScanRecord[] {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new Error("History limit must be a positive integer.");
  }

  return history.slice(0, limit);
}
