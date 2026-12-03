
import { describe, expect, it, vi } from "vitest";

import type {
  WatchAlert,
  WatchCycleResult,
  WatchTarget,
} from "./types.js";

import type { ClaimableBalanceWatcher } from "./watcher.js";
import type { DurableAlertService } from "./durable-alert-service.js";
import type { DeliveryWorkerReport } from "./delivery-worker.js";

import {
  DurableScheduledWatcherService,
} from "./durable-scheduled-watcher.js";

type WatcherPort = Pick<
  ClaimableBalanceWatcher,
  "runCycle"
>;

type AlertServicePort = Pick<
  DurableAlertService,
  "initialize" | "enqueueMany" | "processPending"
>;

const target: WatchTarget = {
  balanceId: "test-balance-id",
  label: "Test balance",
};

const alert: WatchAlert = {
  id: "alert-1",
  type: "deadline-approaching",
  balanceId: "test-balance-id",
  createdAt: "2026-12-03T10:00:00.000Z",
  message: "A claim deadline is approaching.",
};

const cycleResult: WatchCycleResult = {
  checked: 1,
  notFound: 0,
  failed: 0,
  alerts: [alert],
  snapshot: {
    version: 1,
    updatedAt: "2026-12-03T10:00:00.000Z",
    states: [],
    alerts: [alert],
    emittedAlertKeys: [],
  },
};

const deliveryReport: DeliveryWorkerReport = {
  inspected: 1,
  delivered: 1,
  rescheduled: 0,
  dead: 0,
  failures: [],
};

function createDependencies() {
  const watcher = {
    runCycle: vi.fn().mockResolvedValue(cycleResult),
  } as unknown as WatcherPort;

  const alertService = {
    initialize: vi.fn().mockResolvedValue(undefined),
    enqueueMany: vi.fn().mockResolvedValue(1),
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
    ).toThrow("At least one watch target is required.");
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
    ).toThrow("intervalMs must be a positive safe integer.");
  });

  it("requires initialization before starting", () => {
    const { watcher, alertService } = createDependencies();

    const service = new DurableScheduledWatcherService(
      watcher,
      [target],
      alertService,
      { intervalMs: 10_000 },
    );

    expect(() => service.start()).toThrow(
      "must be initialized",
    );
  });

  it("requires initialization before running immediately", async () => {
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

  it("shares concurrent initialization", async () => {
    const { watcher, alertService } = createDependencies();

    let resolveInitialization!: () => void;

    vi.mocked(alertService.initialize).mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveInitialization = resolve;
        }),
    );

    const service = new DurableScheduledWatcherService(
      watcher,
      [target],
      alertService,
      { intervalMs: 10_000 },
    );

    const first = service.initialize();
    const second = service.initialize();

    expect(alertService.initialize).toHaveBeenCalledTimes(1);

    resolveInitialization();

    await Promise.all([first, second]);

    expect(service.status.scheduler.started).toBe(false);
  });

  it("enqueues cycle alerts before processing pending deliveries", async () => {
    const { watcher, alertService } = createDependencies();

    const order: string[] = [];

    vi.mocked(watcher.runCycle).mockImplementation(async () => {
      order.push("watcher");
      return cycleResult;
    });

    vi.mocked(alertService.enqueueMany).mockImplementation(
      async () => {
        order.push("enqueue");
        return 1;
      },
    );

    vi.mocked(alertService.processPending).mockImplementation(
      async () => {
        order.push("process");
        return deliveryReport;
      },
    );

    const service = new DurableScheduledWatcherService(
      watcher,
      [target],
      alertService,
      { intervalMs: 10_000 },
    );

    await service.initialize();

    const result = await service.runNow();

    expect(order).toEqual([
      "watcher",
      "enqueue",
      "process",
    ]);

    expect(watcher.runCycle).toHaveBeenCalledWith([target]);

    expect(alertService.enqueueMany).toHaveBeenCalledWith([
      alert,
    ]);

    expect(alertService.processPending).toHaveBeenCalledTimes(1);

    expect(result?.cycle).toBe(cycleResult);
    expect(result?.delivery).toBe(deliveryReport);

    expect(service.status.lastRunResult).toEqual(result);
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

    expect(
      alertService.processPending,
    ).toHaveBeenCalledTimes(1);
  });

  it("does not process delivery if queue persistence fails", async () => {
    const { watcher, alertService } = createDependencies();

    const persistenceError = new Error(
      "Queue persistence failed",
    );

    const onSchedulerError = vi.fn();

    vi.mocked(alertService.enqueueMany).mockRejectedValue(
      persistenceError,
    );

    const service = new DurableScheduledWatcherService(
      watcher,
      [target],
      alertService,
      {
        intervalMs: 10_000,
        onSchedulerError,
      },
    );

    await service.initialize();

    const result = await service.runNow();

    // WatcherScheduler catches the error and reports it.
    expect(result).toBeNull();

    expect(onSchedulerError).toHaveBeenCalledWith(
      persistenceError,
    );

    expect(
      alertService.processPending,
    ).not.toHaveBeenCalled();

    expect(service.status.lastRunResult).toBeNull();
  });

  it("reports watcher errors through the scheduler error handler", async () => {
    const { watcher, alertService } = createDependencies();

    const watcherError = new Error("Horizon unavailable");
    const onSchedulerError = vi.fn();

    vi.mocked(watcher.runCycle).mockRejectedValue(
      watcherError,
    );

    const service = new DurableScheduledWatcherService(
      watcher,
      [target],
      alertService,
      {
        intervalMs: 10_000,
        onSchedulerError,
      },
    );

    await service.initialize();

    const result = await service.runNow();

    expect(result).toBeNull();

    expect(onSchedulerError).toHaveBeenCalledWith(
      watcherError,
    );

    expect(alertService.enqueueMany).not.toHaveBeenCalled();

    expect(alertService.processPending).not.toHaveBeenCalled();
  });

  it("waits for the scheduler to stop", async () => {
    const { watcher, alertService } = createDependencies();

    const service = new DurableScheduledWatcherService(
      watcher,
      [target],
      alertService,
      { intervalMs: 60_000 },
    );

    await service.initialize();

    service.start();

    expect(service.status.scheduler.started).toBe(true);

    await service.stop();

    expect(service.status.scheduler.started).toBe(false);
  });
});
