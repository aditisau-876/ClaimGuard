
import { randomUUID } from "node:crypto";
import path from "node:path";

import {
  createEmptyStatistics,
  createInitialCheckpoint,
  FileCheckpointStore,
} from "./checkpoint-store.js";

import { HorizonSource } from "./horizon-source.js";
import { evaluateHorizonBalance } from "./core-risk-evaluator.js";

import { withScannerRunLock } from "./scan-lock.js";

import type {
  CheckpointStore,
  HorizonBalanceSource,
  HorizonClaimableBalance,
  RiskFinding,
  RiskSeverity,
  RiskStatistics,
  ScanOptions,
  ScanResult,
  ScannerCheckpoint,
  ScannedBalance,
} from "./types.js";

import type {
  ScanResultStore,
} from "./result-store.js";

import type {
  ObservatoryScanMetrics,
  ObservatoryScanTracker,
} from "./observatory-scan-metrics.js";

export type RiskEvaluator = (
  balance: HorizonClaimableBalance,
) => Promise<RiskFinding[]> | RiskFinding[];

export interface ScannerDependencies {
  source?: HorizonBalanceSource;
  checkpointStore?: CheckpointStore;
  resultStore?: ScanResultStore;
  scanMetrics?: ObservatoryScanMetrics;
}

const DEFAULT_HORIZON_URL = "https://horizon.stellar.org";

function incrementSeverity(
  statistics: RiskStatistics,
  severity: RiskSeverity,
): void {
  statistics[severity] += 1;
}

function addBalanceResult(
  statistics: RiskStatistics,
  result: ScannedBalance,
): void {
  statistics.scanned += 1;

  if (result.findings.length > 0) {
    statistics.balancesWithFindings += 1;
  }

  for (const finding of result.findings) {
    incrementSeverity(statistics, finding.severity);
  }
}

function validateOptions(options: ScanOptions) {
  const pageLimit = options.pageLimit ?? 200;
  const requestDelayMs = options.requestDelayMs ?? 500;
  const checkpointEveryPages =
    options.checkpointEveryPages ?? 1;

  if (
    !Number.isInteger(pageLimit) ||
    pageLimit < 1 ||
    pageLimit > 200
  ) {
    throw new Error(
      "pageLimit must be an integer between 1 and 200.",
    );
  }

  if (
    !Number.isFinite(requestDelayMs) ||
    requestDelayMs < 0
  ) {
    throw new Error(
      "requestDelayMs must be a non-negative number.",
    );
  }

  if (
    !Number.isInteger(checkpointEveryPages) ||
    checkpointEveryPages < 1
  ) {
    throw new Error(
      "checkpointEveryPages must be a positive integer.",
    );
  }

  if (
    options.maxRecords !== undefined &&
    (!Number.isInteger(options.maxRecords) ||
      options.maxRecords < 1)
  ) {
    throw new Error(
      "maxRecords must be a positive integer.",
    );
  }

  if (
    options.scanId !== undefined &&
    !options.scanId.trim()
  ) {
    throw new Error("scanId cannot be empty.");
  }

  return {
    horizonUrl: options.horizonUrl ?? DEFAULT_HORIZON_URL,
    pageLimit,
    requestDelayMs,
    checkpointEveryPages,
    resume: options.resume ?? true,
  };
}

export async function runClaimableBalanceScan(
  options: ScanOptions,
  evaluate: RiskEvaluator = evaluateHorizonBalance,
  dependencies: ScannerDependencies = {},
): Promise<ScanResult> {
  if (
    typeof options.checkpointPath !== "string" ||
    !options.checkpointPath.trim()
  ) {
    throw new Error("A checkpointPath is required.");
  }

  const resolvedCheckpointPath = path.resolve(
    options.checkpointPath,
  );

  const tracker = dependencies.scanMetrics?.beginScan();

  try {
    const result = await withScannerRunLock(
      resolvedCheckpointPath,
      () =>
        runClaimableBalanceScanUnlocked(
          options,
          evaluate,
          dependencies,
          tracker,
        ),
    );

    tracker?.finish("completed");
    return result;
  } catch (error: unknown) {
    tracker?.finish("failed");
    throw error;
  }
}

