
import {
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  createObservatoryApi,
} from "./observatory-api.js";

import {
  ObservatoryService,
} from "./observatory-service.js";

import {
  createEmptyObservatorySnapshot,
} from "./observatory-store.js";

import type {
  ObservatorySnapshot,
  ObservatoryStore,
} from "./observatory-types.js";

import type {
  CheckpointStore,
  HorizonBalanceSource,
  HorizonClaimableBalance,
  ScannerCheckpoint,
} from "./types.js";

import type {
  ScanResultRecord,
  ScanResultStore,
} from "./result-store.js";

function createBalance(): HorizonClaimableBalance {
  return {
    id: "api-balance-001",
    asset: "native",
    amount: "25.0000000",
    paging_token: "api-token-001",
    claimants: [
      {
        destination:
          "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
        predicate: {
          rel_before: "3600",
        },
      },
    ],
  };
}

function createCheckpointStore(): CheckpointStore {
  let saved: ScannerCheckpoint | null = null;

  return {
    async load() {
      return saved;
    },

    async save(checkpoint) {
      saved = structuredClone(checkpoint);
    },
  };
}

function createObservatoryStore(): ObservatoryStore {
  let saved: ObservatorySnapshot | null =
    createEmptyObservatorySnapshot();

  return {
    async load() {
      return saved;
    },

    async save(snapshot) {
      saved = structuredClone(snapshot);
    },
  };
}

function createResultStore(): ScanResultStore & {
  records: ScanResultRecord[];
} {
  const records: ScanResultRecord[] = [];

  return {
    records,

    async append(record) {
      records.push(structuredClone(record));
    },

    async list(query = {}) {
      let filtered = [...records];

      if (query.scanId !== undefined) {
        filtered = filtered.filter(
          (record) => record.scanId === query.scanId,
        );
      }

      if (query.severity !== undefined) {
        filtered = filtered.filter((record) =>
          record.findings.some(
            (finding) =>
              finding.severity === query.severity,
          ),
        );
      }

      if (query.ruleId !== undefined) {
        filtered = filtered.filter((record) =>
          record.findings.some(
            (finding) =>
              finding.ruleId === query.ruleId,
          ),
        );
      }

      filtered.sort(
        (a, b) =>
          b.scannedAt.localeCompare(a.scannedAt),
      );

      const offset = query.offset ?? 0;
      const limit = query.limit ?? 100;

      return structuredClone(
        filtered.slice(offset, offset + limit),
      );
    },
  };
}

describe("Observatory API", () => {
  it("exposes the Observatory overview", async () => {
    const service = new ObservatoryService(
      createObservatoryStore(),
    );

    const api = createObservatoryApi(service);

    const overview = await api.getOverview();

    expect(overview.status).toBe("idle");
    expect(overview.statistics.scanned).toBe(0);
    expect(overview.scanMetrics).toMatchObject({
      totalScans: 0,
      activeScans: 0,
      completedScans: 0,
      failedScans: 0,
      totalRecordsProcessed: 0,
    });
  });

  it("exposes the current Observatory snapshot", async () => {
    const service = new ObservatoryService(
      createObservatoryStore(),
    );

    const api = createObservatoryApi(service);

    const snapshot = await api.getSnapshot();

    expect(snapshot.version).toBe(1);
    expect(snapshot.status).toBe("idle");
    expect(snapshot.history).toEqual([]);
  });

  it("exposes scan history", async () => {
    const service = new ObservatoryService(
      createObservatoryStore(),
    );

    const api = createObservatoryApi(service);

    await expect(api.getHistory()).resolves.toEqual([]);
  });

  it("exposes individual scan results", async () => {
    const resultStore = createResultStore();

    const source: HorizonBalanceSource = {
      getClaimableBalances: vi.fn().mockResolvedValue({
        records: [createBalance()],
      }),
    };

    const service = new ObservatoryService(
      createObservatoryStore(),
      {
        source,
        checkpointStore: createCheckpointStore(),
        resultStore,
      },
    );

    const api = createObservatoryApi(service);

    const scan = await api.startScan({
      checkpointPath: "./observatory-api-checkpoint.json",
      pageLimit: 2,
      requestDelayMs: 0,
    });

    const results = await api.getResults({
      scanId: scan.id,
    });

    expect(results).toHaveLength(1);
    expect(results[0]?.scanId).toBe(scan.id);
    expect(results[0]?.balanceId).toBe("api-balance-001");
  });

  it("passes severity and rule filters to the result store", async () => {
    const resultStore = createResultStore();

    const source: HorizonBalanceSource = {
      getClaimableBalances: vi.fn().mockResolvedValue({
        records: [createBalance()],
      }),
    };

    const service = new ObservatoryService(
      createObservatoryStore(),
      {
        source,
        checkpointStore: createCheckpointStore(),
        resultStore,
      },
    );

    const api = createObservatoryApi(service);

    await api.startScan({
      checkpointPath: "./observatory-api-filter-checkpoint.json",
      pageLimit: 2,
      requestDelayMs: 0,
    });

    const results = await api.getResults({
      severity: "medium",
      ruleId: "CB009",
    });

    expect(results).toHaveLength(1);
    expect(results[0]?.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: "CB009",
          severity: "medium",
        }),
      ]),
    );
  });

  it("returns an empty result list when no result store is configured", async () => {
    const service = new ObservatoryService(
      createObservatoryStore(),
    );

    const api = createObservatoryApi(service);

    await expect(api.getResults()).resolves.toEqual([]);
  });
});
