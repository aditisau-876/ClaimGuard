
import {
  mkdtemp,
  readFile,
  rm,
  stat,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";

import { acquireProcessLock } from "./process-lock.js";

describe("acquireProcessLock", () => {
  let directory: string;
  let lockPath: string;

  beforeEach(async () => {
    directory = await mkdtemp(
      join(tmpdir(), "claimguard-process-lock-"),
    );

    lockPath = join(directory, "watcher.operator.lock");
  });

  afterEach(async () => {
    await rm(directory, {
      recursive: true,
      force: true,
    });
  });

  it("creates a lock file with process metadata", async () => {
    const lock = await acquireProcessLock(lockPath);

    try {
      const content = await readFile(lockPath, "utf8");
      const metadata = JSON.parse(content) as {
        version: number;
        pid: number;
        ownerToken: string;
        acquiredAt: string;
      };

      expect(metadata.version).toBe(1);
      expect(metadata.pid).toBe(process.pid);
      expect(metadata.ownerToken).toBe(lock.ownerToken);
      expect(Number.isFinite(Date.parse(metadata.acquiredAt))).toBe(true);
    } finally {
      await lock.release();
    }
  });

  it("rejects a second process lock for the same path", async () => {
    const first = await acquireProcessLock(lockPath);

    try {
      await expect(
        acquireProcessLock(lockPath),
      ).rejects.toThrow(
        "Another ClaimGuard Watcher process may already be running",
      );
    } finally {
      await first.release();
    }
  });

  it("releases the lock so another process can acquire it", async () => {
    const first = await acquireProcessLock(lockPath);

    await first.release();

    const second = await acquireProcessLock(lockPath);

    await expect(stat(lockPath)).resolves.toBeDefined();

    await second.release();
  });

  it("allows release to be called more than once", async () => {
    const lock = await acquireProcessLock(lockPath);

    await lock.release();
    await expect(lock.release()).resolves.toBeUndefined();
  });

  it("does not delete a lock file owned by another token", async () => {
    const lock = await acquireProcessLock(lockPath);

    await lock.release();

    const replacement = await acquireProcessLock(lockPath);

    // Releasing the previous handle again must not remove the new lock.
    await lock.release();

    await expect(readFile(lockPath, "utf8")).resolves.toContain(
      replacement.ownerToken,
    );

    await replacement.release();
  });

  it("rejects an empty lock path", async () => {
    await expect(
      acquireProcessLock(" "),
    ).rejects.toThrow("Process lock path must not be empty.");
  });

  it("creates missing parent directories", async () => {
    const nestedPath = join(
      directory,
      "nested",
      "runtime",
      "watcher.lock",
    );

    const lock = await acquireProcessLock(nestedPath);

    try {
      await expect(stat(nestedPath)).resolves.toBeDefined();
    } finally {
      await lock.release();
    }
  });
});
