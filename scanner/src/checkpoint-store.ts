
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

import { atomicWriteTextFile } from "./atomic-file.js";
import { withScannerFileLock } from "./file-lock.js";

import type {
  RiskStatistics,
  ScannerCheckpoint,
} from "./types.js";

export function createEmptyStatistics(): RiskStatistics {
  return {
    scanned: 0,
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0,
    balancesWithFindings: 0,
  };
}

export function createInitialCheckpoint(
  horizonUrl: string,
): ScannerCheckpoint {
  return {
    version: 1,
    horizonUrl,
    lastPagingToken: null,
    scannedCount: 0,
    statistics: createEmptyStatistics(),
    updatedAt: new Date().toISOString(),
  };
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function isValidStatistics(value: unknown): value is RiskStatistics {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }

  const candidate = value as Partial<RiskStatistics>;

  return (
    isNonNegativeSafeInteger(candidate.scanned) &&
    isNonNegativeSafeInteger(candidate.critical) &&
    isNonNegativeSafeInteger(candidate.high) &&
    isNonNegativeSafeInteger(candidate.medium) &&
    isNonNegativeSafeInteger(candidate.low) &&
    isNonNegativeSafeInteger(candidate.info) &&
    isNonNegativeSafeInteger(candidate.balancesWithFindings) &&
    candidate.balancesWithFindings <= candidate.scanned
  );
}

export function isValidScannerCheckpoint(
  value: unknown,
): value is ScannerCheckpoint {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    return false;
  }

  const candidate = value as Partial<ScannerCheckpoint>;

  if (
    candidate.version !== 1 ||
    typeof candidate.horizonUrl !== "string" ||
    candidate.horizonUrl.trim().length === 0 ||
    !(
      typeof candidate.lastPagingToken === "string" ||
      candidate.lastPagingToken === null
    ) ||
    (typeof candidate.lastPagingToken === "string" &&
      candidate.lastPagingToken.trim().length === 0) ||
    !isNonNegativeSafeInteger(candidate.scannedCount) ||
    typeof candidate.updatedAt !== "string" ||
    !Number.isFinite(Date.parse(candidate.updatedAt)) ||
    !isValidStatistics(candidate.statistics)
  ) {
    return false;
  }

  return candidate.statistics.scanned === candidate.scannedCount;
}

function cloneCheckpoint(
  checkpoint: ScannerCheckpoint,
): ScannerCheckpoint {
  return {
    ...checkpoint,
    statistics: { ...checkpoint.statistics },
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

export class FileCheckpointStore {
  private readonly filePath: string;

  constructor(filePath: string) {
    if (typeof filePath !== "string" || filePath.trim().length === 0) {
      throw new Error("Checkpoint file path must not be empty.");
    }

    this.filePath = path.resolve(filePath);
  }

  async load(): Promise<ScannerCheckpoint | null> {
    await mkdir(path.dirname(this.filePath), { recursive: true });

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
        throw new Error("Scanner checkpoint contains invalid JSON.");
      }

      if (!isValidScannerCheckpoint(parsed)) {
        throw new Error(
          "Scanner checkpoint has an unsupported or invalid format.",
        );
      }

      return cloneCheckpoint(parsed);
    });
  }

  async save(checkpoint: ScannerCheckpoint): Promise<void> {
    if (!isValidScannerCheckpoint(checkpoint)) {
      throw new Error(
        "Cannot save an invalid scanner checkpoint.",
      );
    }

    await mkdir(path.dirname(this.filePath), { recursive: true });

    const snapshot = cloneCheckpoint(checkpoint);
    const contents = `${JSON.stringify(snapshot, null, 2)}\n`;

    await withScannerFileLock(this.filePath, async () => {
      await atomicWriteTextFile(this.filePath, contents, {
        createDirectory: true,
      });
    });
  }
}
