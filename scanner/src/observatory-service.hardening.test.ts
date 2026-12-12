
import {
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { randomUUID } from "node:crypto";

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
  ScannerCheckpoint,
} from "./types.js";

import type {
  ScannerDependencies,
} from "./scanner.js";

import type {
  ScanResultStore,
} from "./result-store.js";

function createCheckpointStore(): CheckpointStore {
  let saved: ScannerCheckpoint | null = null;

  return {
    async load() {
      return saved ? structuredClone(saved) : null;
    },

    async save(checkpoint) {
      saved = structuredClone(checkpoint);
    },
  };
}

function createSource(
  getClaimableBalances?: HorizonBalanceSource["getClaimableBalances"],
): HorizonBalanceSource {
  return {
    getClaimableBalances:
      getClaimableBalances ??
      vi.fn().mockResolvedValue({
        records: [],
      }),
  };
}

function createResultStore(): ScanResultStore {
  return {
    async append() {},

    async list() {
      return [];
    },
  };
}

function createDependencies(
  source?: HorizonBalanceSource,
): ScannerDependencies {
  return {
    source: source ?? createSource(),
    checkpointStore: createCheckpointStore(),
    resultStore: createResultStore(),
  };
}

function createOptions() {
  return {
    checkpointPath: `./.claimguard-service-test-${randomUUID()}.json`,
    pageLimit: 2,
    requestDelayMs: 0,
  };
}

function createMemoryStore(
  initialSnapshot: ObservatorySnapshot | null =
    createEmptyObservatorySnapshot(),
): ObservatoryStore & {
  read(): ObservatorySnapshot | null;
} {
  let saved = initialSnapshot
    ? structuredClone(initialSnapshot)
    : null;

  return {
    async load() {
      return saved ? structuredClone(saved) : null;
    },

    async save(snapshot) {
      saved = structuredClone(snapshot);
    },

    read() {
      return saved ? structuredClone(saved) : null;
    },
  };
}