async function runClaimableBalanceScanUnlocked(
  options: ScanOptions,
  evaluate: RiskEvaluator,
  dependencies: ScannerDependencies,
  tracker?: ObservatoryScanTracker,
): Promise<ScanResult> {
  const config = validateOptions(options);
  const scanId = options.scanId ?? randomUUID();

  const source =
    dependencies.source ??
    new HorizonSource(config.horizonUrl);

  const checkpointStore =
    dependencies.checkpointStore ??
    new FileCheckpointStore(options.checkpointPath);

  let checkpoint: ScannerCheckpoint;

  if (config.resume) {
    const saved = await checkpointStore.load();

    if (
      saved &&
      saved.horizonUrl !== config.horizonUrl
    ) {
      throw new Error(
        "The saved checkpoint belongs to a different Horizon URL. Use a separate checkpoint file.",
      );
    }

    checkpoint =
      saved ?? createInitialCheckpoint(config.horizonUrl);
  } else {
    checkpoint = createInitialCheckpoint(config.horizonUrl);
  }

  let scannedThisRun = 0;
  let pagesSinceCheckpoint = 0;
  let completed = false;
  let stoppedBecauseOfLimit = false;

  // True whenever successful work has not yet been persisted.
  let hasUnsavedProgress = false;

  try {
    while (true) {
      if (
        options.maxRecords !== undefined &&
        scannedThisRun >= options.maxRecords
      ) {
        stoppedBecauseOfLimit = true;
        break;
      }

      const page = await source.getClaimableBalances(
        checkpoint.lastPagingToken,
        config.pageLimit,
      );

      if (page.records.length === 0) {
        completed = true;
        break;
      }

      for (const balance of page.records) {
        if (
          options.maxRecords !== undefined &&
          scannedThisRun >= options.maxRecords
        ) {
          stoppedBecauseOfLimit = true;
          break;
        }

        if (!balance.paging_token) {
          throw new Error(
            `Horizon record ${balance.id} is missing its paging token; scan cannot safely resume.`,
          );
        }

        const findings = await evaluate(balance);

        const result: ScannedBalance = {
          balanceId: balance.id,
          asset: balance.asset,
          amount: balance.amount,
          findings,
        };

        // Persist the result before advancing the checkpoint.
        if (dependencies.resultStore) {
          await dependencies.resultStore.append({
            scanId,
            scannedAt: new Date().toISOString(),
            ...result,
          });
        }

        addBalanceResult(checkpoint.statistics, result);

        scannedThisRun += 1;
        checkpoint.scannedCount += 1;
        checkpoint.lastPagingToken = balance.paging_token;
        checkpoint.updatedAt = new Date().toISOString();

        // This record is now successfully processed but may not
        // yet be represented in the durable checkpoint.
        hasUnsavedProgress = true;
        tracker?.recordProgress(scannedThisRun);
      }

      pagesSinceCheckpoint += 1;

      if (
        pagesSinceCheckpoint >= config.checkpointEveryPages
      ) {
        await checkpointStore.save(checkpoint);

        hasUnsavedProgress = false;
        pagesSinceCheckpoint = 0;
      }

      if (stoppedBecauseOfLimit) {
        break;
      }

      if (
        page.records.length < config.pageLimit ||
        !page.nextUrl
      ) {
        completed = true;
        break;
      }

      if (config.requestDelayMs > 0) {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, config.requestDelayMs);
        });
      }
    }

    checkpoint.updatedAt = new Date().toISOString();

    await checkpointStore.save(checkpoint);
    hasUnsavedProgress = false;
  } catch (originalError) {
    if (!hasUnsavedProgress) {
      throw originalError;
    }

    checkpoint.updatedAt = new Date().toISOString();

    try {
      await checkpointStore.save(checkpoint);
      hasUnsavedProgress = false;
    } catch (recoveryError) {
      throw new AggregateError(
        [originalError, recoveryError],
        "The scan failed and saving partial checkpoint progress also failed.",
        { cause: originalError },
      );
    }

    throw originalError;
  }

  return {
    scanId,
    completed,
    stoppedBecauseOfLimit,
    scannedThisRun,
    checkpoint: {
      ...checkpoint,
      statistics: { ...checkpoint.statistics },
    },
  };
}

export function summarizeRiskStatistics(
  statistics: RiskStatistics,
): RiskStatistics {
  return {
    ...createEmptyStatistics(),
    ...statistics,
  };
}
