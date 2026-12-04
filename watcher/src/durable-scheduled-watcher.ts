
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

type WatcherPort = Pick<ClaimableBalanceWatcher, "runCycle">;

function validateTargets(targets: readonly WatchTarget[]): WatchTarget[] {
  if (!Array.isArray(targets) || targets.length === 0) {
    throw new Error("At least one watch target is required.");
  }

  const seen = new Set<string>();

  return targets.map((target) => {
    if (
      typeof target.balanceId !== "string" ||
      !target.balanceId.trim()
    ) {
      throw new Error("Every watch target requires a balance ID.");
    }

    const balanceId = target.balanceId.trim();

    if (seen.has(balanceId)) {
      throw new Error(`Duplicate watch target: ${balanceId}`);
    }

    seen.add(balanceId);

    if (
      target.createdAt !== undefined &&
      !Number.isFinite(Date.parse(target.createdAt))
    ) {
      throw new Error(`Invalid createdAt timestamp for ${balanceId}.`);
    }

    if (
      target.alertBeforeSeconds !== undefined &&
      (
        !Number.isSafeInteger(target.alertBeforeSeconds) ||
        target.alertBeforeSeconds < 0
      )
    ) {
      throw new Error(
        `alertBeforeSeconds must be a non-negative integer for ${balanceId}.`,
      );
    }

    return {
      balanceId,
      ...(target.label !== undefined ? { label: target.label } : {}),
      ...(target.createdAt !== undefined
        ? { createdAt: target.createdAt }
        : {}),
      ...(target.alertBeforeSeconds !== undefined
        ? { alertBeforeSeconds: target.alertBeforeSeconds }
        : {}),
    };
  });
}

export class DurableScheduledWatcherService {
  private readonly scheduler: WatcherScheduler;
  private readonly watcher: WatcherPort;
  private targets: WatchTarget[];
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
    if (
      !Number.isSafeInteger(options.intervalMs) ||
      options.intervalMs <= 0
    ) {
      throw new Error("intervalMs must be a positive safe integer.");
    }

    this.watcher = watcher;
    this.targets = validateTargets(targets);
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

  get status() {
    return {
      scheduler: this.scheduler.status,
      lastRunResult: this.lastRunResult,
      targetCount: this.targets.length,
    };
  }

  getTargets(): WatchTarget[] {
    return this.targets.map((target) => ({ ...target }));
  }

  replaceTargets(targets: readonly WatchTarget[]): void {
    this.targets = validateTargets(targets);
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;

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

  start(): void {
    this.assertInitialized();
    this.scheduler.start();
  }

  async stop(): Promise<void> {
    await this.scheduler.stop();
  }

  async runNow(): Promise<DurableScheduledWatcherRunResult | null> {
    this.assertInitialized();
    await this.scheduler.runNow();
    return this.lastRunResult;
  }

  private async executeCycle(): Promise<DurableScheduledWatcherRunResult> {
    this.lastRunResult = null;

    const cycle = await this.watcher.runCycle(this.getTargets());

    if (cycle.alerts.length > 0) {
      await this.alertService.enqueueMany(cycle.alerts);
    }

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