describe("Observatory service hardening", () => {
  it("releases its in-progress state when loading the snapshot fails", async () => {
    const store = createMemoryStore();

    let loadCalls = 0;

    const flakyStore: ObservatoryStore = {
      async load() {
        loadCalls += 1;

        if (loadCalls === 1) {
          throw new Error("Temporary snapshot read failure.");
        }

        return store.load();
      },

      async save(snapshot) {
        await store.save(snapshot);
      },
    };

    const service = new ObservatoryService(
      flakyStore,
      createDependencies(),
    );

    await expect(
      service.startScan(createOptions()),
    ).rejects.toThrow("Temporary snapshot read failure.");

    const result = await service.startScan(createOptions());

    expect(result.status).toBe("completed");
    expect(loadCalls).toBe(2);
  });

  it("releases its in-progress state after a failed scan", async () => {
    const source = createSource(
      vi.fn()
        .mockRejectedValueOnce(
          new Error("Temporary Horizon failure."),
        )
        .mockResolvedValue({
          records: [],
        }),
    );

    const service = new ObservatoryService(
      createMemoryStore(),
      createDependencies(source),
    );

    await expect(
      service.startScan(createOptions()),
    ).rejects.toThrow("Temporary Horizon failure.");

    const secondResult = await service.startScan(
      createOptions(),
    );

    expect(secondResult.status).toBe("completed");
  });

  it("marks a persisted running scan as interrupted after a service restart", async () => {
    const snapshot = createEmptyObservatorySnapshot();
    const startedAt = "2026-12-12T10:00:00.000Z";
    snapshot.status = "running";
    snapshot.lastStartedAt = startedAt;
    snapshot.latestScan = {
      id: "interrupted-scan-001",
      status: "running",
      startedAt,
      finishedAt: null,
      scannedThisRun: 0,
      completed: false,
      stoppedBecauseOfLimit: false,
      statistics: {
        scanned: 0,
        critical: 0,
        high: 0,
        medium: 0,
        low: 0,
        info: 0,
        balancesWithFindings: 0,
      },
    };

    const store = createMemoryStore(snapshot);
    const service = new ObservatoryService(store);

    const overview = await service.getOverview();

    expect(overview.status).toBe("failed");
    expect(overview.latestScan?.status).toBe("failed");
    expect(overview.latestScan?.error).toContain("service restarted");
    expect(overview.scanMetrics).toMatchObject({
      totalScans: 1,
      activeScans: 0,
      completedScans: 0,
      failedScans: 1,
    });

    const secondOverview = await service.getOverview();
    expect(secondOverview.scanMetrics?.totalScans).toBe(1);
  });

  it("persists cumulative scan metrics and restores them after service restart", async () => {
    const store = createMemoryStore();
    const firstService = new ObservatoryService(
      store,
      createDependencies(),
    );

    const firstScan = await firstService.startScan(createOptions());
    expect(firstScan.status).toBe("completed");

    const persisted = store.read();
    expect(persisted?.scanMetrics).toMatchObject({
      totalScans: 1,
      activeScans: 0,
      completedScans: 1,
      failedScans: 0,
      totalRecordsProcessed: 0,
    });

    const restartedService = new ObservatoryService(
      store,
      createDependencies(),
    );

    const restoredOverview = await restartedService.getOverview();
    expect(restoredOverview.scanMetrics).toMatchObject({
      totalScans: 1,
      activeScans: 0,
      completedScans: 1,
      failedScans: 0,
    });

    await restartedService.startScan(createOptions());

    const finalOverview = await restartedService.getOverview();
    expect(finalOverview.scanMetrics).toMatchObject({
      totalScans: 2,
      activeScans: 0,
      completedScans: 2,
      failedScans: 0,
    });
  });

  it("persists a failed scan record when scanning fails", async () => {
    const store = createMemoryStore();

    const source = createSource(
      vi.fn().mockRejectedValue(
        new Error("Horizon is unavailable."),
      ),
    );

    const service = new ObservatoryService(
      store,
      createDependencies(source),
    );

    await expect(
      service.startScan(createOptions()),
    ).rejects.toThrow("Horizon is unavailable.");

    const snapshot = store.read();

    expect(snapshot?.status).toBe("failed");
    expect(snapshot?.latestScan?.status).toBe("failed");
    expect(snapshot?.latestScan?.error).toBe(
      "Horizon is unavailable.",
    );
    expect(snapshot?.history).toHaveLength(1);
  });

  it("preserves both errors if saving the failed state also fails", async () => {
    const scanError = new Error("Horizon scan failed.");
    const persistenceError = new Error(
      "Could not save failed snapshot.",
    );

    let saveCalls = 0;

    const store: ObservatoryStore = {
      async load() {
        return createEmptyObservatorySnapshot();
      },

      async save() {
        saveCalls += 1;

        if (saveCalls === 2) {
          throw persistenceError;
        }
      },
    };

    const source = createSource(
      vi.fn().mockRejectedValue(scanError),
    );

    const service = new ObservatoryService(
      store,
      createDependencies(source),
    );

    let caught: unknown;

    try {
      await service.startScan(createOptions());
    } catch (error: unknown) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AggregateError);

    const aggregate = caught as AggregateError;

    expect(aggregate.errors).toEqual([
      scanError,
      persistenceError,
    ]);

    expect(aggregate.cause).toBe(scanError);
  });

  it("returns defensive copies of snapshots and history", async () => {
    const store = createMemoryStore();

    const service = new ObservatoryService(store);

    const snapshot = await service.getSnapshot();

    snapshot.history.push({
      id: "external-mutation",
      status: "completed",
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      scannedThisRun: 0,
      completed: true,
      stoppedBecauseOfLimit: false,
      statistics: {
        scanned: 0,
        balancesWithFindings: 0,
        critical: 0,
        high: 0,
        medium: 0,
        low: 0,
        info: 0,
      },
    });

    expect(await service.getHistory()).toEqual([]);
  });

  it("rejects unsafe history limits before starting a scan", async () => {
    const service = new ObservatoryService(
      createMemoryStore(),
      createDependencies(),
    );

    await expect(
      service.startScan({
        ...createOptions(),
        historyLimit: Number.MAX_SAFE_INTEGER + 1,
      }),
    ).rejects.toThrow(
      "historyLimit must be a positive safe integer.",
    );
  });

  it("rejects zero and negative history limits", async () => {
    const service = new ObservatoryService(
      createMemoryStore(),
      createDependencies(),
    );

    await expect(
      service.startScan({
        ...createOptions(),
        historyLimit: 0,
      }),
    ).rejects.toThrow(
      "historyLimit must be a positive safe integer.",
    );

    await expect(
      service.startScan({
        ...createOptions(),
        historyLimit: -1,
      }),
    ).rejects.toThrow(
      "historyLimit must be a positive safe integer.",
    );
  });
});
