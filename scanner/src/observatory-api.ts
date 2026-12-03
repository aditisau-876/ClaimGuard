
import type {
  ObservatoryOverview,
  ObservatoryScanRecord,
  ObservatorySnapshot,
  StartObservatoryScanOptions,
} from "./observatory-types.js";

import type {
  ScanResultQuery,
  ScanResultRecord,
} from "./result-store.js";

import {
  ObservatoryService,
} from "./observatory-service.js";

export interface ObservatoryApi {
  getOverview(): Promise<ObservatoryOverview>;

  getSnapshot(): Promise<ObservatorySnapshot>;

  getHistory(): Promise<ObservatoryScanRecord[]>;

  getResults(
    query?: ScanResultQuery,
  ): Promise<ScanResultRecord[]>;

  startScan(
    options: StartObservatoryScanOptions,
  ): Promise<ObservatoryScanRecord>;
}

export function createObservatoryApi(
  service: ObservatoryService,
): ObservatoryApi {
  return {
    getOverview: () => service.getOverview(),

    getSnapshot: () => service.getSnapshot(),

    getHistory: () => service.getHistory(),

    getResults: (query) => service.getResults(query),

    startScan: (options) => service.startScan(options),
  };
}
