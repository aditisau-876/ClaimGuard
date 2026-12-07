import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";

import {
  createEmptyStatistics,
  createInitialCheckpoint,
  FileCheckpointStore,
  isValidScannerCheckpoint,
} from "./checkpoint-store.js";

import type { ScannerCheckpoint } from "./types.js";

describe("FileCheckpointStore", () => {
  let directory: string;
  let filePath: string;
  let store: FileCheckpointStore;

  beforeEach(async () => {
  directory = await mkdtemp(
    join(tmpdir(), "claimguard-checkpoint-"),
  );

  filePath = join(directory, "nested", "checkpoint.json");

  await mkdir(join(directory, "nested"), { recursive: true });

  store = new FileCheckpointStore(filePath);
});

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  function createCheckpoint(
    overrides: Partial<ScannerCheckpoint> = {},
  ): ScannerCheckpoint {
    return {
      ...createInitialCheckpoint("https://horizon.stellar.org"),
      ...overrides,
    };
  }

  it("creates an empty statistics object", () => {
    expect(createEmptyStatistics()).toEqual({
      scanned: 0,
      critical: 0,
      high: 0,
      medium: 0,
      low: 0,
      info: 0,
      balancesWithFindings: 0,
    });
  });

  it("creates an initial checkpoint", () => {
    const checkpoint = createInitialCheckpoint(
      "https://horizon.stellar.org",
    );

    expect(checkpoint.version).toBe(1);
    expect(checkpoint.horizonUrl).toBe(
      "https://horizon.stellar.org",
    );
    expect(checkpoint.lastPagingToken).toBeNull();
    expect(checkpoint.scannedCount).toBe(0);
    expect(checkpoint.statistics.scanned).toBe(0);
    expect(Number.isFinite(Date.parse(checkpoint.updatedAt))).toBe(true);
  });

  it("returns null when the checkpoint does not exist", async () => {
    await expect(store.load()).resolves.toBeNull();
  });

  it("creates parent directories and saves a checkpoint", async () => {
    const checkpoint = createCheckpoint({
      lastPagingToken: "paging-token-10",
      scannedCount: 10,
      statistics: {
        scanned: 10,
        critical: 1,
        high: 2,
        medium: 3,
        low: 1,
        info: 0,
        balancesWithFindings: 5,
      },
    });

    await store.save(checkpoint);

    const saved = await store.load();

    expect(saved).toEqual(checkpoint);
  });

  it("writes valid formatted JSON", async () => {
    await store.save(createCheckpoint());

    const contents = await readFile(filePath, "utf8");

    expect(contents.endsWith("\n")).toBe(true);
    expect(JSON.parse(contents)).toMatchObject({
      version: 1,
      horizonUrl: "https://horizon.stellar.org",
    });
  });

  it("returns an independent checkpoint copy", async () => {
    await store.save(createCheckpoint());

    const first = await store.load();

    expect(first).not.toBeNull();

    first!.statistics.scanned = 99;

    const second = await store.load();

    expect(second!.statistics.scanned).toBe(0);
  });

  it("rejects malformed JSON", async () => {
    await writeFile(filePath, "{invalid json", "utf8");

    await expect(store.load()).rejects.toThrow(
      "Scanner checkpoint contains invalid JSON.",
    );
  });

  it("rejects unsupported checkpoint versions", async () => {
    await writeFile(
      filePath,
      JSON.stringify({
        ...createCheckpoint(),
        version: 2,
      }),
      "utf8",
    );

    await expect(store.load()).rejects.toThrow(
      "Scanner checkpoint has an unsupported or invalid format.",
    );
  });

  it("rejects invalid statistics", async () => {
    const checkpoint = createCheckpoint();

    await writeFile(
      filePath,
      JSON.stringify({
        ...checkpoint,
        statistics: {
          ...checkpoint.statistics,
          critical: -1,
        },
      }),
      "utf8",
    );

    await expect(store.load()).rejects.toThrow(
      "Scanner checkpoint has an unsupported or invalid format.",
    );
  });

  it("rejects inconsistent scanned counts", async () => {
    const checkpoint = createCheckpoint({
      scannedCount: 5,
      statistics: {
        ...createEmptyStatistics(),
        scanned: 4,
      },
    });

    await writeFile(filePath, JSON.stringify(checkpoint), "utf8");

    await expect(store.load()).rejects.toThrow(
      "Scanner checkpoint has an unsupported or invalid format.",
    );
  });

  it("rejects a checkpoint with an invalid timestamp", async () => {
    const checkpoint = createCheckpoint({
      updatedAt: "not-a-date",
    });

    await writeFile(filePath, JSON.stringify(checkpoint), "utf8");

    await expect(store.load()).rejects.toThrow(
      "Scanner checkpoint has an unsupported or invalid format.",
    );
  });

  it("rejects invalid checkpoints before saving", async () => {
    const invalid = createCheckpoint({
      scannedCount: -1,
    });

    await expect(
      store.save(invalid),
    ).rejects.toThrow(
      "Cannot save an invalid scanner checkpoint.",
    );

    await expect(store.load()).resolves.toBeNull();
  });

  it("rejects a blank file path", () => {
    expect(() => new FileCheckpointStore(" ")).toThrow(
      "Checkpoint file path must not be empty.",
    );
  });

  it("validates checkpoint objects", () => {
    expect(
      isValidScannerCheckpoint(createCheckpoint()),
    ).toBe(true);

    expect(
      isValidScannerCheckpoint(null),
    ).toBe(false);

    expect(
      isValidScannerCheckpoint([]),
    ).toBe(false);
  });

  it("serializes concurrent saves without corrupting the file", async () => {
    const first = createCheckpoint({
      lastPagingToken: "token-first",
      scannedCount: 1,
      statistics: {
        ...createEmptyStatistics(),
        scanned: 1,
      },
    });

    const second = createCheckpoint({
      lastPagingToken: "token-second",
      scannedCount: 2,
      statistics: {
        ...createEmptyStatistics(),
        scanned: 2,
      },
    });

    await Promise.all([
      store.save(first),
      store.save(second),
    ]);

    const saved = await store.load();

    expect(saved).not.toBeNull();
    expect([1, 2]).toContain(saved!.scannedCount);
    expect(saved!.statistics.scanned).toBe(saved!.scannedCount);
  });

  it("preserves the previous checkpoint if a later save is invalid", async () => {
    const original = createCheckpoint({
      lastPagingToken: "safe-token",
      scannedCount: 3,
      statistics: {
        ...createEmptyStatistics(),
        scanned: 3,
      },
    });

    await store.save(original);

    const invalid = createCheckpoint({
      scannedCount: 7,
      statistics: {
        ...createEmptyStatistics(),
        scanned: 2,
      },
    });

    await expect(store.save(invalid)).rejects.toThrow(
      "Cannot save an invalid scanner checkpoint.",
    );

    await expect(store.load()).resolves.toEqual(original);
  });
});
