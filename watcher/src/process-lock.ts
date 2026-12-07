
import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, unlink } from "node:fs/promises";
import { dirname } from "node:path";

export interface ProcessLock {
  readonly lockPath: string;
  readonly ownerToken: string;
  release(): Promise<void>;
}

interface ProcessLockMetadata {
  version: 1;
  pid: number;
  ownerToken: string;
  acquiredAt: string;
}

function isAlreadyExistsError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "EEXIST"
  );
}

export async function acquireProcessLock(
  lockPath: string,
): Promise<ProcessLock> {
  if (lockPath.trim().length === 0) {
    throw new Error("Process lock path must not be empty.");
  }

  await mkdir(dirname(lockPath), { recursive: true });

  const ownerToken = randomUUID();

  let handle: Awaited<ReturnType<typeof open>>;

  try {
    handle = await open(lockPath, "wx", 0o600);
  } catch (error: unknown) {
    if (isAlreadyExistsError(error)) {
      let existingOwner = "unknown";

      try {
        const content = await readFile(lockPath, "utf8");
        const parsed: unknown = JSON.parse(content);

        if (
          typeof parsed === "object" &&
          parsed !== null &&
          "pid" in parsed &&
          typeof parsed.pid === "number"
        ) {
          existingOwner = `PID ${parsed.pid}`;
        }
      } catch {
        existingOwner = "unknown or unreadable";
      }

      throw new Error(
        `Another ClaimGuard Watcher process may already be running ` +
        `(${existingOwner}). Lock file: ${lockPath}. ` +
        "Do not delete the lock file until you have verified that no " +
        "Watcher process is using it.",
      );
    }

    throw error;
  }

  const metadata: ProcessLockMetadata = {
    version: 1,
    pid: process.pid,
    ownerToken,
    acquiredAt: new Date().toISOString(),
  };

  try {
    await handle.writeFile(JSON.stringify(metadata, null, 2), "utf8");
    await handle.sync();
  } catch (error: unknown) {
    await handle.close().catch(() => undefined);
    await unlink(lockPath).catch(() => undefined);
    throw error;
  }

  let released = false;

  return {
    lockPath,
    ownerToken,

    async release(): Promise<void> {
      if (released) return;

      released = true;

      try {
        await handle.close();
      } finally {
        try {
          const content = await readFile(lockPath, "utf8");
          const current: unknown = JSON.parse(content);

          if (
            typeof current === "object" &&
            current !== null &&
            "ownerToken" in current &&
            current.ownerToken === ownerToken
          ) {
            await unlink(lockPath);
          }
        } catch (error: unknown) {
          if (
            typeof error === "object" &&
            error !== null &&
            "code" in error &&
            error.code !== "ENOENT"
          ) {
            throw error;
          }
        }
      }
    },
  };
}
