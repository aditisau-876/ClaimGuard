
import { randomUUID } from "node:crypto";
import { open, readFile, unlink } from "node:fs/promises";

export interface ScannerFileLockOptions {
  timeoutMs?: number;
  retryIntervalMs?: number;
}

export class ScannerFileLockTimeoutError extends Error {
  constructor(lockPath: string) {
    super(`Timed out waiting for scanner file lock: ${lockPath}`);
    this.name = "ScannerFileLockTimeoutError";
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
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

export async function withScannerFileLock<T>(
  targetPath: string,
  work: () => Promise<T>,
  options: ScannerFileLockOptions = {},
): Promise<T> {
  if (
    typeof targetPath !== "string" ||
    targetPath.trim().length === 0
  ) {
    throw new Error("Scanner lock target path must not be empty.");
  }

  const timeoutMs = options.timeoutMs ?? 15_000;
  const retryIntervalMs = options.retryIntervalMs ?? 50;

  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 0) {
    throw new Error(
      "Scanner lock timeout must be a non-negative integer.",
    );
  }

  if (
    !Number.isSafeInteger(retryIntervalMs) ||
    retryIntervalMs < 1
  ) {
    throw new Error(
      "Scanner lock retry interval must be a positive integer.",
    );
  }

  const lockPath = `${targetPath}.lock`;
  const ownerToken = randomUUID();
  const startedAt = Date.now();

  let handle: Awaited<ReturnType<typeof open>> | undefined;

  // Acquire the lock without overwriting an existing lock.
  while (!handle) {
    try {
      handle = await open(lockPath, "wx", 0o600);
    } catch (error: unknown) {
      if (!isAlreadyExistsError(error)) {
        throw error;
      }

      if (Date.now() - startedAt >= timeoutMs) {
        throw new ScannerFileLockTimeoutError(lockPath);
      }

      await sleep(retryIntervalMs);
    }
  }

  // Record ownership so another process's lock is never removed.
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
    await handle.close().catch(() => undefined);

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
    } catch (error: unknown) {
      const isNotFound =
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "ENOENT";

      if (!isNotFound && workError === undefined) {
        throw error;
      }
    }
  }
}
