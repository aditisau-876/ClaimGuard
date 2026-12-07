
import {
  mkdtemp,
  readFile,
  rm,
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
  ScannerFileLockTimeoutError,
} from "./file-lock.js";

import {
  withScannerRunLock,
} from "./scan-lock.js";

describe("withScannerRunLock", () => {
  let directory: string;
  let checkpointPath: string;

  beforeEach(async () => {
    directory = await mkdtemp(
      join(tmpdir(), "claimguard-scan-run-lock-"),
    );

    checkpointPath = join(directory, "scanner", "checkpoint.json");
  });

  afterEach(async () => {
    await rm(directory, {
      recursive: true,
      force: true,
    });
  });

  it("creates the checkpoint directory before acquiring the lock", async () => {
    let executed = false;

    await withScannerRunLock(
      checkpointPath,
      async () => {
        executed = true;

        const metadata = JSON.parse(
          await readFile(
            `${checkpointPath}.scan.lock`,
            "utf8",
          ),
        ) as {
          version: number;
          pid: number;
          ownerToken: string;
        };

        expect(metadata.version).toBe(1);
        expect(metadata.pid).toBe(process.pid);
        expect(metadata.ownerToken.length).toBeGreaterThan(0);
      },
    );

    expect(executed).toBe(true);
  });

  it("removes the scan lock after successful work", async () => {
    await withScannerRunLock(
      checkpointPath,
      async () => undefined,
    );

    await expect(
      readFile(`${checkpointPath}.scan.lock`, "utf8"),
    ).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("removes the scan lock after a failed scan", async () => {
    await expect(
      withScannerRunLock(
        checkpointPath,
        async () => {
          throw new Error("simulated scan failure");
        },
      ),
    ).rejects.toThrow("simulated scan failure");

    await expect(
      readFile(`${checkpointPath}.scan.lock`, "utf8"),
    ).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("prevents a second process from entering the same scan", async () => {
    let releaseFirst!: () => void;

    const firstWork = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const first = withScannerRunLock(
      checkpointPath,
      async () => firstWork,
    );

    // Wait for the first scan to acquire its lock.
    let lockCreated = false;

    for (let attempt = 0; attempt < 100; attempt += 1) {
      try {
        await readFile(
          `${checkpointPath}.scan.lock`,
          "utf8",
        );

        lockCreated = true;
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    }

    expect(lockCreated).toBe(true);

    let secondStarted = false;

    const second = withScannerRunLock(
      checkpointPath,
      async () => {
        secondStarted = true;
      },
      {
        timeoutMs: 2_000,
        retryIntervalMs: 10,
      },
    );

    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(secondStarted).toBe(false);

    releaseFirst();

    await first;
    await second;

    expect(secondStarted).toBe(true);
  });

  it("times out when another scan holds the lock too long", async () => {
    await withScannerRunLock(
      checkpointPath,
      async () => {
        await expect(
          withScannerRunLock(
            checkpointPath,
            async () => undefined,
            {
              timeoutMs: 30,
              retryIntervalMs: 5,
            },
          ),
        ).rejects.toBeInstanceOf(
          ScannerFileLockTimeoutError,
        );
      },
    );
  });

  it("rejects a blank checkpoint path", async () => {
    await expect(
      withScannerRunLock(
        " ",
        async () => undefined,
      ),
    ).rejects.toThrow(
      "A checkpoint path is required for the scan lock.",
    );
  });
});
