
import {
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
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

import { atomicWriteTextFile } from "./atomic-file.js";

describe("atomicWriteTextFile", () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(
      join(tmpdir(), "claimguard-atomic-"),
    );
  });

  afterEach(async () => {
    await rm(directory, {
      recursive: true,
      force: true,
    });
  });

  it("writes a file successfully", async () => {
    const filePath = join(directory, "snapshot.json");

    await atomicWriteTextFile(filePath, '{"version":1}');

    await expect(
      readFile(filePath, "utf8"),
    ).resolves.toBe('{"version":1}');
  });

  it("creates parent directories when requested", async () => {
    const filePath = join(
      directory,
      "nested",
      "data",
      "snapshot.json",
    );

    await atomicWriteTextFile(
      filePath,
      '{"version":1}',
      { createDirectory: true },
    );

    await expect(
      readFile(filePath, "utf8"),
    ).resolves.toBe('{"version":1}');
  });

  it("replaces an existing file atomically", async () => {
    const filePath = join(directory, "snapshot.json");

    await writeFile(filePath, '{"version":1}', "utf8");

    await atomicWriteTextFile(filePath, '{"version":2}');

    await expect(
      readFile(filePath, "utf8"),
    ).resolves.toBe('{"version":2}');
  });

  it("does not leave temporary files after a failed write", async () => {
    const destination = join(directory, "existing-directory");

    await writeFile(destination, "not a directory", "utf8");

    await expect(
      atomicWriteTextFile(
        join(destination, "snapshot.json"),
        "{}",
        { createDirectory: true },
      ),
    ).rejects.toThrow();

    const entries = await readdir(directory);

    expect(entries).toEqual(["existing-directory"]);
  });

  it("rejects an empty destination path", async () => {
    await expect(
      atomicWriteTextFile("   ", "{}"),
    ).rejects.toThrow(
      "Destination path must not be empty.",
    );
  });

  it("creates a file with restricted permissions on supported systems", async () => {
    const filePath = join(directory, "private.json");

    await atomicWriteTextFile(filePath, "{}");

    const details = await stat(filePath);

    if (process.platform !== "win32") {
      expect(details.mode & 0o777).toBe(0o600);
    }
  });
});
