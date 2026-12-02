
import type { WatchCycleResult, WatchTarget } from "./types.js";
import type { ClaimableBalanceWatcher } from "./watcher.js";
import type { DurableAlertService } from "./durable-alert-service.js";
import { WatcherScheduler } from "./scheduler.js";

export interface DurableScheduledWatcherOptions {
  intervalMs: number;
  runImmediately?: boolean;
  onSchedulerError?: (error: unknown) => void | Promise<void>;
}

export interface DurableScheduledWatcherRunResult {
  cycle: WatchCycleResult;
  delivery: Awaited<
    ReturnType<DurableAlertService["processPending"]>
  >;
}

type DurableAlertServicePort = Pick<
  DurableAlertService,
  "initialize" | "enqueueMany" | "processPending"
>;

type WatcherPort = Pick<ClaimableBalanceWatcher, "runCycle">;

/**
 * Connects scheduled monitoring cycles to durable alert delivery.
 *
 * Each cycle:
 * 1. Runs the claimable-balance watcher.
 * 2. Persists newly generated alerts in the delivery queue.
 * 3. Processes alerts that are ready for delivery.
 *
 * This service never handles private keys or signs transactions.
 */
export class DurableScheduledWatcherService {
  private readonly scheduler: WatcherScheduler;
  private readonly watcher: WatcherPort;
  private readonly targets: readonly WatchTarget[];
  private readonly alertService: DurableAlertServicePort;

  private initialized = false;

  constructor(
    watcher: WatcherPort,
    targets: readonly WatchTarget[],
    alertService: DurableAlertServicePort,
    options: DurableScheduledWatcherOptions,
  ) {
    if (targets.length === 0) {
      throw new Error(
        "DurableScheduledWatcherService requires at least one watch target.",
      );
    }

    if (
      !Number.isInteger(options.intervalMs) ||
      options.intervalMs <= 0
    ) {
      throw new Error("intervalMs must be a positive integer.");
    }

    this.watcher = watcher;
    this.targets = [...targets];
    this.alertService = alertService;

    this.scheduler = new WatcherScheduler(
      () => this.executeCycle(),
      {
        intervalMs: options.intervalMs,
        runImmediately: options.runImmediately,
        onError: options.onSchedulerError,
      },
    );
  }

  /**
   * Initializes the durable queue before scheduling any monitoring work.
   */
  async initialize(): Promise<void> {
    if (this.initialized) {
      return;
    }

    await this.alertService.initialize();
    this.initialized = true;
  }

  /**
   * Starts scheduled monitoring.
   * Call initialize() first.
   */
  start(): void {
    this.assertInitialized();
    this.scheduler.start();
  }

  /**
   * Stops future scheduled cycles and waits for the active cycle to finish.
   */
  async stop(): Promise<void> {
    await this.scheduler.stop();
  }

  /**
   * Runs a monitoring cycle immediately.
   */
  async runNow(): Promise<DurableScheduledWatcherRunResult | null> {
    this.assertInitialized();

    return this.scheduler.runNow() as Promise<
      DurableScheduledWatcherRunResult | null
    >;
  }

  /**
   * Executes one monitoring cycle and hands its alerts to durable delivery.
   */
  private async executeCycle(): Promise<DurableScheduledWatcherRunResult> {
    const cycle = await this.watcher.runCycle([...this.targets]);

    // Persist the alerts before attempting external delivery.
    if (cycle.alerts.length > 0) {
      await this.alertService.enqueueMany(cycle.alerts);
    }

    // Also process previously queued alerts, even when this cycle
    // did not generate any new alerts.
    const delivery = await this.alertService.processPending();

    return {
      cycle,
      delivery,
    };
  }

  private assertInitialized(): void {
    if (!this.initialized) {
      throw new Error(
        "DurableScheduledWatcherService must be initialized before it is started or run.",
      );
    }
  }
}
