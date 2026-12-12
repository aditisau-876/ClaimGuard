import {
  afterEach,
  describe,
  expect,
  it,
} from "vitest";
import type { AddressInfo } from "node:net";

import { createObservatoryApi } from "./observatory-api.js";
import { createObservatoryHttpServer } from "./observatory-http-server.js";
import { ObservatoryService } from "./observatory-service.js";
import { createEmptyObservatorySnapshot } from "./observatory-store.js";
import type {
  ObservatorySnapshot,
  ObservatoryStore,
} from "./observatory-types.js";
import type {
  CheckpointStore,
  HorizonBalanceSource,
  ScannerCheckpoint,
} from "./types.js";
import type { ScanResultRecord, ScanResultStore } from "./result-store.js";

describe("Observatory end-to-end stack", () => {
  let stopServer: (() => Promise<void>) | undefined;

  afterEach(async () => {
    await stopServer?.();
    stopServer = undefined;
  });

  it("scans a Horizon page, serves results and exposes durable telemetry over HTTP", async () => {
    let checkpoint: ScannerCheckpoint | null = null;
    const checkpointStore: CheckpointStore = {
      async load() {
        return checkpoint ? structuredClone(checkpoint) : null;
      },
      async save(value) {
        checkpoint = structuredClone(value);
      },
    };

    const source: HorizonBalanceSource = {
      async getClaimableBalances() {
        return {
          records: [
            {
              id: "stack-balance-001",
              asset: "native",
              amount: "12.5000000",
              paging_token: "stack-token-001",
              claimants: [
                {
                  destination:
                    "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
                  predicate: { rel_before: "3600" },
                },
              ],
            },
          ],
        };
      },
    };

    const records: ScanResultRecord[] = [];
    const resultStore: ScanResultStore = {
      async append(record) {
        records.push(structuredClone(record));
      },
      async list(query = {}) {
        const filtered = records.filter((record) =>
          (query.scanId === undefined || record.scanId === query.scanId) &&
          (query.severity === undefined || record.findings.some(
            (finding) => finding.severity === query.severity,
          )) &&
          (query.ruleId === undefined || record.findings.some(
            (finding) => finding.ruleId === query.ruleId,
          )),
        );
        const offset = query.offset ?? 0;
        const limit = query.limit ?? 100;
        return structuredClone(filtered.slice(offset, offset + limit));
      },
    };

    let savedSnapshot: ObservatorySnapshot | null =
      createEmptyObservatorySnapshot();
    const snapshotStore: ObservatoryStore = {
      async load() {
        return savedSnapshot ? structuredClone(savedSnapshot) : null;
      },
      async save(value) {
        savedSnapshot = structuredClone(value);
      },
    };

    const service = new ObservatoryService(snapshotStore, {
      source,
      checkpointStore,
      resultStore,
    });
    const api = createObservatoryApi(service);
    const server = createObservatoryHttpServer(api, {
      host: "127.0.0.1",
      port: 0,
    });
    const address = await server.start() as AddressInfo;
    stopServer = () => server.stop();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const startResponse = await fetch(`${baseUrl}/api/observatory/scans`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        checkpointPath: "./stack-integration-checkpoint.json",
        pageLimit: 10,
        requestDelayMs: 0,
        resume: false,
      }),
    });

    expect(startResponse.status).toBe(200);
    const scan = await startResponse.json() as { id: string; status: string };
    expect(scan.status).toBe("completed");

    const [overviewResponse, resultsResponse, historyResponse] = await Promise.all([
      fetch(`${baseUrl}/api/observatory/overview`),
      fetch(`${baseUrl}/api/observatory/results?limit=10`),
      fetch(`${baseUrl}/api/observatory/history`),
    ]);

    expect(overviewResponse.status).toBe(200);
    const overview = await overviewResponse.json() as {
      status: string;
      statistics: { scanned: number };
      scanMetrics: {
        totalScans: number;
        completedScans: number;
        failedScans: number;
        totalRecordsProcessed: number;
      };
    };
    expect(overview.status).toBe("completed");
    expect(overview.statistics.scanned).toBe(1);
    expect(overview.scanMetrics).toMatchObject({
      totalScans: 1,
      completedScans: 1,
      failedScans: 0,
      totalRecordsProcessed: 1,
    });

    expect(resultsResponse.status).toBe(200);
    const resultPayload = await resultsResponse.json() as ScanResultRecord[];
    expect(resultPayload).toHaveLength(1);
    expect(resultPayload[0]?.balanceId).toBe("stack-balance-001");

    expect(historyResponse.status).toBe(200);
    const history = await historyResponse.json() as Array<{ id: string }>;
    expect(history).toHaveLength(1);
    expect(history[0]?.id).toBe(scan.id);

    // A fresh service instance must retain cumulative telemetry.
    const restartedService = new ObservatoryService(snapshotStore, {
      source: {
        async getClaimableBalances() { return { records: [] }; },
      },
      checkpointStore,
      resultStore,
    });
    const restored = await restartedService.getOverview();
    expect(restored.scanMetrics).toMatchObject({
      totalScans: 1,
      completedScans: 1,
      totalRecordsProcessed: 1,
    });
  });
});
