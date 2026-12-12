
import type { RiskStatistics, ScanOptions } from "./types.js";
import type { ObservatoryScanMetricsSnapshot } from "./observatory-scan-metrics.js";

export type ObservatoryStatus =
  | "idle"
  | "running"
  | "completed"
  | "failed";

export interface ObservatoryScanRecord {
  id: string;
  status: Exclude<ObservatoryStatus, "idle">;
  startedAt: string;
  finishedAt: string | null;
  scannedThisRun: number;
  completed: boolean;
  stoppedBecauseOfLimit: boolean;
  statistics: RiskStatistics;
  error?: string;
}

export interface ObservatorySnapshot {
  version: 1;
  status: ObservatoryStatus;
  lastStartedAt: string | null;
  lastCompletedAt: string | null;
  latestScan: ObservatoryScanRecord | null;
  history: ObservatoryScanRecord[];
  updatedAt: string;
  /** Cumulative execution telemetry; optional for backwards compatibility. */
  scanMetrics?: ObservatoryScanMetricsSnapshot;
}

export interface ObservatoryOverview {
  status: ObservatoryStatus;
  lastStartedAt: string | null;
  lastCompletedAt: string | null;
  latestScan: ObservatoryScanRecord | null;
  statistics: RiskStatistics;
  historyCount: number;
  updatedAt: string;
  scanMetrics?: ObservatoryScanMetricsSnapshot;
}

export interface ObservatoryStore {
  load(): Promise<ObservatorySnapshot | null>;
  save(snapshot: ObservatorySnapshot): Promise<void>;
}

export interface StartObservatoryScanOptions extends ScanOptions {
  historyLimit?: number;
}
