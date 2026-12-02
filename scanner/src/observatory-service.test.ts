
import { describe, expect, it, vi } from "vitest";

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

function createBalance(): HorizonClaimableBalance {
  return {
    id: "observatory-balance-1",
    asset: "native",
    amount: "100.0000000",
    paging_token: "token-1",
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

function createScannerCheckpointStore(): CheckpointStore {
  let saved: ScannerCheckpoint | null = null;

  return {
    async load() {
      return saved;
    },

    async save(checkpoint) {
      saved = {
        ...checkpoint,
        statistics: { ...checkpoint.statistics },
      };
    },
  };
}

function createObservatoryStore(
  initial: ObservatorySnapshot | null = null,
): ObservatoryStore & {
  getSaved: () => ObservatorySnapshot | null;
} {
  let saved = initial;

  return {
    async load() {
      return saved;
    },

    async save(snapshot) {
      saved = structuredClone(snapshot);
    },

    getSaved() {
      return saved;
    },
  };
}

describe("ObservatoryService", () => {
  it("returns an idle overview when no snapshot exists", async () => {
    const store = createObservatoryStore();
    const service = new ObservatoryService(store);

    const overview = await service.getOverview();

    expect(overview.status).toBe("idle");
    expect(overview.lastStartedAt).toBeNull();
    expect(overview.lastCompletedAt).toBeNull();
    expect(overview.latestScan).toBeNull();
    expect(overview.historyCount).toBe(0);
    expect(overview.statistics.scanned).toBe(0);
  });

  it("runs a Core-backed scan and persists its summary", async () => {
    const store = createObservatoryStore();

    const source: HorizonBalanceSource = {
      getClaimableBalances: vi.fn().mockResolvedValue({
        records: [createBalance()],
      }),
    };

    const service = new ObservatoryService(store, {
      source,
      checkpointStore: createScannerCheckpointStore(),
    });

    const record = await service.startScan({
      horizonUrl: "https://horizon.stellar.org",
      checkpointPath: "./observatory-test-checkpoint.json",
      pageLimit: 2,
      requestDelayMs: 0,
    });

    expect(record.status).toBe("completed");
    expect(record.scannedThisRun).toBe(1);
    expect(record.statistics.scanned).toBe(1);
    expect(record.statistics.medium).toBe(1);

    const overview = await service.getOverview();

    expect(overview.status).toBe("completed");
    expect(overview.latestScan?.id).toBe(record.id);
    expect(overview.statistics.medium).toBe(1);
    expect(overview.historyCount).toBe(1);

    const history = await service.getHistory();

    expect(history).toHaveLength(1);
    expect(history[0]?.id).toBe(record.id);
  });

  it("does not allow overlapping scans in one service instance", async () => {
    let releaseRequest: (() => void) | undefined;

    const source: HorizonBalanceSource = {
      getClaimableBalances: vi.fn().mockImplementation(
        () =>
          new Promise((resolve) => {
            releaseRequest = () => {
              resolve({
                records: [createBalance()],
              });
            };
          }),
      ),
    };

    const service = new ObservatoryService(
      createObservatoryStore(),
      {
        source,
        checkpointStore: createScannerCheckpointStore(),
      },
    );

    const firstScan = service.startScan({
      horizonUrl: "https://horizon.stellar.org",
      checkpointPath: "./observatory-concurrency-checkpoint.json",
      pageLimit: 2,
      requestDelayMs: 0,
    });

    await vi.waitFor(() => {
      expect(releaseRequest).toBeTypeOf("function");
    });

    await expect(
      service.startScan({
        horizonUrl: "https://horizon.stellar.org",
        checkpointPath: "./observatory-concurrency-checkpoint.json",
        pageLimit: 2,
        requestDelayMs: 0,
      }),
    ).rejects.toThrow(
      "An Observatory scan is already running in this service instance.",
    );

    releaseRequest?.();

    const result = await firstScan;

    expect(result.status).toBe("completed");
  });

  it("rejects an invalid history limit", async () => {
    const service = new ObservatoryService(
      createObservatoryStore(createEmptyObservatorySnapshot()),
    );

    await expect(
      service.startScan({
        checkpointPath: "./observatory-test-checkpoint.json",
        historyLimit: 0,
      }),
    ).rejects.toThrow(
      "historyLimit must be a positive integer.",
    );
  });
});
