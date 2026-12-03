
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
  ScanResultRecord,
  ScanResultStore,
} from "./result-store.js";

import type {
  CheckpointStore,
  HorizonBalanceSource,
  HorizonClaimableBalance,
  ScannerCheckpoint,
} from "./types.js";

function createBalance(): HorizonClaimableBalance {
  return {
    id: "balance-result-test",
    asset: "native",
    amount: "50.0000000",
    paging_token: "paging-001",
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

function createResultStore(): ScanResultStore & {
  records: ScanResultRecord[];
} {
  const records: ScanResultRecord[] = [];

  return {
    records,

    async append(record) {
      records.push(structuredClone(record));
    },

    async list() {
      return structuredClone(records);
    },
  };
}

describe("Scanner result persistence", () => {
  it("persists Core findings with the scan ID and balance details", async () => {
    const balance = createBalance();

    const source: HorizonBalanceSource = {
      getClaimableBalances: vi.fn().mockResolvedValue({
        records: [balance],
      }),
    };

    const resultStore = createResultStore();

    const result = await runClaimableBalanceScan(
      {
        checkpointPath: "./scanner-result-test-checkpoint.json",
        scanId: "scan-result-test",
        pageLimit: 2,
        requestDelayMs: 0,
      },
      undefined,
      {
        source,
        checkpointStore: createCheckpointStore(),
        resultStore,
      },
    );

    expect(result.scanId).toBe("scan-result-test");
    expect(result.scannedThisRun).toBe(1);
    expect(resultStore.records).toHaveLength(1);

    const saved = resultStore.records[0];

    expect(saved?.scanId).toBe("scan-result-test");
    expect(saved?.balanceId).toBe("balance-result-test");
    expect(saved?.asset).toBe("native");
    expect(saved?.amount).toBe("50.0000000");
    expect(saved?.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: "CB009",
          severity: "medium",
        }),
      ]),
    );
    expect(saved?.scannedAt).toBeTruthy();
  });

  it("does not require a result store for existing scanner callers", async () => {
    const source: HorizonBalanceSource = {
      getClaimableBalances: vi.fn().mockResolvedValue({
        records: [createBalance()],
      }),
    };

    const result = await runClaimableBalanceScan(
      {
        checkpointPath: "./scanner-result-optional-test.json",
        pageLimit: 2,
        requestDelayMs: 0,
      },
      () => [],
      {
        source,
        checkpointStore: createCheckpointStore(),
      },
    );

    expect(result.scannedThisRun).toBe(1);
  });
});
