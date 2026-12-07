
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
} from "./observatory-store.js";

import type {
  ObservatoryScanRecord,
  ObservatorySnapshot,
} from "./observatory-types.js";

describe("FileObservatoryStore durability", () => {
  let directory: string;
  let filePath: string;
  let store: FileObservatoryStore;

  beforeEach(async () => {
    directory = await mkdtemp(
      join(tmpdir(), "claimguard-observatory-durable-"),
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

  function createRecord(
    id = "scan-durable-001",
  ): ObservatoryScanRecord {
    return {
      id,
      status: "completed",
      startedAt: "2026-12-06T10:00:00.000Z",
      finishedAt: "2026-12-06T10:05:00.000Z",
      scannedThisRun: 5,
      completed: true,
      stoppedBecauseOfLimit: false,
      statistics: {
        scanned: 5,
        critical: 1,
        high: 1,
        medium: 1,
        low: 0,
        info: 0,
        balancesWithFindings: 3,
      },
    };
  }

  function createCompletedSnapshot(): ObservatorySnapshot {
    const record = createRecord();
    const snapshot = createEmptyObservatorySnapshot();

    snapshot.status = "completed";
    snapshot.lastStartedAt = record.startedAt;
    snapshot.lastCompletedAt = record.finishedAt;
    snapshot.latestScan = record;
    snapshot.history = [record];

    return snapshot;
  }

  it("returns independent copies from load", async () => {
    await store.save(createCompletedSnapshot());

    const loaded = await store.load();

    expect(loaded).not.toBeNull();

    loaded!.latestScan!.statistics.scanned = 999;
    loaded!.history[0]!.statistics.critical = 999;

    const reloaded = await store.load();

    expect(reloaded!.latestScan!.statistics.scanned).toBe(5);
    expect(reloaded!.history[0]!.statistics.critical).toBe(1);
  });

  it("does not retain caller mutations after save", async () => {
    const snapshot = createCompletedSnapshot();

    await store.save(snapshot);

    snapshot.latestScan!.statistics.scanned = 1000;
    snapshot.history[0]!.statistics.scanned = 1000;

    const loaded = await store.load();

    expect(loaded!.latestScan!.statistics.scanned).toBe(5);
    expect(loaded!.history[0]!.statistics.scanned).toBe(5);
  });

  it("serializes writes from separate store instances", async () => {
    const secondStore = new FileObservatoryStore(filePath);

    const firstSnapshot = createCompletedSnapshot();
    firstSnapshot.latestScan!.id = "scan-first";
    firstSnapshot.history[0]!.id = "scan-first";

    const secondSnapshot = createCompletedSnapshot();
    secondSnapshot.latestScan!.id = "scan-second";
    secondSnapshot.history[0]!.id = "scan-second";

    await Promise.all([
      store.save(firstSnapshot),
      secondStore.save(secondSnapshot),
    ]);

    const loaded = await store.load();

    expect(loaded).not.toBeNull();
    expect(["scan-first", "scan-second"]).toContain(
      loaded!.latestScan!.id,
    );
    expect(loaded!.history[0]!.id).toBe(
      loaded!.latestScan!.id,
    );
  });

  it("releases the filesystem lock after a successful save", async () => {
    await store.save(createCompletedSnapshot());

    await expect(
      readFile(`${filePath}.lock`, "utf8"),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("releases the filesystem lock after invalid data is rejected", async () => {
    const invalid = {
      ...createEmptyObservatorySnapshot(),
      version: 2,
    } as unknown as ObservatorySnapshot;

    await expect(store.save(invalid)).rejects.toThrow(
      "Cannot save an invalid Observatory snapshot.",
    );

    await expect(
      readFile(`${filePath}.lock`, "utf8"),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("rejects non-integer statistics", async () => {
    const snapshot = createCompletedSnapshot();
    snapshot.latestScan!.statistics.critical = 1.5;

    await writeFile(
      filePath,
      JSON.stringify(snapshot),
      "utf8",
    );

    await expect(store.load()).rejects.toThrow(
      "unsupported or invalid format",
    );
  });

  it("rejects a failed scan without an error message", async () => {
    const snapshot = createCompletedSnapshot();

    snapshot.status = "failed";
    snapshot.latestScan!.status = "failed";
    snapshot.latestScan!.finishedAt = "2026-12-06T10:05:00.000Z";
    snapshot.history[0]!.status = "failed";

    await writeFile(
      filePath,
      JSON.stringify(snapshot),
      "utf8",
    );

    await expect(store.load()).rejects.toThrow(
      "unsupported or invalid format",
    );
  });

  it("rejects a completed snapshot whose latest scan is still running", async () => {
    const snapshot = createCompletedSnapshot();

    snapshot.latestScan!.status = "running";
    snapshot.latestScan!.finishedAt = null;

    await writeFile(
      filePath,
      JSON.stringify(snapshot),
      "utf8",
    );

    await expect(store.load()).rejects.toThrow(
      "unsupported or invalid format",
    );
  });

  it("preserves the original file when validation fails", async () => {
    const original = JSON.stringify({
      ...createEmptyObservatorySnapshot(),
      version: 9,
    });

    await writeFile(filePath, original, "utf8");

    await expect(store.load()).rejects.toThrow(
      "unsupported or invalid format",
    );

    await expect(readFile(filePath, "utf8")).resolves.toBe(
      original,
    );
  });

  it("returns independent copies from history limiting", async () => {
    const record = createRecord();

    const limited = (await import("./observatory-store.js"))
      .limitObservatoryHistory([record], 1);

    limited[0]!.statistics.scanned = 500;

    expect(record.statistics.scanned).toBe(5);
  });
});
