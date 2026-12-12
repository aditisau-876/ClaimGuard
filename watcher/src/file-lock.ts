import { randomUUID } from "node:crypto";
import { open, readFile, unlink } from "node:fs/promises";

export interface FileLockOptions {
  timeoutMs?: number;
  retryIntervalMs?: number;
}

export class FileLockTimeoutError extends Error {
  constructor(lockPath: string) {
    super(`Timed out waiting for file lock: ${lockPath}`);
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

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/**
 * Runs work while holding an exclusive cross-process lock for targetPath.
 * The lock is created with wx so only one process can own it at a time.
 */
export async function withExclusiveFileLock<T>(
  targetPath: string,
  work: () => Promise<T>,
  options: FileLockOptions = {},
): Promise<T> {
  if (typeof targetPath !== "string" || targetPath.trim() === "") {
    throw new Error("File lock target path must not be empty.");
  }

  const timeoutMs = options.timeoutMs ?? 15_000;
  const retryIntervalMs = options.retryIntervalMs ?? 50;

  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 0) {
    throw new Error("timeoutMs must be a non-negative integer");
  }

  if (!Number.isSafeInteger(retryIntervalMs) || retryIntervalMs < 1) {
    throw new Error("retryIntervalMs must be a positive integer");
  }

  const lockPath = `${targetPath}.lock`;
  const ownerToken = randomUUID();
  const startedAt = Date.now();
  let handle: Awaited<ReturnType<typeof open>> | undefined;

  while (handle === undefined) {
    try {
      handle = await open(lockPath, "wx", 0o600);
    } catch (error: unknown) {
      if (!isAlreadyExistsError(error)) {
        throw error;
      }

      if (Date.now() - startedAt >= timeoutMs) {
        throw new FileLockTimeoutError(lockPath);
      }

      await sleep(Math.min(retryIntervalMs, Math.max(1, timeoutMs - (Date.now() - startedAt))));
    }
  }

  try {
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
    await handle.close().catch(() => undefined);
    await unlink(lockPath).catch(() => undefined);
    throw error;
  }

  let workError: unknown;
  try {
    return await work();
  } catch (error: unknown) {
    workError = error;
    throw error;
  } finally {
    await handle.close();

    try {
      const contents = await readFile(lockPath, "utf8");
      const metadata: unknown = JSON.parse(contents);
      if (
        typeof metadata === "object" &&
        metadata !== null &&
        "ownerToken" in metadata &&
        metadata.ownerToken === ownerToken
      ) {
        await unlink(lockPath);
      }
    } catch (cleanupError: unknown) {
      const isMissing =
        typeof cleanupError === "object" &&
        cleanupError !== null &&
        "code" in cleanupError &&
        cleanupError.code === "ENOENT";
      if (!isMissing && workError === undefined) {
        throw cleanupError;
      }
    }
  }
}
