
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { DurableAlertService } from "./durable-alert-service.js";

import type { AlertSink } from "./alert-dispatcher.js";
import type { WatchAlert } from "./types.js";

describe("DurableAlertService", () => {
  let directory: string;
  let queueFilePath: string;

  const alert = {
    type: "check-failed",
    balanceId: "balance-123",
  } as unknown as WatchAlert;

  beforeEach(async () => {
    directory = await mkdtemp(
      join(tmpdir(), "claimguard-service-"),
    );

    queueFilePath = join(directory, "queue.json");
  });

  afterEach(async () => {
    await rm(directory, {
      recursive: true,
      force: true,
    });
  });

  function createService(
    deliver: AlertSink["deliver"],
    maxDeliveryCycles = 3,
  ) {
    return new DurableAlertService(
      { id: "test-sink", deliver },
      {
        queueFilePath,
        maxDeliveryCycles,
        baseDelayMs: 1_000,
        maxDelayMs: 10_000,
      },
    );
  }

  it("requires initialization before accepting alerts", async () => {
    const service = createService(vi.fn());

    await expect(service.enqueue(alert)).rejects.toThrow(
      "Durable alert service has not been initialized.",
    );
  });

  it("enqueues and immediately processes alerts", async () => {
    const deliver = vi.fn().mockResolvedValue(undefined);
    const service = createService(deliver);

    await service.initialize();

    const report = await service.enqueueAndProcess([
      alert,
      alert,
    ]);

    expect(report.inspected).toBe(2);
    expect(report.delivered).toBe(2);
    expect(deliver).toHaveBeenCalledTimes(2);
  });

  it("can enqueue alerts without immediately delivering them", async () => {
    const deliver = vi.fn().mockResolvedValue(undefined);
    const service = createService(deliver);

    await service.initialize();

    const count = await service.enqueueMany([
      alert,
      alert,
    ]);

    expect(count).toBe(2);
    expect(deliver).not.toHaveBeenCalled();

    const items = await service.getQueueItems();

    expect(items).toHaveLength(2);
    expect(
      items.every((item) => item.status === "pending"),
    ).toBe(true);
  });

  it("recovers pending deliveries after service recreation", async () => {
    const failingDeliver = vi
      .fn()
      .mockRejectedValue(new Error("Temporary failure"));

    const firstService = createService(failingDeliver);

    await firstService.initialize();
    await firstService.enqueue(alert);

    const firstItems = await firstService.getQueueItems();

    expect(firstItems[0]?.status).toBe("pending");

    const successfulDeliver = vi.fn().mockResolvedValue(undefined);

    const recoveredService = createService(successfulDeliver);

    await recoveredService.initialize();

    const recoveredItems = await recoveredService.getQueueItems();

    expect(recoveredItems).toHaveLength(1);

    const due = new Date(
      Date.parse(recoveredItems[0]!.nextAttemptAt) + 1,
    );

    const report = await recoveredService.processPending(due);

    expect(report.delivered).toBe(1);
    expect(successfulDeliver).toHaveBeenCalledTimes(1);
  });

  it("exposes queue statistics", async () => {
    const service = createService(
      vi.fn().mockResolvedValue(undefined),
    );

    await service.initialize();

    await service.enqueueMany([alert, alert]);

    const stats = await service.getQueueStats();

    expect(stats.total).toBe(2);
    expect(stats.pending).toBe(2);
    expect(stats.delivered).toBe(0);
    expect(stats.dead).toBe(0);
  });

  it("allows an operator to recover a dead-letter alert", async () => {
    const failingDeliver = vi
      .fn()
      .mockRejectedValue(new Error("Permanent failure"));

    const service = createService(failingDeliver, 1);

    await service.initialize();
    await service.enqueue(alert);

    const firstReport = await service.processPending();

    expect(firstReport.dead).toBe(1);

    const deadItems = await service.getQueueItems();

    expect(deadItems[0]?.status).toBe("dead");

    const recovered = await service.retryDeadDelivery(
      deadItems[0]!.id,
    );

    expect(recovered.status).toBe("pending");
    expect(recovered.attempts).toBe(0);
    expect(recovered.lastError).toBeNull();

    const successfulDeliver = vi.fn().mockResolvedValue(undefined);

    // Recreate the service with a working sink using the same queue file.
    const recoveredService = new DurableAlertService(
      {
        id: "recovery-sink",
        deliver: successfulDeliver,
      },
      {
        queueFilePath,
        maxDeliveryCycles: 3,
        baseDelayMs: 1_000,
        maxDelayMs: 10_000,
      },
    );

    await recoveredService.initialize();

    const report = await recoveredService.processPending();

    expect(report.delivered).toBe(1);
    expect(successfulDeliver).toHaveBeenCalledTimes(1);

    const finalStats = await recoveredService.getQueueStats();

    expect(finalStats.dead).toBe(0);
    expect(finalStats.delivered).toBe(1);
  });
});
