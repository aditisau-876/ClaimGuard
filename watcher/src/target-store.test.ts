
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  unlink,
  writeFile,
} from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";

import { FileWatchTargetStore } from "./target-store.js";

describe("FileWatchTargetStore", () => {
  let directory: string;
  let filePath: string;
  let store: FileWatchTargetStore;

  const firstTarget = {
    balanceId: "balance-001",
    label: "First test balance",
    createdAt: "2026-12-04T10:00:00.000Z",
    alertBeforeSeconds: 3600,
  };

  beforeEach(async () => {
    directory = await mkdtemp(
      path.join(os.tmpdir(), "claimguard-target-store-"),
    );

    filePath = path.join(directory, "targets.json");
    store = new FileWatchTargetStore(filePath);
  });

  afterEach(async () => {
    await rm(directory, {
      recursive: true,
      force: true,
    });
  });

  it("initializes from supplied targets and persists them", async () => {
    await store.initialize([firstTarget]);

    expect(await store.getAll()).toEqual([firstTarget]);

    const saved = JSON.parse(
      await readFile(filePath, "utf8"),
    );

    expect(saved).toEqual([firstTarget]);
  });

  it("loads existing targets instead of replacing them with defaults", async () => {
    const savedTarget = {
      balanceId: "persisted-balance",
      label: "Persisted target",
    };

    await writeFile(
      filePath,
      JSON.stringify([savedTarget]),
      "utf8",
    );

    await store.initialize([firstTarget]);

    expect(await store.getAll()).toEqual([savedTarget]);
  });

  it("adds a target and persists the updated list", async () => {
    await store.initialize([firstTarget]);

    const secondTarget = {
      balanceId: "balance-002",
      label: "Second balance",
      alertBeforeSeconds: 7200,
    };

    const targets = await store.add(secondTarget);

    expect(targets).toHaveLength(2);
    expect(targets[1]).toEqual(secondTarget);

    const saved = JSON.parse(
      await readFile(filePath, "utf8"),
    );

    expect(saved).toHaveLength(2);
  });

  it("rejects duplicate balance IDs", async () => {
    await store.initialize([firstTarget]);

    await expect(
      store.add(firstTarget),
    ).rejects.toThrow("already exists");
  });

  it("removes a target and persists the updated list", async () => {
    await store.initialize([
      firstTarget,
      {
        balanceId: "balance-002",
        label: "Second balance",
      },
    ]);

    const targets = await store.remove("balance-002");

    expect(targets).toHaveLength(1);
    expect(targets[0]?.balanceId).toBe(firstTarget.balanceId);

    const saved = JSON.parse(
      await readFile(filePath, "utf8"),
    );

    expect(saved).toHaveLength(1);
  });

  it("does not allow removal of the final target", async () => {
    await store.initialize([firstTarget]);

    await expect(
      store.remove(firstTarget.balanceId),
    ).rejects.toThrow(
      "At least one watch target must remain configured.",
    );
  });

  it("rejects access before initialization", async () => {
    await expect(store.getAll()).rejects.toThrow(
      "not been initialized",
    );
  });

  it("rejects corrupt persisted JSON without replacing it", async () => {
    const originalContents = "{invalid-json";

    await writeFile(filePath, originalContents, "utf8");

    await expect(
      store.initialize([firstTarget]),
    ).rejects.toThrow("invalid JSON");

    await expect(
      readFile(filePath, "utf8"),
    ).resolves.toBe(originalContents);
  });

  it("rejects duplicate targets in the initial configuration", async () => {
    await expect(
      store.initialize([
        firstTarget,
        firstTarget,
      ]),
    ).rejects.toThrow("Duplicate watch target");
  });

  it("rejects invalid alert thresholds", async () => {
    await store.initialize([firstTarget]);

    await expect(
      store.add({
        balanceId: "invalid-threshold",
        alertBeforeSeconds: -1,
      }),
    ).rejects.toThrow(
      "Alert threshold must be a non-negative integer.",
    );
  });

  it("rejects invalid target creation timestamps", async () => {
    await store.initialize([firstTarget]);

    await expect(
      store.add({
        balanceId: "invalid-date",
        createdAt: "not-a-date",
      }),
    ).rejects.toThrow(
      "Target creation timestamp is invalid.",
    );
  });

  it("returns copies rather than mutable internal target objects", async () => {
    await store.initialize([firstTarget]);

    const targets = await store.getAll();

    const returnedTarget = targets[0];

    if (returnedTarget === undefined) {
      throw new Error("Expected a target.");
    }

    returnedTarget.label = "Changed outside the store";

    expect(await store.getAll()).toEqual([firstTarget]);
  });

  it("refreshes targets changed by another store instance", async () => {
    await store.initialize([firstTarget]);

    const secondStore = new FileWatchTargetStore(filePath);
    await secondStore.initialize([]);

    await secondStore.add({
      balanceId: "external-balance",
      label: "Added by second store",
    });

    const targets = await store.getAll();

    expect(targets).toHaveLength(2);
    expect(
      targets.some(
        (target) => target.balanceId === "external-balance",
      ),
    ).toBe(true);
  });

  it("preserves concurrent additions from separate store instances", async () => {
    await store.initialize([firstTarget]);

    const secondStore = new FileWatchTargetStore(filePath);
    await secondStore.initialize([]);

    await Promise.all([
      store.add({
        balanceId: "parallel-balance-a",
        label: "Parallel A",
      }),
      secondStore.add({
        balanceId: "parallel-balance-b",
        label: "Parallel B",
      }),
    ]);

    const finalStore = new FileWatchTargetStore(filePath);
    await finalStore.initialize([]);

    const targets = await finalStore.getAll();
    const ids = targets.map((target) => target.balanceId);

    expect(ids).toContain("balance-001");
    expect(ids).toContain("parallel-balance-a");
    expect(ids).toContain("parallel-balance-b");
    expect(targets).toHaveLength(3);
  });

  it("rejects updates if the persisted target file disappears", async () => {
    await store.initialize([firstTarget]);

    await unlink(filePath);

    await expect(
      store.add({
        balanceId: "new-balance",
      }),
    ).rejects.toThrow(
      "Watch target file disappeared after initialization.",
    );
  });

  it("does not overwrite a target file that becomes unreadable", async () => {
    await store.initialize([firstTarget]);

    await unlink(filePath);
    await mkdir(filePath);

    await expect(
      store.add({
        balanceId: "new-balance",
      }),
    ).rejects.toThrow();

    await rm(filePath, {
      recursive: true,
      force: true,
    });

    await writeFile(
      filePath,
      JSON.stringify([firstTarget]),
      "utf8",
    );

    expect(await store.getAll()).toEqual([firstTarget]);
  });

  it("rejects an empty storage path", () => {
    expect(
      () => new FileWatchTargetStore("   "),
    ).toThrow(
      "Watch target file path must not be empty.",
    );
  });
});
