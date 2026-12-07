
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  createEmptyWatcherSnapshot,
  FileWatcherStore,
  isValidWatcherSnapshot,
} from "./store.js";

describe("FileWatcherStore", () => {
  let directory: string;
  let filePath: string;
  let store: FileWatcherStore;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "claimguard-watcher-store-"));
    filePath = join(directory, "watcher-snapshot.json");
    store = new FileWatcherStore(filePath);
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("returns null when the snapshot does not exist", async () => {
    await expect(store.load()).resolves.toBeNull();
  });

  it("creates and loads a valid empty snapshot", async () => {
    const snapshot = createEmptyWatcherSnapshot();

    await store.save(snapshot);

    const loaded = await store.load();

    expect(loaded).toEqual(snapshot);
  });

  it("persists watcher states, alerts, and emitted alert keys", async () => {
    const snapshot = createEmptyWatcherSnapshot();

    snapshot.states.push({
      balanceId: "balance-123",
      status: "tracked",
      claimability: "claimable",
      lastCheckedAt: "2026-12-06T10:00:00.000Z",
      activeClaimants: ["GABC123"],
      nextDeadlineAt: "2026-12-07T10:00:00.000Z",
      relativeTimeUnknown: false,
      asset: "XLM",
      amount: "10.0000000",
    });

    snapshot.alerts.push({
      id: "deadline-approaching:balance-123:GABC123",
      type: "deadline-approaching",
      balanceId: "balance-123",
      createdAt: "2026-12-06T10:00:00.000Z",
      message: "A claim deadline is approaching.",
      claimant: "GABC123",
      deadlineAt: "2026-12-07T10:00:00.000Z",
    });

    snapshot.emittedAlertKeys.push(
      "deadline-approaching:balance-123:GABC123",
    );

    await store.save(snapshot);

    expect(await store.load()).toEqual(snapshot);
  });

  it("rejects malformed JSON", async () => {
    await writeFile(filePath, "{ invalid json", "utf8");

    await expect(store.load()).rejects.toThrow(
      "Watcher snapshot contains invalid JSON.",
    );
  });

  it("rejects unsupported snapshot versions", async () => {
    await writeFile(
      filePath,
      JSON.stringify({
        ...createEmptyWatcherSnapshot(),
        version: 2,
      }),
      "utf8",
    );

    await expect(store.load()).rejects.toThrow(
      "Watcher snapshot has an unsupported or invalid format.",
    );
  });

  it("rejects malformed state records", async () => {
    const snapshot = createEmptyWatcherSnapshot();

    const malformed = {
      ...snapshot,
      states: [
        {
          balanceId: "balance-123",
          status: "invalid-status",
        },
      ],
    };

    await writeFile(filePath, JSON.stringify(malformed), "utf8");

    await expect(store.load()).rejects.toThrow(
      "Watcher snapshot has an unsupported or invalid format.",
    );
  });

  it("rejects invalid snapshots before writing", async () => {
    const invalid = {
      ...createEmptyWatcherSnapshot(),
      updatedAt: "not-a-date",
    };

    await expect(
      store.save(invalid as never),
    ).rejects.toThrow(
      "Cannot save an invalid or unsupported watcher snapshot.",
    );

    await expect(store.load()).resolves.toBeNull();
  });

  it("does not expose a mutable reference to the stored snapshot", async () => {
    const snapshot = createEmptyWatcherSnapshot();

    await store.save(snapshot);

    const loaded = await store.load();
    expect(loaded).not.toBeNull();

    loaded!.emittedAlertKeys.push("local-change");

    const loadedAgain = await store.load();

    expect(loadedAgain?.emittedAlertKeys).toEqual([]);
  });

  it("writes valid JSON to the snapshot file", async () => {
    const snapshot = createEmptyWatcherSnapshot();

    await store.save(snapshot);

    const content = await readFile(filePath, "utf8");

    expect(() => JSON.parse(content)).not.toThrow();
    expect(JSON.parse(content)).toEqual(snapshot);
  });

  it("validates snapshot objects with the exported validator", () => {
    expect(
      isValidWatcherSnapshot(createEmptyWatcherSnapshot()),
    ).toBe(true);

    expect(
      isValidWatcherSnapshot({
        version: 1,
        updatedAt: "invalid",
        states: [],
        alerts: [],
        emittedAlertKeys: [],
      }),
    ).toBe(false);
  });

  it("rejects a blank file path", () => {
    expect(() => new FileWatcherStore(" ")).toThrow(
      "Watcher snapshot file path must not be empty.",
    );
  });
});
