
import { mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";

import { atomicWriteTextFile } from "./atomic-file.js";
import { withExclusiveFileLock } from "./file-lock.js";

import type {
  WatchAlert,
  WatchAlertType,
  WatchBalanceState,
  WatcherSnapshot,
  WatcherStore,
} from "./types.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isValidDateString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    Number.isFinite(Date.parse(value))
  );
}

const ALERT_TYPES = new Set<WatchAlertType>([
  "deadline-approaching",
  "all-claim-windows-expired",
  "balance-not-found",
  "relative-time-unknown",
  "check-failed",
]);

function isValidState(value: unknown): value is WatchBalanceState {
  if (!isRecord(value)) return false;

  return (
    typeof value.balanceId === "string" &&
    value.balanceId.trim().length > 0 &&
    ["tracked", "not-found", "error"].includes(String(value.status)) &&
    ["claimable", "not-currently-claimable", "unknown"].includes(
      String(value.claimability),
    ) &&
    isValidDateString(value.lastCheckedAt) &&
    Array.isArray(value.activeClaimants) &&
    value.activeClaimants.every(
      (claimant) => typeof claimant === "string",
    ) &&
    (
      value.nextDeadlineAt === null ||
      isValidDateString(value.nextDeadlineAt)
    ) &&
    typeof value.relativeTimeUnknown === "boolean" &&
    (
      value.label === undefined ||
      typeof value.label === "string"
    ) &&
    (
      value.asset === undefined ||
      typeof value.asset === "string"
    ) &&
    (
      value.amount === undefined ||
      typeof value.amount === "string"
    ) &&
    (
      value.lastModifiedLedger === undefined ||
      (
        typeof value.lastModifiedLedger === "number" &&
        Number.isSafeInteger(value.lastModifiedLedger) &&
        value.lastModifiedLedger >= 0
      )
    ) &&
    (
      value.error === undefined ||
      typeof value.error === "string"
    )
  );
}

function isValidAlert(value: unknown): value is WatchAlert {
  if (!isRecord(value)) return false;

  return (
    typeof value.id === "string" &&
    value.id.trim().length > 0 &&
    typeof value.type === "string" &&
    ALERT_TYPES.has(value.type as WatchAlertType) &&
    typeof value.balanceId === "string" &&
    value.balanceId.trim().length > 0 &&
    isValidDateString(value.createdAt) &&
    typeof value.message === "string" &&
    (
      value.claimant === undefined ||
      typeof value.claimant === "string"
    ) &&
    (
      value.deadlineAt === undefined ||
      isValidDateString(value.deadlineAt)
    )
  );
}

export function isValidWatcherSnapshot(
  value: unknown,
): value is WatcherSnapshot {
  if (!isRecord(value)) return false;

  return (
    value.version === 1 &&
    isValidDateString(value.updatedAt) &&
    Array.isArray(value.states) &&
    value.states.every(isValidState) &&
    Array.isArray(value.alerts) &&
    value.alerts.every(isValidAlert) &&
    Array.isArray(value.emittedAlertKeys) &&
    value.emittedAlertKeys.every(
      (key) => typeof key === "string" && key.length > 0,
    )
  );
}

export function createEmptyWatcherSnapshot(): WatcherSnapshot {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    states: [],
    alerts: [],
    emittedAlertKeys: [],
  };
}

function cloneSnapshot(snapshot: WatcherSnapshot): WatcherSnapshot {
  return JSON.parse(JSON.stringify(snapshot)) as WatcherSnapshot;
}

export class FileWatcherStore implements WatcherStore {
  constructor(private readonly filePath: string) {
    if (typeof filePath !== "string" || filePath.trim().length === 0) {
      throw new Error("Watcher snapshot file path must not be empty.");
    }
  }

  async load(): Promise<WatcherSnapshot | null> {
    const directory = dirname(this.filePath);
    await mkdir(directory, { recursive: true });

    return withExclusiveFileLock(this.filePath, async () => {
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
        throw new Error("Watcher snapshot contains invalid JSON.");
      }

      if (!isValidWatcherSnapshot(parsed)) {
        throw new Error(
          "Watcher snapshot has an unsupported or invalid format.",
        );
      }

      return cloneSnapshot(parsed);
    });
  }

  async save(snapshot: WatcherSnapshot): Promise<void> {
    if (!isValidWatcherSnapshot(snapshot)) {
      throw new Error(
        "Cannot save an invalid or unsupported watcher snapshot.",
      );
    }

    const directory = dirname(this.filePath);
    await mkdir(directory, { recursive: true });

    const serialized = JSON.stringify(
      cloneSnapshot(snapshot),
      null,
      2,
    );

    await withExclusiveFileLock(this.filePath, async () => {
      await atomicWriteTextFile(
        this.filePath,
        serialized,
        { createDirectory: true },
      );
    });
  }
}
