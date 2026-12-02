
import { describe, expect, it, vi } from "vitest";

import {
  runClaimableBalanceScan,
} from "./scanner.js";

import type {
  CheckpointStore,
  HorizonBalanceSource,
  HorizonClaimableBalance,
  ScannerCheckpoint,
} from "./types.js";

function createBalance(
  id: string,
  pagingToken: string,
): HorizonClaimableBalance {
  return {
    id,
    asset: "native",
    amount: "100.0000000",
    paging_token: pagingToken,
    claimants: [
      {
        destination:
          "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
        predicate: { unconditional: true },
      },
    ],
  };
}

function createMemoryStore(
  initial: ScannerCheckpoint | null = null,
): CheckpointStore & { getSaved: () => ScannerCheckpoint | null } {
  let saved = initial;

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

    getSaved() {
      return saved;
    },
  };
}

describe("Claimable balance scanner", () => {
  it("scans balances and aggregates risk statistics", async () => {
    const records = [
      createBalance("balance-1", "token-1"),
      createBalance("balance-2", "token-2"),
    ];

    const source: HorizonBalanceSource = {
      getClaimableBalances: vi.fn().mockResolvedValue({
        records,
      }),
    };

    const checkpointStore = createMemoryStore();

    const result = await runClaimableBalanceScan(
      {
        horizonUrl: "https://horizon.stellar.org",
        checkpointPath: "./test-checkpoint.json",
        pageLimit: 3,
        requestDelayMs: 0,
      },
      (balance) => {
        if (balance.id === "balance-1") {
          return [
            {
              ruleId: "CB001",
              severity: "critical",
              title: "No claimant can ever claim",
              description: "The balance has no valid claim window.",
            },
          ];
        }

        return [];
      },
      {
        source,
        checkpointStore,
      },
    );

    expect(result.completed).toBe(true);
    expect(result.stoppedBecauseOfLimit).toBe(false);
    expect(result.scannedThisRun).toBe(2);
    expect(result.checkpoint.scannedCount).toBe(2);
    expect(result.checkpoint.statistics.scanned).toBe(2);
    expect(result.checkpoint.statistics.critical).toBe(1);
    expect(result.checkpoint.statistics.balancesWithFindings).toBe(1);
    expect(result.checkpoint.lastPagingToken).toBe("token-2");
    expect(checkpointStore.getSaved()?.scannedCount).toBe(2);
  });

  it("stops at maxRecords and saves a resumable checkpoint", async () => {
    const records = [
      createBalance("balance-1", "token-1"),
      createBalance("balance-2", "token-2"),
    ];

    const source: HorizonBalanceSource = {
      getClaimableBalances: vi.fn().mockResolvedValue({
        records,
        nextUrl:
          "https://horizon.stellar.org/claimable_balances?cursor=token-2",
      }),
    };

    const checkpointStore = createMemoryStore();

    const result = await runClaimableBalanceScan(
      {
        horizonUrl: "https://horizon.stellar.org",
        checkpointPath: "./test-checkpoint.json",
        pageLimit: 2,
        maxRecords: 1,
        requestDelayMs: 0,
      },
      () => [],
      {
        source,
        checkpointStore,
      },
    );

    expect(result.completed).toBe(false);
    expect(result.stoppedBecauseOfLimit).toBe(true);
    expect(result.scannedThisRun).toBe(1);
    expect(result.checkpoint.scannedCount).toBe(1);
    expect(result.checkpoint.lastPagingToken).toBe("token-1");

    expect(checkpointStore.getSaved()?.lastPagingToken).toBe("token-1");
  });

  it("rejects an invalid page limit", async () => {
    const source: HorizonBalanceSource = {
      getClaimableBalances: vi.fn().mockResolvedValue({
        records: [],
      }),
    };

    await expect(
      runClaimableBalanceScan(
        {
          checkpointPath: "./test-checkpoint.json",
          pageLimit: 201,
        },
        () => [],
        {
          source,
          checkpointStore: createMemoryStore(),
        },
      ),
    ).rejects.toThrow(
      "pageLimit must be an integer between 1 and 200.",
    );
  });

  it("uses the Core evaluator when no custom evaluator is supplied", async () => {
    const balance = createBalance("balance-core", "token-core");

    balance.claimants = [
      {
        destination:
          "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
        predicate: {
          rel_before: "3600",
        },
      },
    ];

    const source: HorizonBalanceSource = {
      getClaimableBalances: vi.fn().mockResolvedValue({
        records: [balance],
      }),
    };

    const checkpointStore = createMemoryStore();

    const result = await runClaimableBalanceScan(
      {
        horizonUrl: "https://horizon.stellar.org",
        checkpointPath: "./test-checkpoint.json",
        pageLimit: 2,
        requestDelayMs: 0,
      },
      undefined,
      {
        source,
        checkpointStore,
      },
    );

    expect(result.scannedThisRun).toBe(1);
    expect(result.checkpoint.statistics.scanned).toBe(1);
    expect(result.checkpoint.statistics.medium).toBe(1);
    expect(result.checkpoint.statistics.balancesWithFindings).toBe(1);
  });
});
