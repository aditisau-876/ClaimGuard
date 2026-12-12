import { describe, expect, it, vi } from "vitest";

import { createObservatoryScanMetrics } from "./observatory-scan-metrics.js";
import { runClaimableBalanceScan } from "./scanner.js";

import type {
  CheckpointStore,
  HorizonBalanceSource,
  HorizonClaimableBalance,
  ScannerCheckpoint,
} from "./types.js";

function balance(id: string, token: string): HorizonClaimableBalance {
  return {
    id,
    asset: "native",
    amount: "10.0000000",
    paging_token: token,
    claimants: [],
  };
}

function checkpointStore(): CheckpointStore {
  let saved: ScannerCheckpoint | null = null;

  return {
    async load() {
      return saved ? structuredClone(saved) : null;
    },
    async save(value) {
      saved = structuredClone(value);
    },
  };
}

describe("scanner execution metrics integration", () => {
  it("records successful scan counts and processed records", async () => {
    let now = 1_000;
    const metrics = createObservatoryScanMetrics({
      clock: () => now,
    });
    const source: HorizonBalanceSource = {
      getClaimableBalances: vi.fn().mockResolvedValue({
        records: [balance("balance-1", "token-1")],
      }),
    };

    const pending = runClaimableBalanceScan(
      {
        checkpointPath: "./metrics-success-checkpoint.json",
        requestDelayMs: 0,
      },
      () => [],
      {
        source,
        checkpointStore: checkpointStore(),
        scanMetrics: metrics,
      },
    );

    now = 1_250;
    await pending;

    expect(metrics.snapshot()).toMatchObject({
      totalScans: 1,
      activeScans: 0,
      completedScans: 1,
      failedScans: 0,
      totalRecordsProcessed: 1,
      totalDurationMs: 250,
      averageDurationMs: 250,
    });
  });

  it("records partial progress when a later record evaluation fails", async () => {
    const metrics = createObservatoryScanMetrics();
    const source: HorizonBalanceSource = {
      getClaimableBalances: vi.fn().mockResolvedValue({
        records: [
          balance("balance-1", "token-1"),
          balance("balance-2", "token-2"),
        ],
      }),
    };

    await expect(
      runClaimableBalanceScan(
        {
          checkpointPath: "./metrics-failure-checkpoint.json",
          pageLimit: 2,
          checkpointEveryPages: 5,
          requestDelayMs: 0,
        },
        (item) => {
          if (item.id === "balance-2") {
            throw new Error("Evaluation failed after first record.");
          }
          return [];
        },
        {
          source,
          checkpointStore: checkpointStore(),
          scanMetrics: metrics,
        },
      ),
    ).rejects.toThrow("Evaluation failed after first record.");

    expect(metrics.snapshot()).toMatchObject({
      totalScans: 1,
      activeScans: 0,
      completedScans: 0,
      failedScans: 1,
      totalRecordsProcessed: 1,
    });
  });

  it("records a failed scan when Horizon retrieval fails", async () => {
    const metrics = createObservatoryScanMetrics();
    const invalidSource: HorizonBalanceSource = {
      getClaimableBalances: vi.fn().mockRejectedValue(
        new Error("Horizon unavailable."),
      ),
    };

    await expect(
      runClaimableBalanceScan(
        {
          checkpointPath: "./metrics-source-failure-checkpoint.json",
          requestDelayMs: 0,
        },
        () => [],
        {
          source: invalidSource,
          checkpointStore: checkpointStore(),
          scanMetrics: metrics,
        },
      ),
    ).rejects.toThrow("Horizon unavailable.");

    expect(metrics.snapshot()).toMatchObject({
      totalScans: 1,
      activeScans: 0,
      failedScans: 1,
      completedScans: 0,
    });
  });
});
