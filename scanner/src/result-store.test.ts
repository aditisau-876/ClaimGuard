
import {
  afterEach,
  describe,
  expect,
  it,
} from "vitest";

import {
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";

import * as os from "node:os";
import * as path from "node:path";

import { FileScanResultStore } from "./result-store.js";

import type { ScanResultRecord } from "./result-store.js";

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
      maxRetries: 20,
      retryDelay: 100,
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

    const results = await store.list({ scanId: "scan-002" });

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

    const results = await store.list({ severity: "critical" });

    expect(results).toHaveLength(1);
    expect(results[0]?.balanceId).toBe("balance-critical");
  });

  it("filters records by risk rule", async () => {
    const store = await createStore();

    await store.append(createResult());

    const results = await store.list({ ruleId: "CB009" });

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

    const results = await store.list({ limit: 1, offset: 1 });

    expect(results).toHaveLength(1);
    expect(results[0]?.balanceId).toBe("balance-2");
  });

  it("rejects invalid pagination limits", async () => {
    const store = await createStore();

    await expect(store.list({ limit: 0 })).rejects.toThrow(
      "Result limit must be an integer between 1 and 1000.",
    );
  });

  it("rejects empty scan ID filters", async () => {
    const store = await createStore();

    await expect(store.list({ scanId: " " })).rejects.toThrow(
      "Scan ID filter must not be empty.",
    );
  });

  it("rejects empty rule ID filters", async () => {
    const store = await createStore();

    await expect(store.list({ ruleId: "" })).rejects.toThrow(
      "Rule ID filter must not be empty.",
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
          createResult({ balanceId: `balance-${index}` }),
        ),
      ),
    );

    const results = await store.list({ limit: 100 });

    expect(results).toHaveLength(20);
  }, 30_000);

  it("coordinates concurrent writes from separate store instances", async () => {
    const first = await createStore();

    const second = new FileScanResultStore(
      path.join(temporaryDirectory!, "results.jsonl"),
    );

    await Promise.all(
      Array.from({ length: 30 }, (_, index) => {
        const store = index % 2 === 0 ? first : second;

        return store.append(
          createResult({ balanceId: `multi-${index}` }),
        );
      }),
    );

    const results = await first.list({ limit: 100 });

    expect(results).toHaveLength(30);
    expect(new Set(results.map((result) => result.balanceId)).size).toBe(30);
  }, 30_000);

  it("rejects malformed JSON lines", async () => {
    const store = await createStore();

    await writeFile(
      path.join(temporaryDirectory!, "results.jsonl"),
      '{"scanId":"scan-001"}\n{broken-json}\n',
      "utf8",
    );

    await expect(store.list()).rejects.toThrow(
      "Scan result file contains invalid JSON at line 2.",
    );
  });

  it("rejects invalid result records", async () => {
    const store = await createStore();

    await writeFile(
      path.join(temporaryDirectory!, "results.jsonl"),
      JSON.stringify({
        ...createResult(),
        findings: [{ ruleId: "CB001", severity: "impossible" }],
      }),
      "utf8",
    );

    await expect(store.list()).rejects.toThrow(
      "Scan result file contains an invalid record at line 1.",
    );
  });

  it("rejects invalid records before appending", async () => {
    const store = await createStore();

    const invalid = {
      ...createResult(),
      scannedAt: "not-a-date",
    };

    await expect(
      store.append(invalid),
    ).rejects.toThrow("Cannot persist an invalid scan result.");

    await expect(store.list()).resolves.toEqual([]);
  });

  it("returns defensive copies of result records", async () => {
    const store = await createStore();

    await store.append(createResult());

    const results = await store.list();

    results[0]!.findings[0]!.title = "Changed locally";

    const reread = await store.list();

    expect(reread[0]?.findings[0]?.title).toBe(
      "Relative-time approximation",
    );
  });

  it("sorts results by scanned time descending", async () => {
    const store = await createStore();

    await store.append(
      createResult({
        balanceId: "older",
        scannedAt: "2026-12-01T10:00:00.000Z",
      }),
    );

    await store.append(
      createResult({
        balanceId: "newer",
        scannedAt: "2026-12-03T10:00:00.000Z",
      }),
    );

    const results = await store.list();

    expect(results[0]?.balanceId).toBe("newer");
    expect(results[1]?.balanceId).toBe("older");
  });

  it("writes one JSON object per line", async () => {
    const store = await createStore();

    await store.append(createResult());
    await store.append(createResult({ balanceId: "balance-002" }));

    const content = await readFile(
      path.join(temporaryDirectory!, "results.jsonl"),
      "utf8",
    );

    const lines = content.trim().split(/\r?\n/);

    expect(lines).toHaveLength(2);

    for (const line of lines) {
      expect(() => JSON.parse(line)).not.toThrow();
    }
  });

  it("rejects a blank result file path", () => {
    expect(() => new FileScanResultStore(" ")).toThrow(
      "A scan result file path is required.",
    );
  });
});
