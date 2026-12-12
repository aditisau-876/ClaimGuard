
import { randomUUID } from "node:crypto";

import { createEmptyStatistics } from "./checkpoint-store.js";
import { runClaimableBalanceScan } from "./scanner.js";
import { FileScanResultStore } from "./result-store.js";
import { createObservatoryScanMetrics } from "./observatory-scan-metrics.js";
import type { ObservatoryScanMetrics } from "./observatory-scan-metrics.js";

import {
  createEmptyObservatorySnapshot,
  limitObservatoryHistory,
} from "./observatory-store.js";

import type {
  ObservatoryOverview,
  ObservatoryScanRecord,
  ObservatorySnapshot,
  ObservatoryStore,
  StartObservatoryScanOptions,
} from "./observatory-types.js";

import type { RiskStatistics } from "./types.js";
import type { ScannerDependencies } from "./scanner.js";

import type {
  ScanResultQuery,
  ScanResultRecord,
  ScanResultStore,
} from "./result-store.js";

const DEFAULT_HISTORY_LIMIT = 25;

function cloneStatistics(
  statistics: RiskStatistics,
): RiskStatistics {
  return { ...statistics };
}

function cloneSnapshot(
  snapshot: ObservatorySnapshot,
): ObservatorySnapshot {
  return structuredClone(snapshot);
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return "An unknown scanner error occurred.";
}

function createOverview(
  snapshot: ObservatorySnapshot,
  scanMetrics: ObservatoryScanMetrics,
): ObservatoryOverview {
  return {
    status: snapshot.status,
    lastStartedAt: snapshot.lastStartedAt,
    lastCompletedAt: snapshot.lastCompletedAt,
    latestScan: snapshot.latestScan
      ? structuredClone(snapshot.latestScan)
      : null,
    statistics: cloneStatistics(
      snapshot.latestScan?.statistics ??
        createEmptyStatistics(),
    ),
    historyCount: snapshot.history.length,
    updatedAt: snapshot.updatedAt,
    scanMetrics: scanMetrics.snapshot(),
  };
}

export class ObservatoryService {
  private scanInProgress = false;
  private resultStore: ScanResultStore | undefined;
  private readonly scanMetrics: ObservatoryScanMetrics;
  private scanMetricsRestored = false;

  constructor(
    private readonly store: ObservatoryStore,
    private readonly scannerDependencies: ScannerDependencies = {},
  ) {
    this.resultStore = scannerDependencies.resultStore;
    this.scanMetrics =
      scannerDependencies.scanMetrics ??
      createObservatoryScanMetrics();
  }

  async getSnapshot(): Promise<ObservatorySnapshot> {
    const snapshot =
      (await this.store.load()) ??
      createEmptyObservatorySnapshot();

    if (!this.scanInProgress) {
      return cloneSnapshot(
        await this.recoverInterruptedScan(snapshot),
      );
    }

    return cloneSnapshot(snapshot);
  }

  private async recoverInterruptedScan(
    snapshot: ObservatorySnapshot,
  ): Promise<ObservatorySnapshot> {
    if (
      snapshot.status !== "running" ||
      snapshot.latestScan?.status !== "running"
    ) {
      return snapshot;
    }

    this.restoreScanMetrics(snapshot);

    const parsedStartedAt = Date.parse(snapshot.latestScan.startedAt);
    const startedAtMs = Number.isFinite(parsedStartedAt)
      ? parsedStartedAt
      : Date.now();
    const finishedAtMs = Math.max(Date.now(), startedAtMs);
    const finishedAt = new Date(finishedAtMs).toISOString();
    this.scanMetrics.recordInterruptedScan(
      startedAtMs,
      finishedAtMs,
    );

    const failedRecord: ObservatoryScanRecord = {
      ...snapshot.latestScan,
      status: "failed",
      finishedAt,
      error:
        "Scan was interrupted before completion because the Observatory service restarted.",
    };

    const recoveredSnapshot: ObservatorySnapshot = {
      ...snapshot,
      status: "failed",
      latestScan: failedRecord,
      history: limitObservatoryHistory([
        failedRecord,
        ...snapshot.history.filter((item) => item.id !== failedRecord.id),
      ]),
      updatedAt: finishedAt,
      scanMetrics: this.scanMetrics.snapshot(),
    };

    await this.store.save(recoveredSnapshot);
    return recoveredSnapshot;
  }

  async getOverview(): Promise<ObservatoryOverview> {
    const snapshot = await this.getSnapshot();
    this.restoreScanMetrics(snapshot);

    return createOverview(snapshot, this.scanMetrics);
  }

  private restoreScanMetrics(snapshot: ObservatorySnapshot): void {
    if (this.scanMetricsRestored) return;

    if (snapshot.scanMetrics) {
      this.scanMetrics.restore(snapshot.scanMetrics);
    }

    this.scanMetricsRestored = true;
  }

