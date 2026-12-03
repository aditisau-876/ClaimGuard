
import {
  afterEach,
  describe,
  expect,
  it,
} from "vitest";

import {
  mkdtemp,
  rm,
} from "node:fs/promises";

import * as os from "node:os";
import * as path from "node:path";

import {
  FileScanResultStore,
} from "./result-store.js";

import type {
  ScanResultRecord,
} from "./result-store.js";

let temporaryDirectory: string | undefined;

async function createStore() {
  temporaryDirectory = await mkdtemp(
    path.join(os.tmpdir(), "claimguard-results-"),
  );

  return new FileScanResultStore(
    path.join(temporaryDirectory, "results.jsonl"),
  );
}

function createResult(
  overrides: Partial<ScanResultRecord> = {},
): ScanResultRecord {
  return {
    scanId: "scan-001",
    scannedAt: "2026-12-03T10:00:00.000Z",
    balanceId: "balance-001",
    asset: "native",
    amount: "100.0000000",
    findings: [
      {
        ruleId: "CB009",
        severity: "medium",
        title: "Relative-time approximation",
        description: "The claimant uses a relative-time predicate.",
        explanation: "The exact creation time is required.",
        whyItMatters: "The claim window depends on creation time.",
        recommendation: "Verify the balance creation timestamp.",
        evidence: [
          {
            label: "Predicate type",
            value: "Relative-time predicate",
          },
        ],
        source: "static",
      },
    ],
    ...overrides,
  };
}

afterEach(async () => {
  if (temporaryDirectory) {
    await rm(temporaryDirectory, {
      recursive: true,
      force: true,
    });

    temporaryDirectory = undefined;
  }
});

describe("FileScanResultStore", () => {
  it("persists and retrieves scan results", async () => {
    const store = await createStore();
    const result = createResult();

    await store.append(result);

    await expect(store.list()).resolves.toEqual([result]);
  });

  it("filters records by scan ID", async () => {
    const store = await createStore();

    await store.append(createResult());
    await store.append(
      createResult({
        scanId: "scan-002",
        balanceId: "balance-002",
      }),
    );

    const results = await store.list({
      scanId: "scan-002",
    });

    expect(results).toHaveLength(1);
    expect(results[0]?.balanceId).toBe("balance-002");
  });

  it("filters records by severity", async () => {
    const store = await createStore();

    await store.append(createResult());

    await store.append(
      createResult({
        balanceId: "balance-critical",
        findings: [
          {
            ruleId: "CB001",
            severity: "critical",
            title: "No claimant can ever claim",
            description: "No valid claim window exists.",
          },
        ],
      }),
    );

    const results = await store.list({
      severity: "critical",
    });

    expect(results).toHaveLength(1);
    expect(results[0]?.balanceId).toBe("balance-critical");
  });

  it("filters records by risk rule", async () => {
    const store = await createStore();

    await store.append(createResult());

    const results = await store.list({
      ruleId: "CB009",
    });

    expect(results).toHaveLength(1);
  });

  it("supports pagination", async () => {
    const store = await createStore();

    await store.append(
      createResult({
        balanceId: "balance-1",
        scannedAt: "2026-12-01T10:00:00.000Z",
      }),
    );

    await store.append(
      createResult({
        balanceId: "balance-2",
        scannedAt: "2026-12-02T10:00:00.000Z",
      }),
    );

    await store.append(
      createResult({
        balanceId: "balance-3",
        scannedAt: "2026-12-03T10:00:00.000Z",
      }),
    );

    const results = await store.list({
      limit: 1,
      offset: 1,
    });

    expect(results).toHaveLength(1);
    expect(results[0]?.balanceId).toBe("balance-2");
  });

  it("rejects invalid pagination limits", async () => {
    const store = await createStore();

    await expect(
      store.list({ limit: 0 }),
    ).rejects.toThrow(
      "Result limit must be an integer between 1 and 1000.",
    );
  });

  it("returns an empty list when the result file does not exist", async () => {
    const store = await createStore();

    await expect(store.list()).resolves.toEqual([]);
  });

  it("serializes concurrent writes from the same store instance", async () => {
    const store = await createStore();

    await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        store.append(
          createResult({
            balanceId: `balance-${index}`,
          }),
        ),
      ),
    );

    const results = await store.list({ limit: 100 });

    expect(results).toHaveLength(20);
  });
});
