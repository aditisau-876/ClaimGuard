
import { describe, expect, it, vi } from "vitest";

import type {
  WatchAlert,
  WatchCycleResult,
  WatchTarget,
} from "./types.js";

import type { ClaimableBalanceWatcher } from "./watcher.js";
import type { DurableAlertService } from "./durable-alert-service.js";

import {
  DurableScheduledWatcherService,
} from "./durable-scheduled-watcher.js";

type AlertServicePort = Pick<
  DurableAlertService,
  "initialize" | "enqueueMany" | "processPending"
>;

const target = {
  balanceId: "test-balance-id",
} as WatchTarget;

const alert = {
  id: "alert-1",
  type: "deadline-warning",
  balanceId: "test-balance-id",
  createdAt: "2026-12-02T10:00:00.000Z",
  message: "A claim deadline is approaching.",
} as WatchAlert;

const cycleResult = {
  checked: 1,
  notFound: 0,
  failed: 0,
  alerts: [alert],
  snapshot: {},
} as unknown as WatchCycleResult;

const deliveryReport = {
  inspected: 1,
  delivered: 1,
  rescheduled: 0,
  dead: 0,
  failures: [],
};

function createDependencies() {
  const watcher = {
    runCycle: vi.fn().mockResolvedValue(cycleResult),
  } as unknown as Pick<ClaimableBalanceWatcher, "runCycle">;

  const alertService = {
    initialize: vi.fn().mockResolvedValue(undefined),
    enqueueMany: vi.fn().mockResolvedValue(undefined),
    processPending: vi.fn().mockResolvedValue(deliveryReport),
  } as unknown as AlertServicePort;

  return {
    watcher,
    alertService,
  };
}

describe("DurableScheduledWatcherService", () => {
  it("requires at least one watch target", () => {
    const { watcher, alertService } = createDependencies();

    expect(
      () =>
        new DurableScheduledWatcherService(
          watcher,
          [],
          alertService,
          { intervalMs: 10_000 },
        ),
    ).toThrow("requires at least one watch target");
  });

  it("validates the polling interval", () => {
    const { watcher, alertService } = createDependencies();

    expect(
      () =>
        new DurableScheduledWatcherService(
          watcher,
          [target],
          alertService,
          { intervalMs: 0 },
        ),
    ).toThrow("intervalMs must be a positive integer");
  });

  it("requires initialization before running", async () => {
    const { watcher, alertService } = createDependencies();

    const service = new DurableScheduledWatcherService(
      watcher,
      [target],
      alertService,
      { intervalMs: 10_000 },
    );

    await expect(service.runNow()).rejects.toThrow(
      "must be initialized",
    );

    expect(watcher.runCycle).not.toHaveBeenCalled();
  });

  it("initializes the durable alert service", async () => {
    const { watcher, alertService } = createDependencies();

    const service = new DurableScheduledWatcherService(
      watcher,
      [target],
      alertService,
      { intervalMs: 10_000 },
    );

    await service.initialize();

    expect(alertService.initialize).toHaveBeenCalledTimes(1);
  });

  it("does not initialize the queue more than once", async () => {
    const { watcher, alertService } = createDependencies();

    const service = new DurableScheduledWatcherService(
      watcher,
      [target],
      alertService,
      { intervalMs: 10_000 },
    );

    await service.initialize();
    await service.initialize();

    expect(alertService.initialize).toHaveBeenCalledTimes(1);
  });

  it("enqueues cycle alerts before processing pending deliveries", async () => {
    const { watcher, alertService } = createDependencies();

    const order: string[] = [];

    vi.mocked(watcher.runCycle).mockImplementation(async () => {
      order.push("watcher");
      return cycleResult;
    });

    vi.mocked(alertService.enqueueMany).mockImplementation(async () => {
      order.push("enqueue");
    });

    vi.mocked(alertService.processPending).mockImplementation(async () => {
      order.push("process");
      return deliveryReport;
    });

    const service = new DurableScheduledWatcherService(
      watcher,
      [target],
      alertService,
      { intervalMs: 10_000 },
    );

    await service.initialize();

    const result = await service.runNow();

    expect(order).toEqual(["watcher", "enqueue", "process"]);
    expect(watcher.runCycle).toHaveBeenCalledWith([target]);
    expect(alertService.enqueueMany).toHaveBeenCalledWith([alert]);
    expect(alertService.processPending).toHaveBeenCalledTimes(1);

    expect(result?.cycle).toBe(cycleResult);
    expect(result?.delivery).toBe(deliveryReport);
  });

  it("processes existing queued alerts when a cycle has no new alerts", async () => {
    const { watcher, alertService } = createDependencies();

    vi.mocked(watcher.runCycle).mockResolvedValue({
      ...cycleResult,
      alerts: [],
    });

    const service = new DurableScheduledWatcherService(
      watcher,
      [target],
      alertService,
      { intervalMs: 10_000 },
    );

    await service.initialize();
    await service.runNow();

    expect(alertService.enqueueMany).not.toHaveBeenCalled();
    expect(alertService.processPending).toHaveBeenCalledTimes(1);
  });

  it("does not process delivery if queue persistence fails", async () => {
    const { watcher, alertService } = createDependencies();

    vi.mocked(alertService.enqueueMany).mockRejectedValue(
      new Error("Queue persistence failed"),
    );

    const service = new DurableScheduledWatcherService(
      watcher,
      [target],
      alertService,
      { intervalMs: 10_000 },
    );

    await service.initialize();

    await expect(service.runNow()).rejects.toThrow(
      "Queue persistence failed",
    );

    expect(alertService.processPending).not.toHaveBeenCalled();
  });
});
