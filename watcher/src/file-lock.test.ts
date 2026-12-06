
import {
  mkdtemp,
  readFile,
  rm,
  writeFile,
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

import {
  FileLockTimeoutError,
  withExclusiveFileLock,
} from "./file-lock.js";

describe("withExclusiveFileLock", () => {
  let directory: string;
  let targetPath: string;

  beforeEach(async () => {
    directory = await mkdtemp(
      join(tmpdir(), "claimguard-file-lock-"),
    );

    targetPath = join(directory, "queue.json");
  });

  afterEach(async () => {
    await rm(directory, {
      recursive: true,
      force: true,
    });
  });

  it("executes work while holding the lock", async () => {
    const result = await withExclusiveFileLock(
      targetPath,
      async () => "completed",
    );

    expect(result).toBe("completed");
  });

  it("serializes concurrent operations", async () => {
    const order: string[] = [];
    let active = 0;
    let maximumActive = 0;

    const task = (name: string) =>
      withExclusiveFileLock(
        targetPath,
        async () => {
          active += 1;
          maximumActive = Math.max(maximumActive, active);

          order.push(`${name}-start`);

          await new Promise((resolve) =>
            setTimeout(resolve, 40),
          );

          order.push(`${name}-end`);
          active -= 1;
        },
        {
          timeoutMs: 2_000,
          retryIntervalMs: 5,
        },
      );

    await Promise.all([task("first"), task("second")]);

    expect(maximumActive).toBe(1);
    expect(order).toHaveLength(4);

    const firstName = order[0]?.replace("-start", "");
    const secondName = order[2]?.replace("-start", "");

    expect(order[1]).toBe(`${firstName}-end`);
    expect(order[3]).toBe(`${secondName}-end`);
  });

  it("times out when another process holds the lock", async () => {
    const lockPath = `${targetPath}.lock`;

    await writeFile(lockPath, "held-by-another-process", "utf8");

    await expect(
      withExclusiveFileLock(
        targetPath,
        async () => "should-not-run",
        {
          timeoutMs: 30,
          retryIntervalMs: 5,
        },
      ),
    ).rejects.toBeInstanceOf(FileLockTimeoutError);

    await expect(readFile(lockPath, "utf8")).resolves.toBe(
      "held-by-another-process",
    );
  });

  it("releases the lock after successful work", async () => {
    await withExclusiveFileLock(
      targetPath,
      async () => undefined,
    );

    const result = await withExclusiveFileLock(
      targetPath,
      async () => "second-operation",
    );

    expect(result).toBe("second-operation");
  });

  it("releases the lock when work throws", async () => {
    await expect(
      withExclusiveFileLock(targetPath, async () => {
        throw new Error("operation failed");
      }),
    ).rejects.toThrow("operation failed");

    const result = await withExclusiveFileLock(
      targetPath,
      async () => "recovered",
    );

    expect(result).toBe("recovered");
  });

  it("rejects an empty target path", async () => {
    await expect(
      withExclusiveFileLock(" ", async () => undefined),
    ).rejects.toThrow("File lock target path must not be empty.");
  });

  it("rejects an invalid timeout", async () => {
    await expect(
      withExclusiveFileLock(
        targetPath,
        async () => undefined,
        { timeoutMs: -1 },
      ),
    ).rejects.toThrow("timeoutMs must be a non-negative integer");
  });
});
