
import {
  mkdir,
  readFile,
  rename,
  writeFile,
} from "node:fs/promises";
import { randomUUID } from "node:crypto";
import * as path from "node:path";

import type { WatchTarget } from "./types.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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
    throw new Error("Target label must be a string of at most 100 characters.");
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
    throw new Error("Alert threshold must be a non-negative integer.");
  }

  return {
    balanceId: value.balanceId.trim(),
    ...(typeof value.label === "string" ? { label: value.label.trim() } : {}),
    ...(typeof value.createdAt === "string" ? { createdAt: value.createdAt } : {}),
    ...(typeof value.alertBeforeSeconds === "number"
      ? { alertBeforeSeconds: value.alertBeforeSeconds }
      : {}),
  };
}

function validateTargets(value: unknown): WatchTarget[] {
  if (!Array.isArray(value)) {
    throw new Error("Watch target storage must contain an array.");
  }

  const targets = value.map(validateTarget);
  const ids = new Set<string>();

  for (const target of targets) {
    if (ids.has(target.balanceId)) {
      throw new Error(`Duplicate watch target: ${target.balanceId}`);
    }

    ids.add(target.balanceId);
  }

  return targets;
}

export class FileWatchTargetStore {
  private targets: WatchTarget[] = [];
  private initialized = false;
  private lock: Promise<void> = Promise.resolve();

  constructor(private readonly filePath: string) {}

  private async exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const previous = this.lock;
    let release!: () => void;

    this.lock = new Promise<void>((resolve) => {
      release = resolve;
    });

    await previous;

    try {
      return await operation();
    } finally {
      release();
    }
  }

  async initialize(initialTargets: readonly WatchTarget[]): Promise<void> {
    await this.exclusive(async () => {
      if (this.initialized) return;

      let content: string;

      try {
        content = await readFile(this.filePath, "utf8");
      } catch (error: unknown) {
        if (
          isRecord(error) &&
          error.code === "ENOENT"
        ) {
          this.targets = validateTargets([...initialTargets]);
          await this.persist();
          this.initialized = true;
          return;
        }

        throw error;
      }

      let parsed: unknown;

      try {
        parsed = JSON.parse(content);
      } catch {
        throw new Error("Watch target file contains invalid JSON.");
      }

      this.targets = validateTargets(parsed);
      this.initialized = true;
    });
  }

  async getAll(): Promise<WatchTarget[]> {
    this.assertInitialized();
    return this.targets.map((target) => ({ ...target }));
  }

  async add(targetInput: unknown): Promise<WatchTarget[]> {
    return this.exclusive(async () => {
      this.assertInitialized();

      const target = validateTarget(targetInput);

      if (this.targets.some((item) => item.balanceId === target.balanceId)) {
        throw new Error(`Watch target already exists: ${target.balanceId}`);
      }

      const next = validateTargets([...this.targets, target]);

      await this.persist(next);
      this.targets = next;

      return this.targets.map((item) => ({ ...item }));
    });
  }

  async remove(balanceId: string): Promise<WatchTarget[]> {
    return this.exclusive(async () => {
      this.assertInitialized();

      const next = this.targets.filter(
        (target) => target.balanceId !== balanceId,
      );

      if (next.length === this.targets.length) {
        throw new Error(`Watch target not found: ${balanceId}`);
      }

      if (next.length === 0) {
        throw new Error("At least one watch target must remain configured.");
      }

      await this.persist(next);
      this.targets = next;

      return this.targets.map((item) => ({ ...item }));
    });
  }

  private assertInitialized(): void {
    if (!this.initialized) {
      throw new Error("Watch target store has not been initialized.");
    }
  }

  private async persist(
    targets: readonly WatchTarget[] = this.targets,
  ): Promise<void> {
    const resolvedPath = path.resolve(this.filePath);
    const directory = path.dirname(resolvedPath);

    await mkdir(directory, { recursive: true });

    const temporaryPath = `${resolvedPath}.${randomUUID()}.tmp`;

    await writeFile(
      temporaryPath,
      JSON.stringify(targets, null, 2),
      {
        encoding: "utf8",
        flag: "wx",
      },
    );

    await rename(temporaryPath, resolvedPath);
  }
}
