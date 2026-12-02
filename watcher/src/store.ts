
import {
  mkdir,
  readFile,
  rename,
  writeFile,
} from "node:fs/promises";

import { randomUUID } from "node:crypto";
import * as path from "node:path";

import type {
  WatcherSnapshot,
  WatcherStore,
} from "./types.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isValidSnapshot(
  value: unknown,
): value is WatcherSnapshot {
  if (!isRecord(value)) {
    return false;
  }

  return (
    value.version === 1 &&
    typeof value.updatedAt === "string" &&
    Array.isArray(value.states) &&
    Array.isArray(value.alerts) &&
    Array.isArray(value.emittedAlertKeys) &&
    value.states.every(isRecord) &&
    value.alerts.every(isRecord) &&
    value.emittedAlertKeys.every(
      (key) => typeof key === "string",
    )
  );
}

export function createEmptyWatcherSnapshot(): WatcherSnapshot {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    states: [],
    alerts: [],
    emittedAlertKeys: [],
  };
}

export class FileWatcherStore implements WatcherStore {
  constructor(private readonly filePath: string) {}

  async load(): Promise<WatcherSnapshot | null> {
    let content: string;

    try {
      content = await readFile(this.filePath, "utf8");
    } catch (error: unknown) {
      if (
        isRecord(error) &&
        error.code === "ENOENT"
      ) {
        return null;
      }

      throw error;
    }

    let parsed: unknown;

    try {
      parsed = JSON.parse(content);
    } catch {
      throw new Error(
        "Watcher snapshot contains invalid JSON.",
      );
    }

    if (!isValidSnapshot(parsed)) {
      throw new Error(
        "Watcher snapshot has an unsupported or invalid format.",
      );
    }

    return parsed;
  }

  async save(snapshot: WatcherSnapshot): Promise<void> {
    const resolvedPath = path.resolve(this.filePath);
    const directory = path.dirname(resolvedPath);

    await mkdir(directory, { recursive: true });

    const temporaryPath =
      `${resolvedPath}.${randomUUID()}.tmp`;

    await writeFile(
      temporaryPath,
      JSON.stringify(snapshot, null, 2),
      {
        encoding: "utf8",
        flag: "wx",
      },
    );

    await rename(temporaryPath, resolvedPath);
  }
}
