
import { randomUUID } from "node:crypto";
import {
  mkdir,
  readFile,
  rename,
  writeFile,
} from "node:fs/promises";
import { dirname } from "node:path";

import type {
  DeliveryQueueItem,
  DeliveryQueueSnapshot,
  DeliveryQueueStats,
  EnqueueDeliveryInput,
  DeliveryQueueOptions,
} from "./delivery-queue-types.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidDate(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function isQueueItem(value: unknown): value is DeliveryQueueItem {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.id === "string" &&
    value.id.length > 0 &&
    isRecord(value.alert) &&
    (value.status === "pending" ||
      value.status === "delivered" ||
      value.status === "dead") &&
    Number.isSafeInteger(value.attempts) &&
    Number(value.attempts) >= 0 &&
    isValidDate(value.createdAt) &&
    isValidDate(value.updatedAt) &&
    isValidDate(value.nextAttemptAt) &&
    (value.lastError === null || typeof value.lastError === "string")
  );
}

function isQueueSnapshot(value: unknown): value is DeliveryQueueSnapshot {
  return (
    isRecord(value) &&
    value.version === 1 &&
    Array.isArray(value.items) &&
    value.items.every(isQueueItem)
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function cloneItem(item: DeliveryQueueItem): DeliveryQueueItem {
  return {
    ...item,
    alert: { ...item.alert },
  };
}

export class FileDeliveryQueue {
  private readonly filePath: string;
  private readonly temporaryPath: string;

  private snapshot: DeliveryQueueSnapshot = {
    version: 1,
    items: [],
  };

  private initialized = false;
  private operation: Promise<void> = Promise.resolve();

  constructor(options: DeliveryQueueOptions) {
    if (options.filePath.trim().length === 0) {
      throw new Error("Delivery queue filePath must not be empty.");
    }

    this.filePath = options.filePath;
    this.temporaryPath = `${options.filePath}.tmp`;
  }

  async initialize(): Promise<void> {
    await this.withLock(async () => {
      if (this.initialized) {
        return;
      }

      await mkdir(dirname(this.filePath), { recursive: true });

      try {
        const contents = await readFile(this.filePath, "utf8");
        const parsed: unknown = JSON.parse(contents);

        if (!isQueueSnapshot(parsed)) {
          throw new Error("Delivery queue file has an invalid format.");
        }

        this.snapshot = parsed;
      } catch (error: unknown) {
        if (isRecord(error) && error.code === "ENOENT") {
          this.snapshot = { version: 1, items: [] };
          await this.persist();
        } else {
          throw error;
        }
      }

      this.initialized = true;
    });
  }

  async enqueue(input: EnqueueDeliveryInput): Promise<DeliveryQueueItem> {
    return this.withLock(async () => {
      this.ensureInitialized();

      const now = new Date();

      if (
        input.nextAttemptAt !== undefined &&
        Number.isNaN(input.nextAttemptAt.getTime())
      ) {
        throw new Error("nextAttemptAt must be a valid date.");
      }

      const item: DeliveryQueueItem = {
        id: randomUUID(),
        alert: input.alert,
        status: "pending",
        attempts: 0,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
        nextAttemptAt: (
          input.nextAttemptAt ?? now
        ).toISOString(),
        lastError: null,
      };

      this.snapshot.items.push(item);
      await this.persist();

      return cloneItem(item);
    });
  }

  async getPending(now: Date = new Date()): Promise<DeliveryQueueItem[]> {
    return this.withLock(async () => {
      this.ensureInitialized();

      if (Number.isNaN(now.getTime())) {
        throw new Error("Queue query time must be a valid date.");
      }

      const nowMs = now.getTime();

      return this.snapshot.items
        .filter(
          (item) =>
            item.status === "pending" &&
            Date.parse(item.nextAttemptAt) <= nowMs,
        )
        .map(cloneItem);
    });
  }

  async getAll(): Promise<DeliveryQueueItem[]> {
    return this.withLock(async () => {
      this.ensureInitialized();
      return this.snapshot.items.map(cloneItem);
    });
  }

  async getStats(now: Date = new Date()): Promise<DeliveryQueueStats> {
    return this.withLock(async () => {
      this.ensureInitialized();

      if (Number.isNaN(now.getTime())) {
        throw new Error("Queue statistics time must be a valid date.");
      }

      const stats: DeliveryQueueStats = {
        total: this.snapshot.items.length,
        pending: 0,
        ready: 0,
        scheduled: 0,
        delivered: 0,
        dead: 0,
      };

      const nowMs = now.getTime();

      for (const item of this.snapshot.items) {
        if (item.status === "pending") {
          stats.pending += 1;

          if (Date.parse(item.nextAttemptAt) <= nowMs) {
            stats.ready += 1;
          } else {
            stats.scheduled += 1;
          }
        } else if (item.status === "delivered") {
          stats.delivered += 1;
        } else {
          stats.dead += 1;
        }
      }

      return stats;
    });
  }

  async markDelivered(id: string): Promise<void> {
    await this.updateItem(id, (item) => ({
      ...item,
      status: "delivered",
      updatedAt: new Date().toISOString(),
      lastError: null,
    }));
  }

  async markFailed(
    id: string,
    error: unknown,
    nextAttemptAt: Date | null,
  ): Promise<void> {
    if (
      nextAttemptAt !== null &&
      Number.isNaN(nextAttemptAt.getTime())
    ) {
      throw new Error("nextAttemptAt must be a valid date or null.");
    }

    await this.updateItem(id, (item) => ({
      ...item,
      status: nextAttemptAt === null ? "dead" : "pending",
      attempts: item.attempts + 1,
      updatedAt: new Date().toISOString(),
      nextAttemptAt: (nextAttemptAt ?? new Date()).toISOString(),
      lastError: errorMessage(error),
    }));
  }

  /**
   * Manually requeue a dead-letter item.
   *
   * Attempts are reset so the item receives a fresh retry allowance.
   */
  async requeueDead(id: string): Promise<DeliveryQueueItem> {
    return this.withLock(async () => {
      this.ensureInitialized();

      const index = this.snapshot.items.findIndex(
        (item) => item.id === id,
      );

      if (index < 0) {
        throw new Error(`Delivery queue item not found: ${id}`);
      }

      const current = this.snapshot.items[index];

      if (current === undefined) {
        throw new Error(`Delivery queue item not found: ${id}`);
      }

      if (current.status !== "dead") {
        throw new Error(
          `Delivery queue item is not dead: ${id}`,
        );
      }

      const now = new Date();

      const updated: DeliveryQueueItem = {
        ...current,
        status: "pending",
        attempts: 0,
        updatedAt: now.toISOString(),
        nextAttemptAt: now.toISOString(),
        lastError: null,
      };

      this.snapshot.items[index] = updated;
      await this.persist();

      return cloneItem(updated);
    });
  }

  private async updateItem(
    id: string,
    update: (item: DeliveryQueueItem) => DeliveryQueueItem,
  ): Promise<void> {
    await this.withLock(async () => {
      this.ensureInitialized();

      const index = this.snapshot.items.findIndex(
        (item) => item.id === id,
      );

      if (index < 0) {
        throw new Error(`Delivery queue item not found: ${id}`);
      }

      const current = this.snapshot.items[index];

      if (current === undefined) {
        throw new Error(`Delivery queue item not found: ${id}`);
      }

      this.snapshot.items[index] = update(current);
      await this.persist();
    });
  }

  private ensureInitialized(): void {
    if (!this.initialized) {
      throw new Error("Delivery queue has not been initialized.");
    }
  }

  private async persist(): Promise<void> {
    await writeFile(
      this.temporaryPath,
      JSON.stringify(this.snapshot, null, 2),
      "utf8",
    );

    await rename(this.temporaryPath, this.filePath);
  }

  private async withLock<T>(work: () => Promise<T>): Promise<T> {
    const previous = this.operation;

    let release!: () => void;

    this.operation = new Promise<void>((resolve) => {
      release = resolve;
    });

    await previous;

    try {
      return await work();
    } finally {
      release();
    }
  }
}
