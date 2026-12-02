
import type { WatchAlert } from "./types.js";
import {
  DurableDeliveryWorker,
  type DeliveryWorkerReport,
  type DeliveryWorkerOptions,
} from "./delivery-worker.js";
import type { AlertSink } from "./alert-dispatcher.js";
import { FileDeliveryQueue } from "./delivery-queue.js";

export interface DurableAlertServiceOptions extends DeliveryWorkerOptions {
  queueFilePath: string;
}

export class DurableAlertService {
  private readonly queue: FileDeliveryQueue;
  private readonly worker: DurableDeliveryWorker;
  private initialized = false;

  constructor(
    sink: AlertSink,
    options: DurableAlertServiceOptions,
  ) {
    this.queue = new FileDeliveryQueue({
      filePath: options.queueFilePath,
    });

    this.worker = new DurableDeliveryWorker(
      this.queue,
      sink,
      {
        maxDeliveryCycles: options.maxDeliveryCycles,
        baseDelayMs: options.baseDelayMs,
        maxDelayMs: options.maxDelayMs,
      },
    );
  }

  async initialize(): Promise<void> {
    await this.queue.initialize();
    this.initialized = true;
  }

  async enqueue(alert: WatchAlert): Promise<void> {
    this.ensureInitialized();
    await this.worker.enqueue(alert);
  }

  async enqueueMany(alerts: readonly WatchAlert[]): Promise<number> {
    this.ensureInitialized();
    const items = await this.worker.enqueueMany(alerts);
    return items.length;
  }

  async enqueueAndProcess(
    alerts: readonly WatchAlert[],
  ): Promise<DeliveryWorkerReport> {
    this.ensureInitialized();
    await this.worker.enqueueMany(alerts);
    return this.worker.processPending();
  }

  async processPending(
    now?: Date,
  ): Promise<DeliveryWorkerReport> {
    this.ensureInitialized();

    return now === undefined
      ? this.worker.processPending()
      : this.worker.processPending(now);
  }

  async getQueueItems() {
    this.ensureInitialized();
    return this.queue.getAll();
  }

  private ensureInitialized(): void {
    if (!this.initialized) {
      throw new Error("Durable alert service has not been initialized.");
    }
  }
}
