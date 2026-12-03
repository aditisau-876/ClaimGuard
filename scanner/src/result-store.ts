
import {
  appendFile,
  mkdir,
  readFile,
} from "node:fs/promises";
import * as path from "node:path";

import type {
  RiskSeverity,
  ScannedBalance,
} from "./types.js";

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

function isValidResult(
  value: unknown,
): value is ScanResultRecord {
  if (!isRecord(value)) {
    return false;
  }

  if (
    typeof value.scanId !== "string" ||
    typeof value.scannedAt !== "string" ||
    typeof value.balanceId !== "string" ||
    typeof value.asset !== "string" ||
    typeof value.amount !== "string" ||
    !Array.isArray(value.findings)
  ) {
    return false;
  }

  return value.findings.every((finding) => {
    if (!isRecord(finding)) {
      return false;
    }

    return (
      typeof finding.ruleId === "string" &&
      typeof finding.severity === "string" &&
      SEVERITIES.includes(finding.severity as RiskSeverity) &&
      typeof finding.title === "string" &&
      typeof finding.description === "string"
    );
  });
}

function validateQuery(query: ScanResultQuery): void {
  if (
    query.limit !== undefined &&
    (!Number.isInteger(query.limit) ||
      query.limit < 1 ||
      query.limit > 1000)
  ) {
    throw new Error(
      "Result limit must be an integer between 1 and 1000.",
    );
  }

  if (
    query.offset !== undefined &&
    (!Number.isInteger(query.offset) || query.offset < 0)
  ) {
    throw new Error(
      "Result offset must be a non-negative integer.",
    );
  }
}

export class FileScanResultStore implements ScanResultStore {
  private lock: Promise<void> = Promise.resolve();

  constructor(private readonly filePath: string) {
    if (!filePath.trim()) {
      throw new Error("A scan result file path is required.");
    }
  }

  private async withLock<T>(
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
      content = await readFile(this.filePath, "utf8");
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

    const results: ScanResultRecord[] = [];

    for (let index = 0; index < lines.length; index += 1) {
      let parsed: unknown;

      try {
        parsed = JSON.parse(lines[index]!);
      } catch {
        throw new Error(
          `Scan result file contains invalid JSON at line ${index + 1}.`,
        );
      }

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

    await this.withLock(async () => {
      const resolvedPath = path.resolve(this.filePath);

      await mkdir(path.dirname(resolvedPath), {
        recursive: true,
      });

      await appendFile(
        resolvedPath,
        `${JSON.stringify(record)}\n`,
        "utf8",
      );
    });
  }

  async list(
    query: ScanResultQuery = {},
  ): Promise<ScanResultRecord[]> {
    validateQuery(query);

    return this.withLock(async () => {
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
        .map((record) => structuredClone(record));
    });
  }
}
