
import { randomUUID } from "node:crypto";

import {
  createEmptyStatistics,
} from "./checkpoint-store.js";

import {
  runClaimableBalanceScan,
} from "./scanner.js";

import {
  FileScanResultStore,
} from "./result-store.js";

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

import type {
  RiskStatistics,
} from "./types.js";

import type {
  ScannerDependencies,
} from "./scanner.js";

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

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return "An unknown scanner error occurred.";
}

function createOverview(
  snapshot: ObservatorySnapshot,
): ObservatoryOverview {
  return {
    status: snapshot.status,
    lastStartedAt: snapshot.lastStartedAt,
    lastCompletedAt: snapshot.lastCompletedAt,
    latestScan: snapshot.latestScan,
    statistics:
      snapshot.latestScan?.statistics ??
      createEmptyStatistics(),
    historyCount: snapshot.history.length,
    updatedAt: snapshot.updatedAt,
  };
}

export class ObservatoryService {
  private scanInProgress = false;
  private resultStore: ScanResultStore | undefined;

  constructor(
    private readonly store: ObservatoryStore,
    private readonly scannerDependencies: ScannerDependencies = {},
  ) {
    this.resultStore = scannerDependencies.resultStore;
  }

  async getSnapshot(): Promise<ObservatorySnapshot> {
    return (
      (await this.store.load()) ??
      createEmptyObservatorySnapshot()
    );
  }

  async getOverview(): Promise<ObservatoryOverview> {
    return createOverview(await this.getSnapshot());
  }

  async getHistory(): Promise<ObservatoryScanRecord[]> {
    const snapshot = await this.getSnapshot();
    return snapshot.history;
  }

  async getResults(
    query: ScanResultQuery = {},
  ): Promise<ScanResultRecord[]> {
    if (!this.resultStore) {
      return [];
    }

    return this.resultStore.list(query);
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
      (!Number.isInteger(options.historyLimit) ||
        options.historyLimit < 1)
    ) {
      throw new Error(
        "historyLimit must be a positive integer.",
      );
    }

    this.scanInProgress = true;

    const historyLimit =
      options.historyLimit ?? DEFAULT_HISTORY_LIMIT;

    const startedAt = new Date().toISOString();

    const initialSnapshot =
      (await this.store.load()) ??
      createEmptyObservatorySnapshot();

    const runningRecord: ObservatoryScanRecord = {
      id: randomUUID(),
      status: "running",
      startedAt,
      finishedAt: null,
      scannedThisRun: 0,
      completed: false,
      stoppedBecauseOfLimit: false,
      statistics: cloneStatistics(
        initialSnapshot.latestScan?.statistics ??
          createEmptyStatistics(),
      ),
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

      // Reuse one result store for all scans handled by this service.
      // Inject a FileScanResultStore in ScannerDependencies to use a
      // stable file path across application restarts.
      this.resultStore ??= new FileScanResultStore(
        `${options.checkpointPath}.results.jsonl`,
      );

      const dependencies: ScannerDependencies = {
        ...this.scannerDependencies,
        resultStore: this.resultStore,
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

      const latestSnapshot: ObservatorySnapshot = {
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
      };

      await this.store.save(latestSnapshot);

      return completedRecord;
    } catch (error: unknown) {
      const finishedAt = new Date().toISOString();

      const failedRecord: ObservatoryScanRecord = {
        ...runningRecord,
        status: "failed",
        finishedAt,
        error: getErrorMessage(error),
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
      };

      await this.store.save(failedSnapshot);

      throw error;
    } finally {
      this.scanInProgress = false;
    }
  }
}
