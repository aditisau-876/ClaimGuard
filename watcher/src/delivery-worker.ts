
import type { AlertSink } from "./alert-dispatcher.js";
import { FileDeliveryQueue } from "./delivery-queue.js";
import type { DeliveryQueueItem } from "./delivery-queue-types.js";
import type { WatchAlert } from "./types.js";

export interface DeliveryWorkerOptions {
  maxDeliveryCycles: number;
  baseDelayMs: number;
  maxDelayMs: number;
}

export interface DeliveryWorkerReport {
  inspected: number;
  delivered: number;
  rescheduled: number;
  dead: number;
  failures: Array<{
    deliveryId: string;
    error: string;
  }>;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class DurableDeliveryWorker {
  private readonly maxDeliveryCycles: number;
  private readonly baseDelayMs: number;
  private readonly maxDelayMs: number;
  private activeRun: Promise<DeliveryWorkerReport> | null = null;

  constructor(
    private readonly queue: FileDeliveryQueue,
    private readonly sink: AlertSink,
    options: DeliveryWorkerOptions,
  ) {
    if (
      !Number.isSafeInteger(options.maxDeliveryCycles) ||
      options.maxDeliveryCycles < 1
    ) {
      throw new Error("maxDeliveryCycles must be a positive safe integer.");
    }

    if (
      !Number.isSafeInteger(options.baseDelayMs) ||
      options.baseDelayMs < 0
    ) {
      throw new Error("baseDelayMs must be a non-negative safe integer.");
    }

    if (
      !Number.isSafeInteger(options.maxDelayMs) ||
      options.maxDelayMs < options.baseDelayMs
    ) {
      throw new Error(
        "maxDelayMs must be a safe integer greater than or equal to baseDelayMs.",
      );
    }

    this.maxDeliveryCycles = options.maxDeliveryCycles;
    this.baseDelayMs = options.baseDelayMs;
    this.maxDelayMs = options.maxDelayMs;
  }

  async enqueue(alert: WatchAlert): Promise<DeliveryQueueItem> {
    return this.queue.enqueue({ alert });
  }

  async enqueueMany(
    alerts: readonly WatchAlert[],
  ): Promise<DeliveryQueueItem[]> {
    const items: DeliveryQueueItem[] = [];

    for (const alert of alerts) {
      items.push(await this.queue.enqueue({ alert }));
    }

    return items;
  }

  processPending(now: Date = new Date()): Promise<DeliveryWorkerReport> {
    if (this.activeRun !== null) {
      return this.activeRun;
    }

    // Clear activeRun as part of the returned promise itself.
    // This guarantees cleanup completes before awaiting callers resume.
    let execution!: Promise<DeliveryWorkerReport>;

    execution = this.drain(now).finally(() => {
      if (this.activeRun === execution) {
        this.activeRun = null;
      }
    });

    this.activeRun = execution;

    return execution;
  }

  private async drain(now: Date): Promise<DeliveryWorkerReport> {
    const pending = await this.queue.getPending(now);

    const report: DeliveryWorkerReport = {
      inspected: pending.length,
      delivered: 0,
      rescheduled: 0,
      dead: 0,
      failures: [],
    };

    for (const item of pending) {
      try {
        await this.sink.deliver(item.alert);
        await this.queue.markDelivered(item.id);
        report.delivered += 1;
      } catch (error: unknown) {
        const nextAttemptNumber = item.attempts + 1;
        const isDead = nextAttemptNumber >= this.maxDeliveryCycles;

        const nextAttemptAt = isDead
          ? null
          : new Date(
              now.getTime() +
                this.calculateDelay(nextAttemptNumber),
            );

        await this.queue.markFailed(
          item.id,
          error,
          nextAttemptAt,
        );

        if (isDead) {
          report.dead += 1;
        } else {
          report.rescheduled += 1;
        }

        report.failures.push({
          deliveryId: item.id,
          error: errorMessage(error),
        });
      }
    }

    return report;
  }

  private calculateDelay(failedCycles: number): number {
    const exponent = Math.min(failedCycles - 1, 52);
    const delay = this.baseDelayMs * 2 ** exponent;

    return Math.min(this.maxDelayMs, delay);
  }
}