  async getHistory(): Promise<ObservatoryScanRecord[]> {
    const snapshot = await this.getSnapshot();

    return structuredClone(snapshot.history);
  }

  async getResults(
    query: ScanResultQuery = {},
  ): Promise<ScanResultRecord[]> {
    if (!this.resultStore) {
      return [];
    }

    const results = await this.resultStore.list(query);

    return structuredClone(results);
  }

  async startScan(
    options: StartObservatoryScanOptions,
  ): Promise<ObservatoryScanRecord> {
    if (this.scanInProgress) {
      throw new Error(
        "An Observatory scan is already running in this service instance.",
      );
    }

    if (
      options.historyLimit !== undefined &&
      (!Number.isSafeInteger(options.historyLimit) ||
        options.historyLimit < 1)
    ) {
      throw new Error(
        "historyLimit must be a positive safe integer.",
      );
    }

    this.scanInProgress = true;

    try {
      const historyLimit =
        options.historyLimit ?? DEFAULT_HISTORY_LIMIT;

      const startedAt = new Date().toISOString();

      // Loading is inside the outer try/finally.
      // A failed load must never leave the service locked.
      const loadedSnapshot =
        (await this.store.load()) ??
        createEmptyObservatorySnapshot();
      this.restoreScanMetrics(loadedSnapshot);
      const initialSnapshot = await this.recoverInterruptedScan(loadedSnapshot);

      const runningRecord: ObservatoryScanRecord = {
        id: randomUUID(),
        status: "running",
        startedAt,
        finishedAt: null,
        scannedThisRun: 0,
        completed: false,
        stoppedBecauseOfLimit: false,
        statistics: createEmptyStatistics(),
      };

      const runningSnapshot: ObservatorySnapshot = {
        ...initialSnapshot,
        status: "running",
        lastStartedAt: startedAt,
        latestScan: runningRecord,
        updatedAt: startedAt,
      };

      try {
        await this.store.save(runningSnapshot);

        // Reuse one result store for every scan handled by this service.
        // Inject a FileScanResultStore to use a stable path across restarts.
        this.resultStore ??= new FileScanResultStore(
          `${options.checkpointPath}.results.jsonl`,
        );

        const dependencies: ScannerDependencies = {
          ...this.scannerDependencies,
          resultStore: this.resultStore,
          scanMetrics: this.scanMetrics,
        };

        const result = await runClaimableBalanceScan(
          {
            ...options,
            scanId: runningRecord.id,
          },
          undefined,
          dependencies,
        );

        const finishedAt = new Date().toISOString();

        const completedRecord: ObservatoryScanRecord = {
          ...runningRecord,
          status: "completed",
          finishedAt,
          scannedThisRun: result.scannedThisRun,
          completed: result.completed,
          stoppedBecauseOfLimit:
            result.stoppedBecauseOfLimit,
          statistics: cloneStatistics(
            result.checkpoint.statistics,
          ),
        };

        const completedSnapshot: ObservatorySnapshot = {
          ...runningSnapshot,
          status: "completed",
          lastCompletedAt: finishedAt,
          latestScan: completedRecord,
          history: limitObservatoryHistory(
            [
              completedRecord,
              ...initialSnapshot.history.filter(
                (item) => item.id !== completedRecord.id,
              ),
            ],
            historyLimit,
          ),
          updatedAt: finishedAt,
          scanMetrics: this.scanMetrics.snapshot(),
        };

        await this.store.save(completedSnapshot);

        return structuredClone(completedRecord);
      } catch (scanError: unknown) {
        const finishedAt = new Date().toISOString();

        const failedRecord: ObservatoryScanRecord = {
          ...runningRecord,
          status: "failed",
          finishedAt,
          error: getErrorMessage(scanError),
        };

        const failedSnapshot: ObservatorySnapshot = {
          ...runningSnapshot,
          status: "failed",
          latestScan: failedRecord,
          history: limitObservatoryHistory(
            [
              failedRecord,
              ...initialSnapshot.history.filter(
                (item) => item.id !== failedRecord.id,
              ),
            ],
            historyLimit,
          ),
          updatedAt: finishedAt,
          scanMetrics: this.scanMetrics.snapshot(),
        };

        try {
          await this.store.save(failedSnapshot);
        } catch (persistenceError: unknown) {
          throw new AggregateError(
            [scanError, persistenceError],
            "The Observatory scan failed and its failure state could not be saved.",
            { cause: scanError },
          );
        }

        throw scanError;
      }
    } finally {
      // Always release the in-memory service lock.
      // This includes failures while loading or saving snapshots.
      this.scanInProgress = false;
    }
  }
}
