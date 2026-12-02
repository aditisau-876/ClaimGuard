import { describe, expect, it, vi } from "vitest";
import { AlertDispatcher } from "./alert-dispatcher.js";
import { ScheduledWatcherService } from "./scheduled-watcher.js";
import type { WatchCycleResult, WatchTarget } from "./types.js";
import type { ClaimableBalanceWatcher } from "./watcher.js";

const createCycleResult = (): WatchCycleResult =>
  ({
    checked: 1,
    notFound: 0,
    failed: 0,
    alerts: [],
    snapshot: {},
  }) as unknown as WatchCycleResult;

describe("ScheduledWatcherService", () => {
  const targets: WatchTarget[] = [
    { balanceId: "balance-123", label: "Test balance" },
  ];

  it("runs the watcher and returns its cycle result", async () => {
    const cycle = createCycleResult();

    const watcher = {
      runCycle: vi.fn().mockResolvedValue(cycle),
    } as unknown as ClaimableBalanceWatcher;

    const service = new ScheduledWatcherService(
      watcher,
      targets,
      new AlertDispatcher([]),
      { intervalMs: 60_000 },
    );

    const result = await service.runNow();

    expect(watcher.runCycle).toHaveBeenCalledWith(targets);
    expect(result?.cycle).toBe(cycle);
    expect(result?.delivery.attempted).toBe(0);
    expect(service.status.lastRunResult?.cycle).toBe(cycle);

    await service.stop();
  });

  it("dispatches alerts returned by the watcher", async () => {
    const alert = { type: "check-failed" };

    const cycle = {
      ...createCycleResult(),
      alerts: [alert],
    } as unknown as WatchCycleResult;

    const watcher = {
      runCycle: vi.fn().mockResolvedValue(cycle),
    } as unknown as ClaimableBalanceWatcher;

    const deliver = vi.fn().mockResolvedValue(undefined);

    const service = new ScheduledWatcherService(
      watcher,
      targets,
      new AlertDispatcher([
        { id: "test-sink", deliver },
      ]),
      { intervalMs: 60_000 },
    );

    const result = await service.runNow();

    expect(deliver).toHaveBeenCalledWith(alert);
    expect(result?.delivery.delivered).toBe(1);
    expect(result?.delivery.failed).toBe(0);

    await service.stop();
  });

  it("rejects an empty target list", () => {
    const watcher = {
      runCycle: vi.fn(),
    } as unknown as ClaimableBalanceWatcher;

    expect(
      () =>
        new ScheduledWatcherService(
          watcher,
          [],
          new AlertDispatcher([]),
          { intervalMs: 60_000 },
        ),
    ).toThrow("At least one watch target is required.");
  });

  it("reports scheduler errors without crashing the service", async () => {
    const error = new Error("Horizon unavailable");
    const onSchedulerError = vi.fn();

    const watcher = {
      runCycle: vi.fn().mockRejectedValue(error),
    } as unknown as ClaimableBalanceWatcher;

    const service = new ScheduledWatcherService(
      watcher,
      targets,
      new AlertDispatcher([]),
      {
        intervalMs: 60_000,
        onSchedulerError,
      },
    );

    const result = await service.runNow();

    expect(result).toBeNull();
    expect(onSchedulerError).toHaveBeenCalledWith(error);
    expect(service.status.scheduler.lastError).toBe(error);

    await service.stop();
  });
});