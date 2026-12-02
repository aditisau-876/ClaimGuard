import { AlertDispatcher, type AlertDeliveryReport } from "./alert-dispatcher.js";
import { WatcherScheduler } from "./scheduler.js";
import type { WatchCycleResult, WatchTarget } from "./types.js";
import type { ClaimableBalanceWatcher } from "./watcher.js";

export interface ScheduledWatcherOptions {
  intervalMs: number;
  runImmediately?: boolean;
  onSchedulerError?: (error: unknown) => void | Promise<void>;
}

export interface ScheduledWatcherRunResult {
  cycle: WatchCycleResult;
  delivery: AlertDeliveryReport;
}

export class ScheduledWatcherService {
  private readonly scheduler: WatcherScheduler;
  private readonly targets: WatchTarget[];

  private lastRunResult: ScheduledWatcherRunResult | null = null;

  constructor(
    private readonly watcher: Pick<ClaimableBalanceWatcher, "runCycle">,
    targets: readonly WatchTarget[],
    private readonly dispatcher: AlertDispatcher,
    options: ScheduledWatcherOptions,
  ) {
    if (targets.length === 0) {
      throw new Error("At least one watch target is required.");
    }

    this.targets = [...targets];

    this.scheduler = new WatcherScheduler(
      () => this.executeCycle(),
      {
        intervalMs: options.intervalMs,
        ...(options.runImmediately === undefined
          ? {}
          : { runImmediately: options.runImmediately }),
        ...(options.onSchedulerError === undefined
          ? {}
          : { onError: options.onSchedulerError }),
      },
    );
  }

  get status() {
    return {
      scheduler: this.scheduler.status,
      lastRunResult: this.lastRunResult,
      targetCount: this.targets.length,
    };
  }

  start(): void {
    this.scheduler.start();
  }

  async stop(): Promise<void> {
    await this.scheduler.stop();
  }

  async runNow(): Promise<ScheduledWatcherRunResult | null> {
    await this.scheduler.runNow();
    return this.lastRunResult;
  }

  private async executeCycle(): Promise<ScheduledWatcherRunResult> {
    this.lastRunResult = null;

    const cycle = await this.watcher.runCycle(this.targets);

    const delivery = await this.dispatcher.dispatch(cycle.alerts);

    const result: ScheduledWatcherRunResult = {
      cycle,
      delivery,
    };

    this.lastRunResult = result;

    return result;
  }
}