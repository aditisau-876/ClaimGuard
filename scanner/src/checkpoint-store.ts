import {
  mkdir,
  readFile,
  rename,
  writeFile,
} from "node:fs/promises";

import path from "node:path";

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

function isValidCheckpoint(
  value: unknown,
): value is ScannerCheckpoint {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const candidate = value as Partial<ScannerCheckpoint>;

  return (
    candidate.version === 1 &&
    typeof candidate.horizonUrl === "string" &&
    (typeof candidate.lastPagingToken === "string" ||
      candidate.lastPagingToken === null) &&
    typeof candidate.scannedCount === "number" &&
    typeof candidate.updatedAt === "string" &&
    typeof candidate.statistics === "object" &&
    candidate.statistics !== null
  );
}

export class FileCheckpointStore {
  constructor(private readonly filePath: string) {}

  async load(): Promise<ScannerCheckpoint | null> {
    let content: string;

    try {
      content = await readFile(this.filePath, "utf8");
    } catch (error: unknown) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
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
      throw new Error("Scanner checkpoint contains invalid JSON.");
    }

    if (!isValidCheckpoint(parsed)) {
      throw new Error("Scanner checkpoint has an unsupported or invalid format.");
    }

    return parsed;
  }

  async save(checkpoint: ScannerCheckpoint): Promise<void> {
    const resolvedPath = path.resolve(this.filePath);
    const directory = path.dirname(resolvedPath);

    await mkdir(directory, { recursive: true });

    const temporaryPath = `${resolvedPath}.tmp`;

    await writeFile(
      temporaryPath,
      JSON.stringify(checkpoint, null, 2),
      "utf8",
    );

    await rename(temporaryPath, resolvedPath);
  }
}