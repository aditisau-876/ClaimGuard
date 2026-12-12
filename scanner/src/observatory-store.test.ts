
import {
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
  createEmptyObservatorySnapshot,
  FileObservatoryStore,
  limitObservatoryHistory,
} from "./observatory-store.js";

import type {
  ObservatoryScanRecord,
  ObservatorySnapshot,
} from "./observatory-types.js";

describe("FileObservatoryStore", () => {
  let directory: string;
  let filePath: string;
  let store: FileObservatoryStore;

  beforeEach(async () => {
    directory = await mkdtemp(
      join(tmpdir(), "claimguard-observatory-"),
    );

    filePath = join(directory, "observatory.json");
    store = new FileObservatoryStore(filePath);
  });

  afterEach(async () => {
    await rm(directory, {
      recursive: true,
      force: true,
    });
  });

  function createSnapshot(): ObservatorySnapshot {
    const snapshot = createEmptyObservatorySnapshot();

    snapshot.status = "completed";
    snapshot.lastStartedAt = "2026-12-06T10:00:00.000Z";
    snapshot.lastCompletedAt = "2026-12-06T10:05:00.000Z";

    snapshot.latestScan = {
      id: "scan-001",
      status: "completed",
      startedAt: "2026-12-06T10:00:00.000Z",
      finishedAt: "2026-12-06T10:05:00.000Z",
      scannedThisRun: 10,
      completed: true,
      stoppedBecauseOfLimit: false,
      statistics: {
        scanned: 10,
        critical: 1,
        high: 2,
        medium: 1,
        low: 0,
        info: 0,
        balancesWithFindings: 4,
      },
    };

    snapshot.history = [snapshot.latestScan];

    return snapshot;
  }

  it("returns null when no snapshot exists", async () => {
    await expect(store.load()).resolves.toBeNull();
  });

  it("creates an empty Observatory snapshot", () => {
    const snapshot = createEmptyObservatorySnapshot();

    expect(snapshot.version).toBe(1);
    expect(snapshot.status).toBe("idle");
    expect(snapshot.lastStartedAt).toBeNull();
    expect(snapshot.lastCompletedAt).toBeNull();
    expect(snapshot.latestScan).toBeNull();
    expect(snapshot.history).toEqual([]);
    expect(Number.isNaN(Date.parse(snapshot.updatedAt))).toBe(false);
  });

  it("saves and reloads a valid snapshot", async () => {
    const snapshot = createSnapshot();

    await store.save(snapshot);

    await expect(store.load()).resolves.toEqual(snapshot);
  });

  it("persists cumulative scan metrics with backwards-compatible snapshots", async () => {
    const snapshot = createSnapshot();
    snapshot.scanMetrics = {
      totalScans: 1,
      activeScans: 0,
      completedScans: 1,
      failedScans: 0,
      totalRecordsProcessed: 10,
      totalDurationMs: 5_000,
      averageDurationMs: 5_000,
      lastStartedAt: 1_000,
      lastFinishedAt: 6_000,
    };

    await store.save(snapshot);
    await expect(store.load()).resolves.toEqual(snapshot);
  });

  it("rejects inconsistent persisted scan metrics", async () => {
    const snapshot = createSnapshot();
    snapshot.scanMetrics = {
      totalScans: 2,
      activeScans: 0,
      completedScans: 1,
      failedScans: 0,
      totalRecordsProcessed: 10,
      totalDurationMs: 5_000,
      averageDurationMs: 5_000,
      lastStartedAt: 1_000,
      lastFinishedAt: 6_000,
    };

    await expect(store.save(snapshot)).rejects.toThrow(
      "Cannot save an invalid Observatory snapshot.",
    );
  });

  it("creates missing parent directories", async () => {
    const nestedPath = join(
      directory,
      "nested",
      "data",
      "observatory.json",
    );

    const nestedStore = new FileObservatoryStore(nestedPath);
    const snapshot = createEmptyObservatorySnapshot();

    await nestedStore.save(snapshot);

    await expect(nestedStore.load()).resolves.toEqual(snapshot);
  });

  it("preserves corrupt JSON instead of replacing it", async () => {
    const originalContents = "{ invalid JSON";

    await writeFile(filePath, originalContents, "utf8");

    await expect(store.load()).rejects.toThrow(
      "Observatory snapshot contains invalid JSON.",
    );

    await expect(
      readFile(filePath, "utf8"),
    ).resolves.toBe(originalContents);
  });

  it("rejects snapshots with an unsupported version", async () => {
    const invalid = {
      ...createEmptyObservatorySnapshot(),
      version: 2,
    };

    await writeFile(
      filePath,
      JSON.stringify(invalid),
      "utf8",
    );

    await expect(store.load()).rejects.toThrow(
      "unsupported or invalid format",
    );
  });

  it("rejects invalid scan statistics", async () => {
    const invalid = createSnapshot();

    if (invalid.latestScan !== null) {
      invalid.latestScan.statistics.scanned = -1;
    }

    await writeFile(
      filePath,
      JSON.stringify(invalid),
      "utf8",
    );

    await expect(store.load()).rejects.toThrow(
      "unsupported or invalid format",
    );
  });

  it("rejects invalid snapshots before saving", async () => {
    const invalid = {
      ...createEmptyObservatorySnapshot(),
      version: 2,
    } as unknown as ObservatorySnapshot;

    await expect(store.save(invalid)).rejects.toThrow(
      "Cannot save an invalid Observatory snapshot.",
    );

    await expect(store.load()).resolves.toBeNull();
  });

  it("limits Observatory history to the requested number of records", () => {
    const records: ObservatoryScanRecord[] = Array.from(
      { length: 5 },
      (_, index) => ({
        id: `scan-${index}`,
        status: "completed",
        startedAt: "2026-12-06T10:00:00.000Z",
        finishedAt: "2026-12-06T10:05:00.000Z",
        scannedThisRun: 1,
        completed: true,
        stoppedBecauseOfLimit: false,
        statistics: {
          scanned: 1,
          critical: 0,
          high: 0,
          medium: 0,
          low: 0,
          info: 0,
          balancesWithFindings: 0,
        },
      }),
    );

    expect(limitObservatoryHistory(records, 2)).toHaveLength(2);
  });

  it("rejects an invalid history limit", () => {
    expect(() => limitObservatoryHistory([], 0)).toThrow(
      "History limit must be a positive integer.",
    );
  });
});
