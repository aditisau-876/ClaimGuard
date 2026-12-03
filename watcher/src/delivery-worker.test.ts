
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

import { FileDeliveryQueue } from "./delivery-queue.js";
import { DurableDeliveryWorker } from "./delivery-worker.js";

import type { AlertSink } from "./alert-dispatcher.js";
import type { WatchAlert } from "./types.js";

describe("DurableDeliveryWorker", () => {
  let directory: string;
  let queue: FileDeliveryQueue;

  const alert = {
    type: "check-failed",
    balanceId: "balance-123",
  } as unknown as WatchAlert;

  beforeEach(async () => {
    directory = await mkdtemp(
      join(tmpdir(), "claimguard-worker-"),
    );

    queue = new FileDeliveryQueue({
      filePath: join(directory, "queue.json"),
    });

    await queue.initialize();
  });

  afterEach(async () => {
    await rm(directory, {
      recursive: true,
      force: true,
    });
  });

  function createWorker(
    deliver: AlertSink["deliver"],
    maxDeliveryCycles = 3,
  ): DurableDeliveryWorker {
    return new DurableDeliveryWorker(
      queue,
      {
        id: "test-sink",
        deliver,
      },
      {
        maxDeliveryCycles,
        baseDelayMs: 1_000,
        maxDelayMs: 10_000,
      },
    );
  }

  it("delivers pending alerts and marks them delivered", async () => {
    const deliver = vi.fn().mockResolvedValue(undefined);
    const worker = createWorker(deliver);

    await worker.enqueue(alert);

    const report = await worker.processPending();

    expect(deliver).toHaveBeenCalledWith(alert);

    expect(report).toMatchObject({
      inspected: 1,
      delivered: 1,
      rescheduled: 0,
      dead: 0,
    });

    const items = await queue.getAll();

    expect(items[0]?.status).toBe("delivered");
  });

  it("reschedules a failed delivery", async () => {
    const deliver = vi
      .fn()
      .mockRejectedValue(new Error("Temporary failure"));

    const worker = createWorker(deliver);

    const start = new Date();

    await worker.enqueue(alert);

    const report = await worker.processPending(start);

    expect(report.rescheduled).toBe(1);
    expect(report.dead).toBe(0);

    const items = await queue.getAll();

    expect(items[0]?.status).toBe("pending");
    expect(items[0]?.attempts).toBe(1);
    expect(items[0]?.lastError).toBe("Temporary failure");

    expect(Date.parse(items[0]!.nextAttemptAt)).toBe(
      start.getTime() + 1_000,
    );
  });

  it("does not retry before the scheduled retry time", async () => {
    const deliver = vi
      .fn()
      .mockRejectedValue(new Error("Temporary failure"));

    const worker = createWorker(deliver);

    const start = new Date();

    await worker.enqueue(alert);

    await worker.processPending(start);

    const early = new Date(start.getTime() + 500);

    const report = await worker.processPending(early);

    expect(report.inspected).toBe(0);
    expect(deliver).toHaveBeenCalledTimes(1);
  });

  it("delivers again when the retry time arrives", async () => {
    const deliver = vi
      .fn()
      .mockRejectedValueOnce(new Error("Temporary failure"))
      .mockResolvedValueOnce(undefined);

    const worker = createWorker(deliver);

    const start = new Date();

    await worker.enqueue(alert);

    await worker.processPending(start);

    const due = new Date(start.getTime() + 1_000);

    const report = await worker.processPending(due);

    expect(deliver).toHaveBeenCalledTimes(2);
    expect(report.delivered).toBe(1);

    const items = await queue.getAll();

    expect(items[0]?.status).toBe("delivered");
  });

  it("moves an alert to dead state after the maximum delivery cycles", async () => {
    const deliver = vi
      .fn()
      .mockRejectedValue(new Error("Permanent failure"));

    const worker = createWorker(deliver, 2);

    const start = new Date();

    await worker.enqueue(alert);

    await worker.processPending(start);

    const report = await worker.processPending(
      new Date(start.getTime() + 1_000),
    );

    expect(report.dead).toBe(1);

    const items = await queue.getAll();

    expect(items[0]?.status).toBe("dead");
    expect(items[0]?.attempts).toBe(2);
  });

  it("processes multiple pending alerts", async () => {
    const deliver = vi.fn().mockResolvedValue(undefined);

    const worker = createWorker(deliver);

    await worker.enqueueMany([
      alert,
      alert,
      alert,
    ]);

    const report = await worker.processPending();

    expect(report.inspected).toBe(3);
    expect(report.delivered).toBe(3);
    expect(deliver).toHaveBeenCalledTimes(3);
  });

  it("does not process the same pending batch concurrently", async () => {
    let releaseDelivery!: () => void;
    let signalDeliveryStarted!: () => void;

    const deliveryStarted = new Promise<void>((resolve) => {
      signalDeliveryStarted = resolve;
    });

    const deliver = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          releaseDelivery = resolve;
          signalDeliveryStarted();
        }),
    );

    const worker = createWorker(deliver);

    await worker.enqueue(alert);

    // Start the first delivery cycle.
    const first = worker.processPending();

    // Immediately request another cycle.
    const second = worker.processPending();

    // Both callers must share the same active execution.
    expect(first).toBe(second);

    // Wait for the actual sink delivery to begin.
    // This avoids relying on an arbitrary number of microtasks.
    await deliveryStarted;

    expect(deliver).toHaveBeenCalledTimes(1);

    // Complete the single active delivery.
    releaseDelivery();

    const [firstReport, secondReport] = await Promise.all([
      first,
      second,
    ]);

    expect(firstReport).toEqual(secondReport);

    expect(firstReport).toMatchObject({
      inspected: 1,
      delivered: 1,
      rescheduled: 0,
      dead: 0,
    });

    expect(deliver).toHaveBeenCalledTimes(1);

    const items = await queue.getAll();

    expect(items[0]?.status).toBe("delivered");
  });

  it("validates worker configuration", () => {
    const sink: AlertSink = {
      id: "test-sink",
      deliver: vi.fn(),
    };

    expect(
      () =>
        new DurableDeliveryWorker(queue, sink, {
          maxDeliveryCycles: 0,
          baseDelayMs: 1_000,
          maxDelayMs: 10_000,
        }),
    ).toThrow(
      "maxDeliveryCycles must be a positive safe integer.",
    );

    expect(
      () =>
        new DurableDeliveryWorker(queue, sink, {
          maxDeliveryCycles: 3,
          baseDelayMs: -1,
          maxDelayMs: 10_000,
        }),
    ).toThrow(
      "baseDelayMs must be a non-negative safe integer.",
    );

    expect(
      () =>
        new DurableDeliveryWorker(queue, sink, {
          maxDeliveryCycles: 3,
          baseDelayMs: 1_000,
          maxDelayMs: 500,
        }),
    ).toThrow(
      "maxDelayMs must be a safe integer greater than or equal to baseDelayMs.",
    );
  });
});
