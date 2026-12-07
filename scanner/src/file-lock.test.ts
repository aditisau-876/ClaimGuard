
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  ScannerFileLockTimeoutError,
  withScannerFileLock,
} from "./file-lock.js";

describe("withScannerFileLock", () => {
  let directory: string;
  let targetPath: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "claimguard-scanner-lock-"));
    targetPath = join(directory, "results.jsonl");
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("runs the protected operation", async () => {
    const result = await withScannerFileLock(
      targetPath,
      async () => "completed",
    );

    expect(result).toBe("completed");
  });

  it("writes lock ownership metadata", async () => {
    await withScannerFileLock(targetPath, async () => {
      const metadata = JSON.parse(
        await readFile(`${targetPath}.lock`, "utf8"),
      ) as {
        version: number;
        pid: number;
        ownerToken: string;
        acquiredAt: string;
      };

      expect(metadata.version).toBe(1);
      expect(metadata.pid).toBe(process.pid);
      expect(metadata.ownerToken.length).toBeGreaterThan(0);
      expect(Number.isFinite(Date.parse(metadata.acquiredAt))).toBe(true);
    });
  });

  it("removes the lock after successful work", async () => {
    await withScannerFileLock(targetPath, async () => undefined);

    await expect(
      readFile(`${targetPath}.lock`, "utf8"),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("removes the lock when the protected operation fails", async () => {
    await expect(
      withScannerFileLock(targetPath, async () => {
        throw new Error("simulated failure");
      }),
    ).rejects.toThrow("simulated failure");

    await expect(
      readFile(`${targetPath}.lock`, "utf8"),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("waits for another lock holder to finish", async () => {
    let finishFirst!: () => void;

    const firstOperation = new Promise<void>((resolve) => {
      finishFirst = resolve;
    });

    const first = withScannerFileLock(
      targetPath,
      async () => firstOperation,
    );

    // Wait until the first operation has created its lock file.
    for (let attempt = 0; attempt < 100; attempt += 1) {
      try {
        await readFile(`${targetPath}.lock`, "utf8");
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    }

    let secondStarted = false;

    const second = withScannerFileLock(
      targetPath,
      async () => {
        secondStarted = true;
      },
      { timeoutMs: 2_000, retryIntervalMs: 10 },
    );

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(secondStarted).toBe(false);

    finishFirst();

    await first;
    await second;

    expect(secondStarted).toBe(true);
  });

  it("times out when the lock remains occupied", async () => {
    await withScannerFileLock(targetPath, async () => {
      await expect(
        withScannerFileLock(
          targetPath,
          async () => undefined,
          { timeoutMs: 30, retryIntervalMs: 5 },
        ),
      ).rejects.toBeInstanceOf(ScannerFileLockTimeoutError);
    });
  });

  it("rejects invalid lock options", async () => {
    await expect(
      withScannerFileLock(
        targetPath,
        async () => undefined,
        { timeoutMs: -1 },
      ),
    ).rejects.toThrow(
      "Scanner lock timeout must be a non-negative integer.",
    );

    await expect(
      withScannerFileLock(
        targetPath,
        async () => undefined,
        { retryIntervalMs: 0 },
      ),
    ).rejects.toThrow(
      "Scanner lock retry interval must be a positive integer.",
    );
  });

  it("rejects a blank target path", async () => {
    await expect(
      withScannerFileLock(" ", async () => undefined),
    ).rejects.toThrow(
      "Scanner lock target path must not be empty.",
    );
  });
});
