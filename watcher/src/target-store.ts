
import { mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";

import { atomicWriteTextFile } from "./atomic-file.js";
import { withExclusiveFileLock } from "./file-lock.js";

import type { WatchTarget } from "./types.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function validateTarget(value: unknown): WatchTarget {
  if (!isRecord(value)) {
    throw new Error("Watch target must be an object.");
  }

  if (
    typeof value.balanceId !== "string" ||
    value.balanceId.trim().length === 0 ||
    value.balanceId.length > 128
  ) {
    throw new Error("A valid claimable balance ID is required.");
  }

  if (
    value.label !== undefined &&
    (typeof value.label !== "string" || value.label.length > 100)
  ) {
    throw new Error(
      "Target label must be a string of at most 100 characters.",
    );
  }

  if (
    value.createdAt !== undefined &&
    (
      typeof value.createdAt !== "string" ||
      !Number.isFinite(Date.parse(value.createdAt))
    )
  ) {
    throw new Error("Target creation timestamp is invalid.");
  }

  if (
    value.alertBeforeSeconds !== undefined &&
    (
      typeof value.alertBeforeSeconds !== "number" ||
      !Number.isSafeInteger(value.alertBeforeSeconds) ||
      value.alertBeforeSeconds < 0
    )
  ) {
    throw new Error(
      "Alert threshold must be a non-negative integer.",
    );
  }

  return {
    balanceId: value.balanceId.trim(),
    ...(typeof value.label === "string"
      ? { label: value.label.trim() }
      : {}),
    ...(typeof value.createdAt === "string"
      ? { createdAt: value.createdAt }
      : {}),
    ...(typeof value.alertBeforeSeconds === "number"
      ? { alertBeforeSeconds: value.alertBeforeSeconds }
      : {}),
  };
}

function validateTargets(value: unknown): WatchTarget[] {
  if (!Array.isArray(value)) {
    throw new Error(
      "Watch target storage must contain an array.",
    );
  }

  const targets = value.map(validateTarget);
  const ids = new Set<string>();

  for (const target of targets) {
    if (ids.has(target.balanceId)) {
      throw new Error(
        `Duplicate watch target: ${target.balanceId}`,
      );
    }

    ids.add(target.balanceId);
  }

  return targets;
}

function cloneTargets(
  targets: readonly WatchTarget[],
): WatchTarget[] {
  return targets.map((target) => ({ ...target }));
}

function isNotFoundError(error: unknown): boolean {
  return isRecord(error) && error.code === "ENOENT";
}

export class FileWatchTargetStore {
  private targets: WatchTarget[] = [];
  private initialized = false;
  private operation: Promise<void> = Promise.resolve();

  constructor(private readonly filePath: string) {
    if (filePath.trim().length === 0) {
      throw new Error(
        "Watch target file path must not be empty.",
      );
    }
  }

  async initialize(
    initialTargets: readonly WatchTarget[],
  ): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });

    await this.withLock(async () => {
      if (this.initialized) {
        return;
      }

      let content: string;

      try {
        content = await readFile(this.filePath, "utf8");
      } catch (error: unknown) {
        if (!isNotFoundError(error)) {
          throw error;
        }

        const initial = validateTargets([...initialTargets]);

        await this.persist(initial);

        this.targets = initial;
        this.initialized = true;
        return;
      }

      let parsed: unknown;

      try {
        parsed = JSON.parse(content);
      } catch {
        throw new Error(
          "Watch target file contains invalid JSON. " +
            "The existing file was preserved.",
        );
      }

      this.targets = validateTargets(parsed);
      this.initialized = true;
    }, false);
  }

  async getAll(): Promise<WatchTarget[]> {
    return this.withLock(async () => {
      this.assertInitialized();

      return cloneTargets(this.targets);
    });
  }

  async add(targetInput: unknown): Promise<WatchTarget[]> {
    return this.withLock(async () => {
      this.assertInitialized();

      const target = validateTarget(targetInput);

      if (
        this.targets.some(
          (item) => item.balanceId === target.balanceId,
        )
      ) {
        throw new Error(
          `Watch target already exists: ${target.balanceId}`,
        );
      }

      const next = validateTargets([
        ...this.targets,
        target,
      ]);

      await this.persist(next);

      this.targets = next;

      return cloneTargets(this.targets);
    });
  }

  async remove(balanceId: string): Promise<WatchTarget[]> {
    return this.withLock(async () => {
      this.assertInitialized();

      if (
        typeof balanceId !== "string" ||
        balanceId.trim().length === 0
      ) {
        throw new Error("A valid balance ID is required.");
      }

      const next = this.targets.filter(
        (target) => target.balanceId !== balanceId,
      );

      if (next.length === this.targets.length) {
        throw new Error(
          `Watch target not found: ${balanceId}`,
        );
      }

      if (next.length === 0) {
        throw new Error(
          "At least one watch target must remain configured.",
        );
      }

      await this.persist(next);

      this.targets = next;

      return cloneTargets(this.targets);
    });
  }

  private assertInitialized(): void {
    if (!this.initialized) {
      throw new Error(
        "Watch target store has not been initialized.",
      );
    }
  }

  private async refresh(): Promise<void> {
    let content: string;

    try {
      content = await readFile(this.filePath, "utf8");
    } catch (error: unknown) {
      if (isNotFoundError(error)) {
        throw new Error(
          "Watch target file disappeared after initialization. " +
            "The existing in-memory targets were not reset.",
        );
      }

      throw error;
    }

    let parsed: unknown;

    try {
      parsed = JSON.parse(content);
    } catch {
      throw new Error(
        "Watch target file contains invalid JSON. " +
          "The existing file was preserved.",
      );
    }

    this.targets = validateTargets(parsed);
  }

  private async persist(
    targets: readonly WatchTarget[],
  ): Promise<void> {
    await atomicWriteTextFile(
      this.filePath,
      JSON.stringify(targets, null, 2),
      { createDirectory: true },
    );
  }

  private async withLock<T>(
    work: () => Promise<T>,
    refresh = true,
  ): Promise<T> {
    const previous = this.operation;

    let release!: () => void;

    this.operation = new Promise<void>((resolve) => {
      release = resolve;
    });

    await previous;

    try {
      return await withExclusiveFileLock(
        this.filePath,
        async () => {
          if (this.initialized && refresh) {
            await this.refresh();
          }

          return work();
        },
      );
    } finally {
      release();
    }
  }
}
