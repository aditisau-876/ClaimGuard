
import {
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  runClaimableBalanceScan,
} from "./scanner.js";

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
): CheckpointStore & {
  getSaved: () => ScannerCheckpoint | null;
  saveCalls: () => number;
} {
  let saved = initial;
  let calls = 0;

  return {
    async load() {
      return saved;
    },

    async save(checkpoint) {
      calls += 1;

      saved = structuredClone(checkpoint);
    },

    getSaved() {
      return saved
        ? structuredClone(saved)
        : null;
    },

    saveCalls() {
      return calls;
    },
  };
}

describe("Claimable balance scanner recovery", () => {
  it("saves progress when the evaluator fails halfway through a page", async () => {
    const source: HorizonBalanceSource = {
      getClaimableBalances: vi.fn().mockResolvedValue({
        records: [
          createBalance("balance-1", "token-1"),
          createBalance("balance-2", "token-2"),
        ],
      }),
    };

    const checkpointStore = createMemoryStore();

    const evaluator = vi.fn((balance: HorizonClaimableBalance) => {
      if (balance.id === "balance-2") {
        throw new Error("Evaluator failed.");
      }

      return [];
    });

    await expect(
      runClaimableBalanceScan(
        {
          checkpointPath: "./recovery-checkpoint.json",
          pageLimit: 2,
          checkpointEveryPages: 5,
          requestDelayMs: 0,
        },
        evaluator,
        {
          source,
          checkpointStore,
        },
      ),
    ).rejects.toThrow("Evaluator failed.");

    const saved = checkpointStore.getSaved();

    expect(saved).not.toBeNull();
    expect(saved?.scannedCount).toBe(1);
    expect(saved?.lastPagingToken).toBe("token-1");
    expect(saved?.statistics.scanned).toBe(1);
  });

  it("does not advance the checkpoint when result persistence fails", async () => {
    const source: HorizonBalanceSource = {
      getClaimableBalances: vi.fn().mockResolvedValue({
        records: [
          createBalance("balance-1", "token-1"),
          createBalance("balance-2", "token-2"),
        ],
      }),
    };

    const checkpointStore = createMemoryStore();

    const append = vi.fn(
      async (_record: ScanResultRecord) => {
        if (append.mock.calls.length === 2) {
          throw new Error("Result persistence failed.");
        }
      },
    );

    const resultStore: ScanResultStore = {
      append,
      list: vi.fn().mockResolvedValue([]),
    };

    await expect(
      runClaimableBalanceScan(
        {
          checkpointPath: "./result-recovery-checkpoint.json",
          pageLimit: 2,
          checkpointEveryPages: 5,
          requestDelayMs: 0,
        },
        () => [],
        {
          source,
          checkpointStore,
          resultStore,
        },
      ),
    ).rejects.toThrow("Result persistence failed.");

    const saved = checkpointStore.getSaved();

    expect(append).toHaveBeenCalledTimes(2);
    expect(saved).not.toBeNull();
    expect(saved?.scannedCount).toBe(1);
    expect(saved?.lastPagingToken).toBe("token-1");
    expect(saved?.statistics.scanned).toBe(1);
  });

  it("saves uncheckpointed progress when a later Horizon page fails", async () => {
    const source: HorizonBalanceSource = {
      getClaimableBalances: vi.fn()
        .mockResolvedValueOnce({
          records: [
            createBalance("balance-1", "token-1"),
          ],
          nextUrl:
            "https://horizon.stellar.org/claimable_balances?cursor=token-1",
        })
        .mockRejectedValueOnce(
          new Error("Horizon connection lost."),
        ),
    };

    const checkpointStore = createMemoryStore();

    await expect(
      runClaimableBalanceScan(
        {
          checkpointPath: "./horizon-recovery-checkpoint.json",
          pageLimit: 1,
          checkpointEveryPages: 5,
          requestDelayMs: 0,
        },
        () => [],
        {
          source,
          checkpointStore,
        },
      ),
    ).rejects.toThrow("Horizon connection lost.");

    const saved = checkpointStore.getSaved();

    expect(saved).not.toBeNull();
    expect(saved?.scannedCount).toBe(1);
    expect(saved?.lastPagingToken).toBe("token-1");
  });

  it("preserves the original failure when no progress needs saving", async () => {
    const source: HorizonBalanceSource = {
      getClaimableBalances: vi.fn().mockRejectedValue(
        new Error("Horizon unavailable."),
      ),
    };

    const checkpointStore = createMemoryStore();

    await expect(
      runClaimableBalanceScan(
        {
          checkpointPath: "./no-progress-checkpoint.json",
          requestDelayMs: 0,
        },
        () => [],
        {
          source,
          checkpointStore,
        },
      ),
    ).rejects.toThrow("Horizon unavailable.");

    expect(checkpointStore.saveCalls()).toBe(0);
  });

  it("reports both errors if saving partial progress also fails", async () => {
    const source: HorizonBalanceSource = {
      getClaimableBalances: vi.fn().mockResolvedValue({
        records: [
          createBalance("balance-1", "token-1"),
          createBalance("balance-2", "token-2"),
        ],
      }),
    };

    const checkpointStore: CheckpointStore = {
      async load() {
        return null;
      },

      async save() {
        throw new Error("Disk unavailable.");
      },
    };

    const evaluator = (balance: HorizonClaimableBalance) => {
      if (balance.id === "balance-2") {
        throw new Error("Evaluator failed.");
      }

      return [];
    };

    let captured: unknown;

    try {
      await runClaimableBalanceScan(
        {
          checkpointPath: "./failed-recovery-checkpoint.json",
          pageLimit: 2,
          checkpointEveryPages: 5,
          requestDelayMs: 0,
        },
        evaluator,
        {
          source,
          checkpointStore,
        },
      );
    } catch (error: unknown) {
      captured = error;
    }

    expect(captured).toBeInstanceOf(AggregateError);

    const aggregate = captured as AggregateError;

    expect(aggregate.errors).toHaveLength(2);
    expect(
      (aggregate.errors[0] as Error).message,
    ).toBe("Evaluator failed.");
    expect(
      (aggregate.errors[1] as Error).message,
    ).toBe("Disk unavailable.");
  });
});
