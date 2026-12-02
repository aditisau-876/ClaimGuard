import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WatcherScheduler } from "./scheduler.js";

describe("WatcherScheduler", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("runs cycles at the configured interval", async () => {
    const runCycle = vi.fn().mockResolvedValue(undefined);

    const scheduler = new WatcherScheduler(runCycle, {
      intervalMs: 1_000,
    });

    scheduler.start();

    await vi.advanceTimersByTimeAsync(999);
    expect(runCycle).toHaveBeenCalledTimes(0);

    await vi.advanceTimersByTimeAsync(1);
    expect(runCycle).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(2_000);
    expect(runCycle).toHaveBeenCalledTimes(3);

    await scheduler.stop();

    expect(scheduler.status.started).toBe(false);
  });

  it("runs immediately when configured", async () => {
    const runCycle = vi.fn().mockResolvedValue(undefined);

    const scheduler = new WatcherScheduler(runCycle, {
      intervalMs: 5_000,
      runImmediately: true,
    });

    scheduler.start();

    await vi.advanceTimersByTimeAsync(0);

    expect(runCycle).toHaveBeenCalledTimes(1);

    await scheduler.stop();
  });

  it("does not allow overlapping cycles", async () => {
    let releaseCycle: (() => void) | undefined;

    const runCycle = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          releaseCycle = resolve;
        }),
    );

    const scheduler = new WatcherScheduler(runCycle, {
      intervalMs: 1_000,
    });

    scheduler.start();

    await vi.advanceTimersByTimeAsync(1_000);
    expect(runCycle).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(5_000);

    // The first cycle is still running, so later ticks are skipped.
    expect(runCycle).toHaveBeenCalledTimes(1);

    releaseCycle?.();
    await vi.advanceTimersByTimeAsync(0);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(runCycle).toHaveBeenCalledTimes(2);

    releaseCycle?.();
    await scheduler.stop();
  });

  it("continues scheduling after a failed cycle", async () => {
    const runCycle = vi
      .fn()
      .mockRejectedValueOnce(new Error("Temporary Horizon failure"))
      .mockResolvedValueOnce(undefined);

    const onError = vi.fn();

    const scheduler = new WatcherScheduler(runCycle, {
      intervalMs: 1_000,
      onError,
    });

    scheduler.start();

    await vi.advanceTimersByTimeAsync(1_000);

    expect(runCycle).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(scheduler.status.lastError).toBeInstanceOf(Error);

    await vi.advanceTimersByTimeAsync(1_000);

    expect(runCycle).toHaveBeenCalledTimes(2);
    expect(scheduler.status.lastError).toBeNull();
    expect(scheduler.status.lastRunAt).toBeInstanceOf(Date);

    await scheduler.stop();
  });

  it("allows a manual run without waiting for the next interval", async () => {
    const runCycle = vi.fn().mockResolvedValue(undefined);

    const scheduler = new WatcherScheduler(runCycle, {
      intervalMs: 60_000,
    });

    await scheduler.runNow();

    expect(runCycle).toHaveBeenCalledTimes(1);
    expect(scheduler.status.lastRunAt).toBeInstanceOf(Date);

    await scheduler.stop();
  });

  it("waits for an active cycle when stopping", async () => {
    let releaseCycle: (() => void) | undefined;

    const runCycle = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          releaseCycle = resolve;
        }),
    );

    const scheduler = new WatcherScheduler(runCycle, {
      intervalMs: 1_000,
    });

    scheduler.start();

    const manualRun = scheduler.runNow();
    await Promise.resolve();

    expect(scheduler.status.running).toBe(true);

    let stopped = false;

    const stopping = scheduler.stop().then(() => {
      stopped = true;
    });

    await Promise.resolve();
    expect(stopped).toBe(false);

    releaseCycle?.();

    await manualRun;
    await stopping;

    expect(stopped).toBe(true);
    expect(scheduler.status.started).toBe(false);
    expect(scheduler.status.running).toBe(false);
  });

  it("rejects an invalid polling interval", () => {
    const runCycle = vi.fn().mockResolvedValue(undefined);

    expect(
      () =>
        new WatcherScheduler(runCycle, {
          intervalMs: 0,
        }),
    ).toThrow("intervalMs must be a positive safe integer.");
  });
});