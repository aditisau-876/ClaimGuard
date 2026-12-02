
import {
  createEmptyStatistics,
  createInitialCheckpoint,
  FileCheckpointStore,
} from "./checkpoint-store.js";

import { HorizonSource } from "./horizon-source.js";
import { evaluateHorizonBalance } from "./core-risk-evaluator.js";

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

export type RiskEvaluator = (
  balance: HorizonClaimableBalance,
) => Promise<RiskFinding[]> | RiskFinding[];

export interface ScannerDependencies {
  source?: HorizonBalanceSource;
  checkpointStore?: CheckpointStore;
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
  const checkpointEveryPages = options.checkpointEveryPages ?? 1;

  if (!Number.isInteger(pageLimit) || pageLimit < 1 || pageLimit > 200) {
    throw new Error("pageLimit must be an integer between 1 and 200.");
  }

  if (!Number.isFinite(requestDelayMs) || requestDelayMs < 0) {
    throw new Error("requestDelayMs must be a non-negative number.");
  }

  if (
    !Number.isInteger(checkpointEveryPages) ||
    checkpointEveryPages < 1
  ) {
    throw new Error("checkpointEveryPages must be a positive integer.");
  }

  if (
    options.maxRecords !== undefined &&
    (!Number.isInteger(options.maxRecords) || options.maxRecords < 1)
  ) {
    throw new Error("maxRecords must be a positive integer.");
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
  if (!options.checkpointPath.trim()) {
    throw new Error("A checkpointPath is required.");
  }

  const config = validateOptions(options);

  const source =
    dependencies.source ?? new HorizonSource(config.horizonUrl);

  const store =
    dependencies.checkpointStore ??
    new FileCheckpointStore(options.checkpointPath);

  let checkpoint: ScannerCheckpoint;

  if (config.resume) {
    const saved = await store.load();

    if (saved && saved.horizonUrl !== config.horizonUrl) {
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

      addBalanceResult(checkpoint.statistics, result);

      scannedThisRun += 1;
      checkpoint.scannedCount += 1;
      checkpoint.lastPagingToken = balance.paging_token;
    }

    checkpoint.updatedAt = new Date().toISOString();
    pagesSinceCheckpoint += 1;

    if (pagesSinceCheckpoint >= config.checkpointEveryPages) {
      await store.save(checkpoint);
      pagesSinceCheckpoint = 0;
    }

    if (stoppedBecauseOfLimit) {
      break;
    }

    if (page.records.length < config.pageLimit || !page.nextUrl) {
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
  await store.save(checkpoint);

  return {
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
