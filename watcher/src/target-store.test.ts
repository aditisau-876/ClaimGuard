
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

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
    await rm(directory, { recursive: true, force: true });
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

    await writeFile(filePath, JSON.stringify([savedTarget]), "utf8");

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
      { balanceId: "balance-002", label: "Second balance" },
    ]);

    const targets = await store.remove("balance-002");

    expect(targets).toHaveLength(1);
    expect(targets[0]?.balanceId).toBe(firstTarget.balanceId);
  });

  it("does not allow removal of the final target", async () => {
    await store.initialize([firstTarget]);

    await expect(
      store.remove(firstTarget.balanceId),
    ).rejects.toThrow("At least one watch target must remain configured.");
  });

  it("rejects access before initialization", async () => {
    await expect(store.getAll()).rejects.toThrow(
      "not been initialized",
    );
  });

  it("rejects corrupt persisted JSON", async () => {
    await writeFile(filePath, "{invalid-json", "utf8");

    await expect(
      store.initialize([firstTarget]),
    ).rejects.toThrow("invalid JSON");
  });
});
