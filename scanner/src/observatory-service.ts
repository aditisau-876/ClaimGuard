
import { randomUUID } from "node:crypto";

import {
  createEmptyStatistics,
} from "./checkpoint-store.js";

import {
  runClaimableBalanceScan,
} from "./scanner.js";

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

const DEFAULT_HISTORY_LIMIT = 25;

function cloneStatistics(
  statistics: RiskStatistics,
): RiskStatistics {
  return {
    ...statistics,
  };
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
      snapshot.latestScan?.statistics ?? createEmptyStatistics(),
    historyCount: snapshot.history.length,
    updatedAt: snapshot.updatedAt,
  };
}

export class ObservatoryService {
  private scanInProgress = false;

  constructor(
    private readonly store: ObservatoryStore,
    private readonly scannerDependencies: ScannerDependencies = {},
  ) {}

  async getSnapshot(): Promise<ObservatorySnapshot> {
    return (
      (await this.store.load()) ??
      createEmptyObservatorySnapshot()
    );
  }

  async getOverview(): Promise<ObservatoryOverview> {
    const snapshot = await this.getSnapshot();

    return createOverview(snapshot);
  }

  async getHistory(): Promise<ObservatoryScanRecord[]> {
    const snapshot = await this.getSnapshot();

    return snapshot.history;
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

      const result = await runClaimableBalanceScan(
        options,
        undefined,
        this.scannerDependencies,
      );

      const finishedAt = new Date().toISOString();

      const completedRecord: ObservatoryScanRecord = {
        ...runningRecord,
        status: "completed",
        finishedAt,
        scannedThisRun: result.scannedThisRun,
        completed: result.completed,
        stoppedBecauseOfLimit: result.stoppedBecauseOfLimit,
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
