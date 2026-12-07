
import {
  mkdir,
  open,
  readFile,
} from "node:fs/promises";

import * as path from "node:path";

import type {
  RiskFinding,
  RiskSeverity,
  ScannedBalance,
} from "./types.js";

import { withScannerFileLock } from "./file-lock.js";

export interface ScanResultRecord extends ScannedBalance {
  scanId: string;
  scannedAt: string;
}

export interface ScanResultQuery {
  scanId?: string;
  severity?: RiskSeverity;
  ruleId?: string;
  limit?: number;
  offset?: number;
}

export interface ScanResultStore {
  append(record: ScanResultRecord): Promise<void>;
  list(query?: ScanResultQuery): Promise<ScanResultRecord[]>;
}

const SEVERITIES: RiskSeverity[] = [
  "critical",
  "high",
  "medium",
  "low",
  "info",
];

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isValidDateString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    Number.isFinite(Date.parse(value))
  );
}

function isValidEvidence(value: unknown): boolean {
  if (!Array.isArray(value)) return false;

  return value.every((item) => {
    if (!isRecord(item)) return false;

    return (
      typeof item.label === "string" &&
      typeof item.value === "string"
    );
  });
}

function isValidFinding(value: unknown): value is RiskFinding {
  if (!isRecord(value)) return false;

  if (
    !isNonEmptyString(value.ruleId) ||
    typeof value.severity !== "string" ||
    !SEVERITIES.includes(value.severity as RiskSeverity) ||
    !isNonEmptyString(value.title) ||
    typeof value.description !== "string"
  ) {
    return false;
  }

  if (
    value.explanation !== undefined &&
    typeof value.explanation !== "string"
  ) {
    return false;
  }

  if (
    value.whyItMatters !== undefined &&
    typeof value.whyItMatters !== "string"
  ) {
    return false;
  }

  if (
    value.recommendation !== undefined &&
    typeof value.recommendation !== "string"
  ) {
    return false;
  }

  if (
    value.evidence !== undefined &&
    !isValidEvidence(value.evidence)
  ) {
    return false;
  }

  if (
    value.source !== undefined &&
    value.source !== "static" &&
    value.source !== "live"
  ) {
    return false;
  }

  if (
    value.operationIndex !== undefined &&
    (
      typeof value.operationIndex !== "number" ||
      !Number.isSafeInteger(value.operationIndex) ||
      value.operationIndex < 0
    )
  ) {
    return false;
  }

  if (
    value.claimant !== undefined &&
    typeof value.claimant !== "string"
  ) {
    return false;
  }

  return true;
}

function isValidResult(
  value: unknown,
): value is ScanResultRecord {
  if (!isRecord(value)) return false;

  return (
    isNonEmptyString(value.scanId) &&
    isValidDateString(value.scannedAt) &&
    isNonEmptyString(value.balanceId) &&
    isNonEmptyString(value.asset) &&
    isNonEmptyString(value.amount) &&
    Array.isArray(value.findings) &&
    value.findings.every(isValidFinding)
  );
}

function validateQuery(query: ScanResultQuery): void {
  if (
    query.scanId !== undefined &&
    !isNonEmptyString(query.scanId)
  ) {
    throw new Error("Scan ID filter must not be empty.");
  }

  if (
    query.ruleId !== undefined &&
    !isNonEmptyString(query.ruleId)
  ) {
    throw new Error("Rule ID filter must not be empty.");
  }

  if (
    query.severity !== undefined &&
    !SEVERITIES.includes(query.severity)
  ) {
    throw new Error("Invalid risk severity filter.");
  }

  if (
    query.limit !== undefined &&
    (
      !Number.isSafeInteger(query.limit) ||
      query.limit < 1 ||
      query.limit > 1000
    )
  ) {
    throw new Error(
      "Result limit must be an integer between 1 and 1000.",
    );
  }

  if (
    query.offset !== undefined &&
    (
      !Number.isSafeInteger(query.offset) ||
      query.offset < 0
    )
  ) {
    throw new Error(
      "Result offset must be a non-negative integer.",
    );
  }
}

