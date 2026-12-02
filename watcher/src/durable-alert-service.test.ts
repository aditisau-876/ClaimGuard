
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
    directory = await mkdtemp(join(tmpdir(), "claimguard-service-"));
    queueFilePath = join(directory, "queue.json");
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  function createService(deliver: AlertSink["deliver"]) {
    return new DurableAlertService(
      { id: "test-sink", deliver },
      {
        queueFilePath,
        maxDeliveryCycles: 3,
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

    const report = await service.enqueueAndProcess([alert, alert]);

    expect(report.inspected).toBe(2);
    expect(report.delivered).toBe(2);
    expect(deliver).toHaveBeenCalledTimes(2);
  });

  it("can enqueue alerts without immediately delivering them", async () => {
    const deliver = vi.fn().mockResolvedValue(undefined);
    const service = createService(deliver);

    await service.initialize();

    const count = await service.enqueueMany([alert, alert]);

    expect(count).toBe(2);
    expect(deliver).not.toHaveBeenCalled();

    const items = await service.getQueueItems();

    expect(items).toHaveLength(2);
    expect(items.every((item) => item.status === "pending")).toBe(true);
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

    // The original retry time is in the future.
    const recoveredItems = await recoveredService.getQueueItems();
    expect(recoveredItems).toHaveLength(1);

    const due = new Date(
      Date.parse(recoveredItems[0]!.nextAttemptAt) + 1,
    );

    const report = await recoveredService.processPending(due);

    expect(report.delivered).toBe(1);
    expect(successfulDeliver).toHaveBeenCalledTimes(1);
  });
});
