
import { randomUUID } from "node:crypto";
import { open, unlink } from "node:fs/promises";

export interface FileLockOptions {
  timeoutMs?: number;
  retryIntervalMs?: number;
}

export class FileLockTimeoutError extends Error {
  constructor(lockPath: string, timeoutMs: number) {
    super(
      `Could not acquire file lock within ${timeoutMs}ms: ${lockPath}. ` +
        "Another process may be using this file, or a previous process " +
        "may have stopped without releasing its lock.",
    );

    this.name = "FileLockTimeoutError";
  }
}

function isAlreadyExistsError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "EEXIST"
  );
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

export async function withExclusiveFileLock<T>(
  targetPath: string,
  work: () => Promise<T>,
  options: FileLockOptions = {},
): Promise<T> {
  if (targetPath.trim().length === 0) {
    throw new Error("File lock target path must not be empty.");
  }

  const timeoutMs = options.timeoutMs ?? 15_000;
  const retryIntervalMs = options.retryIntervalMs ?? 50;

  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 0) {
    throw new Error("File lock timeoutMs must be a non-negative integer.");
  }

  if (
    !Number.isSafeInteger(retryIntervalMs) ||
    retryIntervalMs <= 0
  ) {
    throw new Error(
      "File lock retryIntervalMs must be a positive integer.",
    );
  }

  const lockPath = `${targetPath}.lock`;
  const startedAt = Date.now();
  const ownerToken = randomUUID();

  let handle: Awaited<ReturnType<typeof open>> | undefined;

  while (handle === undefined) {
    try {
      handle = await open(lockPath, "wx", 0o600);

      await handle.writeFile(
        JSON.stringify({
          version: 1,
          pid: process.pid,
          ownerToken,
          acquiredAt: new Date().toISOString(),
        }),
        "utf8",
      );

      await handle.sync();
    } catch (error: unknown) {
      if (handle !== undefined) {
        await handle.close().catch(() => undefined);
        handle = undefined;
        await unlink(lockPath).catch(() => undefined);
      }

      if (!isAlreadyExistsError(error)) {
        throw error;
      }

      if (Date.now() - startedAt >= timeoutMs) {
        throw new FileLockTimeoutError(lockPath, timeoutMs);
      }

      await delay(
        Math.min(
          retryIntervalMs,
          Math.max(1, timeoutMs - (Date.now() - startedAt)),
        ),
      );
    }
  }

  try {
    return await work();
  } finally {
    await handle.close();
    await unlink(lockPath);
  }
}
