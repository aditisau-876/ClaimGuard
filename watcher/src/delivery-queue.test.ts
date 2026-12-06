
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  unlink,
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

import { atomicWriteTextFile } from "./atomic-file.js";
import { FileDeliveryQueue } from "./delivery-queue.js";

import type { WatchAlert } from "./types.js";

describe("FileDeliveryQueue", () => {
  let directory: string;
  let filePath: string;
  let queue: FileDeliveryQueue;

  const alert = {
    type: "check-failed",
    balanceId: "balance-123",
  } as unknown as WatchAlert;

  beforeEach(async () => {
    directory = await mkdtemp(
      join(tmpdir(), "claimguard-queue-"),
    );

    filePath = join(directory, "delivery-queue.json");

    queue = new FileDeliveryQueue({ filePath });

    await queue.initialize();
  });

  afterEach(async () => {
    await rm(directory, {
      recursive: true,
      force: true,
    });
  });

  it("starts with an empty queue", async () => {
    expect(await queue.getAll()).toEqual([]);
    expect(await queue.getPending()).toEqual([]);
  });

  it("persists a new delivery item", async () => {
    const item = await queue.enqueue({ alert });

    expect(item.status).toBe("pending");
    expect(item.attempts).toBe(0);
    expect(item.alert).toEqual(alert);

    const stored = await queue.getAll();

    expect(stored).toHaveLength(1);
    expect(stored[0]?.id).toBe(item.id);
  });

  it("returns only pending items whose retry time has arrived", async () => {
    const now = new Date("2026-12-02T12:00:00.000Z");

    await queue.enqueue({
      alert,
      nextAttemptAt: new Date("2026-12-02T11:59:00.000Z"),
    });

    await queue.enqueue({
      alert,
      nextAttemptAt: new Date("2026-12-02T12:01:00.000Z"),
    });

    expect(await queue.getPending(now)).toHaveLength(1);
  });

  it("marks a delivery as successful", async () => {
    const item = await queue.enqueue({ alert });

    await queue.markDelivered(item.id);

    const stored = await queue.getAll();

    expect(stored[0]?.status).toBe("delivered");
    expect(stored[0]?.lastError).toBeNull();
  });

  it("records a failed attempt and schedules a retry", async () => {
    const item = await queue.enqueue({ alert });

    const nextAttempt = new Date(
      "2026-12-02T13:00:00.000Z",
    );

    await queue.markFailed(
      item.id,
      new Error("Temporary failure"),
      nextAttempt,
    );

    const stored = await queue.getAll();

    expect(stored[0]?.status).toBe("pending");
    expect(stored[0]?.attempts).toBe(1);
    expect(stored[0]?.lastError).toBe("Temporary failure");
    expect(stored[0]?.nextAttemptAt).toBe(
      nextAttempt.toISOString(),
    );
  });

  it("moves permanently failed items to the dead state", async () => {
    const item = await queue.enqueue({ alert });

    await queue.markFailed(
      item.id,
      new Error("Permanent failure"),
      null,
    );

    const stored = await queue.getAll();

    expect(stored[0]?.status).toBe("dead");
    expect(stored[0]?.attempts).toBe(1);
  });

  it("recovers queued items after creating a new queue instance", async () => {
    const item = await queue.enqueue({ alert });

    const recoveredQueue = new FileDeliveryQueue({ filePath });

    await recoveredQueue.initialize();

    const recovered = await recoveredQueue.getAll();

    expect(recovered).toHaveLength(1);
    expect(recovered[0]?.id).toBe(item.id);
    expect(recovered[0]?.alert).toEqual(alert);
  });

  it("rejects operations before initialization", async () => {
    const uninitialized = new FileDeliveryQueue({
      filePath: join(directory, "not-initialized.json"),
    });

    await expect(uninitialized.getAll()).rejects.toThrow(
      "Delivery queue has not been initialized.",
    );
  });

  it("rejects updates for unknown delivery IDs", async () => {
    await expect(
      queue.markDelivered("missing-id"),
    ).rejects.toThrow(
      "Delivery queue item not found: missing-id",
    );
  });

  it("supports concurrent enqueues without losing items", async () => {
    await Promise.all(
      Array.from({ length: 10 }, () => queue.enqueue({ alert })),
    );

    expect(await queue.getAll()).toHaveLength(10);
  });

  it("reports queue statistics", async () => {
    const now = new Date("2026-12-02T12:00:00.000Z");

    const ready = await queue.enqueue({
      alert,
      nextAttemptAt: new Date("2026-12-02T11:59:00.000Z"),
    });

    await queue.enqueue({
      alert,
      nextAttemptAt: new Date("2026-12-02T12:05:00.000Z"),
    });

    const delivered = await queue.enqueue({ alert });
    await queue.markDelivered(delivered.id);

    const dead = await queue.enqueue({ alert });
    await queue.markFailed(
      dead.id,
      new Error("Permanent failure"),
      null,
    );

    const stats = await queue.getStats(now);

    expect(stats).toEqual({
      total: 4,
      pending: 2,
      ready: 1,
      scheduled: 1,
      delivered: 1,
      dead: 1,
    });

    expect(ready.status).toBe("pending");
  });

  it("requeues a dead item with a fresh retry allowance", async () => {
    const item = await queue.enqueue({ alert });

    await queue.markFailed(
      item.id,
      new Error("Permanent failure"),
      null,
    );

    const recovered = await queue.requeueDead(item.id);

    expect(recovered.status).toBe("pending");
    expect(recovered.attempts).toBe(0);
    expect(recovered.lastError).toBeNull();
    expect(Date.parse(recovered.nextAttemptAt)).toBeLessThanOrEqual(
      Date.now(),
    );
  });

  it("does not requeue an item that is not dead", async () => {
    const item = await queue.enqueue({ alert });

    await expect(
      queue.requeueDead(item.id),
    ).rejects.toThrow(
      `Delivery queue item is not dead: ${item.id}`,
    );
  });

  it("rejects requeueing an unknown delivery ID", async () => {
    await expect(
      queue.requeueDead("missing-id"),
    ).rejects.toThrow(
      "Delivery queue item not found: missing-id",
    );
  });

  it("preserves a corrupt queue file instead of replacing it", async () => {
    const corruptPath = join(directory, "corrupt-queue.json");
    const originalContents = "{ this is not valid JSON";

    await writeFile(corruptPath, originalContents, "utf8");

    const corruptQueue = new FileDeliveryQueue({
      filePath: corruptPath,
    });

    await expect(corruptQueue.initialize()).rejects.toThrow();

    await expect(
      readFile(corruptPath, "utf8"),
    ).resolves.toBe(originalContents);
  });

  it("rejects enqueue when the queue snapshot becomes unreadable", async () => {
    await unlink(filePath);
    await mkdir(filePath);

    await expect(queue.enqueue({ alert })).rejects.toThrow();

    // Restore a valid snapshot so the queue can be inspected safely.
    await rm(filePath, { recursive: true, force: true });

    await writeFile(
      filePath,
      JSON.stringify({ version: 1, items: [] }),
      "utf8",
    );

    expect(await queue.getAll()).toEqual([]);
  });

  it("rolls back an in-memory enqueue when persistence fails", async () => {
    let failWrites = false;

    const failingQueue = new FileDeliveryQueue({
      filePath: join(directory, "failing-enqueue.json"),
      writeSnapshot: async (path, contents) => {
        if (failWrites) {
          throw new Error("Simulated persistence failure");
        }

        await atomicWriteTextFile(path, contents, {
          createDirectory: true,
        });
      },
    });

    await failingQueue.initialize();

    failWrites = true;

    await expect(
      failingQueue.enqueue({ alert }),
    ).rejects.toThrow("Simulated persistence failure");

    failWrites = false;

    expect(await failingQueue.getAll()).toEqual([]);
  });

  it("does not persist a failed status update in memory", async () => {
    let failWrites = false;

    const failingQueue = new FileDeliveryQueue({
      filePath: join(directory, "failing-update.json"),
      writeSnapshot: async (path, contents) => {
        if (failWrites) {
          throw new Error("Simulated persistence failure");
        }

        await atomicWriteTextFile(path, contents, {
          createDirectory: true,
        });
      },
    });

    await failingQueue.initialize();

    const item = await failingQueue.enqueue({ alert });

    failWrites = true;

    await expect(
      failingQueue.markDelivered(item.id),
    ).rejects.toThrow("Simulated persistence failure");

    failWrites = false;

    const stored = await failingQueue.getAll();

    expect(stored).toHaveLength(1);
    expect(stored[0]?.id).toBe(item.id);
    expect(stored[0]?.status).toBe("pending");
  });
});