function cloneResult(
  record: ScanResultRecord,
): ScanResultRecord {
  return structuredClone(record);
}

export class FileScanResultStore implements ScanResultStore {
  private lock: Promise<void> = Promise.resolve();

  private readonly resolvedPath: string;

  constructor(filePath: string) {
    if (typeof filePath !== "string" || !filePath.trim()) {
      throw new Error("A scan result file path is required.");
    }

    this.resolvedPath = path.resolve(filePath);
  }

  private async withLocalLock<T>(
    operation: () => Promise<T>,
  ): Promise<T> {
    const previous = this.lock;

    let release!: () => void;

    this.lock = new Promise<void>((resolve) => {
      release = resolve;
    });

    await previous;

    try {
      return await operation();
    } finally {
      release();
    }
  }

    private async readAll(): Promise<ScanResultRecord[]> {
    let content: string;

    try {
      content = await readFile(this.resolvedPath, "utf8");
    } catch (error: unknown) {
      if (
        isRecord(error) &&
        error.code === "ENOENT"
      ) {
        return [];
      }

      throw error;
    }

    const lines = content
      .split(/\r?\n/)
      .filter((line) => line.trim().length > 0);

    // First validate JSON syntax across the entire file.
    // This ensures malformed JSON is reported even if an
    // earlier line contains valid JSON with an invalid schema.
    const parsedRecords: unknown[] = [];

    for (let index = 0; index < lines.length; index += 1) {
      try {
        parsedRecords.push(JSON.parse(lines[index]!));
      } catch {
        throw new Error(
          `Scan result file contains invalid JSON at line ${index + 1}.`,
        );
      }
    }

    // Then validate the structure of each parsed record.
    const results: ScanResultRecord[] = [];

    for (let index = 0; index < parsedRecords.length; index += 1) {
      const parsed = parsedRecords[index];

      if (!isValidResult(parsed)) {
        throw new Error(
          `Scan result file contains an invalid record at line ${index + 1}.`,
        );
      }

      results.push(parsed);
    }

    return results;
  }

  async append(record: ScanResultRecord): Promise<void> {
    if (!isValidResult(record)) {
      throw new Error("Cannot persist an invalid scan result.");
    }

    await this.withLocalLock(async () => {
      await mkdir(path.dirname(this.resolvedPath), {
        recursive: true,
      });

      await withScannerFileLock(this.resolvedPath, async () => {
        const handle = await open(this.resolvedPath, "a", 0o600);

        try {
          await handle.writeFile(
            `${JSON.stringify(record)}\n`,
            "utf8",
          );

          await handle.sync();
        } finally {
          await handle.close();
        }
      });
    });
  }

  async list(
    query: ScanResultQuery = {},
  ): Promise<ScanResultRecord[]> {
    validateQuery(query);

    return this.withLocalLock(async () =>
      withScannerFileLock(this.resolvedPath, async () => {
        const results = await this.readAll();

        const filtered = results.filter((record) => {
          if (
            query.scanId !== undefined &&
            record.scanId !== query.scanId
          ) {
            return false;
          }

          if (
            query.severity !== undefined &&
            !record.findings.some(
              (finding) => finding.severity === query.severity,
            )
          ) {
            return false;
          }

          if (
            query.ruleId !== undefined &&
            !record.findings.some(
              (finding) => finding.ruleId === query.ruleId,
            )
          ) {
            return false;
          }

          return true;
        });

        filtered.sort(
          (a, b) =>
            b.scannedAt.localeCompare(a.scannedAt),
        );

        const offset = query.offset ?? 0;
        const limit = query.limit ?? 100;

        return filtered
          .slice(offset, offset + limit)
          .map(cloneResult);
      }),
    );
  }
}
