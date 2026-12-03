
import type {
  WatchCycleResult,
  WatchTarget,
} from "./types.js";

import type { ClaimableBalanceWatcher } from "./watcher.js";
import type { DurableAlertService } from "./durable-alert-service.js";
import type { DeliveryWorkerReport } from "./delivery-worker.js";

import { WatcherScheduler } from "./scheduler.js";

export interface DurableScheduledWatcherOptions {
  intervalMs: number;
  runImmediately?: boolean;
  onSchedulerError?: (error: unknown) => void | Promise<void>;
}

export interface DurableScheduledWatcherRunResult {
  cycle: WatchCycleResult;
  delivery: DeliveryWorkerReport;
}

type DurableAlertServicePort = Pick<
  DurableAlertService,
  "initialize" | "enqueueMany" | "processPending"
>;

type WatcherPort = Pick<
  ClaimableBalanceWatcher,
  "runCycle"
>;

/**
 * Runs claimable-balance monitoring on a schedule and persists
 * generated alerts before attempting external delivery.
 *
 * Delivery is handled by DurableAlertService and its persistent queue.
 * This service never signs or submits Stellar transactions.
 */
export class DurableScheduledWatcherService {
  private readonly scheduler: WatcherScheduler;
  private readonly watcher: WatcherPort;
  private readonly targets: readonly WatchTarget[];
  private readonly alertService: DurableAlertServicePort;

  private initialized = false;
  private initialization: Promise<void> | null = null;

  private lastRunResult: DurableScheduledWatcherRunResult | null = null;

  constructor(
    watcher: WatcherPort,
    targets: readonly WatchTarget[],
    alertService: DurableAlertServicePort,
    options: DurableScheduledWatcherOptions,
  ) {
    if (targets.length === 0) {
      throw new Error(
        "At least one watch target is required.",
      );
    }

    if (
      !Number.isSafeInteger(options.intervalMs) ||
      options.intervalMs <= 0
    ) {
      throw new Error(
        "intervalMs must be a positive safe integer.",
      );
    }

    this.watcher = watcher;
    this.targets = [...targets];
    this.alertService = alertService;

    const schedulerOptions = {
      intervalMs: options.intervalMs,
      ...(options.runImmediately !== undefined
        ? { runImmediately: options.runImmediately }
        : {}),
      ...(options.onSchedulerError !== undefined
        ? { onError: options.onSchedulerError }
        : {}),
    };

    this.scheduler = new WatcherScheduler(
      () => this.executeCycle(),
      schedulerOptions,
    );
  }

  /**
   * Current scheduler and monitoring status.
   */
  get status() {
    return {
      scheduler: this.scheduler.status,
      lastRunResult: this.lastRunResult,
      targetCount: this.targets.length,
    };
  }

  /**
   * Initialize persistent delivery storage.
   *
   * Safe to call more than once, including concurrently.
   */
  async initialize(): Promise<void> {
    if (this.initialized) {
      return;
    }

    if (this.initialization !== null) {
      await this.initialization;
      return;
    }

    const initialization = this.alertService.initialize().then(() => {
      this.initialized = true;
    });

    this.initialization = initialization;

    try {
      await initialization;
    } finally {
      if (this.initialization === initialization) {
        this.initialization = null;
      }
    }
  }

  /**
   * Start recurring monitoring.
   *
   * initialize() must be called first.
   */
  start(): void {
    this.assertInitialized();
    this.scheduler.start();
  }

  /**
   * Stop scheduled monitoring and wait for an active cycle.
   */
  async stop(): Promise<void> {
    await this.scheduler.stop();
  }

  /**
   * Execute one monitoring cycle immediately.
   *
   * The scheduler handles execution errors through onSchedulerError.
   * In case of failure, this method returns null.
   */
  async runNow(): Promise<DurableScheduledWatcherRunResult | null> {
    this.assertInitialized();

    await this.scheduler.runNow();

    return this.lastRunResult;
  }

  /**
   * Run monitoring, persist new alerts, then process pending deliveries.
   */
  private async executeCycle(): Promise<DurableScheduledWatcherRunResult> {
    this.lastRunResult = null;

    // Step 1: Check all configured claimable balances.
    const cycle = await this.watcher.runCycle([...this.targets]);

    // Step 2: Persist newly generated alerts before delivery.
    if (cycle.alerts.length > 0) {
      await this.alertService.enqueueMany(cycle.alerts);
    }

    // Step 3: Process all alerts whose retry time has arrived.
    // This also processes alerts left pending by previous cycles.
    const delivery = await this.alertService.processPending();

    const result: DurableScheduledWatcherRunResult = {
      cycle,
      delivery,
    };

    this.lastRunResult = result;

    return result;
  }

  private assertInitialized(): void {
    if (!this.initialized) {
      throw new Error(
        "DurableScheduledWatcherService must be initialized before it is started or run.",
      );
    }
  }
}
