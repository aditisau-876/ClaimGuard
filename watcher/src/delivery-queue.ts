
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
        if (
          isRecord(error) &&
          error.code === "ENOENT"
        ) {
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
      const item: DeliveryQueueItem = {
        id: randomUUID(),
        alert: input.alert,
        status: "pending",
        attempts: 0,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
        nextAttemptAt: (input.nextAttemptAt ?? now).toISOString(),
        lastError: null,
      };

      this.snapshot.items.push(item);
      await this.persist();

      return { ...item };
    });
  }

  async getPending(now: Date = new Date()): Promise<DeliveryQueueItem[]> {
    return this.withLock(async () => {
      this.ensureInitialized();

      const nowMs = now.getTime();

      return this.snapshot.items
        .filter(
          (item) =>
            item.status === "pending" &&
            Date.parse(item.nextAttemptAt) <= nowMs,
        )
        .map((item) => ({ ...item }));
    });
  }

  async getAll(): Promise<DeliveryQueueItem[]> {
    return this.withLock(async () => {
      this.ensureInitialized();
      return this.snapshot.items.map((item) => ({ ...item }));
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
    await this.updateItem(id, (item) => ({
      ...item,
      status: nextAttemptAt === null ? "dead" : "pending",
      attempts: item.attempts + 1,
      updatedAt: new Date().toISOString(),
      nextAttemptAt: (nextAttemptAt ?? new Date()).toISOString(),
      lastError: errorMessage(error),
    }));
  }

  private async updateItem(
    id: string,
    update: (item: DeliveryQueueItem) => DeliveryQueueItem,
  ): Promise<void> {
    await this.withLock(async () => {
      this.ensureInitialized();

      const index = this.snapshot.items.findIndex((item) => item.id === id);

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
